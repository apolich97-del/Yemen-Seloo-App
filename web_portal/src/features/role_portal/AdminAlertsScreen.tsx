import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import type { VerifiedStaffProfile } from './rolePortalUtils';

export type RedFlagFilter =
  | 'all'
  | 'sorting_delay_24h'
  | 'courier_custody_5000'
  | 'order_delay_3d';

interface AdminAlertRow {
  id: string;
  type: string;
  severity: string;
  entityType: string;
  entityId: string;
  orderNo: string;
  titleAr: string;
  messageAr: string;
  status: string;
  resolutionNote: string;
  autoFreeze: boolean;
}

const TYPE_LABELS: Record<string, string> = {
  all: 'الكل',
  sorting_delay_24h: 'تأخر فرز (> 24 ساعة)',
  sorting_delay: 'تأخر فرز (> 24 ساعة)',
  courier_custody_5000: 'عهدة مندوب (> 5,000 ر.س)',
  driver_custody: 'عهدة مندوب (> 5,000 ر.س)',
  order_delay_3d: 'تأخر طلب عميل (> 3 أيام)',
  customer_delay: 'تأخر طلب عميل (> 3 أيام)',
};

export const AdminAlertsScreen: React.FC<{ profile: VerifiedStaffProfile }> = ({ profile }) => {
  const [filterType, setFilterType] = useState<RedFlagFilter>('all');
  const [alerts, setAlerts] = useState<AdminAlertRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');

  const loadAlerts = useCallback(async (type: RedFlagFilter) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const baseRef = collection(fb.db, 'admin_alerts');
      const q =
        type === 'all'
          ? query(baseRef, orderBy('createdAt', 'desc'), limit(40))
          : query(baseRef, where('type', '==', type), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(q);
      setAlerts(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            type: String(m.type ?? ''),
            severity: String(m.severity ?? 'red_flag'),
            entityType: String(m.entityType ?? ''),
            entityId: String(m.entityId ?? d.id),
            orderNo: String(m.orderNo ?? ''),
            titleAr: String(m.titleAr ?? m.title ?? 'تنبيه أحمر'),
            messageAr: String(m.messageAr ?? m.message ?? ''),
            status: String(m.status ?? 'open'),
            resolutionNote: String(m.resolutionNote ?? ''),
            autoFreeze: m.autoFreeze === true,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل التنبيهات الحمراء');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAlerts(filterType);
  }, [filterType, loadAlerts]);

  const handleUpdateStatus = async (alertId: string, nextStatus: 'acknowledged' | 'resolved') => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setSavingId(alertId);
    setErr('');
    try {
      const note = (noteById[alertId] ?? '').trim();
      await updateDoc(doc(fb.db, 'admin_alerts', alertId), {
        status: nextStatus,
        acknowledgedByUid: profile.uid,
        acknowledgedAt: serverTimestamp(),
        resolutionNote: note,
        updatedAt: serverTimestamp(),
      });
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, status: nextStatus, resolutionNote: note } : a)),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث حالة التنبيه');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="h-5 w-5" />
            التنبيهات المبكرة الحمراء (Red Flags)
          </h1>
          <p className="text-xs text-slate-500">
            تنبيهات متابعة فقط — ممنوع أي تجميد تلقائي لأي حساب أو طلب (`autoFreeze: false`).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAlerts(filterType)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['all', 'sorting_delay_24h', 'courier_custody_5000', 'order_delay_3d'] as RedFlagFilter[]).map(
          (t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                filterType === t
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {TYPE_LABELS[t]}
            </button>
          ),
        )}
      </div>

      {err && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="space-y-3">
        {alerts.map((a) => (
          <div
            key={a.id}
            className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-4 space-y-2 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-sm">{a.titleAr}</div>
              <span
                className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                  a.status === 'resolved'
                    ? 'bg-emerald-100 text-emerald-800'
                    : a.status === 'acknowledged'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800'
                }`}
              >
                {a.status === 'resolved'
                  ? 'تم الحل'
                  : a.status === 'acknowledged'
                    ? 'تم الاطلاع'
                    : 'مفتوح'}
              </span>
            </div>
            <div className="text-slate-600 dark:text-slate-300">{a.messageAr}</div>
            <div className="text-[11px] text-slate-500">
              النوع: {TYPE_LABELS[a.type] || a.type} · المرجع: {a.orderNo || a.entityId} · تجميد تلقائي: لا
            </div>
            {a.status !== 'resolved' && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <input
                  value={noteById[a.id] ?? a.resolutionNote}
                  onChange={(e) => setNoteById((prev) => ({ ...prev, [a.id]: e.target.value }))}
                  placeholder="ملاحظة المتابعة..."
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                />
                {a.status === 'open' && (
                  <button
                    type="button"
                    disabled={savingId === a.id}
                    onClick={() => void handleUpdateStatus(a.id, 'acknowledged')}
                    className="rounded-lg bg-amber-600 text-white px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
                  >
                    تأكيد الاطلاع
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingId === a.id}
                  onClick={() => void handleUpdateStatus(a.id, 'resolved')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-[11px] font-bold disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  تم الحل
                </button>
              </div>
            )}
            {a.status === 'resolved' && a.resolutionNote && (
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                ملاحظة الحل: {a.resolutionNote}
              </div>
            )}
          </div>
        ))}
        {!loading && alerts.length === 0 && (
          <div className="text-center text-xs text-slate-500 py-8">لا توجد تنبيهات حمراء مطابقة حالياً.</div>
        )}
      </div>
    </div>
  );
};
