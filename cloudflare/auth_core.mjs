// Core pure logic & Web Crypto utilities for Yemen Seloo Auth Worker (IMP-ORDER-V14.9.1)
// Zero firebase-admin dependency — uses Web Crypto PBKDF2-SHA256 & jose Custom Tokens.

export const PBKDF2_ITERATIONS = 15000;
export const MAX_WRONG_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const MAX_REQUESTS_PER_HOUR = 3;
export const HOUR_MS = 60 * 60 * 1000;
export const TEMP_PIN_TTL_MS = 180 * 1000; // 3 minutes
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const GOLDEN_TRIAL_MS = 48 * 60 * 60 * 1000; // 48 hours

export const DEFAULT_PHONE_VERIFICATION_CONFIG = {
  auto_phone_otp_enabled: false,
  manual_verification_enabled: true,
};

export function toLatinDigits(input) {
  return String(input ?? '').replace(/[٠-٩]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  ).replace(/[۰-۹]/g, (d) =>
    String(d.charCodeAt(0) - 0x06f0)
  );
}

/**
 * Normalize phone number to canonical digits-only E.164 (without leading +).
 * Handles Yemen local formats like 7xxxxxxxx or 07xxxxxxxx -> 9677xxxxxxxx.
 */
export function normalizePhone(rawPhone) {
  let digits = toLatinDigits(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 9 && digits.startsWith('7')) {
    digits = '967' + digits;
  } else if (digits.length === 10 && digits.startsWith('07')) {
    digits = '967' + digits.slice(1);
  }
  return digits;
}

export function isValidPhone(normalized) {
  return /^\d{9,15}$/.test(normalized);
}

export function toE164(normalized) {
  return normalized ? `+${normalized}` : '';
}

export function isValidPin(pin) {
  const clean = toLatinDigits(pin).trim();
  return /^\d{4}$/.test(clean);
}

export function generateRandomDigits(length = 4) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String(bytes[i] % 10);
  }
  return out;
}

export function generateHexSecret(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function timingSafeEqualStr(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(value) {
  const encoded = new TextEncoder().encode(String(value ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

/**
 * Hash a 4-digit PIN using PBKDF2-SHA256 (15,000 iterations) + random salt + server pepper.
 */
export async function hashPinPbkdf2(pin, pepper, saltB64 = null, iterations = PBKDF2_ITERATIONS) {
  const cleanPin = toLatinDigits(pin).trim();
  const safeIterations = Math.max(10000, Math.min(20000, Math.round(iterations)));
  const saltBytes = saltB64
    ? base64ToBytes(saltB64)
    : crypto.getRandomValues(new Uint8Array(16));
  const material = new TextEncoder().encode(`${cleanPin}:${String(pepper ?? '')}`);
  const key = await crypto.subtle.importKey(
    'raw',
    material,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    key,
    256
  );
  return {
    hash: bytesToBase64(new Uint8Array(bits)),
    salt: bytesToBase64(saltBytes),
    iterations: safeIterations,
    algo: 'PBKDF2-SHA256',
  };
}

export async function verifyPinPbkdf2(pin, pepper, stored) {
  if (!stored || !stored.hash || !stored.salt) return false;
  const derived = await hashPinPbkdf2(
    pin,
    pepper,
    stored.salt,
    Number(stored.iterations) || PBKDF2_ITERATIONS
  );
  return timingSafeEqualStr(derived.hash, stored.hash);
}

/**
 * Arabic text normalization for smart password reset identity matching:
 * strips tashkeel, normalizes أ/إ/آ -> ا, ى -> ي, ة -> ه, Arabic digits -> Latin,
 * removes punctuation and collapses whitespace.
 */
export function normalizeArabicIdentity(text) {
  return toLatinDigits(text)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function charTrigrams(str) {
  const s = `  ${str}  `;
  const set = new Set();
  for (let i = 0; i <= s.length - 3; i++) {
    set.add(s.slice(i, i + 3));
  }
  return set;
}

function jaccardSet(a, b) {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function lcsRatio(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  const prev = new Array(n + 1).fill(0);
  const curr = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) curr[j] = prev[j - 1] + 1;
      else curr[j] = Math.max(prev[j], curr[j - 1]);
    }
    for (let j = 0; j <= n; j++) {
      prev[j] = curr[j];
      curr[j] = 0;
    }
  }
  return (2 * prev[n]) / (m + n);
}

export function computeArabicSimilarity(aRaw, bRaw) {
  const a = normalizeArabicIdentity(aRaw);
  const b = normalizeArabicIdentity(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const tri = jaccardSet(charTrigrams(a), charTrigrams(b));
  const tokA = new Set(a.split(' ').filter(Boolean));
  const tokB = new Set(b.split(' ').filter(Boolean));
  const tok = jaccardSet(tokA, tokB);
  const seq = lcsRatio(a, b);
  return Math.round((0.5 * tri + 0.3 * tok + 0.2 * seq) * 10000) / 10000;
}

/**
 * Rate-limit check for auth_throttle/{key}.
 * Rules: 5 wrong attempts => 15 min lock; 3 requests/hour for request-scoped actions.
 */
export function evaluateThrottle(doc, nowMs = Date.now(), { checkHourlyRequests = false } = {}) {
  const lockedUntilMs = Number(doc?.lockedUntilMs) || 0;
  if (lockedUntilMs > nowMs) {
    const remainingSec = Math.ceil((lockedUntilMs - nowMs) / 1000);
    return {
      allowed: false,
      reason: `تم قفل المحاولات مؤقتاً — يرجى المحاولة بعد ${Math.ceil(remainingSec / 60)} دقيقة.`,
      retryAfterSec: remainingSec,
      code: 'RATE_LIMITED',
    };
  }
  if (checkHourlyRequests) {
    const windowStart = Number(doc?.reqWindowStartMs) || 0;
    const reqCount = nowMs - windowStart < HOUR_MS ? Number(doc?.reqCount) || 0 : 0;
    if (reqCount >= MAX_REQUESTS_PER_HOUR) {
      return {
        allowed: false,
        reason: 'تجاوزت الحد المسموح من الطلبات في الساعة — يرجى الانتظار والمحاولة لاحقاً.',
        retryAfterSec: Math.ceil((windowStart + HOUR_MS - nowMs) / 1000),
        code: 'HOURLY_LIMIT',
      };
    }
  }
  return { allowed: true };
}

export function nextThrottleAfterFailure(doc, nowMs = Date.now()) {
  const prevLock = Number(doc?.lockedUntilMs) || 0;
  const baseFails = prevLock > nowMs ? Number(doc?.failedAttempts) || 0 : (
    prevLock > 0 && nowMs >= prevLock ? 0 : Number(doc?.failedAttempts) || 0
  );
  const failedAttempts = baseFails + 1;
  const shouldLock = failedAttempts >= MAX_WRONG_ATTEMPTS;
  const lockedUntilMs = shouldLock ? nowMs + LOCKOUT_MS : 0;
  return {
    failedAttempts,
    lockedUntilMs,
    reqWindowStartMs: Number(doc?.reqWindowStartMs) || nowMs,
    reqCount: Number(doc?.reqCount) || 0,
    updatedAtMs: nowMs,
    expiresAt: new Date(nowMs + Math.max(LOCKOUT_MS, HOUR_MS) * 2).toISOString(),
  };
}

export function nextThrottleAfterRequest(doc, nowMs = Date.now()) {
  const prevStart = Number(doc?.reqWindowStartMs) || 0;
  const inWindow = nowMs - prevStart < HOUR_MS;
  return {
    failedAttempts: Number(doc?.failedAttempts) || 0,
    lockedUntilMs: Number(doc?.lockedUntilMs) || 0,
    reqWindowStartMs: inWindow ? prevStart : nowMs,
    reqCount: inWindow ? (Number(doc?.reqCount) || 0) + 1 : 1,
    updatedAtMs: nowMs,
    expiresAt: new Date(nowMs + HOUR_MS * 2).toISOString(),
  };
}

export function nextThrottleAfterSuccess(nowMs = Date.now()) {
  return {
    failedAttempts: 0,
    lockedUntilMs: 0,
    reqWindowStartMs: nowMs,
    reqCount: 0,
    updatedAtMs: nowMs,
    expiresAt: new Date(nowMs + HOUR_MS * 2).toISOString(),
  };
}

/**
 * Evaluate strict smart password-reset rules (IMP-ORDER-V14.9.1 section 4.4 & 4.5).
 * No National ID is ever required or accepted.
 */
export function evaluateSmartResetPolicy({
  inputPhone,
  inputFullName,
  inputCity,
  inputAddress,
  inputLastOrderNo,
  inputLastOrderAmountSar,
  accountPhone,
  accountFullName,
  accountCity,
  accountAddress,
  walletBalanceSar = 0,
  hasOrders = false,
  isVipOrScannerUnlocked = false,
  lastOrderNo = '',
  lastOrderAmountSar = null,
}) {
  const normInputPhone = normalizePhone(inputPhone);
  const normAccountPhone = normalizePhone(accountPhone);
  const phoneExact = Boolean(normInputPhone) && normInputPhone === normAccountPhone;

  const nameScore = computeArabicSimilarity(inputFullName, accountFullName);
  const cityScore = computeArabicSimilarity(inputCity, accountCity);
  const addrScore = computeArabicSimilarity(
    `${inputCity ?? ''} ${inputAddress ?? ''}`,
    `${accountCity ?? ''} ${accountAddress ?? ''}`
  );

  const highRiskAccount =
    Number(walletBalanceSar) > 0 || Boolean(hasOrders) || Boolean(isVipOrScannerUnlocked);

  const cleanInputOrderNo = String(inputLastOrderNo ?? '').trim().toUpperCase();
  const cleanAccountOrderNo = String(lastOrderNo ?? '').trim().toUpperCase();
  const orderNoMatch =
    Boolean(cleanInputOrderNo) &&
    Boolean(cleanAccountOrderNo) &&
    cleanInputOrderNo === cleanAccountOrderNo;

  const parsedInputAmount =
    inputLastOrderAmountSar === null ||
    inputLastOrderAmountSar === undefined ||
    String(inputLastOrderAmountSar).trim() === ''
      ? NaN
      : Number(toLatinDigits(inputLastOrderAmountSar));
  const parsedAccountAmount =
    lastOrderAmountSar === null ||
    lastOrderAmountSar === undefined ||
    String(lastOrderAmountSar).trim() === ''
      ? NaN
      : Number(lastOrderAmountSar);
  const orderAmountMatch =
    Number.isFinite(parsedInputAmount) &&
    Number.isFinite(parsedAccountAmount) &&
    parsedInputAmount > 0 &&
    Math.abs(parsedInputAmount - parsedAccountAmount) <= 5.0;

  const orderEvidenceMatch = orderNoMatch || orderAmountMatch;

  // Accounts with balance > 0, past orders, or VIP/scanner unlocked require strict auto-approval.
  if (highRiskAccount) {
    const autoApprove =
      phoneExact &&
      nameScore >= 0.8 &&
      addrScore >= 0.7 &&
      orderEvidenceMatch;
    return {
      autoApprove,
      createTicket: !autoApprove,
      highRiskAccount: true,
      metrics: {
        phoneExact,
        nameScore,
        cityScore,
        addrScore,
        orderEvidenceMatch,
      },
    };
  }

  // New accounts without orders and wallet == 0: always route to manual CS ticket.
  return {
    autoApprove: false,
    createTicket: true,
    highRiskAccount: false,
    metrics: {
      phoneExact,
      nameScore,
      cityScore,
      addrScore,
      orderEvidenceMatch,
    },
  };
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function isStaffRole(role, roles = []) {
  const allowed = new Set(['admin', 'manager', 'owner', 'cs', 'support']);
  if (allowed.has(String(role ?? '').trim())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim()));
  }
  return false;
}

export function isFinanceOrAdminRole(role, roles = []) {
  const allowed = new Set(['admin', 'manager', 'owner', 'accountant', 'accounting', 'cs', 'support']);
  if (allowed.has(String(role ?? '').trim())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim()));
  }
  return false;
}

/**
 * Evaluates whether /ensure-verify-code should reject, reuse existing code, or generate a new 4-digit code.
 */
export function evaluateEnsureVerifyCode(userDoc) {
  const rawPhone = String(userDoc?.phone || userDoc?.phoneNormalized || '').trim();
  const norm = normalizePhone(rawPhone);
  if (!rawPhone || !isValidPhone(norm)) {
    return { action: 'missing_phone', error: 'أضف رقم هاتفك أولاً.' };
  }
  const existingCode = String(userDoc?.verifyCode || '').trim();
  if (/^\d{4}$/.test(existingCode)) {
    return { action: 'reuse', verifyCode: existingCode, phone: norm };
  }
  return { action: 'generate', phone: norm };
}

/**
 * Evaluates and computes an authoritative server-side OOS wallet refund strictly from the stored order document.
 * Ignores any client-supplied amount/targetUid.
 */
export function evaluateOosWalletRefund({
  orderId,
  orderData,
  callerUid,
  callerRole,
  callerRoles = [],
  existingTx = null,
  nowIso = new Date().toISOString(),
}) {
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanOrderId || !orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  const targetUid = String(orderData.userId ?? '').trim();
  if (!targetUid || targetUid.startsWith('external_')) {
    return { ok: false, status: 400, error: 'لا يمكن الاسترداد لمحفظة عميل خارجي.' };
  }
  const isStaffFinance = isFinanceOrAdminRole(callerRole, callerRoles);
  const isOwner = Boolean(callerUid) && targetUid === String(callerUid).trim();
  if (!isOwner && !isStaffFinance) {
    return { ok: false, status: 403, error: 'غير مصرح لك بتنفيذ هذا الاسترداد.' };
  }

  const txId = `${cleanOrderId}_oos_refund`;
  if (existingTx || String(orderData.replacementStatus ?? '') === 'refunded_to_wallet') {
    return {
      ok: true,
      idempotent: true,
      creditedNow: false,
      txId,
      targetUid,
      refundSar: round2(Number(existingTx?.amountSar ?? orderData.replacementProposal?.refundedSar) || 0),
    };
  }

  if (String(orderData.replacementStatus ?? '') !== 'pending_customer') {
    return { ok: false, status: 409, error: 'لا يوجد عرض استرداد قطعة نافدة معلّق لهذا الطلب.' };
  }

  const prop = orderData.replacementProposal && typeof orderData.replacementProposal === 'object'
    ? orderData.replacementProposal
    : {};
  const refundSar = round2(Number(prop.oldTotalSar) || 0);
  if (refundSar <= 0) {
    return { ok: false, status: 400, error: 'قيمة القطعة المستحقة للاسترداد غير صالحة.' };
  }

  const rate = Number(orderData.exchangeRate) > 0 ? Number(orderData.exchangeRate) : 1;
  const refundLocal = round2(refundSar * rate);
  const targetIndex = Number.isInteger(Number(prop.targetIndex)) ? Number(prop.targetIndex) : -1;
  const rawItems = Array.isArray(orderData.items) ? orderData.items : [];
  const updatedItems = rawItems.map((it, i) => {
    if (i !== targetIndex || !it || typeof it !== 'object') return it;
    return {
      ...it,
      stockStatus: 'refunded',
      replacementNote: `تم استرداد قيمتها للمحفظة (${refundSar} ر.س)`,
    };
  });

  const nextRemainingLocal = round2(Math.max(0, (Number(orderData.remainingLocal) || 0) - refundLocal));
  const nextRefundedTotalSar = round2((Number(orderData.refundedTotalSar) || 0) + refundSar);
  const updatedProposal = {
    ...prop,
    resolution: 'refund_wallet',
    refundedSar: refundSar,
    resolvedAt: nowIso,
  };

  return {
    ok: true,
    idempotent: false,
    creditedNow: true,
    txId,
    targetUid,
    refundSar,
    refundLocal,
    oldTitle: String(prop.oldTitle ?? 'قطعة غير متوفرة'),
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    updatedItems,
    updatedProposal,
    nextRemainingLocal,
    nextRefundedTotalSar,
  };
}
