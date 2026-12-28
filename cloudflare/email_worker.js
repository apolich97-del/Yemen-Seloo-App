import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  sendBrevoEmail,
  signNpsToken,
  verifyNpsToken,
} from './email_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const STAFF_ROLES = new Set([
  'admin',
  'super_admin',
  'manager',
  'cs',
  'customer_service',
  'operations',
  'accountant',
  'sorter',
  'purchaser',
]);

// Simple in-memory sliding window rate limiter (per isolate)
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;

function checkRateLimit(key) {
  const now = Date.now();
  const entry = rateLimitMap.get(key) || [];
  const recent = entry.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    return false;
  }
  recent.push(now);
  rateLimitMap.set(key, recent);
  return true;
}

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

async function verifyAuth(request, env) {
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
  const isStaff = allRoles.some((r) => STAFF_ROLES.has(r));

  if (!isStaff) {
    return { ok: false, status: 403, error: 'Staff role required' };
  }

  return { ok: true, isInternal: false, uid, token };
}

function createFirestoreDedupeDeps(projectId, bearerToken) {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/notification_logs`;
  const headers = bearerToken
    ? { Authorization: `Bearer ${bearerToken}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };

  return {
    async checkDuplicateFn(dedupeKey) {
      if (!bearerToken) return false;
      const res = await fetch(`${baseUrl}/${encodeURIComponent(dedupeKey)}`, { headers });
      return res.ok;
    },
    async recordLogFn(dedupeKey, meta) {
      if (!bearerToken) return;
      await fetch(`${baseUrl}?documentId=${encodeURIComponent(dedupeKey)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fields: {
            toEmail: { stringValue: String(meta.toEmail || '') },
            templateId: { stringValue: String(meta.templateId || '') },
            messageId: { stringValue: String(meta.messageId || '') },
            sentAt: { stringValue: String(meta.sentAt || new Date().toISOString()) },
          },
        }),
      });
    },
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'yemen-seloo-email' }, 200, origin);
    }

    if (request.method === 'POST' && url.pathname === '/send-email') {
      const auth = await verifyAuth(request, env);
      if (!auth.ok) {
        return jsonResponse({ error: auth.error, detail: auth.detail }, auth.status, origin);
      }

      if (!checkRateLimit(`send:${auth.uid}`)) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429, origin);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }

      try {
        const deps = createFirestoreDedupeDeps(projectId, auth.token);
        const result = await sendBrevoEmail(body, env, deps);
        return jsonResponse({ ok: true, ...result }, 200, origin);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Failed to send email' }, 400, origin);
      }
    }

    if (request.method === 'POST' && url.pathname === '/nps-submit') {
      const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (!checkRateLimit(`nps:${clientIp}`)) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429, origin);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }

      const { orderId, customerId, exp, sig, score, comment } = body || {};
      const verification = await verifyNpsToken(
        orderId,
        customerId,
        Number(exp),
        sig,
        env.NPS_HMAC_SECRET
      );
      if (!verification.valid) {
        return jsonResponse({ error: 'Invalid or expired NPS token', reason: verification.reason }, 403, origin);
      }

      const numericScore = Number(score);
      if (!Number.isInteger(numericScore) || numericScore < 0 || numericScore > 10) {
        return jsonResponse({ error: 'Score must be an integer between 0 and 10' }, 400, origin);
      }

      return jsonResponse(
        {
          ok: true,
          orderId: String(orderId),
          score: numericScore,
          comment: typeof comment === 'string' ? comment.slice(0, 1000) : '',
        },
        200,
        origin
      );
    }

    return jsonResponse({ error: 'Not found' }, 404, origin);
  },

  /**
   * Daily Cron (0 20 * * * UTC) to dispatch NPS review requests for delivered orders.
   * Uses a strict limit of 50 orders per run to remain Spark-plan friendly.
   */
  async scheduled(event, env, ctx) {
    const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
    if (!env.BREVO_API_KEY || !env.NPS_HMAC_SECRET) {
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const cutoffIso = new Date((nowSec - 48 * 3600) * 1000).toISOString();

    const queryUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
    const queryBody = {
      structuredQuery: {
        from: [{ collectionId: 'orders' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: 'delivered' },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'deliveredAt' },
                  op: 'GREATER_THAN_OR_EQUAL',
                  value: { timestampValue: cutoffIso },
                },
              },
            ],
          },
        },
        limit: 50,
      },
    };

    const res = await fetch(queryUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(queryBody),
    });
    if (!res.ok) return;

    const rows = await res.json();
    const exp = nowSec + 7 * 24 * 3600;
    const basePortalUrl = env.PORTAL_BASE_URL || 'https://yemen-seloo-app.web.app';

    for (const row of rows) {
      const doc = row?.document;
      if (!doc?.fields) continue;
      const orderId = doc.name.split('/').pop();
      const customerId = doc.fields.userId?.stringValue || doc.fields.customerId?.stringValue || '';
      const customerEmail = doc.fields.customerEmail?.stringValue || '';
      const customerName = doc.fields.customerName?.stringValue || '';
      const orderNumber = doc.fields.orderNo?.stringValue || doc.fields.orderNumber?.stringValue || orderId;
      if (!customerEmail || !customerId) continue;

      const sig = await signNpsToken(orderId, customerId, exp, env.NPS_HMAC_SECRET);
      const reviewUrl = `${basePortalUrl}/?npsOrder=${encodeURIComponent(orderId)}&cid=${encodeURIComponent(customerId)}&exp=${exp}&sig=${sig}`;

      ctx.waitUntil(
        sendBrevoEmail(
          {
            toEmail: customerEmail,
            toName: customerName,
            templateId: 'nps_review_request',
            data: { orderId, orderNumber, customerName, reviewUrl },
            dedupeKey: `${orderId}_nps_review_request`,
          },
          env
        ).catch(() => {})
      );
    }
  },
};
