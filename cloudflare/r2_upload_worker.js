/**
 * Yemen Seloo V3.1 — Cloudflare R2 Proof Upload Worker
 * - Verifies Firebase Auth ID Token (RS256) against Google SecureToken JWKS via `jose`
 * - Enforces PUT /proof/{docId} or /settlement/{docId} or /master/{docId}
 * - Enforces image/webp or image/jpeg and max size 150 KB (0 Firebase Cloud Storage cost)
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

const MAX_BYTES = 150 * 1024;
const MAX_CUSTOMER_INVOICE_PDF_BYTES = 1536 * 1024; // 1.5 MB independent limit for customer PDF invoices
const ALLOWED_FOLDERS = new Set(['proof', 'settlement', 'master', 'return', 'refund', 'guide', 'invoice', 'catalog', 'customer_invoices']);
const FOLDER_ROLE_GUARDS = new Map([
  ['refund', { roles: new Set(['admin', 'manager', 'owner', 'accountant', 'accounting']), msg: 'Forbidden — only admin or accountant can upload refund proofs' }],
  ['guide', { roles: new Set(['admin', 'manager', 'owner', 'cs_manager']), msg: 'Forbidden — only admin or cs_manager can upload staff guide images' }],
  ['invoice', { roles: new Set(['admin', 'manager', 'owner', 'uploader']), msg: 'Forbidden — only admin or uploader can upload buying batch invoices' }],
  ['catalog', { roles: new Set(['admin', 'manager', 'owner', 'marketer']), msg: 'Forbidden — only admin or marketer can upload catalog product images' }],
  ['customer_invoices', { roles: new Set(['admin', 'manager', 'owner', 'accountant', 'accounting', 'cs_manager', 'cs', 'support']), msg: 'Forbidden — only admin, accountant, or CS staff can upload customer invoice PDFs' }],
]);
const ALLOWED_MIME = new Map([
  ['image/webp', 'webp'],
  ['image/jpeg', 'jpg'],
]);

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data, status = 200, origin = '*') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
    },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);

    // Optional public file proxy route: GET /file/<key...>
    if (request.method === 'GET' && segments[0] === 'file' && segments.length >= 2) {
      const objectKey = segments.slice(1).join('/');
      const obj = await env.PROOFS_BUCKET.get(objectKey);
      if (!obj) {
        return jsonResponse({ error: 'Not found' }, 404, origin);
      }
      const headers = new Headers(corsHeaders(origin));
      obj.writeHttpMetadata(headers);
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(obj.body, { status: 200, headers });
    }

    if (request.method !== 'PUT') {
      return jsonResponse({ error: 'Method not allowed — use PUT' }, 405, origin);
    }

    if (segments.length !== 2 || !ALLOWED_FOLDERS.has(segments[0])) {
      return jsonResponse({ error: 'Invalid path. Expected /{proof|settlement|master|return|refund|guide|invoice|catalog|customer_invoices}/{id}' }, 400, origin);
    }

    const folder = segments[0];
    const docId = segments[1].replace(/[^a-zA-Z0-9_-]/g, '');
    if (!docId) {
      return jsonResponse({ error: 'Invalid document ID' }, 400, origin);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse({ error: 'Missing Bearer Firebase ID token' }, 401, origin);
    }

    const projectId = env.FIREBASE_PROJECT_ID || 'yemen-seloo-app';
    let verifiedPayload;
    try {
      const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      });
      if (!payload.sub) {
        return jsonResponse({ error: 'Invalid token subject' }, 401, origin);
      }
      verifiedPayload = payload;
    } catch (err) {
      return jsonResponse({ error: 'Unauthorized Firebase token', detail: String(err) }, 401, origin);
    }

    // Strict fail-closed role checks for sensitive R2 folders (reject inactive or temporarily suspended users).
    const folderGuard = FOLDER_ROLE_GUARDS.get(folder);
    if (folderGuard) {
      const allowedSet = folderGuard.roles;
      const uid = String(verifiedPayload.sub);
      let isAllowed = false;
      try {
        const fsRes = await fetch(
          `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (fsRes.ok) {
          const fsDoc = await fsRes.json();
          const fields = fsDoc?.fields || {};
          const active = fields.isActive?.booleanValue !== false;
          const suspended = fields.isTemporarilySuspended?.booleanValue === true;
          const primaryRole = String(fields.role?.stringValue || '').trim().toLowerCase();
          const roleValues = Array.isArray(fields.roles?.arrayValue?.values)
            ? fields.roles.arrayValue.values.map((v) => String(v?.stringValue || '').trim().toLowerCase())
            : [];
          const hasRole = allowedSet.has(primaryRole) || roleValues.some((roleVal) => allowedSet.has(roleVal));
          isAllowed = active && !suspended && hasRole;
        }
      } catch {
        isAllowed = false;
      }
      if (!isAllowed) {
        return jsonResponse({ error: folderGuard.msg }, 403, origin);
      }
    }

    const rawContentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    const isCustomerInvoicePdf = folder === 'customer_invoices';
    let ext = null;
    let maxAllowedBytes = MAX_BYTES;
    if (isCustomerInvoicePdf) {
      if (rawContentType !== 'application/pdf') {
        return jsonResponse({ error: 'Unsupported Content-Type for customer_invoices. Allowed: application/pdf' }, 415, origin);
      }
      ext = 'pdf';
      maxAllowedBytes = MAX_CUSTOMER_INVOICE_PDF_BYTES;
    } else {
      ext = ALLOWED_MIME.get(rawContentType);
      if (!ext) {
        return jsonResponse({ error: 'Unsupported Content-Type. Allowed: image/webp, image/jpeg' }, 415, origin);
      }
    }

    const bodyBuffer = await request.arrayBuffer();
    if (!bodyBuffer || bodyBuffer.byteLength === 0) {
      return jsonResponse({ error: isCustomerInvoicePdf ? 'Empty PDF payload' : 'Empty image payload' }, 400, origin);
    }
    if (bodyBuffer.byteLength > maxAllowedBytes) {
      const limitLabel = isCustomerInvoicePdf ? '1.5 MB' : '150 KB';
      return jsonResponse({ error: `Payload exceeds ${limitLabel} (${bodyBuffer.byteLength} bytes)` }, 413, origin);
    }

    const key = isCustomerInvoicePdf
      ? `customer_invoices/${docId}.pdf`
      : `${folder}/${docId}_${Date.now()}.${ext}`;
    await env.PROOFS_BUCKET.put(key, bodyBuffer, {
      httpMetadata: {
        contentType: rawContentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        uploadedByUid: String(verifiedPayload.sub),
        docId,
        folder,
      },
    });

    const publicBase = (env.R2_PUBLIC_URL || `${url.origin}/file`).replace(/\/+$/, '');
    return jsonResponse(
      {
        ok: true,
        key,
        url: `${publicBase}/${key}`,
        size: bodyBuffer.byteLength,
        contentType: rawContentType,
      },
      200,
      origin,
    );
  },
};
