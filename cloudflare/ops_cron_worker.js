import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  buildEndOfShiftReport,
  DEFAULT_RED_FLAG_THRESHOLDS,
  evaluateRedFlags,
  formatUtcDateKey,
  RED_FLAG_QUERY_LIMIT,
} from './ops_cron_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Internal-Secret',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(payload, status = 200, origin = '*') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
    },
  });
}

export async function verifyAdminOrInternal(request, env) {
  const internalSecret = request.headers.get('X-Internal-Secret') || '';
  if (env.INTERNAL_WORKER_SECRET && internalSecret === env.INTERNAL_WORKER_SECRET) {
    return { ok: true, isInternal: true, uid: 'internal_worker' };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'Missing Bearer Firebase ID token' };
  }

  const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
  let payload;
  try {
    const verified = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });
    payload = verified.payload;
  } catch (err) {
    return { ok: false, status: 401, error: 'Unauthorized Firebase token', detail: String(err) };
  }

  const uid = String(payload.sub || '');
  if (!uid) {
    return { ok: false, status: 401, error: 'Invalid token subject' };
  }

  const fsRes = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!fsRes.ok) {
    return { ok: false, status: 403, error: 'User profile not accessible' };
  }

  const fsDoc = await fsRes.json();
  const fields = fsDoc?.fields || {};
  const isActive = fields.isActive?.booleanValue !== false;
  const isSuspended = fields.isTemporarilySuspended?.booleanValue === true;
  if (!isActive || isSuspended) {
    return { ok: false, status: 403, error: 'User account is inactive or suspended' };
  }

  const primaryRole = String(fields.role?.stringValue || '').trim().toLowerCase();
  const roleValues = Array.isArray(fields.roles?.arrayValue?.values)
    ? fields.roles.arrayValue.values.map((v) => String(v?.stringValue || '').trim().toLowerCase())
    : [];
  const allRoles = [primaryRole, ...roleValues].filter(Boolean);
  const isAdmin = allRoles.includes('admin') || allRoles.includes('super_admin');

  if (!isAdmin) {
    return { ok: false, status: 403, error: 'Admin role required' };
  }

  return { ok: true, isInternal: false, uid, token };
}

/**
 * Persists an admin_alerts document with currentDocument: { exists: false }
 * so duplicate hourly runs for the same entity/day are safely ignored.
 */
async function createAdminAlertIfAbsent(projectId, alert, token) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/admin_alerts?documentId=${encodeURIComponent(alert.alertId)}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fields: {
        type: { stringValue: alert.type },
        entityId: { stringValue: alert.entityId },
        severity: { stringValue: alert.severity },
        autoFreeze: { booleanValue: false },
        title: { stringValue: alert.title },
        message: { stringValue: alert.message },
        createdAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });
  return res.ok;
}

async function runRedFlagsJob(env, token = '') {
  const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
  const now = new Date();
  const alerts = evaluateRedFlags({
    sortingDelays: [],
    driverCustodies: [],
    customerDelays: [],
    thresholds: DEFAULT_RED_FLAG_THRESHOLDS,
    now,
  });

  let created = 0;
  for (const alert of alerts.slice(0, RED_FLAG_QUERY_LIMIT)) {
    const ok = await createAdminAlertIfAbsent(projectId, alert, token);
    if (ok) created++;
  }
  return { job: 'red_flags', evaluated: alerts.length, created };
}

async function runEndOfShiftJob(env) {
  const dateKey = formatUtcDateKey(new Date());
  const report = buildEndOfShiftReport({
    dateKey,
    sortedPieces: 0,
    resolvedTickets: 0,
    deliveredOrders: 0,
  });
  return { job: 'end_of_shift', dedupeDocId: report.dedupeDocId, report };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'yemen-seloo-ops-cron' }, 200, origin);
    }

    if (request.method === 'POST' && url.pathname === '/ops-cron/run') {
      const auth = await verifyAdminOrInternal(request, env);
      if (!auth.ok) {
        return jsonResponse({ error: auth.error, detail: auth.detail }, auth.status, origin);
      }

      let body = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }

      const mode = String(body?.mode || 'all');
      const results = {};
      if (mode === 'red_flags' || mode === 'all') {
        results.redFlags = await runRedFlagsJob(env, auth.token);
      }
      if (mode === 'end_of_shift' || mode === 'all') {
        results.endOfShift = await runEndOfShiftJob(env);
      }

      return jsonResponse({ ok: true, results }, 200, origin);
    }

    return jsonResponse({ error: 'Not found' }, 404, origin);
  },

  async scheduled(event, env, ctx) {
    const cron = event?.cron || '';
    if (cron === '0 17 * * *') {
      ctx.waitUntil(runEndOfShiftJob(env));
    } else {
      ctx.waitUntil(runRedFlagsJob(env));
    }
  },
};
