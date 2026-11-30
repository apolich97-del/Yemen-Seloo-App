import { ORDER_STATUS_META, accountsForCurrency, formatMoney } from '../config/selooConfig';
import type {
  AiSuggestedFaq,
  AppCurrency,
  AppSettings,
  GuideFaqItem,
  Order,
  SupportMessage,
  SupportQueryLog,
} from '../types/seloo';

export interface SupportChatResponse {
  ok: boolean;
  replyAr?: string;
  needsHuman?: boolean;
  suggestedOrderNo?: string;
  handoffSummaryAr?: string;
  error?: string;
}

export interface AnalyzeSupportFaqResponse {
  ok: boolean;
  overallTrendAr?: string;
  clusters?: AiSuggestedFaq[];
  error?: string;
}

import { CUSTOMER_GUIDE_FAQS } from '../data/supportGuide';

function normalizeAr(s: string): string {
  return s
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildLocalSmartSupportReply(params: {
  message: string;
  orders: Order[];
  focusedOrderNo?: string | null;
  settings: AppSettings;
  customFaqs?: GuideFaqItem[];
}): SupportChatResponse {
  const q = normalizeAr(params.message);
  const allFaqs = [...(params.customFaqs || []), ...CUSTOMER_GUIDE_FAQS];

  // Explicit human handoff triggers (never match "أين طلبي" / "تتبع شحنتي")
  const explicitHuman = [
    'موظف',
    'بشري',
    'تحدث مع الدعم',
    'خدمه عملاء',
    'تلف',
    'تالف',
    'مختلف',
    'ناقص',
    'شكوي',
    'تغيير العنوان',
    'الغاء الطلب',
  ].some((k) => q.includes(normalizeAr(k)));

  // Find target order (explicit orderNo in message, focusedOrderNo, or latest order)
  const orderNoMatch = params.message.match(/YS-\d+/i);
  const targetOrder =
    (orderNoMatch
      ? params.orders.find((o) => o.orderNo.toUpperCase() === orderNoMatch[0].toUpperCase())
      : null) ||
    (params.focusedOrderNo
      ? params.orders.find((o) => o.orderNo === params.focusedOrderNo)
      : null) ||
    params.orders[0] ||
    null;

  const isOrderQuery = [
    'اين طلب',
    'وين طلب',
    'تتبع',
    'شحنتي',
    'حاله الطلب',
    'حالة الطلب',
    'طلبي',
    'الطلب',
    'المتبقي',
    'المدفوع',
    'وصل',
    'متي يوصل',
    'متي يصل',
  ].some((k) => q.includes(normalizeAr(k)));

  if (isOrderQuery && !explicitHuman) {
    if (!targetOrder) {
      return {
        ok: true,
        needsHuman: false,
        suggestedOrderNo: '',
        handoffSummaryAr: '',
        replyAr:
          'لا توجد طلبات مسجلة في حسابك حالياً.\nيمكنك إضافة المنتجات من المتجر أو استيراد رابط سلة SHEIN وإتمام الطلب من تبويب السلة.',
      };
    }

    const statusLabel = ORDER_STATUS_META[targetOrder.status].labelAr;
    const planLabel =
      targetOrder.paymentPlan === 'half_deferred' ? 'طلب آجل (50%)' : 'دفع كامل 100%';
    const lines = [
      `📦 حالة طلبك ${targetOrder.orderNo}:`,
      `• الحالة الحالية: ${statusLabel}`,
      `• خطة السداد: ${planLabel}`,
      `• الإجمالي: ${formatMoney(targetOrder.totalLocal, targetOrder.currency)}`,
      `• المدفوع المؤكد: ${formatMoney(targetOrder.paidTotalLocal, targetOrder.currency)}`,
    ];
    if (targetOrder.remainingLocal > 0) {
      lines.push(`• المتبقي للسداد: ${formatMoney(targetOrder.remainingLocal, targetOrder.currency)}`);
    }
    if (targetOrder.trackingNo) {
      lines.push(`• رقم التتبع: ${targetOrder.trackingNo}`);
    }
    if (targetOrder.courierName) {
      lines.push(`• شركة الشحن / المندوب: ${targetOrder.courierName}`);
    }
    lines.push(
      `• مدة الوصول المتوقعة: من ${targetOrder.deliveryMinDays || params.settings.deliveryMinDays} إلى ${targetOrder.deliveryMaxDays || params.settings.deliveryMaxDays} يوماً من تأكيد الدفع.`,
    );
    return {
      ok: true,
      needsHuman: false,
      suggestedOrderNo: targetOrder.orderNo,
      handoffSummaryAr: '',
      replyAr: lines.join('\n'),
    };
  }

  // Score FAQ entries
  const qTokens = q.split(' ').filter((w) => w.length >= 2);
  let bestFaq: GuideFaqItem | null = null;
  let bestScore = 0;
  for (const faq of allFaqs) {
    const hay = normalizeAr(
      `${faq.questionAr} ${faq.answerAr} ${(faq.keywordsAr || []).join(' ')}`,
    );
    let score = 0;
    for (const tk of qTokens) {
      if (hay.includes(tk)) score += normalizeAr(faq.questionAr).includes(tk) ? 3 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestFaq = faq;
    }
  }

  if (bestFaq && bestScore >= 2 && !explicitHuman) {
    const steps = bestFaq.stepsAr?.length
      ? `\n\nالخطوات:\n${bestFaq.stepsAr.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : '';
    return {
      ok: true,
      needsHuman: false,
      suggestedOrderNo: targetOrder?.orderNo || '',
      handoffSummaryAr: '',
      replyAr: `${bestFaq.answerAr}${steps}`,
    };
  }

  if (explicitHuman) {
    return {
      ok: true,
      needsHuman: true,
      suggestedOrderNo: targetOrder?.orderNo || '',
      handoffSummaryAr: `طلب العميل مساعدة مباشرة بخصوص: ${params.message.slice(0, 120)}`,
      replyAr: 'تم استلام طلبك وسيتم تحويلك فوراً إلى موظف خدمة عملاء يمن سيلو للمتابعة معك.',
    };
  }

  return {
    ok: true,
    needsHuman: false,
    suggestedOrderNo: targetOrder?.orderNo || '',
    handoffSummaryAr: '',
    replyAr:
      'أهلاً بك في خدمة عملاء يمن سيلو! يمكنك الاستفسار عن:\n• حالة طلبك أو رقم التتبع (اكتب «أين طلبي»)\n• نظام الطلب الآجل 50% والمتبقي\n• رفع إيصالات السداد أو استرداد المبالغ\n• أو الضغط على «تحويل لموظف حي» للتحدث مباشرة مع فريقنا.',
  };
}

export async function askSupportAi(params: {
  message: string;
  history: SupportMessage[];
  customerName: string;
  currency: AppCurrency;
  settings: AppSettings;
  orders: Order[];
  focusedOrderNo?: string | null;
  customFaqs?: GuideFaqItem[];
}): Promise<SupportChatResponse> {
  const {
    message,
    history,
    customerName,
    currency,
    settings,
    orders,
    focusedOrderNo,
    customFaqs,
  } = params;

  const compactOrders = orders.slice(0, 12).map((o) => ({
    orderNo: o.orderNo,
    status: o.status,
    statusLabelAr: ORDER_STATUS_META[o.status].labelAr,
    paymentPlan: o.paymentPlan === 'half_deferred' ? 'آجل 50%' : 'دفع كامل',
    currency: o.currency,
    totalFormatted: formatMoney(o.totalLocal, o.currency),
    paidFormatted: formatMoney(o.paidTotalLocal, o.currency),
    remainingFormatted: formatMoney(o.remainingLocal, o.currency),
    trackingNo: o.trackingNo || null,
    courierName: o.courierName || null,
    deliveryEstimateDays: `${o.deliveryMinDays}-${o.deliveryMaxDays} يوماً`,
    itemsCount: o.items.reduce((s, i) => s + i.qty, 0),
    itemsSample: o.items.slice(0, 4).map((i) => `${i.title} (×${i.qty})`),
    receiptsCount: o.receipts.length,
    latestReceiptStatus: o.receipts[0]?.status ?? null,
    createdAt: o.createdAt.slice(0, 10),
  }));

  const compactAccounts = accountsForCurrency(currency).map((a) => ({
    titleAr: a.titleAr,
    numbers: a.numbers,
    regionAr: a.regionAr,
    noteAr: a.noteAr,
  }));

  const compactSettings = {
    rateNorth: settings.rateNorth,
    rateSouth: settings.rateSouth,
    freeShippingThresholdSar: settings.freeShippingThresholdSar,
    deferredEnabled: settings.deferredEnabled,
    deferredThresholdSar: settings.deferredThresholdSar,
    deferredUpfrontPercent: settings.deferredUpfrontPercent,
    deliveryDays: `${settings.deliveryMinDays}-${settings.deliveryMaxDays}`,
    supportPhone: settings.supportPhone,
    supportWhatsApp: settings.supportWhatsApp,
  };

  try {
    const res = await fetch('/api/support-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history: history.map((m) => ({
          sender: m.sender,
          senderName: m.senderName,
          text: m.text,
        })),
        customerName,
        currency,
        settings: compactSettings,
        orders: compactOrders,
        focusedOrderNo: focusedOrderNo || null,
        paymentAccounts: compactAccounts,
        customFaqs: (customFaqs || []).map((f) => ({
          questionAr: f.questionAr,
          answerAr: f.answerAr,
          stepsAr: f.stepsAr || [],
        })),
      }),
    });

    const data = (await res.json()) as SupportChatResponse;
    if (!res.ok || !data.ok) {
      return buildLocalSmartSupportReply({
        message,
        orders,
        focusedOrderNo,
        settings,
        customFaqs,
      });
    }
    return data;
  } catch {
    return buildLocalSmartSupportReply({
      message,
      orders,
      focusedOrderNo,
      settings,
      customFaqs,
    });
  }
}

export async function analyzeCustomerFaqPatterns(params: {
  queryLogs: SupportQueryLog[];
  existingQuestions: string[];
  settings: AppSettings;
}): Promise<AnalyzeSupportFaqResponse> {
  try {
    const res = await fetch('/api/analyze-support-faq', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerQueries: params.queryLogs.map((q) => ({
          text: q.text,
          source: q.source,
          createdAt: q.createdAt,
        })),
        existingQuestions: params.existingQuestions,
        settings: {
          deferredThresholdSar: params.settings.deferredThresholdSar,
          deferredUpfrontPercent: params.settings.deferredUpfrontPercent,
          freeShippingThresholdSar: params.settings.freeShippingThresholdSar,
          deliveryDays: `${params.settings.deliveryMinDays}-${params.settings.deliveryMaxDays}`,
        },
      }),
    });

    const data = (await res.json()) as {
      ok: boolean;
      overallTrendAr?: string;
      clusters?: Array<
        Omit<AiSuggestedFaq, 'status' | 'analyzedAt'>
      >;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || 'تعذر تحليل أنماط أسئلة العملاء حالياً.',
      };
    }

    const now = new Date().toISOString();
    const clusters: AiSuggestedFaq[] = (data.clusters || []).map((c) => ({
      ...c,
      status: 'suggested',
      analyzedAt: now,
    }));

    return {
      ok: true,
      overallTrendAr: data.overallTrendAr || '',
      clusters,
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخادم التحليل الذكي.',
    };
  }
}

