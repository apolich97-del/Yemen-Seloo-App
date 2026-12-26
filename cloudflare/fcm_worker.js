import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';
import {
  dedupeTokens,
  evaluateNotifyStaffUid,
  expandTargetRoles,
  isAuthorizedCustomerNotifier,
  isAuthorizedStaff,
  isCustomerAllowedStaffNotification,
  MAIN_MANAGER_EMAIL,
  stringifyDataMap,
  userHasAnyRole,
} from './fcm_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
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

function resolveServiceAccount(env) {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: parsed.client_email,
          privateKeyPem: parsed.private_key.replace(/\\n/g, '\n'),
          projectId: parsed.project_id || env.FIREBASE_PROJECT_ID || 'yemen-seloo-app',
        };
      }
    } catch {
      // fall through to legacy secrets
    }
  }
  if (env.FCM_CLIENT_EMAIL && env.FCM_PRIVATE_KEY) {
    return {
      clientEmail: env.FCM_CLIENT_EMAIL,
      privateKeyPem: env.FCM_PRIVATE_KEY.replace(/\\n/g, '\n'),
      projectId: env.FIREBASE_PROJECT_ID || 'yemen-seloo-app',
    };
  }
  return null;
}

async function getGoogleAccessToken(sa, scope) {
  const privateKey = await importPKCS8(sa.privateKeyPem, 'RS256');
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.clientEmail)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'OAuth token exchange failed');
  }
  return data.access_token;
}

function decodeFsValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(decodeFsValue);
  }
  if ('mapValue' in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFsValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFsDoc(doc) {
  if (!doc || !doc.fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = decodeFsValue(v);
  }
  return out;
}

async function getFsDoc(projectId, accessToken, docPath) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const json = await res.json();
  return decodeFsDoc(json);
}

async function queryStaffUsers(projectId, accessToken, targetRoles) {
  const expanded = expandTargetRoles(targetRoles);
  if (expanded.length === 0) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const run = async (structuredQuery) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) return [];
    const rows = await res.json();
    return rows
      .filter((r) => r && r.document)
      .map((r) => ({ name: r.document.name, data: decodeFsDoc(r.document) }))
      .filter((r) => r.data);
  };

  const primary = await run({
    from: [{ collectionId: 'users' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'role' },
        op: 'IN',
        value: { arrayValue: { values: expanded.slice(0, 10).map((r) => ({ stringValue: r })) } },
      },
    },
    limit: 100,
  });

  const secondary = await run({
    from: [{ collectionId: 'users' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'roles' },
        op: 'ARRAY_CONTAINS_ANY',
        value: { arrayValue: { values: expanded.slice(0, 10).map((r) => ({ stringValue: r })) } },
      },
    },
    limit: 100,
  });

  const byName = new Map();
  for (const row of [...primary, ...secondary]) {
    if (userHasAnyRole(row.data, expanded)) {
      byName.set(row.name, row.data);
    }
  }
  return Array.from(byName.values());
}

async function sendFcmMessage(projectId, accessToken, token, title, body, data) {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: String(token).trim(),
          notification: { title: String(title), body: String(body) },
          data: stringifyDataMap(data),
          android: { priority: 'high' },
        },
      }),
    }
  );
  let result = {};
  try {
    result = await res.json();
  } catch {
    result = {};
  }
  return { ok: res.ok, status: res.status, result };
}

async function sendToTokens(projectId, accessToken, tokens, title, body, data) {
  let sent = 0;
  let failed = 0;
  await Promise.all(
    tokens.map(async (tok) => {
      try {
        const r = await sendFcmMessage(projectId, accessToken, tok, title, body, data);
        if (r.ok) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    })
  );
  return { targetTokens: tokens.length, sent, failed };
}

async function verifyCaller(request, projectId) {
  const authHeader = request.headers.get('Authorization') || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!idToken) return null;
  try {
    const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });
    if (!payload.sub) return null;
    return {
      uid: String(payload.sub),
      email: String(payload.email || '').trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method === 'GET' && (path === '/health' || path === '/')) {
      return jsonResponse({ ok: true, service: 'yemen-seloo-fcm' }, 200, origin);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    const sa = resolveServiceAccount(env);
    if (!sa) {
      return jsonResponse({ error: 'Missing FCM service account secrets' }, 500, origin);
    }
    const projectId = sa.projectId;

    const caller = await verifyCaller(request, projectId);
    if (!caller) {
      return jsonResponse({ error: 'Unauthorized' }, 401, origin);
    }

    let bodyJson;
    try {
      bodyJson = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
    }

    // المسار الجديد 1: إشعار فريق الموظفين حسب الدور من السيرفر (لا تُكشف التوكنات للعميل أبداً)
    if (path === '/notify-staff-role') {
      const requestedRoles = bodyJson?.roles || (bodyJson?.role ? [bodyJson.role] : []);
      const title = String(bodyJson?.title || '').trim();
      const body = String(bodyJson?.body || '').trim();
      const data = bodyJson?.data && typeof bodyJson.data === 'object' ? bodyJson.data : {};
      if (!title || !body || !Array.isArray(requestedRoles) || requestedRoles.length === 0) {
        return jsonResponse({ error: 'Missing role(s), title, or body' }, 400, origin);
      }

      const expanded = expandTargetRoles(requestedRoles);
      if (expanded.length === 0) {
        return jsonResponse({ error: 'Invalid target role' }, 400, origin);
      }

      const accessToken = await getGoogleAccessToken(
        sa,
        'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore'
      );

      if (!isCustomerAllowedStaffNotification(data.type, expanded)) {
        const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
        if (!isAuthorizedStaff(callerDoc, caller.email)) {
          return jsonResponse({ error: 'Forbidden' }, 403, origin);
        }
      }

      const staffUsers = await queryStaffUsers(projectId, accessToken, expanded);
      const tokenSet = new Set();
      for (const u of staffUsers) {
        const toks = dedupeTokens(u.deviceTokens, u.fcmToken, 5);
        for (const t of toks) tokenSet.add(t);
      }

      const tokens = Array.from(tokenSet);
      const summary = await sendToTokens(projectId, accessToken, tokens, title, body, data);
      return jsonResponse({
        ok: true,
        matchedUsers: staffUsers.length,
        ...summary,
      }, 200, origin);
    }

    // المسار الجديد: إشعار موظف محدد عبر UID (admin/cs_manager فقط — ممنوع للعملاء)
    if (path === '/notify-staff-uid') {
      const targetUid = String(bodyJson?.targetUid || '').trim();
      if (!targetUid) {
        return jsonResponse({ error: 'Missing targetUid' }, 400, origin);
      }
      if (!globalThis.__fcmStaffRateLimit) globalThis.__fcmStaffRateLimit = new Map();
      const now = Date.now();
      const bucket = (globalThis.__fcmStaffRateLimit.get(caller.uid) || []).filter((t) => now - t < 60_000);
      if (bucket.length >= 20) {
        return jsonResponse({ error: 'تم تجاوز حد إرسال الإشعارات مؤقتاً — حاول بعد دقيقة.' }, 429, origin);
      }
      bucket.push(now);
      globalThis.__fcmStaffRateLimit.set(caller.uid, bucket);

      const accessToken = await getGoogleAccessToken(
        sa,
        'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore'
      );
      const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
      const targetDoc = await getFsDoc(projectId, accessToken, `users/${targetUid}`);
      const check = evaluateNotifyStaffUid({
        callerDoc,
        callerEmail: caller.email,
        targetDoc,
        title: bodyJson?.title,
        body: bodyJson?.body,
      });
      if (!check.ok) {
        return jsonResponse({ error: check.error }, check.status || 403, origin);
      }
      const data = bodyJson?.data && typeof bodyJson.data === 'object' ? bodyJson.data : {};
      const tokens = dedupeTokens(targetDoc.deviceTokens, targetDoc.fcmToken, 5);
      const summary = await sendToTokens(projectId, accessToken, tokens, check.title, check.body, data);
      return jsonResponse({ ok: true, ...summary }, 200, origin);
    }

    // المسار الجديد 2: إشعار عميل محدد من قِبل موظف مصرح له عبر السيرفر
    if (path === '/notify-customer') {
      const customerId = String(bodyJson?.customerId || '').trim();
      const title = String(bodyJson?.title || '').trim();
      const body = String(bodyJson?.body || '').trim();
      const data = bodyJson?.data && typeof bodyJson.data === 'object' ? bodyJson.data : {};
      if (!customerId || !title || !body) {
        return jsonResponse({ error: 'Missing customerId, title, or body' }, 400, origin);
      }

      const accessToken = await getGoogleAccessToken(
        sa,
        'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore'
      );

      const callerDoc = await getFsDoc(projectId, accessToken, `users/${caller.uid}`);
      if (!isAuthorizedCustomerNotifier(callerDoc, caller.email) && caller.email !== MAIN_MANAGER_EMAIL) {
        return jsonResponse({ error: 'Forbidden' }, 403, origin);
      }

      const customerDoc = await getFsDoc(projectId, accessToken, `users/${customerId}`);
      if (!customerDoc) {
        return jsonResponse({ ok: true, targetTokens: 0, sent: 0, failed: 0 }, 200, origin);
      }
      const tokens = dedupeTokens(customerDoc.deviceTokens, customerDoc.fcmToken, 5);
      const summary = await sendToTokens(projectId, accessToken, tokens, title, body, data);
      return jsonResponse({ ok: true, ...summary }, 200, origin);
    }

    // المسار السابق (توافق كامل مع الطلبات القديمة بتوكن مباشر)
    const { fcmToken, title, body, data } = bodyJson || {};
    if (!fcmToken || !title || !body) {
      return jsonResponse({ error: 'Missing fields' }, 400, origin);
    }

    const accessToken = await getGoogleAccessToken(
      sa,
      'https://www.googleapis.com/auth/firebase.messaging'
    );
    const r = await sendFcmMessage(projectId, accessToken, fcmToken, title, body, data);
    return jsonResponse({ ok: r.ok, result: r.result }, r.status, origin);
  },
};
