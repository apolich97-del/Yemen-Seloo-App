// Yemen Seloo Auth & Wallet Security Worker (IMP-ORDER-V14.9.1)
// Endpoints:
//   POST /signup-phone
//   POST /signin-phone
//   POST /request-phone-otp
//   POST /verify-phone-otp
//   POST /verify-phone-manual
//   POST /biometric-enable
//   POST /biometric-signin
//   POST /biometric-revoke
//   POST /smart-reset-verify
//   POST /set-new-pin
//   POST /change-pin
//   POST /admin/create-temp-pin
//   POST /wallet-checkout
//   POST /set-phone
//   POST /ensure-verify-code
//   POST /wallet-oos-refund
//   POST /cancel-order
//   POST /set-payout-account
//   POST /wallet-refund
//
// Zero firebase-admin — uses jose Custom Tokens + Web Crypto PBKDF2-SHA256 + Firestore REST API.

import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';
import {
  DEFAULT_PHONE_VERIFICATION_CONFIG,
  GOLDEN_TRIAL_MS,
  OTP_TTL_MS,
  TEMP_PIN_TTL_MS,
  evaluateEnsureVerifyCode,
  evaluateSmartResetPolicy,
  evaluateThrottle,
  generateHexSecret,
  generateRandomDigits,
  hashPinPbkdf2,
  CANCEL_WINDOW_MS,
  DEFAULT_CS_DAILY_STAFF_LIMIT,
  evaluateCancelOrder,
  evaluateCreateCsStaff,
  evaluateIssueWarning,
  evaluateAssignOrderCorrection,
  evaluateEditOrderItems,
  extractMarketerItemsFromOrder,
  evaluateSyncPendingMarketerCommissions,
  evaluateClaimMarketerCommissions,
  evaluateApproveWaybill,
  normalizeShippingMode,
  isGovShippingOrder,
  selectFairDriver,
  computeDriverSettlement,
  evaluateSendDirective,
  evaluateSoftDeleteOrder,
  evaluateOosWalletRefund,
  evaluateReassignTicket,
  evaluateToggleSuspendStaff,
  isCallerBlocked,
  evaluateSetPayoutAccount,
  evaluateWalletRefund,
  isFinanceOrAdminRole,
  isStaffRole,
  isValidPhone,
  isValidPin,
  nextThrottleAfterFailure,
  nextThrottleAfterRequest,
  nextThrottleAfterSuccess,
  normalizePhone,
  round2,
  sha256Hex,
  timingSafeEqualStr,
  toE164,
  toLatinDigits,
  verifyPinPbkdf2,
} from './auth_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Device-Id',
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

function readServiceAccount(env) {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    return JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT));
  }
  const clientEmail = String(env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = String(env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const projectId = String(env.FIREBASE_PROJECT_ID || 'yemen-seloo-app').trim();
  if (!clientEmail || !privateKey) {
    throw new Error('Missing Firebase service account credentials');
  }
  return { client_email: clientEmail, private_key: privateKey, project_id: projectId };
}

let cachedAccessToken = { token: '', expMs: 0 };

async function getGoogleAccessToken(env) {
  if (cachedAccessToken.token && Date.now() < cachedAccessToken.expMs - 60_000) {
    return cachedAccessToken.token;
  }
  const sa = readServiceAccount(env);
  const nowSec = Math.floor(Date.now() / 1000);
  const pk = await importPKCS8(sa.private_key, 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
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
  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed (${res.status})`);
  }
  const data = await res.json();
  cachedAccessToken = {
    token: data.access_token,
    expMs: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedAccessToken.token;
}

async function createFirebaseCustomToken(env, uid, claims = {}) {
  const sa = readServiceAccount(env);
  const nowSec = Math.floor(Date.now() / 1000);
  const pk = await importPKCS8(sa.private_key, 'RS256');
  return new SignJWT({
    uid: String(uid),
    claims,
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience('https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit')
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + 3600)
    .sign(pk);
}

function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return { integerValue: String(v) };
    return { doubleValue: v };
  }
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) {
      return { timestampValue: v };
    }
    return { stringValue: v };
  }
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map(toFsValue) } };
  }
  if (typeof v === 'object') {
    return { mapValue: { fields: toFsFields(v) } };
  }
  return { stringValue: String(v) };
}

function toFsFields(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    out[k] = toFsValue(v);
  }
  return out;
}

function fromFsValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('stringValue' in fv) return fv.stringValue;
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('timestampValue' in fv) return fv.timestampValue;
  if ('nullValue' in fv) return null;
  if ('arrayValue' in fv) {
    return (fv.arrayValue?.values || []).map(fromFsValue);
  }
  if ('mapValue' in fv) {
    return fromFsDoc({ fields: fv.mapValue?.fields || {} });
  }
  return null;
}

function fromFsDoc(doc) {
  const fields = doc?.fields;
  if (!fields || typeof fields !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

function fsBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

async function getFsDoc(projectId, accessToken, docPath) {
  const res = await fetch(`${fsBase(projectId)}/${docPath}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore read failed (${res.status})`);
  const json = await res.json();
  return fromFsDoc(json);
}

async function patchFsDoc(projectId, accessToken, docPath, data, updateMask = null) {
  let url = `${fsBase(projectId)}/${docPath}`;
  if (Array.isArray(updateMask) && updateMask.length > 0) {
    url += '?' + updateMask.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFsFields(data) }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Firestore write failed (${res.status}): ${err.slice(0, 200)}`);
  }
  return res.json();
}

async function queryLastUserOrder(projectId, accessToken, uid) {
  const url = `${fsBase(projectId)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'orders' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'userId' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
        limit: 1,
      },
    }),
  });
  if (!res.ok) return null;
  const rows = await res.json();
  for (const row of rows) {
    if (row?.document) return fromFsDoc(row.document);
  }
  return null;
}

function isCallerActive(userDoc) {
  if (!userDoc) return true;
  return !isCallerBlocked(userDoc);
}

async function updateFirebaseAuthUserStatus(projectId, accessToken, uid, { disabled, validSinceSec = null }) {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`;
  const payload = {
    localId: String(uid),
    disableUser: Boolean(disabled),
  };
  if (validSinceSec !== null && Number.isFinite(validSinceSec)) {
    payload.validSince = String(Math.floor(validSinceSec));
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

async function sendBestEffortFcmStaffAlert(env, idToken, payload) {
  const fcmUrl = String(env.FCM_WORKER_URL || 'https://yemen-seloo-fcm.yemen-seloo.workers.dev').replace(/\/+$/, '');
  if (!fcmUrl || !idToken) return;
  try {
    const endpoint = payload.targetUid ? '/notify-staff-uid' : '/notify-staff-role';
    await fetch(`${fcmUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {}
}

async function queryMarketerCommissionsByOrderId(projectId, accessToken, orderId) {
  const url = `${fsBase(projectId)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'marketer_commissions' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'orderId' },
            op: 'EQUAL',
            value: { stringValue: orderId },
          },
        },
        limit: 50,
      },
    }),
  });
  if (!res.ok) return [];
  const rows = await res.json();
  const ids = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const name = row?.document?.name || '';
      const id = name.split('/').pop() || '';
      if (id) ids.push(id);
    }
  }
  return ids;
}

async function queryPendingMarketerCommissionsByUid(projectId, accessToken, marketerUid) {
  const url = `${fsBase(projectId)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'marketer_commissions' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'marketerUid' }, op: 'EQUAL', value: { stringValue: marketerUid } } },
              { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'pending_24h' } } },
            ],
          },
        },
        limit: 50,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to query marketer_commissions (${res.status})`);
  }
  const rows = await res.json();
  const docs = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const parsed = fromFsDoc(row?.document);
      if (parsed) {
        const name = row?.document?.name || '';
        const id = name.split('/').pop() || '';
        docs.push({ id, ...parsed });
      }
    }
  }
  return docs;
}

async function queryBuyingBatchesByOrderId(projectId, accessToken, orderId) {
  const url = `${fsBase(projectId)}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'buying_batches' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'orderIds' },
            op: 'ARRAY_CONTAINS',
            value: { stringValue: orderId },
          },
        },
        limit: 1,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to verify buying_batches (${res.status})`);
  }
  const rows = await res.json();
  const ids = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const name = row?.document?.name || '';
      const id = name.split('/').pop() || '';
      if (id) ids.push(id);
    }
  }
  return ids;
}

async function queryBlockingReceiptIds(projectId, accessToken, orderId) {
  const url = `${fsBase(projectId)}/orders/${orderId}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'receipts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'IN',
            value: { arrayValue: { values: [{ stringValue: 'pending' }, { stringValue: 'approved' }] } },
          },
        },
        limit: 20,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to query receipts (${res.status})`);
  }
  const rows = await res.json();
  const ids = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const name = row?.document?.name || '';
      const id = name.split('/').pop() || '';
      if (id) ids.push(id);
    }
  }
  return ids;
}

async function queryPendingReceiptIds(projectId, accessToken, orderId) {
  const url = `${fsBase(projectId)}/orders/${orderId}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'receipts' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'EQUAL',
            value: { stringValue: 'pending' },
          },
        },
        limit: 50,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to query pending receipts (${res.status})`);
  }
  const rows = await res.json();
  const ids = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const name = row?.document?.name || '';
      const id = name.split('/').pop() || '';
      if (id) ids.push(id);
    }
  }
  return ids;
}

async function beginFsTx(base, accessToken) {
  const beginRes = await fetch(`${base}:beginTransaction`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ options: { readWrite: {} } }),
  });
  if (!beginRes.ok) throw new Error('Failed to start Firestore transaction');
  const { transaction } = await beginRes.json();
  const rollback = async () => {
    try {
      await fetch(`${base}:rollback`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction }),
      });
    } catch {}
  };
  return { transaction, rollback };
}

async function readFsDocInTx(base, accessToken, docPath, transaction) {
  const res = await fetch(`${base}/${docPath}?transaction=${encodeURIComponent(transaction)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to read ${docPath} (${res.status})`);
  return fromFsDoc(await res.json());
}

async function findOtherUserByPhone(projectId, accessToken, phone, excludeUid) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const res = await fetch(`${base}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'users' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'phoneNormalized' },
            op: 'EQUAL',
            value: { stringValue: phone },
          },
        },
        limit: 5,
      },
    }),
  });
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const docName = row?.document?.name || '';
    const docId = docName.split('/').pop() || '';
    if (docId && docId !== excludeUid) return docId;
  }
  return null;
}

async function logSecurityEvent(projectId, accessToken, event) {
  const id = `sec_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  await patchFsDoc(projectId, accessToken, `security_logs/${id}`, {
    ...event,
    createdAt: new Date(),
  });
}

async function verifyCallerIdToken(request, projectId) {
  const authHeader = request.headers.get('Authorization') || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) return null;
  const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });
  if (!payload.sub) return null;
  return { uid: String(payload.sub), email: String(payload.email || ''), payload };
}

async function ensureFirebaseAuthUser(projectId, accessToken, { uid, phoneE164, displayName }) {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      localId: uid,
      displayName: displayName || undefined,
      phoneNumber: phoneE164 || undefined,
      emailVerified: false,
    }),
  });
  if (res.ok) {
    return res.json();
  }
  // If phone already exists or user exists, try lookup safely.
  const errText = await res.text();
  if (!errText.includes('DUPLICATE_LOCAL_ID') && !errText.includes('PHONE_NUMBER_EXISTS')) {
    // Allow fallback custom token creation with deterministic uid if Identity Toolkit rejects optional phone field
    const fallbackRes = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localId: uid, displayName: displayName || undefined }),
    });
    if (fallbackRes.ok) return fallbackRes.json();
  }
  return { localId: uid };
}

async function sendWhatsAppOtpTemplate(env, phoneDigits, otpCode) {
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const accessToken = String(env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const templateName = String(env.WHATSAPP_OTP_TEMPLATE_NAME || '').trim();
  if (!phoneNumberId || !accessToken || !templateName) {
    throw new Error('WhatsApp Cloud API secrets are not configured on auth_worker');
  }
  const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phoneDigits,
      type: 'template',
      template: {
        name: templateName,
        language: { code: 'ar' },
        components: [
          {
            type: 'body',
            parameters: [{ type: 'text', text: String(otpCode) }],
          },
        ],
      },
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`WhatsApp Cloud API failed (${res.status}): ${err.slice(0, 200)}`);
  }
  return res.json();
}


async function runHourlyNoResponseCheck(projectId, accessToken) {
  const cutoffIso = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const res = await fetch(`${fsBase(projectId)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'orders' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'outForDelivery' } } },
              { fieldFilter: { field: { fieldPath: 'customer_ready' }, op: 'EQUAL', value: { booleanValue: false } } },
              { fieldFilter: { field: { fieldPath: 'isDeferred' }, op: 'EQUAL', value: { booleanValue: false } } },
              { fieldFilter: { field: { fieldPath: 'ready_notified_at' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: cutoffIso } } },
            ],
          },
        },
        limit: 50,
      },
    }),
  });
  if (!res.ok) return { checked: 0, escalated: 0 };
  const rows = await res.json();
  let escalated = 0;
  const nowIso = new Date().toISOString();
  for (const row of Array.isArray(rows) ? rows : []) {
    const docData = fromFsDoc(row?.document);
    if (!docData) continue;
    const oid = (row?.document?.name || '').split('/').pop();
    if (!oid) continue;
    const attempts = Array.isArray(docData.contactAttempts) ? docData.contactAttempts : [];
    const alreadyEscalated = attempts.some((a) => a && a.type === 'auto_no_response');
    if (alreadyEscalated) continue;
    await patchFsDoc(projectId, accessToken, `orders/${oid}`, {
      contactAttempts: [...attempts, { type: 'auto_no_response', at: nowIso, note: 'تجاوز 12 ساعة بلا رد بعد إشعار الخروج' }],
      updatedAt: nowIso,
    }, ['contactAttempts', 'updatedAt']).catch(() => {});
    escalated += 1;
  }
  return { checked: Array.isArray(rows) ? rows.length : 0, escalated };
}

async function runDailyDriverSettlement(projectId, accessToken, forceManual = false) {
  const dateKey = new Date().toISOString().slice(0, 10);
  const logId = `daily_settlement_${dateKey}`;
  if (!forceManual) {
    const existingLog = await getFsDoc(projectId, accessToken, `notification_logs/${logId}`);
    if (existingLog) return { skipped: true, reason: 'already_ran_today', dateKey };
  }
  const dayStartIso = `${dateKey}T00:00:00.000Z`;
  const res = await fetch(`${fsBase(projectId)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'orders' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'delivered' } } },
              { fieldFilter: { field: { fieldPath: 'deliveredAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: dayStartIso } } },
            ],
          },
        },
        limit: 50,
      },
    }),
  });
  const rows = res.ok ? await res.json() : [];
  const byDriver = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const d = fromFsDoc(row?.document);
    if (!d) continue;
    const driverId = String(d.assignedDriverId || '').trim();
    if (!driverId) continue;
    const oid = (row?.document?.name || '').split('/').pop() || '';
    const acc = byDriver.get(driverId) || { collected: 0, fees: 0, outlay: 0, orderIds: [] };
    acc.collected += Number(d.remainingLocal || d.codAmountYer || 0);
    acc.fees += Number(d.driverDeliveryFeeLocal || 0);
    acc.outlay += d.waybillApprovalStatus === 'approved' ? Number(d.verifiedWaybillOutlayYer || 0) : 0;
    if (oid) acc.orderIds.push(oid);
    byDriver.set(driverId, acc);
  }
  const summaries = [];
  for (const [driverId, acc] of byDriver.entries()) {
    const calc = computeDriverSettlement({
      collectedLocal: acc.collected,
      driverDeliveryFeesTotal: acc.fees,
      verifiedWaybillOutlayYer: acc.outlay,
    });
    summaries.push({ driverId, orderCount: acc.orderIds.length, ...calc });
  }
  await patchFsDoc(projectId, accessToken, `notification_logs/${logId}`, {
    type: 'daily_settlement',
    dateKey,
    driverCount: summaries.length,
    orderCount: summaries.reduce((s, x) => s + x.orderCount, 0),
    createdAt: new Date().toISOString(),
  }).catch(() => {});
  return { skipped: false, dateKey, driverCount: summaries.length, summaries };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    const projectId = String(env.FIREBASE_PROJECT_ID || 'yemen-seloo-app').trim();
    const pepper = String(env.PIN_PEPPER || '');
    if (!pepper) {
      return jsonResponse({ error: 'Server secret PIN_PEPPER is not configured' }, 500, origin);
    }

    const pathname = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    let body = {};
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
    }

    const accessToken = await getGoogleAccessToken(env);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    try {
      // ── 1) POST /signup-phone ──────────────────────────────────────────────
      if (pathname === '/signup-phone') {
        const phone = normalizePhone(body?.phone);
        const pin = toLatinDigits(body?.pin).trim();
        const confirmPin = toLatinDigits(body?.confirmPin ?? pin).trim();
        const fullName = String(body?.fullName ?? '').trim();
        const city = String(body?.city ?? '').trim();
        const addressLine = String(body?.addressLine ?? body?.address ?? '').trim();

        if (!isValidPhone(phone)) {
          return jsonResponse({ error: 'أدخل رقم هاتف صالحاً.' }, 400, origin);
        }
        if (fullName.length < 3) {
          return jsonResponse({ error: 'الاسم الكامل مطلوب.' }, 400, origin);
        }
        if (!isValidPin(pin) || pin !== confirmPin) {
          return jsonResponse({ error: 'يجب أن يكون الرمز السري (PIN) 4 أرقام ومتطابقاً.' }, 400, origin);
        }

        const throttleRef = `auth_throttle/signup_${phone}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs, { checkHourlyRequests: true });
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        const existingCred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (existingCred) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
          return jsonResponse({ error: 'رقم الهاتف مسجل مسبقاً — يرجى تسجيل الدخول.' }, 409, origin);
        }

        const uid = `ph_${phone}`;
        const nameParts = fullName.split(/\s+/);
        const firstName = nameParts[0] || fullName;
        const lastName = nameParts.slice(1).join(' ');
        const phoneE164 = toE164(phone);
        const verifyCode = generateRandomDigits(4);
        const pinData = await hashPinPbkdf2(pin, pepper);

        await ensureFirebaseAuthUser(projectId, accessToken, {
          uid,
          phoneE164,
          displayName: fullName,
        });

        await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
          uid,
          phone,
          phoneE164,
          pinHash: pinData.hash,
          pinSalt: pinData.salt,
          pinIterations: pinData.iterations,
          pinAlgo: pinData.algo,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        await patchFsDoc(projectId, accessToken, `users/${uid}`, {
          uid,
          firstName,
          lastName,
          fullName,
          phone: phoneE164,
          phoneNormalized: phone,
          city,
          addressLine,
          role: 'customer',
          roles: ['customer'],
          isActive: true,
          authProvider: 'phone_pin',
          emailVerified: false,
          googleLinked: false,
          phoneVerified: false,
          verifyCode,
          hasPin: true,
          biometricEnabled: false,
          customerTier: 'regular',
          isScannerUnlocked: false,
          totalPurchasedSar: 0,
          delegateBadgeApprovedBy: '',
          hasPaidOrder: false,
          goldenTrialUsesLeft: 3,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        await patchFsDoc(projectId, accessToken, `wallets/${uid}`, {
          userId: uid,
          uid,
          balanceSar: 0,
          updatedAt: nowIso,
        });

        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
        await logSecurityEvent(projectId, accessToken, {
          type: 'signup_phone',
          uid,
          phone,
          status: 'success',
        });

        const customToken = await createFirebaseCustomToken(env, uid, {
          role: 'customer',
          authProvider: 'phone_pin',
        });
        return jsonResponse({ customToken, uid, verifyCode, phoneVerified: false }, 201, origin);
      }

      // ── 2) POST /signin-phone ──────────────────────────────────────────────
      if (pathname === '/signin-phone') {
        const phone = normalizePhone(body?.phone);
        const pin = toLatinDigits(body?.pin).trim();
        if (!isValidPhone(phone) || !isValidPin(pin)) {
          return jsonResponse({ error: 'بيانات الدخول غير صحيحة.' }, 400, origin);
        }

        const throttleRef = `auth_throttle/signin_${phone}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs);
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        const cred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (!cred) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterFailure(throttle, nowMs));
          return jsonResponse({ error: 'رقم الهاتف أو الرمز السري غير صحيح.' }, 401, origin);
        }

        // Check temp PIN first if valid and unexpired
        let matchedTemp = false;
        const pinValid = await verifyPinPbkdf2(pin, pepper, {
          hash: cred.pinHash,
          salt: cred.pinSalt,
          iterations: cred.pinIterations,
        });
        if (!pinValid && cred.tempPinHash && Number(cred.tempPinExpiresAtMs) > nowMs) {
          matchedTemp = await verifyPinPbkdf2(pin, pepper, {
            hash: cred.tempPinHash,
            salt: cred.tempPinSalt,
            iterations: cred.tempPinIterations,
          });
        }

        if (!pinValid && !matchedTemp) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterFailure(throttle, nowMs));
          await logSecurityEvent(projectId, accessToken, {
            type: 'signin_phone_failed',
            phone,
            uid: cred.uid,
            status: 'failed',
          });
          return jsonResponse({ error: 'رقم الهاتف أو الرمز السري غير صحيح.' }, 401, origin);
        }

        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterSuccess(nowMs));
        const userDoc = await getFsDoc(projectId, accessToken, `users/${cred.uid}`);
        if (isCallerBlocked(userDoc)) {
          await logSecurityEvent(projectId, accessToken, {
            type: 'signin_phone_blocked_suspended',
            uid: cred.uid,
            phone,
            status: 'blocked',
          });
          return jsonResponse({ error: 'تم إيقاف هذا الحساب مؤقتاً — يرجى التواصل مع الإدارة.' }, 403, origin);
        }
        const customToken = await createFirebaseCustomToken(env, cred.uid, {
          role: userDoc?.role || 'customer',
          authProvider: 'phone_pin',
        });
        await logSecurityEvent(projectId, accessToken, {
          type: matchedTemp ? 'signin_temp_pin' : 'signin_phone',
          uid: cred.uid,
          phone,
          status: 'success',
        });
        return jsonResponse({
          customToken,
          uid: cred.uid,
          usedTempPin: matchedTemp,
          phoneVerified: Boolean(userDoc?.phoneVerified),
        }, 200, origin);
      }

      // ── 3) POST /request-phone-otp ─────────────────────────────────────────
      if (pathname === '/request-phone-otp') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) {
          return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        }
        const cfgDoc = await getFsDoc(projectId, accessToken, 'app_config/phone_verification');
        const autoEnabled = cfgDoc?.auto_phone_otp_enabled === true;
        if (!autoEnabled) {
          return jsonResponse({
            error: 'التحقق الآلي عبر واتساب غير مفعّل حالياً — استخدم زر «توثيق عبر واتساب» اليدوي.',
            code: 'AUTO_OTP_DISABLED',
            manualEnabled: cfgDoc?.manual_verification_enabled ?? DEFAULT_PHONE_VERIFICATION_CONFIG.manual_verification_enabled,
          }, 403, origin);
        }
        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const phone = normalizePhone(body?.phone || userDoc?.phone || userDoc?.phoneNormalized);
        if (!isValidPhone(phone)) {
          return jsonResponse({ error: 'رقم الهاتف غير صالح.' }, 400, origin);
        }
        const throttleRef = `auth_throttle/otp_${phone}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs, { checkHourlyRequests: true });
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        const otpCode = generateRandomDigits(6);
        const otpHash = await sha256Hex(`${otpCode}:${caller.uid}:${pepper}`);
        await patchFsDoc(projectId, accessToken, `phone_verifications/${caller.uid}`, {
          uid: caller.uid,
          phone,
          otpHash,
          expiresAtMs: nowMs + OTP_TTL_MS,
          attempts: 0,
          createdAt: nowIso,
        });
        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
        await sendWhatsAppOtpTemplate(env, phone, otpCode);
        await logSecurityEvent(projectId, accessToken, {
          type: 'request_phone_otp',
          uid: caller.uid,
          phone,
          status: 'sent',
        });
        return jsonResponse({ sent: true, expiresInSec: OTP_TTL_MS / 1000 }, 200, origin);
      }

      // ── 4) POST /verify-phone-otp ──────────────────────────────────────────
      if (pathname === '/verify-phone-otp') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) {
          return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        }
        const code = toLatinDigits(body?.code).trim();
        if (!/^\d{4,6}$/.test(code)) {
          return jsonResponse({ error: 'رمز التحقق غير صالح.' }, 400, origin);
        }
        const ver = await getFsDoc(projectId, accessToken, `phone_verifications/${caller.uid}`);
        if (!ver || Number(ver.expiresAtMs) < nowMs) {
          return jsonResponse({ error: 'انتهت صلاحية رمز التحقق — أعد طلبه.' }, 400, origin);
        }
        const expectedHash = await sha256Hex(`${code}:${caller.uid}:${pepper}`);
        if (!timingSafeEqualStr(expectedHash, ver.otpHash)) {
          await patchFsDoc(projectId, accessToken, `phone_verifications/${caller.uid}`, {
            attempts: (Number(ver.attempts) || 0) + 1,
          }, ['attempts']);
          return jsonResponse({ error: 'رمز التحقق غير صحيح.' }, 401, origin);
        }
        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const usesLeft = Number(userDoc?.goldenTrialUsesLeft ?? 3);
        const expiryIso = new Date(nowMs + GOLDEN_TRIAL_MS).toISOString();
        const updates = {
          phoneVerified: true,
          updatedAt: nowIso,
          ...(usesLeft > 0 ? { goldenTrialExpiry: expiryIso, trialStartedAt: nowIso } : {}),
        };
        await patchFsDoc(projectId, accessToken, `users/${caller.uid}`, updates, Object.keys(updates));
        await patchFsDoc(projectId, accessToken, `phone_verifications/${caller.uid}`, {
          expiresAtMs: 0,
          verifiedAt: nowIso,
        }, ['expiresAtMs', 'verifiedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'verify_phone_otp',
          uid: caller.uid,
          status: 'success',
        });
        return jsonResponse({ phoneVerified: true, goldenTrialExpiry: usesLeft > 0 ? expiryIso : null }, 200, origin);
      }

      // ── 5) POST /verify-phone-manual (admin / cs) ──────────────────────────
      if (pathname === '/verify-phone-manual') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const staffDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isStaffRole(staffDoc?.role, staffDoc?.roles)) {
          return jsonResponse({ error: 'صلاحية الإدارة أو خدمة العملاء مطلوبة.' }, 403, origin);
        }
        const targetUid = String(body?.targetUid || '').trim();
        if (!targetUid) return jsonResponse({ error: 'targetUid مطلوب.' }, 400, origin);
        const targetDoc = await getFsDoc(projectId, accessToken, `users/${targetUid}`);
        if (!targetDoc) return jsonResponse({ error: 'المستخدم غير موجود.' }, 404, origin);

        const usesLeft = Number(targetDoc.goldenTrialUsesLeft ?? 3);
        const expiryIso = new Date(nowMs + GOLDEN_TRIAL_MS).toISOString();
        const updates = {
          phoneVerified: true,
          phoneVerifiedBy: caller.uid,
          phoneVerifiedAt: nowIso,
          updatedAt: nowIso,
          ...(usesLeft > 0 ? { goldenTrialExpiry: expiryIso, trialStartedAt: nowIso } : {}),
        };
        await patchFsDoc(projectId, accessToken, `users/${targetUid}`, updates, Object.keys(updates));
        await logSecurityEvent(projectId, accessToken, {
          type: 'verify_phone_manual',
          uid: targetUid,
          actorUid: caller.uid,
          phone: targetDoc.phone || '',
          status: 'success',
        });
        return jsonResponse({ verified: true, targetUid, goldenTrialExpiry: usesLeft > 0 ? expiryIso : null }, 200, origin);
      }

      // ── 6) POST /biometric-enable ──────────────────────────────────────────
      if (pathname === '/biometric-enable') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        const deviceId = String(request.headers.get('X-Device-Id') || body?.deviceId || '').trim().slice(0, 100);
        const pin = toLatinDigits(body?.pin).trim();
        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const phone = normalizePhone(userDoc?.phone || userDoc?.phoneNormalized || body?.phone);

        // Require PIN verification if phone credential exists
        if (phone && isValidPhone(phone)) {
          const cred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
          if (cred && cred.uid && cred.uid !== caller.uid) {
            return jsonResponse({ error: 'رقم الهاتف مرتبط بحساب آخر.' }, 409, origin);
          }
          if (cred && cred.pinHash) {
            const ok = await verifyPinPbkdf2(pin, pepper, {
              hash: cred.pinHash,
              salt: cred.pinSalt,
              iterations: cred.pinIterations,
            });
            if (!ok) {
              return jsonResponse({ error: 'الرمز السري (PIN) غير صحيح لتفعيل البصمة.' }, 401, origin);
            }
          } else if (isValidPin(pin)) {
            const pinData = await hashPinPbkdf2(pin, pepper);
            await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
              uid: caller.uid,
              phone,
              phoneE164: toE164(phone),
              pinHash: pinData.hash,
              pinSalt: pinData.salt,
              pinIterations: pinData.iterations,
              pinAlgo: pinData.algo,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          } else {
            return jsonResponse({ error: 'يرجى إنشاء رمز سري (PIN) من 4 أرقام لتفعيل البصمة.' }, 400, origin);
          }
        }

        const biometricSecret = generateHexSecret(32); // 256-bit random secret
        const secretHash = await sha256Hex(`${biometricSecret}:${pepper}`);
        await patchFsDoc(projectId, accessToken, `biometric_credentials/${caller.uid}`, {
          uid: caller.uid,
          secretHash,
          deviceId,
          active: true,
          createdAt: nowIso,
          revokedAt: null,
        });
        await patchFsDoc(projectId, accessToken, `users/${caller.uid}`, {
          biometricEnabled: true,
          hasPin: true,
          updatedAt: nowIso,
        }, ['biometricEnabled', 'hasPin', 'updatedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'biometric_enable',
          uid: caller.uid,
          deviceId,
          status: 'success',
        });
        return jsonResponse({ biometricSecret, enabled: true }, 200, origin);
      }

      // ── 7) POST /biometric-signin ──────────────────────────────────────────
      if (pathname === '/biometric-signin') {
        const uid = String(body?.uid || '').trim();
        const biometricSecret = String(body?.biometricSecret || '').trim();
        if (!uid || biometricSecret.length < 32) {
          return jsonResponse({ error: 'بيانات الدخول بالبصمة غير صالحة.' }, 400, origin);
        }
        const throttleRef = `auth_throttle/bio_${uid}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs);
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }
        const bioDoc = await getFsDoc(projectId, accessToken, `biometric_credentials/${uid}`);
        const candidateHash = await sha256Hex(`${biometricSecret}:${pepper}`);
        if (!bioDoc || bioDoc.active !== true || !timingSafeEqualStr(candidateHash, bioDoc.secretHash)) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterFailure(throttle, nowMs));
          await logSecurityEvent(projectId, accessToken, {
            type: 'biometric_signin_failed',
            uid,
            status: 'failed',
          });
          return jsonResponse({ error: 'تم إبطال أو انتهاء صلاحية الدخول بالبصمة — سجل دخولك بالرمز السري.' }, 401, origin);
        }
        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterSuccess(nowMs));
        const userDoc = await getFsDoc(projectId, accessToken, `users/${uid}`);
        if (isCallerBlocked(userDoc)) {
          return jsonResponse({ error: 'تم إيقاف هذا الحساب مؤقتاً — يرجى التواصل مع الإدارة.' }, 403, origin);
        }
        const customToken = await createFirebaseCustomToken(env, uid, {
          role: userDoc?.role || 'customer',
          authProvider: 'biometric',
        });
        await logSecurityEvent(projectId, accessToken, {
          type: 'biometric_signin',
          uid,
          status: 'success',
        });
        return jsonResponse({ customToken, uid }, 200, origin);
      }

      // ── 8) POST /biometric-revoke ──────────────────────────────────────────
      if (pathname === '/biometric-revoke') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        const requestedUid = String(body?.targetUid || caller.uid).trim();
        let targetUid = caller.uid;
        if (requestedUid !== caller.uid) {
          const staffDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
          if (!isStaffRole(staffDoc?.role, staffDoc?.roles)) {
            return jsonResponse({ error: 'غير مصرح.' }, 403, origin);
          }
          targetUid = requestedUid;
        }
        await patchFsDoc(projectId, accessToken, `biometric_credentials/${targetUid}`, {
          active: false,
          revokedAt: nowIso,
        }, ['active', 'revokedAt']);
        await patchFsDoc(projectId, accessToken, `users/${targetUid}`, {
          biometricEnabled: false,
          updatedAt: nowIso,
        }, ['biometricEnabled', 'updatedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'biometric_revoke',
          uid: targetUid,
          actorUid: caller.uid,
          status: 'success',
        });
        return jsonResponse({ revoked: true, targetUid }, 200, origin);
      }

      // ── 9) POST /smart-reset-verify ────────────────────────────────────────
      if (pathname === '/smart-reset-verify') {
        const phone = normalizePhone(body?.phone);
        const fullName = String(body?.fullName || '').trim();
        const city = String(body?.city || '').trim();
        const address = String(body?.address || body?.addressLine || '').trim();
        if (!isValidPhone(phone) || fullName.length < 3) {
          return jsonResponse({ error: 'رقم الجوال والاسم الكامل مطلوبان.' }, 400, origin);
        }
        const throttleRef = `auth_throttle/reset_${phone}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs, { checkHourlyRequests: true });
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
        const cred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (!cred) {
          // Generic message to prevent phone enumeration
          return jsonResponse({
            autoApproved: false,
            ticketCreated: true,
            message: 'تم استلام طلب الاستعادة وسيتم مراجعته من خدمة العملاء.',
          }, 200, origin);
        }
        const uid = cred.uid;
        const [userDoc, walletDoc, lastOrder] = await Promise.all([
          getFsDoc(projectId, accessToken, `users/${uid}`),
          getFsDoc(projectId, accessToken, `wallets/${uid}`),
          queryLastUserOrder(projectId, accessToken, uid),
        ]);
        const accountFullName =
          userDoc?.fullName ||
          `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`.trim();
        const decision = evaluateSmartResetPolicy({
          inputPhone: phone,
          inputFullName: fullName,
          inputCity: city,
          inputAddress: address,
          inputLastOrderNo: body?.lastOrderNo,
          inputLastOrderAmountSar: body?.lastOrderAmountSar,
          accountPhone: userDoc?.phone || phone,
          accountFullName,
          accountCity: userDoc?.city || '',
          accountAddress: userDoc?.addressLine || '',
          walletBalanceSar: Number(walletDoc?.balanceSar) || 0,
          hasOrders: Boolean(lastOrder),
          isVipOrScannerUnlocked:
            userDoc?.customerTier === 'vip_delegate' || userDoc?.isScannerUnlocked === true,
          lastOrderNo: lastOrder?.orderNo || '',
          lastOrderAmountSar: lastOrder?.totalSar ?? null,
        });

        if (decision.autoApprove) {
          const tempPin = generateRandomDigits(4);
          const tempPinData = await hashPinPbkdf2(tempPin, pepper);
          const expiresAtMs = nowMs + TEMP_PIN_TTL_MS;
          await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
            tempPinHash: tempPinData.hash,
            tempPinSalt: tempPinData.salt,
            tempPinIterations: tempPinData.iterations,
            tempPinExpiresAtMs: expiresAtMs,
            updatedAt: nowIso,
          }, ['tempPinHash', 'tempPinSalt', 'tempPinIterations', 'tempPinExpiresAtMs', 'updatedAt']);
          await logSecurityEvent(projectId, accessToken, {
            type: 'smart_reset_auto_approved',
            uid,
            phone,
            status: 'success',
          });
          return jsonResponse({
            autoApproved: true,
            tempPin,
            expiresInSec: TEMP_PIN_TTL_MS / 1000,
          }, 200, origin);
        }

        // Route to manual CS ticket
        await patchFsDoc(projectId, accessToken, `pin_reset_tickets/${uid}`, {
          uid,
          phone: toE164(phone),
          inputFullName: fullName,
          inputCity: city,
          inputAddress: address,
          status: 'pending_review',
          highRiskAccount: decision.highRiskAccount,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        await logSecurityEvent(projectId, accessToken, {
          type: 'smart_reset_ticket_created',
          uid,
          phone,
          status: 'pending_review',
        });
        return jsonResponse({
          autoApproved: false,
          ticketCreated: true,
          message: 'تم رفع طلب استعادة الرمز إلى خدمة العملاء للمراجعة والتواصل عبر واتساب.',
        }, 200, origin);
      }

      // ── 10) POST /set-new-pin ──────────────────────────────────────────────
      if (pathname === '/set-new-pin') {
        const newPin = toLatinDigits(body?.newPin).trim();
        const confirmPin = toLatinDigits(body?.confirmPin ?? newPin).trim();
        if (!isValidPin(newPin) || newPin !== confirmPin) {
          return jsonResponse({ error: 'الرمز الجديد يجب أن يكون 4 أرقام ومتطابقاً.' }, 400, origin);
        }

        const caller = await verifyCallerIdToken(request, projectId);
        let uid = caller?.uid || '';
        let phone = normalizePhone(body?.phone);
        let authorized = Boolean(caller);

        if (!authorized) {
          const tempPin = toLatinDigits(body?.tempPin).trim();
          if (!isValidPhone(phone) || !isValidPin(tempPin)) {
            return jsonResponse({ error: 'بيانات التحقق غير صالحة.' }, 400, origin);
          }
          const cred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
          if (cred && Number(cred.tempPinExpiresAtMs) > nowMs && cred.tempPinHash) {
            const ok = await verifyPinPbkdf2(tempPin, pepper, {
              hash: cred.tempPinHash,
              salt: cred.tempPinSalt,
              iterations: cred.tempPinIterations,
            });
            if (ok) {
              authorized = true;
              uid = cred.uid;
            }
          }
        } else if (!phone) {
          const userDoc = await getFsDoc(projectId, accessToken, `users/${uid}`);
          phone = normalizePhone(userDoc?.phone || userDoc?.phoneNormalized || `967${uid}`);
        }

        if (!authorized || !uid || !isValidPhone(phone)) {
          return jsonResponse({ error: 'رمز الاستعادة المؤقت غير صالح أو منتهي الصلاحية.' }, 401, origin);
        }

        const existingTargetCred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (existingTargetCred && existingTargetCred.uid && existingTargetCred.uid !== uid) {
          return jsonResponse({ error: 'رقم الهاتف مرتبط بحساب آخر.' }, 409, origin);
        }

        const pinData = await hashPinPbkdf2(newPin, pepper);
        await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
          uid,
          phone,
          phoneE164: toE164(phone),
          pinHash: pinData.hash,
          pinSalt: pinData.salt,
          pinIterations: pinData.iterations,
          pinAlgo: pinData.algo,
          tempPinHash: null,
          tempPinSalt: null,
          tempPinExpiresAtMs: 0,
          updatedAt: nowIso,
        });
        await patchFsDoc(projectId, accessToken, `biometric_credentials/${uid}`, {
          active: false,
          revokedAt: nowIso,
        }, ['active', 'revokedAt']);
        await patchFsDoc(projectId, accessToken, `users/${uid}`, {
          hasPin: true,
          biometricEnabled: false,
          updatedAt: nowIso,
        }, ['hasPin', 'biometricEnabled', 'updatedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'set_new_pin',
          uid,
          phone,
          status: 'success',
        });
        return jsonResponse({ updated: true, biometricRevoked: true }, 200, origin);
      }

      // ── 11) POST /change-pin ───────────────────────────────────────────────
      if (pathname === '/change-pin') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        const oldPin = toLatinDigits(body?.oldPin || '').trim();
        const newPin = toLatinDigits(body?.newPin || '').trim();
        const confirmPin = toLatinDigits(body?.confirmPin ?? newPin).trim();
        if (!isValidPin(newPin) || newPin !== confirmPin) {
          return jsonResponse({ error: 'الرمز الجديد يجب أن يكون 4 أرقام ومتطابقاً.' }, 400, origin);
        }
        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const phone = normalizePhone(body?.phone || userDoc?.phone || userDoc?.phoneNormalized);
        if (!isValidPhone(phone)) {
          return jsonResponse({ error: 'أضف رقم جوال صالح لحسابك أولاً.' }, 400, origin);
        }
        const cred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (cred && cred.uid && cred.uid !== caller.uid) {
          return jsonResponse({ error: 'رقم الهاتف مرتبط بحساب آخر.' }, 409, origin);
        }
        if (cred && cred.pinHash) {
          if (!isValidPin(oldPin)) {
            return jsonResponse({ error: 'الرمز السري الحالي مطلوب.' }, 400, origin);
          }
          const ok = await verifyPinPbkdf2(oldPin, pepper, {
            hash: cred.pinHash,
            salt: cred.pinSalt,
            iterations: cred.pinIterations,
          });
          if (!ok) {
            return jsonResponse({ error: 'الرمز السري الحالي غير صحيح.' }, 401, origin);
          }
        }
        const pinData = await hashPinPbkdf2(newPin, pepper);
        await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
          uid: caller.uid,
          phone,
          phoneE164: toE164(phone),
          pinHash: pinData.hash,
          pinSalt: pinData.salt,
          pinIterations: pinData.iterations,
          pinAlgo: pinData.algo,
          updatedAt: nowIso,
        });
        await patchFsDoc(projectId, accessToken, `biometric_credentials/${caller.uid}`, {
          active: false,
          revokedAt: nowIso,
        }, ['active', 'revokedAt']);
        await patchFsDoc(projectId, accessToken, `users/${caller.uid}`, {
          hasPin: true,
          biometricEnabled: false,
          updatedAt: nowIso,
        }, ['hasPin', 'biometricEnabled', 'updatedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'change_pin',
          uid: caller.uid,
          phone,
          status: 'success',
        });
        return jsonResponse({ updated: true, biometricRevoked: true }, 200, origin);
      }

      // ── 12) POST /admin/create-temp-pin ────────────────────────────────────
      if (pathname === '/admin/create-temp-pin') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const staffDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isStaffRole(staffDoc?.role, staffDoc?.roles)) {
          return jsonResponse({ error: 'صلاحية الإدارة أو خدمة العملاء مطلوبة.' }, 403, origin);
        }
        const targetUid = String(body?.targetUid || '').trim();
        if (!targetUid) return jsonResponse({ error: 'targetUid مطلوب.' }, 400, origin);
        const targetDoc = await getFsDoc(projectId, accessToken, `users/${targetUid}`);
        const phone = normalizePhone(body?.phone || targetDoc?.phone || targetDoc?.phoneNormalized);
        if (!isValidPhone(phone)) return jsonResponse({ error: 'رقم الهاتف غير صالح.' }, 400, origin);

        const tempPin = generateRandomDigits(4);
        const tempPinData = await hashPinPbkdf2(tempPin, pepper);
        const expiresAtMs = nowMs + TEMP_PIN_TTL_MS;
        await patchFsDoc(projectId, accessToken, `auth_credentials/${phone}`, {
          uid: targetUid,
          phone,
          phoneE164: toE164(phone),
          tempPinHash: tempPinData.hash,
          tempPinSalt: tempPinData.salt,
          tempPinIterations: tempPinData.iterations,
          tempPinExpiresAtMs: expiresAtMs,
          updatedAt: nowIso,
        }, ['uid', 'phone', 'phoneE164', 'tempPinHash', 'tempPinSalt', 'tempPinIterations', 'tempPinExpiresAtMs', 'updatedAt']);
        await patchFsDoc(projectId, accessToken, `pin_reset_tickets/${targetUid}`, {
          status: 'temp_pin_issued',
          issuedBy: caller.uid,
          issuedAt: nowIso,
          expiresAtMs,
          updatedAt: nowIso,
        }, ['status', 'issuedBy', 'issuedAt', 'expiresAtMs', 'updatedAt']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'admin_create_temp_pin',
          uid: targetUid,
          actorUid: caller.uid,
          phone,
          status: 'success',
        });
        return jsonResponse({ tempPin, expiresInSec: TEMP_PIN_TTL_MS / 1000, phone: toE164(phone) }, 200, origin);
      }

      // ── 12b) POST /set-phone (Batch 1.1: إضافة/تحديث رقم الهاتف لمستخدم Google) ──
      if (pathname === '/set-phone') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);

        const phone = normalizePhone(body?.phone);
        if (!isValidPhone(phone)) {
          return jsonResponse({ error: 'أدخل رقم هاتف يمني صحيحاً.' }, 400, origin);
        }

        const throttleRef = `auth_throttle/setphone_${caller.uid}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs, { checkHourlyRequests: true });
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        const existingCred = await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`);
        if (existingCred && existingCred.uid && existingCred.uid !== caller.uid) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
          return jsonResponse({ error: 'رقم الهاتف مرتبط بحساب آخر.' }, 409, origin);
        }
        const otherUserId = await findOtherUserByPhone(projectId, accessToken, phone, caller.uid);
        if (otherUserId) {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
          return jsonResponse({ error: 'رقم الهاتف مرتبط بحساب آخر.' }, 409, origin);
        }

        const phoneE164 = toE164(phone);
        const verifyCode = generateRandomDigits(4);
        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
        await patchFsDoc(projectId, accessToken, `users/${caller.uid}`, {
          phone: phoneE164,
          phoneNormalized: phone,
          phoneVerified: false,
          verifyCode,
          updatedAt: nowIso,
        }, ['phone', 'phoneNormalized', 'phoneVerified', 'verifyCode', 'updatedAt']);

        await logSecurityEvent(projectId, accessToken, {
          type: 'set_phone',
          uid: caller.uid,
          phone,
          status: 'success',
        });

        return jsonResponse({
          ok: true,
          phone: phoneE164,
          phoneNormalized: phone,
          phoneVerified: false,
          verifyCode,
        }, 200, origin);
      }

      // ── 12c) POST /ensure-verify-code (Batch 1.1: إصدار/استرجاع كود التوثيق) ──
      if (pathname === '/ensure-verify-code') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);

        const throttleRef = `auth_throttle/ensurecode_${caller.uid}`;
        const throttle = await getFsDoc(projectId, accessToken, throttleRef);
        const tCheck = evaluateThrottle(throttle, nowMs, { checkHourlyRequests: true });
        if (!tCheck.allowed) {
          return jsonResponse({ error: tCheck.reason, code: tCheck.code }, 429, origin);
        }

        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const decision = evaluateEnsureVerifyCode(userDoc);
        if (decision.action === 'missing_phone') {
          await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
          return jsonResponse({ error: decision.error }, 400, origin);
        }

        await patchFsDoc(projectId, accessToken, throttleRef, nextThrottleAfterRequest(throttle, nowMs));
        if (decision.action === 'reuse') {
          await logSecurityEvent(projectId, accessToken, {
            type: 'ensure_verify_code',
            uid: caller.uid,
            phone: decision.phone,
            status: 'reused',
          });
          return jsonResponse({
            ok: true,
            verifyCode: decision.verifyCode,
            reused: true,
          }, 200, origin);
        }

        const verifyCode = generateRandomDigits(4);
        await patchFsDoc(projectId, accessToken, `users/${caller.uid}`, {
          verifyCode,
          phoneNormalized: decision.phone,
          updatedAt: nowIso,
        }, ['verifyCode', 'phoneNormalized', 'updatedAt']);

        await logSecurityEvent(projectId, accessToken, {
          type: 'ensure_verify_code',
          uid: caller.uid,
          phone: decision.phone,
          status: 'generated',
        });

        return jsonResponse({
          ok: true,
          verifyCode,
          reused: false,
        }, 200, origin);
      }

      // ── 12d) POST /admin/update-currency-rates (Batch 2: أسعار الصرف الديناميكية) ──
      if (pathname === '/admin/update-currency-rates') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const role = String(callerDoc?.role || '').toLowerCase();
        const roles = Array.isArray(callerDoc?.roles) ? callerDoc.roles.map((r) => String(r).toLowerCase()) : [];
        const isAdminCaller = ['admin', 'manager', 'owner'].includes(role) ||
          roles.some((r) => ['admin', 'manager', 'owner'].includes(r));
        if (!isAdminCaller) {
          return jsonResponse({ error: 'صلاحية الإدارة مطلوبة لتعديل أسعار الصرف.' }, 403, origin);
        }
        const northRate = Number(body?.northRate);
        const southRate = Number(body?.southRate);
        if (!Number.isFinite(northRate) || northRate <= 0 || !Number.isFinite(southRate) || southRate <= 0) {
          return jsonResponse({ error: 'يجب إدخال أسعار صرف موجبة وصحيحة.' }, 400, origin);
        }
        const cleanNorth = round2(northRate);
        const cleanSouth = round2(southRate);
        await patchFsDoc(projectId, accessToken, 'app_config/currency_rates', {
          northRate: cleanNorth,
          southRate: cleanSouth,
          updatedAt: nowIso,
          updatedBy: caller.uid,
        }, ['northRate', 'southRate', 'updatedAt', 'updatedBy']);
        await logSecurityEvent(projectId, accessToken, {
          type: 'update_currency_rates',
          uid: caller.uid,
          actorUid: caller.uid,
          northRate: cleanNorth,
          southRate: cleanSouth,
          status: 'success',
        });
        return jsonResponse({
          ok: true,
          northRate: cleanNorth,
          southRate: cleanSouth,
          updatedAt: nowIso,
          updatedBy: caller.uid,
        }, 200, origin);
      }

      // ── 13) POST /wallet-checkout ──────────────────────────────────────────
      if (pathname === '/wallet-checkout') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'يجب تسجيل الدخول أولاً.' }, 401, origin);

        const checkoutRequestId = String(body?.checkoutRequestId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const amountSar = round2(Number(body?.amountSar) || 0);
        const orderId = String(body?.orderId || `ord_${checkoutRequestId || Date.now()}`).trim();
        const orderData = body?.orderData && typeof body.orderData === 'object' ? body.orderData : null;
        if (!checkoutRequestId || amountSar <= 0) {
          return jsonResponse({ error: 'checkoutRequestId ومبلغ الخصم مطلوبان.' }, 400, origin);
        }

        // Idempotency check
        const txId = `wchk_${checkoutRequestId}`;
        const existingTx = await getFsDoc(projectId, accessToken, `wallet_transactions/${txId}`);
        if (existingTx) {
          const wNow = await getFsDoc(projectId, accessToken, `wallets/${caller.uid}`);
          return jsonResponse({
            success: true,
            idempotent: true,
            orderId: existingTx.orderId || orderId,
            remainingBalanceSar: round2(Number(wNow?.balanceSar) || 0),
          }, 200, origin);
        }

        // Verify biometricSecret if biometric enabled, else verify PIN
        const bioDoc = await getFsDoc(projectId, accessToken, `biometric_credentials/${caller.uid}`);
        const userDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (userDoc?.phoneVerified !== true) {
          return jsonResponse({ error: 'يجب توثيق رقم الهاتف أولاً قبل استخدام المحفظة.' }, 403, origin);
        }

        let authMethod = 'pin';
        if (bioDoc?.active === true) {
          const bioSecret = String(body?.biometricSecret || '').trim();
          const candHash = await sha256Hex(`${bioSecret}:${pepper}`);
          if (bioSecret.length >= 32 && timingSafeEqualStr(candHash, bioDoc.secretHash)) {
            authMethod = 'biometric';
          } else {
            return jsonResponse({ error: 'التحقق بالبصمة مطلوب لإتمام الدفع من المحفظة.' }, 401, origin);
          }
        } else {
          const pin = toLatinDigits(body?.pin || '').trim();
          const phone = normalizePhone(userDoc?.phone || userDoc?.phoneNormalized);
          const cred = phone ? await getFsDoc(projectId, accessToken, `auth_credentials/${phone}`) : null;
          if (!cred || !cred.pinHash) {
            return jsonResponse({ error: 'يرجى إنشاء رمز سري (PIN) للمحفظة أولاً.' }, 403, origin);
          }
          const ok = await verifyPinPbkdf2(pin, pepper, {
            hash: cred.pinHash,
            salt: cred.pinSalt,
            iterations: cred.pinIterations,
          });
          if (!ok) {
            return jsonResponse({ error: 'الرمز السري (PIN) غير صحيح.' }, 401, origin);
          }
        }

        // Firestore REST atomic commit transaction (beginTransaction -> read -> commit)
        const base = fsBase(projectId);
        const beginRes = await fetch(`${base}:beginTransaction`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });
        if (!beginRes.ok) throw new Error('Failed to start Firestore transaction');
        const { transaction } = await beginRes.json();

        const walletReadRes = await fetch(`${base}/wallets/${caller.uid}?transaction=${encodeURIComponent(transaction)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const rollbackTx = async () => {
          try {
            await fetch(`${base}:rollback`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ transaction }),
            });
          } catch {}
        };
        if (!walletReadRes.ok) {
          await rollbackTx();
          return jsonResponse({ error: 'رصيد المحفظة غير متوفر.' }, 400, origin);
        }
        const walletData = fromFsDoc(await walletReadRes.json()) || {};
        const currentBal = round2(Number(walletData.balanceSar) || 0);
        if (currentBal + 0.001 < amountSar) {
          await rollbackTx();
          return jsonResponse({ error: 'رصيد المحفظة غير كافٍ لإتمام هذه العملية.' }, 400, origin);
        }
        const nextBal = round2(Math.max(0, currentBal - amountSar));
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const writes = [
          {
            update: {
              name: `${dbPrefix}/wallets/${caller.uid}`,
              fields: toFsFields({ userId: caller.uid, uid: caller.uid, balanceSar: nextBal, updatedAt: nowIso }),
            },
            updateMask: { fieldPaths: ['userId', 'uid', 'balanceSar', 'updatedAt'] },
          },
          {
            update: {
              name: `${dbPrefix}/wallet_transactions/${txId}`,
              fields: toFsFields({
                uid: caller.uid,
                userId: caller.uid,
                type: 'debit',
                amountSar,
                balanceBeforeSar: currentBal,
                balanceAfterSar: nextBal,
                orderId,
                checkoutRequestId,
                reasonAr: 'دفع طلب من المحفظة',
                authMethod,
                createdAt: nowIso,
              }),
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_w_${checkoutRequestId}`,
              fields: toFsFields({
                type: 'wallet_checkout',
                uid: caller.uid,
                orderId,
                amountSar,
                authMethod,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        if (orderData) {
          const checkoutOrderPayload = {
            ...orderData,
            userId: caller.uid,
            walletUsedSar: amountSar,
            termsAcceptedAt: orderData.termsAcceptedAt || nowIso,
            updatedAt: nowIso,
          };
          if (checkoutOrderPayload.status === 'processing' && !checkoutOrderPayload.confirmedAt) {
            checkoutOrderPayload.confirmedAt = nowIso;
            checkoutOrderPayload.canCancelUntil = new Date(Date.now() + CANCEL_WINDOW_MS).toISOString();
          }
          writes.push({
            update: {
              name: `${dbPrefix}/orders/${orderId}`,
              fields: toFsFields(checkoutOrderPayload),
            },
          });
        }

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const err = await commitRes.text();
          throw new Error(`Wallet transaction commit failed (${commitRes.status}): ${err.slice(0, 200)}`);
        }

        return jsonResponse({
          success: true,
          orderId,
          debitedSar: amountSar,
          remainingBalanceSar: nextBal,
          authMethod,
        }, 200, origin);
      }

      // Atomic OOS wallet refund (customer owner OR finance/admin/CS role).
      // Security: strictly ignores any client-supplied amountSar/targetUid and derives values from orders/{orderId}.
      if (pathname === '/wallet-oos-refund') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) {
          return jsonResponse({ error: 'معرّف الطلب مطلوب.' }, 400, origin);
        }

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const base = fsBase(projectId);
        const beginRes = await fetch(`${base}:beginTransaction`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });
        if (!beginRes.ok) throw new Error('Failed to start Firestore transaction');
        const { transaction } = await beginRes.json();
        const rollbackTx = async () => {
          try {
            await fetch(`${base}:rollback`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ transaction }),
            });
          } catch {}
        };

        const txId = `${orderId}_oos_refund`;
        const orderReadRes = await fetch(`${base}/orders/${orderId}?transaction=${encodeURIComponent(transaction)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (orderReadRes.status === 404) {
          await rollbackTx();
          return jsonResponse({ error: 'الطلب غير موجود.' }, 404, origin);
        }
        if (!orderReadRes.ok) {
          await rollbackTx();
          throw new Error(`Failed to read order (${orderReadRes.status})`);
        }
        const orderData = fromFsDoc(await orderReadRes.json());

        const txReadRes = await fetch(`${base}/wallet_transactions/${txId}?transaction=${encodeURIComponent(transaction)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const existingTx = txReadRes.ok ? fromFsDoc(await txReadRes.json()) : null;

        const decision = evaluateOosWalletRefund({
          orderId,
          orderData,
          callerUid: caller.uid,
          callerRole: callerDoc?.role,
          callerRoles: callerDoc?.roles,
          existingTx,
          nowIso,
        });
        if (!decision.ok) {
          await rollbackTx();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const targetUid = decision.targetUid;
        const walletReadRes = await fetch(`${base}/wallets/${targetUid}?transaction=${encodeURIComponent(transaction)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const walletData = walletReadRes.ok ? (fromFsDoc(await walletReadRes.json()) || {}) : {};
        const currentBal = round2(Number(walletData.balanceSar) || 0);

        if (decision.idempotent) {
          await rollbackTx();
          return jsonResponse({
            refunded: true,
            idempotent: true,
            creditedNow: false,
            txId,
            amountSar: decision.refundSar,
            balanceSar: currentBal,
          }, 200, origin);
        }

        const nextBal = round2(currentBal + decision.refundSar);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const writes = [
          {
            update: {
              name: `${dbPrefix}/orders/${orderId}`,
              fields: toFsFields({
                items: decision.updatedItems,
                replacementStatus: 'refunded_to_wallet',
                replacementProposal: decision.updatedProposal,
                refundedTotalSar: decision.nextRefundedTotalSar,
                remainingLocal: decision.nextRemainingLocal,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: [
                'items',
                'replacementStatus',
                'replacementProposal',
                'refundedTotalSar',
                'remainingLocal',
                'updatedAt',
              ],
            },
          },
          {
            update: {
              name: `${dbPrefix}/wallets/${targetUid}`,
              fields: toFsFields({
                userId: targetUid,
                uid: targetUid,
                balanceSar: nextBal,
                lastRefundOrderId: orderId,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: ['userId', 'uid', 'balanceSar', 'lastRefundOrderId', 'updatedAt'],
            },
          },
          {
            update: {
              name: `${dbPrefix}/wallet_transactions/${txId}`,
              fields: toFsFields({
                uid: targetUid,
                userId: targetUid,
                type: 'refund',
                amountSar: decision.refundSar,
                amountLocal: decision.refundLocal,
                balanceBeforeSar: currentBal,
                balanceAfterSar: nextBal,
                orderId,
                orderNo: decision.orderNo,
                note: `استرداد قطعة نافدة (${decision.oldTitle}) — طلب ${decision.orderNo}`,
                reasonAr: 'استرداد قيمة قطعة غير متوفرة (OOS)',
                byName: caller.uid === targetUid ? 'العميل' : 'الإدارة',
                actorUid: caller.uid,
                createdAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_oos_${orderId}`,
              fields: toFsFields({
                type: 'wallet_oos_refund',
                uid: targetUid,
                actorUid: caller.uid,
                orderId,
                amountSar: decision.refundSar,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS') || errText.includes('ABORTED')) {
            const wNow = await getFsDoc(projectId, accessToken, `wallets/${targetUid}`);
            return jsonResponse({
              refunded: true,
              idempotent: true,
              creditedNow: false,
              txId,
              amountSar: decision.refundSar,
              balanceSar: round2(Number(wNow?.balanceSar) || currentBal),
            }, 200, origin);
          }
          throw new Error(`OOS refund commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        return jsonResponse({
          refunded: true,
          idempotent: false,
          creditedNow: true,
          txId,
          amountSar: decision.refundSar,
          balanceSar: nextBal,
        }, 200, origin);
      }

      // ── 14) POST /cancel-order ────────────────────────────────────────────
      // Atomic self-service cancellation for 'processing' orders within 24h of confirmedAt.
      // Never trusts client amount/currency/exchangeRate; never logs bank account numbers.
      if (pathname === '/cancel-order') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب مطلوب.' }, 400, origin);

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        // Firestore runQuery cannot execute inside a transaction — run BEFORE beginTransaction.
        const buyingBatchIdsFound = await queryBuyingBatchesByOrderId(projectId, accessToken, orderId);
        const pendingReceiptIds = await queryPendingReceiptIds(projectId, accessToken, orderId);
        const marketerCommIds = await queryMarketerCommissionsByOrderId(projectId, accessToken, orderId);

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);
        if (!orderData) {
          await rollback();
          return jsonResponse({ error: 'الطلب غير موجود.' }, 404, origin);
        }

        const txId = `${orderId}_refund`;
        const existingRefundTx = await readFsDocInTx(base, accessToken, `wallet_transactions/${txId}`, transaction);
        const nowMs = Date.now();
        const nowIsoLocal = new Date(nowMs).toISOString();

        const decision = evaluateCancelOrder({
          orderId,
          orderData,
          callerUid: caller.uid,
          buyingBatchIdsFound,
          existingRefundTx,
          refundMethod: body?.refundMethod ?? 'none',
          reason: body?.reason,
          reasonNote: body?.reasonNote ?? '',
          bankDetails: body?.bankDetails || {
            bankOrWalletName: body?.bankOrWalletName,
            payoutAccountNumber: body?.payoutAccountNumber,
            payoutAccountHolder: body?.payoutAccountHolder,
          },
          nowMs,
          nowIso: nowIsoLocal,
        });

        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        if (decision.idempotent) {
          await rollback();
          return jsonResponse({
            cancelled: true,
            idempotent: true,
            orderId: decision.orderId,
            refundStatus: decision.refundStatus,
            refundMethod: decision.effectiveMethod,
            amountSar: decision.amountSar,
            cancelledRemainingLocal: decision.cancelledRemainingLocal,
          }, 200, origin);
        }

        const year = new Date(nowMs).getUTCFullYear();
        let refundRefNo = '';
        let walletBeforeSar = 0;
        let walletAfterSar = 0;
        const writes = [];

        // Reject all pending receipts on the order atomically.
        for (const rcpId of pendingReceiptIds) {
          writes.push({
            update: {
              name: `${dbPrefix}/orders/${orderId}/receipts/${rcpId}`,
              fields: toFsFields({
                status: 'rejected',
                rejectReason: 'تم إلغاء الطلب من قبل العميل',
                reviewedBy: caller.uid,
                reviewedAt: nowIsoLocal,
              }),
            },
            updateMask: { fieldPaths: ['status', 'rejectReason', 'reviewedBy', 'reviewedAt'] },
          });
        }

        const existingTimeline = Array.isArray(orderData.timeline) ? orderData.timeline : [];
        const nextTimeline = [
          ...existingTimeline,
          {
            status: 'cancelled',
            at: nowIsoLocal,
            byName: 'العميل',
            note: `إلغاء ذاتي — ${decision.reason}${decision.reasonNote ? `: ${decision.reasonNote}` : ''}`,
          },
        ];

        const orderUpdate = {
          status: 'cancelled',
          cancelledAt: nowIsoLocal,
          cancelledBy: caller.uid,
          cancellationChannel: 'customer',
          cancellationReason: decision.reason,
          cancellationReasonNote: decision.reasonNote,
          cancelledRemainingLocal: decision.cancelledRemainingLocal,
          remainingLocal: 0,
          refundStatus: decision.refundStatus,
          refundMethod: decision.effectiveMethod,
          timeline: nextTimeline,
          updatedAt: nowIsoLocal,
        };
        const orderMask = [
          'status',
          'cancelledAt',
          'cancelledBy',
          'cancellationChannel',
          'cancellationReason',
          'cancellationReasonNote',
          'cancelledRemainingLocal',
          'remainingLocal',
          'refundStatus',
          'refundMethod',
          'timeline',
          'updatedAt',
        ];

        if (decision.effectiveMethod === 'wallet') {
          const walletData = (await readFsDocInTx(base, accessToken, `wallets/${decision.targetUid}`, transaction)) || {};
          walletBeforeSar = round2(Number(walletData.balanceSar) || 0);
          walletAfterSar = round2(walletBeforeSar + decision.amountSar);

          orderUpdate.refundedAt = nowIsoLocal;
          orderUpdate.refundedBy = 'system_wallet_refund';
          orderUpdate.refundedTotalSar = round2((Number(orderData.refundedTotalSar) || 0) + decision.amountSar);
          orderMask.push('refundedAt', 'refundedBy', 'refundedTotalSar');

          writes.push({
            update: {
              name: `${dbPrefix}/wallets/${decision.targetUid}`,
              fields: toFsFields({
                userId: decision.targetUid,
                uid: decision.targetUid,
                balanceSar: walletAfterSar,
                lastRefundOrderId: orderId,
                updatedAt: nowIsoLocal,
              }),
            },
            updateMask: { fieldPaths: ['userId', 'uid', 'balanceSar', 'lastRefundOrderId', 'updatedAt'] },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/wallet_transactions/${txId}`,
              fields: toFsFields({
                userId: decision.targetUid,
                uid: decision.targetUid,
                type: 'refund',
                amountSar: decision.amountSar,
                amountLocal: decision.paidTotalLocal,
                balanceBeforeSar: walletBeforeSar,
                balanceAfterSar: walletAfterSar,
                orderId,
                orderNo: decision.orderNo,
                reasonAr: 'استرداد تلقائي لإلغاء الطلب',
                note: `استرداد لإلغاء طلب ${decision.orderNo} (${decision.paidTotalLocal} ${decision.currency})`,
                actorUid: caller.uid,
                createdAt: nowIsoLocal,
              }),
            },
            currentDocument: { exists: false },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/security_logs/sec_wref_${orderId}`,
              fields: toFsFields({
                type: 'wallet_refund_completed',
                actorUid: caller.uid,
                uid: decision.targetUid,
                orderId,
                orderNo: decision.orderNo,
                amountSar: decision.amountSar,
                currency: decision.currency,
                exchangeRate: decision.exchangeRateUsed,
                status: 'success',
                createdAt: nowIsoLocal,
              }),
            },
          });
        } else if (decision.effectiveMethod === 'bank') {
          const counterDoc = await readFsDocInTx(base, accessToken, `counters/refunds_${year}`, transaction);
          const nextCounter = (Number(counterDoc?.value) || 0) + 1;
          refundRefNo = `RF-${year}-${String(nextCounter).padStart(4, '0')}`;
          const refundDocId = `${orderId}_${refundRefNo}`;

          writes.push({
            update: {
              name: `${dbPrefix}/counters/refunds_${year}`,
              fields: toFsFields({ value: nextCounter, updatedAt: nowIsoLocal }),
            },
            updateMask: { fieldPaths: ['value', 'updatedAt'] },
          });

          // Isolated sensitive bank details ONLY in refund_requests/{orderId}_{refundRefNo}.
          writes.push({
            update: {
              name: `${dbPrefix}/refund_requests/${refundDocId}`,
              fields: toFsFields({
                orderId,
                orderNo: decision.orderNo,
                userId: decision.targetUid,
                refundRefNo,
                source: 'order_cancel',
                status: 'pending_bank',
                amountSar: decision.amountSar,
                amountLocal: decision.paidTotalLocal,
                currency: decision.currency,
                exchangeRate: decision.exchangeRateUsed,
                bankOrWalletName: decision.sanitizedBank.bankOrWalletName,
                payoutAccountNumber: decision.sanitizedBank.payoutAccountNumber,
                payoutAccountHolder: decision.sanitizedBank.payoutAccountHolder,
                createdAt: nowIsoLocal,
                updatedAt: nowIsoLocal,
              }),
            },
            currentDocument: { exists: false },
          });

          // Non-sensitive summary on orders/{orderId}.refunds[] (NO bank fields!).
          const existingRefunds = Array.isArray(orderData.refunds) ? orderData.refunds : [];
          orderUpdate.refundRefNo = refundRefNo;
          orderUpdate.refunds = [
            ...existingRefunds,
            {
              id: `rf-${nowMs}`,
              refundRefNo,
              reason: decision.reason,
              reasonNote: decision.reasonNote,
              items: [],
              amountSar: decision.amountSar,
              amountLocal: decision.paidTotalLocal,
              currency: decision.currency.toUpperCase(),
              exchangeRate: decision.exchangeRateUsed,
              settlementMethod: 'bank',
              status: 'pending_bank',
              createdBy: 'العميل',
              createdAt: nowIsoLocal,
            },
          ];
          orderUpdate.refundedTotalSar = round2((Number(orderData.refundedTotalSar) || 0) + decision.amountSar);
          orderMask.push('refundRefNo', 'refunds', 'refundedTotalSar');

          writes.push({
            update: {
              name: `${dbPrefix}/staff_alerts/al_cancel_${orderId}`,
              fields: toFsFields({
                type: 'bank_refund_pending',
                target: 'admin',
                orderId,
                orderNo: decision.orderNo,
                refundRefNo,
                amountSar: decision.amountSar,
                amountLocal: decision.paidTotalLocal,
                currency: decision.currency,
                read: false,
                createdAt: nowIsoLocal,
              }),
            },
          });
        }

        for (const commId of marketerCommIds) {
          const commDoc = await readFsDocInTx(base, accessToken, `marketer_commissions/${commId}`, transaction);
          if (commDoc && String(commDoc.status || '') === 'pending_24h') {
            writes.push({
              update: {
                name: `${dbPrefix}/marketer_commissions/${commId}`,
                fields: toFsFields({
                  status: 'cancelled',
                  cancelledAt: nowIsoLocal,
                  cancelReason: 'order_cancelled',
                  updatedAt: nowIsoLocal,
                }),
              },
              updateMask: { fieldPaths: ['status', 'cancelledAt', 'cancelReason', 'updatedAt'] },
            });
          }
        }

        writes.push({
          update: {
            name: `${dbPrefix}/orders/${orderId}`,
            fields: toFsFields(orderUpdate),
          },
          updateMask: { fieldPaths: orderMask },
        });

        // Security log strictly omits bank account number & holder.
        writes.push({
          update: {
            name: `${dbPrefix}/security_logs/sec_cancel_${orderId}`,
            fields: toFsFields({
              type: 'order_cancelled',
              actorUid: caller.uid,
              uid: decision.targetUid,
              orderId,
              orderNo: decision.orderNo,
              refundMethod: decision.effectiveMethod,
              refundStatus: decision.refundStatus,
              refundRefNo: refundRefNo || '',
              amountSar: decision.amountSar,
              cancelledRemainingLocal: decision.cancelledRemainingLocal,
              reason: decision.reason,
              status: 'success',
              createdAt: nowIsoLocal,
            }),
          },
        });

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });

        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS') || errText.includes('ABORTED')) {
            return jsonResponse({
              cancelled: true,
              idempotent: true,
              orderId,
              refundStatus: decision.refundStatus,
              refundMethod: decision.effectiveMethod,
              amountSar: decision.amountSar,
            }, 200, origin);
          }
          throw new Error(`Cancel order commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        return jsonResponse({
          cancelled: true,
          idempotent: false,
          orderId,
          refundStatus: decision.refundStatus,
          refundMethod: decision.effectiveMethod,
          refundRefNo: refundRefNo || null,
          amountSar: decision.amountSar,
          amountLocal: decision.paidTotalLocal,
          cancelledRemainingLocal: decision.cancelledRemainingLocal,
          walletBalanceAfterSar: decision.effectiveMethod === 'wallet' ? walletAfterSar : null,
          rejectedReceiptsCount: pendingReceiptIds.length,
        }, 200, origin);
      }

      // ── 15) POST /set-payout-account ──────────────────────────────────────
      // Customer submits bank payout details for an existing RF-YYYY-XXXX record.
      // Sensitive fields are written ONLY to refund_requests/{orderId}_{refundRefNo}.
      if (pathname === '/set-payout-account') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const refundRefNo = String(body?.refundRefNo || '').trim();
        if (!orderId || !refundRefNo) {
          return jsonResponse({ error: 'معرّف الطلب والرقم المرجعي للاسترداد مطلوبان.' }, 400, origin);
        }

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);
        if (!orderData) {
          await rollback();
          return jsonResponse({ error: 'الطلب غير موجود.' }, 404, origin);
        }

        const decision = evaluateSetPayoutAccount({
          orderId,
          orderData,
          callerUid: caller.uid,
          refundRefNo,
          bankDetails: {
            bankOrWalletName: body?.bankOrWalletName ?? body?.bank,
            payoutAccountNumber: body?.payoutAccountNumber ?? body?.accountNumber,
            payoutAccountHolder: body?.payoutAccountHolder ?? body?.holder,
          },
          nowIso,
        });

        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const writes = [
          {
            update: {
              name: `${dbPrefix}/refund_requests/${decision.docId}`,
              fields: toFsFields({
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                userId: decision.targetUid,
                refundRefNo: decision.refundRefNo,
                source: 'order_refund',
                status: 'pending_bank',
                amountSar: decision.amountSar,
                amountLocal: decision.amountLocal,
                currency: decision.currency,
                exchangeRate: decision.exchangeRate,
                bankOrWalletName: decision.sanitizedBank.bankOrWalletName,
                payoutAccountNumber: decision.sanitizedBank.payoutAccountNumber,
                payoutAccountHolder: decision.sanitizedBank.payoutAccountHolder,
                createdAt: nowIso,
                updatedAt: nowIso,
              }),
            },
          },
          {
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                refunds: decision.updatedRefunds,
                refundStatus: 'pending_bank',
                refundRefNo: decision.refundRefNo,
                updatedAt: nowIso,
              }),
            },
            updateMask: { fieldPaths: ['refunds', 'refundStatus', 'refundRefNo', 'updatedAt'] },
          },
          {
            update: {
              name: `${dbPrefix}/staff_alerts/al_payout_${decision.docId}`,
              fields: toFsFields({
                type: 'bank_payout_submitted',
                target: 'admin',
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                refundRefNo: decision.refundRefNo,
                amountSar: decision.amountSar,
                read: false,
                createdAt: nowIso,
              }),
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_payout_${decision.docId}`,
              fields: toFsFields({
                type: 'bank_payout_submitted',
                actorUid: caller.uid,
                uid: decision.targetUid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                refundRefNo: decision.refundRefNo,
                amountSar: decision.amountSar,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Set payout account commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        return jsonResponse({
          ok: true,
          orderId: decision.orderId,
          refundRefNo: decision.refundRefNo,
          docId: decision.docId,
          status: 'pending_bank',
        }, 200, origin);
      }

      // ── 16) POST /wallet-refund ───────────────────────────────────────────
      // Atomic wallet refund for owner or admin/manager/owner. Deterministic tx: {orderId}_refund.
      if (pathname === '/wallet-refund') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب مطلوب.' }, 400, origin);

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);
        if (!orderData) {
          await rollback();
          return jsonResponse({ error: 'الطلب غير موجود.' }, 404, origin);
        }

        const txId = `${orderId}_refund`;
        const existingRefundTx = await readFsDocInTx(base, accessToken, `wallet_transactions/${txId}`, transaction);

        const decision = evaluateWalletRefund({
          orderId,
          orderData,
          callerUid: caller.uid,
          callerRole: callerDoc?.role,
          callerRoles: callerDoc?.roles,
          existingRefundTx,
          nowIso,
        });

        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const walletData = (await readFsDocInTx(base, accessToken, `wallets/${decision.targetUid}`, transaction)) || {};
        const currentBal = round2(Number(walletData.balanceSar) || 0);

        if (decision.idempotent) {
          await rollback();
          return jsonResponse({
            refunded: true,
            idempotent: true,
            creditedNow: false,
            txId,
            amountSar: decision.amountSar,
            balanceSar: currentBal,
          }, 200, origin);
        }

        const nextBal = round2(currentBal + decision.amountSar);
        const writes = [
          {
            update: {
              name: `${dbPrefix}/orders/${orderId}`,
              fields: toFsFields({
                refundStatus: 'completed',
                refundMethod: 'wallet',
                refundedAt: nowIso,
                refundedBy: caller.uid,
                refundedTotalSar: round2((Number(orderData.refundedTotalSar) || 0) + decision.amountSar),
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: ['refundStatus', 'refundMethod', 'refundedAt', 'refundedBy', 'refundedTotalSar', 'updatedAt'],
            },
          },
          {
            update: {
              name: `${dbPrefix}/wallets/${decision.targetUid}`,
              fields: toFsFields({
                userId: decision.targetUid,
                uid: decision.targetUid,
                balanceSar: nextBal,
                lastRefundOrderId: orderId,
                updatedAt: nowIso,
              }),
            },
            updateMask: { fieldPaths: ['userId', 'uid', 'balanceSar', 'lastRefundOrderId', 'updatedAt'] },
          },
          {
            update: {
              name: `${dbPrefix}/wallet_transactions/${txId}`,
              fields: toFsFields({
                userId: decision.targetUid,
                uid: decision.targetUid,
                type: 'refund',
                amountSar: decision.amountSar,
                amountLocal: decision.amountLocal,
                balanceBeforeSar: currentBal,
                balanceAfterSar: nextBal,
                orderId,
                orderNo: decision.orderNo,
                reasonAr: 'استرداد مبلغ طلب إلى المحفظة',
                note: `استرداد طلب ${decision.orderNo} (${decision.amountLocal} ${decision.currency})`,
                actorUid: caller.uid,
                createdAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_wref_${orderId}`,
              fields: toFsFields({
                type: 'wallet_refund_completed',
                actorUid: caller.uid,
                uid: decision.targetUid,
                orderId,
                orderNo: decision.orderNo,
                amountSar: decision.amountSar,
                currency: decision.currency,
                exchangeRate: decision.exchangeRateUsed,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });

        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS') || errText.includes('ABORTED')) {
            const wNow = await getFsDoc(projectId, accessToken, `wallets/${decision.targetUid}`);
            return jsonResponse({
              refunded: true,
              idempotent: true,
              creditedNow: false,
              txId,
              amountSar: decision.amountSar,
              balanceSar: round2(Number(wNow?.balanceSar) || currentBal),
            }, 200, origin);
          }
          throw new Error(`Wallet refund commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        return jsonResponse({
          refunded: true,
          idempotent: false,
          creditedNow: true,
          txId,
          amountSar: decision.amountSar,
          balanceSar: nextBal,
        }, 200, origin);
      }

      // ── 17) POST /cs-manager/create-staff ─────────────────────────────────
      if (pathname === '/cs-manager/create-staff') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const limitCfg = await getFsDoc(projectId, accessToken, 'app_config/cs_manager_limits');
        const dailyLimit = Number(limitCfg?.dailyStaffCreateLimit) > 0
          ? Math.floor(Number(limitCfg.dailyStaffCreateLimit))
          : DEFAULT_CS_DAILY_STAFF_LIMIT;

        const dateKey = new Date(nowMs).toISOString().slice(0, 10);
        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const normPhone = normalizePhone(body?.phone);
        const quotaDoc = await readFsDocInTx(base, accessToken, `staff_creation_quotas/${dateKey}`, transaction);
        const existingCred = isValidPhone(normPhone)
          ? await readFsDocInTx(base, accessToken, `auth_credentials/${normPhone}`, transaction)
          : null;

        const decision = evaluateCreateCsStaff({
          callerUid: caller.uid,
          callerDoc,
          requestedRole: body?.role,
          fullName: body?.fullName,
          phone: body?.phone,
          quotaCount: Number(quotaDoc?.count) || 0,
          dailyLimit,
          existingCred,
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const tempPin = generateRandomDigits(4);
        const pinData = await hashPinPbkdf2(tempPin, pepper);
        const phoneE164 = toE164(decision.phone);
        const nameParts = decision.fullName.split(/\s+/);
        const firstName = nameParts[0] || decision.fullName;
        const lastName = nameParts.slice(1).join(' ');

        await ensureFirebaseAuthUser(projectId, accessToken, {
          uid: decision.uid,
          phoneE164,
          displayName: decision.fullName,
        });

        const writes = [
          {
            update: {
              name: `${dbPrefix}/staff_creation_quotas/${dateKey}`,
              fields: toFsFields({
                date: dateKey,
                count: decision.nextQuotaCount,
                limit: decision.dailyLimit,
                updatedAt: nowIso,
              }),
            },
          },
          {
            update: {
              name: `${dbPrefix}/auth_credentials/${decision.phone}`,
              fields: toFsFields({
                uid: decision.uid,
                phone: decision.phone,
                phoneE164,
                pinHash: pinData.hash,
                pinSalt: pinData.salt,
                pinIterations: pinData.iterations,
                pinAlgo: pinData.algo,
                createdAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          },
          {
            update: {
              name: `${dbPrefix}/users/${decision.uid}`,
              fields: toFsFields({
                uid: decision.uid,
                firstName,
                lastName,
                fullName: decision.fullName,
                displayName: decision.fullName,
                phone: phoneE164,
                phoneNormalized: decision.phone,
                role: decision.role,
                roles: [decision.role],
                isActive: true,
                isTemporarilySuspended: false,
                mustChangePin: true,
                mustChangePassword: true,
                authProvider: 'phone_pin',
                phoneVerified: true,
                hasPin: true,
                createdByUid: caller.uid,
                createdAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_cstaff_${decision.uid}`,
              fields: toFsFields({
                type: 'staff_created',
                actorUid: caller.uid,
                targetUid: decision.uid,
                role: decision.role,
                phone: decision.phone,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS')) {
            return jsonResponse({ error: 'تعذر الإنشاء: الرقم مسجل بالفعل أو تعارضت الحصة اليومية.' }, 409, origin);
          }
          throw new Error(`Create staff commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        await sendBestEffortFcmStaffAlert(env, callerToken, {
          roles: ['admin'],
          title: 'إنشاء حساب موظف جديد',
          body: `تم إنشاء حساب ${decision.fullName} بدور (${decision.role})`,
          data: { type: 'staff_created', targetUid: decision.uid },
        });

        return jsonResponse({
          ok: true,
          uid: decision.uid,
          fullName: decision.fullName,
          phone: phoneE164,
          role: decision.role,
          tempPin,
          mustChangePin: true,
          remainingToday: decision.remainingToday,
          dailyLimit: decision.dailyLimit,
        }, 200, origin);
      }

      // ── 18) POST /cs-manager/toggle-suspend ───────────────────────────────
      if (pathname === '/cs-manager/toggle-suspend') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const targetUid = String(body?.targetUid || '').trim();
        const targetDoc = targetUid ? await getFsDoc(projectId, accessToken, `users/${targetUid}`) : null;

        const decision = evaluateToggleSuspendStaff({
          callerUid: caller.uid,
          callerDoc,
          targetUid,
          targetDoc,
          suspend: body?.suspend,
          reason: body?.reason,
        });
        if (!decision.ok) {
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const updatePayload = decision.isTemporarilySuspended
          ? {
              isTemporarilySuspended: true,
              suspendedReason: decision.reason,
              suspendedAt: nowIso,
              suspendedByUid: caller.uid,
              updatedAt: nowIso,
            }
          : {
              isTemporarilySuspended: false,
              suspendedReason: '',
              reactivatedAt: nowIso,
              reactivatedByUid: caller.uid,
              updatedAt: nowIso,
            };

        await patchFsDoc(
          projectId,
          accessToken,
          `users/${decision.targetUid}`,
          updatePayload,
          Object.keys(updatePayload),
        );

        await updateFirebaseAuthUserStatus(projectId, accessToken, decision.targetUid, {
          disabled: decision.isTemporarilySuspended,
          validSinceSec: decision.isTemporarilySuspended ? Math.floor(nowMs / 1000) : null,
        });

        await logSecurityEvent(projectId, accessToken, {
          type: decision.isTemporarilySuspended ? 'staff_suspended' : 'staff_reactivated',
          actorUid: caller.uid,
          targetUid: decision.targetUid,
          reason: decision.reason,
          status: 'success',
        });

        return jsonResponse({
          ok: true,
          targetUid: decision.targetUid,
          isTemporarilySuspended: decision.isTemporarilySuspended,
        }, 200, origin);
      }

      // ── 19) POST /cs-manager/reassign-ticket ──────────────────────────────
      if (pathname === '/cs-manager/reassign-ticket') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);

        const col = String(body?.collection || '').trim();
        const ticketId = String(body?.ticketId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const reqTargetUid = String(body?.targetUid || '').trim();
        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const ticketData = ticketId && (col === 'support_requests' || col === 'pricing_requests')
          ? await readFsDocInTx(base, accessToken, `${col}/${ticketId}`, transaction)
          : null;
        const targetDoc = reqTargetUid
          ? await readFsDocInTx(base, accessToken, `users/${reqTargetUid}`, transaction)
          : null;

        const decision = evaluateReassignTicket({
          callerUid: caller.uid,
          callerDoc,
          collection: col,
          ticketId,
          ticketData,
          targetUid: reqTargetUid,
          targetDoc,
          reason: body?.reason,
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const ticketUpdate = {
          claimedByUid: decision.targetUid,
          claimedByName: decision.targetName,
          claimedAt: decision.mode === 'reassign' ? nowIso : null,
          reassignedFromUid: decision.prevOwnerUid,
          assignedByUid: caller.uid,
          status: decision.nextStatus,
          updatedAt: nowIso,
        };

        const writes = [
          {
            update: {
              name: `${dbPrefix}/${decision.collection}/${decision.ticketId}`,
              fields: toFsFields(ticketUpdate),
            },
            updateMask: {
              fieldPaths: [
                'claimedByUid',
                'claimedByName',
                'claimedAt',
                'reassignedFromUid',
                'assignedByUid',
                'status',
                'updatedAt',
              ],
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_reas_${decision.ticketId}_${nowMs}`,
              fields: toFsFields({
                type: decision.mode === 'reassign' ? 'ticket_reassigned' : 'ticket_unassigned',
                actorUid: caller.uid,
                collection: decision.collection,
                ticketId: decision.ticketId,
                prevOwnerUid: decision.prevOwnerUid,
                targetUid: decision.targetUid,
                reason: decision.reason,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Reassign ticket commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        if (decision.mode === 'reassign' && decision.targetUid) {
          await sendBestEffortFcmStaffAlert(env, callerToken, {
            targetUid: decision.targetUid,
            title: 'تم إسناد تذكرة لك',
            body: `أُسندت إليك تذكرة جديدة من مشرف خدمة العملاء (${decision.ticketId}).`,
            data: { type: 'ticket_reassigned', collection: decision.collection, ticketId: decision.ticketId },
          });
        }

        return jsonResponse({
          ok: true,
          mode: decision.mode,
          collection: decision.collection,
          ticketId: decision.ticketId,
          claimedByUid: decision.targetUid,
          claimedByName: decision.targetName,
          status: decision.nextStatus,
        }, 200, origin);
      }

      // ── 20) POST /cs-manager/issue-warning ────────────────────────────────
      if (pathname === '/cs-manager/issue-warning') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        if (!globalThis.__csMgrRateLimit) globalThis.__csMgrRateLimit = new Map();
        const rlBucket = (globalThis.__csMgrRateLimit.get(caller.uid) || []).filter((t) => nowMs - t < 60_000);
        if (rlBucket.length >= 20) {
          return jsonResponse({ error: 'تم تجاوز حد الطلبات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
        }
        rlBucket.push(nowMs);
        globalThis.__csMgrRateLimit.set(caller.uid, rlBucket);

        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const reqTargetUid = String(body?.targetUid || '').trim();
        const targetDoc = reqTargetUid
          ? await getFsDoc(projectId, accessToken, `users/${reqTargetUid}`)
          : null;

        const decision = evaluateIssueWarning({
          callerUid: caller.uid,
          callerDoc,
          targetUid: reqTargetUid,
          targetDoc,
          severity: body?.severity,
          reason: body?.reason,
          relatedEntityType: body?.relatedEntityType,
          relatedEntityId: body?.relatedEntityId,
        });
        if (!decision.ok) {
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const warningId = `warn_${nowMs}_${generateHexSecret(4)}`;
        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const warningDoc = {
          targetUid: decision.targetUid,
          targetName: decision.targetName,
          issuedByUid: caller.uid,
          issuedByName: decision.issuedByName,
          severity: decision.severity,
          reason: decision.reason,
          relatedEntityType: decision.relatedEntityType,
          relatedEntityId: decision.relatedEntityId,
          status: 'active',
          acknowledgedAt: null,
          employeeReply: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const writes = [
          {
            update: {
              name: `${dbPrefix}/staff_warnings/${warningId}`,
              fields: toFsFields(warningDoc),
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_warn_${warningId}`,
              fields: toFsFields({
                type: 'staff_warning_issued',
                actorUid: caller.uid,
                targetUid: decision.targetUid,
                warningId,
                severity: decision.severity,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Issue warning commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        const sevLabel = decision.severity === 'final_warning'
          ? 'إنذار نهائي'
          : (decision.severity === 'warning' ? 'إنذار إداري' : 'تنبيه إداري');
        await sendBestEffortFcmStaffAlert(env, callerToken, {
          targetUid: decision.targetUid,
          title: `لديك ${sevLabel} جديد`,
          body: decision.reason.slice(0, 180),
          data: { type: 'staff_warning_issued', warningId, severity: decision.severity },
        });

        return jsonResponse({ ok: true, warningId, severity: decision.severity }, 200, origin);
      }

      // ── 21) POST /cs-manager/send-directive ───────────────────────────────
      if (pathname === '/cs-manager/send-directive') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        if (!globalThis.__csMgrRateLimit) globalThis.__csMgrRateLimit = new Map();
        const rlBucket = (globalThis.__csMgrRateLimit.get(caller.uid) || []).filter((t) => nowMs - t < 60_000);
        if (rlBucket.length >= 20) {
          return jsonResponse({ error: 'تم تجاوز حد الطلبات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
        }
        rlBucket.push(nowMs);
        globalThis.__csMgrRateLimit.set(caller.uid, rlBucket);

        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const reqScope = String(body?.targetScope || '').trim().toLowerCase();
        const reqTargetUid = reqScope === 'single' ? String(body?.targetUid || '').trim() : '';
        const targetDoc = reqTargetUid
          ? await getFsDoc(projectId, accessToken, `users/${reqTargetUid}`)
          : null;

        const decision = evaluateSendDirective({
          callerUid: caller.uid,
          callerDoc,
          title: body?.title,
          body: body?.body,
          targetScope: reqScope,
          targetUid: reqTargetUid,
          targetDoc,
          requiresAck: body?.requiresAck !== false,
          expiresAt: body?.expiresAt ?? null,
        });
        if (!decision.ok) {
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const directiveId = `dir_${nowMs}_${generateHexSecret(4)}`;
        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const directiveDoc = {
          title: decision.title,
          body: decision.body,
          targetScope: decision.targetScope,
          targetUid: decision.targetUid,
          targetName: decision.targetName,
          requiresAck: decision.requiresAck,
          isActive: true,
          expiresAt: decision.expiresAt,
          readByUids: [],
          issuedByUid: caller.uid,
          issuedByName: decision.issuedByName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const writes = [
          {
            update: {
              name: `${dbPrefix}/staff_directives/${directiveId}`,
              fields: toFsFields(directiveDoc),
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_dir_${directiveId}`,
              fields: toFsFields({
                type: 'staff_directive_sent',
                actorUid: caller.uid,
                directiveId,
                targetScope: decision.targetScope,
                targetUid: decision.targetUid,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Send directive commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        if (decision.targetScope === 'single' && decision.targetUid) {
          await sendBestEffortFcmStaffAlert(env, callerToken, {
            targetUid: decision.targetUid,
            title: `تعميم: ${decision.title}`.slice(0, 80),
            body: decision.body.slice(0, 250),
            data: { type: 'staff_directive_sent', directiveId },
          });
        } else {
          await sendBestEffortFcmStaffAlert(env, callerToken, {
            roles: ['cs', 'support'],
            title: `تعميم لفريق CS: ${decision.title}`.slice(0, 80),
            body: decision.body.slice(0, 250),
            data: { type: 'staff_directive_sent', directiveId, targetScope: 'all_cs' },
          });
        }

        return jsonResponse({ ok: true, directiveId, targetScope: decision.targetScope }, 200, origin);
      }

      // ── 22) POST /cs-manager/soft-delete-order ─────────────────────────────
      if (pathname === '/cs-manager/soft-delete-order') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        if (!globalThis.__csMgrRateLimit) globalThis.__csMgrRateLimit = new Map();
        const rlBucket = (globalThis.__csMgrRateLimit.get(caller.uid) || []).filter((t) => nowMs - t < 60_000);
        if (rlBucket.length >= 20) {
          return jsonResponse({ error: 'تم تجاوز حد الطلبات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
        }
        rlBucket.push(nowMs);
        globalThis.__csMgrRateLimit.set(caller.uid, rlBucket);

        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب غير صالح.' }, 400, origin);

        // runQuery MUST execute BEFORE beginTransaction in Firestore REST API
        const [buyingBatchIdsFound, activeReceiptIds, marketerCommIds] = await Promise.all([
          queryBuyingBatchesByOrderId(projectId, accessToken, orderId),
          queryBlockingReceiptIds(projectId, accessToken, orderId),
          queryMarketerCommissionsByOrderId(projectId, accessToken, orderId),
        ]);

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);
        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);
        const decision = evaluateSoftDeleteOrder({
          callerUid: caller.uid,
          callerDoc,
          orderId,
          orderData,
          deletionReason: body?.deletionReason,
          buyingBatchIdsFound,
          activeReceiptIds,
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const writes = [
          {
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                status: 'cancelled',
                cancellationChannel: 'cs_manager',
                cancelledBy: caller.uid,
                cancelledAt: nowIso,
                cancellationReason: 'cs_manager_soft_delete',
                cancellationReasonNote: decision.reason,
                refundMethod: 'none',
                refundStatus: 'none',
                cancelledRemainingLocal: decision.cancelledRemainingLocal,
                remainingLocal: 0,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: [
                'status', 'cancellationChannel', 'cancelledBy', 'cancelledAt',
                'cancellationReason', 'cancellationReasonNote', 'refundMethod',
                'refundStatus', 'cancelledRemainingLocal', 'remainingLocal', 'updatedAt',
              ],
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_sdel_${decision.orderId}_${nowMs}`,
              fields: toFsFields({
                type: 'order_soft_deleted',
                actorUid: caller.uid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                previousStatus: decision.previousStatus,
                reason: decision.reason,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        for (const commId of marketerCommIds) {
          const commDoc = await readFsDocInTx(base, accessToken, `marketer_commissions/${commId}`, transaction);
          if (commDoc && String(commDoc.status || '') === 'pending_24h') {
            writes.push({
              update: {
                name: `${dbPrefix}/marketer_commissions/${commId}`,
                fields: toFsFields({
                  status: 'cancelled',
                  cancelledAt: nowIso,
                  cancelReason: 'cs_manager_soft_delete',
                  updatedAt: nowIso,
                }),
              },
              updateMask: { fieldPaths: ['status', 'cancelledAt', 'cancelReason', 'updatedAt'] },
            });
          }
        }
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Soft delete commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        await sendBestEffortFcmStaffAlert(env, callerToken, {
          roles: ['admin', 'owner', 'manager'],
          title: `حذف ناعم لطلب ${decision.orderNo}`,
          body: decision.reason.slice(0, 180),
          data: { type: 'order_soft_deleted', orderId: decision.orderId, orderNo: decision.orderNo },
        });
        return jsonResponse({ ok: true, orderId: decision.orderId, status: 'cancelled' }, 200, origin);
      }

      // ── 23) POST /cs-manager/assign-order-correction ───────────────────────
      if (pathname === '/cs-manager/assign-order-correction') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        if (!globalThis.__csMgrRateLimit) globalThis.__csMgrRateLimit = new Map();
        const rlBucket = (globalThis.__csMgrRateLimit.get(caller.uid) || []).filter((t) => nowMs - t < 60_000);
        if (rlBucket.length >= 20) {
          return jsonResponse({ error: 'تم تجاوز حد الطلبات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
        }
        rlBucket.push(nowMs);
        globalThis.__csMgrRateLimit.set(caller.uid, rlBucket);

        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const reqTargetUid = String(body?.targetUid || '').trim();
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب غير صالح.' }, 400, origin);

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);
        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);
        const targetDoc = reqTargetUid
          ? await readFsDocInTx(base, accessToken, `users/${reqTargetUid}`, transaction)
          : null;

        const decision = evaluateAssignOrderCorrection({
          callerUid: caller.uid,
          callerDoc,
          orderId,
          orderData,
          targetUid: reqTargetUid,
          targetDoc,
          note: body?.note,
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const isAssign = decision.mode === 'assign';
        const writes = [
          {
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                correctionAssignedToUid: isAssign ? decision.targetUid : '',
                correctionAssignedToName: isAssign ? decision.targetName : '',
                correctionAssignedAt: isAssign ? nowIso : null,
                correctionAssignedByUid: caller.uid,
                correctionStatus: isAssign ? 'assigned' : 'none',
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: [
                'correctionAssignedToUid', 'correctionAssignedToName',
                'correctionAssignedAt', 'correctionAssignedByUid',
                'correctionStatus', 'updatedAt',
              ],
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_corr_${decision.orderId}_${nowMs}`,
              fields: toFsFields({
                type: isAssign ? 'order_correction_assigned' : 'order_correction_unassigned',
                actorUid: caller.uid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                targetUid: decision.targetUid,
                note: decision.note,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Assign correction commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        if (isAssign && decision.targetUid) {
          await sendBestEffortFcmStaffAlert(env, callerToken, {
            targetUid: decision.targetUid,
            title: `مهمة تصحيح طلب ${decision.orderNo}`,
            body: decision.note || 'تم إسناد طلب غير مدفوع لك لمراجعة أصنافه وتقديم مقترح التصحيح.',
            data: { type: 'order_correction_assigned', orderId: decision.orderId },
          });
        }
        return jsonResponse({ ok: true, mode: decision.mode, orderId: decision.orderId }, 200, origin);
      }

      // ── 24) POST /cs-manager/edit-order-items ──────────────────────────────
      if (pathname === '/cs-manager/edit-order-items') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        if (!globalThis.__csMgrRateLimit) globalThis.__csMgrRateLimit = new Map();
        const rlBucket = (globalThis.__csMgrRateLimit.get(caller.uid) || []).filter((t) => nowMs - t < 60_000);
        if (rlBucket.length >= 20) {
          return jsonResponse({ error: 'تم تجاوز حد الطلبات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
        }
        rlBucket.push(nowMs);
        globalThis.__csMgrRateLimit.set(caller.uid, rlBucket);

        const callerToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب غير صالح.' }, 400, origin);

        const [activeReceiptIds, settingsDoc] = await Promise.all([
          queryBlockingReceiptIds(projectId, accessToken, orderId),
          getFsDoc(projectId, accessToken, 'settings/app').catch(() => null),
        ]);

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);
        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);

        const decision = evaluateEditOrderItems({
          callerUid: caller.uid,
          callerDoc,
          orderId,
          orderData,
          newItems: body?.newItems,
          expectedEditLockVersion: body?.expectedEditLockVersion,
          reason: body?.reason,
          activeReceiptIds,
          settings: settingsDoc || {},
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const writes = [
          {
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                items: decision.items,
                subtotalSar: decision.recalc.subtotalSar,
                eligibleSubtotalSar: decision.recalc.eligibleSubtotalSar,
                shippingFeeSar: decision.recalc.shippingFeeSar,
                serviceFeeSar: decision.recalc.serviceFeeSar,
                deliveryFeeSar: decision.recalc.deliveryFeeSar,
                totalSar: decision.recalc.totalSar,
                totalLocal: decision.recalc.totalLocal,
                remainingLocal: decision.recalc.remainingLocal,
                upfrontDueLocal: decision.recalc.upfrontDueLocal,
                editLockVersion: decision.nextEditLockVersion,
                correctionStatus: 'completed',
                proposedItems: null,
                lastEditedByUid: caller.uid,
                lastEditedAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: [
                'items', 'subtotalSar', 'eligibleSubtotalSar', 'shippingFeeSar',
                'serviceFeeSar', 'deliveryFeeSar', 'totalSar', 'totalLocal',
                'remainingLocal', 'upfrontDueLocal', 'editLockVersion',
                'correctionStatus', 'proposedItems', 'lastEditedByUid',
                'lastEditedAt', 'updatedAt',
              ],
            },
          },
          {
            update: {
              name: `${dbPrefix}/security_logs/sec_edit_${decision.orderId}_${nowMs}`,
              fields: toFsFields({
                type: 'order_items_edited',
                actorUid: caller.uid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                diff: decision.diff,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          },
        ];
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Edit order items commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        if (!decision.callerIsAdmin) {
          await sendBestEffortFcmStaffAlert(env, callerToken, {
            roles: ['admin', 'owner', 'manager'],
            title: `تعديل أصناف الطلب ${decision.orderNo}`,
            body: `من ${decision.diff.oldTotalSar} إلى ${decision.diff.newTotalSar} SAR — ${decision.reason.slice(0, 120)}`,
            data: { type: 'order_items_edited', orderId: decision.orderId },
          });
        }
        return jsonResponse({
          ok: true,
          orderId: decision.orderId,
          recalc: decision.recalc,
          editLockVersion: decision.nextEditLockVersion,
          diff: decision.diff,
        }, 200, origin);
      }


      // ── 24) POST /marketer/sync-pending (IMP-ORDER-V14.9.4B-2b) ───────────
      if (pathname === '/marketer/sync-pending') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب مطلوب.' }, 400, origin);

        const orderData = await getFsDoc(projectId, accessToken, `orders/${orderId}`);
        if (!orderData) return jsonResponse({ error: 'الطلب غير موجود.' }, 404, origin);

        const callerRole = String(callerDoc?.role || '').trim().toLowerCase();
        const callerRoles = Array.isArray(callerDoc?.roles)
          ? callerDoc.roles.map((r) => String(r || '').trim().toLowerCase())
          : [];
        const isStaffOrAdmin = ['admin', 'manager', 'owner', 'accountant', 'accounting', 'cs_manager', 'cs', 'support'].some(
          (roleVal) => callerRole === roleVal || callerRoles.includes(roleVal),
        );
        const marketerItems = extractMarketerItemsFromOrder(orderData);
        const isReferencedMarketer = marketerItems.some((m) => m.marketerUid === caller.uid);
        const isOwner = String(orderData.userId || '') === caller.uid;
        if (!isOwner && !isStaffOrAdmin && !isReferencedMarketer) {
          return jsonResponse({ error: 'غير مصرح بمزامنة عمولة هذا الطلب.' }, 403, origin);
        }

        const uniqueCatalogIds = Array.from(new Set(marketerItems.map((m) => m.catalogId)));
        const catalogById = {};
        await Promise.all(uniqueCatalogIds.map(async (cid) => {
          const doc = await getFsDoc(projectId, accessToken, `catalog/${cid}`);
          if (doc) catalogById[cid] = doc;
        }));

        const nowIso = new Date().toISOString();
        const decision = evaluateSyncPendingMarketerCommissions({
          orderId,
          orderData,
          catalogById,
          nowMs: Date.now(),
        });
        if (!decision.ok) {
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }
        if (decision.entries.length === 0) {
          return jsonResponse({ ok: true, created: 0, orderId }, 200, origin);
        }

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);
        const writes = [];
        for (const entry of decision.entries) {
          const existing = await readFsDocInTx(base, accessToken, `marketer_commissions/${entry.commId}`, transaction);
          if (existing) continue;
          writes.push({
            update: {
              name: `${dbPrefix}/marketer_commissions/${entry.commId}`,
              fields: toFsFields({
                orderId: entry.orderId,
                orderNo: entry.orderNo,
                marketerUid: entry.marketerUid,
                amountSar: entry.amountSar,
                totalQty: entry.totalQty,
                catalogIds: entry.catalogIds,
                status: 'pending_24h',
                eligibleAt: entry.eligibleAtIso,
                createdAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          });
        }
        if (writes.length === 0) {
          await rollback();
          return jsonResponse({ ok: true, created: 0, idempotent: true, orderId }, 200, origin);
        }
        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS')) {
            return jsonResponse({ ok: true, created: 0, idempotent: true, orderId }, 200, origin);
          }
          throw new Error(`Marketer sync commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }
        return jsonResponse({ ok: true, created: writes.length, orderId }, 200, origin);
      }

      // ── 25) POST /marketer/claim-commissions (IMP-ORDER-V14.9.4B-2b) ──────
      if (pathname === '/marketer/claim-commissions') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        // Firestore REST runQuery MUST happen BEFORE beginTransaction.
        const pendingComms = await queryPendingMarketerCommissionsByUid(projectId, accessToken, caller.uid);
        if (pendingComms.length === 0) {
          return jsonResponse({ ok: true, claimedCount: 0, totalCreditedSar: 0, cancelledCount: 0, skippedCount: 0 }, 200, origin);
        }

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);

        const uniqueOrderIds = Array.from(new Set(pendingComms.map((c) => String(c.orderId || '')).filter(Boolean)));
        const ordersById = {};
        const freshComms = [];
        for (const oid of uniqueOrderIds) {
          const oDoc = await readFsDocInTx(base, accessToken, `orders/${oid}`, transaction);
          if (oDoc) ordersById[oid] = oDoc;
        }
        for (const pc of pendingComms) {
          const fDoc = await readFsDocInTx(base, accessToken, `marketer_commissions/${pc.id}`, transaction);
          if (fDoc) freshComms.push({ id: pc.id, ...fDoc });
        }

        const decision = evaluateClaimMarketerCommissions({
          callerUid: caller.uid,
          callerDoc,
          commissions: freshComms,
          ordersById,
          nowMs: Date.now(),
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 403, origin);
        }

        const walletDoc = await readFsDocInTx(base, accessToken, `wallets/${caller.uid}`, transaction);
        let runningBalanceSar = Math.round((Number(walletDoc?.balanceSar) || 0) * 100) / 100;
        const nowIso = new Date().toISOString();
        const writes = [];
        let totalCreditedSar = 0;
        let claimedCount = 0;

        for (const cancelItem of decision.toCancel) {
          writes.push({
            update: {
              name: `${dbPrefix}/marketer_commissions/${cancelItem.commId}`,
              fields: toFsFields({
                status: 'cancelled',
                cancelledAt: nowIso,
                cancelReason: cancelItem.reason,
                updatedAt: nowIso,
              }),
            },
            updateMask: { fieldPaths: ['status', 'cancelledAt', 'cancelReason', 'updatedAt'] },
          });
        }

        for (const creditItem of decision.toCredit) {
          const existingTx = await readFsDocInTx(base, accessToken, `wallet_transactions/${creditItem.txId}`, transaction);
          if (existingTx) continue;
          const beforeSar = runningBalanceSar;
          const afterSar = Math.round((beforeSar + creditItem.amountSar) * 100) / 100;
          runningBalanceSar = afterSar;
          totalCreditedSar = Math.round((totalCreditedSar + creditItem.amountSar) * 100) / 100;
          claimedCount += 1;

          writes.push({
            update: {
              name: `${dbPrefix}/wallet_transactions/${creditItem.txId}`,
              fields: toFsFields({
                userId: caller.uid,
                uid: caller.uid,
                type: 'credit',
                amountSar: creditItem.amountSar,
                balanceBeforeSar: beforeSar,
                balanceAfterSar: afterSar,
                orderId: creditItem.orderId,
                orderNo: creditItem.orderNo,
                reasonAr: `ربح مسوّق عن طلب #${creditItem.orderNo}`,
                note: `عمولة مسوّق معتمدة بعد انقضاء مهلة الـ 24 ساعة — طلب ${creditItem.orderNo}`,
                actorUid: caller.uid,
                createdAt: nowIso,
              }),
            },
            currentDocument: { exists: false },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/marketer_commissions/${creditItem.commId}`,
              fields: toFsFields({
                status: 'credited',
                txId: creditItem.txId,
                creditedAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            updateMask: { fieldPaths: ['status', 'txId', 'creditedAt', 'updatedAt'] },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/security_logs/sec_mkt_${creditItem.commId}`,
              fields: toFsFields({
                type: 'marketer_commission_claimed',
                actorUid: caller.uid,
                uid: caller.uid,
                orderId: creditItem.orderId,
                orderNo: creditItem.orderNo,
                amountSar: creditItem.amountSar,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          });
        }

        if (claimedCount > 0) {
          writes.push({
            update: {
              name: `${dbPrefix}/wallets/${caller.uid}`,
              fields: toFsFields({
                userId: caller.uid,
                uid: caller.uid,
                balanceSar: runningBalanceSar,
                updatedAt: nowIso,
              }),
            },
            updateMask: { fieldPaths: ['userId', 'uid', 'balanceSar', 'updatedAt'] },
          });
        }

        if (writes.length === 0) {
          await rollback();
          return jsonResponse({
            ok: true,
            claimedCount: 0,
            totalCreditedSar: 0,
            cancelledCount: decision.toCancel.length,
            skippedCount: decision.skipped.length,
          }, 200, origin);
        }

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          if (commitRes.status === 400 || commitRes.status === 409 || errText.includes('ALREADY_EXISTS') || errText.includes('ABORTED')) {
            return jsonResponse({
              ok: true,
              idempotent: true,
              claimedCount: 0,
              totalCreditedSar: 0,
              cancelledCount: decision.toCancel.length,
              skippedCount: decision.skipped.length,
            }, 200, origin);
          }
          throw new Error(`Claim commissions commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }

        return jsonResponse({
          ok: true,
          claimedCount,
          totalCreditedSar,
          walletBalanceAfterSar: runningBalanceSar,
          cancelledCount: decision.toCancel.length,
          skippedCount: decision.skipped.length,
        }, 200, origin);
      }


      // ── 26) POST /settlements/approve-waybill (IMP-ORDER-V14.9.4D.1a) ─────
      if (pathname === '/settlements/approve-waybill') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);

        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) {
          return jsonResponse({ error: 'هذا الحساب موقوف حالياً.' }, 403, origin);
        }

        const orderId = String(body?.orderId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!orderId) return jsonResponse({ error: 'معرّف الطلب مطلوب.' }, 400, origin);

        const base = fsBase(projectId);
        const dbPrefix = `projects/${projectId}/databases/(default)/documents`;
        const { transaction, rollback } = await beginFsTx(base, accessToken);
        const orderData = await readFsDocInTx(base, accessToken, `orders/${orderId}`, transaction);

        const decision = evaluateApproveWaybill({
          callerUid: caller.uid,
          callerDoc,
          orderId,
          orderData,
          action: body?.action || 'approve',
          approvedFeeYer: body?.approvedFeeYer,
          rejectReason: body?.rejectReason,
        });
        if (!decision.ok) {
          await rollback();
          return jsonResponse({ error: decision.error }, decision.status || 400, origin);
        }

        const nowIso = new Date().toISOString();
        const writes = [];
        if (decision.action === 'reject') {
          writes.push({
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                waybillApprovalStatus: 'rejected',
                waybillRejectReason: decision.rejectReason,
                waybillReviewedByUid: caller.uid,
                waybillReviewedAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: ['waybillApprovalStatus', 'waybillRejectReason', 'waybillReviewedByUid', 'waybillReviewedAt', 'updatedAt'],
            },
          });
          writes.push({
            update: {
              name: `${dbPrefix}/security_logs/sec_wbrej_${decision.orderId}_${Date.now()}`,
              fields: toFsFields({
                type: 'waybill_rejected',
                actorUid: caller.uid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                reason: decision.rejectReason,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          });
        } else {
          // Atomic deduction inside order_financials (remains hidden from accountant in firestore.rules!)
          const finDoc = await readFsDocInTx(base, accessToken, `order_financials/${decision.orderId}`, transaction);
          const prevGovCostYer = Number(finDoc?.govShippingCostYer || 0);
          const prevNetProfitYer = Number(finDoc?.netProfitYer || 0);
          const newGovCostYer = Math.round((prevGovCostYer + decision.approvedFeeYer) * 100) / 100;
          const newNetProfitYer = Math.round((prevNetProfitYer - decision.approvedFeeYer) * 100) / 100;

          writes.push({
            update: {
              name: `${dbPrefix}/orders/${decision.orderId}`,
              fields: toFsFields({
                waybillApprovalStatus: 'approved',
                verifiedWaybillOutlayYer: decision.verifiedWaybillOutlayYer,
                govDropoffWaybillFeeYer: decision.approvedFeeYer,
                waybillReviewedByUid: caller.uid,
                waybillReviewedAt: nowIso,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: ['waybillApprovalStatus', 'verifiedWaybillOutlayYer', 'govDropoffWaybillFeeYer', 'waybillReviewedByUid', 'waybillReviewedAt', 'updatedAt'],
            },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/accounting_expenses/wb_${decision.orderId}`,
              fields: toFsFields({
                category: 'gov_shipping',
                amountYer: decision.approvedFeeYer,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                shippingOffice: decision.shippingOffice,
                shippingWaybill: decision.shippingWaybill,
                proofImageUrl: decision.proofUrl,
                paidFromCustody: decision.paidFromCustody,
                note: `اعتماد بوليصة مكتب شحن للطلب #${decision.orderNo} (${decision.shippingOffice})`,
                createdByUid: caller.uid,
                createdAt: nowIso,
                updatedAt: nowIso,
              }),
            },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/order_financials/${decision.orderId}`,
              fields: toFsFields({
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                govShippingCostYer: newGovCostYer,
                netProfitYer: newNetProfitYer,
                updatedAt: nowIso,
              }),
            },
            updateMask: {
              fieldPaths: ['orderId', 'orderNo', 'govShippingCostYer', 'netProfitYer', 'updatedAt'],
            },
          });

          writes.push({
            update: {
              name: `${dbPrefix}/security_logs/sec_wbapp_${decision.orderId}`,
              fields: toFsFields({
                type: 'waybill_approved',
                actorUid: caller.uid,
                orderId: decision.orderId,
                orderNo: decision.orderNo,
                approvedFeeYer: decision.approvedFeeYer,
                verifiedWaybillOutlayYer: decision.verifiedWaybillOutlayYer,
                status: 'success',
                createdAt: nowIso,
              }),
            },
          });
        }

        const commitRes = await fetch(`${base}:commit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction, writes }),
        });
        if (!commitRes.ok) {
          const errText = await commitRes.text();
          throw new Error(`Waybill approval commit failed (${commitRes.status}): ${errText.slice(0, 200)}`);
        }
        return jsonResponse({ ok: true, ...decision }, 200, origin);
      }

      // ── 27) POST /settlements/run-daily (manual trigger for Cron job) ─────
      if (pathname === '/settlements/run-daily') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) return jsonResponse({ error: 'الحساب موقوف.' }, 403, origin);
        const pRole = String(callerDoc?.role || '').trim().toLowerCase();
        const roles = Array.isArray(callerDoc?.roles) ? callerDoc.roles.map((r) => String(r || '').trim().toLowerCase()) : [];
        if (!['admin', 'manager', 'owner', 'accountant', 'accounting'].some((rv) => pRole === rv || roles.includes(rv))) {
          return jsonResponse({ error: 'غير مصرح بتشغيل التسوية اليومية.' }, 403, origin);
        }
        const summary = await runDailyDriverSettlement(projectId, accessToken, true);
        return jsonResponse({ ok: true, ...summary }, 200, origin);
      }

      // ── 28) POST /dispatch/auto-assign (IMP-ORDER-V14.9.4D.1b Fair Dispatch) ──
      if (pathname === '/dispatch/auto-assign') {
        const caller = await verifyCallerIdToken(request, projectId);
        if (!caller) return jsonResponse({ error: 'غير مصرح.' }, 401, origin);
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isCallerActive(callerDoc)) return jsonResponse({ error: 'الحساب موقوف.' }, 403, origin);
        const pRole = String(callerDoc?.role || '').trim().toLowerCase();
        const roles = Array.isArray(callerDoc?.roles) ? callerDoc.roles.map((r) => String(r || '').trim().toLowerCase()) : [];
        const allowed = ['admin', 'manager', 'owner', 'dispatch_manager', 'shipping', 'gov_shipping'];
        if (!allowed.some((rv) => pRole === rv || roles.includes(rv))) {
          return jsonResponse({ error: 'غير مصرح بالتوزيع التلقائي للطلبات.' }, 403, origin);
        }

        const body = await request.json().catch(() => ({}));
        const mode = String(body.mode || 'zone_fair').trim(); // zone_fair | mixed_fair | manual
        const scope = String(body.scope || 'local').trim(); // local | gov | all
        const orderIdsFilter = Array.isArray(body.orderIds)
          ? body.orderIds.map((x) => String(x || '').trim()).filter(Boolean)
          : [];
        const manualDriverUid = String(body.manualDriverUid || '').trim();
        const allowMixedFallback = mode === 'mixed_fair';
        const callerIdToken = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        const docIdFromName = (name) => String(name || '').split('/').pop() || '';

        const listCollection = async (colName, pageSize = 100) => {
          const url = `${fsBase(projectId)}/${colName}?pageSize=${pageSize}`;
          const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
          if (!res.ok) return [];
          const json = await res.json();
          return (json.documents || [])
            .map((d) => {
              const obj = fromFsDoc(d);
              return obj ? { ...obj, _docId: docIdFromName(d.name) } : null;
            })
            .filter(Boolean);
        };

        const runOrdersQuery = async (statuses) => {
          const qUrl = `${fsBase(projectId)}:runQuery`;
          const res = await fetch(qUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'orders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'IN',
                    value: { arrayValue: { values: statuses.map((st) => ({ stringValue: st })) } },
                  },
                },
                limit: 120,
              },
            }),
          });
          if (!res.ok) return [];
          const rows = await res.json();
          return rows
            .filter((r) => r.document)
            .map((r) => {
              const obj = fromFsDoc(r.document);
              return obj ? { ...obj, _docId: docIdFromName(r.document.name) } : null;
            })
            .filter(Boolean);
        };

        const [zones, allUsers, activeOrders] = await Promise.all([
          listCollection('delivery_zones', 100),
          listCollection('users', 200),
          runOrdersQuery(['readyForPickup', 'ready', 'sorted', 'packed', 'shipped', 'outForDelivery']),
        ]);

        const drivers = allUsers
          .filter((u) => {
            const pr = String(u.role || '').trim().toLowerCase();
            const rs = Array.isArray(u.roles) ? u.roles.map((x) => String(x || '').trim().toLowerCase()) : [];
            return pr === 'courier' || pr === 'driver' || rs.includes('courier') || rs.includes('driver');
          })
          .map((u) => ({ ...u, uid: u._docId || u.uid }));

        // حساب العبء النشط لكل مندوب (المهام المسندة غير المسلمة)
        const activeLoadByDriver = {};
        for (const o of activeOrders) {
          const dUid = String(o.assignedDriverId || '').trim();
          if (dUid) {
            activeLoadByDriver[dUid] = (activeLoadByDriver[dUid] || 0) + 1;
          }
        }

        const targetOrders = activeOrders.filter((o) => {
          const oid = o._docId;
          if (orderIdsFilter.length > 0 && !orderIdsFilter.includes(oid)) return false;
          if (mode !== 'manual' && String(o.assignedDriverId || '').trim() !== '') return false;
          const isGov = isGovShippingOrder(o);
          if (scope === 'local' && isGov) return false;
          if (scope === 'gov' && !isGov) return false;
          return true;
        });

        const assigned = [];
        const skipped = [];
        const nowIso = new Date().toISOString();

        for (const order of targetOrders) {
          const orderId = order._docId;
          let pickedDriver = null;
          let pickedZoneId = '';
          let assignReason = '';

          if (mode === 'manual') {
            pickedDriver = drivers.find((d) => d.uid === manualDriverUid) || null;
            if (!pickedDriver) {
              skipped.push({ orderId, reason: 'manual_driver_not_found' });
              continue;
            }
            assignReason = 'manual';
          } else {
            const sel = selectFairDriver({
              order,
              zones: zones.map((z) => ({ ...z, zoneId: z.zoneId || z._docId })),
              drivers,
              activeLoadByDriver,
              allowMixedFallback,
            });
            if (!sel.ok || !sel.driver) {
              skipped.push({ orderId, reason: sel.reason || 'no_driver' });
              continue;
            }
            pickedDriver = sel.driver;
            pickedZoneId = sel.zoneId || '';
            assignReason = sel.reason;
          }

          const driverName = String(pickedDriver.displayName || pickedDriver.name || 'مندوب');
          const driverPhone = String(pickedDriver.phone || pickedDriver.phoneNormalized || '');
          const normMode = normalizeShippingMode(order.shippingMode || order.deliveryMode || order.deliveryType);

          await patchFsDoc(
            projectId,
            accessToken,
            `orders/${orderId}`,
            {
              assignedDriverId: pickedDriver.uid,
              courierName: driverName,
              courierPhone: driverPhone,
              assignedZoneId: pickedZoneId,
              assignedAt: nowIso,
              assignedByUid: caller.uid,
              shippingMode: normMode,
              updatedAt: nowIso,
            },
            [
              'assignedDriverId',
              'courierName',
              'courierPhone',
              'assignedZoneId',
              'assignedAt',
              'assignedByUid',
              'shippingMode',
              'updatedAt',
            ],
          );

          await patchFsDoc(
            projectId,
            accessToken,
            `users/${pickedDriver.uid}`,
            { lastAssignedAt: nowIso, updatedAt: nowIso },
            ['lastAssignedAt', 'updatedAt'],
          );

          activeLoadByDriver[pickedDriver.uid] = (activeLoadByDriver[pickedDriver.uid] || 0) + 1;
          pickedDriver.lastAssignedAt = nowIso;

          await logSecurityEvent(projectId, accessToken, {
            type: 'dispatch_assigned',
            actorUid: caller.uid,
            orderId,
            driverUid: pickedDriver.uid,
            details: {
              orderNo: String(order.orderNo || orderId),
              zoneId: pickedZoneId,
              reason: assignReason,
              mode,
              scope,
            },
          });

          if (callerIdToken) {
            await sendBestEffortFcmStaffAlert(env, callerIdToken, {
              targetUid: pickedDriver.uid,
              title: 'مهمة توصيل جديدة',
              body: `تم إسناد الطلب ${order.orderNo || orderId} إليك.`,
              data: { orderId, type: 'dispatch_assigned' },
            });
          }

          assigned.push({
            orderId,
            orderNo: String(order.orderNo || orderId),
            driverUid: pickedDriver.uid,
            driverName,
            zoneId: pickedZoneId,
            reason: assignReason,
          });
        }

        return jsonResponse({
          ok: true,
          assignedCount: assigned.length,
          skippedCount: skipped.length,
          assigned,
          skipped,
        }, 200, origin);
      }

      return jsonResponse({ error: 'Not Found' }, 404, origin);
    } catch (err) {
      return jsonResponse({
        error: 'حدث خطأ داخلي في خدمة المصادقة.',
        detail: String(err?.message || err).slice(0, 200),
      }, 500, origin);
    }
  },

  async scheduled(event, env, ctx) {
    const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
    let accessToken;
    try {
      accessToken = await getGoogleAccessToken(env);
    } catch {
      return;
    }
    const cronExpr = String(event?.cron || '');
    if (cronExpr === '0 20 * * *') {
      ctx.waitUntil(runDailyDriverSettlement(projectId, accessToken, false).catch(() => {}));
    } else {
      ctx.waitUntil(runHourlyNoResponseCheck(projectId, accessToken).catch(() => {}));
    }
  },
};
