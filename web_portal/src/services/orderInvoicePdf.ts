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

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(10, 10, 190, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('Yemen Seloo — Official Order Invoice', 16, 20);
  doc.setFontSize(9);
  doc.text(`Order #${input.orderNo}  |  Approved: ${dateStr}`, 16, 27);

  // Customer & Payment Status
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(`Customer: ${input.customerName}`, 14, 42);
  doc.text(`Phone: ${input.customerPhone}`, 14, 48);
  if (input.customerCity) {
    doc.text(`City: ${input.customerCity}`, 14, 54);
  }
  doc.text(
    `Payment Status: ${
      input.isHalfDeferred ? 'Half Deferred (half_deferred)' : 'Paid in Full'
    }`,
    120,
    42
  );

  // Items
  let y = 66;
  doc.setFillColor(241, 245, 249);
  doc.rect(10, y - 5, 190, 8, 'F');
  doc.setFontSize(10);
  doc.text('Item', 14, y);
  doc.text('Qty', 120, y);
  doc.text('Unit (SAR)', 140, y);
  doc.text('Total (SAR)', 170, y);
  y += 8;

  for (const item of input.items) {
    const lineTotal = (item.quantity * item.unitPriceSar).toFixed(2);
    doc.text(String(item.name).slice(0, 48), 14, y);
    doc.text(String(item.quantity), 120, y);
    doc.text(item.unitPriceSar.toFixed(2), 140, y);
    doc.text(lineTotal, 170, y);
    y += 7;
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
  }

  // Totals
  y += 6;
  doc.setFontSize(11);
  doc.text(`Total (SAR): ${input.totalSar.toFixed(2)} SAR`, 14, y);
  y += 6;
  doc.text(
    `Total (${input.currency}): ${input.totalLocal.toFixed(2)} ${input.currency}`,
    14,
    y
  );
  y += 6;
  doc.text(
    `Paid: ${input.paidTotalLocal.toFixed(2)} ${input.currency}  |  Remaining: ${input.remainingLocal.toFixed(2)} ${input.currency}`,
    14,
    y
  );

  // Links
  y += 10;
  doc.setFontSize(9);
  doc.text(`Tracking URL: ${trackingUrl}`, 14, y);
  if (input.sheinUrl) {
    y += 6;
    doc.text(`SHEIN URL: ${input.sheinUrl}`, 14, y);
  }

  // Terms
  y += 12;
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text(
    'Terms: Subject to Yemen Seloo return & exchange policy. Deferred balances are due upon delivery.',
    14,
    y
  );

  const arrayBuffer = doc.output('arraybuffer');
  const bytes = new Uint8Array(arrayBuffer);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  return { blob, bytes, trackingUrl };
}
