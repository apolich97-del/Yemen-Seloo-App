import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { Bell, Calendar, RefreshCw, ShieldAlert, TrendingUp, PackageCheck, Wallet } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  SECURITY_EVENT_LABELS,
  formatDateKeyUtc,
  formatNumber,
  formatTimestampAr,
} from './rolePortalUtils';

interface DailyStats {
  date: string;
  settlementsCount: number;
  totalCollectedYer: number;
  ordersSettledCount: number;
  updatedAt?: unknown;
}

interface SecurityLogRow {
  id: string;
  type: string;
  actorUid: string;
  uid: string;
  status: string;
  createdAt?: unknown;
  raw: Record<string, unknown>;
}

export const AdminStatsScreen: React.FC = () => {
  const [dateKey, setDateKey] = useState(() => formatDateKeyUtc());
  const [stats, setStats] = useState<DailyStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [logs, setLogs] = useState<SecurityLogRow[]>([]);
  const [logsOpen, setLogsOpen] = useState(true);
  const [logsLoading, setLogsLoading] = useState(false);
  const [error, setError] = useState('');

  const loadStats = useCallback(async (targetDate: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setStatsLoading(true);
    setError('');
    try {
      const snap = await getDoc(doc(fb.db, 'daily_stats', targetDate));
      if (!snap.exists()) {
        setStats({
          date: targetDate,
          settlementsCount: 0,
          totalCollectedYer: 0,
          ordersSettledCount: 0,
        });
      } else {
        const d = snap.data() as Record<string, unknown>;
        setStats({
          date: String(d.date ?? targetDate),
          settlementsCount: Number(d.settlementsCount ?? 0),
          totalCollectedYer: Number(d.totalCollectedYer ?? 0),
          ordersSettledCount: Number(d.ordersSettledCount ?? 0),
          updatedAt: d.updatedAt,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر قراءة إحصائيات اليوم');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadSecurityLogs = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLogsLoading(true);
    try {
      const q = query(
        collection(fb.db, 'security_logs'),
        orderBy('createdAt', 'desc'),
        limit(20),
      );
      const snap = await getDocs(q);
      setLogs(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            type: String(data.type ?? 'event'),
            actorUid: String(data.actorUid ?? ''),
            uid: String(data.uid ?? ''),
            status: String(data.status ?? ''),
            createdAt: data.createdAt,
            raw: data,
          };
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل سجل الأمان');
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(dateKey);
  }, [dateKey, loadStats]);

  useEffect(() => {
    void loadSecurityLogs();
  }, [loadSecurityLogs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-slate-900 dark:text-white">
            إحصائيات اليوم والتنبيهات الأمنية
          </h1>
          <p className="text-xs text-slate-500">
            قراءة واحدة اقتصادية من <code className="font-mono">daily_stats/{'{YYYY-MM-DD}'}</code> — تستثني الطلبات التاريخية.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5">
            <Calendar className="h-4 w-4 text-slate-500" />
            <input
              type="date"
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value)}
              className="bg-transparent text-xs font-bold outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              void loadStats(dateKey);
              void loadSecurityLogs();
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            تحديث
          </button>
          <button
            type="button"
            onClick={() => setLogsOpen((v) => !v)}
            className="relative inline-flex items-center gap-1.5 rounded-xl bg-violet-700 text-white px-3 py-2 text-xs font-bold"
          >
            <Bell className="h-4 w-4" />
            الأمن
            <span className="rounded-full bg-white/20 px-1.5 text-[10px]">
              {logs.length}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>التسويات المعتمدة</span>
            <TrendingUp className="h-4 w-4 text-violet-600" />
          </div>
          <div className="text-2xl font-black">
            {statsLoading ? '...' : formatNumber(stats?.settlementsCount ?? 0, 0)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>إجمالي التحصيل (ريال يمني)</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-400">
            {statsLoading ? '...' : formatNumber(stats?.totalCollectedYer ?? 0, 0)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>الطلبات المسوّاة</span>
            <PackageCheck className="h-4 w-4 text-sky-600" />
          </div>
          <div className="text-2xl font-black">
            {statsLoading ? '...' : formatNumber(stats?.ordersSettledCount ?? 0, 0)}
          </div>
        </div>
      </div>

      {stats?.updatedAt !== undefined && (
        <div className="text-[11px] text-slate-500">
          آخر تحديث لليوم ({stats.date}): {formatTimestampAr(stats.updatedAt)}
        </div>
      )}

      {logsOpen && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-black">
                جرس الإشعارات الأمنية (آخر 20 حدثاً من <code className="font-mono text-xs">security_logs</code>)
              </h2>
            </div>
            <span className="text-[11px] text-slate-500">
              {logsLoading ? 'جارٍ التحميل...' : `${logs.length} حدث`}
            </span>
          </div>

          {logs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              لا توجد أحداث أمنية مسجلة حالياً.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
              {logs.map((row) => (
                <div key={row.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 dark:text-white">
                        {SECURITY_EVENT_LABELS[row.type] || row.type}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          row.status === 'success'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                        }`}
                      >
                        {row.status || 'logged'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      المنفّذ: <code className="font-mono">{row.actorUid || '—'}</code>
                      {row.uid && (
                        <>
                          {' '}· المستهدف: <code className="font-mono">{row.uid}</code>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 whitespace-nowrap">
                    {formatTimestampAr(row.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
