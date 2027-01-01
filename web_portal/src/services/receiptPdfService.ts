import { jsPDF } from 'jspdf';
import { domToBlob } from 'modern-screenshot';
import {
  CURRENCY_META,
  ORDER_STATUS_META,
  REFUND_REASON_LABELS,
  REFUND_STATUS_META,
  SELOO_CONFIG,
  formatDateAr,
  formatMoney,
  roundMoney,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import type {
  Address,
  AppCurrency,
  AppSettings,
  CartItem,
  CommissionInfo,
  CustomerRecord,
  DeliveryWaybill,
  Order,
  OrderReceipt,
  OrderRefund,
  PaymentPlan,
  PriceEstimate,
  ShippingWaybill,
} from '../types/seloo';
import { DEFAULT_SETTINGS } from '../config/defaultSettings';
import { buildFullCartShareUrl, rateForCurrency } from './pricingService';
import {
  buildAccountingStatementReport,
  type AccountingStatementReport,
} from './accountingStatementService';

export interface ReceiptPdfInput {
  order: Order;
  receipt: OrderReceipt;
  settings?: Partial<AppSettings>;
}

export interface OrderSummaryPdfInput {
  orderNo?: string;
  createdAt?: string;
  currency: AppCurrency;
  items: Array<{
    goodsId: string;
    title: string;
    qty: number;
    unitPriceSar: number;
    color?: string;
    size?: string;
    productUrl?: string;
    imageUrl?: string;
  }>;
  address?: Address | null;
  subtotalSar: number;
  shippingFeeSar: number;
  serviceFeeSar: number;
  deliveryLocal: number;
  discountSar: number;
  couponCode?: string;
  commission?: CommissionInfo | null;
  paymentPlan: PaymentPlan;
  dueNowLocal: number;
  remainingLaterLocal: number;
  totalLocal: number;
  totalSar: number;
  deliveryMinDays?: number;
  deliveryMaxDays?: number;
  cartShareUrl?: string;
  proofUrl?: string;
  paymentRefNo?: string;
  settings?: Partial<AppSettings>;
}

export function buildOrderSummaryInputFromOrder(
  order: Order,
  settings?: Partial<AppSettings>,
): OrderSummaryPdfInput {
  return {
    orderNo: order.orderNo,
    createdAt: order.createdAt,
    currency: order.currency,
    items: order.items,
    address: order.address,
    subtotalSar: order.subtotalSar,
    shippingFeeSar: order.shippingFeeSar,
    serviceFeeSar: order.serviceFeeSar,
    deliveryLocal: order.deliveryLocal,
    discountSar: order.discountSar,
    couponCode: order.couponCode,
    commission: order.commission,
    paymentPlan: order.paymentPlan,
    dueNowLocal: order.upfrontDueLocal,
    remainingLaterLocal: order.remainingLocal,
    totalLocal: order.totalLocal,
    totalSar: order.totalSar,
    deliveryMinDays: order.deliveryMinDays,
    deliveryMaxDays: order.deliveryMaxDays,
    cartShareUrl: buildFullCartShareUrl(order.items) || order.cartShareUrl,
    proofUrl: order.payment?.proofUrl || order.receipts?.[0]?.proofUrl || '',
    paymentRefNo: order.payment?.refNo || order.receipts?.[0]?.refNo || '',
    settings,
  };
}

export function buildOrderSummaryInputFromCheckout(params: {
  items: CartItem[];
  currency: AppCurrency;
  address?: Address | null;
  estimate: PriceEstimate;
  commission?: CommissionInfo | null;
  paymentPlan: PaymentPlan;
  dueNowLocal: number;
  remainingLaterLocal: number;
  finalTotalLocal: number;
  finalTotalSar: number;
  proofUrl?: string;
  settings?: Partial<AppSettings>;
}): OrderSummaryPdfInput {
  return {
    currency: params.currency,
    items: params.items.map((c) => ({
      goodsId: c.goodsId,
      title: c.title,
      qty: c.quantity,
      unitPriceSar: c.sourcePrice,
      color: c.color,
      size: c.size,
      productUrl: c.sourceUrl,
      imageUrl: c.imageUrl,
    })),
    address: params.address,
    subtotalSar: params.estimate.subtotalSar,
    shippingFeeSar: params.estimate.shippingFeeSar,
    serviceFeeSar: params.estimate.serviceFeeSar,
    deliveryLocal: params.estimate.deliveryLocal,
    discountSar: params.estimate.discountSar,
    couponCode: params.estimate.couponCode,
    commission: params.commission,
    paymentPlan: params.paymentPlan,
    dueNowLocal: params.dueNowLocal,
    remainingLaterLocal: params.remainingLaterLocal,
    totalLocal: params.finalTotalLocal,
    totalSar: params.finalTotalSar,
    deliveryMinDays: params.settings?.deliveryMinDays,
    deliveryMaxDays: params.settings?.deliveryMaxDays,
    cartShareUrl: buildFullCartShareUrl(params.items),
    proofUrl: params.proofUrl,
    settings: params.settings,
  };
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const proxied = sheinProxyImageUrl(src) || src;
  return new Promise((resolve) => {
    const img = new Image();
    if (!proxied.startsWith('data:') && !proxied.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = proxied;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapArabicText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function wrapUrlLines(
  ctx: CanvasRenderingContext2D,
  url: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const clean = url.trim();
  if (!clean) return [];
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = current + ch;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        let last = lines[maxLines - 1];
        while (last.length > 4 && ctx.measureText(`${last}...`).width > maxWidth) {
          last = last.slice(0, -1);
        }
        lines[maxLines - 1] = `${last}...`;
        return lines;
      }
      current = ch;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCartLinkCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  url: string,
  titleText: string,
): { x: number; y: number; w: number; h: number; url: string } {
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#7C3AED';
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 18px Tajawal, sans-serif';
  ctx.fillText(titleText, x + w - 20, y + 30);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '700 15px Tajawal, sans-serif';
  ctx.fillText('اضغط هنا لفتح السلة كاملة ↗', x + 20, y + 30);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#374151';
  ctx.font = '600 14px monospace';
  const maxLines = h >= 110 ? 2 : 1;
  const urlLines = wrapUrlLines(ctx, url, w - 40, maxLines);
  urlLines.forEach((line, idx) => {
    ctx.fillText(line, x + 20, y + 58 + idx * 22);
  });
  ctx.restore();

  return { x, y, w, h, url };
}

function attachCartLinkAnnotation(
  doc: jsPDF,
  linkRect: { x: number; y: number; w: number; h: number; url: string } | undefined,
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (!linkRect || !linkRect.url) return;
  const scaleX = 210 / canvasWidth;
  const scaleY = 297 / canvasHeight;
  const xMm = linkRect.x * scaleX;
  const yMm = linkRect.y * scaleY;
  const wMm = linkRect.w * scaleX;
  const hMm = linkRect.h * scaleY;

  // Invisible full-URL PDF text (1pt single unbroken line) makes the full URL copyable and auto-linkable across all viewers
  doc.saveGraphicsState();
  doc.setFontSize(1);
  doc.text(linkRect.url, xMm + 3, yMm + hMm - 2, {
    renderingMode: 'invisible',
  });
  doc.restoreGraphicsState();

  // Pass (yMm + hMm, -hMm) so jsPDF emits valid PDF /Rect [llx lly urx ury] with lly < ury
  doc.link(xMm, yMm + hMm, wMm, -hMm, { url: linkRect.url });
}

function drawStatusPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bgColor: string,
  textColor: string,
) {
  ctx.save();
  ctx.font = '700 22px Tajawal, sans-serif';
  const tw = ctx.measureText(text).width;
  const pw = tw + 36;
  const ph = 40;
  drawRoundedRect(ctx, x, y, pw, ph, 20);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pw / 2, y + ph / 2 + 1);
  ctx.restore();
}

function drawOfficialStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  companyName: string,
  receiptNo: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.14);

  // Outer dashed/solid ring
  ctx.strokeStyle = 'rgba(124, 58, 237, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 82, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(124, 58, 237, 0.06)';
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#5B21B6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';

  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText(companyName, 0, -24);

  ctx.font = '800 18px Tajawal, sans-serif';
  ctx.fillText('إيصال معتمد', 0, 4);

  ctx.direction = 'ltr';
  ctx.font = '700 14px Tajawal, sans-serif';
  ctx.fillText(receiptNo, 0, 30);

  ctx.restore();
}

interface RenderedPdfResult {
  canvas: HTMLCanvasElement;
  linkRect?: { x: number; y: number; w: number; h: number; url: string };
}

async function renderReceiptCanvasInternal({
  order,
  receipt,
  settings,
}: ReceiptPdfInput): Promise<RenderedPdfResult> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font readiness failures and continue with system fallback
    }
  }

  const width = 1240;
  const height = 1754; // A4 @ 150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة محرك طباعة الإيصال');
  }

  const companyName = settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const supportWa = settings?.supportWhatsApp || SELOO_CONFIG.supportWhatsApp;

  const [logoImg, proofImg] = await Promise.all([
    loadImageSafe('/assets/images/logo.png'),
    loadImageSafe(receipt.proofUrl),
  ]);

  // Background
  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  // Main white sheet
  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  // Top Header Gradient Banner
  const headerH = 210;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, '#5B21B6');
  grad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);

  // Subtle decorative circles
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.arc(margin + 120, margin + 40, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(margin + sheetW - 140, margin + headerH, 100, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Logo card on the right side (RTL)
  const logoBoxSize = 112;
  const logoX = margin + sheetW - 44 - logoBoxSize;
  const logoY = margin + 48;
  drawRoundedRect(ctx, logoX, logoY, logoBoxSize, logoBoxSize, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  if (logoImg) {
    const pad = 12;
    ctx.drawImage(
      logoImg,
      logoX + pad,
      logoY + pad,
      logoBoxSize - pad * 2,
      logoBoxSize - pad * 2,
    );
  }

  // Brand title & subtitle (Right-aligned next to logo)
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 40px Tajawal, sans-serif';
  ctx.fillText(`${companyName} · ${SELOO_CONFIG.appNameEn}`, logoX - 24, margin + 96);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = '600 22px Tajawal, sans-serif';
  ctx.fillText(SELOO_CONFIG.tagline, logoX - 24, margin + 138);

  // Document type & status pill on left side of header
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px Tajawal, sans-serif';
  ctx.fillText('إيصال سداد رسمي', margin + 44, margin + 92);

  const statusMeta =
    receipt.status === 'approved'
      ? { label: 'معتمد ومقيد ✓', bg: '#DCFCE7', color: '#15803D' }
      : receipt.status === 'rejected'
      ? { label: 'مرفوض ✕', bg: '#FEE2E2', color: '#B3261E' }
      : { label: 'قيد المراجعة', bg: '#FEF3C7', color: '#B26A00' };
  drawStatusPill(
    ctx,
    margin + 44,
    margin + 114,
    statusMeta.label,
    statusMeta.bg,
    statusMeta.color,
  );

  // Body coordinates
  const innerX = margin + 44;
  const innerW = sheetW - 88;
  let y = margin + headerH + 28;

  // 1. Metadata Strip (4 columns)
  drawRoundedRect(ctx, innerX, y, innerW, 108, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  const metaCols = [
    { label: 'رقم الإيصال', value: receipt.receiptNo },
    { label: 'رقم الطلب', value: order.orderNo },
    { label: 'تاريخ الإيصال', value: formatDateAr(receipt.createdAt) },
    {
      label: 'نظام السداد',
      value: order.paymentPlan === 'half_deferred' ? 'طلب آجل (50%)' : 'دفع كامل (كاش)',
    },
  ];
  const colW = innerW / metaCols.length;
  metaCols.forEach((col, idx) => {
    // Place from right to left
    const cx = innerX + innerW - colW * idx - colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = '#E9D5FF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(innerX + innerW - colW * idx, y + 18);
      ctx.lineTo(innerX + innerW - colW * idx, y + 90);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 18px Tajawal, sans-serif';
    ctx.fillText(col.label, cx, y + 40);

    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 23px Tajawal, sans-serif';
    ctx.fillText(col.value, cx, y + 78);
  });

  y += 132;

  // 2. Highlighted Receipt Amount & Settlement Banner
  const isSettled = receipt.remainingAfterLocal <= 0 && receipt.status === 'approved';
  const bannerGrad = ctx.createLinearGradient(innerX, y, innerX + innerW, y + 132);
  bannerGrad.addColorStop(0, '#FAF7FF');
  bannerGrad.addColorStop(1, '#F3E8FF');
  drawRoundedRect(ctx, innerX, y, innerW, 134, 20);
  ctx.fillStyle = bannerGrad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#7C3AED';
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '700 20px Tajawal, sans-serif';
  ctx.fillText('المبلغ المستلم بهذا الإيصال', innerX + innerW - 28, y + 42);

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 42px Tajawal, sans-serif';
  ctx.fillText(
    formatMoney(receipt.amountLocal, order.currency),
    innerX + innerW - 28,
    y + 96,
  );

  // Left side of banner: SAR equivalent + remaining badge
  ctx.textAlign = 'left';
  if (order.currency !== 'sar') {
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 19px Tajawal, sans-serif';
    ctx.fillText(
      `المعادل: ${receipt.amountSar.toFixed(2)} ر.س (${CURRENCY_META[order.currency].labelAr})`,
      innerX + 28,
      y + 42,
    );
  }

  ctx.font = '800 22px Tajawal, sans-serif';
  if (receipt.status === 'rejected') {
    ctx.fillStyle = '#B3261E';
    ctx.fillText('حالة الإيصال: مرفوض ولم يُخصم', innerX + 28, y + 92);
  } else if (isSettled) {
    ctx.fillStyle = '#15803D';
    ctx.fillText('تم سداد كامل المبلغ المستحق ✓', innerX + 28, y + 92);
  } else {
    ctx.fillStyle = '#B26A00';
    ctx.fillText(
      `المتبقي على العميل: ${formatMoney(receipt.remainingAfterLocal, order.currency)}`,
      innerX + 28,
      y + 92,
    );
  }

  y += 158;

  // 3. Two-Column Cards: Customer Info & Transfer Info
  const gap = 24;
  const cardW = (innerW - gap) / 2;
  const cardH = 224;

  // Right card: Customer
  const rightCardX = innerX + cardW + gap;
  drawRoundedRect(ctx, rightCardX, y, cardW, cardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText('بيانات العميل والتوصيل', rightCardX + cardW - 22, y + 38);

  const customerRows: Array<[string, string]> = [
    ['اسم المستلم:', order.address.receiverName || '—'],
    ['رقم الجوال:', order.address.phone || '—'],
    ['المدينة:', `${order.address.city}${order.address.district ? ` — ${order.address.district}` : ''}`],
    ['العنوان:', order.address.line || '—'],
  ];
  customerRows.forEach(([k, v], i) => {
    const ry = y + 78 + i * 38;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 18px Tajawal, sans-serif';
    ctx.fillText(k, rightCardX + cardW - 22, ry);

    ctx.fillStyle = '#1B1F1D';
    ctx.font = '700 18px Tajawal, sans-serif';
    const maxVal = v.length > 28 ? `${v.slice(0, 27)}…` : v;
    ctx.fillText(maxVal, rightCardX + cardW - 135, ry);
  });

  // Left card: Transfer / Receipt Info
  const leftCardX = innerX;
  drawRoundedRect(ctx, leftCardX, y, cardW, cardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText('تفاصيل الحوالة والاعتماد', leftCardX + cardW - 22, y + 38);

  const transferRows: Array<[string, string]> = [
    ['رقم العملية:', receipt.refNo || '—'],
    ['اسم المحوِّل:', receipt.senderName || order.address.receiverName || '—'],
    [
      'مصدر القيد:',
      receipt.source === 'admin' ? 'إصدار مباشر — إدارة يمن سيلو' : 'مرفوع من العميل',
    ],
    [
      'حالة المطابقة:',
      receipt.reviewedBy
        ? `${receipt.reviewedBy} (${formatDateAr(receipt.reviewedAt || receipt.createdAt)})`
        : receipt.verification?.amountOk && receipt.verification?.refOk
        ? 'تمت مطابقة صورة الإشعار ✓'
        : 'مستند مالي معتمد',
    ],
  ];
  transferRows.forEach(([k, v], i) => {
    const ry = y + 78 + i * 38;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 18px Tajawal, sans-serif';
    ctx.fillText(k, leftCardX + cardW - 22, ry);

    ctx.fillStyle = '#1B1F1D';
    ctx.font = '700 18px Tajawal, sans-serif';
    const maxVal = v.length > 30 ? `${v.slice(0, 29)}…` : v;
    ctx.fillText(maxVal, leftCardX + cardW - 135, ry);
  });

  y += cardH + 24;

  // 4. Financial Summary Ledger Table
  const ledgerRows: Array<{ label: string; value: string; accent?: string }> = [
    {
      label: 'إجمالي قيمة الطلب الكلي (شامل المنتجات والشحن والخدمة)',
      value: formatMoney(order.totalLocal, order.currency),
    },
    {
      label: 'إجمالي المبالغ المدفوعة المؤكدة حتى الآن',
      value: formatMoney(order.paidTotalLocal, order.currency),
      accent: '#15803D',
    },
    {
      label: 'قيمة هذا الإيصال',
      value: formatMoney(receipt.amountLocal, order.currency),
      accent: '#7C3AED',
    },
    {
      label: 'الرصيد المتبقي على العميل بعد هذا الإيصال',
      value:
        receipt.remainingAfterLocal === 0
          ? '0 (مسدد بالكامل ✓)'
          : formatMoney(receipt.remainingAfterLocal, order.currency),
      accent: receipt.remainingAfterLocal === 0 ? '#15803D' : '#B26A00',
    },
  ];
  if (order.commission && order.commission.approved) {
    ledgerRows.push({
      label: 'عمولة المندوب المضافة (تُسدد للمندوب بعد خصم قيمة المنتجات)',
      value: formatMoney(order.commission.totalLocal, order.currency),
      accent: '#5B21B6',
    });
  }

  const rowH = 48;
  const ledgerH = 58 + ledgerRows.length * rowH + 14;
  drawRoundedRect(ctx, innerX, y, innerW, ledgerH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  // Table header
  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, 52, 18);
  ctx.clip();
  ctx.fillStyle = '#FAF7FF';
  ctx.fillRect(innerX, y, innerW, 52);
  ctx.restore();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText('البيان المالي للطلب والرصيد', innerX + innerW - 24, y + 34);

  ctx.textAlign = 'left';
  ctx.fillText('القيمة', innerX + 24, y + 34);

  ledgerRows.forEach((row, idx) => {
    const ry = y + 52 + idx * rowH;
    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(innerX + 16, ry);
    ctx.lineTo(innerX + innerW - 16, ry);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#374151';
    ctx.font = '600 19px Tajawal, sans-serif';
    ctx.fillText(row.label, innerX + innerW - 24, ry + 31);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.accent || '#1B1F1D';
    ctx.font = '800 20px Tajawal, sans-serif';
    ctx.fillText(row.value, innerX + 24, ry + 31);
  });

  y += ledgerH + 22;

  // 5. Note Box (if any)
  const noteText =
    receipt.note ||
    (receipt.rejectReason ? `سبب الرفض: ${receipt.rejectReason}` : '');
  if (noteText) {
    ctx.font = '600 19px Tajawal, sans-serif';
    const noteLines = wrapArabicText(ctx, noteText, innerW - 150).slice(0, 3);
    const noteH = 38 + noteLines.length * 30;
    drawRoundedRect(ctx, innerX, y, innerW, noteH, 16);
    ctx.fillStyle = '#FAF7FF';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#E9D5FF';
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 19px Tajawal, sans-serif';
    ctx.fillText('ملاحظة:', innerX + innerW - 22, y + 32);

    ctx.fillStyle = '#1B1F1D';
    ctx.font = '600 19px Tajawal, sans-serif';
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, innerX + innerW - 105, y + 32 + idx * 30);
    });

    y += noteH + 22;
  }

  // 6. Attached Transfer Image Preview + Official Yemen Seloo Stamp Row
  const fullCartUrl = buildFullCartShareUrl(order.items) || order.cartShareUrl;
  const cartBoxH = fullCartUrl ? 84 : 0;
  const footerReservedH = 128 + (fullCartUrl ? cartBoxH + 14 : 0);
  const availableH = margin + sheetH - footerReservedH - y - 16;

  if (availableH >= 150) {
    const proofAreaW = proofImg ? innerW - 240 : 0;

    if (proofImg && proofAreaW > 200) {
      const boxH = Math.min(240, availableH);
      const proofBoxX = innerX + 240;
      drawRoundedRect(ctx, proofBoxX, y, proofAreaW, boxH, 18);
      ctx.fillStyle = '#FAFAFA';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#E5E7EB';
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#5B21B6';
      ctx.font = '800 19px Tajawal, sans-serif';
      ctx.fillText('صورة إشعار الإيداع / الحوالة المرفقة', proofBoxX + proofAreaW - 20, y + 32);

      const imgAreaX = proofBoxX + 18;
      const imgAreaY = y + 48;
      const imgAreaW = proofAreaW - 36;
      const imgAreaH = boxH - 64;

      const scale = Math.min(imgAreaW / proofImg.width, imgAreaH / proofImg.height);
      const drawW = proofImg.width * scale;
      const drawH = proofImg.height * scale;
      const drawX = imgAreaX + (imgAreaW - drawW) / 2;
      const drawY = imgAreaY + (imgAreaH - drawH) / 2;

      ctx.save();
      drawRoundedRect(ctx, drawX, drawY, drawW, drawH, 10);
      ctx.clip();
      ctx.drawImage(proofImg, drawX, drawY, drawW, drawH);
      ctx.restore();

      // Official Stamp on the left
      drawOfficialStamp(ctx, innerX + 108, y + boxH / 2, companyName, receipt.receiptNo);
    } else {
      // No proof image — render verification summary & stamp cleanly
      const boxH = Math.min(180, availableH);
      drawRoundedRect(ctx, innerX, y, innerW, boxH, 18);
      ctx.fillStyle = '#FAF7FF';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#E9D5FF';
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#5B21B6';
      ctx.font = '800 20px Tajawal, sans-serif';
      ctx.fillText('توثيق الإيصال الإلكتروني', innerX + innerW - 24, y + 44);

      ctx.fillStyle = '#374151';
      ctx.font = '600 18px Tajawal, sans-serif';
      ctx.fillText(
        'تم إصدار هذا الإيصال إلكترونياً من نظام يمن سيلو المالي ويُعتد به كسند سداد رسمي.',
        innerX + innerW - 24,
        y + 84,
      );
      ctx.fillText(
        `رقم الطلب: ${order.orderNo} · رقم الإيصال: ${receipt.receiptNo}`,
        innerX + innerW - 24,
        y + 120,
      );

      drawOfficialStamp(ctx, innerX + 115, y + boxH / 2, companyName, receipt.receiptNo);
    }
  }

  // 7. Branded Footer Strip
  const footerY = margin + sheetH - 108;

  let linkRect: RenderedPdfResult['linkRect'];
  if (fullCartUrl) {
    const cartBoxY = footerY - cartBoxH - 14;
    linkRect = drawCartLinkCard(
      ctx,
      innerX,
      cartBoxY,
      innerW,
      cartBoxH,
      fullCartUrl,
      `رابط السلة كاملة (${order.items.length} منتج):`,
    );
  }

  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, footerY);
  ctx.lineTo(innerX + innerW, footerY);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} — ${SELOO_CONFIG.tagline}`,
    innerX + innerW,
    footerY + 38,
  );

  ctx.fillStyle = '#6B7671';
  ctx.font = '600 17px Tajawal, sans-serif';
  ctx.fillText(
    `للتواصل والدعم: ${supportPhone} · واتساب: ${supportWa} · ${SELOO_CONFIG.supportEmail}`,
    innerX + innerW,
    footerY + 72,
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '700 17px Tajawal, sans-serif';
  ctx.fillText(SELOO_CONFIG.brandHost, innerX, footerY + 38);

  ctx.fillStyle = '#9CA3AF';
  ctx.font = '600 15px Tajawal, sans-serif';
  ctx.fillText(
    `طُبع بتاريخ ${formatDateAr(new Date().toISOString())}`,
    innerX,
    footerY + 72,
  );

  return { canvas, linkRect };
}

export async function renderReceiptCanvas(
  input: ReceiptPdfInput,
): Promise<HTMLCanvasElement> {
  const { canvas } = await renderReceiptCanvasInternal(input);
  return canvas;
}

export async function generateReceiptPreviewDataUrl(
  input: ReceiptPdfInput,
): Promise<string> {
  const canvas = await renderReceiptCanvas(input);
  return canvas.toDataURL('image/png');
}

export async function downloadReceiptPdf(input: ReceiptPdfInput): Promise<void> {
  const { canvas, linkRect } = await renderReceiptCanvasInternal(input);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  attachCartLinkAnnotation(doc, linkRect, canvas.width, canvas.height);
  const safeNo = input.receipt.receiptNo.replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`YemenSeloo-Receipt-${safeNo}.pdf`);
}

async function renderOrderSummaryCanvasInternal(
  input: OrderSummaryPdfInput,
): Promise<RenderedPdfResult> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font readiness failures
    }
  }

  const width = 1240;
  const height = 1754; // A4 @ 150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة محرك طباعة ملخص الطلب');
  }

  const companyName = input.settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = input.settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const supportWa = input.settings?.supportWhatsApp || SELOO_CONFIG.supportWhatsApp;
  const logoImg = await loadImageSafe('/assets/images/logo.png');

  // Background
  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  // Main sheet
  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  // Header Banner
  const headerH = 200;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, '#5B21B6');
  grad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.arc(margin + 120, margin + 40, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const logoBoxSize = 108;
  const logoX = margin + sheetW - 44 - logoBoxSize;
  const logoY = margin + 46;
  drawRoundedRect(ctx, logoX, logoY, logoBoxSize, logoBoxSize, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  if (logoImg) {
    const pad = 12;
    ctx.drawImage(
      logoImg,
      logoX + pad,
      logoY + pad,
      logoBoxSize - pad * 2,
      logoBoxSize - pad * 2,
    );
  }

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px Tajawal, sans-serif';
  ctx.fillText(`${companyName} · ${SELOO_CONFIG.appNameEn}`, logoX - 24, margin + 92);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = '600 21px Tajawal, sans-serif';
  ctx.fillText(SELOO_CONFIG.tagline, logoX - 24, margin + 134);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 30px Tajawal, sans-serif';
  ctx.fillText('ملخص الطلب الشامل', margin + 44, margin + 88);

  drawStatusPill(
    ctx,
    margin + 44,
    margin + 110,
    input.orderNo ? `رقم: ${input.orderNo}` : 'مسودة ملخص طلب',
    '#EDE9FE',
    '#5B21B6',
  );

  const innerX = margin + 44;
  const innerW = sheetW - 88;
  let y = margin + headerH + 24;

  // 1. Metadata Strip
  drawRoundedRect(ctx, innerX, y, innerW, 96, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  const totalPieces = input.items.reduce((sum, i) => sum + i.qty, 0);
  const metaCols = [
    { label: 'عدد المنتجات / القطع', value: `${input.items.length} منتج (${totalPieces} قطعة)` },
    { label: 'التاريخ', value: formatDateAr(input.createdAt || new Date().toISOString()) },
    {
      label: 'نظام السداد',
      value: input.paymentPlan === 'half_deferred' ? 'طلب آجل (50%)' : 'دفع كامل (100%)',
    },
    { label: 'العملة', value: CURRENCY_META[input.currency].labelAr },
  ];
  const colW = innerW / metaCols.length;
  metaCols.forEach((col, idx) => {
    const cx = innerX + innerW - colW * idx - colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = '#E9D5FF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(innerX + innerW - colW * idx, y + 16);
      ctx.lineTo(innerX + innerW - colW * idx, y + 80);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 17px Tajawal, sans-serif';
    ctx.fillText(col.label, cx, y + 36);
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 20px Tajawal, sans-serif';
    ctx.fillText(col.value, cx, y + 70);
  });

  y += 116;

  // 2. Customer Address & Delivery Window
  const addrCardH = 120;
  drawRoundedRect(ctx, innerX, y, innerW, addrCardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText('بيانات العميل وعنوان التوصيل', innerX + innerW - 22, y + 34);

  const addr = input.address;
  const receiverLine = addr?.receiverName
    ? `${addr.receiverName} (${addr.phone || '—'})`
    : 'لم يُحدد مستلم بعد';
  const addressLine = addr?.city
    ? `${addr.city}${addr.district ? ` — ${addr.district}` : ''}${addr.line ? ` · ${addr.line}` : ''}`
    : 'لم يُحدد عنوان توصيل بعد';

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '700 18px Tajawal, sans-serif';
  ctx.fillText(`المستلم: ${receiverLine}`, innerX + innerW - 22, y + 68);
  ctx.fillStyle = '#4B5563';
  ctx.font = '600 17px Tajawal, sans-serif';
  ctx.fillText(
    `العنوان: ${addressLine.length > 68 ? `${addressLine.slice(0, 67)}…` : addressLine}`,
    innerX + innerW - 22,
    y + 98,
  );

  const minD = input.deliveryMinDays && input.deliveryMinDays > 0 ? input.deliveryMinDays : 15;
  const maxD = input.deliveryMaxDays && input.deliveryMaxDays >= minD ? input.deliveryMaxDays : 20;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '700 17px Tajawal, sans-serif';
  ctx.fillText(`مدة الوصول المتوقعة: ${minD}–${maxD} يوماً`, innerX + 22, y + 68);

  y += addrCardH + 18;

  // 3. Products Table (with Thumbnails)
  const maxShownItems = 5;
  const shownItems = input.items.slice(0, maxShownItems);
  const extraCount = Math.max(0, input.items.length - maxShownItems);
  const itemImgs = await Promise.all(
    shownItems.map((it) => (it.imageUrl ? loadImageSafe(it.imageUrl) : Promise.resolve(null))),
  );
  const proofImg = input.proofUrl ? await loadImageSafe(input.proofUrl) : null;
  const itemRowH = 56;
  const tableH =
    48 + shownItems.length * itemRowH + (extraCount > 0 ? 36 : 0) + 10;

  drawRoundedRect(ctx, innerX, y, innerW, tableH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, 48, 18);
  ctx.clip();
  ctx.fillStyle = '#FAF7FF';
  ctx.fillRect(innerX, y, innerW, 48);
  ctx.restore();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 19px Tajawal, sans-serif';
  ctx.fillText('المنتجات المشمولة في الطلب', innerX + innerW - 22, y + 32);

  ctx.textAlign = 'left';
  ctx.fillText('السعر × الكمية', innerX + 22, y + 32);

  shownItems.forEach((item, idx) => {
    const ry = y + 48 + idx * itemRowH;
    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(innerX + 16, ry);
    ctx.lineTo(innerX + innerW - 16, ry);
    ctx.stroke();

    const thumbSize = 42;
    const thumbX = innerX + innerW - 20 - thumbSize;
    const thumbY = ry + (itemRowH - thumbSize) / 2;
    drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
    ctx.fillStyle = '#F7F5FB';
    ctx.fill();
    ctx.strokeStyle = '#E9D5FF';
    ctx.lineWidth = 1;
    ctx.stroke();

    const loadedThumb = itemImgs[idx];
    if (loadedThumb) {
      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
      ctx.clip();
      ctx.drawImage(loadedThumb, thumbX, thumbY, thumbSize, thumbSize);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7C3AED';
      ctx.font = '800 16px Tajawal, sans-serif';
      ctx.fillText(String(idx + 1), thumbX + thumbSize / 2, thumbY + 27);
    }

    const variant = [item.color, item.size].filter(Boolean).join(' · ');
    const titleLabel = `${idx + 1}. ${item.title}${variant ? ` (${variant})` : ''}`;
    const trimmedTitle =
      titleLabel.length > 50 ? `${titleLabel.slice(0, 49)}…` : titleLabel;

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '700 17px Tajawal, sans-serif';
    ctx.fillText(trimmedTitle, thumbX - 14, ry + 34);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 17px Tajawal, sans-serif';
    ctx.fillText(
      `${(item.unitPriceSar * item.qty).toFixed(2)} ر.س (${item.qty}×)`,
      innerX + 22,
      ry + 34,
    );
  });

  if (extraCount > 0) {
    const ey = y + 48 + shownItems.length * itemRowH;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7C3AED';
    ctx.font = '700 16px Tajawal, sans-serif';
    ctx.fillText(
      `+ ${extraCount} منتجات إضافية — جميع المنتجات متوفرة في رابط السلة كاملة أدناه`,
      innerX + innerW / 2,
      ey + 25,
    );
  }

  y += tableH + 14;

  // 4. Financial Summary
  const finRows: Array<{ label: string; value: string; accent?: string }> = [
    { label: 'قيمة السلة (المنتجات)', value: `${input.subtotalSar.toFixed(2)} ر.س` },
    {
      label: 'الشحن الدولي',
      value: input.shippingFeeSar === 0 ? 'مجاني ✓' : `${input.shippingFeeSar.toFixed(2)} ر.س`,
      accent: input.shippingFeeSar === 0 ? '#15803D' : undefined,
    },
    { label: 'رسوم الخدمة', value: `${input.serviceFeeSar.toFixed(2)} ر.س` },
  ];
  if (input.deliveryLocal > 0) {
    finRows.push({
      label: 'التوصيل المحلي',
      value: formatMoney(input.deliveryLocal, input.currency),
    });
  }
  if (input.discountSar > 0) {
    finRows.push({
      label: `خصم الكوبون (${input.couponCode || ''})`,
      value: `-${input.discountSar.toFixed(2)} ر.س`,
      accent: '#15803D',
    });
  }
  if (input.commission && input.commission.approved && input.commission.totalSar > 0) {
    finRows.push({
      label: 'عمولة المندوب',
      value: formatMoney(input.commission.totalLocal, input.currency),
      accent: '#5B21B6',
    });
  }
  finRows.push({
    label: 'الإجمالي الكلي للطلب',
    value: `${formatMoney(input.totalLocal, input.currency)}${
      input.currency !== 'sar' ? ` (${input.totalSar.toFixed(2)} ر.س)` : ''
    }`,
    accent: '#7C3AED',
  });
  if (input.paymentPlan === 'half_deferred') {
    finRows.push({
      label: 'الدفعة الأولى المطلوبة الآن (50% آجل) / المتبقي لاحقاً',
      value: `${formatMoney(input.dueNowLocal, input.currency)} / ${formatMoney(
        input.remainingLaterLocal,
        input.currency,
      )}`,
      accent: '#B26A00',
    });
  }

  const finRowH = 40;
  const finCardH = 48 + finRows.length * finRowH + 10;
  drawRoundedRect(ctx, innerX, y, innerW, finCardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E5E7EB';
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, 46, 18);
  ctx.clip();
  ctx.fillStyle = '#FAF7FF';
  ctx.fillRect(innerX, y, innerW, 46);
  ctx.restore();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 19px Tajawal, sans-serif';
  ctx.fillText('الملخص المالي', innerX + innerW - 22, y + 30);

  finRows.forEach((row, idx) => {
    const ry = y + 46 + idx * finRowH;
    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(innerX + 16, ry);
    ctx.lineTo(innerX + innerW - 16, ry);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#374151';
    ctx.font = '600 18px Tajawal, sans-serif';
    ctx.fillText(row.label, innerX + innerW - 22, ry + 27);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.accent || '#1B1F1D';
    ctx.font = '800 18px Tajawal, sans-serif';
    ctx.fillText(row.value, innerX + 22, ry + 27);
  });

  y += finCardH + 18;

  // 5. Transfer Proof Card (if attached) + Full Cart Share Link Box (Printed + Clickable)
  const fullCartUrl = input.cartShareUrl || buildFullCartShareUrl(input.items);
  const footerY = margin + sheetH - 108;
  let linkRect: RenderedPdfResult['linkRect'];
  const bottomAvail = footerY - y - 14;
  if (proofImg && fullCartUrl && bottomAvail >= 110) {
    const slipW = 290;
    const linkW = innerW - slipW - 16;
    const cardH = Math.min(180, Math.max(112, bottomAvail));
    // Draw Transfer Proof Preview on the left
    drawRoundedRect(ctx, innerX, y, slipW, cardH, 18);
    ctx.fillStyle = '#ECFDF5';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#A7F3D0';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#065F46';
    ctx.font = '800 15px Tajawal, sans-serif';
    ctx.fillText(
      input.paymentRefNo ? `سند الحوالة (${input.paymentRefNo})` : 'صورة إيصال الحوالة المرفقة',
      innerX + slipW / 2,
      y + 24,
    );

    const imgAreaY = y + 32;
    const imgAreaH = cardH - 42;
    const imgAreaW = slipW - 24;
    const scale = Math.min(imgAreaW / proofImg.width, imgAreaH / proofImg.height);
    const drawW = proofImg.width * scale;
    const drawH = proofImg.height * scale;
    ctx.drawImage(
      proofImg,
      innerX + (slipW - drawW) / 2,
      imgAreaY + (imgAreaH - drawH) / 2,
      drawW,
      drawH,
    );

    // Draw Cart Link Card beside it on the right
    linkRect = drawCartLinkCard(
      ctx,
      innerX + slipW + 16,
      y,
      linkW,
      cardH,
      fullCartUrl,
      `رابط السلة كاملة (${input.items.length} منتج · ${totalPieces} قطعة):`,
    );
  } else if (proofImg && !fullCartUrl && bottomAvail >= 110) {
    const cardH = Math.min(180, bottomAvail);
    drawRoundedRect(ctx, innerX, y, innerW, cardH, 18);
    ctx.fillStyle = '#ECFDF5';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#A7F3D0';
    ctx.stroke();
    const imgAreaH = cardH - 42;
    const imgAreaW = innerW - 40;
    const scale = Math.min(imgAreaW / proofImg.width, imgAreaH / proofImg.height);
    const drawW = proofImg.width * scale;
    const drawH = proofImg.height * scale;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#065F46';
    ctx.font = '800 17px Tajawal, sans-serif';
    ctx.fillText('صورة إيصال الحوالة المرفقة مع الطلب', innerX + innerW - 20, y + 26);
    ctx.drawImage(
      proofImg,
      innerX + (innerW - drawW) / 2,
      y + 34 + (imgAreaH - drawH) / 2,
      drawW,
      drawH,
    );
  } else if (fullCartUrl) {
    const boxH = 112;
    const boxY = Math.min(y, footerY - boxH - 14);
    linkRect = drawCartLinkCard(
      ctx,
      innerX,
      boxY,
      innerW,
      boxH,
      fullCartUrl,
      `رابط السلة كاملة (${input.items.length} منتج · ${totalPieces} قطعة):`,
    );
  }

  // 6. Footer
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, footerY);
  ctx.lineTo(innerX + innerW, footerY);
  ctx.stroke();

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} — ${SELOO_CONFIG.tagline}`,
    innerX + innerW,
    footerY + 38,
  );

  ctx.fillStyle = '#6B7671';
  ctx.font = '600 17px Tajawal, sans-serif';
  ctx.fillText(
    `للتواصل والدعم: ${supportPhone} · واتساب: ${supportWa} · ${SELOO_CONFIG.supportEmail}`,
    innerX + innerW,
    footerY + 72,
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '700 17px Tajawal, sans-serif';
  ctx.fillText(SELOO_CONFIG.brandHost, innerX, footerY + 38);

  ctx.fillStyle = '#9CA3AF';
  ctx.font = '600 15px Tajawal, sans-serif';
  ctx.fillText(
    `طُبع بتاريخ ${formatDateAr(new Date().toISOString())}`,
    innerX,
    footerY + 72,
  );

  return { canvas, linkRect };
}

export async function generateOrderSummaryPreviewDataUrl(
  input: OrderSummaryPdfInput,
): Promise<string> {
  const { canvas } = await renderOrderSummaryCanvasInternal(input);
  return canvas.toDataURL('image/png');
}

export async function downloadOrderSummaryPdf(
  input: OrderSummaryPdfInput,
): Promise<void> {
  const { canvas, linkRect } = await renderOrderSummaryCanvasInternal(input);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  attachCartLinkAnnotation(doc, linkRect, canvas.width, canvas.height);
  const safeNo = (input.orderNo || 'Summary').replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`YemenSeloo-Order-${safeNo}.pdf`);
}

export async function generateOrderSummaryPngFile(
  order: Order,
  settings?: Partial<AppSettings>,
): Promise<{ dataUrl: string; file: File; fileName: string }> {
  const input = buildOrderSummaryInputFromOrder(order, settings);
  const { canvas } = await renderOrderSummaryCanvasInternal(input);
  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b || new Blob()), 'image/png'),
  );
  const safeNo = (order.orderNo || 'Summary').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `YemenSeloo-Summary-${safeNo}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });
  return { dataUrl, file, fileName };
}

export async function downloadOrderSummaryPng(
  order: Order,
  settings?: Partial<AppSettings>,
): Promise<string> {
  const { dataUrl, fileName } = await generateOrderSummaryPngFile(order, settings);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return fileName;
}

export async function shareOrderSummaryScreenshotToWhatsApp(params: {
  order: Order;
  settings?: Partial<AppSettings>;
  whatsappText: string;
  targetWhatsApp?: string;
}): Promise<'shared' | 'downloaded_and_opened'> {
  const { order, settings, whatsappText, targetWhatsApp } = params;
  const { dataUrl, file, fileName } = await generateOrderSummaryPngFile(order, settings);

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: `استمارة طلب ${order.orderNo} — يمن سيلو`,
        text: whatsappText,
        files: [file],
      });
      return 'shared';
    } catch {
      // fallback to download + WhatsApp
    }
  }

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  const phone = (targetWhatsApp || SELOO_CONFIG.supportWhatsApp).replace(/[^0-9]/g, '');
  window.open(
    `https://wa.me/${phone}?text=${encodeURIComponent(whatsappText)}`,
    '_blank',
    'noopener,noreferrer',
  );
  return 'downloaded_and_opened';
}

export async function shareOrderSummaryPdfToWhatsApp(params: {
  order: Order;
  settings: AppSettings;
  whatsappText: string;
  targetPhone?: string;
}): Promise<'shared' | 'downloaded_and_opened'> {
  const input = buildOrderSummaryInputFromOrder(params.order, params.settings);
  const { canvas, linkRect } = await renderOrderSummaryCanvasInternal(input);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  attachCartLinkAnnotation(doc, linkRect, canvas.width, canvas.height);

  const safeNo = (input.orderNo || 'Summary').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `YemenSeloo-Order-${safeNo}.pdf`;
  const pdfBlob = doc.output('blob');
  const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: `ملخص طلب يمن سيلو ${params.order.orderNo}`,
        text: params.whatsappText,
        files: [pdfFile],
      });
      return 'shared';
    } catch {
      // Fallback if user cancelled share sheet or platform blocked file share
    }
  }

  doc.save(fileName);
  const cleanPhone = (params.targetPhone || params.settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp)
    .replace(/[^0-9]/g, '');
  const normalizedPhone =
    cleanPhone.startsWith('967') || cleanPhone.length > 9
      ? cleanPhone
      : `967${cleanPhone.replace(/^0+/, '')}`;
  const waMsg = `${params.whatsappText}\n\n📄 *مرفق ملف PDF:* ${fileName} (تم تنزيله الآن لإرفاقه مباشرة في المحادثة)`;
  window.open(
    `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(waMsg)}`,
    '_blank',
    'noopener,noreferrer',
  );
  return 'downloaded_and_opened';
}

// ---------------------------------------------------------------------------
// 1) بوليصة الشحن للمحافظات اليمنية (PDF خالٍ من بيانات الحوالة + صور القطع + صورة سند الشحن)
// ---------------------------------------------------------------------------

async function renderShippingWaybillCanvas(
  order: Order,
  waybill: ShippingWaybill,
  settings?: Partial<AppSettings>,
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font errors
    }
  }

  const width = 1240;
  const height = 1754; // A4
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة محرك بوليصة الشحن');

  const companyName = settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const visibleItems = order.items.slice(0, 6);

  const [logoImg, voucherImg, ...itemImgs] = await Promise.all([
    loadImageSafe('/assets/images/logo.png'),
    loadImageSafe(waybill.voucherImageUrl),
    ...visibleItems.map((it) => loadImageSafe(it.imageUrl)),
  ]);

  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  // Header
  const headerH = 195;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, '#4C1D95');
  grad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);
  ctx.restore();

  const innerX = margin + 40;
  const innerW = sheetW - 80;

  if (logoImg) {
    drawRoundedRect(ctx, margin + sheetW - 150, margin + 36, 110, 110, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.save();
    drawRoundedRect(ctx, margin + sheetW - 144, margin + 42, 98, 98, 16);
    ctx.clip();
    ctx.drawImage(logoImg, margin + sheetW - 144, margin + 42, 98, 98);
    ctx.restore();
  }

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px Tajawal, sans-serif';
  ctx.fillText('بوليصة شحن للمحافظات اليمنية', margin + sheetW - 175, margin + 80);

  ctx.fillStyle = '#DDD6FE';
  ctx.font = '600 20px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · رقم البوليصة: ${waybill.waybillNo} · طلب ${order.orderNo}`,
    margin + sheetW - 175,
    margin + 122,
  );

  ctx.fillStyle = '#FDE68A';
  ctx.font = '700 17px Tajawal, sans-serif';
  ctx.fillText(
    'ملاحظة: هذه الوثيقة مخصصة للشحن والنقل وخالية تماماً من بيانات الحوالات البنكية',
    margin + sheetW - 175,
    margin + 160,
  );
  ctx.restore();

  // Sender & Receiver 2-Column Cards
  let y = margin + headerH + 28;
  const colGap = 24;
  const colW = (innerW - colGap) / 2;
  const cardH = 195;

  // Sender Card (Right)
  drawRoundedRect(ctx, innerX + colW + colGap, y, colW, cardH, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Receiver Card (Left)
  drawRoundedRect(ctx, innerX, y, colW, cardH, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  const rx = innerX + colW + colGap + colW - 22;
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText('بيانات المُرسِل (المعتمدة من الإدارة)', rx, y + 36);

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText(`الاسم: ${waybill.senderName}`, rx, y + 78);
  ctx.font = '700 19px Tajawal, sans-serif';
  ctx.fillStyle = '#374151';
  ctx.fillText(`رقم الشركة: ${waybill.senderPhone}`, rx, y + 114);
  ctx.fillText(`مكتب النقل: ${waybill.transportCompany || 'شركة نقل المحافظات'}`, rx, y + 148);
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(`التاريخ: ${formatDateAr(waybill.issuedAt)}`, rx, y + 180);

  const lx = innerX + colW - 22;
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText('بيانات المُستلِم والوجهة', lx, y + 36);

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText(`المستلم: ${waybill.receiverName}`, lx, y + 78);
  ctx.font = '700 19px Tajawal, sans-serif';
  ctx.fillStyle = '#374151';
  ctx.fillText(`الهاتف: ${waybill.receiverPhone}`, lx, y + 114);
  ctx.fillText(`المحافظة: ${waybill.governorate}`, lx, y + 148);
  const addrShort =
    waybill.addressLine.length > 42 ? `${waybill.addressLine.slice(0, 39)}...` : waybill.addressLine;
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(`العنوان: ${addrShort}`, lx, y + 180);
  ctx.restore();

  y += cardH + 24;

  // Items Summary Header (NO bank/transfer data)
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 22px Tajawal, sans-serif';
  ctx.fillText(`ملخص محتويات الشحنة (${order.items.length} أصناف) — بدون بيانات حوالة`, innerX + innerW, y + 20);
  ctx.restore();
  y += 38;

  const rowH = 92;
  for (let i = 0; i < visibleItems.length; i++) {
    const it = visibleItems[i];
    const rowImg = itemImgs[i];
    drawRoundedRect(ctx, innerX, y, innerW, rowH, 14);
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#FAF7FF';
    ctx.fill();
    ctx.strokeStyle = '#E6EAE8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Product image on right
    const imgSize = 68;
    const imgX = innerX + innerW - imgSize - 14;
    const imgY = y + (rowH - imgSize) / 2;
    drawRoundedRect(ctx, imgX, imgY, imgSize, imgSize, 10);
    ctx.fillStyle = '#F3EBFF';
    ctx.fill();
    if (rowImg) {
      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgSize, imgSize, 10);
      ctx.clip();
      ctx.drawImage(rowImg, imgX, imgY, imgSize, imgSize);
      ctx.restore();
    }

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 19px Tajawal, sans-serif';
    const titleShort = it.title.length > 50 ? `${it.title.slice(0, 47)}...` : it.title;
    ctx.fillText(titleShort, imgX - 16, y + 36);

    ctx.fillStyle = '#6B7671';
    ctx.font = '600 16px Tajawal, sans-serif';
    ctx.fillText(
      `${[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'}  |  العدد: ${it.qty}`,
      imgX - 16,
      y + 68,
    );

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 20px Tajawal, sans-serif';
    ctx.fillText(
      `${(it.unitPriceSar * it.qty).toFixed(2)} ر.س`,
      innerX + 18,
      y + 52,
    );
    ctx.restore();

    y += rowH + 10;
  }

  if (order.items.length > visibleItems.length) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7C3AED';
    ctx.font = '700 17px Tajawal, sans-serif';
    ctx.fillText(
      `+ ${order.items.length - visibleItems.length} قطع إضافية داخل الطرد`,
      innerX + innerW,
      y + 18,
    );
    ctx.restore();
    y += 32;
  }

  // Order total strip (no payment/bank ref)
  drawRoundedRect(ctx, innerX, y + 4, innerW, 56, 14);
  ctx.fillStyle = '#5B21B6';
  ctx.fill();
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText(
    `إجمالي قيمة الطلب: ${formatMoney(order.totalLocal, order.currency)}${
      order.remainingLocal > 0
        ? `   ·   مطلوب التحصيل عند التسليم: ${formatMoney(order.remainingLocal, order.currency)}`
        : '   ·   مدفوع'
    }`,
    innerX + innerW - 22,
    y + 39,
  );
  ctx.restore();
  y += 78;

  // Shipping Voucher Image Section (replaces transfer image)
  const voucherBoxH = Math.max(240, margin + sheetH - 110 - y);
  drawRoundedRect(ctx, innerX, y, innerW, voucherBoxH, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.strokeStyle = '#C4B5FD';
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText('صورة سند الشحن المرفق (شركة النقل للمحافظات)', innerX + innerW - 22, y + 34);
  ctx.restore();

  if (voucherImg) {
    const padX = 24;
    const availW = innerW - padX * 2;
    const availH = voucherBoxH - 64;
    const ratio = Math.min(availW / voucherImg.width, availH / voucherImg.height);
    const dw = voucherImg.width * ratio;
    const dh = voucherImg.height * ratio;
    const dx = innerX + (innerW - dw) / 2;
    const dy = y + 50 + (availH - dh) / 2;
    ctx.drawImage(voucherImg, dx, dy, dw, dh);
  } else {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 18px Tajawal, sans-serif';
    ctx.fillText('لم يتم إرفاق صورة سند الشحن بعد', innerX + innerW / 2, y + voucherBoxH / 2 + 12);
    ctx.restore();
  }

  // Footer
  const footerY = margin + sheetH - 72;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · هاتف الشركة: ${supportPhone} · ${SELOO_CONFIG.brandHost}`,
    innerX + innerW,
    footerY + 30,
  );
  ctx.textAlign = 'left';
  ctx.fillText(`طُبع بتاريخ ${formatDateAr(new Date().toISOString())}`, innerX, footerY + 30);
  ctx.restore();

  return canvas;
}

export async function downloadShippingWaybillPdf(
  order: Order,
  waybill: ShippingWaybill,
  settings?: Partial<AppSettings>,
): Promise<void> {
  const canvas = await renderShippingWaybillCanvas(order, waybill, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  doc.save(`YemenSeloo-ShippingWaybill-${waybill.waybillNo}.pdf`);
}

export async function shareShippingWaybillPdfToWhatsApp(params: {
  order: Order;
  waybill: ShippingWaybill;
  settings: AppSettings;
}): Promise<'shared' | 'downloaded_and_opened'> {
  const { order, waybill, settings } = params;
  const canvas = await renderShippingWaybillCanvas(order, waybill, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  const fileName = `YemenSeloo-ShippingWaybill-${waybill.waybillNo}.pdf`;
  const pdfFile = new File([doc.output('blob')], fileName, { type: 'application/pdf' });

  const waText = [
    `📦 *بوليصة شحن يمن سيلو (${waybill.waybillNo})*`,
    `رقم الطلب: ${order.orderNo}`,
    `المُرسِل: ${waybill.senderName} (${waybill.senderPhone})`,
    `المُستلِم: ${waybill.receiverName} (${waybill.receiverPhone})`,
    `الوجهة: ${waybill.governorate} — ${waybill.transportCompany}`,
    `عدد الأصناف: ${order.items.length}`,
  ].join('\n');

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({ title: `بوليصة شحن ${waybill.waybillNo}`, text: waText, files: [pdfFile] });
      return 'shared';
    } catch {
      // fallback
    }
  }

  doc.save(fileName);
  const cleanPhone = waybill.receiverPhone.replace(/[^0-9]/g, '');
  const normalizedPhone =
    cleanPhone.startsWith('967') || cleanPhone.length > 9
      ? cleanPhone
      : `967${cleanPhone.replace(/^0+/, '')}`;
  window.open(
    `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(
      `${waText}\n\n📄 *مرفق ملف البوليصة PDF:* ${fileName}`,
    )}`,
    '_blank',
    'noopener,noreferrer',
  );
  return 'downloaded_and_opened';
}

// ---------------------------------------------------------------------------
// 2) بوليصة التوصيل والتوثيق الإلكتروني + صورة التسليم للعميل
// ---------------------------------------------------------------------------

async function renderDeliveryWaybillCanvas(
  order: Order,
  delivery: DeliveryWaybill,
  settings?: Partial<AppSettings>,
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة بوليصة التوصيل');

  const companyName = settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const proofSrc = delivery.deliveredProofUrl || order.proofImageUrl;
  const sigSrc = delivery.deliverySignatureUrl || order.deliverySignatureUrl || '';
  const visibleItems = order.items.slice(0, 6);

  const [logoImg, proofImg, sigImg, ...itemImgs] = await Promise.all([
    loadImageSafe('/assets/images/logo.png'),
    loadImageSafe(proofSrc),
    loadImageSafe(sigSrc),
    ...visibleItems.map((it) => loadImageSafe(it.imageUrl)),
  ]);

  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#DDD6FE';
  ctx.stroke();

  // Header
  const headerH = 195;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, delivery.deliveredAt ? '#065F46' : '#5B21B6');
  grad.addColorStop(1, delivery.deliveredAt ? '#10B981' : '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);
  ctx.restore();

  if (logoImg) {
    drawRoundedRect(ctx, margin + sheetW - 150, margin + 36, 110, 110, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.save();
    drawRoundedRect(ctx, margin + sheetW - 144, margin + 42, 98, 98, 16);
    ctx.clip();
    ctx.drawImage(logoImg, margin + sheetW - 144, margin + 42, 98, 98);
    ctx.restore();
  }

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px Tajawal, sans-serif';
  ctx.fillText('بوليصة التوصيل والتوثيق الإلكتروني', margin + sheetW - 175, margin + 82);

  ctx.fillStyle = '#EDE9FE';
  ctx.font = '700 20px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · بوليصة توصيل: ${delivery.waybillNo} · طلب ${order.orderNo}`,
    margin + sheetW - 175,
    margin + 124,
  );
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 18px Tajawal, sans-serif';
  ctx.fillText(
    delivery.deliveredAt
      ? `✅ تم التسليم والتوثيق بتاريخ: ${formatDateAr(delivery.deliveredAt)}`
      : `🚚 خرج للتسليم بتاريخ: ${formatDateAr(delivery.dispatchedAt)}`,
    margin + sheetW - 175,
    margin + 162,
  );
  ctx.restore();

  const innerX = margin + 40;
  const innerW = sheetW - 80;
  let y = margin + headerH + 22;

  // Delivery Details Card
  drawRoundedRect(ctx, innerX, y, innerW, 178, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  const rx = innerX + innerW - 24;
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText('بيانات المستلم ومندوب التوصيل', rx, y + 34);

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '700 19px Tajawal, sans-serif';
  ctx.fillText(`العميل المستلم: ${delivery.receiverName} (${delivery.receiverPhone})`, rx, y + 70);
  ctx.fillText(`العنوان: ${delivery.city} — ${delivery.addressLine}`, rx, y + 104);
  ctx.fillText(`مندوب التوصيل: ${delivery.courierName || 'مندوب يمن سيلو'}`, rx, y + 138);

  ctx.fillStyle = delivery.codCollectLocal > 0 ? '#B45309' : '#047857';
  ctx.font = '800 18px Tajawal, sans-serif';
  ctx.fillText(
    delivery.codCollectLocal > 0
      ? `المتبقي للتحصيل عند التسليم: ${formatMoney(delivery.codCollectLocal, order.currency)}`
      : 'حالة السداد: مدفوع بالكامل — لا يوجد تحصيل نقدي',
    rx,
    y + 168,
  );
  ctx.restore();
  y += 196;

  // Documented Items with Photos & Specs (2-column compact grid)
  const itemRows = Math.max(1, Math.ceil(visibleItems.length / 2));
  const itemCellH = 82;
  const itemGridGap = 10;
  const extraItemsH = order.items.length > visibleItems.length ? 28 : 0;
  const itemsSectionH = 54 + itemRows * itemCellH + Math.max(0, itemRows - 1) * itemGridGap + extraItemsH + 14;

  drawRoundedRect(ctx, innerX, y, innerW, itemsSectionH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText(
    `القطع الموثَّقة في التسليم (${order.items.length} أصناف · إجمالي ${formatMoney(order.totalLocal, order.currency)})`,
    rx,
    y + 34,
  );
  ctx.restore();

  const cellGapX = 14;
  const cellW = (innerW - 36 - cellGapX) / 2;
  visibleItems.forEach((it, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2; // 0 = right column, 1 = left column (RTL)
    const cx = col === 0 ? innerX + innerW - 18 - cellW : innerX + 18;
    const cy = y + 50 + row * (itemCellH + itemGridGap);

    drawRoundedRect(ctx, cx, cy, cellW, itemCellH, 12);
    ctx.fillStyle = '#FAF7FF';
    ctx.fill();
    ctx.strokeStyle = '#E9D5FF';
    ctx.lineWidth = 1;
    ctx.stroke();

    const thumbSize = 62;
    const thumbX = cx + cellW - thumbSize - 10;
    const thumbY = cy + (itemCellH - thumbSize) / 2;
    drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
    ctx.fillStyle = '#EDE9FE';
    ctx.fill();
    const rowImg = itemImgs[idx];
    if (rowImg) {
      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
      ctx.clip();
      ctx.drawImage(rowImg, thumbX, thumbY, thumbSize, thumbSize);
      ctx.restore();
    }

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 16px Tajawal, sans-serif';
    const shortTitle = it.title.length > 26 ? `${it.title.slice(0, 24)}...` : it.title;
    ctx.fillText(shortTitle, thumbX - 10, cy + 30);

    ctx.fillStyle = '#6B7671';
    ctx.font = '600 14px Tajawal, sans-serif';
    const specs = [it.color, it.size].filter(Boolean).join(' · ') || 'قياسي';
    const shortSpecs = specs.length > 22 ? `${specs.slice(0, 20)}..` : specs;
    ctx.fillText(`${shortSpecs} | العدد: ${it.qty}`, thumbX - 10, cy + 56);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 15px Tajawal, sans-serif';
    ctx.fillText(`${(it.unitPriceSar * it.qty).toFixed(1)} ر.س`, cx + 10, cy + 68);
    ctx.restore();
  });

  if (order.items.length > visibleItems.length) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7C3AED';
    ctx.font = '700 15px Tajawal, sans-serif';
    ctx.fillText(
      `+ ${order.items.length - visibleItems.length} قطع إضافية موثقة ضمن الشحنة`,
      rx,
      y + itemsSectionH - 12,
    );
    ctx.restore();
  }

  y += itemsSectionH + 18;

  // Documented Timeline (Confirmed -> Delivered)
  const timelineEvents = order.timeline.slice(-5);
  const timelineH = 58 + timelineEvents.length * 36;
  drawRoundedRect(ctx, innerX, y, innerW, timelineH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E6EAE8';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText('سجل توثيق مراحل الطلب (من التأكيد حتى الاستلام)', rx, y + 34);

  timelineEvents.forEach((ev, idx) => {
    const ey = y + 70 + idx * 36;
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 16px Tajawal, sans-serif';
    const rawLine = `✓ ${ORDER_STATUS_META[ev.status].labelAr}: ${ev.note || 'تحديث مرحلة'}${
      ev.byName ? ` (${ev.byName})` : ''
    }`;
    const lineShort = rawLine.length > 58 ? `${rawLine.slice(0, 55)}...` : rawLine;
    ctx.fillText(lineShort, rx, ey);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 14px Tajawal, sans-serif';
    ctx.fillText(formatDateAr(ev.at), innerX + 20, ey);
    ctx.textAlign = 'right';
  });
  ctx.restore();
  y += timelineH + 18;

  // Delivery Proof Photo Side-by-Side with Verification Stamp
  const proofBoxH = Math.max(280, margin + sheetH - 102 - y);
  drawRoundedRect(ctx, innerX, y, innerW, proofBoxH, 18);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#6EE7B7';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#065F46';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText('توثيق الاستلام: صورة تسليم الطلب للعميل', rx, y + 36);

  if (delivery.recipientSignedName) {
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '700 17px Tajawal, sans-serif';
    ctx.fillText(`المُستلِم الموثَّق: ${delivery.recipientSignedName}`, rx, y + 66);
  }
  if (delivery.deliveryNote) {
    ctx.fillStyle = '#374151';
    ctx.font = '600 16px Tajawal, sans-serif';
    ctx.fillText(`ملاحظة التوصيل: ${delivery.deliveryNote}`, rx, y + 94);
  }
  ctx.restore();

  const pinCode = delivery.deliveryPin || order.deliveryPin;
  if (pinCode) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#065F46';
    ctx.font = '800 16px Tajawal, sans-serif';
    ctx.fillText(`رمز تأكيد التسليم: ${pinCode}`, innerX + 24, y + 36);
    ctx.restore();
  }

  const sigBoxW = 280;
  const sigBoxH = 110;
  const sigBoxX = innerX + 24;
  const sigBoxY = y + 54;

  if (proofImg) {
    const imgAreaY = y + 106;
    const imgAreaH = proofBoxH - 124;
    const imgAreaW = innerW - sigBoxW - 74;
    const ratio = Math.min(imgAreaW / proofImg.width, imgAreaH / proofImg.height);
    const dw = proofImg.width * ratio;
    const dh = proofImg.height * ratio;
    ctx.drawImage(proofImg, innerX + innerW - 24 - dw, imgAreaY, dw, dh);
  } else {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#065F46';
    ctx.font = '700 18px Tajawal, sans-serif';
    ctx.fillText('بانتظار إرفاق صورة تسليم الطلب من المندوب', innerX + innerW - 24, y + proofBoxH / 2 + 20);
    ctx.restore();
  }

  // Electronic signature verification box
  drawRoundedRect(ctx, sigBoxX, sigBoxY, sigBoxW, sigBoxH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = sigImg ? '#10B981' : '#A7F3D0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#065F46';
  ctx.font = '700 14px Tajawal, sans-serif';
  ctx.fillText('التوقيع الإلكتروني للمستلم', sigBoxX + sigBoxW - 12, sigBoxY + 22);
  ctx.restore();

  if (sigImg) {
    const padX = sigBoxX + 12;
    const padY = sigBoxY + 28;
    const padW = sigBoxW - 24;
    const padH = sigBoxH - 36;
    const sRatio = Math.min(padW / sigImg.width, padH / sigImg.height);
    const sw = sigImg.width * sRatio;
    const sh = sigImg.height * sRatio;
    ctx.drawImage(sigImg, padX + (padW - sw) / 2, padY + (padH - sh) / 2, sw, sh);
  } else {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7280';
    ctx.font = '600 14px Tajawal, sans-serif';
    ctx.fillText('لم يُوقَّع إلكترونياً بعد', sigBoxX + sigBoxW / 2, sigBoxY + 66);
    ctx.restore();
  }

  drawOfficialStamp(ctx, innerX + 145, y + proofBoxH - 86, companyName, delivery.waybillNo);

  // Footer
  const footerY = margin + sheetH - 70;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · خدمة العملاء: ${supportPhone} · بوليصة توصيل موثقة بصور القطع والاستلام`,
    innerX + innerW,
    footerY + 28,
  );
  ctx.textAlign = 'left';
  ctx.fillText(`طُبع بتاريخ ${formatDateAr(new Date().toISOString())}`, innerX, footerY + 28);
  ctx.restore();

  return canvas;
}

export async function downloadDeliveryWaybillPdf(
  order: Order,
  delivery: DeliveryWaybill,
  settings?: Partial<AppSettings>,
): Promise<void> {
  const canvas = await renderDeliveryWaybillCanvas(order, delivery, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  doc.save(`YemenSeloo-DeliveryProof-${delivery.waybillNo}.pdf`);
}

export async function shareDeliveryWaybillPdfToWhatsApp(params: {
  order: Order;
  delivery: DeliveryWaybill;
  settings: AppSettings;
}): Promise<'shared' | 'downloaded_and_opened'> {
  const { order, delivery, settings } = params;
  const canvas = await renderDeliveryWaybillCanvas(order, delivery, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  const fileName = `YemenSeloo-DeliveryProof-${delivery.waybillNo}.pdf`;
  const pdfFile = new File([doc.output('blob')], fileName, { type: 'application/pdf' });

  const waText = [
    `✅ *بوليصة التوصيل والتوثيق (${delivery.waybillNo})*`,
    `رقم الطلب: ${order.orderNo}`,
    `المستلم: ${delivery.receiverName}`,
    `المندوب: ${delivery.courierName}`,
    delivery.deliveredAt ? `تم التسليم والتوثيق بتاريخ: ${formatDateAr(delivery.deliveredAt)}` : 'المندوب في طريقه إليك الآن 🚚',
  ].join('\n');

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({ title: `بوليصة توصيل ${delivery.waybillNo}`, text: waText, files: [pdfFile] });
      return 'shared';
    } catch {
      // fallback
    }
  }

  doc.save(fileName);
  const cleanPhone = delivery.receiverPhone.replace(/[^0-9]/g, '');
  const normalizedPhone =
    cleanPhone.startsWith('967') || cleanPhone.length > 9
      ? cleanPhone
      : `967${cleanPhone.replace(/^0+/, '')}`;
  window.open(
    `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(
      `${waText}\n\n📄 *مرفق ملف بوليصة التوصيل PDF:* ${fileName}`,
    )}`,
    '_blank',
    'noopener,noreferrer',
  );
  return 'downloaded_and_opened';
}

async function renderRefundVoucherCanvas(
  order: Order,
  refund: OrderRefund,
  settings?: Partial<AppSettings>,
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const width = 1240;
  const height = 1754; // A4 @ 150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة محرك طباعة سند الاسترداد');
  }

  const companyName = settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const visibleItems = refund.items.slice(0, 4);

  const [logoImg, proofImg, ...itemImgs] = await Promise.all([
    loadImageSafe('/assets/images/logo.png'),
    loadImageSafe(refund.transferProofUrl || ''),
    ...visibleItems.map((it) => loadImageSafe(it.imageUrl)),
  ]);

  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  // Header Banner
  const headerH = 210;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, '#4C1D95');
  grad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);
  ctx.restore();

  const logoBoxSize = 112;
  const logoX = margin + sheetW - 44 - logoBoxSize;
  const logoY = margin + 48;
  drawRoundedRect(ctx, logoX, logoY, logoBoxSize, logoBoxSize, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  if (logoImg) {
    const pad = 12;
    ctx.drawImage(logoImg, logoX + pad, logoY + pad, logoBoxSize - pad * 2, logoBoxSize - pad * 2);
  }

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px Tajawal, sans-serif';
  ctx.fillText(`${companyName} · ${SELOO_CONFIG.appNameEn}`, logoX - 24, margin + 92);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.font = '600 22px Tajawal, sans-serif';
  ctx.fillText('قسم المحاسبة وتسوية الطلبات', logoX - 24, margin + 136);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px Tajawal, sans-serif';
  ctx.fillText('سند استرداد مالي', margin + 44, margin + 92);
  ctx.restore();

  const statusInfo = REFUND_STATUS_META[refund.status];
  drawStatusPill(
    ctx,
    margin + 44,
    margin + 114,
    statusInfo.labelAr,
    statusInfo.pdfBg,
    statusInfo.pdfColor,
  );

  const innerX = margin + 44;
  const innerW = sheetW - 88;
  const rx = innerX + innerW - 24;
  let y = margin + headerH + 26;

  // 1. Metadata Strip (4 columns)
  drawRoundedRect(ctx, innerX, y, innerW, 108, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  const metaCols = [
    { label: 'الرقم المرجعي للاسترداد', value: refund.refundRefNo },
    { label: 'رقم الطلب المرتبط', value: refund.orderNo },
    { label: 'مرجع حوالة الاسترداد', value: refund.transferRefNo || '—' },
    { label: 'تاريخ السند', value: formatDateAr(refund.completedAt || refund.createdAt) },
  ];
  const colW = innerW / metaCols.length;
  metaCols.forEach((col, idx) => {
    const cx = innerX + innerW - colW * idx - colW / 2;
    if (idx > 0) {
      ctx.strokeStyle = '#E9D5FF';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(innerX + innerW - colW * idx, y + 18);
      ctx.lineTo(innerX + innerW - colW * idx, y + 90);
      ctx.stroke();
    }
    ctx.save();
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = '#6B7671';
    ctx.font = '700 17px Tajawal, sans-serif';
    ctx.fillText(col.label, cx, y + 40);
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 20px Tajawal, sans-serif';
    ctx.fillText(col.value, cx, y + 76);
    ctx.restore();
  });
  y += 126;

  // 2. Amount Highlight & Payout Target Account
  drawRoundedRect(ctx, innerX, y, innerW, 200, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText('تفاصيل الحساب المسترد إليه وقيمة الاسترداد', rx, y + 36);

  ctx.fillStyle = '#1B1F1D';
  ctx.font = '700 18px Tajawal, sans-serif';
  ctx.fillText(`العميل: ${order.address.receiverName} (${order.address.phone})`, rx, y + 72);
  ctx.fillText(
    `طريقة التسوية: ${
      refund.settlementMethod === 'deduct_remaining'
        ? 'خصم تلقائي من المتبقي على الطلب الآجل'
        : 'تحويل مالي لحساب العميل'
    }`,
    rx,
    y + 104,
  );
  ctx.fillText(
    `حساب الاسترداد: ${refund.bankOrWalletName || 'غير محدد'} · رقم الحساب: ${
      refund.payoutAccountNumber || 'بانتظار إدخال العميل'
    }`,
    rx,
    y + 136,
  );
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 17px Tajawal, sans-serif';
  ctx.fillText(
    `السبب: ${REFUND_REASON_LABELS[refund.reason]}${refund.reasonNote ? ` — ${refund.reasonNote}` : ''}`,
    rx,
    y + 170,
  );

  // Highlight amount badge on left side
  const amtBoxW = 290;
  const amtBoxH = 114;
  const amtBoxX = innerX + 24;
  const amtBoxY = y + 44;
  drawRoundedRect(ctx, amtBoxX, amtBoxY, amtBoxW, amtBoxH, 16);
  ctx.fillStyle = '#F3EBFF';
  ctx.fill();
  ctx.strokeStyle = '#C4B5FD';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '700 17px Tajawal, sans-serif';
  ctx.fillText('إجمالي مبلغ الاسترداد', amtBoxX + amtBoxW / 2, amtBoxY + 34);
  ctx.fillStyle = '#1B1F1D';
  ctx.font = '900 28px Tajawal, sans-serif';
  ctx.fillText(formatMoney(refund.amountLocal, refund.currency), amtBoxX + amtBoxW / 2, amtBoxY + 70);
  ctx.fillStyle = '#6B7671';
  ctx.font = '700 16px Tajawal, sans-serif';
  ctx.fillText(`(${formatMoney(refund.amountSar, 'sar')})`, amtBoxX + amtBoxW / 2, amtBoxY + 98);
  ctx.restore();
  y += 220;

  // 3. Refunded Items Card
  const rowH = 82;
  const extraItemsNote = refund.items.length > visibleItems.length ? 30 : 0;
  const itemsCardH = 58 + visibleItems.length * rowH + extraItemsNote + 14;
  drawRoundedRect(ctx, innerX, y, innerW, itemsCardH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText(`القطع المشمولة بالاسترداد (${refund.items.length})`, rx, y + 36);
  ctx.restore();

  visibleItems.forEach((it, idx) => {
    const ry = y + 54 + idx * rowH;
    drawRoundedRect(ctx, innerX + 20, ry, innerW - 40, rowH - 10, 12);
    ctx.fillStyle = '#FAF7FF';
    ctx.fill();
    ctx.strokeStyle = '#EDE9FE';
    ctx.lineWidth = 1;
    ctx.stroke();

    const thumbSize = 54;
    const thumbX = innerX + innerW - 32 - thumbSize;
    const thumbY = ry + 9;
    drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
    ctx.fillStyle = '#EDE9FE';
    ctx.fill();
    const img = itemImgs[idx];
    if (img) {
      ctx.save();
      drawRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 10);
      ctx.clip();
      ctx.drawImage(img, thumbX, thumbY, thumbSize, thumbSize);
      ctx.restore();
    }

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1B1F1D';
    ctx.font = '800 17px Tajawal, sans-serif';
    const shortTitle = it.title.length > 48 ? `${it.title.slice(0, 45)}...` : it.title;
    ctx.fillText(shortTitle, thumbX - 14, ry + 32);

    ctx.fillStyle = '#6B7671';
    ctx.font = '600 15px Tajawal, sans-serif';
    const specs = [it.color, it.size].filter(Boolean).join(' · ') || 'قياسي';
    ctx.fillText(`${specs} · الكمية المستردة: ${it.qty}`, thumbX - 14, ry + 58);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 17px Tajawal, sans-serif';
    ctx.fillText(formatMoney(it.lineLocal, refund.currency), innerX + 34, ry + 44);
    ctx.restore();
  });

  if (refund.items.length > visibleItems.length) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7C3AED';
    ctx.font = '700 15px Tajawal, sans-serif';
    ctx.fillText(
      `+ ${refund.items.length - visibleItems.length} قطع إضافية مشمولة بهذا السند`,
      rx,
      y + itemsCardH - 12,
    );
    ctx.restore();
  }
  y += itemsCardH + 20;

  // 4. Transfer Receipt Proof & Official Stamp
  const proofBoxH = Math.max(290, margin + sheetH - 102 - y);
  drawRoundedRect(ctx, innerX, y, innerW, proofBoxH, 18);
  ctx.fillStyle = '#FAF7FF';
  ctx.fill();
  ctx.strokeStyle = '#DDD6FE';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B21B6';
  ctx.font = '800 20px Tajawal, sans-serif';
  ctx.fillText('إشعار حوالة الاسترداد والاعتماد المالي', rx, y + 36);
  ctx.restore();

  if (proofImg) {
    const imgAreaY = y + 54;
    const imgAreaH = proofBoxH - 74;
    const imgAreaW = innerW - 270;
    const ratio = Math.min(imgAreaW / proofImg.width, imgAreaH / proofImg.height);
    const dw = proofImg.width * ratio;
    const dh = proofImg.height * ratio;
    ctx.drawImage(proofImg, innerX + innerW - 24 - dw, imgAreaY, dw, dh);
  } else {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7671';
    ctx.font = '700 18px Tajawal, sans-serif';
    ctx.fillText(
      refund.settlementMethod === 'deduct_remaining'
        ? 'تمت التسوية بخصم المبلغ مباشرة من المتبقي على الطلب الآجل ✓'
        : 'بانتظار إرفاق صورة إشعار حوالة الاسترداد من المحاسبة',
      innerX + innerW / 2 + 80,
      y + proofBoxH / 2 + 12,
    );
    ctx.restore();
  }

  drawOfficialStamp(ctx, innerX + 125, y + proofBoxH - 102, companyName, refund.refundRefNo);

  // Footer
  const footerY = margin + sheetH - 70;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · خدمة العملاء: ${supportPhone} · سند استرداد مالي رسمي (${refund.refundRefNo})`,
    innerX + innerW,
    footerY + 28,
  );
  ctx.textAlign = 'left';
  ctx.fillText(`طُبع بتاريخ ${formatDateAr(new Date().toISOString())}`, innerX, footerY + 28);
  ctx.restore();

  return canvas;
}

export async function downloadRefundPdf(
  order: Order,
  refund: OrderRefund,
  settings?: Partial<AppSettings>,
): Promise<void> {
  const canvas = await renderRefundVoucherCanvas(order, refund, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  doc.save(`YemenSeloo-Refund-${refund.refundRefNo}.pdf`);
}

export async function shareRefundPdfToWhatsApp(params: {
  order: Order;
  refund: OrderRefund;
  settings?: Partial<AppSettings>;
  targetPhone?: string;
}): Promise<'shared' | 'downloaded_and_opened'> {
  const { order, refund, settings, targetPhone } = params;
  const canvas = await renderRefundVoucherCanvas(order, refund, settings);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  const fileName = `YemenSeloo-Refund-${refund.refundRefNo}.pdf`;
  const pdfFile = new File([doc.output('blob')], fileName, { type: 'application/pdf' });

  const waText = [
    `💸 *سند استرداد مالي (${refund.refundRefNo})*`,
    `رقم الطلب: ${order.orderNo}`,
    `المبلغ المسترد: ${formatMoney(refund.amountLocal, refund.currency)} (${formatMoney(refund.amountSar, 'sar')})`,
    `السبب: ${REFUND_REASON_LABELS[refund.reason]}`,
    refund.payoutAccountNumber
      ? `حساب الاسترداد: ${refund.bankOrWalletName} — ${refund.payoutAccountNumber}`
      : 'يرجى تزويدنا برقم الحساب لإتمام التحويل.',
    refund.transferRefNo ? `مرجع الحوالة: ${refund.transferRefNo}` : '',
    `الحالة: ${REFUND_STATUS_META[refund.status].labelAr}`,
  ]
    .filter(Boolean)
    .join('\n');

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: `سند استرداد ${refund.refundRefNo}`,
        text: waText,
        files: [pdfFile],
      });
      return 'shared';
    } catch {
      // fallback
    }
  }

  doc.save(fileName);
  const rawPhone = (targetPhone || order.address.phone || SELOO_CONFIG.supportWhatsApp).replace(
    /[^0-9]/g,
    '',
  );
  const normalizedPhone =
    rawPhone.startsWith('967') || rawPhone.length > 9
      ? rawPhone
      : `967${rawPhone.replace(/^0+/, '')}`;
  window.open(
    `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(
      `${waText}\n\n📄 *مرفق ملف سند الاسترداد PDF:* ${fileName}`,
    )}`,
    '_blank',
    'noopener,noreferrer',
  );
  return 'downloaded_and_opened';
}

export interface CustomerStatementPdfInput {
  customerName: string;
  customerCode?: string;
  customerPhone?: string;
  customerCity?: string;
  customerRecord?: CustomerRecord | null;
  orders: Order[];
  walletBalanceSar: number;
  settings?: Partial<AppSettings>;
  fromDate?: string;
  toDate?: string;
  report?: AccountingStatementReport;
  displayCurrency?: AppCurrency;
}

export async function downloadCustomerStatementPdf(
  input: CustomerStatementPdfInput,
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  const report =
    input.report ??
    buildAccountingStatementReport({
      orders: input.orders,
      fromDate: input.fromDate || '',
      toDate: input.toDate || '',
    });

  const stmtCurrency: AppCurrency = input.displayCurrency || 'sar';
  const mergedSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...input.settings,
  };
  const stmtRate = rateForCurrency(stmtCurrency, mergedSettings);
  const fmtStmt = (sarVal: number) => formatMoney(sarVal * stmtRate, stmtCurrency);
  const fmtStmtNum = (sarVal: number) => {
    const val = roundMoney(sarVal * stmtRate, stmtCurrency);
    return val.toLocaleString('en-US', {
      minimumFractionDigits: CURRENCY_META[stmtCurrency].decimals,
      maximumFractionDigits: CURRENCY_META[stmtCurrency].decimals,
    });
  };

  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة محرك كشف الحساب');

  const companyName = input.settings?.companyNameAr || SELOO_CONFIG.appName;
  const supportPhone = input.settings?.supportPhone || SELOO_CONFIG.supportPhone;
  const logoImg = await loadImageSafe('/assets/images/logo.png');

  ctx.fillStyle = '#F7F5FB';
  ctx.fillRect(0, 0, width, height);

  const margin = 44;
  const sheetW = width - margin * 2;
  const sheetH = height - margin * 2;
  drawRoundedRect(ctx, margin, margin, sheetW, sheetH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9D5FF';
  ctx.stroke();

  const headerH = 200;
  ctx.save();
  drawRoundedRect(ctx, margin, margin, sheetW, headerH, 28);
  ctx.clip();
  const grad = ctx.createLinearGradient(margin, margin, margin + sheetW, margin + headerH);
  grad.addColorStop(0, '#4C1D95');
  grad.addColorStop(1, '#7C3AED');
  ctx.fillStyle = grad;
  ctx.fillRect(margin, margin, sheetW, headerH);
  ctx.restore();

  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, margin + sheetW - 144, margin + 32, 108, 108, 22);
    ctx.clip();
    ctx.drawImage(logoImg, margin + sheetW - 144, margin + 32, 108, 108);
    ctx.restore();
  }

  const periodLabel =
    report.fromDate || report.toDate
      ? `الفترة: من ${report.fromDate || 'البداية'} إلى ${report.toDate || 'اليوم'}`
      : 'كشف حساب محاسبي شامل لجميع العمليات';

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px Tajawal, sans-serif';
  ctx.fillText(`كشف حساب محاسبي للعميل — ${companyName}`, margin + sheetW - 170, margin + 74);
  ctx.fillStyle = '#EDE9FE';
  ctx.font = '700 21px Tajawal, sans-serif';
  ctx.fillText(
    `${input.customerName}${input.customerCode ? ` (${input.customerCode})` : ''} · ${
      input.customerPhone || '—'
    }${input.customerCity ? ` · ${input.customerCity}` : ''}`,
    margin + sheetW - 170,
    margin + 120,
  );
  ctx.fillStyle = '#DDD6FE';
  ctx.font = '700 18px Tajawal, sans-serif';
  ctx.fillText(periodLabel, margin + sheetW - 170, margin + 158);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#EDE9FE';
  ctx.font = '600 17px Tajawal, sans-serif';
  ctx.fillText(`الإصدار: ${formatDateAr(new Date().toISOString())}`, margin + 36, margin + 74);
  ctx.restore();

  const innerX = margin + 36;
  const innerW = sheetW - 72;
  let y = margin + headerH + 22;

  // Accounting KPI strip (Opening / Debit / Credit / Closing & Wallet)
  const kpiW = (innerW - 36) / 4;
  const kpis = [
    {
      label: 'الرصيد السابق',
      val: fmtStmt(report.openingBalanceSar),
      color: '#475569',
    },
    {
      label: 'عليه (المطلوب)',
      val: fmtStmt(report.periodDebitSar),
      color: '#5B21B6',
    },
    {
      label: 'له (المدفوع والمسترد)',
      val: fmtStmt(report.periodCreditSar),
      color: '#059669',
    },
    {
      label: `الصافي | المحفظة ${fmtStmt(input.walletBalanceSar)}`,
      val: fmtStmt(report.closingBalanceSar),
      color: report.closingBalanceSar > 0 ? '#D97706' : '#047857',
    },
  ];
  kpis.forEach((k, idx) => {
    const x = innerX + idx * (kpiW + 12);
    drawRoundedRect(ctx, x, y, kpiW, 92, 16);
    ctx.fillStyle = '#FAF7FF';
    ctx.fill();
    ctx.strokeStyle = '#DDD6FE';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B7671';
    ctx.font = '700 16px Tajawal, sans-serif';
    ctx.fillText(k.label, x + kpiW / 2, y + 32);
    ctx.fillStyle = k.color;
    ctx.font = '800 22px Tajawal, sans-serif';
    ctx.fillText(k.val, x + kpiW / 2, y + 68);
    ctx.restore();
  });
  y += 112;

  // Section Title for Journal Table
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1B1F1D';
  ctx.font = '800 21px Tajawal, sans-serif';
  ctx.fillText(
    `كشف الحركات (${CURRENCY_META[stmtCurrency].labelAr}) · ${report.entries.length} حركة · استردادات: ${fmtStmt(report.periodRefundedSar)}`,
    innerX + innerW,
    y + 22,
  );
  ctx.restore();
  y += 34;

  // Table Column Coordinates (RTL: right-to-left)
  // Rightmost -> Leftmost: seq | date | docRef | description | debit | credit | running
  const colSeqX = innerX + innerW - 22;
  const colDateX = innerX + innerW - 95;
  const colDocX = innerX + innerW - 225;
  const colDescX = innerX + innerW - 385;
  const colDebitX = innerX + 275;
  const colCreditX = innerX + 165;
  const colBalX = innerX + 24;

  // Table Header Bar
  drawRoundedRect(ctx, innerX, y, innerW, 46, 10);
  ctx.fillStyle = '#4C1D95';
  ctx.fill();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 16px Tajawal, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('م', colSeqX, y + 29);
  ctx.textAlign = 'right';
  ctx.fillText('التاريخ', colDateX, y + 29);
  ctx.fillText('المستند', colDocX, y + 29);
  ctx.fillText('البيان', colDescX, y + 29);
  ctx.textAlign = 'center';
  ctx.fillText('عليه', colDebitX, y + 29);
  ctx.fillText('له', colCreditX, y + 29);
  ctx.textAlign = 'left';
  ctx.fillText('الصافي', colBalX, y + 29);
  ctx.restore();
  y += 50;

  // Opening Balance Row
  drawRoundedRect(ctx, innerX, y, innerW, 42, 8);
  ctx.fillStyle = '#F3EEFF';
  ctx.fill();
  ctx.strokeStyle = '#DDD6FE';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.font = '800 15px Tajawal, sans-serif';
  ctx.fillStyle = '#5B21B6';
  ctx.textAlign = 'center';
  ctx.fillText('0', colSeqX, y + 26);
  ctx.textAlign = 'right';
  ctx.fillText(report.fromDate || '—', colDateX, y + 26);
  ctx.fillText('OPEN', colDocX, y + 26);
  ctx.fillText('رصيد سابق منقول ما قبل الفترة', colDescX, y + 26);
  ctx.textAlign = 'center';
  ctx.fillText('—', colDebitX, y + 26);
  ctx.fillText('—', colCreditX, y + 26);
  ctx.textAlign = 'left';
  ctx.fillText(fmtStmtNum(report.openingBalanceSar), colBalX, y + 26);
  ctx.restore();
  y += 46;

  // Reserve room for thumbnails & footer
  const maxEntries = report.transferPhotos.length > 0 ? 9 : 13;
  const shownEntries = report.entries.slice(-maxEntries);
  const hiddenCount = Math.max(0, report.entries.length - shownEntries.length);

  if (hiddenCount > 0) {
    drawRoundedRect(ctx, innerX, y, innerW, 34, 8);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#92400E';
    ctx.font = '700 14px Tajawal, sans-serif';
    ctx.fillText(
      `تم عرض أحدث ${shownEntries.length} قيود في هذه الصفحة (يوجد ${hiddenCount} قيود أقدم ضمن الرصيد الختامي)`,
      innerX + innerW / 2,
      y + 22,
    );
    ctx.restore();
    y += 38;
  }

  shownEntries.forEach((e, idx) => {
    const rowH = 54;
    drawRoundedRect(ctx, innerX, y, innerW, rowH, 8);
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#FAFAFE';
    ctx.fill();
    ctx.strokeStyle = '#E5E7EB';
    ctx.lineWidth = 1;
    ctx.stroke();

    const shortDesc =
      e.descriptionAr.length > 44 ? `${e.descriptionAr.slice(0, 42)}…` : e.descriptionAr;
    const shortDate = new Date(e.at).toLocaleDateString('ar-SA', {
      year: '2-digit',
      month: '2-digit',
      day: '2-digit',
    });

    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '700 15px Tajawal, sans-serif';
    ctx.fillText(`${e.seqNo}`, colSeqX, y + 32);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#6B7671';
    ctx.font = '600 14px Tajawal, sans-serif';
    ctx.fillText(shortDate, colDateX, y + 32);

    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 14px Tajawal, sans-serif';
    ctx.fillText(e.docRef.slice(0, 16), colDocX, y + 32);

    ctx.fillStyle = '#1B1F1D';
    ctx.font = '700 15px Tajawal, sans-serif';
    ctx.fillText(shortDesc, colDescX, y + 32);

    ctx.textAlign = 'center';
    ctx.fillStyle = e.debitSar > 0 ? '#B45309' : '#94A3B8';
    ctx.font = '800 15px Tajawal, sans-serif';
    ctx.fillText(e.debitSar > 0 ? fmtStmtNum(e.debitSar) : '—', colDebitX, y + 32);

    ctx.fillStyle = e.creditSar > 0 ? '#059669' : '#94A3B8';
    ctx.fillText(e.creditSar > 0 ? fmtStmtNum(e.creditSar) : '—', colCreditX, y + 32);

    ctx.textAlign = 'left';
    ctx.fillStyle = e.runningBalanceSar > 0 ? '#1E293B' : '#059669';
    ctx.font = '800 15px Tajawal, sans-serif';
    ctx.fillText(fmtStmtNum(e.runningBalanceSar), colBalX, y + 32);
    ctx.restore();

    y += rowH + 4;
  });

  // Closing Balance Footer Row
  drawRoundedRect(ctx, innerX, y, innerW, 46, 10);
  ctx.fillStyle = '#F5F3FF';
  ctx.fill();
  ctx.strokeStyle = '#7C3AED';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#4C1D95';
  ctx.font = '800 16px Tajawal, sans-serif';
  ctx.fillText(
    `الإجمالي والصافي (${CURRENCY_META[stmtCurrency].shortAr}) · الاستردادات: ${fmtStmt(report.periodRefundedSar)}`,
    colDescX,
    y + 29,
  );
  ctx.textAlign = 'center';
  ctx.fillStyle = '#B45309';
  ctx.fillText(fmtStmtNum(report.periodDebitSar), colDebitX, y + 29);
  ctx.fillStyle = '#059669';
  ctx.fillText(fmtStmtNum(report.periodCreditSar), colCreditX, y + 29);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4C1D95';
  ctx.fillText(fmtStmt(report.closingBalanceSar), colBalX, y + 29);
  ctx.restore();
  y += 60;

  // Attached Transfer & Refund Proof Thumbnails
  const photosList = report.transferPhotos;
  if (photosList.length > 0 && y < margin + sheetH - 280) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#5B21B6';
    ctx.font = '800 20px Tajawal, sans-serif';
    ctx.fillText(
      `أرشيف صور الحوالات والاستردادات المرفقة (${photosList.length})`,
      innerX + innerW,
      y + 20,
    );
    ctx.restore();
    y += 32;

    const thumbList = photosList.slice(0, 3);
    const loadedThumbs = await Promise.all(thumbList.map((p) => loadImageSafe(p.proofUrl)));
    const boxW = (innerW - 24) / 3;
    const boxH = Math.min(220, margin + sheetH - 136 - y);
    if (boxH >= 120) {
      thumbList.forEach((p, idx) => {
        const bx = innerX + (2 - idx) * (boxW + 12);
        drawRoundedRect(ctx, bx, y, boxW, boxH, 14);
        ctx.fillStyle = '#FAF7FF';
        ctx.fill();
        ctx.strokeStyle = '#DDD6FE';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const img = loadedThumbs[idx];
        if (img) {
          const iw = boxW - 20;
          const ih = boxH - 64;
          const ratio = Math.min(iw / img.width, ih / img.height);
          const dw = img.width * ratio;
          const dh = img.height * ratio;
          ctx.drawImage(img, bx + (boxW - dw) / 2, y + 10, dw, dh);
        }

        ctx.save();
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1B1F1D';
        ctx.font = '800 14px Tajawal, sans-serif';
        ctx.fillText(`${p.sourceLabel} · ${p.orderNo}`, bx + boxW / 2, y + boxH - 30);
        ctx.fillStyle = '#6B7671';
        ctx.font = '600 13px Tajawal, sans-serif';
        ctx.fillText(`مرجع: ${p.refNo}`, bx + boxW / 2, y + boxH - 10);
        ctx.restore();
      });
    }
  }

  drawOfficialStamp(ctx, innerX + 120, margin + sheetH - 150, companyName, input.customerCode || 'ACCOUNT');

  const footerY = margin + sheetH - 66;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6B7671';
  ctx.font = '600 16px Tajawal, sans-serif';
  ctx.fillText(
    `${companyName} · كشف حساب محاسبي رسمي · خدمة العملاء: ${supportPhone}`,
    innerX + innerW,
    footerY + 26,
  );
  ctx.restore();

  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.addImage(imgData, 'JPEG', 0, 0, 210, 297);
  const dateSuffix =
    report.fromDate || report.toDate
      ? `-${report.fromDate || 'start'}_${report.toDate || 'end'}`
      : '';
  doc.save(`YemenSeloo-Statement-${input.customerCode || 'Customer'}${dateSuffix}.pdf`);
}

export async function captureDomScreenshotAsFile(params: {
  element: HTMLElement;
  fileName: string;
  backgroundColor?: string;
}): Promise<{ dataUrl: string; file: File; fileName: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }
  const blob = await domToBlob(params.element, {
    scale: 2,
    type: 'image/png',
    backgroundColor: params.backgroundColor,
    fetch: {
      requestInit: { mode: 'cors', credentials: 'same-origin' },
    },
    filter: (node) => {
      if (node instanceof HTMLElement && node.dataset.screenshotIgnore === 'true') {
        return false;
      }
      return true;
    },
  });
  if (!blob || blob.size === 0) {
    throw new Error('تعذر التقاط لقطة شاشة من الواجهة');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('تعذر قراءة بيانات لقطة الشاشة'));
    reader.readAsDataURL(blob);
  });
  const file = new File([blob], params.fileName, { type: 'image/png' });
  return { dataUrl, file, fileName: params.fileName };
}

export async function shareScreenshotFileToWhatsApp(params: {
  file: File;
  dataUrl: string;
  fileName: string;
  title: string;
  whatsappText: string;
  targetWhatsApp?: string;
}): Promise<'shared' | 'downloaded_and_opened'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [params.file] })
  ) {
    try {
      await navigator.share({
        title: params.title,
        text: params.whatsappText,
        files: [params.file],
      });
      return 'shared';
    } catch {
      // fall back to download + WhatsApp chat URL
    }
  }

  const link = document.createElement('a');
  link.href = params.dataUrl;
  link.download = params.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  const phone = (params.targetWhatsApp || SELOO_CONFIG.supportWhatsApp).replace(/[^0-9]/g, '');
  const anchor = document.createElement('a');
  anchor.href = `https://wa.me/${phone}?text=${encodeURIComponent(params.whatsappText)}`;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return 'downloaded_and_opened';
}



