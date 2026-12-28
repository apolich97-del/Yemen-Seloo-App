import React, { useEffect, useState } from 'react';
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
import { getFirebaseClient } from '../../services/firebase';

export type RedFlagType = 'all' | 'sorting_delay' | 'driver_custody' | 'customer_delay';

export interface AdminAlertDoc {
  id: string;
  type: string;
  entityId: string;
  severity: string;
  title: string;
  message: string;
  status: 'open' | 'acknowledged';
  adminNote?: string;
}

const TYPE_LABELS: Record<string, string> = {
  all: 'الكل',
  sorting_delay: 'تأخر فرز (>24h)',
  driver_custody: 'عهدة مندوب (>5000 ر.س)',
  customer_delay: 'تأخر طلب عميل (>3 أيام)',
};

export const AdminAlertsScreen: React.FC = () => {
  const [alerts, setAlerts] = useState<AdminAlertDoc[]>([]);
  const [filterType, setFilterType] = useState<RedFlagType>('all');
  const [loading, setLoading] = useState(true);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadAlerts = async (type: RedFlagType = filterType) => {
    setLoading(true);
    try {
      const fb = getFirebaseClient();
      if (!fb) {
        setAlerts([]);
        return;
      }
      const baseRef = collection(fb.db, 'admin_alerts');
      const q =
        type === 'all'
          ? query(baseRef, orderBy('createdAt', 'desc'), limit(30))
          : query(
              baseRef,
              where('type', '==', type),
              orderBy('createdAt', 'desc'),
              limit(30)
            );
      const snap = await getDocs(q);
      const rows: AdminAlertDoc[] = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          type: String(data.type || ''),
          entityId: String(data.entityId || ''),
          severity: String(data.severity || 'high'),
          title: String(data.title || 'تنبيه إداري'),
          message: String(data.message || ''),
          status: data.status === 'acknowledged' ? 'acknowledged' : 'open',
          adminNote: data.adminNote ? String(data.adminNote) : '',
        };
      });
      setAlerts(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAlerts(filterType);
  }, [filterType]);

  const handleAcknowledge = async (alertId: string) => {
    setSavingId(alertId);
    try {
      const fb = getFirebaseClient();
      if (!fb) return;
      const note = (noteById[alertId] || '').trim();
      await updateDoc(doc(fb.db, 'admin_alerts', alertId), {
        status: 'acknowledged',
        adminNote: note,
        acknowledgedAt: serverTimestamp(),
      });
      setAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId ? { ...a, status: 'acknowledged', adminNote: note } : a
        )
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div dir="rtl" className="space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            التنبيهات المبكرة الحمراء (Red Flags)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            للمراقبة والتنبيه الإداري فقط — لا يتم تنفيذ أي تجميد تلقائي.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAlerts(filterType)}
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          تحديث
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'sorting_delay', 'driver_custody', 'customer_delay'] as RedFlagType[]).map(
          (t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                filterType === t
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {TYPE_LABELS[t]}
            </button>
          )
        )}
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500">جاري تحميل التنبيهات...</div>
      ) : alerts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          لا توجد تنبيهات مطابقة حالياً.
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className={`rounded-2xl border p-4 ${
                alert.status === 'acknowledged'
                  ? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50'
                  : 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="inline-block rounded-md bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">
                    {TYPE_LABELS[alert.type] || alert.type}
                  </span>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900 dark:text-slate-100">
                    {alert.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                    {alert.message}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    alert.status === 'acknowledged'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                  }`}
                >
                  {alert.status === 'acknowledged' ? 'تم الاطلاع / المعالجة' : 'مفتوح'}
                </span>
              </div>

              {alert.status === 'open' ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="ملاحظة إدارية (اختياري)..."
                    value={noteById[alert.id] || ''}
                    onChange={(e) =>
                      setNoteById((prev) => ({ ...prev, [alert.id]: e.target.value }))
                    }
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={savingId === alert.id}
                    onClick={() => void handleAcknowledge(alert.id)}
                    className="rounded-xl bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {savingId === alert.id ? 'جاري الحفظ...' : 'تم الاطلاع / المعالجة'}
                  </button>
                </div>
              ) : (
                alert.adminNote && (
                  <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    ملاحظة الإدارة: {alert.adminNote}
                  </div>
                )
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
