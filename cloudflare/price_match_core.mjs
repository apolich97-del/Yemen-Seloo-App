export const GEMINI_PRICE_MATCH_MODEL = 'gemini-3.5-flash-lite';
export const MIN_MATCH_SCORE = 0.30;
export const MIN_CANDIDATE_MARGIN = 0.05;

export const CAPTURE_SOURCE_SCREENSHOT = 'screenshot';
export const CAPTURE_SOURCE_ACCESSIBILITY = 'accessibility';
export const CAPTURE_SOURCE_MANUAL = 'manual';

export const MAX_SCAN_ITEMS = 50;

const ACCESSIBILITY_REVIEW_SAMPLE_RATE = 0.1;

function stableHash(value) {
  const text = String(value ?? '');
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * سياسة الثقة لكل مصدر التقاط.
 * accessibility: نص مقروء من واجهة شي إن مباشرة، اعتماد تلقائي مع عيّنة مراجعة 10%.
 * screenshot: استخراج بصري، يبقى review_required كما هو دون تغيير.
 * manual: إدخال العميل، لا اعتماد إلا بعد تأكيد صريح.
 */
export function resolveCaptureSource(sourceRaw) {
  const name = String(sourceRaw ?? '').trim().toLowerCase();
  if (name === CAPTURE_SOURCE_ACCESSIBILITY) {
    return {
      name,
      autoApprove: true,
      alwaysReview: false,
      reviewSampleRate: ACCESSIBILITY_REVIEW_SAMPLE_RATE,
    };
  }
  if (name === CAPTURE_SOURCE_MANUAL) {
    return { name, autoApprove: false, alwaysReview: true, reviewSampleRate: 1 };
  }
  return {
    name: CAPTURE_SOURCE_SCREENSHOT,
    autoApprove: true,
    alwaysReview: true,
    reviewSampleRate: 1,
  };
}

export function shouldFlagForReview(policy, seed) {
  if (policy.alwaysReview) return true;
  if (!(policy.reviewSampleRate > 0)) return false;
  const bucket = stableHash(seed) % 1000;
  return bucket < Math.round(policy.reviewSampleRate * 1000);
}

/**
 * تحقق من العناصر القادمة من الماسح (بدون صور وبدون Gemini).
 */
export function sanitizeScanItems(rawItems, maxItems = MAX_SCAN_ITEMS) {
  if (!Array.isArray(rawItems)) {
    return { items: [], error: 'قائمة العناصر المقروءة غير صالحة.' };
  }
  if (rawItems.length < 1 || rawItems.length > maxItems) {
    return { items: [], error: `يرجى إرسال من 1 إلى ${maxItems} عنصراً مقروءاً.` };
  }
  const items = [];
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i] || {};
    const title = String(raw.title ?? '').trim().slice(0, 300);
    const finalPrice = round2(Number(raw.final_price) || 0);
    if (!title) return { items: [], error: `العنصر رقم ${i + 1} بلا عنوان.` };
    if (!(finalPrice > 0)) return { items: [], error: `العنصر رقم ${i + 1} بسعر غير صالح.` };
    items.push({
      title,
      final_price: finalPrice,
      struck_price: round2(Math.max(0, Number(raw.struck_price) || 0)),
      variant: String(raw.variant ?? '').trim().slice(0, 120),
    });
  }
  return { items, error: '' };
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function round4(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL_REGEX = /\u0640/g;
const ARABIC_INDIC_MAP = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeArabicText(input) {
  if (!input) return '';
  let text = String(input)
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(TATWEEL_REGEX, '');

  text = text.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
  text = text
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

  text = text.toLowerCase();
  text = text.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

export function charTrigramCosine(aRaw, bRaw) {
  const a = normalizeArabicText(aRaw);
  const b = normalizeArabicText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const padA = `  ${a}  `;
  const padB = `  ${b}  `;
  const vecA = new Map();
  const vecB = new Map();

  for (let i = 0; i <= padA.length - 3; i++) {
    const g = padA.slice(i, i + 3);
    vecA.set(g, (vecA.get(g) ?? 0) + 1);
  }
  for (let i = 0; i <= padB.length - 3; i++) {
    const g = padB.slice(i, i + 3);
    vecB.set(g, (vecB.get(g) ?? 0) + 1);
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [g, countA] of vecA.entries()) {
    normA += countA * countA;
    const countB = vecB.get(g);
    if (countB) dot += countA * countB;
  }
  for (const countB of vecB.values()) {
    normB += countB * countB;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function wordJaccard(aRaw, bRaw) {
  const aTokens = normalizeArabicText(aRaw).split(' ').filter(Boolean);
  const bTokens = normalizeArabicText(bRaw).split(' ').filter(Boolean);
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function lcsMatchesCount(a, b, aStart, aEnd, bStart, bEnd) {
  let bestLen = 0;
  let bestA = aStart;
  let bestB = bStart;
  const dp = new Array(bEnd - bStart + 1).fill(0);

  for (let i = aStart; i < aEnd; i++) {
    let prev = 0;
    for (let j = bStart; j < bEnd; j++) {
      const idx = j - bStart + 1;
      const saved = dp[idx];
      if (a[i] === b[j]) {
        dp[idx] = prev + 1;
        if (dp[idx] > bestLen) {
          bestLen = dp[idx];
          bestA = i - bestLen + 1;
          bestB = j - bestLen + 1;
        }
      } else {
        dp[idx] = 0;
      }
      prev = saved;
    }
  }

  if (bestLen === 0) return 0;
  let total = bestLen;
  if (bestA > aStart && bestB > bStart) {
    total += lcsMatchesCount(a, b, aStart, bestA, bStart, bestB);
  }
  if (bestA + bestLen < aEnd && bestB + bestLen < bEnd) {
    total += lcsMatchesCount(a, b, bestA + bestLen, aEnd, bestB + bestLen, bEnd);
  }
  return total;
}

export function sequenceRatio(aRaw, bRaw) {
  const a = normalizeArabicText(aRaw);
  const b = normalizeArabicText(bRaw);
  const totalLen = a.length + b.length;
  if (totalLen === 0) return 0;
  if (a === b) return 1;
  const matches = lcsMatchesCount(a, b, 0, a.length, 0, b.length);
  return (2 * matches) / totalLen;
}

export function computeTitleSimilarity(webTitle, appTitle) {
  const tri = charTrigramCosine(webTitle, appTitle);
  const jac = wordJaccard(webTitle, appTitle);
  const seq = sequenceRatio(webTitle, appTitle);
  const score = 0.55 * tri + 0.30 * jac + 0.15 * seq;
  return {
    score: round4(score),
    trigram: round4(tri),
    jaccard: round4(jac),
    sequence: round4(seq),
  };
}

export function evaluateGuardrails(webPrice, finalPrice, struckPrice = 0) {
  const safeWeb = round2(Math.max(0, Number(webPrice) || 0));
  const safeFinal = round2(Math.max(0, Number(finalPrice) || 0));
  const safeStruck = round2(Math.max(0, Number(struckPrice) || 0));

  if (!(safeFinal > 0)) {
    return {
      accepted: false,
      decision: 'rejected_invalid_price',
      approvedPrice: safeWeb,
      reason: 'السعر النهائي المستخرج غير صالح',
    };
  }

  if (safeStruck > safeFinal) {
    const discountRatio = (safeStruck - safeFinal) / safeStruck;
    if (discountRatio > 0.85) {
      return {
        accepted: false,
        decision: 'rejected_excessive_discount',
        approvedPrice: safeWeb,
        reason: `نسبة الخصم المستخرجة (${Math.round(discountRatio * 100)}%) تتجاوز الحد المنطقي (85%) مقارنة بالسعر المشطوب`,
      };
    }
  }

  if (safeWeb > 0) {
    if (safeFinal > safeWeb) {
      const diffPct = (((safeFinal - safeWeb) / safeWeb) * 100).toFixed(1);
      return {
        accepted: true,
        decision: 'matched_with_price_diff_note',
        approvedPrice: safeFinal,
        note: `فرق السعر عن الويب: +${diffPct}% (${safeFinal.toFixed(2)} مقابل ${safeWeb.toFixed(2)} ر.س) — تم الاعتماد تلقائياً`,
      };
    }
    if (safeFinal < safeWeb) {
      const diffPct = (((safeWeb - safeFinal) / safeWeb) * 100).toFixed(1);
      return {
        accepted: true,
        decision: 'matched_with_price_diff_note',
        approvedPrice: safeFinal,
        note: `فرق السعر عن الويب: -${diffPct}% (${safeFinal.toFixed(2)} مقابل ${safeWeb.toFixed(2)} ر.س) — تم الاعتماد تلقائياً`,
      };
    }
  }

  return {
    accepted: true,
    decision: 'matched',
    approvedPrice: safeFinal,
  };
}

export function runPriceMatchPipeline(targets, extractedItems, options = {}) {
  const sourcePolicy = resolveCaptureSource(options.source);
  const reviewSeed = String(options.reviewSeed ?? '');
  const stage = String(options.stage ?? 'initial_shared').trim().toLowerCase();
  const page = sanitizePageFields(options.page);
  const sanitizedRaw = extractedItems
    .map((raw, idx) => ({
      index: idx,
      title: String(raw?.title ?? '').trim(),
      final_price: round2(Number(raw?.final_price) || 0),
      struck_price: round2(Number(raw?.struck_price) || 0),
      variant: String(raw?.variant ?? '').trim(),
      is_coupon_eligible:
        typeof raw?.is_coupon_eligible === 'boolean'
          ? raw.is_coupon_eligible
          : undefined,
    }))
    .filter((item) => item.title.length > 0 && item.final_price > 0);

  // إزالة تكرار القطع المتداخلة بين لقطتين متتاليتين: نفس العنوان والسعر والمقاس = قطعة واحدة.
  const seenKeys = new Set();
  const sanitizedExtracted = [];
  for (const item of sanitizedRaw) {
    const key = [normalizeArabicText(item.title), item.final_price, normalizeArabicText(item.variant)].join('|');
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    sanitizedExtracted.push(item);
  }

  function isDuplicateCaptureOfSameItem(a, b) {
    if (!a || !b) return false;
    if (Math.abs(a.final_price - b.final_price) > 0.01) return false;
    const va = normalizeArabicText(a.variant);
    const vb = normalizeArabicText(b.variant);
    if (va && vb && va !== vb) return false;
    return computeTitleSimilarity(a.title, b.title).score >= 0.72;
  }

  const pairScores = [];
  for (let tIdx = 0; tIdx < targets.length; tIdx++) {
    const target = targets[tIdx];
    const targetComposite = [target.title, target.variant].filter(Boolean).join(' ');
    for (let sIdx = 0; sIdx < sanitizedExtracted.length; sIdx++) {
      const shot = sanitizedExtracted[sIdx];
      const shotComposite = [shot.title, shot.variant].filter(Boolean).join(' ');
      const titleOnly = computeTitleSimilarity(target.title, shot.title).score;
      const withVariant = computeTitleSimilarity(targetComposite, shotComposite).score;
      let score = Math.max(titleOnly, withVariant);
      const tv = normalizeArabicText(target.variant);
      const sv = normalizeArabicText(shot.variant);
      if (tv && sv) {
        const sharesVariant = tv === sv || tv.includes(sv) || sv.includes(tv) || wordJaccard(tv, sv) > 0;
        if (!sharesVariant) {
          score = Math.max(0, score - 0.12);
        }
      }
      score = round4(score);
      pairScores.push({ targetIndex: tIdx, shotIndex: sIdx, score });
    }
  }

  pairScores.sort((a, b) => b.score - a.score);

  const usedTargets = new Set();
  const usedShots = new Set();
  const assignedShotByTarget = new Map();

  for (const pair of pairScores) {
    if (pair.score < MIN_MATCH_SCORE) break;
    if (usedTargets.has(pair.targetIndex) || usedShots.has(pair.shotIndex)) continue;

    const chosenShot = sanitizedExtracted[pair.shotIndex];
    let secondBest = 0;
    for (const alt of pairScores) {
      if (alt.targetIndex !== pair.targetIndex) continue;
      if (alt.shotIndex === pair.shotIndex) continue;
      if (usedShots.has(alt.shotIndex)) continue;
      const altShot = sanitizedExtracted[alt.shotIndex];
      // إذا كانت اللقطة البديلة تكراراً متداخلاً لنفس القطعة، نُسقط التكرار بصمت دون خصمه من فارق الثقة
      if (isDuplicateCaptureOfSameItem(chosenShot, altShot)) {
        usedShots.add(alt.shotIndex);
        continue;
      }
      secondBest = alt.score;
      break;
    }

    const margin = round4(pair.score - secondBest);
    usedTargets.add(pair.targetIndex);
    usedShots.add(pair.shotIndex);
    assignedShotByTarget.set(pair.targetIndex, {
      shotIndex: pair.shotIndex,
      score: pair.score,
      secondBestScore: secondBest,
      margin,
    });
  }

  let webTotalSar = 0;
  let approvedTotalSar = 0;
  let matchedCount = 0;
  let pendingCount = 0;

  const results = targets.map((target, tIdx) => {
    const qty = Math.max(1, Math.min(99, Math.round(Number(target.qty) || 1)));
    const webPrice = round2(Math.max(0, Number(target.webPrice) || 0));
    webTotalSar += webPrice * qty;

    const assignment = assignedShotByTarget.get(tIdx);
    if (!assignment) {
      pendingCount++;
      approvedTotalSar += webPrice * qty;
      return {
        lineId: target.lineId,
        source: sourcePolicy.name,
        goodsId: target.goodsId,
        webTitle: target.title,
        web_price: webPrice,
        approvedPrice: webPrice,
        qty,
        status: 'pending_confirmation',
        decision: 'unmatched',
        similarityScore: 0,
        secondBestScore: 0,
        candidateMargin: 0,
        reason: 'لم يتم العثور على تطابق واضح لهذا المنتج في لقطات الشاشة',
      };
    }

    const shot = sanitizedExtracted[assignment.shotIndex];
    if (assignment.margin < MIN_CANDIDATE_MARGIN) {
      pendingCount++;
      approvedTotalSar += webPrice * qty;
      return {
        lineId: target.lineId,
        source: sourcePolicy.name,
        goodsId: target.goodsId,
        webTitle: target.title,
        web_price: webPrice,
        approvedPrice: webPrice,
        qty,
        status: 'pending_confirmation',
        decision: 'ambiguous',
        matchedTitle: shot.title,
        matchedVariant: shot.variant,
        extractedFinalPrice: shot.final_price,
        extractedStruckPrice: shot.struck_price,
        similarityScore: assignment.score,
        secondBestScore: assignment.secondBestScore,
        candidateMargin: assignment.margin,
        reason: `النتيجة غامضة (فارق التشابه ${assignment.margin.toFixed(2)} أقل من 0.05) — يتطلب تأكيداً يدوياً`,
      };
    }

    const guard = evaluateGuardrails(webPrice, shot.final_price, shot.struck_price);
    if (!guard.accepted) {
      pendingCount++;
      approvedTotalSar += webPrice * qty;
      return {
        lineId: target.lineId,
        source: sourcePolicy.name,
        goodsId: target.goodsId,
        webTitle: target.title,
        web_price: webPrice,
        approvedPrice: webPrice,
        qty,
        status: 'pending_confirmation',
        decision: guard.decision,
        matchedTitle: shot.title,
        matchedVariant: shot.variant,
        extractedFinalPrice: shot.final_price,
        extractedStruckPrice: shot.struck_price,
        similarityScore: assignment.score,
        secondBestScore: assignment.secondBestScore,
        candidateMargin: assignment.margin,
        reason: guard.reason,
      };
    }

    matchedCount++;
    approvedTotalSar += guard.approvedPrice * qty;
    return {
      lineId: target.lineId,
      source: sourcePolicy.name,
      goodsId: target.goodsId,
      webTitle: target.title,
      web_price: webPrice,
      approvedPrice: guard.approvedPrice,
      qty,
      status: 'matched',
      decision: guard.decision,
      matchedTitle: shot.title,
      matchedVariant: shot.variant,
      extractedFinalPrice: shot.final_price,
      extractedStruckPrice: shot.struck_price,
      similarityScore: assignment.score,
      secondBestScore: assignment.secondBestScore,
      candidateMargin: assignment.margin,
      ...(typeof shot.is_coupon_eligible === 'boolean'
        ? { is_coupon_eligible: shot.is_coupon_eligible }
        : {}),
      note: guard.note,
    };
  });

  const approval = stage === 'final_approved'
    ? evaluateFinalApproval(page, approvedTotalSar)
    : { pricingStage: 'initial_shared', rejectionReasons: [] };
  const pricingStage = approval.pricingStage;
  const rejectionReasons = approval.rejectionReasons;

  return {
    results,
    webTotalSar: round2(webTotalSar),
    approvedTotalSar: round2(approvedTotalSar),
    matchedCount,
    pendingCount,
    reviewRequired: shouldFlagForReview(sourcePolicy, reviewSeed),
    source: sourcePolicy.name,
    stage,
    pricingStage,
    rejectionReasons,
    page,
  };
}

export const GEMINI_EXTRACTION_PROMPT = [
  'أنت محلل فواتير وسلة تسوق لتطبيق SHEIN السعودية (بالريال السعودي SAR).',
  'استخرج فقط بنود المنتجات المرئية بوضوح في لقطات الشاشة المرفقة وأعد JSON مطابقاً للمخطط فقط.',
  'قواعد صارمة جداً:',
  '1) final_price هو السعر النهائي للوحدة الواحدة الظاهر للمنتج بالريال السعودي (SAR) بعد خصم المنتج المباشر فقط.',
  '2) تجاهل الأسعار المشطوبة تماماً من final_price؛ وإن ظهر سعر مشطوب بجوار المنتج فضعه في struck_price وإلا 0.',
  '3) تجاهل رسوم الشحن، الإجمالي الكلي للسلة، والخصومات العامة أو الكوبونات السفلية.',
  '4) لا تخمّن أي سعر غير مرئي بوضوح في الصور — أدرج فقط المنتجات التي يظهر اسمها وسعرها بوضوح.',
  '5) اكتب title كما يظهر في الصورة (بالعربية أو الإنجليزية)، وضع اللون/المقاس إن ظهر في variant.',
  '6) في الحقل page اقرأ region من محدد الدولة في أعلى الصفحة كما يظهر، وcurrency_symbol من رمز العملة الظاهر.',
  '7) اضبط guest_mode على true فقط إذا ظهرت دعوة لتسجيل الدخول مثل «تسجيل الدخول لمزامنة عربة التسوق»، أو إذا كانت الصفحة بلا حساب مسجل.',
  '8) اقرأ cart_total من إجمالي الدفع أسفل السلة، واضبط has_pay_button على true فقط عند وجود زر «الدفع (N)» أو «الدفع(N)».',
  '9) تجاهل قسم «ربما يعجبك هذا أيضاً»، واضبط is_coupon_eligible على true للعنصر الذي تظهر تحته شارة «مؤهل للكوبون».',
].join('\n');

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          final_price: { type: 'NUMBER' },
          struck_price: { type: 'NUMBER' },
          variant: { type: 'STRING' },
          is_coupon_eligible: { type: 'BOOLEAN' },
        },
        required: ['title', 'final_price'],
      },
    },
    page: {
      type: 'OBJECT',
      properties: {
        region: { type: 'STRING' },
        currency_symbol: { type: 'STRING' },
        guest_mode: { type: 'BOOLEAN' },
        has_pay_button: { type: 'BOOLEAN' },
        cart_total: { type: 'NUMBER' },
      },
    },
  },
  required: ['items'],
};


export function sanitizePageFields(raw) {
  const p = raw || {};
  return {
    region: String(p.region ?? '').trim().slice(0, 60),
    currency_symbol: String(p.currency_symbol ?? '').trim().slice(0, 20),
    guest_mode: p.guest_mode === true,
    has_pay_button: p.has_pay_button === true,
    cart_total: round2(Number(p.cart_total) || 0),
  };
}

export function extractPageFromPayload(rawText) {
  try {
    const parsed = JSON.parse(String(rawText ?? ''));
    return sanitizePageFields(parsed?.page);
  } catch {
    return sanitizePageFields(null);
  }
}

const SAUDI_REGION = /saudi|السعودية|\bsa\b/i;
const SAR_CURRENCY = /sar|﷼|ر\.?س/i;

export function evaluateFinalApproval(page, approvedTotalSar) {
  const reasons = [];
  const safe = sanitizePageFields(page);
  if (!SAUDI_REGION.test(safe.region)) {
    reasons.push('لم يتم التعرف على متجر السعودية في الصورة.');
  }
  if (!SAR_CURRENCY.test(safe.currency_symbol)) {
    reasons.push('عملة الصفحة ليست الريال السعودي.');
  }
  if (safe.guest_mode !== true) {
    reasons.push('السلة ليست في وضع الزائر أو لا يمكن تأكيد ذلك.');
  }
  if (safe.has_pay_button !== true) {
    reasons.push('لم يظهر زر الدفع أو الإجمالي أسفل السلة.');
  }
  const total = round2(Number(safe.cart_total) || 0);
  const approved = round2(Number(approvedTotalSar) || 0);
  if (!(total > 0)) {
    reasons.push('لم يتم قراءة إجمالي السلة.');
  } else if (Math.abs(total - approved) > 0.5) {
    reasons.push(`إجمالي السلة (${total}) لا يطابق مجموع القطع (${approved}).`);
  }
  return {
    pricingStage: reasons.length ? 'needs_review' : 'final_approved',
    rejectionReasons: reasons,
    page: safe,
  };
}


export const LOCKED_SCANNER_MESSAGE =
  'الماسح العائم حصري لمناديب يمن سيلو المعتمدين. واصل طلبك لتنضم للنخبة!';

export const DEFAULT_SYSTEM_LIMITS = Object.freeze({
  guestMaxPer24h: 3,
  guestMaxItems: 10,
  guestMaxTotalSar: 300,
  newCustomerMaxPerDay: 3,
  newCustomerMaxItems: 10,
  newCustomerMaxTotalSar: 300,
  activeCustomerMaxPerDay: 10,
  activeCustomerMaxItems: 25,
  activeCustomerMaxTotalSar: 1000,
  goldenTrialHours: 48,
  goldenTrialMaxUses: 3,
});

export function sanitizeSystemLimits(raw) {
  const r = raw || {};
  const num = (val, fallback, min, max) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    guestMaxPer24h: Math.round(num(r.guestMaxPer24h, DEFAULT_SYSTEM_LIMITS.guestMaxPer24h, 1, 100)),
    guestMaxItems: Math.round(num(r.guestMaxItems, DEFAULT_SYSTEM_LIMITS.guestMaxItems, 1, 100)),
    guestMaxTotalSar: round2(num(r.guestMaxTotalSar, DEFAULT_SYSTEM_LIMITS.guestMaxTotalSar, 50, 50000)),
    newCustomerMaxPerDay: Math.round(num(r.newCustomerMaxPerDay, DEFAULT_SYSTEM_LIMITS.newCustomerMaxPerDay, 1, 100)),
    newCustomerMaxItems: Math.round(num(r.newCustomerMaxItems, DEFAULT_SYSTEM_LIMITS.newCustomerMaxItems, 1, 100)),
    newCustomerMaxTotalSar: round2(num(r.newCustomerMaxTotalSar, DEFAULT_SYSTEM_LIMITS.newCustomerMaxTotalSar, 50, 50000)),
    activeCustomerMaxPerDay: Math.round(num(r.activeCustomerMaxPerDay, DEFAULT_SYSTEM_LIMITS.activeCustomerMaxPerDay, 1, 500)),
    activeCustomerMaxItems: Math.round(num(r.activeCustomerMaxItems, DEFAULT_SYSTEM_LIMITS.activeCustomerMaxItems, 1, 200)),
    activeCustomerMaxTotalSar: round2(num(r.activeCustomerMaxTotalSar, DEFAULT_SYSTEM_LIMITS.activeCustomerMaxTotalSar, 100, 100000)),
    goldenTrialHours: Math.round(num(r.goldenTrialHours, DEFAULT_SYSTEM_LIMITS.goldenTrialHours, 1, 720)),
    goldenTrialMaxUses: Math.round(num(r.goldenTrialMaxUses, DEFAULT_SYSTEM_LIMITS.goldenTrialMaxUses, 1, 20)),
  };
}

const STAFF_ROLES = new Set([
  'admin',
  'manager',
  'owner',
  'cs',
  'support',
  'splitter',
  'divider',
  'couponer',
  'uploader',
]);

export function resolveQuotaTier(userDoc, isGuest = false) {
  if (isGuest || !userDoc) return 'guest';
  const role = String(userDoc.role ?? '').trim().toLowerCase();
  const roles = Array.isArray(userDoc.roles)
    ? userDoc.roles.map((r) => String(r ?? '').trim().toLowerCase())
    : [];
  if (STAFF_ROLES.has(role) || roles.some((r) => STAFF_ROLES.has(r))) {
    return 'staff';
  }
  if (userDoc.customerTier === 'vip_delegate' || userDoc.isScannerUnlocked === true) {
    return 'vip_delegate';
  }
  const purchased = Number(userDoc.totalPurchasedSar) || 0;
  if (userDoc.hasPaidOrder === true || purchased > 0) {
    return 'active_customer';
  }
  return 'new_customer';
}

export function yemenDayKey(nowMs = Date.now()) {
  const yemenMs = nowMs + 3 * 3600 * 1000;
  return new Date(yemenMs).toISOString().slice(0, 10);
}

export function evaluateQuotaRequest({
  tier,
  itemCount,
  webTotalSar,
  quotaDoc = null,
  nowMs = Date.now(),
  limits = DEFAULT_SYSTEM_LIMITS,
}) {
  const cfg = sanitizeSystemLimits(limits);
  if (tier === 'staff' || tier === 'vip_delegate') {
    return {
      allowed: true,
      unlimited: true,
      nextQuotaDoc: null,
    };
  }

  const pieces = Math.max(0, Number(itemCount) || 0);
  const totalSar = round2(Math.max(0, Number(webTotalSar) || 0));

  if (tier === 'guest') {
    if (pieces > cfg.guestMaxItems) {
      return {
        allowed: false,
        status: 429,
        code: 'ITEM_LIMIT_EXCEEDED',
        reason: `الحد الأقصى للقطع لحساب الزائر هو ${cfg.guestMaxItems} قطعة.`,
      };
    }
    if (totalSar > cfg.guestMaxTotalSar + 0.01) {
      return {
        allowed: false,
        status: 429,
        code: 'TOTAL_LIMIT_EXCEEDED',
        reason: `الحد الأقصى للسلة لحساب الزائر هو ${cfg.guestMaxTotalSar} ر.س.`,
      };
    }
    const prevStart = Number(quotaDoc?.windowStartMs) || 0;
    const within24h = prevStart > 0 && nowMs - prevStart < 24 * 3600 * 1000;
    const prevCount = within24h ? Math.max(0, Number(quotaDoc?.count) || 0) : 0;
    if (prevCount >= cfg.guestMaxPer24h) {
      return {
        allowed: false,
        status: 429,
        code: 'DAILY_QUOTA_EXCEEDED',
        reason: `تم بلوغ حد المحاولات للزائر (${cfg.guestMaxPer24h} خلال 24 ساعة).`,
      };
    }
    return {
      allowed: true,
      unlimited: false,
      nextQuotaDoc: {
        tier,
        windowStartMs: within24h ? prevStart : nowMs,
        count: prevCount + 1,
        updatedAtMs: nowMs,
      },
    };
  }

  const maxItems =
    tier === 'active_customer' ? cfg.activeCustomerMaxItems : cfg.newCustomerMaxItems;
  const maxSar =
    tier === 'active_customer' ? cfg.activeCustomerMaxTotalSar : cfg.newCustomerMaxTotalSar;
  const maxPerDay =
    tier === 'active_customer' ? cfg.activeCustomerMaxPerDay : cfg.newCustomerMaxPerDay;
  const label = tier === 'active_customer' ? 'العميل النشط' : 'الحساب الجديد';

  if (pieces > maxItems) {
    return {
      allowed: false,
      status: 429,
      code: 'ITEM_LIMIT_EXCEEDED',
      reason: `الحد الأقصى للقطع في ${label} هو ${maxItems} قطعة — أرسل الطلب لخدمة العملاء.`,
    };
  }
  if (totalSar > maxSar + 0.01) {
    return {
      allowed: false,
      status: 429,
      code: 'TOTAL_LIMIT_EXCEEDED',
      reason: `الحد الأقصى للسلة في ${label} هو ${maxSar} ر.س — أرسل الطلب لخدمة العملاء.`,
    };
  }

  const todayKey = yemenDayKey(nowMs);
  const sameDay = String(quotaDoc?.dayKey ?? '') === todayKey;
  const prevCount = sameDay ? Math.max(0, Number(quotaDoc?.count) || 0) : 0;
  if (prevCount >= maxPerDay) {
    return {
      allowed: false,
      status: 429,
      code: 'DAILY_QUOTA_EXCEEDED',
      reason: `تم بلوغ الحد اليومي في ${label} (${maxPerDay} محاولات يومياً) — أرسل الطلب لخدمة العملاء.`,
    };
  }

  return {
    allowed: true,
    unlimited: false,
    nextQuotaDoc: {
      tier,
      dayKey: todayKey,
      count: prevCount + 1,
      updatedAtMs: nowMs,
    },
  };
}

export function evaluateGoldenTrialWorker({
  tier,
  userDoc,
  nowMs = Date.now(),
  limits = DEFAULT_SYSTEM_LIMITS,
}) {
  const cfg = sanitizeSystemLimits(limits);
  if (tier === 'staff' || tier === 'vip_delegate') {
    return { allowed: true, shouldDecrement: false };
  }
  if (tier === 'guest' || !userDoc) {
    return { allowed: false, reason: LOCKED_SCANNER_MESSAGE };
  }
  const usesLeft = Math.max(0, Math.round(Number(userDoc.goldenTrialUsesLeft) || 0));
  const rawStart = userDoc.trialStartedAt || userDoc.createdAt;
  const startMs =
    typeof rawStart === 'number'
      ? rawStart
      : rawStart
        ? Date.parse(String(rawStart))
        : NaN;
  if (!Number.isFinite(startMs) || usesLeft <= 0) {
    return { allowed: false, reason: LOCKED_SCANNER_MESSAGE };
  }
  const expiresMs = startMs + cfg.goldenTrialHours * 3600 * 1000;
  if (nowMs > expiresMs) {
    return { allowed: false, reason: LOCKED_SCANNER_MESSAGE };
  }
  return {
    allowed: true,
    shouldDecrement: true,
    nextUsesLeft: usesLeft - 1,
  };
}

export const GEMINI_COUPON_EXTRACTION_PROMPT = `أنت مساعد استخراج بيانات كوبونات متجر شي إن (SHEIN).
استخرج من الصورة جميع الكوبونات الظاهرة وأعد النتيجة كمصفوفة JSON فقط (أو كائن يحتوي على حقل coupons) بهذا الشكل الدقيق:
{
  "coupons": [
    {
      "code": "كود الكوبون إن ظهر وإلا اكتب AUTO",
      "discountType": "percent أو fixed",
      "value": 0,
      "minSpendSar": 0,
      "maxDiscountSar": null,
      "notes": "ملاحظات مختصرة عن الشروط أو الفئة"
    }
  ]
}`;

export const GEMINI_COUPON_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    coupons: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          code: { type: 'STRING' },
          discountType: { type: 'STRING' },
          value: { type: 'NUMBER' },
          minSpendSar: { type: 'NUMBER' },
          maxDiscountSar: { type: 'NUMBER', nullable: true },
          notes: { type: 'STRING' },
        },
        required: ['code', 'discountType', 'value', 'minSpendSar'],
      },
    },
  },
  required: ['coupons'],
};

export function parseGeminiCouponsJson(rawText) {
  let cleaned = String(rawText ?? '').trim();
  if (!cleaned) return [];
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const decoded = JSON.parse(cleaned);
    const list = Array.isArray(decoded)
      ? decoded
      : Array.isArray(decoded?.coupons)
        ? decoded.coupons
        : decoded && typeof decoded === 'object'
          ? [decoded]
          : [];
    return list
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => {
        const rawCode = String(entry.code ?? 'AUTO').trim().toUpperCase();
        const discountType =
          String(entry.discountType ?? '').trim().toLowerCase() === 'fixed'
            ? 'fixed'
            : 'percent';
        const rawMax = entry.maxDiscountSar;
        const maxNum =
          rawMax === null || rawMax === undefined || rawMax === ''
            ? null
            : Number(rawMax);
        return {
          code: rawCode || 'AUTO',
          discountType,
          value: round2(Math.max(0, Number(entry.value) || 0)),
          minSpendSar: round2(Math.max(0, Number(entry.minSpendSar) || 0)),
          maxDiscountSar:
            maxNum !== null && Number.isFinite(maxNum) && maxNum > 0
              ? round2(maxNum)
              : null,
          notes: String(entry.notes ?? '').trim().slice(0, 300),
        };
      });
  } catch {
    return [];
  }
}
