import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';
import {
  CURRENCY_META,
  SELOO_CONFIG,
  formatMoney,
  roundMoney,
  sanitizeExternalUrl,
  sanitizeImageUrl,
} from '../config/selooConfig';
import type {
  Address,
  AppCurrency,
  AppSettings,
  CartItem,
  CartQuote,
  CommissionInfo,
  Coupon,
  CouponSplitStrategy,
  DeliveryMethod,
  MultiCouponDistributionMode,
  Order,
  PaymentPlan,
  PriceEstimate,
  PurchasingBatchItem,
  ShippingDispatchDetails,
} from '../types/seloo';

export interface ShareableCartSourceItem {
  goodsId: string;
  title: string;
  quantity?: number;
  qty?: number;
  sourcePrice?: number;
  unitPriceSar?: number;
  color?: string;
  size?: string;
  sourceUrl?: string;
  productUrl?: string;
  imageUrl?: string;
  priceSource?: 'app_live' | 'web_estimated';
}

interface CompactCartShareItem {
  g: string;
  t: string;
  p: number;
  q: number;
  c?: string;
  s?: string;
  u?: string;
}

const SELOO_CART_WEB_BASE = 'https://seloo-cart.vercel.app/';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(encoded: string): Uint8Array {
  const cleaned = encoded.replace(/\s+/g, '').replace(/[^A-Za-z0-9\-_+/=]/g, '');
  const base64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '==='.slice((base64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function cleanImageForCartLink(rawUrl?: string): string {
  const s = (rawUrl || '').trim();
  if (!s || s.startsWith('data:') || s.startsWith('blob:') || s.length > 260) return '';
  const withProto = s.startsWith('//')
    ? `https:${s}`
    : s.startsWith('http://')
    ? s.replace(/^http:\/\//i, 'https://')
    : s;
  const safe = sanitizeImageUrl(withProto);
  return safe && safe.length <= 260 ? safe : '';
}

/**
 * Generates Yemen Seloo unified Cart Share URL (`https://seloo-cart.vercel.app/#d=z...`)
 * 100% compatible with TinyURL shared carts and the Flutter Android app.
 */
export function buildFullCartShareUrl(items: ShareableCartSourceItem[]): string {
  if (!items || items.length === 0) return '';
  const tupleList = items.map((item) => {
    const goodsId = String(item.goodsId || '').trim() || 'item';
    const rawTitle = String(item.title || '').trim();
    const title = rawTitle.length > 88 ? `${rawTitle.slice(0, 86)}..` : rawTitle;
    const price = Number(item.sourcePrice ?? item.unitPriceSar ?? 0);
    const qty = Math.max(1, Number(item.quantity ?? item.qty ?? 1));
    const tuple: Array<string | number> = [
      goodsId,
      title,
      cleanImageForCartLink(item.imageUrl),
      Number.isFinite(price) ? Number(price.toFixed(2)) : 0,
      String(item.color || '').trim(),
      String(item.size || '').trim(),
      qty,
    ];
    if (item.priceSource === 'app_live') tuple.push('l');
    else if (item.priceSource === 'web_estimated') tuple.push('e');
    return tuple;
  });

  try {
    const jsonBytes = strToU8(JSON.stringify({ it: tupleList }));
    const packed = gzipSync(jsonBytes, { level: 6 });
    const payload = `z${bytesToBase64Url(packed)}`;
    return `${SELOO_CART_WEB_BASE}#d=${payload}`;
  } catch {
    return '';
  }
}

export async function shortenShareUrl(longUrl: string): Promise<string> {
  const clean = longUrl.trim();
  if (!clean || clean.length <= 95) return clean;
  try {
    const res = await fetch('/api/shorten-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: clean }),
    });
    const data = (await res.json()) as { ok?: boolean; shortUrl?: string };
    if (res.ok && data.ok && data.shortUrl) return data.shortUrl;
  } catch {
    // keep long URL fallback
  }
  return clean;
}

export function parseFullCartShareUrl(rawUrlOrToken: string): CartItem[] | null {
  const trimmed = rawUrlOrToken.trim();
  if (!trimmed) return null;

  // 1) Preferred format: `#d=z...` / `?d=z...` / `yemenseloo://cart?d=z...` / bare `z...`
  const dMatch =
    trimmed.match(/[?&#]d=([A-Za-z0-9\-_%+=]+)/) ||
    trimmed.match(/\bd=([A-Za-z0-9\-_%+=]+)/);
  const maybeDirectZ = /^z[A-Za-z0-9\-_]{10,}$/.test(trimmed) ? trimmed : '';
  const dTokenRaw = dMatch?.[1] || maybeDirectZ;

  if (dTokenRaw) {
    try {
      let data = decodeURIComponent(dTokenRaw);
      const isGzip = data.startsWith('z');
      if (isGzip) data = data.slice(1);
      const rawBytes = base64UrlToBytes(data);
      const unpackedBytes = isGzip ? gunzipSync(rawBytes) : rawBytes;
      const parsed = JSON.parse(strFromU8(unpackedBytes)) as { it?: unknown[] };
      if (parsed && Array.isArray(parsed.it) && parsed.it.length > 0) {
        const now = Date.now();
        const items: CartItem[] = [];
        parsed.it.forEach((raw, idx) => {
          let goodsId = '';
          let title = '';
          let imageUrl = '';
          let price = 0;
          let color = '';
          let size = '';
          let qty = 1;
          let priceSource: 'app_live' | 'web_estimated' | undefined;
          if (Array.isArray(raw) && raw.length >= 7) {
            goodsId = String(raw[0] ?? '').trim();
            title = String(raw[1] ?? '').trim();
            imageUrl = cleanImageForCartLink(String(raw[2] ?? ''));
            price = Number(raw[3] ?? 0);
            color = String(raw[4] ?? '').trim();
            size = String(raw[5] ?? '').trim();
            qty = Math.max(1, Math.min(99, Number(raw[6] ?? 1) || 1));
            const srcFlag = String(raw[7] ?? '').trim();
            if (srcFlag === 'l') priceSource = 'app_live';
            else if (srcFlag === 'e') priceSource = 'web_estimated';
          } else if (raw && typeof raw === 'object') {
            const obj = raw as Record<string, unknown>;
            goodsId = String(obj.i ?? obj.g ?? '').trim();
            title = String(obj.t ?? '').trim();
            imageUrl = cleanImageForCartLink(String(obj.u ?? obj.m ?? ''));
            price = Number(obj.p ?? 0);
            color = String(obj.c ?? '').trim();
            size = String(obj.s ?? '').trim();
            qty = Math.max(1, Math.min(99, Number(obj.q ?? 1) || 1));
          }
          if (!goodsId || !title) return;
          items.push({
            lineId: `line_shared_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            goodsId,
            title,
            imageUrl,
            sourceUrl: `https://ar.shein.com/pdsearch/${goodsId}/`,
            sourcePrice: Number.isFinite(price) && price > 0 ? price : 0,
            sourceCurrency: 'SAR',
            quantity: qty,
            color,
            size,
            options: {},
            sourceStore: 'SHEIN',
            sku: `SH-${goodsId}${size ? `-${size}` : ''}`,
            variantId: '',
            priceSource,
          });
        });
        if (items.length > 0) return items;
      }
    } catch {
      // fall through to legacy `?cart=` parser
    }
  }

  // 2) Legacy `?cart=` / `#cart=` format
  let token = '';
  if (trimmed.includes('cart=')) {
    try {
      const normalized = trimmed.startsWith('http')
        ? trimmed.replace('#cart=', '?cart=')
        : `https://yemenseloo.app/?${trimmed.replace(/^[?#]+/, '')}`;
      const urlObj = new URL(normalized);
      token = urlObj.searchParams.get('cart') || '';
    } catch {
      const match = trimmed.match(/[?&#]cart=([A-Za-z0-9\-_%+=]+)/);
      token = match?.[1] || '';
    }
    if (!token) {
      const fallbackMatch = trimmed.match(/cart=([A-Za-z0-9\-_%+=]+)/);
      token = fallbackMatch?.[1] || '';
    }
    if (token.includes('%')) {
      try {
        token = decodeURIComponent(token);
      } catch {
        // ignore malformed percent encoding
      }
    }
  } else if (/^[A-Za-z0-9\-_]{12,}$/.test(trimmed) && !trimmed.startsWith('z')) {
    token = trimmed;
  }

  if (!token) return null;

  try {
    const jsonStr = strFromU8(base64UrlToBytes(token));
    const parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    const now = Date.now();
    const items: CartItem[] = [];
    parsed.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const obj = raw as Partial<CompactCartShareItem>;
      const goodsId = String(obj.g || '').trim() || `item_${idx}`;
      const price = Number(obj.p ?? 0);
      const qty = Math.max(1, Math.min(99, Number(obj.q ?? 1) || 1));
      const color = String(obj.c || '').trim();
      const size = String(obj.s || '').trim();
      const sourceUrl =
        sanitizeExternalUrl(String(obj.u || '').trim()) ||
        `https://m.shein.com/ar/pdsearch/${goodsId}/`;
      items.push({
        lineId: `line_shared_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        goodsId,
        title: String(obj.t || `منتج SHEIN #${goodsId}`).trim(),
        imageUrl: '',
        sourceUrl,
        sourcePrice: Number.isFinite(price) && price > 0 ? price : 0,
        sourceCurrency: 'SAR',
        quantity: qty,
        color,
        size,
        options: {},
        sourceStore: 'SHEIN',
        sku: `SH-${goodsId}${size ? `-${size}` : ''}`,
        variantId: '',
      });
    });

    return items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

export async function resolveSharedCartFromAnyUrl(rawInput: string): Promise<CartItem[] | null> {
  const direct = parseFullCartShareUrl(rawInput);
  if (direct && direct.length > 0) return direct.slice(0, SELOO_CONFIG.maxLinesPerCart);

  const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
  if (!urlMatch) return null;

  // Single-trip server resolution: /api/shein-cart resolves redirects, extracts Seloo share tokens, OR scrapes SHEIN items cleanly
  try {
    const cartResp = await fetch('/api/shein-cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: rawInput }),
    });
    const cartData = (await cartResp.json()) as {
      ok?: boolean;
      finalUrl?: string;
      items?: Array<{
        goodsId: string;
        title: string;
        imageUrl?: string;
        priceSar?: number;
        retailPriceSar?: number;
        quantity?: number;
        color?: string;
        size?: string;
        productUrl?: string;
        priceSource?: 'app_live' | 'web_estimated';
      }>;
    };
    if (cartResp.ok && cartData.ok) {
      if (cartData.finalUrl) {
        const parsedFinal = parseFullCartShareUrl(cartData.finalUrl);
        if (parsedFinal && parsedFinal.length > 0) {
          return parsedFinal.slice(0, SELOO_CONFIG.maxLinesPerCart);
        }
      }
      if (Array.isArray(cartData.items) && cartData.items.length > 0) {
        const now = Date.now();
        return cartData.items.slice(0, SELOO_CONFIG.maxLinesPerCart).map((it, idx) => ({
          lineId: `line_shein_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          goodsId: it.goodsId,
          title: it.title || `منتج SHEIN #${it.goodsId}`,
          imageUrl: sanitizeImageUrl(it.imageUrl || ''),
          sourceUrl:
            sanitizeExternalUrl(it.productUrl || '') ||
            `https://ar.shein.com/pdsearch/${it.goodsId}/`,
          sourcePrice: it.priceSar && it.priceSar > 0 ? it.priceSar : 0,
          originalPriceSar:
            it.retailPriceSar && it.retailPriceSar > (it.priceSar || 0)
              ? it.retailPriceSar
              : undefined,
          sourceCurrency: 'SAR',
          quantity: Math.max(1, Math.min(99, it.quantity || 1)),
          color: it.color || '',
          size: it.size || '',
          options: {},
          sourceStore: 'SHEIN',
          sku: `SH-${it.goodsId}${it.size ? `-${it.size}` : ''}`,
          variantId: '',
          priceSource: it.priceSource === 'app_live' ? 'app_live' : 'web_estimated',
        }));
      }
    }
  } catch {
    // fallback to /api/resolve-url only if shein-cart failed completely
    try {
      const resp = await fetch('/api/resolve-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlMatch[0] }),
      });
      const data = (await resp.json()) as { ok?: boolean; finalUrl?: string };
      if (resp.ok && data.ok && data.finalUrl) {
        const parsedSeloo = parseFullCartShareUrl(data.finalUrl);
        if (parsedSeloo && parsedSeloo.length > 0) {
          return parsedSeloo.slice(0, SELOO_CONFIG.maxLinesPerCart);
        }
      }
    } catch {
      // ignore network failure
    }
  }
  return null;
}

export interface SheinBatchProductResult {
  input: string;
  ok: boolean;
  error?: string;
  cached?: boolean;
  product?: {
    goodsId: string;
    productUrl: string;
    titleAr: string;
    priceSar: number;
    retailPriceSar?: number;
    variantPrices?: Record<string, number>;
    imageUrl: string;
    colors: string[];
    sizes: string[];
  };
}

export async function fetchSheinProductsBatch(
  inputs: string[],
  forceRefresh = false,
): Promise<SheinBatchProductResult[]> {
  const clean = inputs.map((s) => s.trim()).filter(Boolean).slice(0, 99);
  if (clean.length === 0) return [];
  const allResults: SheinBatchProductResult[] = [];
  // Process in fast parallel chunks of 24 items per batch endpoint call
  for (let i = 0; i < clean.length; i += 24) {
    const chunk = clean.slice(i, i + 24);
    try {
      const resp = await fetch('/api/shein-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs: chunk, forceRefresh }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        results?: SheinBatchProductResult[];
      };
      if (resp.ok && data.ok && Array.isArray(data.results)) {
        allResults.push(...data.results);
      } else {
        chunk.forEach((inp) => allResults.push({ input: inp, ok: false, error: 'تعذر المزامنة' }));
      }
    } catch {
      chunk.forEach((inp) => allResults.push({ input: inp, ok: false, error: 'انقطاع الاتصال' }));
    }
  }
  return allResults;
}

export function rateForCurrency(currency: AppCurrency, settings: AppSettings): number {
  if (currency === 'north') return settings.rateNorth;
  if (currency === 'south') return settings.rateSouth;
  if (currency === 'usd') return 1 / Math.max(0.01, settings.sarPerUsd || 3.75);
  return 1;
}

export interface FourWayPricingMatrix {
  sar: number;
  usd: number;
  northFromSar: number;
  northFromUsd: number;
  southFromSar: number;
  southFromUsd: number;
}

export function computeFourWayMatrix(
  sarAmount: number,
  settings: AppSettings,
): FourWayPricingMatrix {
  const cleanSar = Math.max(0, Number.isFinite(sarAmount) ? sarAmount : 0);
  const sarPerUsd = Math.max(0.01, settings.sarPerUsd || 3.75);
  const usd = roundMoney(cleanSar / sarPerUsd, 'usd');
  return {
    sar: roundMoney(cleanSar, 'sar'),
    usd,
    northFromSar: roundMoney(cleanSar * (settings.rateNorth || 140), 'north'),
    northFromUsd: roundMoney(usd * (settings.usdRateNorth || 533), 'north'),
    southFromSar: roundMoney(cleanSar * (settings.rateSouth || 413), 'south'),
    southFromUsd: roundMoney(usd * (settings.usdRateSouth || 1570), 'south'),
  };
}

export function deliveryFeeLocalForCurrency(
  currency: AppCurrency,
  settings: AppSettings,
): number {
  if (currency === 'north') return settings.deliveryFeeNorthLocal;
  if (currency === 'south') return settings.deliveryFeeSouthLocal;
  if (currency === 'usd') {
    const sarPerUsd = Math.max(0.01, settings.sarPerUsd || 3.75);
    return roundMoney(settings.deliveryFeeSarLocal / sarPerUsd, 'usd');
  }
  return settings.deliveryFeeSarLocal;
}

export function calculateCartQuote(
  items: CartItem[],
  currency: AppCurrency,
  settings: AppSettings,
): CartQuote {
  const rate = rateForCurrency(currency, settings);
  const itemsSubtotalSar = roundMoney(
    items.reduce((sum, item) => sum + item.sourcePrice * item.quantity, 0),
    'sar',
  );
  const unitsCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const linesCount = items.length;

  const shippingSar =
    itemsSubtotalSar === 0 || itemsSubtotalSar >= settings.freeShippingThresholdSar
      ? 0
      : roundMoney(unitsCount * settings.shippingPerPieceSar, 'sar');
  const serviceFeeSar = items.length === 0 ? 0 : roundMoney(settings.serviceFeeSar, 'sar');
  const deliveryLocal = items.length === 0 ? 0 : deliveryFeeLocalForCurrency(currency, settings);
  const deliverySar = roundMoney(deliveryLocal / rate, 'sar');

  const itemsSubtotalLocal = roundMoney(itemsSubtotalSar * rate, currency);
  const serviceFeeLocal = roundMoney(serviceFeeSar * rate, currency);
  const shippingLocal = roundMoney(shippingSar * rate, currency);
  const grandTotalSar = roundMoney(
    itemsSubtotalSar + shippingSar + serviceFeeSar + deliverySar,
    'sar',
  );
  const grandTotalLocal = roundMoney(
    (itemsSubtotalSar + shippingSar + serviceFeeSar) * rate + deliveryLocal,
    currency,
  );

  return {
    itemsSubtotalSar,
    serviceFeeSar,
    shippingSar,
    deliverySar,
    itemsSubtotalLocal,
    serviceFeeLocal,
    shippingLocal,
    discountLocal: 0,
    deliveryLocal,
    grandTotalSar,
    grandTotalLocal,
    exchangeRate: rate,
    linesCount,
    unitsCount,
  };
}

export function estimateCheckoutPrice(params: {
  items: CartItem[];
  currency: AppCurrency;
  settings: AppSettings;
  coupon?: Coupon | null;
  deliveryMethod?: DeliveryMethod;
  userUsedCount?: number;
}): PriceEstimate {
  const { items, currency, settings, coupon, deliveryMethod = 'local', userUsedCount = 0 } = params;
  const subtotalSar = roundMoney(
    items.reduce((sum, item) => sum + item.sourcePrice * item.quantity, 0),
    'sar',
  );
  const units = items.reduce((sum, item) => sum + item.quantity, 0);

  const shippingFeeSar =
    subtotalSar === 0 || subtotalSar >= settings.freeShippingThresholdSar
      ? 0
      : roundMoney(units * settings.shippingPerPieceSar, 'sar');
  const serviceFeeSar = roundMoney(settings.serviceFeeSar, 'sar');
  const rate = rateForCurrency(currency, settings);
  const deliveryLocal =
    deliveryMethod === 'local' ? deliveryFeeLocalForCurrency(currency, settings) : 0;
  const deliveryFeeSar = roundMoney(deliveryLocal / rate, 'sar');

  let discountSar = 0;
  let couponError: string | null = null;
  let appliedCode = '';
  let eligibleSubtotalSar = subtotalSar;
  let excludedItemsCount = 0;
  let itemDiscounts: Record<string, number> = {};

  if (coupon) {
    const evalRes = evaluateCheckoutCoupon({ items, coupon, userUsedCount });
    eligibleSubtotalSar = evalRes.eligibleSubtotalSar;
    excludedItemsCount = evalRes.excludedItemsCount;
    if (!evalRes.eligible) {
      couponError = evalRes.errorAr;
    } else {
      discountSar = evalRes.discountSar;
      itemDiscounts = evalRes.itemDiscounts;
      appliedCode = coupon.code;
    }
  }

  discountSar = roundMoney(discountSar, 'sar');
  const totalSar = roundMoney(
    Math.max(0, subtotalSar + shippingFeeSar + serviceFeeSar + deliveryFeeSar - discountSar),
    'sar',
  );
  const totalLocal = Math.max(
    0,
    roundMoney(
      (subtotalSar + shippingFeeSar + serviceFeeSar - discountSar) * rate + deliveryLocal,
      currency,
    ),
  );

  return {
    subtotalSar,
    shippingFeeSar,
    serviceFeeSar,
    deliveryFeeSar,
    deliveryLocal,
    discountSar,
    totalSar,
    totalLocal,
    currency,
    rate,
    couponCode: appliedCode,
    couponError,
    eligibleSubtotalSar,
    excludedItemsCount,
    itemDiscounts,
  };
}

export function buildWhatsAppCartMessage(params: {
  items: CartItem[];
  quote: CartQuote;
  currency: AppCurrency;
  commission?: CommissionInfo | null;
  overrideCartUrl?: string;
}): string {
  const { items, quote, currency, commission, overrideCartUrl } = params;
  const lines: string[] = [];
  lines.push('🛍️ *طلب جديد من يمن سيلو*');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('');

  items.forEach((item, idx) => {
    lines.push(`${idx + 1}. ${item.title}`);
    if (item.color) lines.push(`   اللون: ${item.color}`);
    if (item.size) lines.push(`   المقاس: ${item.size}`);
    Object.entries(item.options || {}).forEach(([k, v]) => {
      lines.push(`   ${k}: ${v}`);
    });
    lines.push(`   الكمية: ${item.quantity}`);
    lines.push(`   السعر: ${item.sourcePrice.toFixed(2)} SAR`);
    if (item.goodsId) {
      lines.push(`   🆔 رمز المنتج: ${item.goodsId}`);
      lines.push(`   🔗 https://m.shein.com/ar/pdsearch/${item.goodsId}/`);
    } else if (item.sourceUrl) {
      lines.push(`   الرابط: ${item.sourceUrl}`);
    }
    lines.push('');
  });

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📦 عدد الأسطر: ${quote.linesCount}`);
  lines.push(`🔢 عدد القطع: ${quote.unitsCount}`);
  lines.push('');
  lines.push(`💵 قيمة السلة: ${quote.itemsSubtotalSar.toFixed(2)} SAR`);
  lines.push(`🛠️ رسوم الخدمة: ${quote.serviceFeeSar.toFixed(2)} SAR`);
  lines.push(`🚚 الشحن: ${quote.shippingSar.toFixed(2)} SAR`);
  if (quote.deliveryLocal > 0) {
    lines.push(`🏠 التوصيل المحلي: ${quote.deliveryLocal.toFixed(0)} ${CURRENCY_META[currency].shortAr}`);
  }

  const hasCommission = Boolean(commission && commission.approved && commission.totalSar > 0);
  if (hasCommission && commission) {
    const totalSar = quote.grandTotalSar + commission.totalSar;
    const totalLocal = quote.grandTotalLocal + commission.totalLocal;
    lines.push(`🎁 عمولة المندوب: ${commission.totalSar.toFixed(2)} SAR`);
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`💰 الإجمالي المطلوب: ${totalSar.toFixed(2)} SAR`);
    if (currency !== 'sar' && currency !== 'usd') {
      lines.push(`🇾🇪 بالريال اليمني: ${totalLocal.toFixed(0)} ريال`);
      lines.push(`📊 سعر الصرف: ${quote.exchangeRate.toFixed(0)}`);
      lines.push(`📍 المنطقة: ${currency === 'south' ? 'الجنوب' : 'الشمال'}`);
    } else if (currency === 'usd') {
      lines.push(`💵 بالدولار الأمريكي: ${totalLocal.toFixed(2)} $`);
    }
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('🎁 *المستحق للمندوب* (بعد خصم قيمة السلة):');
    lines.push(`   العمولة = *${formatMoney(commission.totalLocal, currency)}*`);
  } else {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`💰 الإجمالي: ${quote.grandTotalSar.toFixed(2)} SAR`);
    if (currency !== 'sar' && currency !== 'usd') {
      lines.push(`🇾🇪 بالريال اليمني: ${quote.grandTotalLocal.toFixed(0)} ريال`);
      lines.push(`📊 سعر الصرف: ${quote.exchangeRate.toFixed(0)}`);
      lines.push(`📍 المنطقة: ${currency === 'south' ? 'الجنوب' : 'الشمال'}`);
    } else if (currency === 'usd') {
      lines.push(`💵 بالدولار الأمريكي: ${quote.grandTotalLocal.toFixed(2)} $`);
    }
  }

  const fullCartUrl = overrideCartUrl || buildFullCartShareUrl(items);
  if (fullCartUrl) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('🛒 *رابط السلة كاملة:*');
    lines.push(fullCartUrl);
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📞 للتواصل: ${SELOO_CONFIG.supportPhone}`);
  lines.push(`📞 البديل: ${SELOO_CONFIG.alternatePhone}`);
  lines.push('');
  lines.push('خدمتكم غايتنا وثقتكم هدفنا');
  return lines.join('\n');
}

export function buildWhatsAppCheckoutSummaryMessage(params: {
  items: CartItem[];
  estimate: PriceEstimate;
  currency: AppCurrency;
  address?: Address | null;
  commission?: CommissionInfo | null;
  paymentPlan: PaymentPlan;
  dueNowLocal: number;
  remainingLaterLocal: number;
  finalTotalLocal: number;
  finalTotalSar: number;
  supportPhone?: string;
  shippingDetails?: ShippingDispatchDetails;
}): string {
  const {
    items,
    estimate,
    currency,
    address,
    commission,
    paymentPlan,
    dueNowLocal,
    remainingLaterLocal,
    finalTotalLocal,
    finalTotalSar,
    supportPhone,
    shippingDetails,
  } = params;
  const lines: string[] = [];
  const totalPieces = items.reduce((sum, i) => sum + i.quantity, 0);
  const fullCartUrl = buildFullCartShareUrl(items);

  lines.push('🧾 *ملخص طلب يمن سيلو*');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📦 عدد المنتجات: ${items.length} (${totalPieces} قطعة)`);
  lines.push('');

  items.forEach((item, i) => {
    lines.push(
      `${i + 1}. ${item.title} (×${item.quantity}) — ${item.sourcePrice.toFixed(2)} ر.س`,
    );
    if (item.color || item.size) {
      lines.push(`   ${[item.color, item.size].filter(Boolean).join(' · ')}`);
    }
    const itemLink =
      item.sourceUrl ||
      (item.goodsId ? `https://m.shein.com/ar/pdsearch/${item.goodsId}/` : '');
    if (itemLink) lines.push(`   🔗 ${itemLink}`);
  });

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  if (address && address.city) {
    lines.push(`📍 العنوان: ${address.city}، ${address.district}، ${address.line}`);
    lines.push(`👤 المستلم: ${address.receiverName} (${address.phone})`);
  }
  if (shippingDetails) {
    formatShippingDetailsLines(shippingDetails, currency).forEach((l) => lines.push(l));
  }
  lines.push(
    `💳 طريقة السداد: ${paymentPlan === 'half_deferred' ? 'طلب آجل (50%)' : 'دفع كامل 100%'}`,
  );
  lines.push(`💵 قيمة السلة: ${estimate.subtotalSar.toFixed(2)} ر.س`);
  lines.push(
    `🚚 الشحن: ${estimate.shippingFeeSar === 0 ? 'مجاني' : `${estimate.shippingFeeSar.toFixed(2)} ر.س`}`,
  );
  lines.push(`🛠️ رسوم الخدمة: ${estimate.serviceFeeSar.toFixed(2)} ر.س`);
  if (estimate.deliveryLocal > 0) {
    lines.push(
      `🏠 التوصيل المحلي: ${estimate.deliveryLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}`,
    );
  }
  if (estimate.discountSar > 0) {
    lines.push(
      `🏷️ خصم الكوبون (${estimate.couponCode}): -${estimate.discountSar.toFixed(2)} ر.س`,
    );
  }
  if (commission && commission.approved && commission.totalSar > 0) {
    lines.push(
      `🎁 عمولة المندوب: ${commission.totalLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}`,
    );
  }
  lines.push(
    `💰 الإجمالي الكلي: ${finalTotalLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}${
      currency !== 'sar' ? ` (${finalTotalSar.toFixed(2)} ر.س)` : ''
    }`,
  );
  if (paymentPlan === 'half_deferred') {
    lines.push(
      `✅ المطلوب الآن: ${dueNowLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}`,
    );
    lines.push(
      `⏳ المتبقي لاحقاً: ${remainingLaterLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}`,
    );
  }

  if (fullCartUrl) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('🛒 *رابط السلة كاملة:*');
    lines.push(fullCartUrl);
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📞 خدمة العملاء: ${supportPhone || SELOO_CONFIG.supportPhone}`);
  return lines.join('\n');
}

export function formatShippingDetailsLines(
  shippingDetails?: ShippingDispatchDetails,
  currency: AppCurrency = 'north',
): string[] {
  if (!shippingDetails) return [];
  const lines: string[] = [];
  if (shippingDetails.method === 'governorate_office') {
    lines.push(`🚛 طريقة التوصيل: شحن للمحافظات (مكتب نقل)`);
    if (shippingDetails.governorate) {
      lines.push(`🗺️ المحافظة: ${shippingDetails.governorate}`);
    }
    if (shippingDetails.transportCompany) {
      lines.push(`🏢 مكتب النقل: ${shippingDetails.transportCompany}`);
    }
    if (
      shippingDetails.agreedTransportFeeLocal &&
      shippingDetails.agreedTransportFeeLocal > 0
    ) {
      lines.push(
        `💵 أجور النقل المتفق عليها: ${shippingDetails.agreedTransportFeeLocal.toLocaleString('en-US')} ${CURRENCY_META[currency].shortAr}`,
      );
    } else {
      lines.push(`💬 أجور النقل: اختيارية — تُحدد بالاتفاق مع يمن سيلو ومكتب الشحن`);
    }
  } else if (shippingDetails.method === 'customer_driver') {
    lines.push(`🚗 طريقة التوصيل: عبر سائق خاص بالعميل`);
    if (shippingDetails.driverName) {
      lines.push(`🧑‍✈️ اسم السائق: ${shippingDetails.driverName}`);
    }
    if (shippingDetails.driverPhone) {
      lines.push(`📞 رقم السائق: ${shippingDetails.driverPhone}`);
    }
    if (shippingDetails.governorate) {
      lines.push(`🗺️ المحافظة / خط السير: ${shippingDetails.governorate}`);
    }
    if (shippingDetails.routeNote) {
      lines.push(`📝 ملاحظة التسليم للسائق: ${shippingDetails.routeNote}`);
    }
  } else {
    lines.push(`🏠 طريقة التوصيل: توصيل محلي للمنزل`);
  }
  return lines;
}

export function buildWhatsAppOrderMessage(order: Order): string {
  const lines: string[] = [];
  const fullCartUrl = order.cartShareUrl || buildFullCartShareUrl(order.items);

  lines.push(`🧾 *ملخص طلب يمن سيلو #${order.orderNo}*`);
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  order.items.forEach((item, i) => {
    lines.push(`${i + 1}. ${item.title} (×${item.qty}) — ${item.unitPriceSar.toFixed(2)} ر.س`);
    if (item.color || item.size) {
      lines.push(`   ${[item.color, item.size].filter(Boolean).join(' · ')}`);
    }
    const itemLink =
      item.productUrl ||
      (item.goodsId ? `https://m.shein.com/ar/pdsearch/${item.goodsId}/` : '');
    if (itemLink) {
      lines.push(`   🔗 ${itemLink}`);
    }
  });
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📍 العنوان: ${order.address.city}، ${order.address.district}، ${order.address.line}`);
  lines.push(`👤 المستلم: ${order.address.receiverName} (${order.address.phone})`);
  formatShippingDetailsLines(order.shippingDetails, order.currency).forEach((l) =>
    lines.push(l),
  );
  if (order.paymentPlan === 'half_deferred') {
    lines.push('💳 خطة السداد: طلب آجل (50%)');
  }
  lines.push(`💰 الإجمالي: ${order.totalLocal.toLocaleString('en-US')} ${CURRENCY_META[order.currency].shortAr}`);
  if (order.remainingLocal > 0) {
    lines.push(
      `⏳ المتبقي للسداد: ${order.remainingLocal.toLocaleString('en-US')} ${CURRENCY_META[order.currency].shortAr}`,
    );
  }

  if (fullCartUrl) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('🛒 *رابط السلة كاملة:*');
    lines.push(fullCartUrl);
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`📞 خدمة العملاء: ${SELOO_CONFIG.supportPhone}`);
  return lines.join('\n');
}

export function buildMandatoryCompanyOrderWhatsAppMessage(
  order: Order,
  settings?: AppSettings,
  overrideCartUrl?: string,
): string {
  const lines: string[] = [];
  const companyName = settings?.companyNameAr || SELOO_CONFIG.appName || 'يمن سيلو';
  const curShort = CURRENCY_META[order.currency].shortAr;
  const totalPieces = order.items.reduce((sum, it) => sum + it.qty, 0);
  const createdDate = new Date(order.createdAt).toLocaleString('ar-YE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  lines.push(`╔══════════════════════════════╗`);
  lines.push(`   ✨ *استمارة تأكيد طلب رسمية — ${companyName}* ✨`);
  lines.push(`╚══════════════════════════════╝`);
  lines.push(`🆔 *رقم الطلب الوحيد:* ${order.orderNo}`);
  lines.push(`📅 *تاريخ التسجيل:* ${createdDate}`);
  lines.push(
    `📌 *الحالة الحالية:* ${
      order.status === 'verifying'
        ? 'تم إرسال الحوالة للمراجعة المحاسبية'
        : order.status === 'processing'
        ? 'مدفوع وقيد التجهيز'
        : 'بانتظار السداد / تأكيد الطلب'
    }`,
  );
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`👤 *بيانات العميل والاستلام:*`);
  lines.push(`• الاسم: ${order.address.receiverName}`);
  lines.push(`• الهاتف / واتساب: ${order.address.phone}`);
  lines.push(
    `• العنوان: ${order.address.city}${
      order.address.district ? ` — ${order.address.district}` : ''
    }${order.address.line ? ` · ${order.address.line}` : ''}`,
  );
  formatShippingDetailsLines(order.shippingDetails, order.currency).forEach((l) =>
    lines.push(`• ${l}`),
  );
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`💳 *الملخص المالي والمحاسبي:*`);
  const isDeferred = order.paymentPlan === 'half_deferred';
  lines.push(`• عدد الأصناف / القطع: ${order.items.length} أصناف (${totalPieces} قطعة)`);
  lines.push(
    `• خطة الدفع: ${
      isDeferred ? 'طلب آجل (50% مقدم + 50% لاحقاً)' : 'دفع كامل 100%'
    }`,
  );
  if (isDeferred) {
    lines.push(
      `📌 *تسجيل طلب آجل إجباري:* بانتظار اعتماد المحاسبة ومطابقة الدفعة الأولى (${order.upfrontDueLocal.toLocaleString('en-US')} ${curShort})`,
    );
  }
  lines.push(`• العملة: ${CURRENCY_META[order.currency].labelAr}`);
  if (order.couponCode) {
    lines.push(`• كوبون الخصم: ${order.couponCode} (-${order.discountSar.toFixed(2)} ر.س)`);
  }
  lines.push(
    `• الإجمالي الكلي: *${order.totalLocal.toLocaleString('en-US')} ${curShort}* (${order.totalSar.toFixed(2)} ر.س)`,
  );
  if (order.walletDeductedSar && order.walletDeductedSar > 0) {
    lines.push(
      `• مخصوم من المحفظة: ${(order.walletDeductedLocal || 0).toLocaleString('en-US')} ${curShort}`,
    );
  }
  if (isDeferred) {
    lines.push(
      `• الدفعة المقدمة المطلوبة: ${order.upfrontDueLocal.toLocaleString('en-US')} ${curShort}`,
    );
  }
  if (order.remainingLocal > 0) {
    lines.push(
      `• المتبقي الآجل للسداد لاحقاً: ${order.remainingLocal.toLocaleString('en-US')} ${curShort} (${order.remainingSar.toFixed(2)} ر.س)`,
    );
  }
  if (order.payment) {
    lines.push(
      `• بيانات الحوالة: ${order.payment.senderName} | مرجع: ${order.payment.refNo} | مبلغ: ${order.payment.amount.toLocaleString('en-US')} ${curShort}`,
    );
  }
  const fullCartUrl =
    overrideCartUrl?.trim() || order.cartShareUrl || buildFullCartShareUrl(order.items);
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('🔗 *روابط القطع في شي إن (SHEIN):*');
  order.items.forEach((it, idx) => {
    const sheinUrl =
      it.productUrl || (it.goodsId ? `https://m.shein.com/ar/pdsearch/${it.goodsId}/` : '');
    const variantTxt = [it.color, it.size].filter(Boolean).join(' / ');
    lines.push(
      `${idx + 1}. ${it.title}${variantTxt ? ` (${variantTxt})` : ''} ×${it.qty} — ${it.unitPriceSar.toFixed(2)} ر.س`,
    );
    if (sheinUrl) lines.push(`   ${sheinUrl}`);
  });
  if (fullCartUrl) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`🛒 *رابط سلة يمن سيلو كاملة:*\n${fullCartUrl}`);
  }
  lines.push('🖼️ *مرفق مع هذه الاستمارة لقطة شاشة موحدة (القطع + صورة الحوالة + ملخص الطلب)*');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push(`✅ يُرجى اعتماد هذه الاستمارة وتأكيد استلام الطلب لدى ${companyName}`);
  lines.push(`📞 الرئيسي: ${settings?.supportPhone || SELOO_CONFIG.supportPhone}`);
  lines.push(`📞 الثانوي: ${SELOO_CONFIG.alternatePhone}`);
  return lines.join('\n');
}

export function parseSheinProductUrl(rawUrl: string): {
  goodsId: string;
  productUrl: string;
  suggestedTitle: string;
} | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const pMatch = trimmed.match(/-p-(\d{5,})\.html/i);
  const searchMatch = trimmed.match(/pdsearch\/(\d{5,})/i);
  const queryIdMatch = trimmed.match(/(?:goods_id|goodsId|id)=(\d{5,})/i);
  const bareDigits = trimmed.match(/^(\d{6,12})$/);

  const goodsId = pMatch?.[1] || searchMatch?.[1] || queryIdMatch?.[1] || bareDigits?.[1] || '';
  if (!goodsId) return null;

  let suggestedTitle = `منتج SHEIN #${goodsId}`;
  try {
    const slugMatch = trimmed.match(/shein\.com\/(?:[a-z]{2}\/)?([^/?]+)-p-\d+\.html/i);
    if (slugMatch?.[1]) {
      suggestedTitle = decodeURIComponent(slugMatch[1]).replace(/-/g, ' ').trim();
    }
  } catch {
    // ignore decode issues
  }

  return {
    goodsId,
    productUrl:
      sanitizeExternalUrl(trimmed) || `https://m.shein.com/ar/pdsearch/${goodsId}/`,
    suggestedTitle,
  };
}

export function classifyImportedProduct(
  title: string,
  productUrl?: string,
  fallbackCategory = 'فساتين',
): { brandName: string; categoryAr: string } {
  const haystack = `${title || ''} ${productUrl || ''}`.toLowerCase();

  let brandName = 'SHEIN';
  if (/\bsheglam\b|شيجلام/.test(haystack)) brandName = 'SHEGLAM';
  else if (/\bromwe\b|روموي/.test(haystack)) brandName = 'ROMWE';
  else if (/\bemery\s*rose\b/.test(haystack)) brandName = 'EMERY ROSE';
  else if (/\bdazy\b|ديزي/.test(haystack)) brandName = 'SHEIN DAZY';
  else if (/\bmotf\b/.test(haystack)) brandName = 'SHEIN MOTF';
  else if (/\bcuccoo\b/.test(haystack)) brandName = 'SHEIN CUCCOO';
  else if (/\bfrenchy\b/.test(haystack)) brandName = 'SHEIN FRENCHY';
  else if (/\bmodely\b|\bshein\s+mod\b/.test(haystack)) brandName = 'SHEIN MOD';
  else if (/\bshein\b|شي\s*إن|شي ان/.test(haystack) || !productUrl || /shein/i.test(productUrl)) {
    brandName = 'SHEIN';
  }

  let categoryAr = fallbackCategory;
  if (/bag|handbag|crossbody|tote|backpack|clutch|purse|حقيبة|شنطة|محفظة|باك/.test(haystack)) {
    categoryAr = 'حقائب';
  } else if (/shoe|sneaker|heel|sandal|boot|slipper|loafer|حذاء|أحذية|سنيكرز|صندل|كعب|شبشب|جزمة|بوت/.test(haystack)) {
    categoryAr = 'أحذية';
  } else if (/hoodie|sweatshirt|jacket|coat|cardigan|sweater|pullover|هودي|سويت\s*شيرت|جاكيت|معطف|بلوفر|كارديجان/.test(haystack)) {
    categoryAr = 'هوديات';
  } else if (/earring|necklace|bracelet|ring|watch|sunglass|jewel|accessor|إكسسوار|اكسسوار|ساعة|نظارة|خاتم|عقد|حلق|سوار|إسوارة/.test(haystack)) {
    categoryAr = 'إكسسوارات';
  } else if (/makeup|lipstick|blush|mascara|perfume|home|decor|kitchen|organizer|sheglam|مكياج|روج|عطر|منزل|مطبخ|ديكور|منظم|تجميل/.test(haystack)) {
    categoryAr = 'منزل وجمال';
  } else if (/\bmen\b|\bmens\b|\bman\b|رجالي|ثوب|شماغ|بنطلون\s*رجالي|قميص\s*رجالي/.test(haystack)) {
    categoryAr = 'رجالي';
  } else if (/blazer|two[\s-]*piece|jumpsuit|suit|outfit|co-ord|\bset\b|طقم|بدلة|بليزر|جمبسوت|تايور/.test(haystack)) {
    categoryAr = 'أطقم';
  } else if (/dress|gown|abaya|maxi|midi|skirt|فستان|فساتين|سهرة|عباية|جلابية|تنورة/.test(haystack)) {
    categoryAr = 'فساتين';
  }

  return { brandName, categoryAr };
}

export interface CouponOcrParsedResult {
  code: string;
  type: 'percent' | 'fixedSar';
  value: number;
  minOrderSar: number;
  maxDiscountSar?: number;
  excludeDiscountedItems?: boolean;
  excludedKeywords?: string[];
  noMinimumDetected: boolean;
  detectedText: string;
}

export function parseArabicCouponText(rawText: string): CouponOcrParsedResult {
  const text = (rawText || '').replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const noMinimumDetected =
    /بدون\s*حد\s*[أاإ]دنى|دون\s*حد\s*[أاإ]دنى|لا\s*يوجد\s*حد\s*[أاإ]دنى|على\s*جميع\s*المنتجات|لجميع\s*المنتجات|no\s*min(?:imum)?(?:\s*spend)?|all\s*items/i.test(
      lower,
    );

  let minOrderSar = 0;
  if (!noMinimumDetected) {
    const minMatch = text.match(
      /(?:الحد\s*الأدنى|حد\s*أدنى|للطلبات\s*فوق|عند\s*الشراء\s*بأكثر\s*من|min(?:imum)?(?:\s*order)?(?:\s*spend)?)\D{0,15}(\d{1,5}(?:\.\d{1,2})?)/i,
    );
    if (minMatch?.[1]) minOrderSar = Number(minMatch[1]) || 0;
  }

  let type: 'percent' | 'fixedSar' = 'percent';
  let value = 0;
  const pctMatch = text.match(/(\d{1,2}(?:\.\d{1,2})?)\s*[%٪]/);
  const sarMatch = text.match(/(\d{1,4}(?:\.\d{1,2})?)\s*(?:ر\.?\s*س|ريال\s*سعودي|SAR|SR)/i);
  if (pctMatch?.[1]) {
    type = 'percent';
    value = Number(pctMatch[1]) || 0;
  } else if (sarMatch?.[1]) {
    type = 'fixedSar';
    value = Number(sarMatch[1]) || 0;
  }

  const maxCapMatch = text.match(
    /(?:حد\s*[أاإ]قصى\s*(?:للخصم)?|بحد\s*[أاإ]قصى|سقف\s*الخصم|max(?:imum)?\s*discount|capped\s*at|up\s*to)\D{0,15}(\d{1,5}(?:\.\d{1,2})?)/i,
  );
  const maxDiscountSar = maxCapMatch?.[1] ? Math.max(0, Number(maxCapMatch[1]) || 0) : 0;

  const excludeDiscountedItems =
    /لا\s*يشمل\s*(?:منتجات\s*)?(?:العرض\s*السريع|التخفيضات|الخصومات|الفلاش)|غير\s*مشمول\s*بالتخفيض|exclude\s*(?:flash|sale|discounted)|non-?sale/i.test(
      lower,
    );

  const excludedKeywords: string[] = [];
  if (/فلاش|عرض\s*سريع|flash/i.test(lower)) excludedKeywords.push('فلاش', 'flash');
  if (/لا\s*يشمل\s*الإكسسوار|بدون\s*اكسسوار|exclude\s*accessor/i.test(lower)) {
    excludedKeywords.push('إكسسوار', 'اكسسوار');
  }
  if (/لا\s*يشمل\s*الأحذية|exclude\s*shoes/i.test(lower)) {
    excludedKeywords.push('حذاء', 'أحذية', 'صندل');
  }

  const codeCandidate =
    text.match(/(?:كود|رمز|الكوبون|code|coupon)\s*[:#\-]?\s*([A-Z0-9_-]{3,20})/i)?.[1] ||
    text.match(/\b([A-Z][A-Z0-9_-]{3,16})\b/)?.[1] ||
    '';

  return {
    code: codeCandidate.toUpperCase(),
    type,
    value,
    minOrderSar,
    maxDiscountSar,
    excludeDiscountedItems,
    excludedKeywords,
    noMinimumDetected,
    detectedText: text.slice(0, 400),
  };
}

export async function fetchRealSheinCartForSplit(rawInput: string): Promise<{
  ok: boolean;
  items: CartItem[];
  finalUrl: string;
  error?: string;
}> {
  const direct = parseFullCartShareUrl(rawInput);
  if (direct && direct.length > 0) {
    return {
      ok: true,
      items: direct.slice(0, SELOO_CONFIG.maxLinesPerCart),
      finalUrl: rawInput.trim(),
    };
  }

  try {
    const resp = await fetch('/api/shein-cart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: rawInput }),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      finalUrl?: string;
      error?: string;
      items?: Array<{
        goodsId: string;
        title: string;
        imageUrl?: string;
        priceSar?: number;
        quantity?: number;
        color?: string;
        size?: string;
        productUrl?: string;
      }>;
    };
    if (data.ok && data.finalUrl) {
      const selooItems = parseFullCartShareUrl(data.finalUrl);
      if (selooItems && selooItems.length > 0) {
        return {
          ok: true,
          items: selooItems.slice(0, SELOO_CONFIG.maxLinesPerCart),
          finalUrl: data.finalUrl,
        };
      }
    }
    if (!resp.ok || !data.ok || !Array.isArray(data.items) || data.items.length === 0) {
      return {
        ok: false,
        items: [],
        finalUrl: data.finalUrl || '',
        error: data.error || 'تعذر قراءة عناصر السلة من هذا الرابط',
      };
    }
    const now = Date.now();
    const mapped: CartItem[] = data.items
      .slice(0, SELOO_CONFIG.maxLinesPerCart)
      .map((it, idx) => ({
        lineId: `split_shein_${now}_${idx}`,
        goodsId: it.goodsId,
        title: it.title || `منتج SHEIN #${it.goodsId}`,
        imageUrl: sanitizeImageUrl(it.imageUrl || ''),
        sourceUrl:
          sanitizeExternalUrl(it.productUrl || '') ||
          `https://m.shein.com/ar/pdsearch/${it.goodsId}/`,
        sourcePrice: it.priceSar && it.priceSar > 0 ? it.priceSar : 0,
        sourceCurrency: 'SAR',
        quantity: Math.max(1, Math.min(99, it.quantity || 1)),
        color: it.color || '',
        size: it.size || '',
        options: {},
        sourceStore: 'SHEIN',
        sku: `SH-${it.goodsId}`,
        variantId: '',
      }));
    return {
      ok: true,
      items: mapped,
      finalUrl: data.finalUrl || rawInput.trim(),
    };
  } catch {
    return {
      ok: false,
      items: [],
      finalUrl: '',
      error: 'تعذر الاتصال بالخادم لقراءة سلة SHEIN',
    };
  }
}

export interface SheinCartOrderDiscrepancy {
  goodsId: string;
  title: string;
  kind: 'missing_in_shein' | 'extra_in_shein' | 'qty_mismatch' | 'price_mismatch' | 'matched';
  orderQty: number;
  sheinQty: number;
  orderPriceSar: number;
  sheinPriceSar: number;
  orderNos: string[];
}

export function compareSheinCartWithOrders(
  sheinItems: CartItem[],
  selectedOrders: Order[],
): {
  rows: SheinCartOrderDiscrepancy[];
  matchedCount: number;
  discrepancyCount: number;
  sheinTotalSar: number;
  ordersTotalSar: number;
} {
  const orderAgg = new Map<
    string,
    { title: string; qty: number; priceSar: number; orderNos: Set<string> }
  >();
  selectedOrders.forEach((o) => {
    o.items.forEach((it) => {
      const gid = String(it.goodsId || '').trim();
      if (!gid) return;
      const cur = orderAgg.get(gid);
      if (cur) {
        cur.qty += it.qty;
        cur.orderNos.add(o.orderNo);
        if (cur.priceSar <= 0 && it.unitPriceSar > 0) cur.priceSar = it.unitPriceSar;
      } else {
        orderAgg.set(gid, {
          title: it.title,
          qty: it.qty,
          priceSar: it.unitPriceSar,
          orderNos: new Set([o.orderNo]),
        });
      }
    });
  });

  const sheinAgg = new Map<string, { title: string; qty: number; priceSar: number }>();
  sheinItems.forEach((it) => {
    const gid = String(it.goodsId || '').trim();
    if (!gid) return;
    const cur = sheinAgg.get(gid);
    if (cur) {
      cur.qty += it.quantity;
      if (cur.priceSar <= 0 && it.sourcePrice > 0) cur.priceSar = it.sourcePrice;
    } else {
      sheinAgg.set(gid, { title: it.title, qty: it.quantity, priceSar: it.sourcePrice });
    }
  });

  const allIds = Array.from(new Set([...orderAgg.keys(), ...sheinAgg.keys()]));
  const rows: SheinCartOrderDiscrepancy[] = allIds.map((gid) => {
    const o = orderAgg.get(gid);
    const s = sheinAgg.get(gid);
    if (o && !s) {
      return {
        goodsId: gid,
        title: o.title,
        kind: 'missing_in_shein',
        orderQty: o.qty,
        sheinQty: 0,
        orderPriceSar: o.priceSar,
        sheinPriceSar: 0,
        orderNos: Array.from(o.orderNos),
      };
    }
    if (!o && s) {
      return {
        goodsId: gid,
        title: s.title,
        kind: 'extra_in_shein',
        orderQty: 0,
        sheinQty: s.qty,
        orderPriceSar: 0,
        sheinPriceSar: s.priceSar,
        orderNos: [],
      };
    }
    const ord = o!;
    const sh = s!;
    const qtyDiff = ord.qty !== sh.qty;
    const priceDiff =
      sh.priceSar > 0 && ord.priceSar > 0 && Math.abs(sh.priceSar - ord.priceSar) > 0.5;
    return {
      goodsId: gid,
      title: ord.title || sh.title,
      kind: qtyDiff ? 'qty_mismatch' : priceDiff ? 'price_mismatch' : 'matched',
      orderQty: ord.qty,
      sheinQty: sh.qty,
      orderPriceSar: ord.priceSar,
      sheinPriceSar: sh.priceSar,
      orderNos: Array.from(ord.orderNos),
    };
  });

  const matchedCount = rows.filter((r) => r.kind === 'matched').length;
  const discrepancyCount = rows.filter((r) => r.kind !== 'matched').length;
  const sheinTotalSar = roundMoney(
    sheinItems.reduce((s, it) => s + it.sourcePrice * it.quantity, 0),
    'sar',
  );
  const ordersTotalSar = roundMoney(
    selectedOrders.reduce(
      (s, o) => s + o.items.reduce((is, it) => is + it.unitPriceSar * it.qty, 0),
      0,
    ),
    'sar',
  );

  return { rows, matchedCount, discrepancyCount, sheinTotalSar, ordersTotalSar };
}

export function getOrderShortCode(orderNo: string): string {
  const clean = String(orderNo || '').trim().toUpperCase();
  const tailMatch = clean.match(/-([A-Z0-9]{3,5})$/);
  if (tailMatch?.[1]) return tailMatch[1];
  const digits = clean.replace(/[^A-Z0-9]/g, '');
  if (digits.length >= 4) return digits.slice(-4);
  return digits || 'S001';
}

export interface CouponSplitBatch {
  batchIndex: number;
  couponCode: string;
  items: PurchasingBatchItem[];
  shortCodes: string[];
  piecesCount: number;
  subtotalSar: number;
  discountSar: number;
  netSar: number;
  shareUrl: string;
  meetsCouponMin: boolean;
  splitAccountTag: string;
  strategyUsed: CouponSplitStrategy;
  distributionMode?: MultiCouponDistributionMode;
}

export interface UnassignedCouponItem extends PurchasingBatchItem {
  reasonAr: string;
  rejectedCoupons: string[];
}

export interface PerCouponTraySummary {
  coupon: Coupon;
  batches: CouponSplitBatch[];
  totalPieces: number;
  totalSubtotalSar: number;
  totalDiscountSar: number;
  totalNetSar: number;
  excludedCount: number;
}

export interface MultiCouponSplitResult {
  batches: CouponSplitBatch[];
  trays: PerCouponTraySummary[];
  unassignedItems: UnassignedCouponItem[];
  stageSummary: {
    totalLines: number;
    eligibleAssignedLines: number;
    ruleExcludedLines: number;
    sheinRejectedLines: number;
  };
}

export function evaluateItemCouponEligibility(
  item: {
    itemKey: string;
    title: string;
    unitPriceSar: number;
    nonRefundable?: boolean;
  },
  coupon: Coupon,
  sheinRejectedByCoupon?: Record<string, string[]>,
): { eligible: boolean; stage: 1 | 2 | 3 | null; reasonAr: string } {
  const rejectedForItem = sheinRejectedByCoupon?.[item.itemKey] || [];
  if (rejectedForItem.includes(coupon.code)) {
    return {
      eligible: false,
      stage: 3,
      reasonAr: `مرفوضة من شي إن تحت كوبون ${coupon.code}`,
    };
  }

  const haystack = item.title.toLowerCase();
  if (coupon.excludeDiscountedItems) {
    if (
      /عرض\s*سريع|فلاش|تخفيض|خصم|تصفية|flash|sale|clearance|deal/i.test(haystack)
    ) {
      return {
        eligible: false,
        stage: 1,
        reasonAr: `مستثناة (عرض سريع / مخفضة) من ${coupon.code}`,
      };
    }
  }

  const excludedKws = (coupon.excludedKeywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  for (const kw of excludedKws) {
    if (haystack.includes(kw)) {
      return {
        eligible: false,
        stage: 2,
        reasonAr: `مستثناة بشروط الكوبون (${kw})`,
      };
    }
  }

  const includedCats = (coupon.includedCategories || [])
    .map((c) => c.trim())
    .filter(Boolean);
  if (includedCats.length > 0) {
    const { categoryAr } = classifyImportedProduct(item.title, '');
    const catMatched = includedCats.some(
      (cat) => categoryAr.includes(cat) || haystack.includes(cat.toLowerCase()),
    );
    if (!catMatched) {
      return {
        eligible: false,
        stage: 1,
        reasonAr: `فئة غير مشمولة بكوبون ${coupon.code} (${categoryAr})`,
      };
    }
  }

  return { eligible: true, stage: null, reasonAr: `مشمولة بكوبون ${coupon.code}` };
}

export function allocateDiscountProRata(
  lines: Array<{ id: string; lineTotalSar: number }>,
  totalDiscountSar: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (lines.length === 0 || totalDiscountSar <= 0) {
    lines.forEach((l) => {
      out[l.id] = 0;
    });
    return out;
  }

  const totalHalalas = Math.max(
    0,
    Math.min(
      Math.round(totalDiscountSar * 100),
      lines.reduce((s, l) => s + Math.max(0, Math.round(l.lineTotalSar * 100)), 0),
    ),
  );
  const sumBaseHalalas = lines.reduce(
    (s, l) => s + Math.max(0, Math.round(l.lineTotalSar * 100)),
    0,
  );
  if (sumBaseHalalas <= 0 || totalHalalas <= 0) {
    lines.forEach((l) => {
      out[l.id] = 0;
    });
    return out;
  }

  const shares = lines.map((l, idx) => {
    const base = Math.max(0, Math.round(l.lineTotalSar * 100));
    const exact = (totalHalalas * base) / sumBaseHalalas;
    const floored = Math.floor(exact);
    return { id: l.id, idx, base, alloc: floored, rem: exact - floored };
  });

  let remaining = totalHalalas - shares.reduce((s, x) => s + x.alloc, 0);
  const byRem = [...shares].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  for (const s of byRem) {
    if (remaining <= 0) break;
    if (s.alloc < s.base) {
      s.alloc += 1;
      remaining -= 1;
    }
  }
  shares.forEach((s) => {
    out[s.id] = Math.round(s.alloc) / 100;
  });
  return out;
}

export function evaluateCheckoutCoupon(params: {
  items: CartItem[];
  coupon: Coupon;
  userUsedCount?: number;
  nowMs?: number;
}): {
  eligible: boolean;
  discountSar: number;
  eligibleSubtotalSar: number;
  excludedItemsCount: number;
  missingAmountSar: number;
  errorAr: string | null;
  itemDiscounts: Record<string, number>;
} {
  const { items, coupon, userUsedCount = 0, nowMs = Date.now() } = params;
  const expired = Boolean(coupon.expiresAt) && new Date(coupon.expiresAt!).getTime() < nowMs;
  if (!coupon.active) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: 'الكود غير مُفعّل',
      itemDiscounts: {},
    };
  }
  if (expired) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: 'انتهت صلاحية الكود',
      itemDiscounts: {},
    };
  }
  if (coupon.maxUses && coupon.maxUses > 0 && (coupon.usedCount ?? 0) >= coupon.maxUses) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: 'تم الوصول للحد الأقصى لاستخدام هذا الكوبون',
      itemDiscounts: {},
    };
  }
  if (coupon.maxUsesPerUser && coupon.maxUsesPerUser > 0 && userUsedCount >= coupon.maxUsesPerUser) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: 'تجاوزت الحد المسموح لاستخدام هذا الكوبون لحسابك',
      itemDiscounts: {},
    };
  }
  if (coupon.maxItems && coupon.maxItems > 0 && items.length > coupon.maxItems) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: `عدد أصناف السلة يتجاوز الحد المسموح (${coupon.maxItems})`,
      itemDiscounts: {},
    };
  }
  if (coupon.maxQtyPerSku && coupon.maxQtyPerSku > 0 && items.some((i) => i.quantity > coupon.maxQtyPerSku!)) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount: 0,
      missingAmountSar: 0,
      errorAr: `الكمية القصوى لكل منتج بهذا الكوبون هي ${coupon.maxQtyPerSku}`,
      itemDiscounts: {},
    };
  }

  const eligibleLines: Array<{ id: string; lineTotalSar: number }> = [];
  let excludedItemsCount = 0;

  items.forEach((it, idx) => {
    const lineId = it.lineId || it.variantId || it.goodsId || `line_${idx}`;
    const check = evaluateItemCouponEligibility(
      {
        itemKey: lineId,
        title: it.title,
        unitPriceSar: it.sourcePrice,
        nonRefundable: Boolean(it.nonRefundable),
      },
      coupon,
    );
    if (!check.eligible) {
      excludedItemsCount += 1;
    } else {
      eligibleLines.push({
        id: lineId,
        lineTotalSar: roundMoney(it.sourcePrice * it.quantity, 'sar'),
      });
    }
  });

  const eligibleSubtotalSar = roundMoney(
    eligibleLines.reduce((s, l) => s + l.lineTotalSar, 0),
    'sar',
  );

  if (eligibleLines.length === 0 || eligibleSubtotalSar <= 0) {
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar: 0,
      excludedItemsCount,
      missingAmountSar: coupon.minOrderSar > 0 ? coupon.minOrderSar : 0,
      errorAr: 'لا توجد قطع مشمولة بهذا الكوبون في السلة',
      itemDiscounts: {},
    };
  }

  if (coupon.minOrderSar > 0 && eligibleSubtotalSar < coupon.minOrderSar) {
    const missingAmountSar = roundMoney(coupon.minOrderSar - eligibleSubtotalSar, 'sar');
    return {
      eligible: false,
      discountSar: 0,
      eligibleSubtotalSar,
      excludedItemsCount,
      missingAmountSar,
      errorAr: `قيمة القطع المشمولة أقل من الحد الأدنى للكوبون — ينقص ${missingAmountSar.toFixed(2)} ر.س`,
      itemDiscounts: {},
    };
  }

  const { discountSar } = computeCouponDiscountForSubtotal(eligibleSubtotalSar, coupon);
  const itemDiscounts = allocateDiscountProRata(eligibleLines, discountSar);
  return {
    eligible: true,
    discountSar,
    eligibleSubtotalSar,
    excludedItemsCount,
    missingAmountSar: 0,
    errorAr: null,
    itemDiscounts,
  };
}

function computeCouponDiscountForSubtotal(subtotalSar: number, coupon: Coupon): {
  meetsMin: boolean;
  discountSar: number;
} {
  const meetsMin = coupon.minOrderSar <= 0 || subtotalSar >= coupon.minOrderSar;
  if (!meetsMin || subtotalSar <= 0) {
    return { meetsMin, discountSar: 0 };
  }
  const raw =
    coupon.type === 'percent'
      ? subtotalSar * (coupon.value / 100)
      : Math.min(subtotalSar, coupon.value);
  const capped =
    coupon.maxDiscountSar && coupon.maxDiscountSar > 0
      ? Math.min(raw, coupon.maxDiscountSar)
      : raw;
  return {
    meetsMin,
    discountSar: roundMoney(capped, 'sar'),
  };
}

export function buildPurchasingBatchTemplate(params: {
  batch: CouponSplitBatch;
  couponCode: string;
  staffPrimaryName?: string;
  staffSecondaryName?: string;
  brandLabel?: string;
}): string {
  const {
    batch,
    couponCode,
    staffPrimaryName = 'عبدالله عبدالعالم',
    staffSecondaryName = 'فراس عبدالعالم',
    brandLabel = 'yemenseloo',
  } = params;
  const codesText = batch.shortCodes.join(', ');
  return [
    `🅰️ | ${staffPrimaryName} + ${brandLabel} + ${staffSecondaryName} | ${batch.piecesCount} 🔢 (كود: ${couponCode || batch.couponCode || 'OPEN0'})`,
    `${codesText} :📑 | ${batch.piecesCount} 🧶 | ${batch.netSar.toFixed(2)} 💰 | 🔢`,
    '',
    `👑 حساب التقسيم: \`${batch.splitAccountTag || 'S12'}\``,
    '',
    batch.shareUrl || 'https://m.shein.com/ar/',
  ].join('\n');
}

export function buildCouponSortManifestText(params: {
  couponCode: string;
  accountTag: string;
  sheinOrderRef?: string;
  trackingNo?: string;
  items: PurchasingBatchItem[];
  subtotalSar: number;
  discountSar: number;
  netSar: number;
}): string {
  const {
    couponCode,
    accountTag,
    sheinOrderRef,
    trackingNo,
    items,
    subtotalSar,
    discountSar,
    netSar,
  } = params;
  const totalPieces = items.reduce((s, it) => s + it.qty, 0);
  const sortedPieces = items
    .filter((it) => it.sortStatus === 'sorted')
    .reduce((s, it) => s + it.qty, 0);

  const lines: string[] = [
    `📦 كشف فرز وشراء كوبون: ${couponCode} | حساب: ${accountTag}`,
    sheinOrderRef ? `🧾 رقم طلب شي إن: ${sheinOrderRef}` : '',
    trackingNo ? `🚚 رقم التتبع/البوليصة: ${trackingNo}` : '',
    `📊 القطع: ${totalPieces} (مفروز: ${sortedPieces}) | قبل الخصم: ${subtotalSar.toFixed(2)} ر.س | الخصم: -${discountSar.toFixed(2)} ر.س | الصافي: ${netSar.toFixed(2)} ر.س`,
    '──────────────────────────',
  ].filter(Boolean);

  items.forEach((it, i) => {
    const statusLabel =
      it.sortStatus === 'sorted' ? '✓ مفروز' : it.sortStatus === 'missing' ? '✕ ناقص' : '○ بانتظار الفرز';
    const meta = [it.color, it.size].filter(Boolean).join(' / ');
    lines.push(
      `${i + 1}. [${it.shortCode}] ×${it.qty} · ${it.title}${meta ? ` (${meta})` : ''} · #${it.goodsId} · ${statusLabel}`,
    );
  });

  return lines.join('\n');
}

function packLinesIntoBatches(params: {
  lines: PurchasingBatchItem[];
  coupon: Coupon;
  maxBatchSar: number;
  maxPiecesPerBatch: number;
  strategy: CouponSplitStrategy;
  distributionMode: MultiCouponDistributionMode;
  splitAccountTag: string;
  startingBatchNumber: number;
}): CouponSplitBatch[] {
  const {
    lines,
    coupon,
    maxBatchSar,
    maxPiecesPerBatch,
    strategy,
    distributionMode,
    splitAccountTag,
    startingBatchNumber,
  } = params;

  if (lines.length === 0) return [];

  const safeMaxPieces =
    strategy === 'fewest_shipments'
      ? Math.max(1, Math.min(99, maxPiecesPerBatch || 99))
      : strategy === 'max_discount'
      ? Math.max(1, Math.min(99, maxPiecesPerBatch || 40))
      : Math.max(1, Math.min(99, maxPiecesPerBatch || 99));

  const orderedLines = [...lines];
  if (strategy === 'max_discount') {
    orderedLines.sort((a, b) => b.unitPriceSar * b.qty - a.unitPriceSar * a.qty);
  }

  const targetCapSar =
    strategy === 'fewest_shipments'
      ? Math.max(maxBatchSar || 1800, coupon.minOrderSar || 0, 1200)
      : strategy === 'max_discount'
      ? coupon.minOrderSar > 0
        ? Math.max(coupon.minOrderSar * 1.15, coupon.minOrderSar + 25)
        : maxBatchSar > 0
        ? Math.min(maxBatchSar, 380)
        : 350
      : maxBatchSar > 0
      ? maxBatchSar
      : coupon.minOrderSar > 0
      ? Math.max(coupon.minOrderSar * 1.35, coupon.minOrderSar)
      : 450;

  const batches: PurchasingBatchItem[][] = [];
  let current: PurchasingBatchItem[] = [];
  let currentSar = 0;
  let currentPieces = 0;

  for (const line of orderedLines) {
    const lineTotal = line.unitPriceSar * line.qty;
    const wouldExceedPieces = currentPieces + line.qty > safeMaxPieces && current.length > 0;
    const wouldExceedCap =
      strategy === 'max_discount'
        ? currentSar >= (coupon.minOrderSar > 0 ? coupon.minOrderSar : targetCapSar) &&
          currentSar + lineTotal > targetCapSar &&
          current.length > 0
        : currentSar + lineTotal > targetCapSar && current.length > 0;

    if (wouldExceedPieces || wouldExceedCap) {
      batches.push(current);
      current = [];
      currentSar = 0;
      currentPieces = 0;
    }
    current.push(line);
    currentSar += lineTotal;
    currentPieces += line.qty;
  }
  if (current.length > 0) batches.push(current);

  const preferredTag = (coupon.preferredAccountTag || splitAccountTag || 'S12').trim();
  const accountPrefix = preferredTag.replace(/\d+$/, '') || 'S';
  const baseNum = Number(preferredTag.replace(/\D+/g, '')) || 12;

  return batches.map((items, idx) => {
    const subtotalSar = roundMoney(
      items.reduce((s, it) => s + it.unitPriceSar * it.qty, 0),
      'sar',
    );
    const piecesCount = items.reduce((s, it) => s + it.qty, 0);
    const { meetsMin, discountSar } = computeCouponDiscountForSubtotal(subtotalSar, coupon);
    const netSar = roundMoney(Math.max(0, subtotalSar - discountSar), 'sar');
    const shortCodes = Array.from(new Set(items.map((it) => it.shortCode)));
    const shareUrl = buildFullCartShareUrl(
      items.map((it) => ({
        goodsId: it.goodsId,
        title: it.title,
        quantity: it.qty,
        unitPriceSar: it.unitPriceSar,
        color: it.color,
        size: it.size,
        productUrl: it.productUrl,
        imageUrl: it.imageUrl,
      })),
    );
    const assignedTag = idx === 0 ? preferredTag : `${accountPrefix}${baseNum + idx}`;
    return {
      batchIndex: startingBatchNumber + idx,
      couponCode: coupon.code,
      items: items.map((it) => ({ ...it, appliedCouponCode: coupon.code })),
      shortCodes,
      piecesCount,
      subtotalSar,
      discountSar,
      netSar,
      shareUrl,
      meetsCouponMin: meetsMin,
      splitAccountTag: assignedTag,
      strategyUsed: strategy,
      distributionMode,
    };
  });
}

export function splitOrdersAcrossMultipleCoupons(params: {
  orders: Order[];
  coupons: Coupon[];
  distributionMode?: MultiCouponDistributionMode;
  strategy?: CouponSplitStrategy;
  maxBatchSar?: number;
  maxPiecesPerBatch?: number;
  excludedItemKeys?: Set<string>;
  sheinRejectedByCoupon?: Record<string, string[]>;
  manualAssignments?: Record<string, string>;
  splitAccountTag?: string;
}): MultiCouponSplitResult {
  const {
    orders,
    coupons,
    distributionMode = 'max_savings',
    strategy = 'balanced',
    maxBatchSar = 0,
    maxPiecesPerBatch = 99,
    excludedItemKeys,
    sheinRejectedByCoupon,
    manualAssignments,
    splitAccountTag = 'S12',
  } = params;

  const baseLines: Array<PurchasingBatchItem & { nonRefundable?: boolean }> = [];
  orders.forEach((o) => {
    const shortCode = getOrderShortCode(o.orderNo);
    o.items.forEach((it, idx) => {
      const itemKey = `${o.id}::${it.goodsId}::${idx}`;
      if (excludedItemKeys?.has(itemKey)) return;
      baseLines.push({
        itemKey,
        goodsId: it.goodsId,
        title: it.title,
        qty: it.qty,
        unitPriceSar: it.unitPriceSar,
        color: it.color || '',
        size: it.size || '',
        productUrl:
          it.productUrl ||
          (it.goodsId ? `https://m.shein.com/ar/pdsearch/${it.goodsId}/` : ''),
        imageUrl: it.imageUrl || '',
        orderId: o.id,
        orderNo: o.orderNo,
        shortCode,
        customerName: o.address.receiverName || 'عميل يمن سيلو',
        appliedCouponCode: '',
        sortStatus: 'pending',
        nonRefundable: it.nonRefundable,
      });
    });
  });

  const activeList = coupons.length > 0 ? coupons : [];
  if (baseLines.length === 0 || activeList.length === 0) {
    return {
      batches: [],
      trays: [],
      unassignedItems: [],
      stageSummary: {
        totalLines: baseLines.length,
        eligibleAssignedLines: 0,
        ruleExcludedLines: 0,
        sheinRejectedLines: 0,
      },
    };
  }

  // Order coupons cleanly for priority waterfall: explicit priority -> non-open stronger discounts -> open coupon last
  const orderedCoupons = [...activeList].sort((a, b) => {
    const pa = a.priority ?? (a.minOrderSar <= 0 ? 50 : 10);
    const pb = b.priority ?? (b.minOrderSar <= 0 ? 50 : 10);
    if (pa !== pb) return pa - pb;
    const scoreA = a.type === 'percent' ? a.value : a.value / Math.max(100, a.minOrderSar || 200) * 100;
    const scoreB = b.type === 'percent' ? b.value : b.value / Math.max(100, b.minOrderSar || 200) * 100;
    return scoreB - scoreA;
  });

  const bucketByCoupon = new Map<string, PurchasingBatchItem[]>();
  const excludedCountByCoupon = new Map<string, number>();
  orderedCoupons.forEach((c) => {
    bucketByCoupon.set(c.code, []);
    excludedCountByCoupon.set(c.code, 0);
  });

  const unassignedItems: UnassignedCouponItem[] = [];
  let ruleExcludedLines = 0;
  let sheinRejectedLines = 0;

  // Running coupon totals for priority waterfall & max_discount caps
  const runningSarByCoupon = new Map<string, number>();
  const runningPiecesByCoupon = new Map<string, number>();
  orderedCoupons.forEach((c) => {
    runningSarByCoupon.set(c.code, 0);
    runningPiecesByCoupon.set(c.code, 0);
  });

  const estimateItemSavingsWithCoupon = (lineTotal: number, c: Coupon): number => {
    if (lineTotal <= 0) return 0;
    if (c.type === 'percent') {
      const est = lineTotal * (c.value / 100);
      return c.maxDiscountSar && c.maxDiscountSar > 0
        ? Math.min(est, c.maxDiscountSar * 0.45)
        : est;
    }
    const baseTarget = Math.max(lineTotal, c.minOrderSar || 250);
    return (lineTotal / baseTarget) * c.value;
  };

  for (const line of baseLines) {
    const manualCode = manualAssignments?.[line.itemKey];
    const lineTotal = line.unitPriceSar * line.qty;

    // Evaluate line across all active coupons
    const evals = orderedCoupons.map((c) => ({
      coupon: c,
      check: evaluateItemCouponEligibility(line, c, sheinRejectedByCoupon),
    }));

    evals.forEach(({ coupon, check }) => {
      if (!check.eligible) {
        excludedCountByCoupon.set(coupon.code, (excludedCountByCoupon.get(coupon.code) || 0) + 1);
      }
    });

    const eligibleCoupons = evals.filter((e) => e.check.eligible);

    // If user manually moved item to a specific coupon tray
    if (manualCode && bucketByCoupon.has(manualCode)) {
      const manualEval = evals.find((e) => e.coupon.code === manualCode);
      if (manualEval?.check.eligible) {
        bucketByCoupon.get(manualCode)!.push({
          ...line,
          appliedCouponCode: manualCode,
          eligibilityReasonAr: `معين يدوياً إلى ${manualCode}`,
        });
        runningSarByCoupon.set(manualCode, (runningSarByCoupon.get(manualCode) || 0) + lineTotal);
        runningPiecesByCoupon.set(manualCode, (runningPiecesByCoupon.get(manualCode) || 0) + line.qty);
        continue;
      }
    }

    if (eligibleCoupons.length === 0) {
      const anyStage3 = evals.some((e) => e.check.stage === 3);
      if (anyStage3) sheinRejectedLines += 1;
      else ruleExcludedLines += 1;
      unassignedItems.push({
        ...line,
        appliedCouponCode: '',
        reasonAr: evals.map((e) => e.check.reasonAr).join(' · '),
        rejectedCoupons: evals.map((e) => e.coupon.code),
      });
      continue;
    }

    let chosenCoupon: Coupon = eligibleCoupons[0].coupon;

    if (distributionMode === 'max_savings') {
      eligibleCoupons.sort((a, b) => {
        const savB = estimateItemSavingsWithCoupon(lineTotal, b.coupon);
        const savA = estimateItemSavingsWithCoupon(lineTotal, a.coupon);
        if (Math.abs(savB - savA) > 0.05) return savB - savA;
        return (a.coupon.priority ?? 20) - (b.coupon.priority ?? 20);
      });
      chosenCoupon = eligibleCoupons[0].coupon;
    } else if (distributionMode === 'priority_waterfall') {
      const capPieces = Math.max(1, Math.min(99, maxPiecesPerBatch || 99));
      const found = eligibleCoupons.find(({ coupon }) => {
        const curSar = runningSarByCoupon.get(coupon.code) || 0;
        const curPcs = runningPiecesByCoupon.get(coupon.code) || 0;
        const capSar = maxBatchSar > 0 ? maxBatchSar : coupon.minOrderSar > 0 ? coupon.minOrderSar * 1.6 : 600;
        return curPcs + line.qty <= capPieces && (curSar < capSar || eligibleCoupons.length === 1);
      });
      chosenCoupon = (found || eligibleCoupons[eligibleCoupons.length - 1]).coupon;
    } else {
      // 'manual' mode without explicit override defaults to first eligible coupon so nothing gets lost
      chosenCoupon = eligibleCoupons[0].coupon;
    }

    bucketByCoupon.get(chosenCoupon.code)!.push({
      ...line,
      appliedCouponCode: chosenCoupon.code,
      eligibilityReasonAr:
        evals.length > eligibleCoupons.length
          ? `تم استبعادها من كوبون آخر وتوجيهها إلى ${chosenCoupon.code}`
          : `مشمولة بكوبون ${chosenCoupon.code}`,
    });
    runningSarByCoupon.set(
      chosenCoupon.code,
      (runningSarByCoupon.get(chosenCoupon.code) || 0) + lineTotal,
    );
    runningPiecesByCoupon.set(
      chosenCoupon.code,
      (runningPiecesByCoupon.get(chosenCoupon.code) || 0) + line.qty,
    );
  }

  const allBatches: CouponSplitBatch[] = [];
  const trays: PerCouponTraySummary[] = [];
  let nextBatchIdx = 1;

  orderedCoupons.forEach((coupon, couponIdx) => {
    const items = bucketByCoupon.get(coupon.code) || [];
    const defaultPrefix = splitAccountTag.replace(/\d+$/, '') || 'S';
    const defaultNum = (Number(splitAccountTag.replace(/\D+/g, '')) || 12) + couponIdx;
    const trayTag = coupon.preferredAccountTag?.trim() || `${defaultPrefix}${defaultNum}`;
    const batches = packLinesIntoBatches({
      lines: items,
      coupon,
      maxBatchSar,
      maxPiecesPerBatch,
      strategy,
      distributionMode,
      splitAccountTag: trayTag,
      startingBatchNumber: nextBatchIdx,
    });
    nextBatchIdx += batches.length;
    allBatches.push(...batches);

    trays.push({
      coupon,
      batches,
      totalPieces: batches.reduce((s, b) => s + b.piecesCount, 0),
      totalSubtotalSar: roundMoney(
        batches.reduce((s, b) => s + b.subtotalSar, 0),
        'sar',
      ),
      totalDiscountSar: roundMoney(
        batches.reduce((s, b) => s + b.discountSar, 0),
        'sar',
      ),
      totalNetSar: roundMoney(
        batches.reduce((s, b) => s + b.netSar, 0),
        'sar',
      ),
      excludedCount: excludedCountByCoupon.get(coupon.code) || 0,
    });
  });

  return {
    batches: allBatches,
    trays,
    unassignedItems,
    stageSummary: {
      totalLines: baseLines.length,
      eligibleAssignedLines: baseLines.length - unassignedItems.length,
      ruleExcludedLines,
      sheinRejectedLines,
    },
  };
}

export function splitOrdersIntoCouponBatches(params: {
  orders: Order[];
  coupon: Coupon;
  maxBatchSar?: number;
  maxPiecesPerBatch?: number;
  strategy?: CouponSplitStrategy;
  excludedItemKeys?: Set<string>;
  splitAccountTag?: string;
}): CouponSplitBatch[] {
  return splitOrdersAcrossMultipleCoupons({
    orders: params.orders,
    coupons: [params.coupon],
    distributionMode: 'priority_waterfall',
    strategy: params.strategy,
    maxBatchSar: params.maxBatchSar,
    maxPiecesPerBatch: params.maxPiecesPerBatch,
    excludedItemKeys: params.excludedItemKeys,
    splitAccountTag: params.splitAccountTag,
  }).batches;
}

export interface NetMissingRefundResult {
  grossSar: number;
  couponShareSar: number;
  netSar: number;
  usedExactProRata: boolean;
}

/**
 * Computes net refund for a missing/out-of-stock order item after subtracting
 * its pro-rata coupon share so missing items are never refunded at gross price.
 */
export function computeNetMissingRefundSar(params: {
  order: Pick<
    Order,
    'items' | 'discountSar' | 'subtotalSar' | 'eligibleSubtotalSar' | 'itemDiscounts'
  >;
  item: Order['items'][number];
  qty: number;
}): NetMissingRefundResult {
  const { order, item, qty } = params;
  const safeQty = Math.max(0, Math.min(item.qty || 1, qty));
  const grossSar = roundMoney(item.unitPriceSar * safeQty, 'sar');
  if (grossSar <= 0 || (order.discountSar || 0) <= 0) {
    return { grossSar, couponShareSar: 0, netSar: grossSar, usedExactProRata: true };
  }

  const map = order.itemDiscounts || {};
  const variantKey =
    item.variantKey ||
    `${item.goodsId || ''}|${item.color || ''}|${item.size || ''}`;
  const fullLineDis =
    (variantKey && map[variantKey]) ??
    (item.goodsId ? map[item.goodsId] : undefined);

  if (typeof fullLineDis === 'number' && fullLineDis > 0 && item.qty > 0) {
    const share = Math.min(
      grossSar,
      roundMoney(fullLineDis * (safeQty / item.qty), 'sar'),
    );
    return {
      grossSar,
      couponShareSar: share,
      netSar: roundMoney(Math.max(0, grossSar - share), 'sar'),
      usedExactProRata: true,
    };
  }

  const lower = (item.title || '').toLowerCase();
  const isFlashExcluded =
    Boolean(item.isFlashOrExcluded) ||
    /عرض\s*سريع|فلاش|تصفية|flash|clearance/i.test(lower);
  if (isFlashExcluded) {
    return { grossSar, couponShareSar: 0, netSar: grossSar, usedExactProRata: true };
  }

  const itemsEligibleFallback = order.items
    .filter(
      (x) =>
        !x.isFlashOrExcluded &&
        !/عرض\s*سريع|فلاش|تصفية|flash|clearance/i.test((x.title || '').toLowerCase()),
    )
    .reduce((s, x) => s + x.unitPriceSar * x.qty, 0);
  const denom =
    (order.eligibleSubtotalSar && order.eligibleSubtotalSar > 0
      ? order.eligibleSubtotalSar
      : itemsEligibleFallback) ||
    order.subtotalSar ||
    0;

  if (denom <= 0) {
    return { grossSar, couponShareSar: 0, netSar: grossSar, usedExactProRata: false };
  }

  const share = Math.min(
    grossSar,
    roundMoney((grossSar / denom) * order.discountSar, 'sar'),
  );
  return {
    grossSar,
    couponShareSar: share,
    netSar: roundMoney(Math.max(0, grossSar - share), 'sar'),
    usedExactProRata: false,
  };
}

export const OFFLINE_SORT_QUEUE_KEY = 'seloo_offline_sort_queue_v1';

export interface OfflineSortQueueAction {
  id: string;
  batchId: string;
  itemKey: string;
  status: 'pending' | 'sorted' | 'missing';
  scanMethod: 'camera' | 'manual';
  staffName: string;
  queuedAt: string;
}

export function loadOfflineSortQueue(): OfflineSortQueueAction[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_SORT_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineSortQueueAction[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineSortAction(action: OfflineSortQueueAction): OfflineSortQueueAction[] {
  const prev = loadOfflineSortQueue().filter(
    (x) => !(x.batchId === action.batchId && x.itemKey === action.itemKey),
  );
  const next = [action, ...prev];
  try {
    window.localStorage.setItem(OFFLINE_SORT_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

export function clearOfflineSortQueue(): void {
  try {
    window.localStorage.removeItem(OFFLINE_SORT_QUEUE_KEY);
  } catch {
    // ignore
  }
}

export interface KsaShipmentWeight {
  id: string;
  pieces: number;
}

export interface KsaTripAllocation {
  costByIdSar: Record<string, number>;
  costPerPieceSar: number;
  totalPieces: number;
}

export function allocateKsaTripCosts(params: {
  totalCostSar: number;
  shipments: KsaShipmentWeight[];
  mode?: 'by_pieces' | 'equal';
}): KsaTripAllocation {
  const { totalCostSar, shipments, mode = 'by_pieces' } = params;
  if (!shipments || shipments.length === 0) {
    return { costByIdSar: {}, costPerPieceSar: 0, totalPieces: 0 };
  }
  const totalPieces = shipments.reduce(
    (sum, s) => sum + (s.pieces > 0 ? Math.floor(s.pieces) : 0),
    0,
  );
  const cleanCost = Number.isFinite(totalCostSar) && totalCostSar > 0 ? totalCostSar : 0;
  const totalHalala = Math.round(cleanCost * 100);
  if (totalHalala <= 0) {
    const zeroMap: Record<string, number> = {};
    shipments.forEach((s) => {
      zeroMap[s.id] = 0;
    });
    return { costByIdSar: zeroMap, costPerPieceSar: 0, totalPieces };
  }

  const weights = shipments.map((s) =>
    mode === 'equal' ? 1 : s.pieces > 0 ? Math.floor(s.pieces) : 1,
  );
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const safeDenom = weightSum > 0 ? weightSum : shipments.length;

  const rawShares = weights.map((w) => (totalHalala * w) / safeDenom);
  const floorShares = rawShares.map((v) => Math.floor(v));
  let remainder = totalHalala - floorShares.reduce((a, b) => a + b, 0);

  const indices = shipments.map((_, i) => i).sort(
    (a, b) => rawShares[b] - floorShares[b] - (rawShares[a] - floorShares[a]),
  );
  for (let i = 0; i < indices.length && remainder > 0; i++) {
    floorShares[indices[i]] += 1;
    remainder -= 1;
  }

  const costByIdSar: Record<string, number> = {};
  shipments.forEach((s, idx) => {
    costByIdSar[s.id] = floorShares[idx] / 100;
  });
  const costPerPieceSar =
    totalPieces > 0 ? Math.round((cleanCost / totalPieces) * 100) / 100 : 0;
  return { costByIdSar, costPerPieceSar, totalPieces };
}

export interface CourierCashNetSummary {
  grossCollected: number;
  commissionAmount: number;
  netHandoverAmount: number;
}

export function computeCourierCashNet(params: {
  collectedAmount: number;
  commissionAmount?: number;
  commissionRate?: number;
}): CourierCashNetSummary {
  const gross =
    Number.isFinite(params.collectedAmount) && params.collectedAmount > 0
      ? params.collectedAmount
      : 0;
  let comm =
    params.commissionAmount && params.commissionAmount > 0
      ? params.commissionAmount
      : params.commissionRate && params.commissionRate > 0
      ? gross * (params.commissionRate / 100)
      : 0;
  if (!Number.isFinite(comm) || comm < 0) comm = 0;
  if (comm > gross) comm = gross;
  const roundedGross = Math.round(gross * 100) / 100;
  const roundedComm = Math.round(comm * 100) / 100;
  const roundedNet =
    Math.round(Math.max(0, roundedGross - roundedComm) * 100) / 100;
  return {
    grossCollected: roundedGross,
    commissionAmount: roundedComm,
    netHandoverAmount: roundedNet,
  };
}





