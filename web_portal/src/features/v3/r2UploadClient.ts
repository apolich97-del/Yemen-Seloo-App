import { getCurrentFirebaseIdToken } from './firebaseSparkClient';

const MAX_BYTES = 150 * 1024;

export interface R2ProofUploadResult {
  url: string;
  size: number;
  contentType: 'image/webp' | 'image/jpeg';
}

async function compressImageFileUnder150Kb(
  file: File,
): Promise<{ blob: Blob; contentType: 'image/webp' | 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1080;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذّر تهيئة ضغط الصورة في المتصفح');
  }
  ctx.drawImage(bitmap, 0, 0, w, h);

  const encode = (mime: 'image/webp' | 'image/jpeg', q: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q));

  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const q of [0.72, 0.55, 0.4]) {
      const blob = await encode(mime, q);
      if (blob && blob.size > 0 && blob.size <= MAX_BYTES) {
        return { blob, contentType: mime };
      }
    }
  }

  throw new Error('حجم الصورة يتجاوز 150KB حتى بعد الضغط — التقط صورة أوضح وأقرب');
}

export async function uploadProofToR2(params: {
  workerBaseUrl: string;
  folder: 'proof' | 'settlement' | 'master' | 'return' | 'refund' | 'guide' | 'invoice' | 'catalog';
  docId: string;
  file: File;
}): Promise<R2ProofUploadResult> {
  const base = params.workerBaseUrl.trim().replace(/\/+$/, '');
  if (!base) {
    throw new Error('يرجى ضبط رابط Cloudflare R2 Worker أولاً');
  }

  const token = await getCurrentFirebaseIdToken();
  if (!token) {
    throw new Error('سجّل الدخول بحساب Firebase أولاً للرفع إلى Cloudflare R2');
  }

  const { blob, contentType } = await compressImageFileUnder150Kb(params.file);
  const cleanId = params.docId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('معرّف المستند غير صالح');
  }

  const res = await fetch(`${base}/${params.folder}/${cleanId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
    },
    body: blob,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || `فشل الرفع (${res.status})`);
  }

  return {
    url: payload.url,
    size: blob.size,
    contentType,
  };
}

const MAX_CUSTOMER_INVOICE_PDF_BYTES = 1536 * 1024; // 1.5 MB

export interface R2CustomerInvoiceUploadResult {
  url: string;
  key: string;
  size: number;
  contentType: 'application/pdf';
}

export async function uploadCustomerInvoicePdfToR2(params: {
  workerBaseUrl: string;
  orderId: string;
  pdfBlob: Blob;
}): Promise<R2CustomerInvoiceUploadResult> {
  const base = params.workerBaseUrl.trim().replace(/\/+$/, '');
  if (!base) {
    throw new Error('يرجى ضبط رابط Cloudflare R2 Worker أولاً (VITE_R2_WORKER_URL)');
  }
  const cleanId = params.orderId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('معرّف الطلب غير صالح لرفع الفاتورة');
  }
  if (params.pdfBlob.size === 0) {
    throw new Error('ملف الفاتورة فارغ');
  }
  if (params.pdfBlob.size > MAX_CUSTOMER_INVOICE_PDF_BYTES) {
    throw new Error('حجم ملف الفاتورة يتجاوز الحد المسموح (1.5 MB)');
  }
  const token = await getCurrentFirebaseIdToken();
  if (!token) {
    throw new Error('سجّل الدخول بحساب Firebase أولاً للرفع إلى Cloudflare R2');
  }

  const res = await fetch(`${base}/customer_invoices/${cleanId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/pdf',
    },
    body: params.pdfBlob,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    url?: string;
    key?: string;
    error?: string;
  };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || `فشل رفع الفاتورة (${res.status})`);
  }

  return {
    url: payload.url,
    key: payload.key || `customer_invoices/${cleanId}.pdf`,
    size: params.pdfBlob.size,
    contentType: 'application/pdf',
  };
}
