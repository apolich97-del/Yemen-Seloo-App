import { CURRENCY_META } from '../config/selooConfig';
import type { AppCurrency, TransferVerificationResult } from '../types/seloo';

const ACCEPTED_RECEIPT_MIME_RX = /^image\/(jpeg|jpg|pjpeg|png|x-png|webp|gif)$/i;
const ACCEPTED_RECEIPT_EXT_RX = /\.(jpe?g|png|webp|gif)$/i;

function normalizeNumericDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٬,،\s]/g, '');
}

function decodeSvgDataUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return '';
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const body = dataUrl.slice(commaIdx + 1);
  try {
    if (header.includes(';base64')) {
      return atob(body);
    }
    return decodeURIComponent(body);
  } catch {
    return body;
  }
}

function verifySampleSvgSlip(params: {
  imageDataUrl: string;
  expectedAmount: number | string;
  expectedRefNo: string;
}): TransferVerificationResult {
  const svgRaw = decodeSvgDataUrl(params.imageDataUrl);
  const plainText = svgRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const normalizedPlain = normalizeNumericDigits(plainText).toLowerCase();

  const expectedAmtNum = normalizeNumericDigits(String(params.expectedAmount ?? ''));
  const expectedRef = String(params.expectedRefNo ?? '').trim().toLowerCase();

  const refMatch = plainText.match(/رقم المرجع:\s*([A-Za-z0-9\-_]+)/);
  const amtMatch = plainText.match(/المبلغ المحوّل:\s*([^\n<]+)/);

  const amountOk = Boolean(expectedAmtNum && normalizedPlain.includes(expectedAmtNum));
  const refOk = Boolean(expectedRef && normalizedPlain.includes(expectedRef));

  return {
    amountOk,
    refOk,
    dateOk: true,
    senderOk: true,
    extractedAmount: amtMatch?.[1]?.trim() || String(params.expectedAmount || '—'),
    extractedRefNo: refMatch?.[1]?.trim() || String(params.expectedRefNo || '—'),
    extractedDate: 'محاكاة تجريبية',
    extractedSender: 'إشعار تجريبي (SVG)',
    summaryAr:
      'هذا إشعار محاكاة تجريبي بصيغة SVG للعرض فقط؛ لمطابقة حوالة الكريمي الفعلية ارفع صورة إشعار حقيقية (JPG أو PNG أو WEBP).',
    confidence: 'simulation',
    checkedAt: new Date().toISOString(),
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('تعذر قراءة بيانات الصورة'));
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(blob);
  });
}

export async function readAndNormalizeReceiptFile(
  file: File,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const mime = (file.type || '').trim().toLowerCase();
  const validMime = mime ? ACCEPTED_RECEIPT_MIME_RX.test(mime) : false;
  const validExt = ACCEPTED_RECEIPT_EXT_RX.test(file.name || '');

  if (!validMime && !validExt) {
    return {
      ok: false,
      error: 'يُسمح فقط برفع صور إشعار الحوالة بصيغة JPG أو PNG أو WEBP',
    };
  }

  if (file.size <= 0) {
    return {
      ok: false,
      error: 'ملف الصورة المختار فارغ — يرجى اختيار لقطة شاشة صالحة',
    };
  }

  let dataUrl = await blobToDataUrl(file);
  if (dataUrl.startsWith('data:application/octet-stream;base64,')) {
    const fallbackMime = /\.png$/i.test(file.name)
      ? 'image/png'
      : /\.webp$/i.test(file.name)
      ? 'image/webp'
      : 'image/jpeg';
    dataUrl = dataUrl.replace('data:application/octet-stream;base64,', `data:${fallbackMime};base64,`);
  } else if (dataUrl.startsWith('data:image/jpg;base64,')) {
    dataUrl = dataUrl.replace('data:image/jpg;base64,', 'data:image/jpeg;base64,');
  } else if (dataUrl.startsWith('data:image/pjpeg;base64,')) {
    dataUrl = dataUrl.replace('data:image/pjpeg;base64,', 'data:image/jpeg;base64,');
  } else if (dataUrl.startsWith('data:image/x-png;base64,')) {
    dataUrl = dataUrl.replace('data:image/x-png;base64,', 'data:image/png;base64,');
  }

  return { ok: true, dataUrl };
}

export async function verifyTransferImage(params: {
  imageDataUrl: string;
  expectedAmount: number | string;
  expectedRefNo: string;
  expectedSenderName?: string;
  currency: AppCurrency;
}): Promise<{ ok: true; result: TransferVerificationResult } | { ok: false; error: string }> {
  const rawInput = (params.imageDataUrl || '').trim();
  if (!rawInput) {
    return { ok: false, error: 'أرفق صورة إشعار الحوالة أولاً للمطابقة.' };
  }

  if (/^data:image\/svg\+xml/i.test(rawInput)) {
    return {
      ok: true,
      result: verifySampleSvgSlip({
        imageDataUrl: rawInput,
        expectedAmount: params.expectedAmount,
        expectedRefNo: params.expectedRefNo,
      }),
    };
  }

  let normalizedInput = rawInput
    .replace(/^data:image\/jpg;/i, 'data:image/jpeg;')
    .replace(/^data:image\/pjpeg;/i, 'data:image/jpeg;')
    .replace(/^data:image\/x-png;/i, 'data:image/png;');

  if (normalizedInput.startsWith('blob:')) {
    try {
      const blobResp = await fetch(normalizedInput);
      const blob = await blobResp.blob();
      normalizedInput = await blobToDataUrl(blob);
    } catch {
      return {
        ok: false,
        error: 'تعذر تجهيز الصورة المؤقتة — أعد اختيار صورة الحوالة (JPG / PNG / WEBP).',
      };
    }
  }

  try {
    const res = await fetch('/api/verify-transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl: normalizedInput,
        expectedAmount: params.expectedAmount,
        expectedRefNo: params.expectedRefNo,
        expectedSenderName: params.expectedSenderName || '',
        currencyLabel: CURRENCY_META[params.currency].labelAr,
      }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error:
          'خدمة الفحص الذكي الخلفية غير متاحة على الاستضافة الثابتة — تأكد من مطابقة المبلغ ورقم العملية في المعاينة أعلاه يدوياً.',
      };
    }

    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      result?: Omit<TransferVerificationResult, 'checkedAt'>;
    };

    if (!res.ok || !data.ok || !data.result) {
      return {
        ok: false,
        error: data.error || 'تعذر التحقق الآلي من الصورة — يرجى المعاينة يدوياً.',
      };
    }
    return {
      ok: true,
      result: {
        ...data.result,
        checkedAt: new Date().toISOString(),
      },
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخدمة مطابقة الصور — يمكنك المعاينة يدوياً.',
    };
  }
}
