import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { ShoppingBag, RefreshCw, CheckCircle2, Copy } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import type { VerifiedStaffProfile } from './rolePortalUtils';

interface ReadyOrderRow {
  orderId: string;
  orderNo: string;
  customerName: string;
  city: string;
  status: string;
  bagCode: string;
  publicTrackingToken: string;
  allScanned: boolean;
  shipmentsCount: number;
  scannedSum: number;
  orderedSum: number;
}

export const CollectorPortalScreen: React.FC<{ profile: VerifiedStaffProfile }> = ({
  profile,
}) => {
  const [rows, setRows] = useState<ReadyOrderRow[]>([]);
  const [bagInputs, setBagInputs] = useState<Record<string, string>>({});
  const [driverInputs, setDriverInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const shipSnap = await getDocs(query(collection(fb.db, 'shipments'), limit(50)));
      const statsByOrder = new Map<string, { ordered: number; scanned: number; count: number }>();

      shipSnap.docs.forEach((d) => {
        const m = d.data() as Record<string, unknown>;
        const orderIds = Array.isArray(m.orderIds) ? m.orderIds.map(String) : [];
        const itemsObj = (m.items ?? {}) as Record<string, Record<string, unknown>>;
        const itemEntries = Object.values(itemsObj);

        if (itemEntries.length > 0) {
          for (const it of itemEntries) {
            const oid = String(it.orderId ?? '').trim();
            if (!oid) continue;
            const cur = statsByOrder.get(oid) ?? { ordered: 0, scanned: 0, count: 0 };
            cur.ordered += Number(it.orderedQty ?? it.qty ?? 1);
            cur.scanned += Number(it.scannedQty ?? 0);
            cur.count += 1;
            statsByOrder.set(oid, cur);
          }
        } else {
          const ordered = Number(m.totalOrderedQty ?? m.totalQty ?? 0);
          const scanned = Number(m.totalScannedQty ?? 0);
          for (const oid of orderIds) {
            const cur = statsByOrder.get(oid) ?? { ordered: 0, scanned: 0, count: 0 };
            cur.ordered += ordered;
            cur.scanned += scanned;
            cur.count += 1;
            statsByOrder.set(oid, cur);
          }
        }
      });

      const list: ReadyOrderRow[] = [];
      const orderIds = Array.from(statsByOrder.keys()).slice(0, 30);
      for (const oid of orderIds) {
        const st = statsByOrder.get(oid)!;
        try {
          const oSnap = await getDoc(doc(fb.db, 'orders', oid));
          if (!oSnap.exists()) continue;
          const o = oSnap.data() as Record<string, unknown>;
          const addr = (o.address ?? {}) as Record<string, unknown>;
          list.push({
            orderId: oid,
            orderNo: String(o.orderNo ?? oid),
            customerName: String(o.customerName ?? addr.receiverName ?? 'عميل'),
            city: String(o.city ?? addr.city ?? '—'),
            status: String(o.status ?? ''),
            bagCode: String(o.bagCode ?? ''),
            publicTrackingToken: String(o.publicTrackingToken ?? ''),
            allScanned: st.ordered > 0 && st.scanned >= st.ordered,
            shipmentsCount: st.count,
            scannedSum: st.scanned,
            orderedSum: st.ordered,
          });
        } catch {
          // skip unreadable order
        }
      }
      list.sort((a, b) => Number(b.allScanned) - Number(a.allScanned));
      setRows(list);
      setBagInputs(Object.fromEntries(list.map((r) => [r.orderId, r.bagCode])));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الطلبات الجاهزة للتجميع');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sealOrder = async (r: ReadyOrderRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const bagCode = (bagInputs[r.orderId] ?? '').trim();
    const driverId = (driverInputs[r.orderId] ?? '').trim();
    if (!bagCode) {
      setErr('أدخل رمز الكيس (bagCode) قبل الإغلاق.');
      return;
    }
    if (!r.allScanned) {
      setErr('الفرز لم يكتمل لجميع قطع هذا الطلب بعد.');
      return;
    }
    setBusyId(r.orderId);
    setErr('');
    setMsg('');
    try {
      const nextStatus = driverId ? 'out_for_delivery' : 'collected_bag';
      await updateDoc(doc(fb.db, 'orders', r.orderId), {
        bagCode,
        collectorId: profile.uid,
        ...(driverId ? { assignedDriverId: driverId } : {}),
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setRows((prev) =>
        prev.map((row) =>
          row.orderId === r.orderId
            ? { ...row, bagCode, status: nextStatus }
            : row,
        ),
      );
      setMsg(`تم ختم الطلب ${r.orderNo} بالكيس ${bagCode} (الحالة: ${nextStatus}).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إغلاق الطلب');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">بوابة المجمّع (Collector Portal)</h1>
          <p className="text-xs text-slate-500">
            متوافق 100% مع <code className="font-mono">CollectorOrderScreen</code> (<code className="font-mono">bagCode</code> / <code className="font-mono">collectorId</code> / <code className="font-mono">collected_bag</code> / <code className="font-mono">out_for_delivery</code>).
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
        <div className="p-8 text-center text-xs text-slate-500">جارٍ فحص حالة فرز الشحنات...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد طلبات مرتبطة بشحنات حالياً.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((r) => (
            <div key={r.orderId} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 font-black text-sm">
                    <ShoppingBag className="h-4 w-4 text-violet-600" />
                    {r.orderNo} — {r.customerName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {r.city} · الحالة: <b>{r.status}</b> · الممسوح: <b>{r.scannedSum}/{r.orderedSum}</b>
                  </div>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    r.allScanned
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {r.allScanned ? 'مكتمل الفرز' : 'قيد الفرز'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  value={bagInputs[r.orderId] ?? ''}
                  onChange={(e) => setBagInputs((p) => ({ ...p, [r.orderId]: e.target.value }))}
                  placeholder="رمز الكيس (bagCode) *"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                />
                <input
                  value={driverInputs[r.orderId] ?? ''}
                  onChange={(e) => setDriverInputs((p) => ({ ...p, [r.orderId]: e.target.value }))}
                  placeholder="UID المندوب (اختياري)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!r.allScanned || busyId === r.orderId}
                  onClick={() => sealOrder(r)}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-black disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  ختم الكيس وإغلاق الطلب
                </button>
                {r.publicTrackingToken && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `https://yemen-seloo-app.web.app/?track=${r.publicTrackingToken}`,
                      );
                      setMsg('تم نسخ رابط التتبع العام الآمن.');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    نسخ رابط التتبع
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
