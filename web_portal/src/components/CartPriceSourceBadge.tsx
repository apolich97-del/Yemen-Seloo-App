import React from 'react';
import { CheckCircle2, Info, Smartphone } from 'lucide-react';
import { T } from '../config/themeTokens';
import type { CartItem } from '../types/seloo';

export const CartItemPriceSourcePill: React.FC<{ item: CartItem }> = ({ item }) => {
  const isLive = item.priceSource === 'app_live';
  const isEstimated = item.priceSource === 'web_estimated';

  if (!isLive && !isEstimated && item.isCouponEligible !== false) {
    return null;
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {isLive && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          السعر الحي المؤكد عبر التطبيق
        </span>
      )}
      {isEstimated && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300">
          <Info className="h-3 w-3 shrink-0" />
          سعر تقديري من الرابط
        </span>
      )}
      {item.isCouponEligible === false && (
        <span className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2 py-0.5 text-[10px] font-extrabold text-orange-800 dark:border-orange-700/60 dark:bg-orange-950/40 dark:text-orange-300">
          غير مؤهل للكوبون
        </span>
      )}
    </div>
  );
};

export const CartPriceComparisonSummary: React.FC<{
  items: CartItem[];
  lastSyncDiff?: {
    oldTotalSar: number;
    newTotalSar: number;
    priceDiffCount: number;
  } | null;
}> = ({ items, lastSyncDiff }) => {
  const liveItems = items.filter((i) => i.priceSource === 'app_live');
  const estimatedItems = items.filter((i) => i.priceSource === 'web_estimated');

  if (liveItems.length === 0 && estimatedItems.length === 0 && !lastSyncDiff) {
    return null;
  }

  const totalSar = items.reduce((s, it) => s + it.sourcePrice * it.quantity, 0);
  const liveTotalSar = liveItems.reduce((s, it) => s + it.sourcePrice * it.quantity, 0);
  const estimatedTotalSar = estimatedItems.reduce(
    (s, it) => s + it.sourcePrice * it.quantity,
    0,
  );

  return (
    <div className={`rounded-2xl border p-3.5 space-y-2 text-xs ${T.surface}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-extrabold text-t-brand-ink">
          <Smartphone className="h-4 w-4 text-t-brand-accent" />
          <span>مقارنة وتوثيق مصدر أسعار السلة المستوردة</span>
        </div>
        <span className="font-black text-t-brand-accent tabular-nums">
          الإجمالي الحالي: {totalSar.toFixed(2)} ر.س
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-800/50 dark:bg-emerald-950/25">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
            <span>السعر الحي المؤكد عبر التطبيق</span>
            <span>{liveItems.length} قطعة</span>
          </div>
          <div className="mt-0.5 text-xs font-black text-emerald-900 dark:text-emerald-200 tabular-nums">
            {liveTotalSar.toFixed(2)} SAR
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 dark:border-amber-800/50 dark:bg-amber-950/25">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-amber-800 dark:text-amber-300">
            <span>سعر تقديري من الرابط (ar.shein.com)</span>
            <span>{estimatedItems.length} قطعة</span>
          </div>
          <div className="mt-0.5 text-xs font-black text-amber-900 dark:text-amber-200 tabular-nums">
            {estimatedTotalSar.toFixed(2)} SAR
          </div>
        </div>
      </div>

      {lastSyncDiff && lastSyncDiff.priceDiffCount > 0 && (
        <div className="rounded-xl border border-t-border bg-t-card px-3 py-2 text-[11px] font-bold text-t-ink tabular-nums">
          مقارنة التحديث: {lastSyncDiff.oldTotalSar.toFixed(2)} ر.س ⬅️{' '}
          <span className="text-emerald-700 dark:text-emerald-300">
            {lastSyncDiff.newTotalSar.toFixed(2)} ر.س
          </span>{' '}
          (تم تحديث {lastSyncDiff.priceDiffCount} قطعة)
        </div>
      )}

      {estimatedItems.length > 0 && (
        <p className={`text-[10.5px] leading-relaxed ${T.muted}`}>
          ملاحظة: روابط المشاركة عبر الويب تُظهر أسعاراً تقديرية من نطاق السعودية (ar.shein.com) وقد تختلف عن عروض السلة الحية أو الكوبونات؛ لتأكيد السعر النهائي الحي افتح الرابط داخل تطبيق يمن سيلو.
        </p>
      )}
    </div>
  );
};
