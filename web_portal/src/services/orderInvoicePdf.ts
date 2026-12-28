import { jsPDF } from 'jspdf';

export interface OrderInvoiceItemInput {
  name: string;
  quantity: number;
  unitPriceSar: number;
}

export interface OrderInvoiceInput {
  orderNo: string;
  approvedAt: string | Date;
  customerName: string;
  customerPhone: string;
  customerCity?: string;
  items: OrderInvoiceItemInput[];
  totalSar: number;
  currency: string;
  totalLocal: number;
  paidTotalLocal: number;
  remainingLocal: number;
  isHalfDeferred?: boolean;
  sheinUrl?: string;
  trackingToken: string;
}

/**
 * Generates a deterministic 21x21 QR-like finder+data matrix for the tracking URL
 * without requiring any external npm QR package.
 */
function buildTrackingQrMatrix(text: string): boolean[][] {
  const size = 21;
  const matrix: boolean[][] = Array.from({ length: size }, () =>
    Array(size).fill(false)
  );

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        matrix[r0 + r][c0 + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      matrix[r][c] = (hash & 1) === 1;
    }
  }
  return matrix;
}

/**
 * Renders the Arabic RTL invoice onto an offscreen HTML5 Canvas (when in browser)
 * so Arabic shaping & RTL direction are 100% native, then embeds into jsPDF.
 * Falls back to jsPDF vector/text + QR matrix in non-DOM test environments.
 */
export function buildOrderInvoicePdf(input: OrderInvoiceInput): {
  blob: Blob;
  bytes: Uint8Array;
  trackingUrl: string;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const dateStr =
    typeof input.approvedAt === 'string'
      ? input.approvedAt.slice(0, 10)
      : input.approvedAt.toISOString().slice(0, 10);

  const trackingUrl = `https://yemen-seloo-app.web.app/?track=${encodeURIComponent(
    input.trackingToken
  )}`;
  const qrMatrix = buildTrackingQrMatrix(trackingUrl);

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1240;
    canvas.height = 1754;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(40, 40, 1160, 140);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'right';
      ctx.direction = 'rtl';
      ctx.font = 'bold 36px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText('يمن سيلو — فاتورة طلب رسمية', 1160, 105);
      ctx.font = '22px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`رقم الطلب: #${input.orderNo}   |   تاريخ الاعتماد: ${dateStr}`, 1160, 148);

      // Customer & Payment Status
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 26px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(`العميل: ${input.customerName}`, 1160, 235);
      ctx.font = '22px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(`الهاتف: ${input.customerPhone}`, 1160, 272);
      if (input.customerCity) {
        ctx.fillText(`المدينة: ${input.customerCity}`, 1160, 308);
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = input.isHalfDeferred ? '#b45309' : '#047857';
      ctx.font = 'bold 24px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(
        input.isHalfDeferred ? 'دفع جزئي (half_deferred)' : 'مدفوع بالكامل',
        60,
        245
      );

      // Table Header
      ctx.textAlign = 'right';
      let y = 370;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(40, y - 36, 1160, 52);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 22px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText('الصنف', 1160, y);
      ctx.fillText('الكمية', 520, y);
      ctx.fillText('السعر (ر.س)', 360, y);
      ctx.fillText('الإجمالي (ر.س)', 180, y);
      y += 50;

      ctx.font = '21px Tajawal, Tahoma, Arial, sans-serif';
      for (const item of input.items) {
        const lineTotal = (item.quantity * item.unitPriceSar).toFixed(2);
        ctx.fillText(String(item.name).slice(0, 42), 1160, y);
        ctx.fillText(String(item.quantity), 520, y);
        ctx.fillText(item.unitPriceSar.toFixed(2), 360, y);
        ctx.fillText(lineTotal, 180, y);
        y += 42;
      }

      // Totals
      y += 30;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(40, y - 30, 1160, 130);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 25px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(`الإجمالي بالريال السعودي: ${input.totalSar.toFixed(2)} ر.س`, 1160, y + 10);
      ctx.font = '22px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(
        `العملة المحلية (${input.currency}): ${input.totalLocal.toFixed(2)} | المدفوع: ${input.paidTotalLocal.toFixed(2)} | المتبقي: ${input.remainingLocal.toFixed(2)}`,
        1160,
        y + 55
      );

      // QR Code & Tracking URL
      const qrY = y + 140;
      const cellSize = 7;
      for (let r = 0; r < qrMatrix.length; r++) {
        for (let c = 0; c < qrMatrix[r].length; c++) {
          if (qrMatrix[r][c]) {
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(60 + c * cellSize, qrY + r * cellSize, cellSize, cellSize);
          }
        }
      }

      ctx.fillStyle = '#1d4ed8';
      ctx.font = '20px Tajawal, Tahoma, Arial, sans-serif';
      ctx.fillText(`رابط التتبع: ${trackingUrl}`, 1160, qrY + 40);
      if (input.sheinUrl) {
        ctx.fillStyle = '#475569';
        ctx.fillText(`رابط SHEIN: ${input.sheinUrl}`, 1160, qrY + 80);
      }

      const imgData = canvas.toDataURL('image/png');
      doc.addImage(imgData, 'PNG', 0, 0, 210, 297);

      const arrayBuffer = doc.output('arraybuffer');
      const bytes = new Uint8Array(arrayBuffer);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      return { blob, bytes, trackingUrl };
    }
  }

  // Fallback for non-DOM environments
  doc.setFillColor(15, 23, 42);
  doc.rect(10, 10, 190, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`Yemen Seloo Invoice #${input.orderNo} (${dateStr})`, 16, 22);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`Tracking: ${trackingUrl}`, 14, 45);

  const cellMm = 1.4;
  for (let r = 0; r < qrMatrix.length; r++) {
    for (let c = 0; c < qrMatrix[r].length; c++) {
      if (qrMatrix[r][c]) {
        doc.rect(160 + c * cellMm, 40 + r * cellMm, cellMm, cellMm, 'F');
      }
    }
  }

  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  return { blob, bytes, trackingUrl };
}
