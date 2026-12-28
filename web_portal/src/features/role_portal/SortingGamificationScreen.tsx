import React, { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { Award, RefreshCw } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  calculateSortingPoints,
  calculateStaffCommissionSar,
  determineSortingBadge,
} from '../../services/staffCommissionCalculator';

interface SortingStatRow {
  id: string;
  date: string;
  sorterUid: string;
  sorterName: string;
  piecesCount: number;
  shipmentsCount: number;
  points: number;
  badge: string;
  commissionSar: number;
}

const BADGE_LABEL: Record<string, string> = {
  gold: 'ذهبية 🥇',
  silver: 'فضية 🥈',
  bronze: 'برونزية 🥉',
  none: '—',
};

export const SortingGamificationScreen: React.FC<{ currentStaffId?: string }> = ({
  currentStaffId,
}) => {
  const [rows, setRows] = useState<SortingStatRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadStats = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const todayKey = new Date().toISOString().slice(0, 10);
      const q = query(
        collection(fb.db, 'daily_sorting_stats'),
        orderBy('points', 'desc'),
        limit(40),
      );
      const snap = await getDocs(q);
      const mapped = snap.docs
        .map((d) => {
          const m = d.data() as Record<string, unknown>;
          const pieces = Math.max(0, Math.floor(Number(m.piecesCount ?? 0)));
          return {
            id: d.id,
            date: String(m.date ?? todayKey),
            sorterUid: String(m.sorterUid ?? m.staffId ?? d.id),
            sorterName: String(m.sorterName ?? m.staffName ?? 'موظف فرز'),
            piecesCount: pieces,
            shipmentsCount: Math.max(0, Math.floor(Number(m.shipmentsCount ?? 0))),
            points: Number(m.points ?? calculateSortingPoints(pieces)),
            badge: String(m.badge ?? determineSortingBadge(pieces)),
            commissionSar: calculateStaffCommissionSar(pieces),
          };
        })
        .sort((a, b) => b.piecesCount - a.piecesCount);
      setRows(mapped);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل لوحة تحفيز الفرز');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const myRow = currentStaffId ? rows.find((r) => r.sorterUid === currentStaffId) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2 text-amber-700 dark:text-amber-300">
            <Award className="h-5 w-5" />
            التحفيز وعمولة الفرز (4 ر.س / قطعة)
          </h1>
          <p className="text-xs text-slate-500">
            مخصّصة لموظفي الفرز والتجميع فقط (دون بونص &gt; 10 ودون أي عمولة 4 ر.س للمناديب).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStats()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {myRow && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-center text-xs">
          <div>
            <div className="text-slate-500">قطعي المفروزة</div>
            <div className="text-lg font-black">{myRow.piecesCount}</div>
          </div>
          <div>
            <div className="text-slate-500">نقاطي</div>
            <div className="text-lg font-black text-amber-700 dark:text-amber-300">{myRow.points}</div>
          </div>
          <div>
            <div className="text-slate-500">عمولتي (4 ر.س/قطعة)</div>
            <div className="text-lg font-black text-emerald-700 dark:text-emerald-300">
              {myRow.commissionSar} ر.س
            </div>
          </div>
          <div>
            <div className="text-slate-500">الشارة</div>
            <div className="text-lg font-black">{BADGE_LABEL[myRow.badge] || '—'}</div>
          </div>
        </div>
      )}

      {err && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
            <tr>
              <th className="p-3 text-right">#</th>
              <th className="p-3 text-right">الموظف</th>
              <th className="p-3 text-right">التاريخ</th>
              <th className="p-3 text-right">القطع</th>
              <th className="p-3 text-right">النقاط</th>
              <th className="p-3 text-right">الشارة</th>
              <th className="p-3 text-right">العمولة (ر.س)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr
                key={r.id}
                className={currentStaffId === r.sorterUid ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}
              >
                <td className="p-3 font-black">{i + 1}</td>
                <td className="p-3 font-bold">{r.sorterName}</td>
                <td className="p-3 font-mono text-[11px]">{r.date}</td>
                <td className="p-3 font-black">{r.piecesCount}</td>
                <td className="p-3">{r.points}</td>
                <td className="p-3">{BADGE_LABEL[r.badge] || '—'}</td>
                <td className="p-3 font-black text-emerald-700 dark:text-emerald-300">
                  {r.commissionSar} ر.س
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-500">
                  لا توجد إحصائيات فرز مسجلة حالياً.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
