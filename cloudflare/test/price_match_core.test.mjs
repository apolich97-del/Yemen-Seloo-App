import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTitleSimilarity,
  evaluateGuardrails,
  normalizeArabicText,
  resolveCaptureSource,
  runPriceMatchPipeline,
  sanitizeScanItems,
  shouldFlagForReview,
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

test('Server guardrails reject >50% struck discount, <0.5x web, >1.5x web, accept <=+5% with note', () => {
  const highDisc = evaluateGuardrails(60, 40, 100);
  assert.equal(highDisc.accepted, false);
  assert.equal(highDisc.decision, 'rejected_excessive_discount');
  assert.equal(highDisc.approvedPrice, 60);

  const lowRatio = evaluateGuardrails(100, 49.99, 60);
  assert.equal(lowRatio.accepted, false);
  assert.equal(lowRatio.decision, 'rejected_low_ratio');
  assert.equal(lowRatio.approvedPrice, 100);

  const highRatio = evaluateGuardrails(100, 151, 160);
  assert.equal(highRatio.accepted, false);
  assert.equal(highRatio.decision, 'rejected_high_ratio');
  assert.equal(highRatio.approvedPrice, 100);

  const smallUp = evaluateGuardrails(100, 104.5, 120);
  assert.equal(smallUp.accepted, true);
  assert.equal(smallUp.decision, 'matched_with_small_increase_note');
  assert.equal(smallUp.approvedPrice, 104.5);
  assert.match(smallUp.note, /5%/);

  const manualUp = evaluateGuardrails(100, 108, 120);
  assert.equal(manualUp.accepted, false);
  assert.equal(manualUp.decision, 'manual_confirmation_required');
  assert.equal(manualUp.approvedPrice, 100);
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
