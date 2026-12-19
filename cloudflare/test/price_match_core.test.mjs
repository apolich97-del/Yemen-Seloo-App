import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTitleSimilarity,
  evaluateGuardrails,
  normalizeArabicText,
  evaluateFinalApproval,
  resolveCaptureSource,
  sanitizePageFields,
  runPriceMatchPipeline,
  sanitizeScanItems,
  shouldFlagForReview,
  DEFAULT_SYSTEM_LIMITS,
  LOCKED_SCANNER_MESSAGE,
  evaluateGoldenTrialWorker,
  evaluateQuotaRequest,
  resolveQuotaTier,
  sanitizeSystemLimits,
  parseGeminiCouponsJson,
} from '../price_match_core.mjs';

test('Arabic normalization strips tashkeel, normalizes alef/ya/teh marbuta, Arabic digits and punctuation', () => {
  const normalized = normalizeArabicText('  فُسْتَانُ سَهْرَةٍ أَنِيقٌ — مقاس ١٢ (إصدار آلـي) ٠٥  ');
  assert.equal(normalized, 'فستان سهره انيق مقاس 12 اصدار الي 05');
});

test('Similarity formula combines 0.55*trigram + 0.30*jaccard + 0.15*sequence', () => {
  const exact = computeTitleSimilarity('بوت مطاطي نسائي مقاوم للماء', 'بوت مطاطي نسائي مقاوم للماء');
  assert.equal(exact.score, 1);

  const similar = computeTitleSimilarity(
    'بوت مطاطي نسائي مقاوم للماء كاحل',
    'بوت نسائي مقاوم للماء مطاطي'
  );
  assert.ok(similar.score > 0.5);
});

test('Server guardrails auto-accept app prices regardless of web difference with note and reject invalid or >85% struck glitch', () => {
  const extremeGlitch = evaluateGuardrails(60, 10, 100);
  assert.equal(extremeGlitch.accepted, false);
  assert.equal(extremeGlitch.decision, 'rejected_excessive_discount');
  assert.equal(extremeGlitch.approvedPrice, 60);

  const lowUpAccepted = evaluateGuardrails(100, 40, 60);
  assert.equal(lowUpAccepted.accepted, true);
  assert.equal(lowUpAccepted.approvedPrice, 40);
  assert.match(lowUpAccepted.note, /-60\.0%/);

  const highUpAccepted = evaluateGuardrails(100, 165, 180);
  assert.equal(highUpAccepted.accepted, true);
  assert.equal(highUpAccepted.approvedPrice, 165);
  assert.match(highUpAccepted.note, /\+65\.0%/);

  const aboveFivePct = evaluateGuardrails(100, 108, 120);
  assert.equal(aboveFivePct.accepted, true);
  assert.equal(aboveFivePct.decision, 'matched_with_price_diff_note');
  assert.equal(aboveFivePct.approvedPrice, 108);
  assert.match(aboveFivePct.note, /\+8\.0%/);
});

test('Field scenario: items >+5% higher than web (293.10 vs 275.19) auto-match and pass final_approved', () => {
  const targets = [
    { lineId: 'f1', goodsId: '101', title: 'فستان صيفي ناعم مورد', variant: 'M', qty: 1, webPrice: 28.00 },
    { lineId: 'f2', goodsId: '102', title: 'حذاء نسائي مريح بكعب منخفض', variant: '38', qty: 1, webPrice: 46.50 },
    { lineId: 'f3', goodsId: '103', title: 'حقيبة كتف جلدية يومية', variant: 'أسود', qty: 1, webPrice: 29.00 },
    { lineId: 'f4', goodsId: '104', title: 'طقم بيجامة حريرية مريحة', variant: 'L', qty: 1, webPrice: 171.69 },
  ];
  const extracted = [
    { title: 'فستان صيفي ناعم مورد', final_price: 32.00, variant: 'M' },
    { title: 'حذاء نسائي مريح بكعب منخفض', final_price: 51.10, variant: '38' },
    { title: 'حقيبة كتف جلدية يومية', final_price: 31.45, variant: 'أسود' },
    { title: 'طقم بيجامة حريرية مريحة', final_price: 178.55, variant: 'L' },
  ];
  const out = runPriceMatchPipeline(targets, extracted, {
    stage: 'final_approved',
    page: {
      region: 'السعودية',
      currency_symbol: 'SAR',
      guest_mode: true,
      has_pay_button: true,
      cart_total: 293.10,
    },
  });
  assert.equal(out.matchedCount, 4);
  assert.equal(out.pendingCount, 0);
  assert.equal(out.approvedTotalSar, 293.10);
  assert.equal(out.pricingStage, 'final_approved');
  assert.deepEqual(out.rejectionReasons, []);
});

test('Real 8-item sample matches 8/8 with approved total 248.44 SAR', () => {
  const targets = [
    { lineId: 'l1', goodsId: '1001', title: 'بوت مطاطي نسائي مقاوم للماء للكاحل', variant: 'أسود / 38', qty: 1, webPrice: 54 },
    { lineId: 'l2', goodsId: '1002', title: 'طقم بيجامة نسائي قطعتين حريري ناعم', variant: 'وردي / M', qty: 1, webPrice: 69 },
    { lineId: 'l3', goodsId: '1003', title: 'بنطلون كوردروي نسائي بخصر عالي مستقيم', variant: 'بيج / S', qty: 1, webPrice: 36 },
    { lineId: 'l4', goodsId: '1004', title: 'مشابك شعر أنيقة باللؤلؤ طقم 6 قطع', variant: 'أبيض', qty: 1, webPrice: 11 },
    { lineId: 'l5', goodsId: '1005', title: 'بلوزة Dazy نسائية بأكمام طويلة ياقة مربعة', variant: 'أبيض / M', qty: 1, webPrice: 64 },
    { lineId: 'l6', goodsId: '1006', title: 'جوارب رياضية قطنية قصيرة 5 أزواج', variant: 'أبيض', qty: 1, webPrice: 12 },
    { lineId: 'l7', goodsId: '1007', title: 'حزام جلد كلاسيكي بإبزيم ذهبي', variant: 'بني', qty: 1, webPrice: 15 },
    { lineId: 'l8', goodsId: '1008', title: 'طقم أقراط دائرية مطلية بالذهب', variant: 'ذهبي', qty: 1, webPrice: 11.44 },
  ];

  const extracted = [
    { title: 'بلوزه دازي Dazy نسائيه باكمام طويله ياقه مربعه', final_price: 61, struck_price: 72, variant: 'أبيض' },
    { title: 'بوت مطاطي نسائي مقاوم للماء للكاحل', final_price: 48, struck_price: 62, variant: 'أسود' },
    { title: 'طقم اقراط دائريه مطليه بالذهب', final_price: 9.44, struck_price: 12, variant: 'ذهبي' },
    { title: 'بنطلون كوردروي نسائي خصر عالي مستقيم', final_price: 33, struck_price: 42, variant: 'بيج' },
    { title: 'مشابك شعر انيقه باللؤلؤ 6 قطع', final_price: 10, struck_price: 13, variant: 'أبيض' },
    { title: 'طقم بيجامة نسائي قطعتين حريري ناعم', final_price: 63, struck_price: 79, variant: 'وردي' },
    { title: 'جوارب رياضيه قطنيه قصيره 5 ازواج', final_price: 10, struck_price: 13, variant: 'أبيض' },
    { title: 'حزام جلد كلاسيكي ابزيم ذهبي', final_price: 14, struck_price: 18, variant: 'بني' },
  ];

  const out = runPriceMatchPipeline(targets, extracted);
  assert.equal(out.matchedCount, 8);
  assert.equal(out.pendingCount, 0);
  assert.equal(out.approvedTotalSar, 248.44);
  assert.equal(out.reviewRequired, true);
});

test('Corrupted titles produce zero false matches and ambiguous margin < 0.05 requires manual confirmation', () => {
  const corrupted = runPriceMatchPipeline(
    [{ lineId: 'l1', goodsId: '1', title: 'فستان سهرة مخمل طويل زمردي', variant: 'M', qty: 1, webPrice: 120 }],
    [{ title: 'حذاء رياضي جلدي رجالي أسود 43', final_price: 88, struck_price: 99, variant: '43' }]
  );
  assert.equal(corrupted.matchedCount, 0);
  assert.equal(corrupted.pendingCount, 1);
  assert.equal(corrupted.results[0].decision, 'unmatched');

  const ambiguous = runPriceMatchPipeline(
    [{ lineId: 'a1', goodsId: '2', title: 'قميص قطن أبيض', variant: '', qty: 1, webPrice: 50 }],
    [
      { title: 'قميص قطن أبيض كم طويل', final_price: 45, struck_price: 55, variant: '' },
      { title: 'قميص قطن أبيض كم قصير', final_price: 42, struck_price: 55, variant: '' },
    ]
  );
  assert.equal(ambiguous.matchedCount, 0);
  assert.equal(ambiguous.pendingCount, 1);
  assert.equal(ambiguous.results[0].decision, 'ambiguous');
});


test('Capture source policies: accessibility samples 10%, screenshot always, manual never auto', () => {
  const scan = resolveCaptureSource('accessibility');
  assert.equal(scan.name, 'accessibility');
  assert.equal(scan.autoApprove, true);
  assert.equal(shouldFlagForReview(scan, 'pm_1_abcdef'), false);

  const shot = resolveCaptureSource('screenshot');
  assert.equal(shouldFlagForReview(shot, 'pm_1_abcdef'), true);

  const manual = resolveCaptureSource('manual');
  assert.equal(manual.autoApprove, false);
  assert.equal(shouldFlagForReview(manual, 'pm_1_abcdef'), true);

  assert.equal(resolveCaptureSource('').name, 'screenshot');
  assert.equal(resolveCaptureSource(undefined).name, 'screenshot');
});

test('Accessibility review sampling stays near 10 percent over many seeds', () => {
  const policy = resolveCaptureSource('accessibility');
  let flagged = 0;
  const total = 500;
  for (let i = 0; i < total; i++) {
    if (shouldFlagForReview(policy, `pm_${i}_${(i * 7919).toString(16)}`)) flagged++;
  }
  const rate = flagged / total;
  assert.ok(rate > 0.04 && rate < 0.18, `sampling rate out of range: ${rate}`);
});

test('sanitizeScanItems accepts valid scan rows and rejects invalid input', () => {
  const ok = sanitizeScanItems([
    { title: 'بوت كاحل بني', final_price: 43.74, struck_price: 54, variant: 'بني / EUR30' },
    { title: 'قبعة بيريه', final_price: 12.96, struck_price: 16 },
  ]);
  assert.equal(ok.error, '');
  assert.equal(ok.items.length, 2);
  assert.equal(ok.items[0].final_price, 43.74);
  assert.equal(ok.items[1].variant, '');

  assert.match(sanitizeScanItems(null).error, /غير صالحة/);
  assert.match(sanitizeScanItems([]).error, /1 إلى/);
  assert.match(sanitizeScanItems([{ title: '', final_price: 10 }]).error, /بلا عنوان/);
  assert.match(sanitizeScanItems([{ title: 'منتج', final_price: 0 }]).error, /سعر غير صالح/);
  const tooMany = Array.from({ length: 51 }, (_, i) => ({ title: `منتج ${i}`, final_price: 10 }));
  assert.match(sanitizeScanItems(tooMany).error, /1 إلى 50/);
});

test('Scan source skips Gemini path and keeps the same 8/8 matching result', () => {
  const targets = [
    { lineId: 'l1', goodsId: '1001', title: 'بوت مطاطي نسائي مقاوم للماء للكاحل', variant: 'أسود / 38', qty: 1, webPrice: 54 },
    { lineId: 'l2', goodsId: '1002', title: 'طقم بيجامة نسائي قطعتين حريري ناعم', variant: 'وردي / M', qty: 1, webPrice: 69 },
    { lineId: 'l3', goodsId: '1003', title: 'بنطلون كوردروي نسائي بخصر عالي مستقيم', variant: 'بيج / S', qty: 1, webPrice: 36 },
    { lineId: 'l4', goodsId: '1004', title: 'مشابك شعر أنيقة باللؤلؤ طقم 6 قطع', variant: 'أبيض', qty: 1, webPrice: 11 },
    { lineId: 'l5', goodsId: '1005', title: 'بلوزة Dazy نسائية بأكمام طويلة ياقة مربعة', variant: 'أبيض / M', qty: 1, webPrice: 64 },
    { lineId: 'l6', goodsId: '1006', title: 'جوارب رياضية قطنية قصيرة 5 أزواج', variant: 'أبيض', qty: 1, webPrice: 12 },
    { lineId: 'l7', goodsId: '1007', title: 'حزام جلد كلاسيكي بإبزيم ذهبي', variant: 'بني', qty: 1, webPrice: 15 },
    { lineId: 'l8', goodsId: '1008', title: 'طقم أقراط دائرية مطلية بالذهب', variant: 'ذهبي', qty: 1, webPrice: 11.44 },
  ];

  const scanned = [
    { title: 'بلوزه دازي Dazy نسائيه باكمام طويله ياقه مربعه', final_price: 61, struck_price: 72, variant: 'أبيض' },
    { title: 'بوت مطاطي نسائي مقاوم للماء للكاحل', final_price: 48, struck_price: 62, variant: 'أسود' },
    { title: 'طقم اقراط دائريه مطليه بالذهب', final_price: 9.44, struck_price: 12, variant: 'ذهبي' },
    { title: 'بنطلون كوردروي نسائي خصر عالي مستقيم', final_price: 33, struck_price: 42, variant: 'بيج' },
    { title: 'مشابك شعر انيقه باللؤلؤ 6 قطع', final_price: 10, struck_price: 13, variant: 'أبيض' },
    { title: 'طقم بيجامة نسائي قطعتين حريري ناعم', final_price: 63, struck_price: 79, variant: 'وردي' },
    { title: 'جوارب رياضيه قطنيه قصيره 5 ازواج', final_price: 10, struck_price: 13, variant: 'أبيض' },
    { title: 'حزام جلد كلاسيكي ابزيم ذهبي', final_price: 14, struck_price: 18, variant: 'بني' },
  ];

  const out = runPriceMatchPipeline(targets, scanned, { source: 'accessibility', reviewSeed: 'pm_scan_1' });
  assert.equal(out.source, 'accessibility');
  assert.equal(out.matchedCount, 8);
  assert.equal(out.pendingCount, 0);
  assert.equal(out.approvedTotalSar, 248.44);
  assert.ok(out.results.every((row) => row.source === 'accessibility'));

  const shotOut = runPriceMatchPipeline(targets, scanned, { source: 'screenshot', reviewSeed: 'pm_scan_1' });
  assert.equal(shotOut.source, 'screenshot');
  assert.equal(shotOut.reviewRequired, true);
  assert.equal(shotOut.approvedTotalSar, 248.44);
});


test('Final approval requires Saudi region, SAR currency, guest mode, pay button and matching total', () => {
  const good = evaluateFinalApproval(
    { region: 'Saudi Arabia', currency_symbol: '﷼', guest_mode: true, has_pay_button: true, cart_total: 248.44 },
    248.44
  );
  assert.equal(good.pricingStage, 'final_approved');
  assert.equal(good.rejectionReasons.length, 0);

  const wrongRegion = evaluateFinalApproval(
    { region: 'Bahrain', currency_symbol: 'BHD', guest_mode: true, has_pay_button: true, cart_total: 248.44 },
    248.44
  );
  assert.equal(wrongRegion.pricingStage, 'needs_review');
  assert.ok(wrongRegion.rejectionReasons.some((r) => /السعودية/.test(r)));
  assert.ok(wrongRegion.rejectionReasons.some((r) => /الريال/.test(r)));

  const loggedIn = evaluateFinalApproval(
    { region: 'السعودية', currency_symbol: 'SAR', guest_mode: false, has_pay_button: true, cart_total: 248.44 },
    248.44
  );
  assert.equal(loggedIn.pricingStage, 'needs_review');
  assert.ok(loggedIn.rejectionReasons.some((r) => /الزائر/.test(r)));

  const mismatch = evaluateFinalApproval(
    { region: 'Saudi Arabia', currency_symbol: 'SAR', guest_mode: true, has_pay_button: true, cart_total: 261.69 },
    248.44
  );
  assert.ok(mismatch.rejectionReasons.some((r) => /لا يطابق/.test(r)));

  const noPay = evaluateFinalApproval(
    { region: 'Saudi Arabia', currency_symbol: 'SAR', guest_mode: true, has_pay_button: false, cart_total: 248.44 },
    248.44
  );
  assert.ok(noPay.rejectionReasons.some((r) => /زر الدفع/.test(r)));
});

test('Pipeline marks initial_shared without conditions and final_approved only when all four hold', () => {
  const targets = [{ lineId: 'l1', goodsId: '1', title: 'قبعة بيريه للأطفال', variant: 'بني', qty: 1, webPrice: 16 }];
  const items = [{ title: 'قبعة بيريه للأطفال', final_price: 12.96, struck_price: 16, variant: 'بني' }];
  const page = { region: 'Saudi Arabia', currency_symbol: '﷼', guest_mode: true, has_pay_button: true, cart_total: 12.96 };

  const initial = runPriceMatchPipeline(targets, items);
  assert.equal(initial.pricingStage, 'initial_shared');

  const approved = runPriceMatchPipeline(targets, items, { stage: 'final_approved', page });
  assert.equal(approved.pricingStage, 'final_approved');
  assert.equal(approved.matchedCount, 1);

  const rejected = runPriceMatchPipeline(targets, items, { stage: 'final_approved', page: { ...page, guest_mode: false } });
  assert.equal(rejected.pricingStage, 'needs_review');
  assert.equal(rejected.matchedCount, 1);
});

test('Duplicate overlapping captures of the same imported line keep only the best score', () => {
  const targets = [{ lineId: 'l1', goodsId: '1', title: 'بوت كاحل بني للفتيات', variant: 'EUR30', qty: 1, webPrice: 54 }];
  const items = [
    { title: 'بوت كاحل بني للفتيات', final_price: 43.74, struck_price: 54, variant: 'EUR30' },
    { title: 'بوت كاحل بني للفتيات', final_price: 43.74, struck_price: 54, variant: 'EUR30' },
  ];
  const out = runPriceMatchPipeline(targets, items);
  assert.equal(out.matchedCount, 1);
  assert.equal(out.approvedTotalSar, 43.74);
});

test('sanitizePageFields defaults to a safe empty page', () => {
  const empty = sanitizePageFields(null);
  assert.equal(empty.region, '');
  assert.equal(empty.guest_mode, false);
  assert.equal(empty.cart_total, 0);
});

test('Overlapping OCR-varied duplicate capture keeps highest score and distinct sizes remain separate', () => {
  const targets = [
    { lineId: 's30', goodsId: '1', title: 'بوت كاحل بني للفتيات', variant: 'EUR30', qty: 1, webPrice: 54 },
    { lineId: 's31', goodsId: '1', title: 'بوت كاحل بني للفتيات', variant: 'EUR31', qty: 1, webPrice: 54 },
  ];
  const items = [
    { title: 'بوت كاحل بني للفتيات', final_price: 43.74, struck_price: 54, variant: 'EUR30', is_coupon_eligible: true },
    { title: 'بوت كاحل بني فتيات', final_price: 43.74, struck_price: 54, variant: 'EUR30', is_coupon_eligible: true },
    { title: 'بوت كاحل بني للفتيات', final_price: 45.0, struck_price: 54, variant: 'EUR31', is_coupon_eligible: false },
  ];
  const out = runPriceMatchPipeline(targets, items);
  assert.equal(out.matchedCount, 2);
  assert.equal(out.results[0].approvedPrice, 43.74);
  assert.equal(out.results[0].is_coupon_eligible, true);
  assert.equal(out.results[1].approvedPrice, 45.0);
  assert.equal(out.results[1].is_coupon_eligible, false);
});


test('resolveQuotaTier maps guest, new_customer, active_customer, vip_delegate, and staff accurately', () => {
  assert.equal(resolveQuotaTier(null, true), 'guest');
  assert.equal(resolveQuotaTier({ role: 'customer', totalPurchasedSar: 0 }, false), 'new_customer');
  assert.equal(resolveQuotaTier({ role: 'customer', hasPaidOrder: true }, false), 'active_customer');
  assert.equal(resolveQuotaTier({ role: 'customer', totalPurchasedSar: 120 }, false), 'active_customer');
  assert.equal(resolveQuotaTier({ role: 'customer', customerTier: 'vip_delegate' }, false), 'vip_delegate');
  assert.equal(resolveQuotaTier({ role: 'customer', isScannerUnlocked: true }, false), 'vip_delegate');
  assert.equal(resolveQuotaTier({ role: 'cs' }, false), 'staff');
});

test('evaluateQuotaRequest enforces 24h rolling guest limit and item/SAR caps', () => {
  const now = Date.UTC(2026, 11, 14, 10, 0, 0);
  const okGuest = evaluateQuotaRequest({
    tier: 'guest',
    itemCount: 4,
    webTotalSar: 150,
    quotaDoc: null,
    nowMs: now,
  });
  assert.equal(okGuest.allowed, true);
  assert.equal(okGuest.nextQuotaDoc.count, 1);

  const tooManyItems = evaluateQuotaRequest({
    tier: 'guest',
    itemCount: 11,
    webTotalSar: 150,
    quotaDoc: null,
    nowMs: now,
  });
  assert.equal(tooManyItems.allowed, false);
  assert.equal(tooManyItems.code, 'ITEM_LIMIT_EXCEEDED');

  const tooExpensive = evaluateQuotaRequest({
    tier: 'guest',
    itemCount: 3,
    webTotalSar: 320,
    quotaDoc: null,
    nowMs: now,
  });
  assert.equal(tooExpensive.allowed, false);
  assert.equal(tooExpensive.code, 'TOTAL_LIMIT_EXCEEDED');

  const exhaustedGuest = evaluateQuotaRequest({
    tier: 'guest',
    itemCount: 2,
    webTotalSar: 90,
    quotaDoc: { windowStartMs: now - 2 * 3600 * 1000, count: 3 },
    nowMs: now,
  });
  assert.equal(exhaustedGuest.allowed, false);
  assert.equal(exhaustedGuest.code, 'DAILY_QUOTA_EXCEEDED');

  // After 24h window resets back to count=1
  const resetGuest = evaluateQuotaRequest({
    tier: 'guest',
    itemCount: 2,
    webTotalSar: 90,
    quotaDoc: { windowStartMs: now - 25 * 3600 * 1000, count: 3 },
    nowMs: now,
  });
  assert.equal(resetGuest.allowed, true);
  assert.equal(resetGuest.nextQuotaDoc.count, 1);

  // Active customer allows 25 items and 1000 SAR, unlimited for VIP/staff
  const activeOk = evaluateQuotaRequest({
    tier: 'active_customer',
    itemCount: 20,
    webTotalSar: 850,
    quotaDoc: null,
    nowMs: now,
  });
  assert.equal(activeOk.allowed, true);

  const vipUnlimited = evaluateQuotaRequest({
    tier: 'vip_delegate',
    itemCount: 95,
    webTotalSar: 9999,
    quotaDoc: null,
    nowMs: now,
  });
  assert.equal(vipUnlimited.allowed, true);
  assert.equal(vipUnlimited.unlimited, true);
});

test('evaluateGoldenTrialWorker checks 48h window, 3 uses, and hides threshold details', () => {
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const limits = sanitizeSystemLimits(DEFAULT_SYSTEM_LIMITS);
  assert.equal(LOCKED_SCANNER_MESSAGE.includes('500'), false);

  const ok = evaluateGoldenTrialWorker({
    tier: 'new_customer',
    userDoc: { trialStartedAt: new Date(now - 5 * 3600 * 1000).toISOString(), goldenTrialUsesLeft: 2 },
    nowMs: now,
    limits,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.shouldDecrement, true);
  assert.equal(ok.nextUsesLeft, 1);

  const expiredTime = evaluateGoldenTrialWorker({
    tier: 'new_customer',
    userDoc: { trialStartedAt: new Date(now - 49 * 3600 * 1000).toISOString(), goldenTrialUsesLeft: 2 },
    nowMs: now,
    limits,
  });
  assert.equal(expiredTime.allowed, false);
  assert.equal(expiredTime.reason, LOCKED_SCANNER_MESSAGE);

  const zeroUses = evaluateGoldenTrialWorker({
    tier: 'new_customer',
    userDoc: { trialStartedAt: new Date(now - 2 * 3600 * 1000).toISOString(), goldenTrialUsesLeft: 0 },
    nowMs: now,
    limits,
  });
  assert.equal(zeroUses.allowed, false);

  const vip = evaluateGoldenTrialWorker({
    tier: 'vip_delegate',
    userDoc: { customerTier: 'vip_delegate', goldenTrialUsesLeft: 0 },
    nowMs: now,
    limits,
  });
  assert.equal(vip.allowed, true);
  assert.equal(vip.shouldDecrement, false);
});

test('parseGeminiCouponsJson parses fenced JSON object/array and normalizes defaults', () => {
  const fromObject = parseGeminiCouponsJson(
    '```json\n{"coupons":[{"code":"save25","discountType":"percent","value":25,"minSpendSar":200,"maxDiscountSar":70,"notes":"ملابس"}]}\n```'
  );
  assert.equal(fromObject.length, 1);
  assert.equal(fromObject[0].code, 'SAVE25');
  assert.equal(fromObject[0].discountType, 'percent');
  assert.equal(fromObject[0].value, 25);
  assert.equal(fromObject[0].minSpendSar, 200);
  assert.equal(fromObject[0].maxDiscountSar, 70);

  const fromArray = parseGeminiCouponsJson(
    '[{"code":"","discountType":"fixed","value":30,"minSpendSar":150,"maxDiscountSar":null}]'
  );
  assert.equal(fromArray.length, 1);
  assert.equal(fromArray[0].code, 'AUTO');
  assert.equal(fromArray[0].discountType, 'fixed');
  assert.equal(fromArray[0].maxDiscountSar, null);

  assert.deepEqual(parseGeminiCouponsJson('not-json'), []);
});
