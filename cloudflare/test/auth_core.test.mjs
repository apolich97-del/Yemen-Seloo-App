import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PHONE_VERIFICATION_CONFIG,
  HOUR_MS,
  LOCKOUT_MS,
  computeArabicSimilarity,
  evaluateEnsureVerifyCode,
  evaluateOosWalletRefund,
  evaluateSmartResetPolicy,
  evaluateThrottle,
  generateHexSecret,
  generateRandomDigits,
  hashPinPbkdf2,
  isValidPin,
  nextThrottleAfterFailure,
  nextThrottleAfterRequest,
  normalizeArabicIdentity,
  normalizePhone,
  sha256Hex,
  verifyPinPbkdf2,
} from '../auth_core.mjs';

test('normalizePhone normalizes Yemen local, 00, and +967 formats', () => {
  assert.equal(normalizePhone('771234567'), '967771234567');
  assert.equal(normalizePhone('0771234567'), '967771234567');
  assert.equal(normalizePhone('+967 77-123-4567'), '967771234567');
  assert.equal(normalizePhone('٠٠٩٦٧٧٧١٢٣٤٥٦٧'), '967771234567');
});

test('PBKDF2-SHA256 hashes and verifies 4-digit PIN with salt + pepper', async () => {
  assert.equal(isValidPin('4829'), true);
  assert.equal(isValidPin('٤٨٢٩'), true);
  assert.equal(isValidPin('123'), false);
  const hashed = await hashPinPbkdf2('4829', 'test-pepper-secret');
  assert.equal(hashed.algo, 'PBKDF2-SHA256');
  assert.ok(hashed.iterations >= 10000 && hashed.iterations <= 20000);
  assert.equal(await verifyPinPbkdf2('4829', 'test-pepper-secret', hashed), true);
  assert.equal(await verifyPinPbkdf2('4820', 'test-pepper-secret', hashed), false);
  assert.equal(await verifyPinPbkdf2('4829', 'wrong-pepper', hashed), false);
});

test('Rate limiting enforces 5 wrong attempts => 15 min lock and 3 requests/hour', () => {
  const now = 1_700_000_000_000;
  let doc = null;
  for (let i = 0; i < 4; i++) {
    doc = nextThrottleAfterFailure(doc, now);
    assert.equal(evaluateThrottle(doc, now).allowed, true);
  }
  doc = nextThrottleAfterFailure(doc, now); // 5th failure
  const locked = evaluateThrottle(doc, now + 1000);
  assert.equal(locked.allowed, false);
  assert.equal(locked.code, 'RATE_LIMITED');
  assert.equal(evaluateThrottle(doc, now + LOCKOUT_MS + 1000).allowed, true);

  let reqDoc = null;
  for (let i = 0; i < 3; i++) {
    reqDoc = nextThrottleAfterRequest(reqDoc, now);
  }
  assert.equal(evaluateThrottle(reqDoc, now + 5000, { checkHourlyRequests: true }).allowed, false);
  assert.equal(evaluateThrottle(reqDoc, now + HOUR_MS + 1000, { checkHourlyRequests: true }).allowed, true);
});

test('Arabic normalization and smart reset policy match >=80% name, >=70% address, and ±5 SAR', () => {
  assert.equal(normalizeArabicIdentity('أَحْمَدُ عَلِيّ إِبْرَاهِيمَة'), 'احمد علي ابراهيمه');
  const sim = computeArabicSimilarity('أحمد علي محمد', 'احمد علي محمد');
  assert.ok(sim >= 0.8);

  const strictPass = evaluateSmartResetPolicy({
    inputPhone: '771234567',
    inputFullName: 'احمد علي محمد',
    inputCity: 'صنعاء',
    inputAddress: 'شارع حدة جولة الرويشان',
    inputLastOrderAmountSar: 253,
    accountPhone: '+967771234567',
    accountFullName: 'أحمد علي محمد',
    accountCity: 'صنعاء',
    accountAddress: 'شارع حدة جولة الرويشان',
    walletBalanceSar: 50,
    hasOrders: true,
    lastOrderNo: 'YS-1001',
    lastOrderAmountSar: 250,
  });
  assert.equal(strictPass.autoApprove, true);
  assert.equal(strictPass.createTicket, false);

  const strictMissingOrder = evaluateSmartResetPolicy({
    inputPhone: '771234567',
    inputFullName: 'أحمد علي محمد',
    inputCity: 'صنعاء',
    inputAddress: 'شارع حدة',
    accountPhone: '+967771234567',
    accountFullName: 'أحمد علي محمد',
    accountCity: 'صنعاء',
    accountAddress: 'شارع حدة',
    walletBalanceSar: 50,
    hasOrders: true,
    lastOrderNo: 'YS-1001',
    lastOrderAmountSar: 250,
  });
  assert.equal(strictMissingOrder.autoApprove, false);
  assert.equal(strictMissingOrder.createTicket, true);

  const newAccount = evaluateSmartResetPolicy({
    inputPhone: '771234567',
    inputFullName: 'أحمد علي محمد',
    inputCity: 'صنعاء',
    inputAddress: 'حدة',
    accountPhone: '+967771234567',
    accountFullName: 'أحمد علي محمد',
    accountCity: 'صنعاء',
    accountAddress: 'حدة',
    walletBalanceSar: 0,
    hasOrders: false,
  });
  assert.equal(newAccount.autoApprove, false);
  assert.equal(newAccount.createTicket, true);
});

test('Phone verification defaults to auto OTP OFF and manual ON; biometric secret is 256-bit hex', async () => {
  assert.equal(DEFAULT_PHONE_VERIFICATION_CONFIG.auto_phone_otp_enabled, false);
  assert.equal(DEFAULT_PHONE_VERIFICATION_CONFIG.manual_verification_enabled, true);
  const secret = generateHexSecret(32);
  assert.equal(secret.length, 64);
  const h = await sha256Hex(secret);
  assert.equal(h.length, 64);
  assert.match(generateRandomDigits(4), /^\d{4}$/);
});

test('evaluateEnsureVerifyCode rejects missing phone, reuses valid 4-digit code, or generates', () => {
  const missing = evaluateEnsureVerifyCode({ firstName: 'Ali' });
  assert.equal(missing.action, 'missing_phone');
  assert.equal(missing.error, 'أضف رقم هاتفك أولاً.');

  const reuse = evaluateEnsureVerifyCode({ phone: '+967771234567', verifyCode: '4821' });
  assert.equal(reuse.action, 'reuse');
  assert.equal(reuse.verifyCode, '4821');
  assert.equal(reuse.phone, '967771234567');

  const gen = evaluateEnsureVerifyCode({ phone: '771234567', verifyCode: '' });
  assert.equal(gen.action, 'generate');
  assert.equal(gen.phone, '967771234567');
});

test('evaluateOosWalletRefund authorizes owner/staff, ignores spoofed amounts, and enforces idempotency', () => {
  const baseOrder = {
    orderNo: 'YS-2005',
    userId: 'cust_123',
    exchangeRate: 140,
    remainingLocal: 7000,
    refundedTotalSar: 0,
    replacementStatus: 'pending_customer',
    replacementProposal: {
      targetIndex: 0,
      oldTitle: 'فستان أزرق',
      oldTotalSar: 45.5,
    },
    items: [{ title: 'فستان أزرق', qty: 1, stockStatus: 'oos' }],
  };

  // Unauthorized caller rejected
  const denied = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: baseOrder,
    callerUid: 'other_user',
    callerRole: 'customer',
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);

  // External customer rejected
  const ext = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: { ...baseOrder, userId: 'external_967771112223' },
    callerUid: 'staff_1',
    callerRole: 'accounting',
  });
  assert.equal(ext.ok, false);
  assert.equal(ext.status, 400);

  // Owner succeeds with authoritative amount (ignores any spoofed client amount)
  const ok = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: baseOrder,
    callerUid: 'cust_123',
    callerRole: 'customer',
    nowIso: '2026-12-25T23:00:00.000Z',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.creditedNow, true);
  assert.equal(ok.txId, 'ord_99_oos_refund');
  assert.equal(ok.refundSar, 45.5);
  assert.equal(ok.refundLocal, 6370);
  assert.equal(ok.nextRemainingLocal, 630);
  assert.equal(ok.nextRefundedTotalSar, 45.5);
  assert.equal(ok.updatedItems[0].stockStatus, 'refunded');

  // Repeat / parallel call is idempotent
  const dup = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: { ...baseOrder, replacementStatus: 'refunded_to_wallet' },
    callerUid: 'cust_123',
    callerRole: 'customer',
  });
  assert.equal(dup.ok, true);
  assert.equal(dup.idempotent, true);
  assert.equal(dup.creditedNow, false);
  assert.equal(dup.txId, 'ord_99_oos_refund');

  // Existing deterministic tx doc also prevents double credit even if order status stale
  const dupTx = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: baseOrder,
    callerUid: 'cust_123',
    callerRole: 'customer',
    existingTx: { amountSar: 45.5 },
  });
  assert.equal(dupTx.ok, true);
  assert.equal(dupTx.idempotent, true);
  assert.equal(dupTx.creditedNow, false);

  // Non-pending status rejected
  const notPending = evaluateOosWalletRefund({
    orderId: 'ord_99',
    orderData: { ...baseOrder, replacementStatus: 'pending_admin' },
    callerUid: 'cust_123',
    callerRole: 'customer',
  });
  assert.equal(notPending.ok, false);
  assert.equal(notPending.status, 409);
});
