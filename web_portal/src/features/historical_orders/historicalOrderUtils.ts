export type HistoricalStatus = 'verifying' | 'processing' | 'shipped' | 'outForDelivery';
export type HistoricalCurrency = 'sar' | 'north' | 'south' | 'usd';

export const HISTORICAL_ALLOWED_STATUSES: HistoricalStatus[] = [
  'verifying',
  'processing',
  'shipped',
  'outForDelivery',
];

export const DEFAULT_RATES: Record<HistoricalCurrency, number> = {
  sar: 1,
  north: 140,
  south: 413,
  usd: 1 / 3.75,
};

export function normalizePreviousOrderRef(raw: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  let converted = '';
  for (const ch of raw.trim()) {
    const idx = arabicDigits.indexOf(ch);
    converted += idx >= 0 ? String(idx) : ch;
  }
  return converted
    .toUpperCase()
    .replace(/[\s_.]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeYemenPhoneDigits(rawPhone: string): string {
  let digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('967')) return digits;
  if (digits.startsWith('0') && digits.length >= 9) return `967${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('7')) return `967${digits}`;
  return digits;
}

export function last4FromSku(rawSku: string): string {
  const clean = rawSku.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.length >= 4 ? clean.slice(-4) : '';
}

/** استخراج آخر 4 أرقام من حقل SKU الحقيقي فقط (يستبعد goodsId صراحة). */
export function extractSkuLast4FromText(rawText: string): string[] {
  const found = new Set<string>();
  if (!rawText.trim()) return [];

  const jsonRx = /"(?:sku|goods_sn|sku_code|skuCode|product_sn)"\s*:\s*"([A-Za-z0-9_-]{5,32})"/gi;
  let m: RegExpExecArray | null;
  while ((m = jsonRx.exec(rawText)) !== null) {
    const l4 = last4FromSku(m[1]);
    if (l4) found.add(l4);
  }

  const qsRx = /[?&](?:sku|goods_sn|sku_code|skuCode)=([A-Za-z0-9_-]{5,32})/gi;
  while ((m = qsRx.exec(rawText)) !== null) {
    const l4 = last4FromSku(m[1]);
    if (l4) found.add(l4);
  }

  const sheinSkuRx = /\b([A-Za-z]{2}\d{6,16}[A-Za-z0-9]*)\b/g;
  while ((m = sheinSkuRx.exec(rawText)) !== null) {
    const l4 = last4FromSku(m[1]);
    if (l4) found.add(l4);
  }

  return Array.from(found);
}

export function calculateManualDiffRatio(manualLocal: number, autoLocal: number): number {
  if (manualLocal <= 0) return 0;
  return Math.abs(manualLocal - autoLocal) / manualLocal;
}

export function computeHistoricalTotals(params: {
  totalSar: number;
  paidTotalLocal: number;
  currency: HistoricalCurrency;
  exchangeRate: number;
  manualTotalLocal?: number | null;
}) {
  const rate = params.currency === 'sar' ? 1 : params.exchangeRate;
  const autoTotalLocal =
    params.currency === 'sar'
      ? Math.round(params.totalSar * 100) / 100
      : Math.round(params.totalSar * rate * 100) / 100;
  const hasManual =
    typeof params.manualTotalLocal === 'number' &&
    Number.isFinite(params.manualTotalLocal) &&
    params.manualTotalLocal > 0;
  const totalLocal = hasManual
    ? Math.round((params.manualTotalLocal as number) * 100) / 100
    : autoTotalLocal;
  const diffRatio = hasManual ? calculateManualDiffRatio(totalLocal, autoTotalLocal) : 0;
  const remainingLocal = Math.max(0, totalLocal - params.paidTotalLocal);
  const paymentPlan = params.paidTotalLocal >= totalLocal ? 'full' : 'half_deferred';
  return {
    exchangeRate: rate,
    autoTotalLocal,
    totalLocal,
    remainingLocal,
    paymentPlan,
    manualTotalLocalOverride: hasManual,
    diffRatio,
    requiresDiffConfirmation: hasManual && diffRatio > 0.2,
  };
}
