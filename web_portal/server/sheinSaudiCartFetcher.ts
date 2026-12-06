export interface SaudiExtractedCartRow {
  goodsId: string;
  title: string;
  imageUrl: string;
  priceSar: number;
  retailPriceSar?: number;
  quantity: number;
  color: string;
  size: string;
  productUrl: string;
  priceSource: 'web_estimated';
}

export const SAUDI_SHEIN_COOKIE_STRING =
  'site_uid=ar; language=ar; currency=SAR; cookie_currency=SAR; country=SA; cookie_country=SA; countryId=187; LocalSite=ar';

export function buildSaudiSheinHeaders(extraCookie = ''): Record<string, string> {
  const cookie = extraCookie
    ? `${SAUDI_SHEIN_COOKIE_STRING}; ${extraCookie}`
    : SAUDI_SHEIN_COOKIE_STRING;
  return {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.7',
    AppCurrency: 'SAR',
    AppLanguage: 'ar',
    Cookie: cookie,
  };
}

export function isSheinSharedCartInput(raw: string): boolean {
  const t = String(raw || '').toLowerCase();
  return (
    t.includes('onelink.shein.com') ||
    /[?&#]shc=/.test(t) ||
    /group_?id|share_?id/.test(t) ||
    t.includes('/cart/share')
  );
}

export function extractGroupIdAndShc(rawText: string): {
  groupId: string;
  shc: string;
} {
  const candidates: string[] = [rawText];
  try {
    candidates.push(decodeURIComponent(rawText));
  } catch {
    // ignore malformed encoding
  }
  try {
    candidates.push(decodeURIComponent(candidates[candidates.length - 1]));
  } catch {
    // ignore malformed encoding
  }

  let groupId = '';
  let shc = '';
  for (const cand of candidates) {
    if (!groupId) {
      const m =
        cand.match(/(?:group_?[Ii]d|share_?[Ii]d)(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_]){0,16}(\d{6,})/i) ||
        cand.match(/\/cart\/share(?:\/landing)?\/(\d{6,})/i);
      if (m?.[1]) groupId = m[1];
    }
    if (!shc) {
      const sm = cand.match(/shc(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_]){0,16}([0-9A-Za-z_]{4,})/i);
      if (sm?.[1]) shc = sm[1];
    }
  }
  return { groupId, shc };
}

export function forceSaudiArSheinDomain(rawUrl: string, fallbackText = ''): string {
  const { groupId, shc } = extractGroupIdAndShc(`${rawUrl} ${fallbackText}`);
  if (groupId) {
    const base = `https://ar.shein.com/cart/share/landing?group_id=${encodeURIComponent(groupId)}&currency=SAR&lang=ar`;
    return shc ? `${base}&shc=${encodeURIComponent(shc)}` : base;
  }
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host.includes('onelink.shein.com')) return rawUrl;
    if (host === 'shein.com' || host.endsWith('.shein.com')) {
      u.protocol = 'https:';
      u.hostname = 'ar.shein.com';
      if (u.pathname === '/ar' || u.pathname === '/ar/') {
        u.pathname = '/';
      } else if (u.pathname.startsWith('/ar/')) {
        u.pathname = u.pathname.slice(3);
      }
      if (!u.searchParams.has('currency')) u.searchParams.set('currency', 'SAR');
      if (!u.searchParams.has('lang')) u.searchParams.set('lang', 'ar');
      return u.toString();
    }
  } catch {
    // keep rawUrl
  }
  return rawUrl;
}

function normalizeSaudiImg(raw: unknown): string {
  let u = String(raw || '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .trim();
  if (!u) return '';
  if (u.startsWith('//')) u = `https:${u}`;
  if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
  if (!/^https?:\/\//i.test(u)) {
    u = u.startsWith('/') ? `https://img.ltwebstatic.com${u}` : `https://img.ltwebstatic.com/${u}`;
  }
  return u;
}

function parseDirectSarAmount(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 && val < 50000 ? val : 0;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    return (
      parseDirectSarAmount(obj.srAmount) ||
      parseDirectSarAmount(obj.sarAmount) ||
      parseDirectSarAmount(obj.amount) ||
      parseDirectSarAmount(obj.price) ||
      parseDirectSarAmount(obj.value) ||
      parseDirectSarAmount(obj.salePrice) ||
      parseDirectSarAmount(obj.amountWithSymbol)
    );
  }
  const cleaned = String(val)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/,/g, '')
    .replace(/[^0-9.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 && n < 50000 ? n : 0;
}

function pickDirectSaudiDiscountedPrice(it: Record<string, unknown>): {
  priceSar: number;
  retailPriceSar?: number;
} {
  const promoCandidates = [
    parseDirectSarAmount(it.promotionPrice),
    parseDirectSarAmount(it.specialPrice),
    parseDirectSarAmount(it.discountPrice),
    parseDirectSarAmount(it.couponPrice),
    parseDirectSarAmount(it.campaignPrice),
    parseDirectSarAmount(it.flashSalePrice),
    parseDirectSarAmount(it.salePrice),
    parseDirectSarAmount(it.sku_sale_price),
    parseDirectSarAmount(it.skuSalePrice),
    parseDirectSarAmount(it.skuPrice),
    parseDirectSarAmount(it.srPrice),
    parseDirectSarAmount(it.sarPrice),
    parseDirectSarAmount(
      ((it.priceData as Record<string, unknown> | undefined)?.unitPrice as Record<string, unknown> | undefined)?.price,
    ),
    parseDirectSarAmount(
      (it.showUnitPriceInfo as Record<string, unknown> | undefined)?.price,
    ),
    parseDirectSarAmount(it.unitPrice),
    parseDirectSarAmount(it.nowPrice),
    parseDirectSarAmount(it.finalPrice),
    parseDirectSarAmount(it.currentPrice),
    parseDirectSarAmount(it.activityPrice),
  ].filter((n) => n > 0);

  const skuInfo = it.skuInfo as Record<string, unknown> | undefined;
  if (skuInfo) {
    const sp =
      parseDirectSarAmount(skuInfo.salePrice) ||
      parseDirectSarAmount(skuInfo.promotionPrice) ||
      parseDirectSarAmount(skuInfo.price);
    if (sp > 0) promoCandidates.push(sp);
  }

  const retailCandidates = [
    parseDirectSarAmount(it.retailPrice),
    parseDirectSarAmount(it.originPrice),
    parseDirectSarAmount(it.marketPrice),
    parseDirectSarAmount(it.goods_price),
    parseDirectSarAmount(it.price),
  ].filter((n) => n > 0);

  const retailPriceSar = retailCandidates.length > 0 ? Math.max(...retailCandidates) : undefined;
  const priceSar =
    promoCandidates.length > 0
      ? Math.min(...promoCandidates)
      : retailCandidates.length > 0
      ? Math.min(...retailCandidates)
      : 0;

  return {
    priceSar,
    retailPriceSar: retailPriceSar && retailPriceSar > priceSar + 0.01 ? retailPriceSar : undefined,
  };
}

function mapBffProductToRow(raw: unknown): SaudiExtractedCartRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const it = raw as Record<string, unknown>;
  const goodsId = String(it.goods_id ?? it.goodsId ?? '').trim();
  if (!/^\d{5,12}$/.test(goodsId)) return null;

  const { priceSar, retailPriceSar } = pickDirectSaudiDiscountedPrice(it);
  const title = String(it.goods_name ?? it.goodsName ?? it.goodsTitle ?? '').trim();
  const imageUrl = normalizeSaudiImg(
    it.goods_img ?? it.goodsImg ?? it.original_img ?? it.goodsThumb ?? it.imageUrl,
  );
  if (!title && priceSar <= 0 && !imageUrl) return null;

  const rawQty = Number(it.goods_num ?? it.quantity ?? it.qty ?? it.buy_num ?? it.cartNum ?? 1);
  const quantity = Math.max(1, Math.min(99, Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1));

  const attrs = String(it.goodsAttr ?? '').trim();
  const parts = attrs.split('/').map((s) => s.trim()).filter(Boolean);
  const color = String(it.color_name ?? it.color ?? parts[0] ?? '')
    .replace(/^(?:اللون|لون)\s*[:：]\s*/, '')
    .trim();
  const size = String(it.size ?? parts[1] ?? '').trim();

  return {
    goodsId,
    title: (title || `منتج SHEIN #${goodsId}`).slice(0, 220),
    imageUrl,
    priceSar,
    retailPriceSar,
    quantity,
    color,
    size,
    productUrl: `https://ar.shein.com/-p-${goodsId}.html`,
    priceSource: 'web_estimated',
  };
}

export async function fetchSaudiSharedCartViaBff(params: {
  groupId: string;
  landingUrl: string;
  sessionCookies?: string;
}): Promise<SaudiExtractedCartRow[]> {
  const { groupId, landingUrl, sessionCookies = '' } = params;
  if (!groupId) return [];

  const apiUrl = 'https://ar.shein.com/bff-api/order/cart/share/landing?_ver=1.1.8&_lang=ar';
  const headers: Record<string, string> = {
    ...buildSaudiSheinHeaders(sessionCookies),
    'Content-Type': 'application/json',
    Accept: 'application/json, text/plain, */*',
    Origin: 'https://ar.shein.com',
    Referer: landingUrl,
  };

  const rows: SaudiExtractedCartRow[] = [];
  const seen = new Set<string>();

  const collectNode = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const listKeys = [
      'normalProducts',
      'goodsList',
      'productList',
      'shareGoods',
      'groupGoods',
      'cartList',
      'validProducts',
      'cartShareList',
      'shareList',
      'items',
    ];
    for (const key of listKeys) {
      const list = obj[key];
      if (!Array.isArray(list)) continue;
      for (const raw of list) {
        const mapped = mapBffProductToRow(raw);
        if (!mapped) continue;
        const dedupeKey = `${mapped.goodsId}::${mapped.color}::${mapped.size}`;
        if (!seen.has(dedupeKey) && rows.length < 99) {
          seen.add(dedupeKey);
          rows.push(mapped);
        }
      }
    }
  };

  try {
    for (let page = 1; page <= 4 && rows.length < 99; page++) {
      const bodyPayload =
        page === 1
          ? { groupId, localCountry: 'SA', userLocalSizeCountry: '' }
          : { groupId, localCountry: 'SA', userLocalSizeCountry: '', page, pageSize: 50 };
      const resp = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(6500),
      });
      if (!resp.ok) break;
      const json = (await resp.json().catch(() => null)) as {
        code?: string | number;
        info?: Record<string, unknown>;
      } | null;
      if (!json || String(json.code) !== '0' || !json.info) break;

      const before = rows.length;
      collectNode(json.info);
      collectNode(json.info.shareInfo);
      collectNode(json.info.cartInfo);
      collectNode(json.info.data);

      const hasMore = Boolean(json.info.hasMore);
      if (!hasMore || rows.length === before) break;
    }
  } catch {
    // Fallback gracefully to HTML parsing in /api/shein-cart
  }

  return rows;
}
