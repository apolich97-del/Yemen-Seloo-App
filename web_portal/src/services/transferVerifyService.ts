import { CURRENCY_META } from '../config/selooConfig';
import type { AppCurrency, TransferVerificationResult } from '../types/seloo';

export async function verifyTransferImage(params: {
  imageDataUrl: string;
  expectedAmount: number | string;
  expectedRefNo: string;
  expectedSenderName?: string;
  currency: AppCurrency;
}): Promise<{ ok: true; result: TransferVerificationResult } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/verify-transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl: params.imageDataUrl,
        expectedAmount: params.expectedAmount,
        expectedRefNo: params.expectedRefNo,
        expectedSenderName: params.expectedSenderName || '',
        currencyLabel: CURRENCY_META[params.currency].labelAr,
      }),
    });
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
