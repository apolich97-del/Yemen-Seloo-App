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

// ISO/IEC 18004 Error Correction Level L capacities (Byte mode) for Versions 1..6
const QR_V_CAP_L = [0, 17, 32, 53, 78, 106, 134];
const QR_V_TOTAL_CW = [0, 26, 44, 70, 100, 134, 172];
const QR_V_DATA_CW = [0, 19, 34, 55, 80, 108, 136];
const QR_V_EC_CW = [0, 7, 10, 15, 20, 26, 18]; // V6 has 2 blocks of 9 EC? Wait: V6-L is 2 blocks: (68+9)*2? No, V6-L is 2 blocks of (68 data, 18 EC) -> 136 data, 36 EC. Let's use 1-block versions 1..5 + 2-block V6 cleanly.
const QR_ALIGN_POS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
};

// GF(256) exp & log tables for Reed-Solomon (primitive poly 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecLen; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

/**
 * Encodes a UTF-8 string into a scannable ISO/IEC 18004 QR Code matrix
 * (Byte mode, Error Correction Level L, Versions 1..6).
 */
export function encodeQrMatrix(text: string): boolean[][] {
  const utf8 = new TextEncoder().encode(text);
  let version = 1;
  while (version <= 6 && utf8.length > QR_V_CAP_L[version]) {
    version++;
  }
  if (version > 6) {
    throw new Error('QR payload exceeds Version 6 capacity');
  }

  const size = 17 + version * 4;
  const dataCwCount = QR_V_DATA_CW[version];

  // Bit stream: Mode (0100 = Byte), Length (8 bits for V1..6), Data, Terminator, Pad
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4);
  pushBits(utf8.length, 8);
  for (const b of utf8) pushBits(b, 8);
  const maxBits = dataCwCount * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(dataCwCount);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
    dataCw[i] = byte;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCwCount; i++, p++) {
    dataCw[i] = padBytes[p % 2];
  }

  // Error correction codewords (V1..5: 1 block; V6: 2 blocks of 68 data + 18 EC)
  let codewords: number[] = [];
  if (version <= 5) {
    const ec = rsComputeEc(dataCw, QR_V_EC_CW[version]);
    codewords = [...dataCw, ...ec];
  } else {
    const b1 = dataCw.slice(0, 68);
    const b2 = dataCw.slice(68, 136);
    const ec1 = rsComputeEc(b1, 18);
    const ec2 = rsComputeEc(b2, 18);
    for (let i = 0; i < 68; i++) codewords.push(b1[i], b2[i]);
    for (let i = 0; i < 18; i++) codewords.push(ec1[i], ec2[i]);
  }

  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setModule = (r: number, c: number, val: boolean, isFunc = true) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      matrix[r][c] = val;
      if (isFunc) reserved[r][c] = true;
    }
  };

  // Finder patterns (7x7) + separators
  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const isDark =
          inBox &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setModule(rr, cc, isDark, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns (V2+)
  const align = QR_ALIGN_POS[version];
  for (const r of align) {
    for (const c of align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isDark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setModule(r + dr, c + dc, isDark, true);
        }
      }
    }
  }

  // Dark module & reserve format info areas
  setModule(size - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = size - 8; i < size; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }

  // Place data bits (zig-zag) + Mask 0 ((r + c) % 2 === 0)
  const bitStream: number[] = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);
  }

  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!reserved[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
          matrix[r][c] = masked === 1;
        }
      }
    }
    up = !up;
  }

  // Format Info for Error Correction L (01) + Mask 0 (000) -> 15-bit BCH: 0x77c4
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >> i) & 1) === 1;
    if (i < 6) matrix[i][8] = bit;
    else if (i < 8) matrix[i + 1][8] = bit;
    else matrix[size - 15 + i][8] = bit;

    if (i < 8) matrix[8][size - 1 - i] = bit;
    else if (i < 9) matrix[8][15 - i] = bit;
    else matrix[8][14 - i] = bit;
  }

  return matrix;
}

/**
 * Renders the Arabic RTL invoice onto an offscreen HTML5 Canvas (when in browser)
 * so Arabic shaping & RTL direction are 100% native, then embeds into jsPDF
 * with a scannable ISO/IEC 18004 QR code.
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
  const qrMatrix = encodeQrMatrix(trackingUrl);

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

      // Scannable QR Code & Tracking URL
      const qrY = y + 140;
      const cellSize = Math.max(4, Math.floor(180 / qrMatrix.length));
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

  const cellMm = 32 / qrMatrix.length;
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
