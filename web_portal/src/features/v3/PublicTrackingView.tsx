import React, { useEffect, useState } from 'react';
import { PackageCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  getPublicTrackingByToken,
  type V3PublicTrackingRecord,
} from './v3FirestoreSync';

interface PublicTrackingViewProps {
  token: string;
  onExit?: () => void;
}

export const PublicTrackingView: React.FC<PublicTrackingViewProps> = ({
  token,
  onExit,
}) => {
  const [record, setRecord] = useState<V3PublicTrackingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getPublicTrackingByToken(token);
      setRecord(data);
      if (!data) {
        setError('لم يتم العثور على شحنة مرتبطة بهذا الرمز العام.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات التتبع');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-violet-600 dark:text-violet-400" />
            <h1 className="text-lg font-bold tracking-tight whitespace-nowrap">
              متابعة طلب يمن سيلو
            </h1>
          </div>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              العودة للمتجر
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : error || !record ? (
            <div className="space-y-4 text-center py-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {error || 'بيانات التتبع غير متوفرة حالياً.'}
              </p>
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <RefreshCw className="h-4 w-4" />
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{record.trackingToken}</span>
                    <span aria-hidden="true">·</span>
                    <span>الطلب {record.orderId}</span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {record.statusLabelAr}
                  </h2>
                </div>
                <PackageCheck className="h-6 w-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
              </div>

              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">اسم العميل</dt>
                  <dd className="mt-0.5 font-semibold">{record.customerFirstName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">المدينة</dt>
                  <dd className="mt-0.5 font-semibold">{record.city || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">عدد القطع</dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-semibold">
                    {record.totalItemsCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">أرقام الشحنات (آخر 4)</dt>
                  <dd className="mt-0.5 font-mono tabular-nums font-semibold">
                    {record.gshLast4.length > 0 ? record.gshLast4.join(' · ') : 'قيد التجهيز'}
                  </dd>
                </div>
              </dl>

              {record.city && (
                <div className="pt-1">
                  <a
                    href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(record.city + ' اليمن')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 px-2.5 py-1 text-xs font-bold text-sky-800 dark:text-sky-200"
                  >
                    عرض موقع {record.city} على خريطة OpenStreetMap المجانية
                  </a>
                </div>
              )}
              <p className="border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-500 dark:text-slate-400">
                هذه الصفحة محمية ولا تعرض أي بيانات شخصية حساسة أو مبالغ مالية.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
