import type {
  AppCurrency,
  Order,
  OrderStatus,
  PaymentAccount,
  RefundReason,
  RefundStatus,
  ShippingMilestone,
  UserRole,
} from '../types/seloo';

export const SELOO_CONFIG = {
  appName: 'يمن سيلو',
  appNameEn: 'Yemen Seloo',
  brandHost: 'yemenseloo.com',
  tagline: 'وسيطك الموثوق للتسوق العالمي',
  supportPhone: '770518757',
  alternatePhone: '737383637',
  supportWhatsApp: '967770518757',
  alternateWhatsApp: '967737383637',
  supportEmail: 'yemenseloo.shop@gmail.com',
  maxQuantityPerLine: 99,
  maxLinesPerCart: 99,
  sourceStoreShein: 'SHEIN',
  sheinHomeAr: 'https://m.shein.com/ar/',
  priceDisclaimer:
    'سعر SHEIN هو سعر المصدر وقت الإضافة، وليس بالضرورة السعر النهائي. سيُحدَّد السعر النهائي من يمن سيلو بعد مراجعة الطلب.',
  shippingEstimate:
    'مدة الوصول المتوقعة: 15–20 يومًا تقريبًا حسب ظروف الشحن والرحلات.',
  paymentNote:
    'يتم الدفع قبل تنفيذ الطلب. إضافة المنتج إلى السلة لا تعني حجزه أو تثبيت سعره.',
  damagePolicy:
    'في حال وصول منتج تالف أو مختلف عن المطلوب، يتواصل العميل مع خدمة العملاء لمراجعة الحالة.',
} as const;

export const CURRENCY_META: Record<
  AppCurrency,
  { key: AppCurrency; labelAr: string; shortAr: string; decimals: number; defaultRate: number }
> = {
  sar: {
    key: 'sar',
    labelAr: 'ريال سعودي',
    shortAr: 'ر.س',
    decimals: 2,
    defaultRate: 1,
  },
  usd: {
    key: 'usd',
    labelAr: 'دولار أمريكي ($)',
    shortAr: '$',
    decimals: 2,
    defaultRate: 1 / 3.75,
  },
  north: {
    key: 'north',
    labelAr: 'ريال يمني (شمال)',
    shortAr: 'ريال',
    decimals: 0,
    defaultRate: 140,
  },
  south: {
    key: 'south',
    labelAr: 'ريال يمني (جنوب)',
    shortAr: 'ريال',
    decimals: 0,
    defaultRate: 413,
  },
};

export function roundMoney(value: number, currency: AppCurrency): number {
  const decimals = CURRENCY_META[currency].decimals;
  const f = decimals === 0 ? 1 : 100;
  return Math.round(value * f) / f;
}

export function formatMoney(amount: number, currency: AppCurrency): string {
  const meta = CURRENCY_META[currency];
  const rounded = roundMoney(Number.isFinite(amount) ? amount : 0, currency);
  const formatted = rounded.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
  return `${formatted} ${meta.shortAr}`;
}

export function formatDateAr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

export function formatShortDayMonth(d: Date): string {
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

export function safeExchangeRate(rate?: number | null): number {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(0.0001, n);
}

export function sanitizeExternalUrl(raw?: string | null): string {
  const trimmed = (raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeImageUrl(raw?: string | null): string {
  const trimmed = (raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/assets/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (
    /^data:image\/(?:png|x-png|jpeg|jpg|pjpeg|webp|gif)(?:;[a-z0-9._-]+=[a-z0-9._-]+)*;base64,[A-Za-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed
      .replace(/\s+/g, '')
      .replace(/^data:image\/(?:jpg|pjpeg)/i, 'data:image/jpeg')
      .replace(/^data:image\/x-png/i, 'data:image/png');
  }
  if (/^data:image\/svg\+xml(?:;charset=[^,;]+)?(?:;base64)?,/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('blob:')) {
    return trimmed;
  }
  return sanitizeExternalUrl(trimmed);
}

export function sheinProxyImageUrl(raw?: string | null): string {
  const clean = sanitizeImageUrl(raw);
  if (!clean) return '';
  if (
    clean.startsWith('/assets/') ||
    clean.startsWith('data:') ||
    clean.startsWith('blob:') ||
    clean.startsWith('/api/image-proxy')
  ) {
    return clean;
  }
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'ltwebstatic.com' ||
      host.endsWith('.ltwebstatic.com') ||
      host === 'shein.com' ||
      host.endsWith('.shein.com')
    ) {
      return `/api/image-proxy?url=${encodeURIComponent(clean)}`;
    }
  } catch {
    // keep sanitized URL
  }
  return clean;
}

export function resolveColorSwatch(colorLabel?: string | null): string {
  const raw = (colorLabel || '').trim().toLowerCase();
  if (!raw) return '#9CA3AF';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return raw;
  const palette: Array<[RegExp, string]> = [
    [/أسود|اسود|فحمي|black|charcoal/, '#18181B'],
    [/أبيض|ابيض|عاجي|white|ivory|off.?white/, '#F8FAFC'],
    [/أوف وايت|كريمي|بيج|رمل|كاكي|cream|beige|khaki|sand|oatmeal/, '#E5D3B3'],
    [/بني|قهوة|شوكولاته|جملي|camel|brown|coffee|mocha/, '#7C4A2D'],
    [/وردي|زهري|بمبي|فوشي|pink|rose|dusty rose|magenta/, '#EC4899'],
    [/أحمر|احمر|عنابي|خمري|نبيتي|red|burgundy|wine|crimson/, '#B91C1C'],
    [/بنفسجي|موف|ليلكي|لافندر|purple|violet|lilac|lavender/, '#7C3AED'],
    [/كحلي|نيلي|navy/, '#1E3A8A'],
    [/سماوي|أزرق سماوي|sky|baby blue|light blue/, '#38BDF8'],
    [/أزرق|ازرق|blue|royal/, '#2563EB'],
    [/أخضر زيتوني|زيتي|olive|army/, '#556B2F'],
    [/أخضر|اخضر|نعناعي|زمردي|green|mint|emerald|sage/, '#16A34A'],
    [/أصفر|اصفر|خردلي|ليموني|yellow|mustard|lemon/, '#EAB308'],
    [/برتقالي|مرجاني|مشمشي|orange|coral|peach|apricot/, '#F97316'],
    [/ذهبي|gold/, '#D4AF37'],
    [/فضي|silver/, '#CBD5E1'],
    [/رمادي|رصاصي|سلفر|grey|gray|slate/, '#64748B'],
  ];
  for (const [rx, hex] of palette) {
    if (rx.test(raw)) return hex;
  }
  return '#7C3AED';
}

const USD_RATE_NORTH = '533';
const USD_RATE_SOUTH = '1570';
const USD_NOTE = `سعر الدولار المعتمد: 1 دولار = ${USD_RATE_NORTH} ريال (شمال) · ${USD_RATE_SOUTH} ريال (جنوب). حوّل ما يعادل إجمالي الطلب بالدولار ثم أدخل المبلغ المرسل.`;

export function getAccountNoteAr(
  acc: PaymentAccount,
  settings?: { usdRateNorth?: number; usdRateSouth?: number; sarPerUsd?: number } | null,
): string {
  if (acc.id === 'kuraimi_usd_old' || acc.id === 'kuraimi_usd_new') {
    const north = settings?.usdRateNorth ?? Number(USD_RATE_NORTH);
    const south = settings?.usdRateSouth ?? Number(USD_RATE_SOUTH);
    const sar = settings?.sarPerUsd ?? 3.75;
    return `سعر الدولار المعتمد: 1 دولار = ${sar} ر.س · ${north} ريال (شمال) · ${south} ريال (جنوب). حوّل ما يعادل إجمالي الطلب بالدولار ثم أدخل المبلغ المرسل.`;
  }
  return acc.noteAr;
}

export const PAYMENT_ACCOUNTS: PaymentAccount[] = [
  {
    id: 'kuraimi_yer_old',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — يمني قديم',
    numbers: ['3141952047'],
    currencies: ['north'],
    brandColor: '#1565C0',
    regionAr: 'شمال',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: 'حوّل المبلغ ثم أدخل بيانات الحوالة.',
  },
  {
    id: 'kuraimi_yer_new',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — يمني جديد',
    numbers: ['3055509637'],
    currencies: ['south'],
    brandColor: '#1565C0',
    regionAr: 'جنوب',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: 'حوّل المبلغ ثم أدخل بيانات الحوالة.',
  },
  {
    id: 'kuraimi_sar_old',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — سعودي قديم',
    numbers: ['3168803857'],
    currencies: ['sar'],
    brandColor: '#1565C0',
    regionAr: 'شمال',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: 'حوّل المبلغ ثم أدخل بيانات الحوالة.',
  },
  {
    id: 'kuraimi_sar_south',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — سعودي (حساب الجنوب)',
    numbers: ['3116991917'],
    currencies: ['sar', 'south'],
    brandColor: '#1565C0',
    regionAr: 'جنوب',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: 'حوّل المبلغ ثم أدخل بيانات الحوالة.',
  },
  {
    id: 'kuraimi_usd_old',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — دولار قديم',
    numbers: ['3207365296'],
    currencies: ['sar', 'usd', 'north'],
    brandColor: '#1565C0',
    regionAr: 'شمال',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: USD_NOTE,
  },
  {
    id: 'kuraimi_usd_new',
    bankAr: 'بنك الكريمي',
    titleAr: 'الكريمي — دولار جديد',
    numbers: ['3124522861'],
    currencies: ['sar', 'usd', 'south'],
    brandColor: '#1565C0',
    regionAr: 'جنوب',
    brandShortAr: 'كريمي',
    logoAsset: '/assets/images/payments/kuraimi.jpg',
    noteAr: USD_NOTE,
  },
  {
    id: 'qatibi',
    bankAr: 'القطيبي',
    titleAr: 'القطيبي — يمني / سعودي / دولار',
    numbers: ['480642452'],
    currencies: ['sar', 'usd', 'south'],
    brandColor: '#2E7D32',
    regionAr: 'جنوب',
    brandShortAr: 'قطيبي',
    logoAsset: '/assets/images/payments/qatibi.png',
    noteAr: 'حساب واحد يستقبل العملات الثلاث — أدخل المبلغ بعملة الطلب.',
  },
  {
    id: 'shilling',
    bankAr: 'محفظة شلن',
    titleAr: 'شلن — يمني',
    numbers: ['600589797', '775801198'],
    currencies: ['south'],
    brandColor: '#00897B',
    regionAr: 'جنوب',
    brandShortAr: 'شلن',
    logoAsset: '/assets/images/payments/shilling.png',
    noteAr: 'حوّل المبلغ ثم أدخل بيانات الحوالة.',
  },
  {
    id: 'jaib',
    bankAr: 'محفظة جيب',
    titleAr: 'جيب — يمني',
    numbers: ['2291789', '775801198'],
    currencies: ['north'],
    brandColor: '#6A1B9A',
    regionAr: 'شمال',
    brandShortAr: 'جيب',
    logoAsset: '/assets/images/payments/jaib.jpg',
    noteAr: 'أرسل إلى محفظة الرقم الأول، أو «تحويل إلى مشترك جيب» على الرقم الثاني.',
  },
];

export const ALLOWED_ACCOUNTS_BY_CURRENCY: Record<AppCurrency, string[]> = {
  sar: ['kuraimi_sar_old', 'kuraimi_sar_south', 'kuraimi_usd_old', 'kuraimi_usd_new', 'qatibi'],
  usd: ['kuraimi_usd_old', 'kuraimi_usd_new', 'qatibi'],
  north: ['kuraimi_yer_old', 'kuraimi_sar_old', 'kuraimi_usd_old', 'jaib'],
  south: ['kuraimi_yer_new', 'kuraimi_sar_south', 'kuraimi_usd_new', 'qatibi', 'shilling'],
};

export function accountsForCurrency(currency: AppCurrency): PaymentAccount[] {
  return PAYMENT_ACCOUNTS.filter((a) => a.currencies.includes(currency));
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    key: OrderStatus;
    labelAr: string;
    colorHex: string;
    bgHex: string;
    badgeClass: string;
    isTerminal: boolean;
    nextStatuses: OrderStatus[];
  }
> = {
  unpaid: {
    key: 'unpaid',
    labelAr: 'غير مدفوع',
    colorHex: '#B3261E',
    bgHex: '#FEE2E2',
    badgeClass: 'bg-[#FEE2E2] text-[#B3261E] dark:bg-red-950/60 dark:text-red-300',
    isTerminal: false,
    nextStatuses: ['verifying', 'cancelled'],
  },
  verifying: {
    key: 'verifying',
    labelAr: 'قيد التحقق',
    colorHex: '#B26A00',
    bgHex: '#FEF3C7',
    badgeClass: 'bg-[#FEF3C7] text-[#B26A00] dark:bg-amber-950/60 dark:text-amber-300',
    isTerminal: false,
    nextStatuses: ['processing', 'unpaid', 'cancelled'],
  },
  processing: {
    key: 'processing',
    labelAr: 'قيد التجهيز',
    colorHex: '#1A56DB',
    bgHex: '#DBEAFE',
    badgeClass: 'bg-[#DBEAFE] text-[#1A56DB] dark:bg-blue-950/60 dark:text-blue-300',
    isTerminal: false,
    nextStatuses: ['shipped', 'cancelled'],
  },
  shipped: {
    key: 'shipped',
    labelAr: 'تم الشحن',
    colorHex: '#6B21A8',
    bgHex: '#F3E8FF',
    badgeClass: 'bg-[#F3E8FF] text-[#6B21A8] dark:bg-[#2B1D5C] dark:text-[#DDD6FE]',
    isTerminal: false,
    nextStatuses: ['outForDelivery', 'cancelled'],
  },
  outForDelivery: {
    key: 'outForDelivery',
    labelAr: 'جاري التوصيل',
    colorHex: '#0E7490',
    bgHex: '#CFFAFE',
    badgeClass: 'bg-[#CFFAFE] text-[#0E7490] dark:bg-cyan-950/60 dark:text-cyan-300',
    isTerminal: false,
    nextStatuses: ['delivered', 'shipped'],
  },
  delivered: {
    key: 'delivered',
    labelAr: 'تم التسليم',
    colorHex: '#15803D',
    bgHex: '#DCFCE7',
    badgeClass: 'bg-[#DCFCE7] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-300',
    isTerminal: true,
    nextStatuses: [],
  },
  cancelled: {
    key: 'cancelled',
    labelAr: 'ملغي',
    colorHex: '#6B7280',
    bgHex: '#F3F4F6',
    badgeClass: 'bg-[#F3F4F6] text-[#4B5563] dark:bg-[#221A40] dark:text-[#C4B5FD]',
    isTerminal: true,
    nextStatuses: [],
  },
};

export const ORDER_TABS: Array<{ key: OrderStatus | null; labelAr: string }> = [
  { key: null, labelAr: 'الكل' },
  { key: 'unpaid', labelAr: 'غير مدفوع' },
  { key: 'verifying', labelAr: 'قيد التحقق' },
  { key: 'processing', labelAr: 'قيد التجهيز' },
  { key: 'shipped', labelAr: 'تم الشحن' },
  { key: 'delivered', labelAr: 'تم التسليم' },
  { key: 'cancelled', labelAr: 'ملغي' },
];

export const TIMELINE_STAGES: Array<{ labelAr: string; index: number }> = [
  { labelAr: 'رفع الطلب', index: 0 },
  { labelAr: 'السداد', index: 1 },
  { labelAr: 'التجهيز', index: 2 },
  { labelAr: 'الشحن', index: 3 },
  { labelAr: 'التوصيل', index: 4 },
  { labelAr: 'التسليم', index: 5 },
];

export function orderStageIndex(status: OrderStatus): number {
  switch (status) {
    case 'unpaid':
      return 0;
    case 'verifying':
      return 1;
    case 'processing':
      return 2;
    case 'shipped':
      return 3;
    case 'outForDelivery':
      return 4;
    case 'delivered':
      return 5;
    case 'cancelled':
      return 0;
  }
}

export const SHIPPING_MILESTONES: Array<{
  key: ShippingMilestone;
  labelAr: string;
  shortAr: string;
  descAr: string;
  orderStatus: OrderStatus;
}> = [
  {
    key: 'preparing',
    labelAr: '1. قيد التجهيز — مستودعات شي إن (الصين) 🇨🇳',
    shortAr: 'مستودعات شي إن',
    descAr: 'شراء وتجميع القطع ومراجعة المقاسات في مستودعات شي إن بالصين',
    orderStatus: 'processing',
  },
  {
    key: 'china_airport',
    labelAr: '2. تم الشحن — المطار في الصين ✈️',
    shortAr: 'المطار في الصين',
    descAr: 'مغادرة الطرد عبر الشحن الجوي من مطار الصين نحو الخليج',
    orderStatus: 'shipped',
  },
  {
    key: 'uae_transit',
    labelAr: '3. قيد التجهيز — مستودعات الإمارات 🇦🇪',
    shortAr: 'مستودعات الإمارات',
    descAr: 'وصول الشحنة إلى مستودعات الترانزيت في الإمارات وفرزها للعبور البري',
    orderStatus: 'shipped',
  },
  {
    key: 'saudi_customs',
    labelAr: '4. جمارك السعودية 🇸🇦',
    shortAr: 'جمارك السعودية',
    descAr: 'الشحنة في إجراءات التخليص والفحص في الجمارك السعودية',
    orderStatus: 'shipped',
  },
  {
    key: 'riyadh_warehouse',
    labelAr: '5. قيد مستودعات الرياض 🇸🇦',
    shortAr: 'مستودعات الرياض',
    descAr: 'وصول الشحنة لمحطة مستودعات الرياض وتوجيهها نحو جدة',
    orderStatus: 'shipped',
  },
  {
    key: 'jeddah_warehouse',
    labelAr: '6. مستودعات جدة 🇸🇦',
    shortAr: 'مستودعات جدة',
    descAr: 'تحضير الشحنة في مستودعات جدة للانطلاق البري نحو اليمن',
    orderStatus: 'shipped',
  },
  {
    key: 'yemen_arrival',
    labelAr: '7. الشحن لليمن — مقر الشركة في تعز 🇾🇪',
    shortAr: 'مقر الشركة بتعز',
    descAr: 'وصول الشحنة إلى اليمن — مقر شركة يمن سيلو في تعز لتوزيعها للمحافظات',
    orderStatus: 'shipped',
  },
  {
    key: 'out_for_delivery',
    labelAr: '8. مع المندوب للتوصيل 🛵',
    shortAr: 'المندوب',
    descAr: 'خرجت الشحنة مع المندوب أو مكتب النقل لتسليمها للعميل',
    orderStatus: 'outForDelivery',
  },
  {
    key: 'delivered',
    labelAr: '9. تم التسليم والتوقيع الإلكتروني ✅',
    shortAr: 'التسليم',
    descAr: 'تم استلام الشحنة وتوقيع العميل إلكترونياً على البوليصة',
    orderStatus: 'delivered',
  },
];

export function normalizeShippingMilestone(stage?: ShippingMilestone | null): ShippingMilestone | undefined {
  if (!stage) return undefined;
  if (stage === 'china_warehouse') return 'china_airport';
  return stage;
}

const LEGACY_CHINA_WAREHOUSE_META = {
  key: 'china_warehouse' as ShippingMilestone,
  labelAr: '2. تم الشحن — المطار في الصين ✈️',
  shortAr: 'المطار في الصين',
  descAr: 'مغادرة الطرد عبر الشحن الجوي من مطار الصين نحو الخليج',
  orderStatus: 'shipped' as OrderStatus,
};

export const SHIPPING_MILESTONE_META: Record<
  ShippingMilestone,
  (typeof SHIPPING_MILESTONES)[number]
> = SHIPPING_MILESTONES.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  { china_warehouse: LEGACY_CHINA_WAREHOUSE_META } as Record<
    ShippingMilestone,
    (typeof SHIPPING_MILESTONES)[number]
  >,
);

export const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'مستخدم (عميل)',
  manager: 'مدير',
  marketer: 'مسوّق الكتالوج',
  accounting: 'محاسب',
  shipping: 'مسؤول الشحن',
  support: 'موظف دعم',
  courier: 'مندوب التوصيل',
};

export const PRIMARY_MANAGER_EMAIL = 'apolich97@gmail.com';
export const PRIMARY_MANAGER_EMAILS: readonly string[] = [
  'apolich97@gmail.com',
  'abode212k@gmail.com',
];

export function isPrimaryManagerEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  return Boolean(clean) && PRIMARY_MANAGER_EMAILS.includes(clean);
}
export const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

export function remainingCancelWindowMs(order: Pick<Order, 'createdAt' | 'status'>): number {
  if (order.status !== 'unpaid' && order.status !== 'verifying' && order.status !== 'processing') {
    return 0;
  }
  const createdMs = new Date(order.createdAt).getTime();
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, createdMs + CANCEL_WINDOW_MS - Date.now());
}

export function canCustomerCancelOrder(order: Pick<Order, 'createdAt' | 'status'>): boolean {
  return remainingCancelWindowMs(order) > 0;
}

export function formatRemainingHoursAr(ms: number): string {
  if (ms <= 0) return 'انتهت مهلة الـ 24 ساعة';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hours} ساعة و ${mins} دقيقة`;
}

export const REFUND_REASON_LABELS: Record<RefundReason, string> = {
  out_of_stock: 'نفاد القطعة / اكتملت من المخازن',
  shipping_unavailable: 'تعذر شحن القطعة',
  damaged: 'تلف أو عيب قبل التسليم',
  other: 'سبب آخر / تسوية مالية',
};

export const REFUND_STATUS_META: Record<
  RefundStatus,
  { labelAr: string; badgeClass: string; pdfBg: string; pdfColor: string }
> = {
  pending_account: {
    labelAr: 'بانتظار رقم حساب العميل',
    badgeClass: 'bg-[#FEF3C7] text-[#B26A00] dark:bg-amber-950/60 dark:text-amber-300',
    pdfBg: '#FEF3C7',
    pdfColor: '#B26A00',
  },
  ready_to_transfer: {
    labelAr: 'جاهز لتحويل الاسترداد',
    badgeClass: 'bg-[#DBEAFE] text-[#1A56DB] dark:bg-blue-950/60 dark:text-blue-300',
    pdfBg: '#DBEAFE',
    pdfColor: '#1A56DB',
  },
  completed: {
    labelAr: 'تم الاسترداد والتحويل ✓',
    badgeClass: 'bg-[#DCFCE7] text-[#15803D] dark:bg-emerald-950/60 dark:text-emerald-300',
    pdfBg: '#DCFCE7',
    pdfColor: '#15803D',
  },
  cancelled: {
    labelAr: 'ملغي',
    badgeClass: 'bg-[#F3F4F6] text-[#4B5563] dark:bg-[#221A40] dark:text-[#C4B5FD]',
    pdfBg: '#F3F4F6',
    pdfColor: '#4B5563',
  },
};

export const REFUND_BANK_PRESETS: string[] = [
  'بنك الكريمي (شمال - قديم)',
  'بنك الكريمي (جنوب - جديد)',
  'مصرف القطيبي',
  'محفظة جيب (Jaib)',
  'محفظة شلن (Shilling)',
  'محفظة جوالي / ون كاش',
];

export const YEMEN_GOVERNORATES: readonly string[] = [
  'صنعاء',
  'عدن',
  'تعز',
  'حضرموت — المكلا',
  'حضرموت — سيئون',
  'إب',
  'الحديدة',
  'ذمار',
  'مأرب',
  'البيضاء',
  'لحج',
  'أبين',
  'شبوة',
  'عمران',
  'حجة',
  'المهرة',
  'الضالع',
  'صعدة',
  'المحويت',
  'ريمة',
  'الجوف',
  'سقطرى',
];

export const TRANSPORT_OFFICES: readonly string[] = [
  'يختار فريق يمن سيلو أنسب مكتب',
  'شركة البسيري للنقل والشحن',
  'شركة النجم السريع للنقل',
  'مكتب الأفضل للنقل البري',
  'شركة الرشيد للنقل السريع',
  'باصات الرويشان / المواصلات بين المحافظات',
];

export const REVIEW_QUICK_TAGS: readonly string[] = [
  'سرعة التوصيل',
  'جودة التغليف',
  'مطابقة المقاسات والألوان',
  'وضوح الأسعار والصرف',
  'تعاون خدمة العملاء',
  'سهولة الإيصال والدفع الآجل',
];

