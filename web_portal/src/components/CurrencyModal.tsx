import React from 'react';
import { CheckCircle2, Globe, X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';
import type { AppCurrency } from '../types/seloo';

interface CurrencyModalProps {
  open: boolean;
  onClose: () => void;
}

export const CurrencyModal: React.FC<CurrencyModalProps> = ({ open, onClose }) => {
  const { currency, setCurrency, settings, triggerActionGuide } = useSeloo();

  if (!open) return null;

  const options: Array<{
    key: AppCurrency;
    title: string;
    subtitle: string;
    iconColor: string;
  }> = [
    {
      key: 'sar',
      title: 'الريال السعودي (SAR)',
      subtitle: 'العملة الأساسية (سعر الصرف: 1)',
      iconColor: 'text-[#7C3AED] dark:text-[#A78BFA]',
    },
    {
      key: 'usd',
      title: 'الدولار الأمريكي (USD)',
      subtitle: `1$ = ${(settings.sarPerUsd || 3.75).toFixed(2)} ر.س · شمال ${settings.usdRateNorth} / جنوب ${settings.usdRateSouth}`,
      iconColor: 'text-sky-600 dark:text-sky-400',
    },
    {
      key: 'north',
      title: 'الريال اليمني (شمال)',
      subtitle: `سعر الصرف: ${settings.rateNorth} ريال / ر.س`,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      key: 'south',
      title: 'الريال اليمني (جنوب)',
      subtitle: `سعر الصرف: ${settings.rateSouth} ريال / ر.س`,
      iconColor: 'text-orange-500 dark:text-orange-400',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 dark:bg-black/75"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            اختر منطقة التسعير
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-[#2D2354]">
          {options.map((opt) => {
            const active = currency === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setCurrency(opt.key);
                  triggerActionGuide('currency_switch');
                  onClose();
                }}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-right transition hover:bg-[#FAF7FF] dark:hover:bg-[#1B1536]"
              >
                <Globe className={`h-6 w-6 shrink-0 ${opt.iconColor}`} />
                <div className="flex-1">
                  <div className="text-sm font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {opt.title}
                  </div>
                  <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">{opt.subtitle}</div>
                </div>
                {active && (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[#7C3AED] dark:text-[#A78BFA]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-gray-500 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
