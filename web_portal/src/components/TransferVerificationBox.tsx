import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  ScanSearch,
  X,
  XCircle,
} from 'lucide-react';
import { useSeloo } from '../context/SelooContext';
import { verifyTransferImage } from '../services/transferVerifyService';
import type { AppCurrency, TransferVerificationResult } from '../types/seloo';

interface TransferVerificationBoxProps {
  proofUrl: string;
  expectedAmount: number | string;
  expectedRefNo: string;
  expectedSenderName?: string;
  currency: AppCurrency;
  verification: TransferVerificationResult | null | undefined;
  onVerified: (result: TransferVerificationResult) => void;
  compact?: boolean;
}

export const TransferVerificationBox: React.FC<TransferVerificationBoxProps> = ({
  proofUrl,
  expectedAmount,
  expectedRefNo,
  expectedSenderName,
  currency,
  verification,
  onVerified,
  compact = false,
}) => {
  const { isOnline, registerRetryAction } = useSeloo();
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [zoomOpen, setZoomOpen] = useState(false);

  if (!proofUrl) return null;

  const handleRunCheck = async () => {
    if (!isOnline) {
      registerRetryAction('فحص ومطابقة صورة الحوالة', () => handleRunCheck());
      setErrorMsg('لا يوجد اتصال بالإنترنت لتشغيل مطابقة الحوالة مع الخادم');
      return;
    }
    setChecking(true);
    setErrorMsg('');
    const res = await verifyTransferImage({
      imageDataUrl: proofUrl,
      expectedAmount,
      expectedRefNo,
      expectedSenderName,
      currency,
    });
    setChecking(false);
    if (res.ok) {
      onVerified(res.result);
    } else {
      setErrorMsg(res.error);
    }
  };

  return (
    <div className="rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 space-y-2.5 dark:border-[#342370] dark:bg-[#1B1536]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
          معاينة ومطابقة صورة الحوالة مع البيانات المدخلة
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E9D5FF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#5B21B6] hover:bg-[#F3EBFF] dark:border-[#3D2E73] dark:bg-[#130F24] dark:text-[#DDD6FE]"
          >
            <Eye className="h-3.5 w-3.5" />
            معاينة مكبّرة
          </button>
          <button
            type="button"
            disabled={checking || !isOnline}
            onClick={handleRunCheck}
            className="inline-flex items-center gap-1 rounded-lg bg-[#7C3AED] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#5B21B6] disabled:opacity-50 disabled:cursor-not-allowed dark:bg-[#5B2EFF]"
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ScanSearch className="h-3.5 w-3.5" />
            )}
            {!isOnline
              ? 'مطابقة (بلا إنترنت)'
              : verification
              ? 'إعادة المطابقة'
              : 'فحص ومطابقة الآن'}
          </button>
        </div>
      </div>

      <div className={`grid gap-3 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        <div
          onClick={() => setZoomOpen(true)}
          className="cursor-pointer overflow-hidden rounded-xl border border-[#E9D5FF] bg-white dark:border-[#342370] dark:bg-[#130F24]"
        >
          <img
            src={proofUrl}
            alt="صورة إشعار الحوالة"
            className="h-40 w-full bg-gray-50 object-contain dark:bg-[#0E0A1D]"
          />
        </div>

        <div className="rounded-xl border border-gray-100 bg-white p-2.5 text-xs space-y-1.5 dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]">
          <div className="font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
            البيانات المدخلة للمقارنة:
          </div>
          <div className="flex justify-between text-[11px]">
            <span className="text-[#6B7671] dark:text-[#A79CC8]">المبلغ المدخل:</span>
            <span className="font-bold">{expectedAmount || '—'}</span>
          </div>
          <div className="flex justify-between text-[11px]">
            <span className="text-[#6B7671] dark:text-[#A79CC8]">رقم العملية:</span>
            <span className="font-bold" dir="ltr">
              {expectedRefNo || '—'}
            </span>
          </div>
          {expectedSenderName && (
            <div className="flex justify-between text-[11px]">
              <span className="text-[#6B7671] dark:text-[#A79CC8]">اسم المرسل:</span>
              <span className="font-bold">{expectedSenderName}</span>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {errorMsg}
            </div>
          )}

          {verification && (
            <div className="mt-2 border-t border-gray-100 pt-2 space-y-1 dark:border-[#2D2354]">
              <div className="text-[11px] font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                نتيجة مطابقة الصورة:
              </div>
              <MatchBadge ok={verification.amountOk} label="المبلغ" extracted={verification.extractedAmount} />
              <MatchBadge ok={verification.refOk} label="رقم العملية" extracted={verification.extractedRefNo} />
              <MatchBadge ok={verification.senderOk} label="المرسل" extracted={verification.extractedSender} />
              <MatchBadge ok={verification.dateOk} label="التاريخ" extracted={verification.extractedDate} />
              {verification.summaryAr && (
                <p className="mt-1 rounded-lg bg-[#FAF7FF] p-1.5 text-[11px] text-[#374151] dark:bg-[#1B1536] dark:text-[#C4B8E8]">
                  {verification.summaryAr}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="relative max-h-[90vh] max-w-2xl overflow-auto rounded-2xl bg-white p-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="absolute left-3 top-3 rounded-full bg-black/70 p-1.5 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={proofUrl}
              alt="معاينة إشعار الحوالة"
              className="max-h-[82vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

const MatchBadge: React.FC<{ ok: boolean; label: string; extracted?: string }> = ({
  ok,
  label,
  extracted,
}) => (
  <div className="flex items-center justify-between gap-2 text-[11px]">
    <span className="flex items-center gap-1 font-semibold">
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
      )}
      <span className={ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
        {label}: {ok ? 'مطابق' : 'غير مطابق'}
      </span>
    </span>
    {extracted && (
      <span className="max-w-[140px] truncate text-gray-500 dark:text-[#A79CC8]">
        {extracted}
      </span>
    )}
  </div>
);
