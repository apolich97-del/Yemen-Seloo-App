import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import {
  Timestamp,
  collection,
  getCountFromServer,
  query,
  where,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import type { SimpleCsStaff } from './CsWarningsDirectivesTabs';

type PeriodKey = 'today' | '7d' | '30d';

interface StaffMetricRow {
  uid: string;
  fullName: string;
  role: string;
  isActive: boolean;
  isTemporarilySuspended: boolean;
  activeTickets: number;
  resolvedTickets: number;
}

export const CsPerformanceTab: React.FC<{
  staff: SimpleCsStaff[];
  onEnsureStaff: () => void;
}> = ({ staff, onEnsureStaff }) => {
  const [period, setPeriod] = useState<PeriodKey>('7d');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [openSupportCount, setOpenSupportCount] = useState(0);
  const [openPricingCount, setOpenPricingCount] = useState(0);
  const [activeWarningsCount, setActiveWarningsCount] = useState(0);
  const [activeDirectivesCount, setActiveDirectivesCount] = useState(0);
  const [rows, setRows] = useState<StaffMetricRow[]>([]);

  const csStaff = useMemo(
    () => staff.filter((s) => s.role === 'cs' || s.role === 'support'),
    [staff],
  );

  const loadMetrics = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const now = new Date();
      const start = new Date(now);
      if (period === 'today') {
        start.setHours(0, 0, 0, 0);
      } else if (period === '7d') {
        start.setDate(now.getDate() - 7);
      } else {
        start.setDate(now.getDate() - 30);
      }
      const startTs = Timestamp.fromDate(start);

      const [openSup, openPr, activeWarn, activeDir] = await Promise.all([
        getCountFromServer(
          query(collection(fb.db, 'support_requests'), where('status', '==', 'pending')),
        ).then((r) => r.data().count).catch(() => 0),
        getCountFromServer(
          query(collection(fb.db, 'pricing_requests'), where('status', '==', 'pending_review')),
        ).then((r) => r.data().count).catch(() => 0),
        getCountFromServer(
          query(collection(fb.db, 'staff_warnings'), where('status', '==', 'active')),
        ).then((r) => r.data().count).catch(() => 0),
        getCountFromServer(
          query(collection(fb.db, 'staff_directives'), where('isActive', '==', true)),
        ).then((r) => r.data().count).catch(() => 0),
      ]);
      setOpenSupportCount(openSup);
      setOpenPricingCount(openPr);
      setActiveWarningsCount(activeWarn);
      setActiveDirectivesCount(activeDir);

      // Bounded per-staff counts via getCountFromServer() (Spark-safe!)
      const staffSlice = csStaff.slice(0, 20);
      const metricRows = await Promise.all(
        staffSlice.map(async (s) => {
          const [activeCnt, resolvedCnt] = await Promise.all([
            getCountFromServer(
              query(
                collection(fb.db, 'support_requests'),
                where('claimedByUid', '==', s.uid),
                where('status', '==', 'in_progress'),
              ),
            ).then((r) => r.data().count).catch(() => 0),
            getCountFromServer(
              query(
                collection(fb.db, 'support_requests'),
                where('claimedByUid', '==', s.uid),
                where('status', '==', 'resolved'),
                where('resolvedAt', '>=', startTs),
              ),
            ).then((r) => r.data().count).catch(() => 0),
          ]);
          return {
            uid: s.uid,
            fullName: s.fullName,
            role: s.role,
            isActive: s.isActive,
            isTemporarilySuspended: s.isTemporarilySuspended,
            activeTickets: activeCnt,
            resolvedTickets: resolvedCnt,
          };
        }),
      );
      setRows(metricRows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل مؤشرات الأداء');
    } finally {
      setLoading(false);
    }
  }, [period, csStaff]);

  useEffect(() => {
    onEnsureStaff();
  }, [onEnsureStaff]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-black">
          <BarChart3 className="h-4 w-4 text-indigo-600" />
          مؤشرات الأداء (اقتصادية عبر getCountFromServer)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {([
            { key: 'today', label: 'اليوم' },
            { key: '7d', label: 'آخر 7 أيام' },
            { key: '30d', label: 'آخر 30 يوماً' },
          ] as const).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setPeriod(opt.key)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                period === opt.key
                  ? 'bg-indigo-700 text-white'
                  : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadMetrics()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] text-slate-500">تذاكر دعم مفتوحة</div>
          <div className="mt-1 text-xl font-black">{openSupportCount}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] text-slate-500">طلبات تسعير بالانتظار</div>
          <div className="mt-1 text-xl font-black">{openPricingCount}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] text-slate-500">الإنذارات النشطة</div>
          <div className="mt-1 text-xl font-black text-amber-600">{activeWarningsCount}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] text-slate-500">التعاميم النشطة</div>
          <div className="mt-1 text-xl font-black text-indigo-600">{activeDirectivesCount}</div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
            <tr>
              <th className="p-3 font-black">اسم الموظف</th>
              <th className="p-3 font-black">الدور</th>
              <th className="p-3 font-black">المستلمة حالياً</th>
              <th className="p-3 font-black">المحلولة في الفترة</th>
              <th className="p-3 font-black">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-slate-500">
                  لا توجد بيانات موظفين حالياً.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.uid} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-3 font-bold">{r.fullName}</td>
                  <td className="p-3">{r.role}</td>
                  <td className="p-3 font-black">{r.activeTickets}</td>
                  <td className="p-3 font-black text-emerald-700 dark:text-emerald-300">
                    {r.resolvedTickets}
                  </td>
                  <td className="p-3">
                    {r.isTemporarilySuspended ? (
                      <span className="rounded bg-rose-100 text-rose-800 px-2 py-0.5 text-[10px] font-bold">
                        موقوف مؤقتاً
                      </span>
                    ) : r.isActive ? (
                      <span className="rounded bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                        نشط
                      </span>
                    ) : (
                      <span className="rounded bg-slate-200 text-slate-700 px-2 py-0.5 text-[10px] font-bold">
                        معطّل
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
