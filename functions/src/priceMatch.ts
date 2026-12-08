import * as crypto from "crypto";
import * as admin from "firebase-admin";
import { FieldValue, Firestore } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { GoogleGenAI, Type } from "@google/genai";

export const GEMINI_MODEL = "gemini-3.5-flash-lite";
export const geminiApiKey = defineSecret("GEMINI_API_KEY");

const REGION = "europe-west1";
const PRICE_MATCH_AUDITS = "price_match_audits";
const MIN_MATCH_SCORE = 0.30;
const MIN_CANDIDATE_MARGIN = 0.05;
const MAX_SCREENSHOTS = 5;
const MAX_ITEMS = 120;

export interface CartMatchInputItem {
  lineId: string;
  goodsId: string;
  title: string;
  webPrice: number;
  qty: number;
  sku?: string;
  variant?: string;
}

export interface ExtractedScreenshotItem {
  title: string;
  final_price: number;
  struck_price: number;
  variant: string;
}

export type MatchResolutionStatus = "matched" | "pending_confirmation";

export type MatchDecisionCode =
  | "accepted"
  | "accepted_higher_within_5pct"
  | "needs_confirmation_over_5pct"
  | "rejected_discount_over_50"
  | "rejected_below_half_web"
  | "rejected_above_150_web"
  | "rejected_invalid_price"
  | "ambiguous"
  | "unmatched";

export interface SimilarityBreakdown {
  score: number;
  trigramCosine: number;
  wordJaccard: number;
  sequenceRatio: number;
}

export interface ItemMatchEvaluation {
  lineId: string;
  goodsId: string;
  webTitle: string;
  web_price: number;
  qty: number;
  matchedTitle: string;
  matchedVariant: string;
  extractedFinalPrice: number;
  extractedStruckPrice: number;
  approvedPrice: number;
  similarityScore: number;
  secondBestScore: number;
  candidateMargin: number;
  trigramCosine: number;
  wordJaccard: number;
  sequenceRatio: number;
  status: MatchResolutionStatus;
  decision: MatchDecisionCode;
  reason: string;
  note: string;
}

export interface PriceMatchPipelineOutput {
  results: ItemMatchEvaluation[];
  matchedCount: number;
  pendingCount: number;
  webTotalSar: number;
  approvedTotalSar: number;
  review_required: boolean;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * تطبيع عربي قياسي لرفع دقة مطابقة عناوين شي إن بين الويب والتطبيق:
 * - إزالة التشكيل والتطويل
 * - توحيد أ/إ/آ/ٱ -> ا
 * - توحيد ى -> ي
 * - توحيد ة -> ه
 * - تحويل الأرقام العربية/الفارسية إلى لاتينية
 * - حذف علامات الترقيم وتوحيد المسافات
 */
export function normalizeArabicText(raw: string): string {
  if (!raw) return "";
  let s = raw
    // إزالة التشكيل والمدّة والرموز التشكيلية
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    // توحيد الهمزات والألف
    .replace(/[أإآٱ]/g, "ا")
    // توحيد الألف المقصورة
    .replace(/ى/g, "ي")
    // توحيد التاء المربوطة
    .replace(/ة/g, "ه");

  // تحويل الأرقام العربية الهندية والفارسية إلى لاتينية
  s = s.replace(/[\u0660-\u0669]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660),
  );
  s = s.replace(/[\u06F0-\u06F9]/g, (d) =>
    String(d.charCodeAt(0) - 0x06f0),
  );

  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildCharTrigrams(norm: string): Map<string, number> {
  const freq = new Map<string, number>();
  if (!norm) return freq;
  if (norm.length < 3) {
    freq.set(norm, 1);
    return freq;
  }
  for (let i = 0; i <= norm.length - 3; i++) {
    const g = norm.slice(i, i + 3);
    freq.set(g, (freq.get(g) ?? 0) + 1);
  }
  return freq;
}

export function charTrigramCosine(normA: string, normB: string): number {
  if (!normA || !normB) return 0;
  const mapA = buildCharTrigrams(normA);
  const mapB = buildCharTrigrams(normB);
  if (mapA.size === 0 || mapB.size === 0) return 0;

  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (const [gram, countA] of mapA.entries()) {
    magA += countA * countA;
    const countB = mapB.get(gram);
    if (countB !== undefined) {
      dot += countA * countB;
    }
  }
  for (const countB of mapB.values()) {
    magB += countB * countB;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

export function wordJaccard(normA: string, normB: string): number {
  if (!normA || !normB) return 0;
  const setA = new Set(normA.split(" ").filter(Boolean));
  const setB = new Set(normB.split(" ").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Ratcliff-Obershelp sequence ratio (مكافئ difflib.SequenceMatcher.ratio()).
 */
export function sequenceRatio(normA: string, normB: string): number {
  const lenA = normA.length;
  const lenB = normB.length;
  if (lenA === 0 && lenB === 0) return 1;
  if (lenA === 0 || lenB === 0) return 0;
  if (normA === normB) return 1;

  function countMatches(
    aStart: number,
    aEnd: number,
    bStart: number,
    bEnd: number,
  ): number {
    let bestLen = 0;
    let bestA = aStart;
    let bestB = bStart;

    let prev = new Int32Array(bEnd - bStart + 1);
    let curr = new Int32Array(bEnd - bStart + 1);

    for (let i = aStart; i < aEnd; i++) {
      curr.fill(0);
      const chA = normA.charCodeAt(i);
      for (let j = bStart; j < bEnd; j++) {
        if (chA === normB.charCodeAt(j)) {
          const k = j - bStart;
          const run = prev[k] + 1;
          curr[k + 1] = run;
          if (run > bestLen) {
            bestLen = run;
            bestA = i - run + 1;
            bestB = j - run + 1;
          }
        }
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }

    if (bestLen === 0) return 0;
    let total = bestLen;
    if (bestA > aStart && bestB > bStart) {
      total += countMatches(aStart, bestA, bStart, bestB);
    }
    if (bestA + bestLen < aEnd && bestB + bestLen < bEnd) {
      total += countMatches(bestA + bestLen, aEnd, bestB + bestLen, bEnd);
    }
    return total;
  }

  const matched = countMatches(0, lenA, 0, lenB);
  return (2 * matched) / (lenA + lenB);
}

/**
 * درجة التشابه =
 * 0.55 × تشابه مقاطع الحروف الثلاثية (cosine على char 3-grams)
 * + 0.30 × تشابه الكلمات (Jaccard)
 * + 0.15 × نسبة التسلسل (Sequence ratio)
 */
export function computeTitleSimilarity(
  rawA: string,
  rawB: string,
): SimilarityBreakdown {
  const normA = normalizeArabicText(rawA);
  const normB = normalizeArabicText(rawB);
  const trigramCosine = charTrigramCosine(normA, normB);
  const jaccard = wordJaccard(normA, normB);
  const seq = sequenceRatio(normA, normB);
  const score = Math.max(
    0,
    Math.min(1, 0.55 * trigramCosine + 0.30 * jaccard + 0.15 * seq),
  );
  return {
    score,
    trigramCosine,
    wordJaccard: jaccard,
    sequenceRatio: seq,
  };
}

export interface GuardrailDecision {
  status: MatchResolutionStatus;
  decision: MatchDecisionCode;
  approvedPrice: number;
  reason: string;
  note: string;
}

/**
 * قواعد السلامة المفروضة على الخادم فقط:
 * 1. خصم يتجاوز 50% مقابل السعر المشطوب في الصورة: ارفض السعر.
 * 2. سعر التطبيق أقل من نصف سعر الويب: ارفض (احتمال صورة معدلة).
 * 3. سعر التطبيق أعلى من مرة ونصف سعر الويب: ارفض (مطابقة خاطئة).
 * 4. سعر التطبيق أعلى من سعر الويب بنسبة تصل إلى 5%: اقبل وسجّل ملاحظة.
 * 5. أعلى من +5% وحتى 1.5x: بانتظار تأكيد العميل دون إيقاف الطلب.
 */
export function evaluateGuardrails(params: {
  webPrice: number;
  finalPrice: number;
  struckPrice: number;
}): GuardrailDecision {
  const webPrice = round2(params.webPrice);
  const finalPrice = round2(params.finalPrice);
  const struckPrice = round2(Math.max(0, params.struckPrice));

  if (!Number.isFinite(finalPrice) || finalPrice <= 0) {
    return {
      status: "pending_confirmation",
      decision: "rejected_invalid_price",
      approvedPrice: webPrice,
      reason: "السعر النهائي غير ظاهر بوضوح في الصورة",
      note: "",
    };
  }

  if (struckPrice > finalPrice && (struckPrice - finalPrice) / struckPrice > 0.50) {
    return {
      status: "pending_confirmation",
      decision: "rejected_discount_over_50",
      approvedPrice: webPrice,
      reason: "خصم يتجاوز 50% مقابل السعر المشطوب في الصورة",
      note: "",
    };
  }

  if (finalPrice < webPrice * 0.50) {
    return {
      status: "pending_confirmation",
      decision: "rejected_below_half_web",
      approvedPrice: webPrice,
      reason: "سعر التطبيق أقل من نصف سعر الويب (احتمال صورة معدلة)",
      note: "",
    };
  }

  if (finalPrice > webPrice * 1.50) {
    return {
      status: "pending_confirmation",
      decision: "rejected_above_150_web",
      approvedPrice: webPrice,
      reason: "سعر التطبيق أعلى من مرة ونصف سعر الويب (مطابقة خاطئة)",
      note: "",
    };
  }

  if (finalPrice > webPrice && finalPrice <= webPrice * 1.05) {
    return {
      status: "matched",
      decision: "accepted_higher_within_5pct",
      approvedPrice: finalPrice,
      reason: "",
      note: "سعر التطبيق أعلى من سعر الويب بنسبة تصل إلى 5%",
    };
  }

  if (finalPrice > webPrice * 1.05) {
    return {
      status: "pending_confirmation",
      decision: "needs_confirmation_over_5pct",
      approvedPrice: webPrice,
      reason: "سعر التطبيق أعلى من سعر الويب بأكثر من 5% — بانتظار التأكيد",
      note: "تم الإبقاء على سعر الويب مؤقتاً لحين تأكيد العميل",
    };
  }

  return {
    status: "matched",
    decision: "accepted",
    approvedPrice: finalPrice,
    reason: "",
    note: "",
  };
}

/**
 * طبقة المطابقة الجشعة على الخادم:
 * - ترتيب جميع الأزواج (منتج مستورد × سطر صورة) تنازلياً
 * - استهلاك كل سطر صورة مرة واحدة فقط
 * - قبول المطابقة إذا score >= 0.30 والفرق عن ثاني أفضل مرشح >= 0.05
 * - عند الالتباس أو غياب المطابقة: الإبقاء على web_price مع status = pending_confirmation دون إيقاف الطلب
 */
export function runPriceMatchPipeline(
  webItems: CartMatchInputItem[],
  extractedItems: ExtractedScreenshotItem[],
): PriceMatchPipelineOutput {
  const numWeb = webItems.length;
  const numOcr = extractedItems.length;

  const matrix: SimilarityBreakdown[][] = Array.from(
    { length: numWeb },
    (_, w) =>
      Array.from({ length: numOcr }, (_, o) =>
        computeTitleSimilarity(webItems[w].title, extractedItems[o].title),
      ),
  );

  interface PairEntry {
    w: number;
    o: number;
    sim: SimilarityBreakdown;
  }

  const pairs: PairEntry[] = [];
  for (let w = 0; w < numWeb; w++) {
    for (let o = 0; o < numOcr; o++) {
      pairs.push({ w, o, sim: matrix[w][o] });
    }
  }

  pairs.sort((a, b) => {
    if (b.sim.score !== a.sim.score) return b.sim.score - a.sim.score;
    if (a.w !== b.w) return a.w - b.w;
    return a.o - b.o;
  });

  const consumedWeb = new Set<number>();
  const consumedOcr = new Set<number>();
  const evaluations = new Map<number, ItemMatchEvaluation>();

  for (const pair of pairs) {
    const { w, o, sim } = pair;
    if (consumedWeb.has(w) || consumedOcr.has(o)) continue;
    if (sim.score < MIN_MATCH_SCORE) break;

    let secondBestOcr = 0;
    for (let o2 = 0; o2 < numOcr; o2++) {
      if (o2 === o || consumedOcr.has(o2)) continue;
      if (matrix[w][o2].score > secondBestOcr) {
        secondBestOcr = matrix[w][o2].score;
      }
    }

    let secondBestWeb = 0;
    for (let w2 = 0; w2 < numWeb; w2++) {
      if (w2 === w || consumedWeb.has(w2)) continue;
      if (matrix[w2][o].score > secondBestWeb) {
        secondBestWeb = matrix[w2][o].score;
      }
    }

    const secondBest = Math.max(secondBestOcr, secondBestWeb);
    const margin = sim.score - secondBest;
    const webItem = webItems[w];
    const webPrice = round2(webItem.webPrice);
    const ocrItem = extractedItems[o];

    if (margin < MIN_CANDIDATE_MARGIN) {
      consumedWeb.add(w);
      evaluations.set(w, {
        lineId: webItem.lineId,
        goodsId: webItem.goodsId,
        webTitle: webItem.title,
        web_price: webPrice,
        qty: webItem.qty,
        matchedTitle: ocrItem.title,
        matchedVariant: ocrItem.variant,
        extractedFinalPrice: round2(ocrItem.final_price),
        extractedStruckPrice: round2(ocrItem.struck_price),
        approvedPrice: webPrice,
        similarityScore: Number(sim.score.toFixed(4)),
        secondBestScore: Number(secondBest.toFixed(4)),
        candidateMargin: Number(margin.toFixed(4)),
        trigramCosine: Number(sim.trigramCosine.toFixed(4)),
        wordJaccard: Number(sim.wordJaccard.toFixed(4)),
        sequenceRatio: Number(sim.sequenceRatio.toFixed(4)),
        status: "pending_confirmation",
        decision: "ambiguous",
        reason: "تطابق ملتبس بين أكثر من مرشح — يرجى تأكيد السعر بضغطة",
        note: "",
      });
      continue;
    }

    consumedWeb.add(w);
    consumedOcr.add(o);

    const guardrail = evaluateGuardrails({
      webPrice,
      finalPrice: ocrItem.final_price,
      struckPrice: ocrItem.struck_price,
    });

    evaluations.set(w, {
      lineId: webItem.lineId,
      goodsId: webItem.goodsId,
      webTitle: webItem.title,
      web_price: webPrice,
      qty: webItem.qty,
      matchedTitle: ocrItem.title,
      matchedVariant: ocrItem.variant,
      extractedFinalPrice: round2(ocrItem.final_price),
      extractedStruckPrice: round2(ocrItem.struck_price),
      approvedPrice: guardrail.approvedPrice,
      similarityScore: Number(sim.score.toFixed(4)),
      secondBestScore: Number(secondBest.toFixed(4)),
      candidateMargin: Number(margin.toFixed(4)),
      trigramCosine: Number(sim.trigramCosine.toFixed(4)),
      wordJaccard: Number(sim.wordJaccard.toFixed(4)),
      sequenceRatio: Number(sim.sequenceRatio.toFixed(4)),
      status: guardrail.status,
      decision: guardrail.decision,
      reason: guardrail.reason,
      note: guardrail.note,
    });
  }

  const results: ItemMatchEvaluation[] = [];
  for (let w = 0; w < numWeb; w++) {
    const existing = evaluations.get(w);
    if (existing) {
      results.push(existing);
      continue;
    }

    let topOcrScore = 0;
    let topOcrTitle = "";
    for (let o = 0; o < numOcr; o++) {
      if (matrix[w][o].score > topOcrScore) {
        topOcrScore = matrix[w][o].score;
        topOcrTitle = extractedItems[o].title;
      }
    }

    const webItem = webItems[w];
    const webPrice = round2(webItem.webPrice);
    results.push({
      lineId: webItem.lineId,
      goodsId: webItem.goodsId,
      webTitle: webItem.title,
      web_price: webPrice,
      qty: webItem.qty,
      matchedTitle: topOcrTitle,
      matchedVariant: "",
      extractedFinalPrice: 0,
      extractedStruckPrice: 0,
      approvedPrice: webPrice,
      similarityScore: Number(topOcrScore.toFixed(4)),
      secondBestScore: 0,
      candidateMargin: 0,
      trigramCosine: 0,
      wordJaccard: 0,
      sequenceRatio: 0,
      status: "pending_confirmation",
      decision: "unmatched",
      reason: "لم يتم العثور على مطابقة كافية في لقطات الشاشة",
      note: "",
    });
  }

  let matchedCount = 0;
  let pendingCount = 0;
  let webTotalSar = 0;
  let approvedTotalSar = 0;

  for (const r of results) {
    const q = Math.max(1, r.qty);
    webTotalSar += r.web_price * q;
    approvedTotalSar += r.approvedPrice * q;
    if (r.status === "matched") {
      matchedCount++;
    } else {
      pendingCount++;
    }
  }

  return {
    results,
    matchedCount,
    pendingCount,
    webTotalSar: round2(webTotalSar),
    approvedTotalSar: round2(approvedTotalSar),
    review_required: matchedCount > 0 || results.length > 0,
  };
}

function db(): Firestore {
  return admin.firestore();
}

function inferMimeType(path: string, bytes: Buffer): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

function parseGeminiItemsJson(rawText: string): ExtractedScreenshotItem[] {
  let cleaned = (rawText ?? "").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
  }
  if (!cleaned) return [];
  const parsed = JSON.parse(cleaned) as { items?: unknown };
  const rawList = Array.isArray(parsed?.items) ? parsed.items : [];
  const out: ExtractedScreenshotItem[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const title = String(obj.title ?? "").trim();
    const finalPrice = Number(obj.final_price ?? 0);
    const struckPrice = Number(obj.struck_price ?? 0);
    const variant = String(obj.variant ?? "").trim();
    if (!title) continue;
    out.push({
      title: title.slice(0, 300),
      final_price: Number.isFinite(finalPrice) && finalPrice > 0 ? round2(finalPrice) : 0,
      struck_price: Number.isFinite(struckPrice) && struckPrice > 0 ? round2(struckPrice) : 0,
      variant: variant.slice(0, 120),
    });
  }
  return out;
}

export const matchSheinAppPrices = onCall(
  {
    region: REGION,
    enforceAppCheck: false,
    cors: true,
    secrets: [geminiApiKey],
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "يجب تسجيل الدخول لإجراء مطابقة أسعار التطبيق");
    }

    const payload = (request.data ?? {}) as Record<string, unknown>;
    const rawPaths = payload.storagePaths;
    const rawItems = payload.items;

    if (!Array.isArray(rawPaths) || rawPaths.length < 1 || rawPaths.length > MAX_SCREENSHOTS) {
      throw new HttpsError("invalid-argument", "يرجى إرفاق من 1 إلى 5 لقطات شاشة");
    }
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
      throw new HttpsError("invalid-argument", "قائمة منتجات السلة غير صالحة");
    }

    const expectedPrefix = `shein_price_matches/${uid}/`;
    const storagePaths: string[] = [];
    for (const p of rawPaths) {
      const pathStr = String(p ?? "").trim();
      if (
        !pathStr.startsWith(expectedPrefix) ||
        pathStr.includes("..") ||
        pathStr.length > 300
      ) {
        throw new HttpsError("permission-denied", "مسار صورة غير مصرح به");
      }
      storagePaths.push(pathStr);
    }

    const cartItems: CartMatchInputItem[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const lineId = String(obj.lineId ?? "").trim().slice(0, 120);
      const goodsId = String(obj.goodsId ?? "").trim().slice(0, 40);
      const title = String(obj.title ?? "").trim().slice(0, 300);
      const webPrice = Number(obj.webPrice ?? obj.web_price ?? 0);
      const qtyRaw = Number(obj.qty ?? 1);
      const qty = Math.max(1, Math.min(99, Math.floor(qtyRaw) || 1));
      if (!lineId || !title || !Number.isFinite(webPrice) || webPrice <= 0) {
        throw new HttpsError("invalid-argument", "بيانات أحد منتجات السلة ناقصة أو غير صالحة");
      }
      cartItems.push({
        lineId,
        goodsId,
        title,
        webPrice: round2(webPrice),
        qty,
        sku: String(obj.sku ?? "").trim().slice(0, 80),
        variant: String(obj.variant ?? "").trim().slice(0, 120),
      });
    }

    const bucket = admin.storage().bucket();
    const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];

    for (const path of storagePaths) {
      const file = bucket.file(path);
      const [exists] = await file.exists();
      if (!exists) {
        throw new HttpsError("not-found", "تعذر العثور على إحدى لقطات الشاشة المرفوعة");
      }
      const [bytes] = await file.download();
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) {
        throw new HttpsError("invalid-argument", "حجم لقطة الشاشة غير صالح");
      }
      imageParts.push({
        inlineData: {
          mimeType: inferMimeType(path, bytes),
          data: bytes.toString("base64"),
        },
      });
    }

    const apiKey = geminiApiKey.value() || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new HttpsError("failed-precondition", "مفتاح تحليل الصور غير مهيأ على الخادم");
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const systemInstruction = [
      "أنت محلل فواتير ولقطات سلة التسوق من تطبيق SHEIN.",
      "المطلوب استخراج منتجات السلة الظاهرة في لقطات الشاشة بصيغة JSON فقط بهذا الشكل الدقيق:",
      '{"items":[{"title":"...","final_price":0,"struck_price":0,"variant":"..."}]}',
      "القواعد الإلزامية:",
      "1) العملة هي الريال السعودي (SAR).",
      "2) استخرج السعر النهائي فقط لكل منتج في الحقل final_price وتجاهل السعر المشطوب (ضعه في struck_price أو 0 إن لم يظهر).",
      "3) تجاهل رسوم الشحن والكوبونات العامة وإجمالي الطلب ونقاط المكافآت وقسم التوصيات (قد يعجبك أيضاً).",
      "4) لا تخمّن أي سعر غير ظاهر بوضوح في الصورة (اترك final_price = 0 إذا كان السعر غير ظاهر).",
      "5) إذا تكرر نفس المنتج جزئياً بين لقطتي تمرير متتاليتين، أخرجه مرة واحدة فقط بالسعر الواضح.",
    ].join("\n");

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        {
          role: "user",
          parts: [
            ...imageParts,
            {
              text: "استخرج جميع منتجات سلة تطبيق SHEIN من الصور وأعد JSON فقط بالمفاتيح المطلوبة.",
            },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  final_price: { type: Type.NUMBER },
                  struck_price: { type: Type.NUMBER },
                  variant: { type: Type.STRING },
                },
                required: ["title", "final_price", "struck_price", "variant"],
              },
            },
          },
          required: ["items"],
        },
      },
    });

    let extractedItems: ExtractedScreenshotItem[] = [];
    try {
      extractedItems = parseGeminiItemsJson(response.text ?? "{}");
    } catch {
      throw new HttpsError("internal", "تعذر قراءة مخرجات التحليل من الخادم، يرجى المحاولة مجدداً");
    }

    const pipeline = runPriceMatchPipeline(cartItems, extractedItems);
    const auditId = `pm_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    await db()
      .collection(PRICE_MATCH_AUDITS)
      .doc(auditId)
      .set({
        auditId,
        userId: uid,
        storagePaths,
        model: GEMINI_MODEL,
        extractedItems,
        results: pipeline.results,
        matchedCount: pipeline.matchedCount,
        pendingCount: pipeline.pendingCount,
        webTotalSar: pipeline.webTotalSar,
        approvedTotalSar: pipeline.approvedTotalSar,
        review_required: pipeline.review_required,
        createdAt: FieldValue.serverTimestamp(),
      });

    return {
      auditId,
      model: GEMINI_MODEL,
      review_required: pipeline.review_required,
      extractedItems,
      results: pipeline.results,
      matchedCount: pipeline.matchedCount,
      pendingCount: pipeline.pendingCount,
      webTotalSar: pipeline.webTotalSar,
      approvedTotalSar: pipeline.approvedTotalSar,
    };
  },
);

import { onDocumentCreated } from "firebase-functions/v2/firestore";

/**
 * ربط سجل تدقيق مطابقة الأسعار برقم الطلب تلقائياً عند إنشاء الطلب في Firestore.
 */
export const onOrderCreatedLinkPriceMatchAudit = onDocumentCreated(
  { document: "orders/{orderId}", region: REGION },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as Record<string, unknown> | undefined;
    if (!data) return;
    const auditId = String(data.price_match_audit_id ?? "").trim();
    const orderUid = String(data.userId ?? "").trim();
    if (!auditId || !orderUid) return;

    try {
      const auditRef = db().collection(PRICE_MATCH_AUDITS).doc(auditId);
      const auditSnap = await auditRef.get();
      if (!auditSnap.exists) return;
      const auditData = auditSnap.data() as Record<string, unknown> | undefined;
      if (String(auditData?.userId ?? "").trim() !== orderUid) return;

      await auditRef.set(
        {
          orderId: event.params.orderId,
          orderNo: String(data.orderNo ?? ""),
          orderStatus: String(data.status ?? ""),
          review_required: true,
          linkedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    } catch (_) {
      // لا يُفشل إنشاء الطلب بسبب ربط التدقيق
    }
  },
);
