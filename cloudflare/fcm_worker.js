import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

async function getGoogleAccessToken(env) {
  const privateKey = await importPKCS8(env.FCM_PRIVATE_KEY.replace(/\\n/g, '\n'), 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(env.FCM_CLIENT_EMAIL)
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed' }, 405, origin);
    }

    const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
    if (!env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY) {
      return jsonResponse({ error: 'Missing FCM service account secrets' }, 500, origin);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!idToken) return jsonResponse({ error: 'Unauthorized' }, 401, origin);

    try {
      const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      });
      if (!payload.sub) {
        return jsonResponse({ error: 'Invalid token subject' }, 401, origin);
      }
    } catch {
      return jsonResponse({ error: 'Invalid Token' }, 401, origin);
    }

    let bodyJson;
    try {
      bodyJson = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
    }

    const { fcmToken, title, body, data } = bodyJson || {};
    if (!fcmToken || !title || !body) {
      return jsonResponse({ error: 'Missing fields' }, 400, origin);
    }

    const accessToken = await getGoogleAccessToken(env);
    const fcmRes = await fetch(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: String(fcmToken).trim(),
            notification: { title: String(title), body: String(body) },
            data: data && typeof data === 'object' ? data : {},
            android: { priority: 'high' },
          },
        }),
      }
    );

    const result = await fcmRes.json();
    return jsonResponse({ ok: fcmRes.ok, result }, fcmRes.status, origin);
  },
};
