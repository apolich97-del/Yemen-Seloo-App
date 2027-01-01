export type CustomerTabKey = 'home' | 'catalog' | 'shein' | 'cart' | 'orders' | 'account';

export const CUSTOMER_OFFICIAL_CONTACT = {
  brandAr: 'يمن سيلو',
  brandEn: 'Yemen Seloo',
  descAr: 'وسيطك الموثوق للتسوق من شي إن والتوصيل إلى اليمن',
  descEn: 'Shopping intermediary & parcel delivery service from SHEIN to Yemen',
  primaryPhone: '+967770518757',
  primaryWhatsappDigits: '967770518757',
  altPhone: '+967737383637',
  location: 'Taiz, Yemen (تعز - اليمن)',
  email: 'yemenseloo.shop@gmail.com',
};

export const DEFAULT_AUTH_WORKER_URL = 'https://yemen-seloo-auth.yemen-seloo.workers.dev';

const CLOSED_ORDER_STATUSES = new Set([
  'delivered',
  'completed',
  'cancelled',
  'canceled',
  'refunded',
  'deleted',
]);

const CANCELLED_ORDER_STATUSES = new Set([
  'cancelled',
  'canceled',
  'refunded',
  'deleted',
]);

export function toLatinDigits(raw: string): string {
  return String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776));
}

export function normalizeYemeniPhoneInput(raw: string): string {
  let digits = toLatinDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('00967')) digits = digits.slice(5);
  else if (digits.startsWith('967') && digits.length >= 12) digits = digits.slice(3);
  if (digits.length === 9 && digits.startsWith('7')) {
    return `967${digits}`;
  }
  if (digits.length === 10 && digits.startsWith('07')) {
    return `967${digits.slice(1)}`;
  }
  return digits;
}

export function classifyCustomerOrder(order: Record<string, unknown>): {
  isActive: boolean;
  isDeferredPayment: boolean;
} {
  if (order.isDeleted === true || order.deleted === true) {
    return { isActive: false, isDeferredPayment: false };
  }
  const status = String(order.status ?? '').trim().toLowerCase();
  const isCancelled = CANCELLED_ORDER_STATUSES.has(status);
  const isActive = !CLOSED_ORDER_STATUSES.has(status);
  // IMPORTANT: Check paymentPlan == "half_deferred" or remainingLocal > 0.5 ONLY.
  // Never confuse with deliveryDeferred.
  const paymentPlan = String(order.paymentPlan ?? 'full').trim().toLowerCase();
  const remainingLocal = Number(order.remainingLocal ?? 0);
  const isDeferredPayment =
    !isCancelled && (paymentPlan === 'half_deferred' || (Number.isFinite(remainingLocal) && remainingLocal > 0.5));
  return { isActive, isDeferredPayment };
}

export function summarizeCustomerOrders(orders: Array<Record<string, unknown>>): {
  total: number;
  activeCount: number;
  deferredCount: number;
} {
  let activeCount = 0;
  let deferredCount = 0;
  for (const ord of orders) {
    const c = classifyCustomerOrder(ord);
    if (c.isActive) activeCount += 1;
    if (c.isDeferredPayment) deferredCount += 1;
  }
  return { total: orders.length, activeCount, deferredCount };
}

export function formatCustomerDateAr(val: unknown): string {
  if (!val) return '—';
  let date: Date | null = null;
  if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      date = (val as { toDate: () => Date }).toDate();
    } catch {
      date = null;
    }
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return '—';
  try {
    return date.toLocaleString('ar-YE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatSar(val: unknown): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const ORDER_STATUS_LABELS_AR: Record<string, string> = {
  unpaid: 'بانتظار السداد',
  verifying: 'قيد التحقق من الإيصال',
  paid: 'مدفوع',
  processing: 'قيد التجهيز',
  ordered: 'تم الطلب',
  shipped: 'تم الشحن',
  in_transit: 'في الطريق',
  arrived: 'وصل المقر',
  out_for_delivery: 'خرج للتوصيل',
  delivered: 'تم التسليم',
  completed: 'مكتمل',
  cancelled: 'ملغي',
  canceled: 'ملغي',
  refunded: 'مسترد',
};

export const WALLET_TX_TYPE_LABELS_AR: Record<string, string> = {
  credit: 'إيداع',
  debit: 'خصم',
  refund: 'استرداد',
  order_refund: 'استرداد طلب',
  oos_refund: 'استرداد صنف غير متوفر',
  checkout: 'دفع طلب',
  wallet_checkout: 'دفع طلب من المحفظة',
  withdrawal: 'سحب',
  commission: 'عمولة',
  adjustment: 'تسوية',
};

export const SUPPORT_STATUS_LABELS_AR: Record<string, string> = {
  pending: 'بانتظار المراجعة',
  open: 'مفتوحة',
  in_progress: 'قيد المتابعة',
  resolved: 'تم الحل',
  closed: 'مغلقة',
};

export const WALLET_REQUEST_STATUS_LABELS_AR: Record<string, string> = {
  pending: 'قيد المراجعة',
  approved: 'مقبول',
  completed: 'مكتمل',
  rejected: 'مرفوض',
};

export function isStaffRole(role: string, roles: string[]): boolean {
  const all = [role, ...roles].map((r) => String(r ?? '').trim().toLowerCase()).filter(Boolean);
  return all.some((r) => r !== 'customer');
}
