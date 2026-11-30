import React, { useState } from 'react';
import { Download, Eye, Loader2, X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';
import {
  downloadReceiptPdf,
  generateReceiptPreviewDataUrl,
} from '../services/receiptPdfService';
import type { Order, OrderReceipt } from '../types/seloo';

interface ReceiptPdfActionsProps {
  order: Order;
  receipt: OrderReceipt;
  compact?: boolean;
}

export const ReceiptPdfActions: React.FC<ReceiptPdfActionsProps> = ({
  order,
  receipt,
  compact = false,
}) => {
  const { settings, showToast } = useSeloo();
  const [downloading, setDownloading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadReceiptPdf({ order, receipt, settings });
      showToast(`تم تحميل إيصال ${receipt.receiptNo} بصيغة PDF ✓`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF';
      showToast(msg, 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handlePreview = async () => {
    setPreviewLoading(true);
    try {
      const dataUrl = await generateReceiptPreviewDataUrl({ order, receipt, settings });
      setPreviewUrl(dataUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر معاينة الإيصال';
      showToast(msg, 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className={`inline-flex items-center gap-1 rounded-lg bg-[#7C3AED] font-bold text-white transition hover:bg-[#5B21B6] disabled:opacity-60 dark:bg-[#5B2EFF] ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          {downloading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span>تحميل PDF</span>
        </button>

        <button
          type="button"
          onClick={handlePreview}
          disabled={previewLoading}
          title="معاينة الإيصال المطبوع بهوية يمن سيلو"
          className={`inline-flex items-center gap-1 rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] font-bold text-[#7C3AED] transition hover:bg-[#F3E8FF] disabled:opacity-60 dark:border-[#3D2E73] dark:bg-[#211746] dark:text-[#DDD6FE] ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          {previewLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          <span>معاينة</span>
        </button>
      </div>

      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
          onClick={() => setPreviewUrl(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-[#2D2354]">
              <div>
                <h4 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  معاينة الإيصال الرسمي — {receipt.receiptNo}
                </h4>
                <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                  مطبوع بهوية يمن سيلو وجاهز للتحميل بصيغة PDF
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#F7F5FB] p-3 dark:bg-[#090714]">
              <img
                src={previewUrl}
                alt={`إيصال ${receipt.receiptNo}`}
                className="mx-auto w-full max-w-xl rounded-xl border border-[#E9D5FF] shadow-md dark:border-[#342370]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 bg-white px-4 py-3 dark:border-[#2D2354] dark:bg-[#130F24]">
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-bold text-gray-600 dark:border-[#342370] dark:text-[#C4B8E8]"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] disabled:opacity-60 dark:bg-[#5B2EFF]"
              >
                {downloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>تحميل PDF بهوية يمن سيلو</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
