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
  const allowed = new Set(['admin', 'manager', 'owner', 'cs_manager', 'cs', 'support']);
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

export const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ALLOWED_CANCEL_REASONS = new Set([
  'changed_mind',
  'wrong_item',
  'wrong_address',
  'found_better_price',
  'delivery_too_long',
  'other',
]);

export function isAdminOnlyRole(role, roles = []) {
  const allowed = new Set(['admin', 'manager', 'owner']);
  if (allowed.has(String(role ?? '').trim().toLowerCase())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim().toLowerCase()));
  }
  return false;
}

export function isRefundR2AllowedRole(role, roles = []) {
  const allowed = new Set(['admin', 'manager', 'owner', 'accountant', 'accounting']);
  if (allowed.has(String(role ?? '').trim().toLowerCase())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim().toLowerCase()));
  }
  return false;
}

export function normalizeCurrencyKey(raw) {
  const c = String(raw ?? '').trim().toLowerCase();
  if (!c || c === 'sar' || c === 'saudi') return 'sar';
  return c;
}

/**
 * Converts paidTotalLocal -> amountSar strictly using orders.exchangeRate (local units per 1 SAR).
 * Fail-closed (HTTP 422) whenever paidTotalLocal > 0, currency != sar, and exchangeRate is missing/invalid.
 */
export function convertPaidLocalToSar({ paidTotalLocal, currency, exchangeRate }) {
  const paid = round2(Math.max(0, Number(paidTotalLocal) || 0));
  const normCurrency = normalizeCurrencyKey(currency);
  if (paid <= 0) {
    return {
      ok: true,
      amountSar: 0,
      paidTotalLocal: 0,
      exchangeRateUsed: normCurrency === 'sar' ? 1 : (Number(exchangeRate) > 0 ? Number(exchangeRate) : 0),
      currency: normCurrency,
    };
  }
  if (normCurrency === 'sar') {
    return {
      ok: true,
      amountSar: paid,
      paidTotalLocal: paid,
      exchangeRateUsed: 1,
      currency: 'sar',
    };
  }
  const rate = Number(exchangeRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    return {
      ok: false,
      status: 422,
      error: 'سعر الصرف على الطلب غير متوفر أو غير صالح لتحويل المبلغ المدفوع إلى الريال السعودي.',
    };
  }
  return {
    ok: true,
    amountSar: round2(paid / rate),
    paidTotalLocal: paid,
    exchangeRateUsed: rate,
    currency: normCurrency,
  };
}

export function parseTimestampMs(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw === 'string') {
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof raw === 'object' && typeof raw.toDate === 'function') {
    const d = raw.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null;
  }
  return null;
}

export function validateCancelReason({ reason, reasonNote = '' }) {
  const r = String(reason ?? '').trim();
  const note = String(reasonNote ?? '').trim();
  if (!r || r.length > 64) {
    return { ok: false, status: 400, error: 'يرجى اختيار سبب الإلغاء.' };
  }
  if (!ALLOWED_CANCEL_REASONS.has(r)) {
    return { ok: false, status: 400, error: 'سبب الإلغاء غير مدعوم.' };
  }
  if (r === 'other' && (note.length < 5 || note.length > 500)) {
    return {
      ok: false,
      status: 400,
      error: 'يرجى توضيح سبب الإلغاء (5 أحرف على الأقل وبحد أقصى 500 حرف).',
    };
  }
  if (note.length > 500) {
    return { ok: false, status: 400, error: 'ملاحظة سبب الإلغاء طويلة جداً (الحد الأقصى 500 حرف).' };
  }
  return { ok: true, reason: r, reasonNote: note };
}

export function validateBankDetails(bankDetails) {
  const bankOrWalletName = String(bankDetails?.bankOrWalletName ?? bankDetails?.bank ?? '').trim();
  const payoutAccountNumber = String(bankDetails?.payoutAccountNumber ?? bankDetails?.accountNumber ?? '').trim();
  const payoutAccountHolder = String(bankDetails?.payoutAccountHolder ?? bankDetails?.holder ?? '').trim();
  if (bankOrWalletName.length < 2 || bankOrWalletName.length > 80) {
    return { ok: false, status: 400, error: 'يرجى إدخال اسم البنك أو المحفظة.' };
  }
  if (payoutAccountNumber.length < 4 || payoutAccountNumber.length > 40) {
    return { ok: false, status: 400, error: 'يرجى إدخال رقم حساب أو هاتف صحيح للاسترداد.' };
  }
  if (payoutAccountHolder.length < 3 || payoutAccountHolder.length > 100) {
    return { ok: false, status: 400, error: 'يرجى إدخال اسم صاحب الحساب الكامل.' };
  }
  return {
    ok: true,
    bankOrWalletName,
    payoutAccountNumber,
    payoutAccountHolder,
  };
}

export function stripSensitiveRefundFields(refundItem) {
  if (!refundItem || typeof refundItem !== 'object') return refundItem;
  const {
    bankOrWalletName: _b,
    payoutAccountNumber: _a,
    payoutAccountHolder: _h,
    ...rest
  } = refundItem;
  return rest;
}

/**
 * Pure server-side decision for POST /cancel-order.
 */
export function evaluateCancelOrder({
  orderId,
  orderData,
  callerUid,
  buyingBatchIdsFound = [],
  existingRefundTx = null,
  refundMethod = 'none',
  reason,
  reasonNote = '',
  bankDetails = null,
  nowMs = Date.now(),
  nowIso = new Date(nowMs).toISOString(),
}) {
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanOrderId || !orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  const targetUid = String(orderData.userId ?? '').trim();
  const cleanCaller = String(callerUid ?? '').trim();
  if (!cleanCaller || !targetUid || targetUid !== cleanCaller) {
    return { ok: false, status: 403, error: 'غير مصرح لك بإلغاء هذا الطلب.' };
  }
  const txId = `${cleanOrderId}_refund`;
  const currentStatus = String(orderData.status ?? '').trim();
  const existingRefundStatus = String(orderData.refundStatus ?? 'none').trim() || 'none';

  // Idempotent repeat call after cancellation already completed.
  if (currentStatus === 'cancelled') {
    if (
      existingRefundTx ||
      existingRefundStatus === 'completed' ||
      existingRefundStatus === 'pending_bank' ||
      existingRefundStatus === 'ready_to_transfer' ||
      existingRefundStatus === 'none'
    ) {
      return {
        ok: true,
        idempotent: true,
        orderId: cleanOrderId,
        targetUid,
        orderNo: String(orderData.orderNo ?? cleanOrderId),
        txId,
        refundStatus: existingRefundStatus,
        effectiveMethod: String(orderData.refundMethod ?? 'none'),
        amountSar: round2(Number(existingRefundTx?.amountSar ?? orderData.refundedTotalSar) || 0),
        cancelledRemainingLocal: round2(Number(orderData.cancelledRemainingLocal) || 0),
      };
    }
  }

  if (currentStatus !== 'processing') {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن إلغاء الطلب ذاتياً إلا عندما يكون في حالة «قيد التجهيز».',
    };
  }
  if (orderData.isHistorical === true) {
    return { ok: false, status: 409, error: 'الطلبات السابقة تُدار عبر الإدارة فقط.' };
  }
  const storedBatchId = String(orderData.buyingBatchId ?? '').trim();
  const extraBatches = Array.isArray(buyingBatchIdsFound)
    ? buyingBatchIdsFound.filter((x) => String(x || '').trim().length > 0)
    : [];
  if (storedBatchId || extraBatches.length > 0) {
    return {
      ok: false,
      status: 409,
      error: 'تم تجميع الطلب في دفعة شراء — تواصل مع خدمة العملاء للإلغاء.',
    };
  }
  const confirmedAtMs = parseTimestampMs(orderData.confirmedAt);
  const canCancelUntilMs = parseTimestampMs(orderData.canCancelUntil);
  if (confirmedAtMs === null || canCancelUntilMs === null) {
    return {
      ok: false,
      status: 409,
      error: 'بيانات مهلة الإلغاء غير مكتملة لهذا الطلب — يرجى التواصل مع خدمة العملاء.',
    };
  }
  if (nowMs > canCancelUntilMs) {
    return {
      ok: false,
      status: 409,
      error: 'انتهت مهلة الإلغاء الذاتي (24 ساعة من اعتماد الدفع).',
    };
  }
  if (existingRefundStatus !== 'none') {
    return {
      ok: false,
      status: 409,
      error: 'يوجد طلب استرداد نشط أو سابق لهذا الطلب.',
    };
  }

  const reasonCheck = validateCancelReason({ reason, reasonNote });
  if (!reasonCheck.ok) return reasonCheck;

  const paidTotalLocal = round2(Math.max(0, Number(orderData.paidTotalLocal) || 0));
  const remainingLocal = round2(Math.max(0, Number(orderData.remainingLocal) || 0));
  const orderNo = String(orderData.orderNo ?? cleanOrderId);

  if (paidTotalLocal <= 0) {
    return {
      ok: true,
      idempotent: false,
      orderId: cleanOrderId,
      targetUid,
      orderNo,
      txId,
      effectiveMethod: 'none',
      refundStatus: 'none',
      paidTotalLocal: 0,
      amountSar: 0,
      currency: normalizeCurrencyKey(orderData.currency),
      exchangeRateUsed: Number(orderData.exchangeRate) > 0 ? Number(orderData.exchangeRate) : 1,
      cancelledRemainingLocal: remainingLocal,
      reason: reasonCheck.reason,
      reasonNote: reasonCheck.reasonNote,
      sanitizedBank: null,
      nowIso,
    };
  }

  const reqMethod = String(refundMethod ?? '').trim().toLowerCase();
  if (reqMethod !== 'wallet' && reqMethod !== 'bank') {
    return {
      ok: false,
      status: 400,
      error: 'يرجى اختيار طريقة الاسترداد: المحفظة أو الحساب البنكي.',
    };
  }

  const conv = convertPaidLocalToSar({
    paidTotalLocal,
    currency: orderData.currency,
    exchangeRate: orderData.exchangeRate,
  });
  if (!conv.ok) return conv;

  if (reqMethod === 'wallet' && existingRefundTx) {
    return {
      ok: true,
      idempotent: true,
      orderId: cleanOrderId,
      targetUid,
      orderNo,
      txId,
      refundStatus: 'completed',
      effectiveMethod: 'wallet',
      amountSar: round2(Number(existingRefundTx.amountSar) || conv.amountSar),
      cancelledRemainingLocal: remainingLocal,
    };
  }

  let sanitizedBank = null;
  if (reqMethod === 'bank') {
    const bankCheck = validateBankDetails(bankDetails);
    if (!bankCheck.ok) return bankCheck;
    sanitizedBank = {
      bankOrWalletName: bankCheck.bankOrWalletName,
      payoutAccountNumber: bankCheck.payoutAccountNumber,
      payoutAccountHolder: bankCheck.payoutAccountHolder,
    };
  }

  return {
    ok: true,
    idempotent: false,
    orderId: cleanOrderId,
    targetUid,
    orderNo,
    txId,
    effectiveMethod: reqMethod,
    refundStatus: reqMethod === 'wallet' ? 'completed' : 'pending_bank',
    paidTotalLocal: conv.paidTotalLocal,
    amountSar: conv.amountSar,
    currency: conv.currency,
    exchangeRateUsed: conv.exchangeRateUsed,
    cancelledRemainingLocal: remainingLocal,
    reason: reasonCheck.reason,
    reasonNote: reasonCheck.reasonNote,
    sanitizedBank,
    nowIso,
  };
}

/**
 * Pure server-side decision for POST /set-payout-account.
 * Bank fields are stored ONLY in refund_requests/{orderId}_{refundRefNo} — NEVER in orders.refunds[].
 */
export function evaluateSetPayoutAccount({
  orderId,
  orderData,
  callerUid,
  refundRefNo,
  bankDetails,
  nowIso = new Date().toISOString(),
}) {
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanRefNo = String(refundRefNo ?? '').trim();
  if (!cleanOrderId || !orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  const targetUid = String(orderData.userId ?? '').trim();
  if (!callerUid || targetUid !== String(callerUid).trim()) {
    return { ok: false, status: 403, error: 'غير مصرح لك بتحديث بيانات الاسترداد لهذا الطلب.' };
  }
  if (!cleanRefNo) {
    return { ok: false, status: 400, error: 'الرقم المرجعي للاسترداد مطلوب.' };
  }
  const bankCheck = validateBankDetails(bankDetails);
  if (!bankCheck.ok) return bankCheck;

  const rawRefunds = Array.isArray(orderData.refunds) ? orderData.refunds : [];
  const idx = rawRefunds.findIndex(
    (r) => r && typeof r === 'object' && String(r.refundRefNo ?? '').trim() === cleanRefNo,
  );
  if (idx < 0) {
    return { ok: false, status: 404, error: 'سجل الاسترداد غير موجود لهذا الطلب.' };
  }
  const targetRec = rawRefunds[idx];
  const curStatus = String(targetRec.status ?? '').trim();
  if (curStatus !== 'pending_account') {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن تعديل بيانات الحساب في حالة الاسترداد الحالية.',
    };
  }
  const updatedRefunds = rawRefunds.map((item, i) => {
    const cleaned = stripSensitiveRefundFields(item);
    if (i !== idx) return cleaned;
    return {
      ...cleaned,
      status: 'pending_bank',
      updatedAt: nowIso,
    };
  });
  return {
    ok: true,
    orderId: cleanOrderId,
    targetUid,
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    refundRefNo: cleanRefNo,
    docId: `${cleanOrderId}_${cleanRefNo}`,
    amountSar: round2(Number(targetRec.amountSar) || 0),
    amountLocal: round2(Number(targetRec.amountLocal) || 0),
    currency: normalizeCurrencyKey(targetRec.currency ?? orderData.currency),
    exchangeRate: Number(targetRec.exchangeRate ?? orderData.exchangeRate) || 1,
    sanitizedBank: {
      bankOrWalletName: bankCheck.bankOrWalletName,
      payoutAccountNumber: bankCheck.payoutAccountNumber,
      payoutAccountHolder: bankCheck.payoutAccountHolder,
    },
    updatedRefunds,
    nowIso,
  };
}

/**
 * Pure server-side decision for POST /wallet-refund.
 * Allowed ONLY for order owner or admin/manager/owner. Deterministic key: wallet_transactions/{orderId}_refund.
 */
export function evaluateWalletRefund({
  orderId,
  orderData,
  callerUid,
  callerRole,
  callerRoles = [],
  existingRefundTx = null,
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
  const isOwner = Boolean(callerUid) && targetUid === String(callerUid).trim();
  const isAdmin = isAdminOnlyRole(callerRole, callerRoles);
  if (!isOwner && !isAdmin) {
    return { ok: false, status: 403, error: 'غير مصرح لك بتنفيذ الاسترداد إلى المحفظة.' };
  }
  const txId = `${cleanOrderId}_refund`;
  if (existingRefundTx) {
    return {
      ok: true,
      idempotent: true,
      creditedNow: false,
      txId,
      targetUid,
      orderId: cleanOrderId,
      orderNo: String(orderData.orderNo ?? cleanOrderId),
      amountSar: round2(Number(existingRefundTx.amountSar) || 0),
    };
  }
  const curRefundStatus = String(orderData.refundStatus ?? 'none').trim() || 'none';
  if (curRefundStatus === 'completed' || curRefundStatus === 'ready_to_transfer') {
    return {
      ok: false,
      status: 409,
      error: 'هذا الطلب لديه استرداد مكتمل أو جاهز للتحويل بالفعل.',
    };
  }
  const status = String(orderData.status ?? '').trim();
  if (status !== 'cancelled' && !isAdmin) {
    return {
      ok: false,
      status: 409,
      error: 'لا يمكن الاسترداد للمحفظة قبل إلغاء الطلب.',
    };
  }
  const paidTotalLocal = round2(Math.max(0, Number(orderData.paidTotalLocal) || 0));
  if (paidTotalLocal <= 0) {
    return { ok: false, status: 400, error: 'لا يوجد مبلغ مدفوع قابل للاسترداد.' };
  }
  const conv = convertPaidLocalToSar({
    paidTotalLocal,
    currency: orderData.currency,
    exchangeRate: orderData.exchangeRate,
  });
  if (!conv.ok) return conv;

  return {
    ok: true,
    idempotent: false,
    creditedNow: true,
    txId,
    targetUid,
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    amountSar: conv.amountSar,
    amountLocal: conv.paidTotalLocal,
    currency: conv.currency,
    exchangeRateUsed: conv.exchangeRateUsed,
    nowIso,
  };
}

export const DEFAULT_CS_DAILY_STAFF_LIMIT = 2;
export const CS_CREATABLE_ROLES = new Set(['cs', 'support']);
export const PROTECTED_FROM_SUSPEND_ROLES = new Set([
  'admin',
  'manager',
  'owner',
  'accountant',
  'accounting',
  'cs_manager',
]);
export const CLOSED_TICKET_STATUSES = new Set([
  'resolved',
  'closed',
  'cancelled',
  'confirmed',
]);

export function extractNormalizedRoles(userDoc) {
  const out = new Set();
  if (!userDoc || typeof userDoc !== 'object') return [];
  const primary = String(userDoc.role ?? '').trim().toLowerCase();
  if (primary) out.add(primary);
  if (Array.isArray(userDoc.roles)) {
    for (const r of userDoc.roles) {
      const s = String(r ?? '').trim().toLowerCase();
      if (s) out.add(s);
    }
  }
  return Array.from(out);
}

export function isCallerBlocked(userDoc) {
  if (!userDoc || typeof userDoc !== 'object') return false;
  return userDoc.isActive === false || userDoc.isTemporarilySuspended === true;
}

export function isCsManagerOrAdminRole(role, roles = []) {
  const allowed = new Set(['admin', 'manager', 'owner', 'cs_manager']);
  if (allowed.has(String(role ?? '').trim().toLowerCase())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim().toLowerCase()));
  }
  return false;
}

export function isCsStaffRole(role, roles = []) {
  const allowed = new Set(['cs', 'support', 'cs_manager']);
  if (allowed.has(String(role ?? '').trim().toLowerCase())) return true;
  if (Array.isArray(roles)) {
    return roles.some((r) => allowed.has(String(r ?? '').trim().toLowerCase()));
  }
  return false;
}

export function evaluateCreateCsStaff({
  callerUid,
  callerDoc,
  requestedRole,
  fullName,
  phone,
  quotaCount = 0,
  dailyLimit = DEFAULT_CS_DAILY_STAFF_LIMIT,
  existingCred = null,
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const role = String(requestedRole ?? 'cs').trim().toLowerCase();
  if (!CS_CREATABLE_ROLES.has(role)) {
    return {
      ok: false,
      status: 403,
      error: 'مسموح بإنشاء دوري خدمة العملاء (cs) أو الدعم (support) فقط.',
    };
  }
  const cleanName = String(fullName ?? '').trim();
  if (cleanName.length < 3 || cleanName.length > 100) {
    return { ok: false, status: 400, error: 'الاسم الكامل مطلوب (3 أحرف على الأقل).' };
  }
  const normPhone = normalizePhone(phone);
  if (!isValidPhone(normPhone)) {
    return { ok: false, status: 400, error: 'أدخل رقم هاتف يمني صالحاً.' };
  }
  const safeLimit = Number.isFinite(Number(dailyLimit)) && Number(dailyLimit) > 0
    ? Math.floor(Number(dailyLimit))
    : DEFAULT_CS_DAILY_STAFF_LIMIT;
  const safeCount = Math.max(0, Math.floor(Number(quotaCount) || 0));
  if (safeCount >= safeLimit) {
    return {
      ok: false,
      status: 429,
      error: `تم بلوغ الحد اليومي لإنشاء الموظفين (${safeLimit} موظف/يوم).`,
    };
  }
  if (existingCred) {
    return { ok: false, status: 409, error: 'رقم الهاتف مسجل مسبقاً في النظام.' };
  }
  return {
    ok: true,
    role,
    fullName: cleanName,
    phone: normPhone,
    uid: `ph_${normPhone}`,
    nextQuotaCount: safeCount + 1,
    remainingToday: Math.max(0, safeLimit - (safeCount + 1)),
    dailyLimit: safeLimit,
  };
}

export function evaluateToggleSuspendStaff({
  callerUid,
  callerDoc,
  targetUid,
  targetDoc,
  suspend,
  reason = '',
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanTarget = String(targetUid ?? '').trim();
  if (!cleanTarget) {
    return { ok: false, status: 400, error: 'معرّف الموظف مطلوب.' };
  }
  if (cleanTarget === String(callerUid).trim()) {
    return { ok: false, status: 403, error: 'لا يمكنك إيقاف أو تعديل حالة حسابك الشخصي.' };
  }
  if (!targetDoc || typeof targetDoc !== 'object') {
    return { ok: false, status: 404, error: 'الموظف غير موجود.' };
  }
  const targetRoles = extractNormalizedRoles(targetDoc);
  if (targetRoles.some((r) => PROTECTED_FROM_SUSPEND_ROLES.has(r))) {
    return {
      ok: false,
      status: 403,
      error: 'لا يمكن إيقاف حساب مدير أو محاسب أو مشرف خدمة عملاء من هذا المسار.',
    };
  }
  const callerIsAdmin = isAdminOnlyRole(callerDoc.role, callerDoc.roles);
  if (!callerIsAdmin && !targetRoles.some((r) => CS_CREATABLE_ROLES.has(r))) {
    return {
      ok: false,
      status: 403,
      error: 'يحق لمشرف خدمة العملاء إيقاف أو تفعيل موظفي cs وsupport فقط.',
    };
  }
  const nextSuspended = Boolean(suspend);
  const cleanReason = String(reason ?? '').trim();
  if (nextSuspended && (cleanReason.length < 3 || cleanReason.length > 400)) {
    return { ok: false, status: 400, error: 'سبب الإيقاف المؤقت إلزامي (3 أحرف على الأقل).' };
  }
  return {
    ok: true,
    targetUid: cleanTarget,
    isTemporarilySuspended: nextSuspended,
    reason: nextSuspended ? cleanReason : '',
  };
}

export function evaluateReassignTicket({
  callerUid,
  callerDoc,
  collection,
  ticketId,
  ticketData,
  targetUid = '',
  targetDoc = null,
  reason = '',
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const col = String(collection ?? '').trim();
  if (col !== 'support_requests' && col !== 'pricing_requests') {
    return { ok: false, status: 400, error: 'نوع التذكرة غير مدعوم.' };
  }
  const cleanId = String(ticketId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId || !ticketData || typeof ticketData !== 'object') {
    return { ok: false, status: 404, error: 'التذكرة غير موجودة.' };
  }
  const currentStatus = String(ticketData.status ?? '').trim().toLowerCase();
  const callerIsAdmin = isAdminOnlyRole(callerDoc.role, callerDoc.roles);
  if (CLOSED_TICKET_STATUSES.has(currentStatus) && !callerIsAdmin) {
    return {
      ok: false,
      status: 403,
      error: 'لا يمكن إعادة إسناد أو فك إسناد تذكرة مغلقة — الاستثناء للمدير فقط.',
    };
  }
  const prevOwnerUid = String(ticketData.claimedByUid ?? '').trim();
  const cleanTargetUid = String(targetUid ?? '').trim();
  if (!cleanTargetUid) {
    // Unassign back to open queue without clearing firstClaimedAt/claimCount
    return {
      ok: true,
      mode: 'unassign',
      collection: col,
      ticketId: cleanId,
      prevOwnerUid,
      targetUid: '',
      targetName: '',
      nextStatus: col === 'support_requests' ? 'pending' : 'pending_review',
      reason: String(reason ?? '').trim().slice(0, 300),
    };
  }
  if (!targetDoc || typeof targetDoc !== 'object') {
    return { ok: false, status: 404, error: 'الموظف المستلم غير موجود.' };
  }
  if (isCallerBlocked(targetDoc)) {
    return { ok: false, status: 409, error: 'لا يمكن الإسناد إلى موظف موقوف أو معطّل.' };
  }
  if (!isCsStaffRole(targetDoc.role, targetDoc.roles)) {
    return {
      ok: false,
      status: 400,
      error: 'المستلم يجب أن يكون موظف خدمة عملاء (cs / support / cs_manager).',
    };
  }
  const targetName = String(
    targetDoc.fullName || targetDoc.displayName || targetDoc.name || targetDoc.email || 'موظف',
  ).trim();
  const nextStatus = col === 'support_requests'
    ? (currentStatus === 'pending' || currentStatus === 'open' ? 'in_progress' : ticketData.status)
    : (currentStatus === 'pending_review' ? 'in_review' : ticketData.status);
  return {
    ok: true,
    mode: 'reassign',
    collection: col,
    ticketId: cleanId,
    prevOwnerUid,
    targetUid: cleanTargetUid,
    targetName,
    nextStatus: String(nextStatus || (col === 'support_requests' ? 'in_progress' : 'in_review')),
    reason: String(reason ?? '').trim().slice(0, 300),
  };
}

export const WARNING_SEVERITIES = new Set(['notice', 'warning', 'final_warning']);
export const WARNING_ENTITY_TYPES = new Set(['order', 'support_request', 'pricing_request']);
export const DIRECTIVE_SCOPES = new Set(['all_cs', 'single']);
export const DIRECTIVE_CS_TARGET_ROLES = new Set(['cs', 'support']);

export function evaluateIssueWarning({
  callerUid,
  callerDoc,
  targetUid,
  targetDoc,
  severity,
  reason,
  relatedEntityType = '',
  relatedEntityId = '',
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanTarget = String(targetUid ?? '').trim();
  if (!cleanTarget) {
    return { ok: false, status: 400, error: 'يرجى تحديد الموظف المستهدف.' };
  }
  if (cleanTarget === String(callerUid).trim()) {
    return { ok: false, status: 400, error: 'لا يمكن إصدار إنذار لنفسك.' };
  }
  if (!targetDoc || typeof targetDoc !== 'object') {
    return { ok: false, status: 404, error: 'الموظف المستهدف غير موجود.' };
  }
  const callerIsAdmin = isAdminOnlyRole(callerDoc.role, callerDoc.roles);
  const targetRoles = extractNormalizedRoles(targetDoc);
  if (!callerIsAdmin) {
    if (targetRoles.some((r) => PROTECTED_FROM_SUSPEND_ROLES.has(r))) {
      return { ok: false, status: 403, error: 'لا يمكن لمشرف خدمة العملاء إنذار الإدارة أو المحاسبة أو مشرف آخر.' };
    }
    if (!targetRoles.some((r) => DIRECTIVE_CS_TARGET_ROLES.has(r))) {
      return { ok: false, status: 403, error: 'يمكن لمشرف خدمة العملاء إنذار موظفي cs أو support فقط.' };
    }
  }
  const cleanSeverity = String(severity ?? '').trim().toLowerCase();
  if (!WARNING_SEVERITIES.has(cleanSeverity)) {
    return { ok: false, status: 400, error: 'درجة الإنذار غير صالحة.' };
  }
  const cleanReason = String(reason ?? '').trim();
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    return { ok: false, status: 400, error: 'سبب الإنذار يجب أن يكون بين 5 و500 حرف.' };
  }
  const cleanEntityType = String(relatedEntityType ?? '').trim().toLowerCase();
  if (cleanEntityType && !WARNING_ENTITY_TYPES.has(cleanEntityType)) {
    return { ok: false, status: 400, error: 'نوع المرجع المرتبط غير صالح.' };
  }
  const cleanEntityId = String(relatedEntityId ?? '').trim().slice(0, 120);
  const targetName = String(
    targetDoc.fullName || targetDoc.displayName || targetDoc.name || targetDoc.email || 'موظف',
  ).trim();
  const issuedByName = String(
    callerDoc.fullName || callerDoc.displayName || callerDoc.name || callerDoc.email || 'مشرف',
  ).trim();
  return {
    ok: true,
    targetUid: cleanTarget,
    targetName,
    issuedByName,
    severity: cleanSeverity,
    reason: cleanReason,
    relatedEntityType: cleanEntityType || null,
    relatedEntityId: cleanEntityId || null,
  };
}

export function evaluateSendDirective({
  callerUid,
  callerDoc,
  title,
  body,
  targetScope,
  targetUid = '',
  targetDoc = null,
  requiresAck = true,
  expiresAt = null,
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanTitle = String(title ?? '').trim();
  if (cleanTitle.length < 3 || cleanTitle.length > 120) {
    return { ok: false, status: 400, error: 'عنوان التعميم يجب أن يكون بين 3 و120 حرفاً.' };
  }
  const cleanBody = String(body ?? '').trim();
  if (cleanBody.length < 5 || cleanBody.length > 1000) {
    return { ok: false, status: 400, error: 'نص التعميم يجب أن يكون بين 5 و1000 حرف.' };
  }
  const cleanScope = String(targetScope ?? '').trim().toLowerCase();
  if (!DIRECTIVE_SCOPES.has(cleanScope)) {
    return { ok: false, status: 400, error: 'نطاق التعميم غير صالح (all_cs أو single).' };
  }
  let cleanTargetUid = null;
  let targetName = null;
  if (cleanScope === 'single') {
    cleanTargetUid = String(targetUid ?? '').trim();
    if (!cleanTargetUid) {
      return { ok: false, status: 400, error: 'يرجى تحديد الموظف المستهدف للتعميم الفردي.' };
    }
    if (!targetDoc || typeof targetDoc !== 'object') {
      return { ok: false, status: 404, error: 'الموظف المستهدف غير موجود.' };
    }
    if (isCallerBlocked(targetDoc)) {
      return { ok: false, status: 409, error: 'لا يمكن إرسال تعميم فردي لموظف موقوف أو معطّل.' };
    }
    const targetRoles = extractNormalizedRoles(targetDoc);
    if (!targetRoles.some((r) => DIRECTIVE_CS_TARGET_ROLES.has(r))) {
      return { ok: false, status: 400, error: 'التعميم الفردي مخصص لموظفي cs أو support فقط.' };
    }
    targetName = String(
      targetDoc.fullName || targetDoc.displayName || targetDoc.name || targetDoc.email || 'موظف',
    ).trim();
  }
  let cleanExpiresAt = null;
  if (expiresAt !== null && expiresAt !== undefined && String(expiresAt).trim() !== '') {
    const parsed = Date.parse(String(expiresAt));
    if (Number.isNaN(parsed)) {
      return { ok: false, status: 400, error: 'تاريخ انتهاء التعميم غير صالح.' };
    }
    cleanExpiresAt = new Date(parsed).toISOString();
  }
  const issuedByName = String(
    callerDoc.fullName || callerDoc.displayName || callerDoc.name || callerDoc.email || 'مشرف',
  ).trim();
  return {
    ok: true,
    title: cleanTitle,
    body: cleanBody,
    targetScope: cleanScope,
    targetUid: cleanTargetUid,
    targetName,
    requiresAck: Boolean(requiresAck),
    expiresAt: cleanExpiresAt,
    issuedByName,
  };
}

export const EDITABLE_ORDER_STATUSES = new Set(['unpaid', 'pending_payment', 'pending_review']);
export const CORRECTION_CS_TARGET_ROLES = new Set(['cs', 'support']);

export function roundMoneyByCurrency(value, currency = 'north') {
  const cur = String(currency ?? 'north').trim().toLowerCase();
  const f = (cur === 'sar' || cur === 'usd') ? 100 : 1;
  return Math.round((Number(value) || 0) * f) / f;
}

function normalizeOrderItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const qty = Math.max(0, Math.floor(Number(raw.qty ?? raw.quantity ?? 0)));
  const unitPriceSar = Number(raw.unitPriceSar ?? raw.sourcePrice ?? raw.priceSar ?? NaN);
  if (!Number.isFinite(qty) || qty < 1 || qty > 500) return null;
  if (!Number.isFinite(unitPriceSar) || unitPriceSar < 0 || unitPriceSar > 100000) return null;
  const sku = String(raw.sku ?? raw.goodsSn ?? raw.productId ?? raw.id ?? '').trim();
  return {
    ...raw,
    qty,
    unitPriceSar: roundMoneyByCurrency(unitPriceSar, 'sar'),
    ...(sku ? { sku } : {}),
  };
}

export function recalculateOrderTotalsFromItems({ items, order, settings = {} }) {
  const currency = String(order?.currency ?? 'north').trim().toLowerCase();
  const rawRate = Number(order?.exchangeRate);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? Math.max(0.0001, rawRate) : 1;
  const subtotalSar = roundMoneyByCurrency(
    items.reduce((sum, it) => sum + it.unitPriceSar * it.qty, 0),
    'sar',
  );
  const units = items.reduce((sum, it) => sum + it.qty, 0);
  const freeThreshold = Number(settings.freeShippingThresholdSar ?? 199);
  const shipPerPiece = Number(settings.shippingPerPieceSar ?? 0);
  const serviceFeeCfg = Number(settings.serviceFeeSar ?? order?.serviceFeeSar ?? 0);

  const shippingFeeSar =
    subtotalSar === 0 || (Number.isFinite(freeThreshold) && freeThreshold > 0 && subtotalSar >= freeThreshold)
      ? 0
      : roundMoneyByCurrency(units * (Number.isFinite(shipPerPiece) ? shipPerPiece : 0), 'sar');
  const serviceFeeSar = items.length === 0 ? 0 : roundMoneyByCurrency(Math.max(0, serviceFeeCfg), 'sar');

  const existingDeliveryLocal = Number(order?.deliveryLocal ?? NaN);
  const existingDeliverySar = Number(order?.deliveryFeeSar ?? 0);
  const deliveryLocal = Number.isFinite(existingDeliveryLocal) && existingDeliveryLocal >= 0
    ? existingDeliveryLocal
    : roundMoneyByCurrency(Math.max(0, existingDeliverySar) * rate, currency);
  const deliveryFeeSar = roundMoneyByCurrency(deliveryLocal / rate, 'sar');

  const rawDiscount = Number(order?.discountSar ?? 0);
  const discountSar = roundMoneyByCurrency(
    Math.max(0, Math.min(subtotalSar, Number.isFinite(rawDiscount) ? rawDiscount : 0)),
    'sar',
  );
  const eligibleSubtotalSar = subtotalSar;
  const totalSar = roundMoneyByCurrency(
    Math.max(0, subtotalSar + shippingFeeSar + serviceFeeSar + deliveryFeeSar - discountSar),
    'sar',
  );
  const totalLocal = Math.max(
    0,
    roundMoneyByCurrency(
      (subtotalSar + shippingFeeSar + serviceFeeSar - discountSar) * rate + deliveryLocal,
      currency,
    ),
  );
  const paymentPlan = String(order?.paymentPlan ?? 'full').trim().toLowerCase();
  const upfrontPercent = Number(order?.upfrontPercent ?? 50);
  const upfrontDueLocal = paymentPlan === 'half_deferred'
    ? roundMoneyByCurrency(totalLocal * (Math.max(1, Math.min(99, upfrontPercent)) / 100), currency)
    : totalLocal;

  return {
    currency,
    exchangeRate: rate,
    subtotalSar,
    eligibleSubtotalSar,
    shippingFeeSar,
    serviceFeeSar,
    deliveryFeeSar,
    deliveryLocal,
    discountSar,
    totalSar,
    totalLocal,
    remainingLocal: totalLocal,
    upfrontDueLocal,
  };
}

export function evaluateSoftDeleteOrder({
  callerUid,
  callerDoc,
  orderId,
  orderData,
  deletionReason,
  buyingBatchIdsFound = [],
  activeReceiptIds = [],
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanReason = String(deletionReason ?? '').trim();
  if (!cleanOrderId) return { ok: false, status: 400, error: 'معرّف الطلب غير صالح.' };
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    return { ok: false, status: 400, error: 'سبب الحذف الناعم إلزامي (5 إلى 500 حرف).' };
  }
  if (!orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  if (buyingBatchIdsFound.length > 0 || String(orderData.buyingBatchId ?? '').trim()) {
    return { ok: false, status: 409, error: 'لا يمكن حذف طلب مرتبط بدفعة شراء.' };
  }
  if (activeReceiptIds.length > 0) {
    return { ok: false, status: 409, error: 'لا يمكن حذف طلب لديه إيصال دفع قيد المراجعة أو معتمد.' };
  }
  const status = String(orderData.status ?? '').trim();
  if (!EDITABLE_ORDER_STATUSES.has(status)) {
    return { ok: false, status: 409, error: 'الحذف الناعم مسموح فقط للطلبات غير المدفوعة (ممنوع verifying أو processing).' };
  }
  if ((Number(orderData.paidTotalLocal) || 0) > 0 || (Number(orderData.walletUsedSar) || 0) > 0) {
    return { ok: false, status: 409, error: 'لا يمكن حذف طلب عليه دفعة مسددة أو رصيد محفظة مستخدم.' };
  }
  if (orderData.hasPaymentProof === true) {
    return { ok: false, status: 409, error: 'لا يمكن حذف طلب مرفق معه إثبات دفع.' };
  }
  if (orderData.isHistorical === true) {
    return { ok: false, status: 409, error: 'يُحظر الحذف الناعم للطلبات التاريخية.' };
  }
  return {
    ok: true,
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    previousStatus: status,
    cancelledRemainingLocal: Number(orderData.remainingLocal ?? 0) || 0,
    reason: cleanReason,
  };
}

export function evaluateAssignOrderCorrection({
  callerUid,
  callerDoc,
  orderId,
  orderData,
  targetUid = '',
  targetDoc = null,
  note = '',
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanOrderId || !orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  const status = String(orderData.status ?? '').trim();
  if (!EDITABLE_ORDER_STATUSES.has(status)) {
    return { ok: false, status: 409, error: 'إسناد التصحيح متاح فقط للطلبات غير المدفوعة.' };
  }
  if ((Number(orderData.paidTotalLocal) || 0) > 0) {
    return { ok: false, status: 409, error: 'لا يمكن إسناد تصحيح لطلب مدفوع جزئياً أو كلياً.' };
  }
  if (orderData.isHistorical === true) {
    return { ok: false, status: 409, error: 'لا يمكن إسناد تصحيح لطلب تاريخي.' };
  }
  if (orderData.manualTotalLocalOverride !== null && orderData.manualTotalLocalOverride !== undefined) {
    return { ok: false, status: 409, error: 'السعر مثبّت إدارياً — يلزم مراجعة الإدارة.' };
  }
  const cleanTarget = String(targetUid ?? '').trim();
  if (!cleanTarget) {
    return {
      ok: true,
      mode: 'unassign',
      orderId: cleanOrderId,
      orderNo: String(orderData.orderNo ?? cleanOrderId),
      targetUid: '',
      targetName: '',
      note: String(note ?? '').trim().slice(0, 300),
    };
  }
  if (!targetDoc || typeof targetDoc !== 'object') {
    return { ok: false, status: 404, error: 'الموظف المستهدف غير موجود.' };
  }
  if (isCallerBlocked(targetDoc)) {
    return { ok: false, status: 409, error: 'لا يمكن الإسناد لموظف موقوف أو معطّل.' };
  }
  const roles = extractNormalizedRoles(targetDoc);
  if (!roles.some((r) => CORRECTION_CS_TARGET_ROLES.has(r))) {
    return { ok: false, status: 400, error: 'يجب أن يكون المستلم موظف cs أو support.' };
  }
  const targetName = String(
    targetDoc.fullName || targetDoc.displayName || targetDoc.name || targetDoc.email || 'موظف',
  ).trim();
  return {
    ok: true,
    mode: 'assign',
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    targetUid: cleanTarget,
    targetName,
    note: String(note ?? '').trim().slice(0, 300),
  };
}

export function evaluateEditOrderItems({
  callerUid,
  callerDoc,
  orderId,
  orderData,
  newItems,
  expectedEditLockVersion,
  reason,
  activeReceiptIds = [],
  settings = {},
}) {
  if (!callerUid || !callerDoc || isCallerBlocked(callerDoc)) {
    return { ok: false, status: 403, error: 'الحساب موقوف أو غير مصرح له.' };
  }
  if (!isCsManagerOrAdminRole(callerDoc.role, callerDoc.roles)) {
    return { ok: false, status: 403, error: 'تعديل الأصناف وإعادة التسعير متاح لـ cs_manager أو الإدارة فقط.' };
  }
  const cleanOrderId = String(orderId ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanReason = String(reason ?? '').trim();
  if (!cleanOrderId || !orderData || typeof orderData !== 'object') {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    return { ok: false, status: 400, error: 'سبب التعديل إلزامي (5 إلى 500 حرف).' };
  }
  if (!Array.isArray(newItems) || newItems.length < 1 || newItems.length > 120) {
    return { ok: false, status: 400, error: 'قائمة الأصناف يجب أن تحتوي من 1 إلى 120 صنفاً.' };
  }
  const normalizedItems = newItems.map(normalizeOrderItem);
  if (normalizedItems.some((x) => x === null)) {
    return { ok: false, status: 400, error: 'توجد أصناف بكمية أو سعر غير صالح.' };
  }
  if (activeReceiptIds.length > 0) {
    return { ok: false, status: 409, error: 'لا يمكن تعديل طلب لديه إيصال دفع قيد المراجعة أو معتمد.' };
  }
  const status = String(orderData.status ?? '').trim();
  if (!EDITABLE_ORDER_STATUSES.has(status)) {
    return { ok: false, status: 409, error: 'تعديل الأصناف متاح فقط للطلبات غير المدفوعة (ممنوع verifying أو processing).' };
  }
  if ((Number(orderData.paidTotalLocal) || 0) > 0 || (Number(orderData.walletUsedSar) || 0) > 0) {
    return { ok: false, status: 409, error: 'لا يمكن تعديل أصناف طلب عليه دفعة مسددة أو محفظة مستخدمة.' };
  }
  if (orderData.hasPaymentProof === true) {
    return { ok: false, status: 409, error: 'لا يمكن تعديل أصناف طلب مرفق معه إثبات دفع.' };
  }
  if (orderData.isHistorical === true) {
    return { ok: false, status: 409, error: 'لا يمكن تعديل أصناف طلب تاريخي.' };
  }
  const callerIsAdmin = isAdminOnlyRole(callerDoc.role, callerDoc.roles);
  if (orderData.manualTotalLocalOverride !== null && orderData.manualTotalLocalOverride !== undefined && !callerIsAdmin) {
    return { ok: false, status: 409, error: 'السعر مثبّت إدارياً — يلزم مراجعة الإدارة.' };
  }
  const currentVersion = Number(orderData.editLockVersion ?? 0) || 0;
  if (expectedEditLockVersion !== undefined && expectedEditLockVersion !== null) {
    if (Number(expectedEditLockVersion) !== currentVersion) {
      return { ok: false, status: 409, error: 'تم تعديل الطلب من مستخدم آخر — حدّث الصفحة وأعد المحاولة.' };
    }
  }

  const recalc = recalculateOrderTotalsFromItems({ items: normalizedItems, order: orderData, settings });
  const oldTotalSar = Number(orderData.totalSar ?? 0) || 0;
  const oldTotalLocal = Number(orderData.totalLocal ?? 0) || 0;
  const dropSar = oldTotalSar - recalc.totalSar;
  if (!callerIsAdmin && oldTotalSar > 0 && (dropSar > 50 || (dropSar / oldTotalSar) > 0.2)) {
    return {
      ok: false,
      status: 403,
      error: 'لا يمكن لمشرف خدمة العملاء خفض الإجمالي بأكثر من 20% أو 50 SAR — يلزم اعتماد المدير.',
    };
  }

  const oldItems = Array.isArray(orderData.items) ? orderData.items : [];
  const oldSkus = new Set(oldItems.map((it) => String(it?.sku ?? it?.goodsSn ?? it?.productId ?? '')).filter(Boolean));
  const newSkus = new Set(normalizedItems.map((it) => String(it?.sku ?? '')).filter(Boolean));
  let addedCount = 0;
  let removedCount = 0;
  const changedSkus = [];
  for (const s of newSkus) {
    if (!oldSkus.has(s)) {
      addedCount++;
      if (changedSkus.length < 20) changedSkus.push(`+${s}`);
    }
  }
  for (const s of oldSkus) {
    if (!newSkus.has(s)) {
      removedCount++;
      if (changedSkus.length < 20) changedSkus.push(`-${s}`);
    }
  }
  const diff = {
    addedCount,
    removedCount,
    oldItemsCount: oldItems.length,
    newItemsCount: normalizedItems.length,
    changedSkus,
    oldTotalSar,
    newTotalSar: recalc.totalSar,
    oldTotalLocal,
    newTotalLocal: recalc.totalLocal,
    reason: cleanReason,
  };

  return {
    ok: true,
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo ?? cleanOrderId),
    items: normalizedItems,
    recalc,
    nextEditLockVersion: currentVersion + 1,
    diff,
    reason: cleanReason,
    callerIsAdmin,
  };
}


// ── IMP-ORDER-V14.9.4B-2b: Marketer Commissions & 24h Window Protection ────────
function parseTsMsSafe(value) {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'object' && typeof value.seconds === 'number') {
    return value.seconds * 1000;
  }
  return 0;
}

function roundMoney2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function safeDocIdSegment(raw) {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
}

export function extractMarketerItemsFromOrder(orderData) {
  const rawItems = Array.isArray(orderData?.items) ? orderData.items : [];
  const out = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const marketerUid = safeDocIdSegment(item.marketerUid);
    if (!marketerUid) continue;
    const catalogId = safeDocIdSegment(item.catalogId || item.goodsId);
    const qty = Math.max(0, Math.floor(Number(item.qty ?? item.quantity ?? 0) || 0));
    if (qty <= 0 || !catalogId) continue;
    out.push({ marketerUid, catalogId, qty });
  }
  return out;
}

export function evaluateSyncPendingMarketerCommissions({
  orderId,
  orderData,
  catalogById = {},
  nowMs = Date.now(),
}) {
  const cleanOrderId = safeDocIdSegment(orderId);
  if (!cleanOrderId || !orderData) {
    return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  }
  const orderStatus = String(orderData.status || '').trim().toLowerCase();
  if (orderStatus === 'cancelled') {
    return { ok: false, status: 409, error: 'الطلب ملغى ولا يمكن تسجيل عمولة مسوّق عليه.' };
  }

  const confirmedAtMs = parseTsMsSafe(orderData.confirmedAt) || nowMs;
  const canCancelMs = parseTsMsSafe(orderData.canCancelUntil) || (confirmedAtMs + CANCEL_WINDOW_MS);
  const eligibleAtIso = new Date(canCancelMs).toISOString();

  const marketerItems = extractMarketerItemsFromOrder(orderData);
  const grouped = new Map();
  for (const line of marketerItems) {
    const cat = catalogById[line.catalogId];
    if (!cat) continue;
    const catOwner = safeDocIdSegment(cat.marketerUid);
    if (!catOwner || catOwner !== line.marketerUid) continue;
    if (cat.approvedByAdmin !== true && cat.active !== true) continue;
    const unitProfit = roundMoney2(Number(cat.marketerProfitSar) || 0);
    if (unitProfit <= 0) continue;
    const lineProfit = roundMoney2(unitProfit * line.qty);
    const prev = grouped.get(line.marketerUid) || { amountSar: 0, catalogIds: new Set(), totalQty: 0 };
    prev.amountSar = roundMoney2(prev.amountSar + lineProfit);
    prev.catalogIds.add(line.catalogId);
    prev.totalQty += line.qty;
    grouped.set(line.marketerUid, prev);
  }

  const entries = [];
  for (const [marketerUid, info] of grouped.entries()) {
    if (info.amountSar <= 0) continue;
    entries.push({
      commId: `${cleanOrderId}_${marketerUid}`,
      orderId: cleanOrderId,
      orderNo: String(orderData.orderNo || cleanOrderId),
      marketerUid,
      amountSar: info.amountSar,
      totalQty: info.totalQty,
      catalogIds: Array.from(info.catalogIds),
      eligibleAtIso,
      status: 'pending_24h',
    });
  }

  return {
    ok: true,
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo || cleanOrderId),
    eligibleAtIso,
    entries,
  };
}

export function evaluateClaimMarketerCommissions({
  callerUid,
  callerDoc,
  commissions = [],
  ordersById = {},
  nowMs = Date.now(),
}) {
  const cleanUid = safeDocIdSegment(callerUid);
  if (!cleanUid || !callerDoc) {
    return { ok: false, status: 403, error: 'حساب المسوّق غير موجود.' };
  }
  if (callerDoc.isActive === false || callerDoc.isTemporarilySuspended === true) {
    return { ok: false, status: 403, error: 'الحساب موقوف حالياً.' };
  }
  const primaryRole = String(callerDoc.role || '').trim().toLowerCase();
  const roles = Array.isArray(callerDoc.roles)
    ? callerDoc.roles.map((r) => String(r || '').trim().toLowerCase())
    : [];
  const isMarketerOrAdmin =
    primaryRole === 'marketer' ||
    primaryRole === 'admin' ||
    primaryRole === 'manager' ||
    primaryRole === 'owner' ||
    roles.includes('marketer') ||
    roles.includes('admin') ||
    roles.includes('manager') ||
    roles.includes('owner');
  if (!isMarketerOrAdmin) {
    return { ok: false, status: 403, error: 'هذه العملية محصورة بدور المسوّق أو الإدارة.' };
  }

  const toCredit = [];
  const toCancel = [];
  const skipped = [];

  for (const comm of commissions) {
    const commId = safeDocIdSegment(comm?.id || comm?.commId);
    const commOwner = safeDocIdSegment(comm?.marketerUid);
    const orderId = safeDocIdSegment(comm?.orderId);
    const status = String(comm?.status || '').trim().toLowerCase();
    const amountSar = roundMoney2(Number(comm?.amountSar) || 0);

    if (!commId || !orderId || commOwner !== cleanUid) {
      skipped.push({ commId, reason: 'not_owner' });
      continue;
    }
    if (status !== 'pending_24h') {
      skipped.push({ commId, reason: 'not_pending' });
      continue;
    }
    if (amountSar <= 0) {
      skipped.push({ commId, reason: 'zero_amount' });
      continue;
    }

    const order = ordersById[orderId];
    if (!order) {
      skipped.push({ commId, reason: 'order_missing' });
      continue;
    }
    const orderStatus = String(order.status || '').trim().toLowerCase();
    if (orderStatus === 'cancelled') {
      toCancel.push({ commId, orderId, orderNo: String(order.orderNo || orderId), reason: 'order_cancelled' });
      continue;
    }

    const windowEndMs = parseTsMsSafe(order.canCancelUntil) || parseTsMsSafe(comm.eligibleAt);
    if (!windowEndMs || nowMs <= windowEndMs) {
      skipped.push({
        commId,
        orderId,
        reason: 'window_active',
        remainingMs: Math.max(0, windowEndMs - nowMs),
      });
      continue;
    }

    toCredit.push({
      commId,
      txId: `${orderId}_${cleanUid}_mkt`,
      orderId,
      orderNo: String(order.orderNo || comm.orderNo || orderId),
      marketerUid: cleanUid,
      amountSar,
    });
  }

  return { ok: true, toCredit, toCancel, skipped };
}


// ── IMP-ORDER-V14.9.4D.1a: Delivery Policy, Waybill Approval & Settlement ─────
export const DEFAULT_DRIVER_SETTINGS = {
  baseDeliveryFeeLocal: 1000,
  freeOwnBikeLocal: 1000,
  freeCompanyBikeLocal: 0,
  maxCsDeliveryIncreaseYer: 3000,
  freeDeliveryThresholdSar: 300,
  enableFreeDeliveryThreshold: true,
};

export function evaluateDeliveryFeePolicy({
  shippingMode = 'local',
  subtotalSar = 0,
  isDriverOfficeDropoff = false,
  bikeOwnership = 'own',
  driverSettings = DEFAULT_DRIVER_SETTINGS,
  manualFreeByRole = '',
  freeDeliveryReason = '',
}) {
  const cfg = { ...DEFAULT_DRIVER_SETTINGS, ...(driverSettings || {}) };
  const mode = String(shippingMode || 'local').trim().toLowerCase();
  const normalizedMode = mode === 'home' ? 'local' : mode;
  const isOffice = normalizedMode === 'gov_office';

  // Option A locked: NO 4 SAR/piece commission for driver ever!
  // Office drop-off by city driver = 0 Yer.
  if (isDriverOfficeDropoff) {
    return {
      ok: true,
      customerFreeDelivery: false,
      driverDeliveryFeeLocal: 0,
      driverDeliveryFeeReason: 'shipping_office_dropoff_free',
    };
  }

  let customerFreeDelivery = false;
  let driverDeliveryFeeReason = 'base_delivery_fee';

  const thresholdMet =
    cfg.enableFreeDeliveryThreshold !== false &&
    Number(subtotalSar) >= Number(cfg.freeDeliveryThresholdSar || 300);

  if (thresholdMet && !isOffice) {
    customerFreeDelivery = true;
    driverDeliveryFeeReason = 'auto_free_threshold';
  }

  const mRole = String(manualFreeByRole || '').trim().toLowerCase();
  if (mRole) {
    const cleanReason = String(freeDeliveryReason || '').trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      return { ok: false, status: 400, error: 'سبب التوصيل المجاني الاستثنائي مطلوب (5–500 حرف).' };
    }
    if (isOffice && !['admin', 'manager', 'owner'].includes(mRole)) {
      return { ok: false, status: 403, error: 'إعفاء مكاتب الشحن محصور بالمدير الأعلى فقط.' };
    }
    if (!isOffice && !['admin', 'manager', 'owner', 'cs_manager'].includes(mRole)) {
      return { ok: false, status: 403, error: 'التوصيل المجاني اليدوي متاح للمدير أو مشرف خدمة العملاء فقط.' };
    }
    customerFreeDelivery = true;
    driverDeliveryFeeReason = isOffice ? 'admin_exception_office_free' : 'manual_free_delivery';
  }

  const driverDeliveryFeeLocal = customerFreeDelivery
    ? (bikeOwnership === 'company' ? Number(cfg.freeCompanyBikeLocal || 0) : Number(cfg.freeOwnBikeLocal ?? 1000))
    : Number(cfg.baseDeliveryFeeLocal ?? 1000);

  return {
    ok: true,
    customerFreeDelivery,
    driverDeliveryFeeLocal: Math.max(0, Math.min(5000, Math.round(driverDeliveryFeeLocal))),
    driverDeliveryFeeReason,
  };
}

export function computeDriverSettlement({
  collectedLocal = 0,
  driverDeliveryFeesTotal = 0,
  verifiedWaybillOutlayYer = 0,
}) {
  const c = roundMoney2(collectedLocal);
  const f = roundMoney2(driverDeliveryFeesTotal);
  const w = roundMoney2(verifiedWaybillOutlayYer);
  const netHandoverAmount = roundMoney2(c - f - w);
  return {
    collectedLocal: c,
    driverDeliveryFeesTotal: f,
    verifiedWaybillOutlayYer: w,
    netHandoverAmount,
    companyOwesDriver: netHandoverAmount < 0,
    companyOwesAmountYer: netHandoverAmount < 0 ? roundMoney2(Math.abs(netHandoverAmount)) : 0,
  };
}

export function evaluateLostFreeDeliveryPenalty({
  orderData,
  driverSettings = DEFAULT_DRIVER_SETTINGS,
  reason = 'postponed_after_departure',
  nowIso = new Date().toISOString(),
}) {
  if (!orderData) return { applies: false };
  const mode = String(orderData.shippingMode || 'local').trim().toLowerCase();
  const isLocalOrCourier = mode === 'local' || mode === 'home' || mode === 'gov_courier';
  const isFree = Number(orderData.deliveryFeeSar || 0) === 0;
  if (!isLocalOrCourier || !isFree || orderData.lostFreeDelivery === true) {
    return { applies: false };
  }
  const feeYer = Math.max(0, Number(driverSettings?.baseDeliveryFeeLocal ?? 1000));
  const currentRemaining = roundMoney2(Number(orderData.remainingLocal) || 0);
  const newRemaining = roundMoney2(currentRemaining + feeYer);
  const prevHistory = Array.isArray(orderData.deferralHistory) ? orderData.deferralHistory : [];
  return {
    applies: true,
    lostFreeDelivery: true,
    penaltyYer: feeYer,
    newRemainingLocal: newRemaining,
    deferralHistory: [
      ...prevHistory,
      {
        at: nowIso,
        reason,
        penaltyYer: feeYer,
        lostFreeDelivery: true,
      },
    ],
  };
}

export function evaluateApproveWaybill({
  callerUid,
  callerDoc,
  orderId,
  orderData,
  action = 'approve',
  approvedFeeYer = 0,
  rejectReason = '',
}) {
  const cleanUid = safeDocIdSegment(callerUid);
  const cleanOrderId = safeDocIdSegment(orderId);
  if (!cleanUid || !callerDoc) return { ok: false, status: 403, error: 'الحساب غير موجود.' };
  if (callerDoc.isActive === false || callerDoc.isTemporarilySuspended === true) {
    return { ok: false, status: 403, error: 'الحساب موقوف حالياً.' };
  }
  const primaryRole = String(callerDoc.role || '').trim().toLowerCase();
  const roles = Array.isArray(callerDoc.roles)
    ? callerDoc.roles.map((r) => String(r || '').trim().toLowerCase())
    : [];
  const allowed = ['admin', 'manager', 'owner', 'accountant', 'accounting'];
  const isAuthorized = allowed.some((roleVal) => primaryRole === roleVal || roles.includes(roleVal));
  if (!isAuthorized) {
    return { ok: false, status: 403, error: 'اعتماد بوليصة مكتب الشحن محصور بالمحاسب أو المدير فقط.' };
  }
  if (!cleanOrderId || !orderData) return { ok: false, status: 404, error: 'الطلب غير موجود.' };
  if (String(orderData.waybillApprovalStatus || '') !== 'pending_waybill_approval') {
    return { ok: false, status: 409, error: 'هذا الطلب ليس بانتظار اعتماد بوليصة مكتب الشحن.' };
  }

  const normalizedAction = String(action || 'approve').trim().toLowerCase();
  if (normalizedAction === 'reject') {
    const cleanReason = String(rejectReason || '').trim();
    if (cleanReason.length < 5) {
      return { ok: false, status: 400, error: 'أدخل سبب رفض البوليصة (5 أحرف على الأقل).' };
    }
    return {
      ok: true,
      action: 'reject',
      orderId: cleanOrderId,
      orderNo: String(orderData.orderNo || cleanOrderId),
      rejectReason: cleanReason,
    };
  }

  const fee = roundMoney2(Number(approvedFeeYer || orderData.govDropoffWaybillFeeYer || 0));
  if (fee <= 0) {
    return { ok: false, status: 400, error: 'قيمة البوليصة يجب أن تكون أكبر من صفر.' };
  }
  const proofUrl = String(orderData.waybillProofUrl || orderData.proofImageUrl || '').trim();
  const paidFromCustody = orderData.waybillPaidFromCustody === true;

  return {
    ok: true,
    action: 'approve',
    orderId: cleanOrderId,
    orderNo: String(orderData.orderNo || cleanOrderId),
    approvedFeeYer: fee,
    paidFromCustody,
    verifiedWaybillOutlayYer: paidFromCustody ? fee : 0,
    proofUrl,
    shippingOffice: String(orderData.shippingOffice || ''),
    shippingWaybill: String(orderData.shippingWaybill || ''),
    driverUid: String(orderData.assignedDriverId || ''),
  };
}

// ── IMP-ORDER-V14.9.4D.1b: التوزيع العادل والخطوط السكنية وجدول المحافظات ──

export function normalizeShippingMode(raw) {
  const m = String(raw || '').trim().toLowerCase();
  if (m === 'gov_courier') return 'gov_courier';
  if (m === 'governorate' || m === 'gov_office' || m === 'office') return 'gov_office';
  // home | driver | local | '' -> local
  return 'local';
}

export function isGovShippingOrder(orderData = {}) {
  const mode = normalizeShippingMode(orderData.shippingMode || orderData.deliveryMode || orderData.deliveryType);
  return mode === 'gov_courier' || mode === 'gov_office';
}

function normText(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function readOrderAddressParts(orderData = {}) {
  const addr = orderData.address && typeof orderData.address === 'object' ? orderData.address : {};
  return {
    city: normText(orderData.city || addr.city || orderData.shippingCity || orderData.shippingGovernorate || ''),
    governorate: normText(orderData.governorate || addr.governorate || orderData.shippingGovernorate || orderData.city || addr.city || ''),
    district: normText(orderData.district || addr.district || ''),
    line: normText(orderData.line || addr.line || orderData.shortAr || orderData.fullAr || ''),
  };
}

export function matchDeliveryZone(orderData = {}, zones = []) {
  const parts = readOrderAddressParts(orderData);
  const activeZones = (Array.isArray(zones) ? zones : []).filter((z) => z && z.isActive !== false);
  let best = null;
  let bestScore = -1;

  for (const z of activeZones) {
    const zCity = normText(z.city);
    const zGov = normText(z.governorate || z.city);
    const cityMatch = (parts.city && zCity && parts.city === zCity) || (parts.governorate && zGov && parts.governorate === zGov);
    if (!cityMatch) continue;

    const districts = Array.isArray(z.districts) ? z.districts.map(normText).filter(Boolean) : [];
    const lines = Array.isArray(z.lines) ? z.lines.map(normText).filter(Boolean) : [];

    let score = 1; // city/governorate baseline match
    if (parts.district && districts.some((d) => parts.district.includes(d) || d.includes(parts.district))) {
      score += 10;
    }
    if (parts.line && lines.some((ln) => parts.line.includes(ln) || ln.includes(parts.line))) {
      score += 20;
    }
    if (score > bestScore) {
      bestScore = score;
      best = z;
    }
  }
  return best;
}

function toEpochMs(v) {
  if (!v) return 0;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof v === 'object') {
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    if (typeof v._seconds === 'number') return v._seconds * 1000;
  }
  return 0;
}

export function isEligibleCourier(userDoc = {}) {
  if (!userDoc || !userDoc.uid) return false;
  if (userDoc.isActive === false) return false;
  if (userDoc.isTemporarilySuspended === true) return false;
  if (userDoc.isAvailableForDispatch === false) return false;
  const pRole = String(userDoc.role || '').trim().toLowerCase();
  const roles = Array.isArray(userDoc.roles) ? userDoc.roles.map((r) => String(r || '').trim().toLowerCase()) : [];
  return pRole === 'courier' || pRole === 'driver' || roles.includes('courier') || roles.includes('driver');
}

export function selectFairDriver({
  order = {},
  zones = [],
  drivers = [],
  activeLoadByDriver = {},
  allowMixedFallback = false,
} = {}) {
  const matchedZone = matchDeliveryZone(order, zones);
  const eligible = (Array.isArray(drivers) ? drivers : []).filter(isEligibleCourier);
  if (eligible.length === 0) {
    return { ok: false, reason: 'no_available_drivers', zone: matchedZone, driver: null };
  }

  let pool = [];
  let usedMixedFallback = false;

  if (matchedZone) {
    const zoneId = String(matchedZone.zoneId || matchedZone.id || '').trim();
    const zoneDrivers = eligible.filter((d) => {
      const ids = Array.isArray(d.assignedZoneIds) ? d.assignedZoneIds.map((x) => String(x || '').trim()) : [];
      return zoneId && ids.includes(zoneId);
    });
    if (zoneDrivers.length > 0) {
      pool = zoneDrivers;
    } else if (allowMixedFallback) {
      pool = eligible;
      usedMixedFallback = true;
    } else {
      return { ok: false, reason: 'no_driver_for_zone', zone: matchedZone, driver: null };
    }
  } else if (allowMixedFallback) {
    pool = eligible;
    usedMixedFallback = true;
  } else {
    return { ok: false, reason: 'no_matching_zone', zone: null, driver: null };
  }

  const sorted = [...pool].sort((a, b) => {
    const loadA = Number(activeLoadByDriver[a.uid] || 0);
    const loadB = Number(activeLoadByDriver[b.uid] || 0);
    if (loadA !== loadB) return loadA - loadB;
    const lastA = toEpochMs(a.lastAssignedAt);
    const lastB = toEpochMs(b.lastAssignedAt);
    if (lastA !== lastB) return lastA - lastB;
    return String(a.uid).localeCompare(String(b.uid));
  });

  return {
    ok: true,
    reason: usedMixedFallback ? 'mixed_fair_queue' : 'zone_fair_queue',
    zone: matchedZone,
    zoneId: matchedZone ? String(matchedZone.zoneId || matchedZone.id || '') : '',
    usedMixedFallback,
    driver: sorted[0],
  };
}

export function evaluateGovScheduleDropoff(payload = {}) {
  const shippingOfficeName = String(payload.shippingOfficeName || '').trim();
  const waybillNo = String(payload.waybillNo || '').trim();
  const waybillProofUrl = String(payload.waybillProofUrl || '').trim();
  const fee = Number(payload.waybillFeeYer);
  if (!shippingOfficeName) {
    return { ok: false, error: 'اسم مكتب الشحن مطلوب.' };
  }
  if (!waybillNo) {
    return { ok: false, error: 'رقم البوليصة مطلوب.' };
  }
  if (!Number.isFinite(fee) || fee < 0) {
    return { ok: false, error: 'قيمة البوليصة غير صالحة.' };
  }
  return {
    ok: true,
    status: 'dropped_at_office',
    waybillApprovalStatus: 'pending_waybill_approval',
    shippingOfficeName,
    waybillNo,
    waybillFeeYer: fee,
    waybillProofUrl,
    driverDeliveryFeeLocal: 0, // الخيار أ + 4D.1a: تسليم المكتب مجاني للشركة من المندوب
  };
}
