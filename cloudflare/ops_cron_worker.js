/**
 * IMP-ORDER-V14.9.4E & 4F — Cloudflare Worker: Yemen Seloo Ops Cron
 * - Hourly Cron (0 * * * *): Red Flags (sorting > 24h, courier custody > 5000 SAR equiv, order > 3d)
 *   ALERT ONLY — NEVER auto-freezes any account or order (`autoFreeze: false`).
 * - Daily Cron (0 17 * * * UTC = 20:00 Yemen): End-of-Shift Arabic summary report logged
 *   idempotently to `notification_logs/end_of_shift_{YYYY-MM-DD}`.
 */
import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';
import {
  DEFAULT_RED_FLAG_THRESHOLDS,
  RED_FLAG_QUERY_LIMIT,
  buildEndOfShiftReport,
  buildRedFlagAlertId,
  evaluateRedFlags,
  formatUtcDateKey,
} from './ops_cron_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Internal-Cron-Secret',
  };
}

function jsonResponse(payload, status = 200, origin = '*') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) },
  });
}

function fsBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

function fromFsValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('stringValue' in fv) return fv.stringValue;
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('timestampValue' in fv) return fv.timestampValue;
  if ('nullValue' in fv) return null;
  if ('arrayValue' in fv) return (fv.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in fv) {
    const out = {};
    for (const [k, v] of Object.entries(fv.mapValue?.fields || {})) out[k] = fromFsValue(v);
    return out;
  }
  return null;
}

function fromFsDoc(doc) {
  const fields = doc?.fields;
  if (!fields || typeof fields !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = fromFsValue(v);
  out._docId = String(doc.name || '').split('/').pop() || '';
  return out;
}

function toEpochMs(val) {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

async function getGoogleAccessToken(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return '';
  const sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT));
  const pk = await importPKCS8(sa.private_key, 'RS256');
  const nowSec = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/datastore',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + 3600)
    .sign(pk);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token exchange failed: ${res.status}`);
  const data = await res.json();
  return String(data.access_token || '');
}

async function runFsQuery(projectId, accessToken, structuredQuery) {
  if (!accessToken) return [];
  const res = await fetch(`${fsBase(projectId)}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!res.ok) return [];
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && r.document)
    .map((r) => fromFsDoc(r.document))
    .filter(Boolean);
}

async function verifyAdminOrInternal(request, env) {
  const internalSecret = String(env.INTERNAL_CRON_SECRET || '').trim();
  const providedSecret = String(request.headers.get('X-Internal-Cron-Secret') || '').trim();
  if (internalSecret && providedSecret && providedSecret === internalSecret) {
    return { ok: true, isInternal: true, uid: 'system_cron', token: '' };
  }

  const authHeader = String(request.headers.get('Authorization') || '');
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
  if (!uid) return { ok: false, status: 401, error: 'Invalid token subject' };

  const fsRes = await fetch(`${fsBase(projectId)}/users/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fsRes.ok) return { ok: false, status: 403, error: 'User profile not accessible' };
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
  const allowed = ['admin', 'manager', 'owner', 'super_admin'];
  if (!allRoles.some((r) => allowed.includes(r))) {
    return { ok: false, status: 403, error: 'Admin role required' };
  }
  return { ok: true, isInternal: false, uid, token };
}

function normalizeAlertType(t) {
  if (t === 'sorting_delay') return 'sorting_delay_24h';
  if (t === 'driver_custody') return 'courier_custody_5000';
  if (t === 'customer_delay') return 'order_delay_3d';
  return String(t || 'order_delay_3d');
}

async function createDocIfAbsent(projectId, accessToken, collection, docId, fields) {
  if (!accessToken) return false;
  const url = `${fsBase(projectId)}/${collection}?documentId=${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  return res.ok;
}

async function sendBestEffortFcmAlert(env, callerToken, title, body, roles = ['admin', 'cs', 'cs_manager']) {
  const fcmUrl = String(env.FCM_WORKER_URL || 'https://yemen-seloo-fcm.yemen-seloo.workers.dev').replace(/\/+$/, '');
  if (!fcmUrl || !callerToken) return;
  try {
    await fetch(`${fcmUrl}/notify-staff-role`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${callerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ roles, title, body, data: { type: 'red_flag_alert' } }),
    });
  } catch {}
}

async function runRedFlagsJob(env, callerToken = '') {
  const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
  const accessToken = await getGoogleAccessToken(env).catch(() => '');
  const now = new Date();
  const nowMs = now.getTime();
  const dateKey = formatUtcDateKey(now);

  // Bounded Spark-Safe queries (limit 50 each)
  const [shipments, settlements, activeOrders] = await Promise.all([
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'shipments' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'IN',
          value: { arrayValue: { values: [{ stringValue: 'pending' }, { stringValue: 'sorting' }, { stringValue: 'arrived' }] } },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'cash_settlements' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'pending' },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'orders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'IN',
          value: {
            arrayValue: {
              values: [
                { stringValue: 'readyForPickup' },
                { stringValue: 'ready' },
                { stringValue: 'shipped' },
                { stringValue: 'outForDelivery' },
              ],
            },
          },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
  ]);

  const sortingDelays = shipments
    .map((s) => {
      const started = toEpochMs(s.arrivedAt || s.updatedAt || s.createdAt);
      const hoursWaiting = started > 0 ? Math.floor((nowMs - started) / 3600000) : 0;
      return { id: s._docId, orderNo: s.orderNo || s.trackingNumber || s._docId, hoursWaiting };
    })
    .filter((x) => x.hoursWaiting > DEFAULT_RED_FLAG_THRESHOLDS.sortingDelayHours);

  const driverCustodies = settlements
    .map((st) => {
      const netLocal = Number(st.netHandoverAmount ?? st.collectedLocal ?? 0);
      const custodySar = Number(st.custodySar ?? (netLocal > 0 ? Math.round(netLocal / 140) : 0));
      return {
        id: st.driverId || st._docId,
        driverName: st.driverName || st.driverId || st._docId,
        custodySar,
      };
    })
    .filter((x) => x.custodySar > DEFAULT_RED_FLAG_THRESHOLDS.driverCustodySar);

  const customerDelays = activeOrders
    .map((o) => {
      const base = toEpochMs(o.updatedAt || o.createdAt);
      const daysDelayed = base > 0 ? Math.floor((nowMs - base) / 86400000) : 0;
      return { id: o._docId, orderNo: o.orderNo || o._docId, daysDelayed };
    })
    .filter((x) => x.daysDelayed > DEFAULT_RED_FLAG_THRESHOLDS.customerOrderDelayDays);

  const rawAlerts = evaluateRedFlags({
    sortingDelays,
    driverCustodies,
    customerDelays,
    thresholds: DEFAULT_RED_FLAG_THRESHOLDS,
    now,
  });

  let created = 0;
  const nowIso = now.toISOString();
  for (const alert of rawAlerts.slice(0, RED_FLAG_QUERY_LIMIT)) {
    const stdType = normalizeAlertType(alert.type);
    const alertId = buildRedFlagAlertId(stdType, alert.entityId, dateKey);
    const entityType = stdType === 'courier_custody_5000'
      ? 'driver'
      : stdType === 'sorting_delay_24h'
        ? 'shipment'
        : 'order';
    const ok = await createDocIfAbsent(projectId, accessToken, 'admin_alerts', alertId, {
      alertId: { stringValue: alertId },
      type: { stringValue: stdType },
      severity: { stringValue: 'red_flag' },
      entityType: { stringValue: entityType },
      entityId: { stringValue: String(alert.entityId) },
      orderNo: { stringValue: String(alert.entityId) },
      titleAr: { stringValue: alert.title },
      messageAr: { stringValue: alert.message },
      title: { stringValue: alert.title },
      message: { stringValue: alert.message },
      status: { stringValue: 'open' },
      autoFreeze: { booleanValue: false }, // تنبيه فقط — ممنوع أي تجميد تلقائي
      createdAt: { timestampValue: nowIso },
      updatedAt: { timestampValue: nowIso },
    });
    if (ok) created++;
  }

  if (created > 0 && callerToken) {
    await sendBestEffortFcmAlert(
      env,
      callerToken,
      `تنبيهات حمراء جديدة (${created})`,
      'يوجد تنبيهات مبكرة للمتابعة في شاشة التنبيهات الحمراء (دون أي تجميد تلقائي).',
    );
  }

  return { job: 'red_flags', evaluated: rawAlerts.length, created, autoFreeze: false };
}

async function runEndOfShiftJob(env) {
  const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
  const accessToken = await getGoogleAccessToken(env).catch(() => '');
  const now = new Date();
  const dateKey = formatUtcDateKey(now);

  const [statsDocs, resolvedTickets, deliveredOrders] = await Promise.all([
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'daily_sorting_stats' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'date' },
          op: 'EQUAL',
          value: { stringValue: dateKey },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'support_requests' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'resolved' },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
    runFsQuery(projectId, accessToken, {
      from: [{ collectionId: 'orders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'delivered' },
        },
      },
      limit: RED_FLAG_QUERY_LIMIT,
    }),
  ]);

  const sortedPieces = statsDocs.reduce((acc, s) => acc + Math.max(0, Number(s.piecesCount || 0)), 0);
  const resolvedToday = resolvedTickets.filter((t) => String(t.updatedAt || '').slice(0, 10) === dateKey).length;
  const deliveredToday = deliveredOrders.filter((o) => String(o.deliveredAt || o.updatedAt || '').slice(0, 10) === dateKey).length;

  const report = buildEndOfShiftReport({
    dateKey,
    sortedPieces,
    resolvedTickets: resolvedToday,
    deliveredOrders: deliveredToday,
  });

  const logged = await createDocIfAbsent(projectId, accessToken, 'notification_logs', report.dedupeDocId, {
    type: { stringValue: 'end_of_shift_report' },
    dateKey: { stringValue: dateKey },
    title: { stringValue: report.title },
    body: { stringValue: report.body },
    sortedPieces: { integerValue: String(sortedPieces) },
    resolvedTickets: { integerValue: String(resolvedToday) },
    deliveredOrders: { integerValue: String(deliveredToday) },
    createdAt: { timestampValue: now.toISOString() },
  });

  return { job: 'end_of_shift', dedupeDocId: report.dedupeDocId, logged, report };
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
      const body = await request.json().catch(() => ({}));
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
      ctx.waitUntil(runEndOfShiftJob(env).catch(() => {}));
    } else {
      ctx.waitUntil(runRedFlagsJob(env).catch(() => {}));
    }
  },
};
