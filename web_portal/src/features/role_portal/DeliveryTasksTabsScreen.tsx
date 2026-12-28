import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { MapPin, RefreshCw, Truck } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { formatNumber } from './rolePortalUtils';

interface DeliveryTaskRow {
  id: string;
  orderNo: string;
  customerName: string;
  shippingMode: string;
  shippingGovernorate: string;
  shippingOffice: string;
  status: string;
  totalLocal: number;
  paidTotalLocal: number;
  remainingLocal: number;
  deliveryFeeSar: number;
  deliveryIncreaseLocal: number;
  lostFreeDelivery: boolean;
  currency: string;
}

export const DeliveryTasksTabsScreen: React.FC = () => {
  const [tab, setTab] = useState<'local' | 'governorates'>('local');
  const [rows, setRows] = useState<DeliveryTaskRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadTasks = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(
          collection(ctx.db, 'orders'),
          where('status', 'in', ['shipped', 'outForDelivery']),
          orderBy('createdAt', 'desc'),
          limit(60),
        ),
      );
      setRows(
        snap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            orderNo: String(x.orderNo || d.id),
            customerName: String(x.customerName || 'عميل'),
            shippingMode: String(x.shippingMode || 'local'),
            shippingGovernorate: String(x.shippingGovernorate || ''),
            shippingOffice: String(x.shippingOffice || ''),
            status: String(x.status || ''),
            totalLocal: Number(x.totalLocal ?? 0),
            paidTotalLocal: Number(x.paidTotalLocal ?? 0),
            remainingLocal: Number(x.remainingLocal ?? 0),
            deliveryFeeSar: Number(x.deliveryFeeSar ?? 0),
            deliveryIncreaseLocal: Number(x.deliveryIncreaseLocal ?? 0),
            lostFreeDelivery: x.lostFreeDelivery === true,
            currency: String(x.currency || 'YER'),
          };
        }),
      );
    } catch (e) {
      setErr(String((e as Error)?.message || 'تعذّر تحميل الطلبات الجاهزة للتوصيل'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const localRows = useMemo(
    () => rows.filter((r) => r.shippingMode === 'local' || r.shippingMode === 'home' || !r.shippingMode),
    [rows],
  );
  const govRows = useMemo(
    () => rows.filter((r) => r.shippingMode !== 'local' && r.shippingMode !== 'home' && !!r.shippingMode),
    [rows],
  );
  const activeRows = tab === 'local' ? localRows : govRows;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2">
            <Truck className="h-5 w-5 text-sky-600" />
            الطلبات الجاهزة للتوصيل (محلي / محافظات)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            فصل كامل بين التوصيل داخل المدينة وشحنات المحافظات مع كشف مالي صريح لكل مهمة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTasks()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('local')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'local'
              ? 'bg-sky-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          طلبات التوصيل المحلي ({localRows.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('governorates')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'governorates'
              ? 'bg-amber-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          طلبات المحافظات الأخرى ({govRows.length})
        </button>
      </div>

      {err && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 px-4 py-2 text-xs font-bold text-rose-700">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {activeRows.map((o) => {
          const isCourier = o.shippingMode === 'gov_courier';
          const isOffice = o.shippingMode === 'gov_office' || o.shippingMode === 'governorate';
          return (
            <div
              key={o.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-black text-sm">طلب #{o.orderNo} — {o.customerName}</div>
                  {tab === 'governorates' && (
                    <div className="mt-1 inline-flex items-center gap-1 rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                      <MapPin className="h-3 w-3" />
                      {isCourier ? 'مندوبنا بالمحافظة' : isOffice ? 'شحنة لمكتب الشحن' : o.shippingMode}
                      {o.shippingGovernorate ? ` — ${o.shippingGovernorate}` : ''}
                      {o.shippingOffice ? ` (${o.shippingOffice})` : ''}
                    </div>
                  )}
                </div>
                <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold">
                  {o.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                <div>الإجمالي: <strong>{formatNumber(o.totalLocal, 0)} {o.currency}</strong></div>
                <div>المدفوع: <strong>{formatNumber(o.paidTotalLocal, 0)} {o.currency}</strong></div>
                <div className="text-rose-700 dark:text-rose-300">
                  المتبقي للتحصيل: <strong>{formatNumber(o.remainingLocal, 0)} {o.currency}</strong>
                </div>
                <div>
                  التوصيل:{' '}
                  <strong>
                    {o.deliveryFeeSar === 0 && !o.lostFreeDelivery
                      ? 'مجاني'
                      : o.lostFreeDelivery
                        ? 'فُقد المجاني (1,000 ر.ي)'
                        : `${formatNumber(o.deliveryFeeSar)} ر.س`}
                  </strong>
                </div>
                {o.deliveryIncreaseLocal > 0 && (
                  <div className="col-span-2 text-amber-700 dark:text-amber-300">
                    زيادة مكتب الشحن: <strong>{formatNumber(o.deliveryIncreaseLocal, 0)} ر.ي</strong> (خارج حق المندوب)
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {activeRows.length === 0 && !loading && (
          <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-400">
            لا توجد طلبات جاهزة في هذا التبويب حالياً.
          </div>
        )}
      </div>
    </div>
  );
};
