import { generateSecureTrackingToken } from '../../services/shippingEnrichment.ts';

export type CustomerCurrencyKey = 'YER_S' | 'YER_N' | 'SAR';

export const PRICE_MATCH_WORKER_URL = 'https://yemen-seloo-price-match.yemen-seloo.workers.dev';

export interface CustomerCartItem {
  lineId: string;
  goodsId: string;
  title: string;
  variant: string;
  color: string;
  size: string;
  qty: number;
  unitPriceSar: number;
  imageUrl: string;
  productUrl: string;
  catalogId?: string;
  marketerUid?: string;
  nonRefundable?: boolean;
  nonRefundableReason?: string;
  priceMatchStatus?: string;
  webPriceSar?: number;
  source: 'catalog' | 'local_inventory' | 'shein';
}

export interface CurrencyRatesConfig {
  southRate: number;
  northRate: number;
}

export const DEFAULT_RATES: CurrencyRatesConfig = {
  southRate: 413,
  northRate: 140,
};

export function rateForCurrency(currency: CustomerCurrencyKey, rates: CurrencyRatesConfig): number {
  if (currency === 'SAR') return 1;
  if (currency === 'YER_N') return rates.northRate > 0 ? rates.northRate : DEFAULT_RATES.northRate;
  return rates.southRate > 0 ? rates.southRate : DEFAULT_RATES.southRate;
}

export function currencyLabelAr(currency: CustomerCurrencyKey): string {
  if (currency === 'SAR') return 'ر.س';
  if (currency === 'YER_N') return 'ر.ي (شمال)';
  return 'ر.ي (جنوب)';
}

export function roundMoney(amount: number, currency: CustomerCurrencyKey): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'SAR') return Math.round(amount * 100) / 100;
  return Math.round(amount);
}

export function formatLocalMoney(amount: number, currency: CustomerCurrencyKey): string {
  const rounded = roundMoney(amount, currency);
  const formatted =
    currency === 'SAR'
      ? rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : rounded.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return `${formatted} ${currencyLabelAr(currency)}`;
}

export function extractSheinGoodsId(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^\d{6,14}$/.test(s)) return s;
  const pMatch = s.match(/-p-(\d{6,14})(?:\.html|\b|\/)/i);
  if (pMatch) return pMatch[1];
  const gMatch = s.match(/[?&](?:goods_id|goodsId|product_id)=(\d{6,14})/i);
  if (gMatch) return gMatch[1];
  const searchMatch = s.match(/\/pdsearch\/(\d{6,14})/i);
  if (searchMatch) return searchMatch[1];
  return '';
}

export function cartStorageKey(uid: string | null | undefined): string {
  return `ys_customer_cart_v1_${uid ? uid.trim() : 'guest'}`;
}

export function loadCartDraft(uid: string | null | undefined): CustomerCartItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(cartStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCartDraft(uid: string | null | undefined, items: CustomerCartItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(cartStorageKey(uid), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeGuestCartIntoUser(uid: string): CustomerCartItem[] {
  const guest = loadCartDraft(null);
  const current = loadCartDraft(uid);
  if (guest.length === 0) return current;
  const map = new Map<string, CustomerCartItem>();
  for (const item of [...current, ...guest]) {
    const key = `${item.goodsId || item.title}|${item.color}|${item.size}|${item.catalogId || ''}`;
    const prev = map.get(key);
    if (prev) {
      map.set(key, { ...prev, qty: Math.min(99, prev.qty + item.qty) });
    } else {
      map.set(key, { ...item });
    }
  }
  const merged = Array.from(map.values());
  saveCartDraft(uid, merged);
  try {
    localStorage.removeItem(cartStorageKey(null));
  } catch {
    // ignore
  }
  return merged;
}

export function computeCartTotals(params: {
  items: CustomerCartItem[];
  currency: CustomerCurrencyKey;
  exchangeRate: number;
  paymentPlan: 'full' | 'half_deferred';
  freeDeliveryThresholdSar: number;
  deliveryFeeSar: number;
}) {
  const subtotalSar =
    Math.round(
      params.items.reduce((s, it) => s + Math.max(0, Number(it.unitPriceSar) || 0) * Math.max(1, Number(it.qty) || 1), 0) * 100,
    ) / 100;
  const threshold = Math.max(0, Number(params.freeDeliveryThresholdSar) || 0);
  const qualifiesFreeDelivery = threshold > 0 && subtotalSar >= threshold;
  const effectiveDeliveryFeeSar = qualifiesFreeDelivery ? 0 : Math.max(0, Number(params.deliveryFeeSar) || 0);
  const totalSar = Math.round((subtotalSar + effectiveDeliveryFeeSar) * 100) / 100;
  const rate = params.exchangeRate > 0 ? params.exchangeRate : 1;
  const totalLocal = roundMoney(totalSar * rate, params.currency);
  const upfrontDueLocal =
    params.paymentPlan === 'half_deferred' ? roundMoney(totalLocal * 0.5, params.currency) : totalLocal;
  const remainingIfUpfrontPaid = Math.max(0, totalLocal - upfrontDueLocal);
  const piecesCount = params.items.reduce((s, it) => s + Math.max(1, Number(it.qty) || 1), 0);

  return {
    subtotalSar,
    deliveryFeeSar: effectiveDeliveryFeeSar,
    qualifiesFreeDelivery,
    remainingForFreeDeliverySar: Math.max(0, Math.round((threshold - subtotalSar) * 100) / 100),
    totalSar,
    totalLocal,
    upfrontDueLocal,
    remainingIfUpfrontPaid,
    piecesCount,
  };
}

export function buildCustomerOrderPayload(params: {
  orderNo: string;
  uid: string;
  customerEmail?: string;
  customerName: string;
  customerPhone: string;
  customerPhoneNormalized: string;
  city: string;
  district: string;
  line: string;
  addressLine: string;
  currency: CustomerCurrencyKey;
  exchangeRate: number;
  rates: CurrencyRatesConfig;
  items: CustomerCartItem[];
  paymentPlan: 'full' | 'half_deferred';
  shippingMode?: 'home' | 'office';
  deliveryFeeSar: number;
  subtotalSar: number;
  totalSar: number;
  totalLocal: number;
  upfrontDueLocal: number;
  status: 'unpaid' | 'verifying' | 'paid' | 'processing';
  walletUsedSar?: number;
  payment?: {
    method: string;
    senderName: string;
    amount: number;
    proofUrl: string;
    reference?: string;
  } | null;
  priceMatchAuditId?: string;
}) {
  const walletUsedSar = Math.max(0, Number(params.walletUsedSar ?? 0));
  const walletUsedLocal = roundMoney(walletUsedSar * params.exchangeRate, params.currency);
  const netDueLocal = Math.max(0, params.totalLocal - walletUsedLocal);
  const paidTotalLocal =
    params.status === 'paid' || (params.status === 'processing' && netDueLocal <= 0.01)
      ? params.totalLocal
      : params.payment
        ? params.upfrontDueLocal + walletUsedLocal
        : walletUsedLocal;
  const remainingLocal = Math.max(0, params.totalLocal - paidTotalLocal);
  const trackingToken = generateSecureTrackingToken();
  const deliveryPin = String(1000 + Math.floor(Math.random() * 9000));

  return {
    orderNo: params.orderNo,
    userId: params.uid,
    isHistorical: false,
    skippedInDailyStats: false,
    customerEmail: params.customerEmail ?? '',
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    customerPhoneNormalized: params.customerPhoneNormalized,
    currency: params.currency,
    exchangeRate: params.exchangeRate,
    usdRateNorth: params.rates.northRate,
    usdRateSouth: params.rates.southRate,
    sarPerUsd: 3.75,
    shippingStage: 'preparing',
    shippingMode: params.shippingMode ?? 'home',
    city: params.city.trim(),
    district: params.district.trim(),
    line: params.line.trim(),
    deliveryPin,
    deliverySigned: false,
    publicTrackingToken: trackingToken,
    items: params.items.slice(0, 120).map((it) => ({
      goodsId: it.goodsId,
      sku: it.goodsId,
      variantKey: `${it.color}|${it.size}`,
      title: it.title,
      imageUrl: it.imageUrl,
      color: it.color,
      size: it.size,
      qty: Math.max(1, Math.floor(it.qty || 1)),
      unitPriceSar: Number(it.unitPriceSar) || 0,
      web_price: Number(it.webPriceSar ?? it.unitPriceSar) || 0,
      ...(it.priceMatchStatus ? { priceMatchStatus: it.priceMatchStatus } : {}),
      productUrl: it.productUrl || (it.goodsId ? `https://m.shein.com/ar/pdsearch/${it.goodsId}/` : ''),
      nonRefundable: it.nonRefundable === true,
      nonRefundableReason: it.nonRefundableReason ?? '',
      ...(it.catalogId ? { catalogId: it.catalogId } : {}),
      ...(it.marketerUid ? { marketerUid: it.marketerUid } : {}),
    })),
    subtotalSar: params.subtotalSar,
    eligibleSubtotalSar: params.subtotalSar,
    shippingFeeSar: 0,
    serviceFeeSar: 0,
    deliveryFeeSar: params.deliveryFeeSar,
    discountSar: 0,
    totalSar: params.totalSar,
    totalLocal: params.totalLocal,
    walletUsedSar,
    walletUsedLocal,
    netDueLocal,
    paymentPlan: params.paymentPlan,
    upfrontDueLocal: params.upfrontDueLocal,
    paidTotalLocal,
    remainingLocal,
    couponCode: '',
    address: {
      receiverName: params.customerName.trim(),
      phone: params.customerPhone.trim(),
      city: params.city.trim(),
      district: params.district.trim(),
      line: params.line.trim(),
      addressLine: params.addressLine.trim(),
    },
    status: params.status,
    payment: params.payment ?? null,
    review_required: Boolean(params.priceMatchAuditId),
    ...(params.priceMatchAuditId ? { price_match_audit_id: params.priceMatchAuditId } : {}),
    revision: 1,
    editingLocked: params.payment != null,
  };
}

export function buildUnpaidCancelPatch(params: {
  uid: string;
  currentRemainingLocal: number;
  reason: string;
  note: string;
}) {
  return {
    status: 'cancelled',
    cancelledBy: params.uid,
    cancellationChannel: 'customer',
    cancellationReason: params.reason.trim().slice(0, 64) || 'customer_request',
    cancellationReasonNote: params.note.trim().slice(0, 500),
    refundStatus: 'none',
    refundMethod: 'none',
    remainingLocal: 0,
    cancelledRemainingLocal: Math.max(0, Number(params.currentRemainingLocal) || 0),
  };
}

export function classifyOrderBucket(order: Record<string, unknown>): 'active' | 'completed' | 'cancelled' {
  const st = String(order.status ?? '').trim().toLowerCase();
  if (st === 'cancelled' || st === 'canceled' || st === 'refunded' || st === 'deleted') {
    return 'cancelled';
  }
  if (st === 'delivered' || st === 'completed') {
    return 'completed';
  }
  return 'active';
}

export function isWithin24hCancelWindow(order: Record<string, unknown>, nowMs = Date.now()): boolean {
  const st = String(order.status ?? '').trim().toLowerCase();
  if (st !== 'processing') return false;
  const parseMs = (val: unknown): number | null => {
    if (!val) return null;
    if (typeof val === 'object' && val !== null && 'toDate' in val) {
      try {
        return (val as { toDate: () => Date }).toDate().getTime();
      } catch {
        return null;
      }
    }
    if (typeof val === 'string' || typeof val === 'number') {
      const ms = new Date(val).getTime();
      return Number.isNaN(ms) ? null : ms;
    }
    return null;
  };
  const untilMs = parseMs(order.canCancelUntil);
  if (untilMs !== null) return nowMs <= untilMs;
  const confirmedMs = parseMs(order.confirmedAt ?? order.createdAt);
  if (confirmedMs === null) return false;
  return nowMs - confirmedMs <= 24 * 60 * 60 * 1000;
}

export function canRateOrder(order: Record<string, unknown>, nowMs = Date.now()): boolean {
  const st = String(order.status ?? '').trim().toLowerCase();
  if (st !== 'delivered' && st !== 'completed') return false;
  if (order.npsSubmittedAt) return false;
  if (order.npsPending === true) return true;
  const raw = order.npsReadyAt ?? order.deliveredAt;
  if (!raw) return true;
  let ms: number | null = null;
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw) {
    try {
      ms = (raw as { toDate: () => Date }).toDate().getTime();
    } catch {
      ms = null;
    }
  } else if (typeof raw === 'string' || typeof raw === 'number') {
    const t = new Date(raw).getTime();
    ms = Number.isNaN(t) ? null : t;
  }
  return ms === null || ms <= nowMs;
}

export const CANCELLATION_REASON_OPTIONS = [
  { key: 'changed_mind', label: 'غيّرت رأيي' },
  { key: 'price_issue', label: 'السعر غير مناسب' },
  { key: 'wrong_items', label: 'خطأ في الأصناف أو المقاس' },
  { key: 'delay', label: 'تأخر التنفيذ' },
  { key: 'other', label: 'سبب آخر' },
] as const;

export const NPS_TAG_OPTIONS = [
  'سرعة التوصيل',
  'جودة التغليف',
  'تطابق الطلب',
  'تعامل المندوب',
  'خدمة العملاء',
] as const;
