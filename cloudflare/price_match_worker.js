import { createRemoteJWKSet, jwtVerify, SignJWT, importPKCS8 } from 'jose';
import {
  DEFAULT_SYSTEM_LIMITS,
  GEMINI_COUPON_EXTRACTION_PROMPT,
  GEMINI_COUPON_RESPONSE_SCHEMA,
  GEMINI_EXTRACTION_PROMPT,
  GEMINI_PRICE_MATCH_MODEL,
  GEMINI_RESPONSE_SCHEMA,
  evaluateGoldenTrialWorker,
  evaluateQuotaRequest,
  extractPageFromPayload,
  parseGeminiCouponsJson,
  resolveQuotaTier,
  round2,
  runPriceMatchPipeline,
  sanitizePageFields,
  sanitizeScanItems,
  sanitizeSystemLimits,
} from './price_match_core.mjs';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const MAX_IMAGES = 5;
const MAX_ITEMS = 120;
const MAX_IMAGE_BASE64_CHARS = 1_100_000; // ~800 KB decoded
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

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

function parseGeminiItemsJson(rawText) {
  let cleaned = String(rawText ?? '').trim();
  if (!cleaned) return [];
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
        ? parsed.items
        : [];
    return arr
      .filter((x) => x && typeof x === 'object')
      .map((row) => ({
        title: String(row.title ?? '').trim(),
        final_price: round2(Number(row.final_price) || 0),
        struck_price: round2(Number(row.struck_price) || 0),
        variant: String(row.variant ?? '').trim(),
        ...(typeof row.is_coupon_eligible === 'boolean'
          ? { is_coupon_eligible: row.is_coupon_eligible }
          : {}),
      }))
      .filter((x) => x.title.length > 0 && x.final_price > 0);
  } catch {
    return [];
  }
}

async function getGoogleAccessToken(saJsonString) {
  const sa = typeof saJsonString === 'string' ? JSON.parse(saJsonString) : saJsonString;
  const privateKey = await importPKCS8(String(sa.private_key).replace(/\\n/g, '\n'), 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/datastore',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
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

function toFirestoreValue(val) {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { doubleValue: 0 };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((x) => fromFirestoreValue(x));
  }
  if ('mapValue' in val) {
    const out = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function fromFirestoreFields(fieldsObj) {
  const out = {};
  for (const [k, v] of Object.entries(fieldsObj || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

async function getFirestoreDoc(projectId, accessToken, docPath) {
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${docPath}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const json = await res.json();
  return fromFirestoreFields(json?.fields || {});
}

let _cachedLimits = null;
let _cachedLimitsAtMs = 0;

async function getCachedSystemLimits(projectId, accessToken) {
  const now = Date.now();
  if (_cachedLimits && now - _cachedLimitsAtMs < 5 * 60 * 1000) {
    return _cachedLimits;
  }
  if (!accessToken) return DEFAULT_SYSTEM_LIMITS;
  const doc = await getFirestoreDoc(projectId, accessToken, 'app_config/system_limits');
  _cachedLimits = sanitizeSystemLimits(doc || DEFAULT_SYSTEM_LIMITS);
  _cachedLimitsAtMs = now;
  return _cachedLimits;
}

async function createFirestoreDoc(projectId, accessToken, docPath, fieldsObj, updateMaskFields = null) {
  let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${docPath}`;
  if (Array.isArray(updateMaskFields) && updateMaskFields.length > 0) {
    const qs = updateMaskFields
      .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
      .join('&');
    url += `?${qs}`;
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: fieldsObj }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore write failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  return res.json();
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
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'Missing GEMINI_API_KEY secret on server' }, 500, origin);
    }

    let bodyJson;
    try {
      bodyJson = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400, origin);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawDeviceId = String(
      request.headers.get('X-Device-Id') || bodyJson?.deviceId || ''
    )
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '');

    let uid = '';
    let isGuest = false;
    if (idToken) {
      try {
        const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
          issuer: `https://securetoken.google.com/${projectId}`,
          audience: projectId,
        });
        if (!payload.sub) {
          return jsonResponse({ error: 'Invalid Firebase token subject' }, 401, origin);
        }
        uid = String(payload.sub);
      } catch {
        return jsonResponse({ error: 'جلسة الدخول غير صالحة — أعد تسجيل الدخول.' }, 401, origin);
      }
    } else if (rawDeviceId.length >= 8) {
      isGuest = true;
      uid = `guest_${rawDeviceId.slice(0, 64)}`;
    } else {
      return jsonResponse({ error: 'يجب تسجيل الدخول أو إرسال معرف جهاز صالح للمطابقة.' }, 401, origin);
    }

    // مسار استخراج بيانات الكوبون من لقطة شاشة عبر Gemini 3.5 Flash Lite (يتطلب تسجيل دخول صالح).
    const reqUrl = new URL(request.url);
    const reqMode = String(bodyJson?.mode || '').trim().toLowerCase();
    const isCouponOcrRequest =
      reqMode === 'coupon_ocr' || reqUrl.pathname.endsWith('/parse-coupon');
    if (isCouponOcrRequest) {
      if (isGuest || !idToken) {
        return jsonResponse(
          { error: 'تحليل لقطات الكوبون يتطلب تسجيل دخول بحساب موظف.' },
          401,
          origin
        );
      }
      const candidateImages = Array.isArray(bodyJson?.images) && bodyJson.images.length > 0
        ? bodyJson.images
        : bodyJson?.image
          ? [bodyJson.image]
          : [];
      if (candidateImages.length < 1 || candidateImages.length > MAX_IMAGES) {
        return jsonResponse(
          { error: 'يرجى إرسال من 1 إلى 5 صور للكوبون.' },
          400,
          origin
        );
      }
      const couponImages = [];
      for (let i = 0; i < candidateImages.length; i++) {
        const img = candidateImages[i] || {};
        const mimeTypeRaw = String(img.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
        const mimeType = mimeTypeRaw === 'image/jpg' ? 'image/jpeg' : mimeTypeRaw;
        const dataBase64 = String(img.dataBase64 || '').replace(/\s+/g, '');
        if (!ALLOWED_MIME_TYPES.has(mimeType) || !dataBase64) {
          return jsonResponse(
            { error: `صيغة أو بيانات صورة الكوبون رقم ${i + 1} غير صالحة.` },
            400,
            origin
          );
        }
        if (dataBase64.length > MAX_IMAGE_BASE64_CHARS) {
          return jsonResponse(
            { error: `حجم صورة الكوبون رقم ${i + 1} كبير جداً.` },
            413,
            origin
          );
        }
        couponImages.push({ mimeType, dataBase64 });
      }
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_PRICE_MATCH_MODEL}:generateContent`;
      const geminiParts = [
        ...couponImages.map((img) => ({
          inlineData: { mimeType: img.mimeType, data: img.dataBase64 },
        })),
        { text: GEMINI_COUPON_EXTRACTION_PROMPT },
      ];
      const geminiRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': String(env.GEMINI_API_KEY),
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: geminiParts }],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_COUPON_RESPONSE_SCHEMA,
          },
        }),
      });
      if (!geminiRes.ok) {
        const errDetail = await geminiRes.text();
        return jsonResponse(
          {
            error: `تعذّر استخراج بيانات الكوبون عبر Gemini (${geminiRes.status})`,
            detail: errDetail.slice(0, 400),
          },
          502,
          origin
        );
      }
      const geminiJson = await geminiRes.json();
      const parts = geminiJson?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n')
        : '';
      const coupons = parseGeminiCouponsJson(rawText);
      return jsonResponse(
        {
          model: GEMINI_PRICE_MATCH_MODEL,
          coupons,
        },
        200,
        origin
      );
    }

    // مصدر الالتقاط: screenshot (افتراضي) أو accessibility (ماسح شجرة وصول شي إن).
    const source = String(bodyJson?.source || 'screenshot').trim().toLowerCase();
    const isScanSource = source === 'accessibility';

    const rawImages = Array.isArray(bodyJson?.images) ? bodyJson.images : [];
    const rawItems = Array.isArray(bodyJson?.items) ? bodyJson.items : [];

    if (!isScanSource && (rawImages.length < 1 || rawImages.length > MAX_IMAGES)) {
      return jsonResponse({ error: 'يرجى إرسال من 1 إلى 5 لقطات شاشة.' }, 400, origin);
    }
    if (rawItems.length < 1 || rawItems.length > MAX_ITEMS) {
      return jsonResponse({ error: 'قائمة عناصر السلة غير صالحة.' }, 400, origin);
    }

    const images = [];
    for (let i = 0; !isScanSource && i < rawImages.length; i++) {
      const img = rawImages[i] || {};
      const mimeTypeRaw = String(img.mimeType || 'image/jpeg').split(';')[0].trim().toLowerCase();
      const mimeType = mimeTypeRaw === 'image/jpg' ? 'image/jpeg' : mimeTypeRaw;
      const dataBase64 = String(img.dataBase64 || '').replace(/\s+/g, '');
      if (!ALLOWED_MIME_TYPES.has(mimeType) || !dataBase64) {
        return jsonResponse({ error: `صيغة أو بيانات الصورة رقم ${i + 1} غير صالحة.` }, 400, origin);
      }
      if (dataBase64.length > MAX_IMAGE_BASE64_CHARS) {
        return jsonResponse({ error: `حجم الصورة رقم ${i + 1} كبير جداً بعد التصغير.` }, 413, origin);
      }
      images.push({ mimeType, dataBase64 });
    }

    const targets = rawItems
      .map((entry) => ({
        lineId: String(entry?.lineId ?? '').trim().slice(0, 120),
        goodsId: String(entry?.goodsId ?? '').trim().slice(0, 64),
        title: String(entry?.title ?? '').trim().slice(0, 300),
        variant: String(entry?.variant ?? '').trim().slice(0, 120),
        qty: Math.max(1, Math.min(99, Math.round(Number(entry?.qty) || 1))),
        webPrice: round2(Math.max(0, Number(entry?.webPrice) || 0)),
      }))
      .filter((t) => t.lineId.length > 0 && t.title.length > 0);

    if (targets.length === 0) {
      return jsonResponse({ error: 'لا توجد عناصر صالحة في السلة للمطابقة.' }, 400, origin);
    }

    const auditEnabled = Boolean(env.FIREBASE_SERVICE_ACCOUNT);
    const accessToken = auditEnabled ? await getGoogleAccessToken(env.FIREBASE_SERVICE_ACCOUNT) : '';
    const limitsCfg = await getCachedSystemLimits(projectId, accessToken);
    const totalPieces = targets.reduce((sum, t) => sum + t.qty, 0);
    const totalWebSar = targets.reduce((sum, t) => sum + t.webPrice * t.qty, 0);

    let userDoc = null;
    let tier = 'guest';
    let quotaCheck = { allowed: true, unlimited: true, nextQuotaDoc: null };
    let trialDecision = { allowed: true, shouldDecrement: false };
    const quotaDocId = isGuest
      ? `guest_${rawDeviceId.slice(0, 64)}`
      : `user_${uid}`;

    if (auditEnabled) {
      if (!isGuest) {
        userDoc = await getFirestoreDoc(projectId, accessToken, `users/${uid}`);
      }
      tier = resolveQuotaTier(userDoc, isGuest);
      if (source === 'floating_scanner' || bodyJson?.useGoldenTrial === true) {
        trialDecision = evaluateGoldenTrialWorker({
          tier,
          userDoc,
          nowMs: Date.now(),
          limits: limitsCfg,
        });
        if (!trialDecision.allowed) {
          return jsonResponse(
            {
              error: trialDecision.reason,
              code: 'GOLDEN_TRIAL_EXHAUSTED',
            },
            403,
            origin
          );
        }
      }
      const existingQuota = await getFirestoreDoc(
        projectId,
        accessToken,
        `price_match_quotas/${quotaDocId}`
      );
      quotaCheck = evaluateQuotaRequest({
        tier,
        itemCount: totalPieces,
        webTotalSar: totalWebSar,
        quotaDoc: existingQuota,
        nowMs: Date.now(),
        limits: limitsCfg,
      });
      if (!quotaCheck.allowed) {
        return jsonResponse(
          {
            error: quotaCheck.reason,
            code: quotaCheck.code,
          },
          quotaCheck.status || 429,
          origin
        );
      }
    }

    let extractedItems;
    let page = sanitizePageFields(bodyJson?.page);
    if (isScanSource) {
      const scan = sanitizeScanItems(bodyJson?.extractedItems);
      if (scan.error) {
        return jsonResponse({ error: scan.error }, 400, origin);
      }
      extractedItems = scan.items;
    } else {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_PRICE_MATCH_MODEL}:generateContent`;
      const geminiParts = [
        ...images.map((img) => ({
          inlineData: {
            mimeType: img.mimeType,
            data: img.dataBase64,
          },
        })),
        {
          text: `${GEMINI_EXTRACTION_PROMPT}\nعدد الصور المرفقة: ${images.length}`,
        },
      ];

      const geminiRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': String(env.GEMINI_API_KEY),
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: geminiParts }],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
          },
        }),
      });

      if (!geminiRes.ok) {
        const errDetail = await geminiRes.text();
        return jsonResponse(
          {
            error: `تعذّر استخراج الأسعار عبر Gemini (${geminiRes.status})`,
            detail: errDetail.slice(0, 400),
          },
          502,
          origin
        );
      }

      const geminiJson = await geminiRes.json();
      const parts = geminiJson?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n')
        : '';
      extractedItems = parseGeminiItemsJson(rawText);
      page = extractPageFromPayload(rawText);
    }

    const auditId = `pm_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

    const pipelineResult = runPriceMatchPipeline(targets, extractedItems, {
      source,
      reviewSeed: auditId,
      stage: String(bodyJson?.stage ?? 'initial_shared'),
      page,
    });
    const storagePaths = [];
    const createdAtIso = new Date().toISOString();

    for (let i = 0; auditEnabled && i < images.length; i++) {
      const shotPath = `price_match_audits/${auditId}/screenshots/shot_${i + 1}`;
      storagePaths.push(shotPath);
      const shotFields = {
        userId: { stringValue: uid },
        index: { integerValue: String(i + 1) },
        mimeType: { stringValue: images[i].mimeType },
        imageBytes: { bytesValue: images[i].dataBase64 },
        createdAt: { timestampValue: createdAtIso },
      };
      await createFirestoreDoc(projectId, accessToken, shotPath, shotFields);
    }

    const auditFields = toFirestoreFields({
      auditId,
      userId: uid,
      model: isScanSource ? 'accessibility-scan' : GEMINI_PRICE_MATCH_MODEL,
      source,
      sheinAppVersion: String(bodyJson?.sheinAppVersion ?? '').slice(0, 40),
      appVersion: String(bodyJson?.appVersion ?? '').slice(0, 40),
      captureDurationMs: Math.max(0, Math.round(Number(bodyJson?.captureDurationMs) || 0)),
      storagePaths,
      extractedCount: extractedItems.length,
      extractedItems,
      webTotalSar: pipelineResult.webTotalSar,
      approvedTotalSar: pipelineResult.approvedTotalSar,
      matchedCount: pipelineResult.matchedCount,
      pendingCount: pipelineResult.pendingCount,
      review_required: pipelineResult.reviewRequired,
      stage: pipelineResult.stage,
      pricingStage: pipelineResult.pricingStage,
      rejectionReasons: pipelineResult.rejectionReasons,
      page: pipelineResult.page,
      results: pipelineResult.results,
    });
    auditFields.createdAt = { timestampValue: createdAtIso };
    if (auditEnabled) {
      await createFirestoreDoc(
        projectId,
        accessToken,
        `price_match_audits/${auditId}`,
        auditFields
      );
      if (quotaCheck.nextQuotaDoc) {
        await createFirestoreDoc(
          projectId,
          accessToken,
          `price_match_quotas/${quotaDocId}`,
          toFirestoreFields(quotaCheck.nextQuotaDoc)
        );
      }
      if (!isGuest && trialDecision.shouldDecrement && Number.isInteger(trialDecision.nextUsesLeft)) {
        await createFirestoreDoc(
          projectId,
          accessToken,
          `users/${uid}`,
          toFirestoreFields({ goldenTrialUsesLeft: trialDecision.nextUsesLeft }),
          ['goldenTrialUsesLeft']
        );
      }
    }

    return jsonResponse(
      {
        auditId,
        source,
        model: isScanSource ? 'accessibility-scan' : GEMINI_PRICE_MATCH_MODEL,
        review_required: pipelineResult.reviewRequired,
        stage: pipelineResult.stage,
        pricingStage: pipelineResult.pricingStage,
        rejectionReasons: pipelineResult.rejectionReasons,
        storagePaths,
        webTotalSar: pipelineResult.webTotalSar,
        approvedTotalSar: pipelineResult.approvedTotalSar,
        matchedCount: pipelineResult.matchedCount,
        pendingCount: pipelineResult.pendingCount,
        results: pipelineResult.results,
      },
      200,
      origin
    );
  },
};
