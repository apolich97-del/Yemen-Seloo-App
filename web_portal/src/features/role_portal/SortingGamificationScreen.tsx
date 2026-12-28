import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { getFirebaseClient } from '../../services/firebase';
import { calculateStaffCommissionSar } from '../../services/staffCommissionCalculator';

export interface DailySortingStatDoc {
  id: string;
  staffId: string;
  staffName: string;
  piecesCount: number;
  points: number;
  accuracyPct?: number;
  dateKey?: string;
}

function getArabicBadges(stat: DailySortingStatDoc): string[] {
  const badges: string[] = [];
  if (stat.piecesCount >= 20) badges.push('مفرز نشيط');
  if ((stat.accuracyPct ?? 100) >= 98) badges.push('بطل الدقة');
  if (stat.piecesCount >= 100) badges.push('نجم اليوم');
  return badges;
}

export const SortingGamificationScreen: React.FC<{ currentStaffId?: string }> = ({
  currentStaffId = '',
}) => {
  const [stats, setStats] = useState<DailySortingStatDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [myPiecesInput, setMyPiecesInput] = useState<number>(0);

  const loadStats = async () => {
    setLoading(true);
    setError(null);
    try {
      const fb = getFirebaseClient();
      if (!fb) {
        setStats([]);
        return;
      }
      const q = query(
        collection(fb.db, 'daily_sorting_stats'),
        orderBy('piecesCount', 'desc'),
        limit(25)
      );
      const snap = await getDocs(q);
      const rows: DailySortingStatDoc[] = snap.docs.map((d) => {
        const data = d.data() || {};
        const piecesCount = Number(data.piecesCount || 0);
        return {
          id: d.id,
          staffId: String(data.staffId || d.id),
          staffName: String(data.staffName || 'موظف فرز'),
          piecesCount,
          points: Number(data.points ?? piecesCount * 10),
          accuracyPct: data.accuracyPct !== undefined ? Number(data.accuracyPct) : undefined,
          dateKey: data.dateKey ? String(data.dateKey) : undefined,
        };
      });
      setStats(rows);
      const mine = rows.find((r) => r.staffId === currentStaffId);
      if (mine) setMyPiecesInput(mine.piecesCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة الصدارة');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStats();
  }, [currentStaffId]);

  const myCommissionSar = calculateStaffCommissionSar(myPiecesInput);

  return (
    <div dir="rtl" className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            لوحة الصدارة والتحفيز للفرز
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            نقاط اليوم، الشارات المكتسبة، وترتيب موظفي الفرز (أعلى 25)
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStats()}
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          تحديث القائمة
        </button>
      </div>

      {/* مستحقاتي للفرز (4 ر.س لكل قطعة فقط) */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
        <h2 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
          مستحقاتي للفرز (حاسبة العمولة المبسّطة)
        </h2>
        <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
          تُحسب العمولة بمعدل ثابت: 4 ر.س لكل قطعة مفروزة.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200">
            <span>عدد القطع:</span>
            <input
              type="number"
              min={0}
              value={myPiecesInput}
              onChange={(e) => setMyPiecesInput(Math.max(0, Number(e.target.value) || 0))}
              className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </label>
          <div className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-300">
            المستحق: {myCommissionSar.toFixed(2)} ر.س
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500">جاري تحميل الإحصائيات...</div>
      ) : stats.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          لا توجد إحصائيات فرز مسجلة لليوم بعد.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-right text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3">الترتيب</th>
                <th className="px-4 py-3">الموظف</th>
                <th className="px-4 py-3">القطع</th>
                <th className="px-4 py-3">النقاط</th>
                <th className="px-4 py-3">الشارات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.map((row, idx) => {
                const badges = getArabicBadges(row);
                return (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold">#{idx + 1}</td>
                    <td className="px-4 py-3 font-medium">{row.staffName}</td>
                    <td className="px-4 py-3">{row.piecesCount}</td>
                    <td className="px-4 py-3 font-semibold text-amber-600 dark:text-amber-400">
                      {row.points}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {badges.length > 0 ? (
                          badges.map((b) => (
                            <span
                              key={b}
                              className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                            >
                              {b}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
