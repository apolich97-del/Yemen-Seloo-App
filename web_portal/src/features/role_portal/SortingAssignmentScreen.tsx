import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { RefreshCw, UserCheck } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';

interface ShipmentRow {
  shipmentId: string;
  gshNumber: string;
  trackingNumber: string;
  status: string;
  assignedSorterId: string;
  assignedSorterName: string;
  totalQty: number;
  totalScannedQty: number;
  orderIds: string[];
}

export const SortingAssignmentScreen: React.FC = () => {
  const [rows, setRows] = useState<ShipmentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, { id: string; name: string }>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(query(collection(fb.db, 'shipments'), limit(50)));
      const mapped: ShipmentRow[] = snap.docs.map((d) => {
        const m = d.data() as Record<string, unknown>;
        return {
          shipmentId: d.id,
          gshNumber: String(m.gshNumber ?? d.id),
          trackingNumber: String(m.trackingNumber ?? ''),
          status: String(m.status ?? 'planned'),
          assignedSorterId: String(m.assignedSorterId ?? ''),
          assignedSorterName: String(m.assignedSorterName ?? ''),
          totalQty: Number(m.totalOrderedQty ?? m.totalQty ?? 0),
          totalScannedQty: Number(m.totalScannedQty ?? 0),
          orderIds: Array.isArray(m.orderIds) ? m.orderIds.map(String) : [],
        };
      });
      setRows(mapped);
      setDrafts(
        Object.fromEntries(
          mapped.map((s) => [s.shipmentId, { id: s.assignedSorterId, name: s.assignedSorterName }]),
        ),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الشحنات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const assignSorter = async (s: ShipmentRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const draft = drafts[s.shipmentId] ?? { id: '', name: '' };
    if (!draft.id.trim()) {
      setErr('أدخل معرّف المفرز (assignedSorterId).');
      return;
    }
    setBusyId(s.shipmentId);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'shipments', s.shipmentId), {
        assignedSorterId: draft.id.trim(),
        assignedSorterName: draft.name.trim() || draft.id.trim(),
        updatedAt: serverTimestamp(),
      });
      setRows((prev) =>
        prev.map((row) =>
          row.shipmentId === s.shipmentId
            ? {
                ...row,
                assignedSorterId: draft.id.trim(),
                assignedSorterName: draft.name.trim() || draft.id.trim(),
              }
            : row,
        ),
      );
      setMsg(`تم إسناد الشحنة ${s.gshNumber} للمفرز ${draft.name.trim() || draft.id.trim()}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إسناد الشحنة');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">إسناد الفرز وتتبع التقدم</h1>
          <p className="text-xs text-slate-500">
            متوافق 100% مع <code className="font-mono">OfflineShipmentSyncService</code> (<code className="font-mono">assignedSorterId</code> / <code className="font-mono">totalScannedQty</code>).
          </p>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
          <RefreshCw className="h-3.5 w-3.5" />
          تحديث
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">جارٍ تحميل الشحنات...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد شحنات مسجلة في <code className="font-mono">shipments</code>.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((s) => {
            const pct = s.totalQty > 0 ? Math.min(100, Math.round((s.totalScannedQty / s.totalQty) * 100)) : 0;
            const draft = drafts[s.shipmentId] ?? { id: s.assignedSorterId, name: s.assignedSorterName };
            return (
              <div key={s.shipmentId} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-black">GSH: {s.gshNumber}</div>
                    <div className="text-[11px] text-slate-500">
                      تتبع: {s.trackingNumber || '—'} · الحالة: <b>{s.status}</b>
                    </div>
                  </div>
                  <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-black">
                    {s.totalScannedQty} / {s.totalQty}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${pct >= 100 ? 'bg-emerald-600' : 'bg-violet-600'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>نسبة الإنجاز: {pct}%</span>
                    <span>الطلبات: {s.orderIds.length}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    value={draft.id}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [s.shipmentId]: { ...draft, id: e.target.value },
                      }))
                    }
                    placeholder="UID المفرز (assignedSorterId)"
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  />
                  <input
                    value={draft.name}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [s.shipmentId]: { ...draft, name: e.target.value },
                      }))
                    }
                    placeholder="اسم المفرز (assignedSorterName)"
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  />
                </div>

                <button
                  type="button"
                  disabled={busyId === s.shipmentId}
                  onClick={() => assignSorter(s)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-black disabled:opacity-50"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {s.assignedSorterId ? 'تحديث الإسناد' : 'إسناد للمفرز'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
