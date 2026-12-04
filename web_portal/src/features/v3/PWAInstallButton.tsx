import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from './usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'surface';
  allowIosHint?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  allowIosHint = true,
}) => {
  const {
    canInstallNative,
    canShowIosHint,
    isStandalone,
    installing,
    triggerNativeInstall,
  } = usePWAInstall();
  const [iosModalOpen, setIosModalOpen] = useState(false);

  if (isStandalone) return null;
  if (!canInstallNative && !(allowIosHint && canShowIosHint)) return null;

  const handleClick = async () => {
    if (canInstallNative) {
      await triggerNativeInstall();
      return;
    }
    if (canShowIosHint) {
      setIosModalOpen(true);
    }
  };

  const btnClasses =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/25 whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B21B6] whitespace-nowrap shrink-0';

  return (
    <>
      <button
        type="button"
        disabled={installing}
        onClick={() => void handleClick()}
        title="تثبيت يمن سيلو كتطبيق مستقل"
        className={btnClasses}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{installing ? 'جاري التثبيت...' : 'تثبيت كتطبيق'}</span>
      </button>

      {iosModalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
          onClick={() => setIosModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-5 text-[#1B1F1D] shadow-2xl space-y-3 sm:rounded-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C3AED]/15 text-[#7C3AED] dark:text-[#C4B5FD]">
                  <Smartphone className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-black">تثبيت تطبيق يمن سيلو على iPhone</h3>
                  <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    يعمل كتطبيق مستقل بملء الشاشة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIosModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-[#221A40]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ol className="space-y-2 rounded-2xl bg-[#FAF7FF] p-3.5 text-xs font-bold leading-relaxed dark:bg-[#1B1536]">
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7C3AED] text-[11px] font-black text-white">
                  1
                </span>
                <span>
                  اضغط زر المشاركة <Share className="mx-0.5 inline h-4 w-4 text-[#7C3AED]" /> في شريط متصفح Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7C3AED] text-[11px] font-black text-white">
                  2
                </span>
                <span>اختر «إضافة إلى الشاشة الرئيسية» ثم اضغط «إضافة».</span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setIosModalOpen(false)}
              className="w-full rounded-xl bg-[#7C3AED] py-2.5 text-xs font-extrabold text-white hover:bg-[#5B21B6]"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
