export interface InvoiceShareInput {
  customerName: string;
  orderNo: string;
  totalSar: number;
  currency: string;
  totalLocal: number;
  paidTotalLocal: number;
  remainingLocal: number;
  trackingToken: string;
  invoicePdfUrl?: string;
}

export function buildTrackingUrl(trackingToken: string): string {
  return `https://yemen-seloo-app.web.app/?track=${encodeURIComponent(trackingToken)}`;
}

export function normalizeYemeniPhone(phone: string): string {
  let digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('967')) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = digits.slice(1);
  }
  return `967${digits}`;
}

export function buildInvoiceWhatsAppMessage(input: InvoiceShareInput): string {
  const trackUrl = buildTrackingUrl(input.trackingToken);
  const lines = [
    `مرحباً ${input.customerName}،`,
    `تم إصدار فاتورة طلبك رقم #${input.orderNo} من منصة يمن سيلو:`,
    `• الإجمالي: ${input.totalSar.toFixed(2)} ر.س (${input.totalLocal.toFixed(2)} ${input.currency})`,
    `• المدفوع: ${input.paidTotalLocal.toFixed(2)} ${input.currency} | المتبقي: ${input.remainingLocal.toFixed(2)} ${input.currency}`,
  ];
  if (input.invoicePdfUrl && input.invoicePdfUrl.trim()) {
    lines.push(`• تحميل الفاتورة (PDF): ${input.invoicePdfUrl.trim()}`);
  }
  lines.push(`• تتبع الطلب مباشرة: ${trackUrl}`);
  return lines.join('\n');
}

export function buildInvoiceWhatsAppUrl(phone: string, message: string): string {
  const normalized = normalizeYemeniPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function buildInvoiceEmailPayload(params: {
  toEmail: string;
  orderId: string;
  orderNo: string;
  customerName: string;
  invoiceUrl: string;
  message?: string;
}) {
  return {
    toEmail: params.toEmail.trim(),
    toName: params.customerName,
    templateId: 'order_invoice_ready',
    dedupeKey: `${params.orderId}_order_invoice_ready`,
    data: {
      orderId: params.orderId,
      orderNumber: params.orderNo,
      customerName: params.customerName,
      invoiceUrl: params.invoiceUrl,
      ...(params.message && params.message.trim()
        ? { message: params.message.trim() }
        : {}),
    },
  };
}
