import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PHONE_VERIFICATION_CONFIG,
  HOUR_MS,
  LOCKOUT_MS,
  computeArabicSimilarity,
  evaluateEnsureVerifyCode,
  convertPaidLocalToSar,
  evaluateCancelOrder,
  evaluateOosWalletRefund,
  evaluateSetPayoutAccount,
  evaluateWalletRefund,
  evaluateAssignOrderCorrection,
  evaluateCreateCsStaff,
  evaluateEditOrderItems,
  extractMarketerItemsFromOrder,
  evaluateSyncPendingMarketerCommissions,
  evaluateClaimMarketerCommissions,
  evaluateDeliveryFeePolicy,
  computeDriverSettlement,
  evaluateLostFreeDeliveryPenalty,
  evaluateApproveWaybill,
  evaluateSoftDeleteOrder,
  evaluateIssueWarning,
  evaluateSendDirective,
  evaluateReassignTicket,
  evaluateToggleSuspendStaff,
  isAdminOnlyRole,
  isCallerBlocked,
  isRefundR2AllowedRole,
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
  normalizeShippingMode,
  isGovShippingOrder,
  matchDeliveryZone,
  selectFairDriver,
  evaluateGovScheduleDropoff,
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

test('convertPaidLocalToSar: SAR/north/south/usd conversion and fail-closed 422', () => {
  assert.deepEqual(
    convertPaidLocalToSar({ paidTotalLocal: 250.5, currency: 'sar', exchangeRate: 0 }),
    { ok: true, amountSar: 250.5, paidTotalLocal: 250.5, exchangeRateUsed: 1, currency: 'sar' },
  );
  const north = convertPaidLocalToSar({ paidTotalLocal: 14000, currency: 'north', exchangeRate: 140 });
  assert.equal(north.ok, true);
  assert.equal(north.amountSar, 100);
  const south = convertPaidLocalToSar({ paidTotalLocal: 54000, currency: 'south', exchangeRate: 540 });
  assert.equal(south.ok, true);
  assert.equal(south.amountSar, 100);
  const usd = convertPaidLocalToSar({ paidTotalLocal: 26.6, currency: 'usd', exchangeRate: 0.266 });
  assert.equal(usd.ok, true);
  assert.equal(usd.amountSar, 100);
  // Fail-closed 422 when non-SAR and missing/zero/NaN exchangeRate
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 14000, currency: 'north', exchangeRate: 0 }).status, 422);
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 14000, currency: 'north', exchangeRate: null }).status, 422);
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 14000, currency: 'south', exchangeRate: -5 }).status, 422);
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 20, currency: 'usd', exchangeRate: Number.NaN }).status, 422);
  // Zero paid always ok
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 0, currency: 'north', exchangeRate: 0 }).ok, true);
  assert.equal(convertPaidLocalToSar({ paidTotalLocal: 0, currency: 'north', exchangeRate: 0 }).amountSar, 0);
});

test('evaluateCancelOrder: wallet full/half_deferred, bank, COD, guards, idempotency', () => {
  const confirmedAt = '2026-12-25T10:00:00.000Z';
  const canCancelUntil = '2026-12-26T10:00:00.000Z';
  const insideMs = Date.parse('2026-12-25T22:00:00.000Z');
  const afterMs = Date.parse('2026-12-26T11:00:00.000Z');
  const base = {
    userId: 'cust_1',
    orderNo: 'YS-2026-0099',
    status: 'processing',
    isHistorical: false,
    currency: 'north',
    exchangeRate: 140,
    paidTotalLocal: 7000,
    remainingLocal: 7000,
    paymentPlan: 'half_deferred',
    confirmedAt,
    canCancelUntil,
    refundStatus: 'none',
  };

  // half_deferred wallet cancel: refunds ONLY paidTotalLocal (7000/140 = 50 SAR) and archives remainingLocal (7000)
  const halfWallet = evaluateCancelOrder({
    orderId: 'ord_h1',
    orderData: base,
    callerUid: 'cust_1',
    refundMethod: 'wallet',
    reason: 'changed_mind',
    nowMs: insideMs,
  });
  assert.equal(halfWallet.ok, true);
  assert.equal(halfWallet.effectiveMethod, 'wallet');
  assert.equal(halfWallet.refundStatus, 'completed');
  assert.equal(halfWallet.amountSar, 50);
  assert.equal(halfWallet.cancelledRemainingLocal, 7000);
  assert.equal(halfWallet.txId, 'ord_h1_refund');

  // Bank cancel validates bank fields cleanly
  const bankOk = evaluateCancelOrder({
    orderId: 'ord_b1',
    orderData: base,
    callerUid: 'cust_1',
    refundMethod: 'bank',
    reason: 'wrong_address',
    bankDetails: { bankOrWalletName: 'الكريمي', payoutAccountNumber: '123456789', payoutAccountHolder: 'أحمد علي محمد' },
    nowMs: insideMs,
  });
  assert.equal(bankOk.ok, true);
  assert.equal(bankOk.refundStatus, 'pending_bank');
  assert.equal(bankOk.sanitizedBank.bankOrWalletName, 'الكريمي');

  // COD cancel (paidTotalLocal == 0)
  const cod = evaluateCancelOrder({
    orderId: 'ord_c1',
    orderData: { ...base, paidTotalLocal: 0, remainingLocal: 14000 },
    callerUid: 'cust_1',
    refundMethod: 'none',
    reason: 'changed_mind',
    nowMs: insideMs,
  });
  assert.equal(cod.ok, true);
  assert.equal(cod.effectiveMethod, 'none');
  assert.equal(cod.refundStatus, 'none');
  assert.equal(cod.amountSar, 0);
  assert.equal(cod.cancelledRemainingLocal, 14000);

  // Blocked by buyingBatchId or runQuery hit
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_bb1',
      orderData: { ...base, buyingBatchId: 'BATCH-1' },
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    409,
  );
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_bb2',
      orderData: base,
      callerUid: 'cust_1',
      buyingBatchIdsFound: ['BATCH-99'],
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    409,
  );

  // Blocked after 24h
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_exp',
      orderData: base,
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: afterMs,
    }).status,
    409,
  );

  // Blocked if historical or wrong status or non-owner or short 'other' note
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_hist',
      orderData: { ...base, isHistorical: true },
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    409,
  );
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_ver',
      orderData: { ...base, status: 'verifying' },
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    409,
  );
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_no',
      orderData: base,
      callerUid: 'other_user',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    403,
  );
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_oth',
      orderData: base,
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'other',
      reasonNote: 'لا',
      nowMs: insideMs,
    }).status,
    400,
  );

  // Fail-closed 422 when rate missing on non-SAR paid order
  assert.equal(
    evaluateCancelOrder({
      orderId: 'ord_rate',
      orderData: { ...base, exchangeRate: 0 },
      callerUid: 'cust_1',
      refundMethod: 'wallet',
      reason: 'changed_mind',
      nowMs: insideMs,
    }).status,
    422,
  );

  // Double-call idempotency on already-cancelled order
  const dup = evaluateCancelOrder({
    orderId: 'ord_h1',
    orderData: { ...base, status: 'cancelled', refundStatus: 'completed', refundMethod: 'wallet' },
    callerUid: 'cust_1',
    existingRefundTx: { amountSar: 50 },
    refundMethod: 'wallet',
    reason: 'changed_mind',
    nowMs: insideMs,
  });
  assert.equal(dup.ok, true);
  assert.equal(dup.idempotent, true);
  assert.equal(dup.amountSar, 50);
});

test('evaluateSetPayoutAccount: strips bank fields from orders.refunds[]', () => {
  const order = {
    userId: 'cust_5',
    orderNo: 'YS-2026-0155',
    currency: 'north',
    exchangeRate: 140,
    refunds: [
      {
        id: 'rf-1',
        refundRefNo: 'RF-2026-0007',
        status: 'pending_account',
        amountSar: 40,
        amountLocal: 5600,
        bankOrWalletName: 'OLD_LEAK',
        payoutAccountNumber: '999999',
        payoutAccountHolder: 'LEAK',
      },
    ],
  };
  const res = evaluateSetPayoutAccount({
    orderId: 'ord_5',
    orderData: order,
    callerUid: 'cust_5',
    refundRefNo: 'RF-2026-0007',
    bankDetails: { bankOrWalletName: 'بنك اليمن', payoutAccountNumber: '777123456', payoutAccountHolder: 'سعيد حسن أحمد' },
  });
  assert.equal(res.ok, true);
  assert.equal(res.docId, 'ord_5_RF-2026-0007');
  assert.equal(res.updatedRefunds[0].status, 'pending_bank');
  assert.equal('bankOrWalletName' in res.updatedRefunds[0], false);
  assert.equal('payoutAccountNumber' in res.updatedRefunds[0], false);
  assert.equal('payoutAccountHolder' in res.updatedRefunds[0], false);
  assert.equal(res.sanitizedBank.payoutAccountNumber, '777123456');

  // Non-owner blocked
  assert.equal(
    evaluateSetPayoutAccount({
      orderId: 'ord_5',
      orderData: order,
      callerUid: 'stranger',
      refundRefNo: 'RF-2026-0007',
      bankDetails: { bankOrWalletName: 'بنك', payoutAccountNumber: '777123456', payoutAccountHolder: 'سعيد حسن' },
    }).status,
    403,
  );
});

test('evaluateWalletRefund: owner/admin allowed, cs blocked, idempotent, R2 roles', () => {
  const order = {
    userId: 'cust_8',
    orderNo: 'YS-2026-0200',
    status: 'cancelled',
    refundStatus: 'pending_bank',
    currency: 'north',
    exchangeRate: 140,
    paidTotalLocal: 14000,
  };
  assert.equal(
    evaluateWalletRefund({ orderId: 'ord_8', orderData: order, callerUid: 'cs_1', callerRole: 'cs' }).status,
    403,
  );
  const adminOk = evaluateWalletRefund({ orderId: 'ord_8', orderData: order, callerUid: 'adm_1', callerRole: 'admin' });
  assert.equal(adminOk.ok, true);
  assert.equal(adminOk.amountSar, 100);
  assert.equal(adminOk.txId, 'ord_8_refund');

  const dup = evaluateWalletRefund({
    orderId: 'ord_8',
    orderData: order,
    callerUid: 'cust_8',
    callerRole: 'customer',
    existingRefundTx: { amountSar: 100 },
  });
  assert.equal(dup.ok, true);
  assert.equal(dup.idempotent, true);
  assert.equal(dup.creditedNow, false);

  assert.equal(isAdminOnlyRole('admin'), true);
  assert.equal(isAdminOnlyRole('accountant'), false);
  assert.equal(isRefundR2AllowedRole('accountant'), true);
  assert.equal(isRefundR2AllowedRole('cs'), false);
});

test('IMP-ORDER-V14.9.4B-1a: create-staff, toggle-suspend, reassign-ticket rules', () => {
  const csManager = { role: 'cs_manager', isActive: true, isTemporarilySuspended: false };
  const admin = { role: 'admin', isActive: true, isTemporarilySuspended: false };
  const csUser = { role: 'cs', fullName: 'علي سالم', isActive: true, isTemporarilySuspended: false };
  const suspendedUser = { role: 'cs', isActive: true, isTemporarilySuspended: true };

  // Suspended user blocked from login & actions
  assert.equal(isCallerBlocked(suspendedUser), true);
  assert.equal(isCallerBlocked(csUser), false);

  // create-staff blocks elevated roles & enforces quota
  assert.equal(
    evaluateCreateCsStaff({ callerUid: 'm1', callerDoc: csManager, requestedRole: 'admin', fullName: 'أحمد صالح', phone: '771234567' }).status,
    403,
  );
  assert.equal(
    evaluateCreateCsStaff({ callerUid: 'm1', callerDoc: csManager, requestedRole: 'accountant', fullName: 'أحمد صالح', phone: '771234567' }).status,
    403,
  );
  assert.equal(
    evaluateCreateCsStaff({ callerUid: 'm1', callerDoc: csManager, requestedRole: 'cs_manager', fullName: 'أحمد صالح', phone: '771234567' }).status,
    403,
  );
  assert.equal(
    evaluateCreateCsStaff({ callerUid: 'm1', callerDoc: csManager, requestedRole: 'cs', fullName: 'أحمد صالح', phone: '771234567', quotaCount: 2, dailyLimit: 2 }).status,
    429,
  );
  const created = evaluateCreateCsStaff({ callerUid: 'm1', callerDoc: csManager, requestedRole: 'support', fullName: 'أحمد صالح', phone: '771234567', quotaCount: 1, dailyLimit: 2 });
  assert.equal(created.ok, true);
  assert.equal(created.role, 'support');
  assert.equal(created.remainingToday, 0);

  // toggle-suspend protects admin, accountant, cs_manager, and self
  assert.equal(evaluateToggleSuspendStaff({ callerUid: 'm1', callerDoc: csManager, targetUid: 'm1', targetDoc: csManager, suspend: true, reason: 'تجربة' }).status, 403);
  assert.equal(evaluateToggleSuspendStaff({ callerUid: 'm1', callerDoc: csManager, targetUid: 'a1', targetDoc: { role: 'accountant' }, suspend: true, reason: 'تجربة' }).status, 403);
  assert.equal(evaluateToggleSuspendStaff({ callerUid: 'm1', callerDoc: csManager, targetUid: 'ad1', targetDoc: admin, suspend: true, reason: 'تجربة' }).status, 403);
  assert.equal(evaluateToggleSuspendStaff({ callerUid: 'm1', callerDoc: csManager, targetUid: 'u1', targetDoc: csUser, suspend: true, reason: '' }).status, 400);
  assert.equal(evaluateToggleSuspendStaff({ callerUid: 'm1', callerDoc: csManager, targetUid: 'u1', targetDoc: csUser, suspend: true, reason: 'مخالفة مؤقتة' }).ok, true);

  // reassign-ticket blocks closed tickets for cs_manager, allows admin
  const closed = { status: 'resolved', claimedByUid: 'u1' };
  assert.equal(evaluateReassignTicket({ callerUid: 'm1', callerDoc: csManager, collection: 'support_requests', ticketId: 't1', ticketData: closed, targetUid: 'u2', targetDoc: csUser }).status, 403);
  assert.equal(evaluateReassignTicket({ callerUid: 'ad1', callerDoc: admin, collection: 'support_requests', ticketId: 't1', ticketData: closed, targetUid: 'u2', targetDoc: csUser }).ok, true);
  assert.equal(evaluateReassignTicket({ callerUid: 'm1', callerDoc: csManager, collection: 'support_requests', ticketId: 't2', ticketData: { status: 'in_progress', claimedByUid: 'u1' }, targetUid: 'u_s', targetDoc: suspendedUser }).status, 409);
  const unassign = evaluateReassignTicket({ callerUid: 'm1', callerDoc: csManager, collection: 'pricing_requests', ticketId: 'p1', ticketData: { status: 'in_review', claimedByUid: 'u1' }, targetUid: '' });
  assert.equal(unassign.ok, true);
  assert.equal(unassign.nextStatus, 'pending_review');
});

test('4B-1b: evaluateIssueWarning and evaluateSendDirective enforce roles and payloads', () => {
  const admin = { role: 'admin', isActive: true, fullName: 'المدير' };
  const csManager = { role: 'cs_manager', isActive: true, fullName: 'مشرف CS' };
  const accountant = { role: 'accountant', isActive: true, fullName: 'المحاسب' };
  const csUser = { role: 'cs', isActive: true, fullName: 'موظف CS' };
  const suspendedCs = { role: 'cs', isActive: true, isTemporarilySuspended: true, fullName: 'موقوف' };

  // cs_manager cannot warn self, admin, accountant, or another cs_manager
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'm1', targetDoc: csManager, severity: 'warning', reason: 'سبب كافٍ للتجربة' }).status, 400);
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'ad1', targetDoc: admin, severity: 'warning', reason: 'سبب كافٍ للتجربة' }).status, 403);
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'ac1', targetDoc: accountant, severity: 'warning', reason: 'سبب كافٍ للتجربة' }).status, 403);
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'm2', targetDoc: csManager, severity: 'warning', reason: 'سبب كافٍ للتجربة' }).status, 403);
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'u1', targetDoc: csUser, severity: 'invalid', reason: 'سبب كافٍ للتجربة' }).status, 400);
  assert.equal(evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'u1', targetDoc: csUser, severity: 'warning', reason: 'قص' }).status, 400);
  const wOk = evaluateIssueWarning({ callerUid: 'm1', callerDoc: csManager, targetUid: 'u1', targetDoc: csUser, severity: 'final_warning', reason: 'تأخر متكرر في متابعة التذاكر', relatedEntityType: 'support_request', relatedEntityId: 'req_1' });
  assert.equal(wOk.ok, true);
  assert.equal(wOk.severity, 'final_warning');
  assert.equal(wOk.relatedEntityType, 'support_request');

  // directive validation
  assert.equal(evaluateSendDirective({ callerUid: 'u1', callerDoc: csUser, title: 'تعميم مهم', body: 'نص تعميم إداري تجريبي', targetScope: 'all_cs' }).status, 403);
  assert.equal(evaluateSendDirective({ callerUid: 'm1', callerDoc: csManager, title: 'تن', body: 'نص تعميم إداري تجريبي', targetScope: 'all_cs' }).status, 400);
  assert.equal(evaluateSendDirective({ callerUid: 'm1', callerDoc: csManager, title: 'تعميم فردي', body: 'يرجى مراجعة التذكرة فوراً', targetScope: 'single', targetUid: 'u_s', targetDoc: suspendedCs }).status, 409);
  const dAll = evaluateSendDirective({ callerUid: 'm1', callerDoc: csManager, title: 'تحديث آلية الرد', body: 'يرجى الالتزام بالرد خلال ساعة واحدة.', targetScope: 'all_cs', requiresAck: true });
  assert.equal(dAll.ok, true);
  assert.equal(dAll.targetScope, 'all_cs');
  assert.equal(dAll.targetUid, null);
  const dOne = evaluateSendDirective({ callerUid: 'm1', callerDoc: csManager, title: 'متابعة خاصة', body: 'يرجى إغلاق التذاكر المفتوحة اليوم.', targetScope: 'single', targetUid: 'u1', targetDoc: csUser, requiresAck: true });
  assert.equal(dOne.ok, true);
  assert.equal(dOne.targetUid, 'u1');
});

test('4B-1c: soft-delete, assign-order-correction, and edit-order-items rules', () => {
  const admin = { role: 'admin', isActive: true, fullName: 'المدير' };
  const csManager = { role: 'cs_manager', isActive: true, fullName: 'مشرف CS' };
  const csUser = { role: 'cs', isActive: true, fullName: 'موظف CS' };
  const baseOrder = {
    orderNo: 'YS-1001',
    status: 'unpaid',
    currency: 'north',
    exchangeRate: 140,
    paidTotalLocal: 0,
    walletUsedSar: 0,
    hasPaymentProof: false,
    isHistorical: false,
    manualTotalLocalOverride: null,
    buyingBatchId: '',
    deliveryLocal: 1400,
    serviceFeeSar: 5,
    items: [{ sku: 'A1', qty: 2, unitPriceSar: 100 }],
    totalSar: 215,
    totalLocal: 30100,
    remainingLocal: 30100,
    paymentPlan: 'half_deferred',
    editLockVersion: 1,
  };

  // Soft delete succeeds for clean unpaid order
  const sdOk = evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, deletionReason: 'طلب مكرر بناء على طلب العميل' });
  assert.equal(sdOk.ok, true);
  assert.equal(sdOk.cancelledRemainingLocal, 30100);

  // Soft delete blocked for verifying, processing, paid, receipt, buying_batch, historical
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, status: 'verifying' }, deletionReason: 'سبب تجريبي كافٍ' }).status, 409);
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, status: 'processing' }, deletionReason: 'سبب تجريبي كافٍ' }).status, 409);
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, paidTotalLocal: 500 }, deletionReason: 'سبب تجريبي كافٍ' }).status, 409);
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, deletionReason: 'سبب تجريبي كافٍ', activeReceiptIds: ['r1'] }).status, 409);
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, deletionReason: 'سبب تجريبي كافٍ', buyingBatchIdsFound: ['b1'] }).status, 409);
  assert.equal(evaluateSoftDeleteOrder({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, isHistorical: true }, deletionReason: 'سبب تجريبي كافٍ' }).status, 409);

  // Assign correction
  assert.equal(evaluateAssignOrderCorrection({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, targetUid: 'u1', targetDoc: csUser }).ok, true);
  assert.equal(evaluateAssignOrderCorrection({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, manualTotalLocalOverride: 999 }, targetUid: 'u1', targetDoc: csUser }).status, 409);

  // Edit order items: plain cs blocked (403)
  assert.equal(evaluateEditOrderItems({ callerUid: 'u1', callerDoc: csUser, orderId: 'o1', orderData: baseOrder, newItems: [{ sku: 'A1', qty: 1, unitPriceSar: 100 }], expectedEditLockVersion: 1, reason: 'تعديل تجريبي' }).status, 403);
  // Manual override blocked for cs_manager (409)
  assert.equal(evaluateEditOrderItems({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: { ...baseOrder, manualTotalLocalOverride: 30000 }, newItems: [{ sku: 'A1', qty: 2, unitPriceSar: 100 }], expectedEditLockVersion: 1, reason: 'تعديل تجريبي' }).status, 409);
  // Stale lock version blocked (409)
  assert.equal(evaluateEditOrderItems({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, newItems: [{ sku: 'A1', qty: 2, unitPriceSar: 100 }], expectedEditLockVersion: 0, reason: 'تعديل تجريبي' }).status, 409);
  // >20% or >50 SAR drop blocked for cs_manager (403), allowed for admin
  assert.equal(evaluateEditOrderItems({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, newItems: [{ sku: 'A1', qty: 1, unitPriceSar: 100 }], expectedEditLockVersion: 1, reason: 'حذف قطعة واحدة' }).status, 403);
  assert.equal(evaluateEditOrderItems({ callerUid: 'ad1', callerDoc: admin, orderId: 'o1', orderData: baseOrder, newItems: [{ sku: 'A1', qty: 1, unitPriceSar: 100 }], expectedEditLockVersion: 1, reason: 'حذف قطعة باعتماد المدير' }).ok, true);
  // Valid small adjustment by cs_manager recalculates totals & compact diff
  const edOk = evaluateEditOrderItems({ callerUid: 'm1', callerDoc: csManager, orderId: 'o1', orderData: baseOrder, newItems: [{ sku: 'A1', qty: 2, unitPriceSar: 95 }, { sku: 'B2', qty: 1, unitPriceSar: 20 }], expectedEditLockVersion: 1, reason: 'استبدال قطعة بناء على طلب العميل' });
  assert.equal(edOk.ok, true);
  assert.equal(edOk.nextEditLockVersion, 2);
  assert.equal(edOk.diff.addedCount, 1);
  assert.equal(edOk.recalc.totalSar, 225); // (190+20) + 5 service + 10 delivery
  assert.equal(edOk.recalc.upfrontDueLocal, 15750); // 50% of 31500
});


test('IMP-ORDER-V14.9.4B-2b: marketer commission attribution, 24h window & cancellation guards', () => {
  const nowMs = Date.parse('2026-12-26T12:00:00.000Z');
  const futureCancelUntil = new Date(nowMs + 12 * 3600 * 1000).toISOString();
  const pastCancelUntil = new Date(nowMs - 2 * 3600 * 1000).toISOString();

  const orderActive = {
    orderNo: 'YS-9001',
    status: 'processing',
    canCancelUntil: futureCancelUntil,
    items: [
      { goodsId: 'G1', catalogId: 'cat_1', marketerUid: 'mkt_1', qty: 2, marketerProfitSar: 999 },
      { goodsId: 'G2', catalogId: 'cat_2', marketerUid: 'mkt_1', qty: 1 },
      { goodsId: 'G3', catalogId: 'cat_3', marketerUid: 'mkt_2', qty: 3 },
      { goodsId: 'G4', qty: 1 }, // regular non-marketer item
    ],
  };

  assert.equal(extractMarketerItemsFromOrder(orderActive).length, 3);

  // Sync uses server catalog doc ONLY (ignores client-supplied marketerProfitSar: 999)
  const syncRes = evaluateSyncPendingMarketerCommissions({
    orderId: 'ord_9001',
    orderData: orderActive,
    catalogById: {
      cat_1: { marketerUid: 'mkt_1', marketerProfitSar: 15, approvedByAdmin: true, active: true },
      cat_2: { marketerUid: 'mkt_1', marketerProfitSar: 10, approvedByAdmin: false, active: false }, // unapproved ignored
      cat_3: { marketerUid: 'other_mkt', marketerProfitSar: 50, approvedByAdmin: true, active: true }, // mismatched owner ignored
    },
    nowMs,
  });
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.entries.length, 1);
  assert.equal(syncRes.entries[0].commId, 'ord_9001_mkt_1');
  assert.equal(syncRes.entries[0].amountSar, 30); // 15 * 2 ONLY
  assert.equal(syncRes.entries[0].status, 'pending_24h');

  // Cancelled order cannot sync commission
  assert.equal(
    evaluateSyncPendingMarketerCommissions({
      orderId: 'ord_9001',
      orderData: { ...orderActive, status: 'cancelled' },
      catalogById: {},
      nowMs,
    }).status,
    409,
  );

  const marketerDoc = { role: 'marketer', isActive: true, isTemporarilySuspended: false };
  const suspendedDoc = { role: 'marketer', isActive: true, isTemporarilySuspended: true };
  const customerDoc = { role: 'customer', isActive: true };

  // Suspended or non-marketer blocked (403)
  assert.equal(evaluateClaimMarketerCommissions({ callerUid: 'mkt_1', callerDoc: suspendedDoc, commissions: [], ordersById: {}, nowMs }).status, 403);
  assert.equal(evaluateClaimMarketerCommissions({ callerUid: 'mkt_1', callerDoc: customerDoc, commissions: [], ordersById: {}, nowMs }).status, 403);

  // Mixed claim: 1 active 24h window (skip), 1 past 24h (credit), 1 cancelled order (cancel), 1 other marketer (skip)
  const claimRes = evaluateClaimMarketerCommissions({
    callerUid: 'mkt_1',
    callerDoc: marketerDoc,
    commissions: [
      { id: 'ord_wait_mkt_1', orderId: 'ord_wait', orderNo: 'YS-1', marketerUid: 'mkt_1', status: 'pending_24h', amountSar: 20, eligibleAt: futureCancelUntil },
      { id: 'ord_ready_mkt_1', orderId: 'ord_ready', orderNo: 'YS-2', marketerUid: 'mkt_1', status: 'pending_24h', amountSar: 35.5, eligibleAt: pastCancelUntil },
      { id: 'ord_canc_mkt_1', orderId: 'ord_canc', orderNo: 'YS-3', marketerUid: 'mkt_1', status: 'pending_24h', amountSar: 15, eligibleAt: pastCancelUntil },
      { id: 'ord_other_mkt_2', orderId: 'ord_ready', orderNo: 'YS-2', marketerUid: 'mkt_2', status: 'pending_24h', amountSar: 99, eligibleAt: pastCancelUntil },
    ],
    ordersById: {
      ord_wait: { orderNo: 'YS-1', status: 'processing', canCancelUntil: futureCancelUntil },
      ord_ready: { orderNo: 'YS-2', status: 'processing', canCancelUntil: pastCancelUntil },
      ord_canc: { orderNo: 'YS-3', status: 'cancelled', canCancelUntil: pastCancelUntil },
    },
    nowMs,
  });

  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.toCredit.length, 1);
  assert.equal(claimRes.toCredit[0].txId, 'ord_ready_mkt_1_mkt');
  assert.equal(claimRes.toCredit[0].amountSar, 35.5);
  assert.equal(claimRes.toCancel.length, 1);
  assert.equal(claimRes.toCancel[0].commId, 'ord_canc_mkt_1');
  assert.equal(claimRes.skipped.length, 2);
});


test('IMP-ORDER-V14.9.4D.1a: delivery policy (no 4 SAR/piece), lostFreeDelivery, waybill approval & settlement', () => {
  // 1) Local >= 300 SAR => auto free delivery; own bike = 1000, company bike = 0
  const localFreeOwn = evaluateDeliveryFeePolicy({ shippingMode: 'local', subtotalSar: 320, bikeOwnership: 'own' });
  assert.equal(localFreeOwn.customerFreeDelivery, true);
  assert.equal(localFreeOwn.driverDeliveryFeeLocal, 1000);

  const localFreeCompany = evaluateDeliveryFeePolicy({ shippingMode: 'gov_courier', subtotalSar: 320, bikeOwnership: 'company' });
  assert.equal(localFreeCompany.customerFreeDelivery, true);
  assert.equal(localFreeCompany.driverDeliveryFeeLocal, 0);

  // 2) gov_office NEVER gets automatic free delivery!
  const officeNoAuto = evaluateDeliveryFeePolicy({ shippingMode: 'gov_office', subtotalSar: 900, bikeOwnership: 'own' });
  assert.equal(officeNoAuto.customerFreeDelivery, false);
  assert.equal(officeNoAuto.driverDeliveryFeeLocal, 1000);

  // 3) cs_manager cannot waive gov_office fee; admin can
  assert.equal(
    evaluateDeliveryFeePolicy({ shippingMode: 'gov_office', manualFreeByRole: 'cs_manager', freeDeliveryReason: 'عميل مميز جداً' }).status,
    403,
  );
  assert.equal(
    evaluateDeliveryFeePolicy({ shippingMode: 'gov_office', manualFreeByRole: 'admin', freeDeliveryReason: 'طلب كبير بقرار الإدارة' }).customerFreeDelivery,
    true,
  );

  // 4) Office drop-off by driver = 0 Yer ALWAYS
  const dropoff = evaluateDeliveryFeePolicy({ shippingMode: 'gov_office', isDriverOfficeDropoff: true, bikeOwnership: 'own' });
  assert.equal(dropoff.driverDeliveryFeeLocal, 0);
  assert.equal(dropoff.driverDeliveryFeeReason, 'shipping_office_dropoff_free');

  // 5) lostFreeDelivery on 100% paid free order adds 1000 Yer immediately to remainingLocal
  const pen = evaluateLostFreeDeliveryPenalty({
    orderData: { shippingMode: 'local', deliveryFeeSar: 0, remainingLocal: 0, lostFreeDelivery: false, deferralHistory: [] },
    reason: 'postponed_after_departure',
    nowIso: '2026-12-27T18:00:00.000Z',
  });
  assert.equal(pen.applies, true);
  assert.equal(pen.lostFreeDelivery, true);
  assert.equal(pen.newRemainingLocal, 1000);
  assert.equal(pen.deferralHistory.length, 1);

  // 6) Negative netHandoverAmount clearly reports companyOwesDriver
  const stl = computeDriverSettlement({ collectedLocal: 500, driverDeliveryFeesTotal: 2000, verifiedWaybillOutlayYer: 1500 });
  assert.equal(stl.netHandoverAmount, -3000);
  assert.equal(stl.companyOwesDriver, true);
  assert.equal(stl.companyOwesAmountYer, 3000);

  // 7) Waybill approval: driver/cs blocked (403), accountant allowed
  const pendingOrder = {
    orderNo: 'YS-777',
    waybillApprovalStatus: 'pending_waybill_approval',
    govDropoffWaybillFeeYer: 1500,
    waybillPaidFromCustody: true,
    shippingOffice: 'البركة',
    shippingWaybill: 'WB-123',
    waybillProofUrl: 'https://proofs.example/wb.webp',
  };
  assert.equal(evaluateApproveWaybill({ callerUid: 'd1', callerDoc: { role: 'driver', isActive: true }, orderId: 'o1', orderData: pendingOrder }).status, 403);
  const okWb = evaluateApproveWaybill({ callerUid: 'acc1', callerDoc: { role: 'accountant', isActive: true }, orderId: 'o1', orderData: pendingOrder, action: 'approve', approvedFeeYer: 1500 });
  assert.equal(okWb.ok, true);
  assert.equal(okWb.verifiedWaybillOutlayYer, 1500);
});

test('4D.1b: fair dispatch chooses least-loaded driver on matching zone, tie-breaks by oldest lastAssignedAt, and enforces gov drop-off fee 0', () => {
  // Normalization preserves legacy home | governorate | driver alongside 4D.1a modes
  assert.equal(normalizeShippingMode('home'), 'local');
  assert.equal(normalizeShippingMode('driver'), 'local');
  assert.equal(normalizeShippingMode('local'), 'local');
  assert.equal(normalizeShippingMode('governorate'), 'gov_office');
  assert.equal(normalizeShippingMode('gov_office'), 'gov_office');
  assert.equal(normalizeShippingMode('gov_courier'), 'gov_courier');
  assert.equal(isGovShippingOrder({ shippingMode: 'home' }), false);
  assert.equal(isGovShippingOrder({ shippingMode: 'governorate' }), true);
  assert.equal(isGovShippingOrder({ shippingMode: 'gov_courier' }), true);

  const zones = [
    { zoneId: 'sanaa-hadda', nameAr: 'صنعاء - حدة والسبعين', city: 'صنعاء', governorate: 'صنعاء', districts: ['حدة', 'السبعين'], lines: ['خط حدة'], isActive: true },
    { zoneId: 'taiz-center', nameAr: 'تعز - المركز', city: 'تعز', governorate: 'تعز', districts: ['المظفر'], lines: ['خط المركز'], isActive: true },
  ];

  const orderSanaa = { city: 'صنعاء', district: 'حدة', line: 'خط حدة' };
  const matched = matchDeliveryZone(orderSanaa, zones);
  assert.equal(matched?.zoneId, 'sanaa-hadda');

  const drivers = [
    { uid: 'd1', role: 'courier', isActive: true, isAvailableForDispatch: true, assignedZoneIds: ['sanaa-hadda'], lastAssignedAt: '2026-12-27T08:00:00Z' },
    { uid: 'd2', role: 'driver', isActive: true, isAvailableForDispatch: true, assignedZoneIds: ['sanaa-hadda'], lastAssignedAt: '2026-12-27T06:00:00Z' },
    { uid: 'd3', role: 'courier', isActive: true, isAvailableForDispatch: false, assignedZoneIds: ['sanaa-hadda'], lastAssignedAt: '2026-12-27T01:00:00Z' },
    { uid: 'd4', role: 'courier', isActive: true, isTemporarilySuspended: true, isAvailableForDispatch: true, assignedZoneIds: ['sanaa-hadda'], lastAssignedAt: '2026-12-27T00:00:00Z' },
    { uid: 'd5', role: 'courier', isActive: true, isAvailableForDispatch: true, assignedZoneIds: ['taiz-center'], lastAssignedAt: '2026-12-27T05:00:00Z' },
  ];

  // Equal load (1 vs 1) -> picks oldest lastAssignedAt (d2 over d1), ignoring unavailable d3 & suspended d4
  const selTie = selectFairDriver({
    order: orderSanaa,
    zones,
    drivers,
    activeLoadByDriver: { d1: 1, d2: 1, d3: 0, d4: 0, d5: 0 },
  });
  assert.equal(selTie.ok, true);
  assert.equal(selTie.driver.uid, 'd2');
  assert.equal(selTie.zoneId, 'sanaa-hadda');

  // d1 has fewer active tasks -> picks d1 even though assigned more recently
  const selLeast = selectFairDriver({
    order: orderSanaa,
    zones,
    drivers,
    activeLoadByDriver: { d1: 1, d2: 3 },
  });
  assert.equal(selLeast.ok, true);
  assert.equal(selLeast.driver.uid, 'd1');

  // Unknown zone blocks unless mixed fallback is enabled
  const unknownOrder = { city: 'إب', district: 'الظهار', line: 'خط غير مسجل' };
  assert.equal(selectFairDriver({ order: unknownOrder, zones, drivers, activeLoadByDriver: {} }).ok, false);
  const mixed = selectFairDriver({ order: unknownOrder, zones, drivers, activeLoadByDriver: { d1: 2, d2: 2, d5: 0 }, allowMixedFallback: true });
  assert.equal(mixed.ok, true);
  assert.equal(mixed.usedMixedFallback, true);
  assert.equal(mixed.driver.uid, 'd5');

  // Gov shipping office drop-off enforces driverDeliveryFeeLocal === 0 & pending_waybill_approval
  const drop = evaluateGovScheduleDropoff({
    shippingOfficeName: 'مكتب الأفق السريع',
    waybillNo: 'WB-9901',
    waybillFeeYer: 2500,
    waybillProofUrl: 'https://r2.example/wb.jpg',
  });
  assert.equal(drop.ok, true);
  assert.equal(drop.status, 'dropped_at_office');
  assert.equal(drop.waybillApprovalStatus, 'pending_waybill_approval');
  assert.equal(drop.driverDeliveryFeeLocal, 0);
  assert.equal(evaluateGovScheduleDropoff({ shippingOfficeName: '', waybillNo: '1', waybillFeeYer: 100 }).ok, false);
});
