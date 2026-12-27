import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CheckCircle2, Hand, RefreshCw, Scissors, Send, Unlock } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  optimizeSplittingV3,
  type V3BuyingBucket,
  type V3SplittableItem,
  type V3VirtualCoupon,
} from '../v3/smartSplitterEngine';
import { fetchVirtualCouponsBounded } from '../v3/v3FirestoreSync';
import { formatTimestampAr, writeSecurityLog, type VerifiedStaffProfile } from './rolePortalUtils';

interface ProcessingOrder {
  id: string;
  orderNo: string;
  customerName: string;
  buyingBatchId: string;
  items: V3SplittableItem[];
}

interface PlannedBatch {
  id: string;
  batchId: string;
  accountAlias: string;
  couponCode: string;
  totalQty: number;
  netSar: number;
  orderIds: string[];
  claimedByUid: string;
  claimedByName: string;
  readyForUpload: boolean;
  createdAt?: unknown;
}

interface Props {
  profile: VerifiedStaffProfile;
}

export const SplitterWorkspaceScreen: React.FC<Props> = ({ profile }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [coupons, setCoupons] = useState<V3VirtualCoupon[]>([]);
  const [orders, setOrders] = useState<ProcessingOrder[]>([]);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [splitMode, setSplitMode] = useState<'max_savings' | 'priority'>('max_savings');
  const [batches, setBatches] = useState<PlannedBatch[]>([]);

  const loadAll = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setError('');
    try {
      const [couponList, ordersSnap, batchesSnap] = await Promise.all([
        fetchVirtualCouponsBounded(),
        getDocs(query(collection(ctx.db, 'orders'), where('status', '==', 'processing'), limit(30))),
        getDocs(
          query(
            collection(ctx.db, 'buying_batches'),
            where('status', '==', 'planned'),
            orderBy('createdAt', 'desc'),
            limit(30),
          ),
        ),
      ]);
      setCoupons(couponList);
      setOrders(
        ordersSnap.docs
          .map((d) => {
            const x = d.data();
            const rawItems = Array.isArray(x.items) ? x.items : [];
            const items: V3SplittableItem[] = rawItems.map((it: Record<string, unknown>) => ({
              sku: String(it.sku || it.goodsId || ''),
              title: String(it.title || 'منتج'),
              unitPriceSar: Number(it.unitPriceSar ?? 0),
              qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)),
              orderId: d.id,
              customerName: String(x.customerName || ''),
              isCouponEligible: it.isFlashOrExcluded !== true,
              size: String(it.size || ''),
            }));
            return {
              id: d.id,
              orderNo: String(x.orderNo || d.id),
              customerName: String(x.customerName || 'عميل'),
              buyingBatchId: String(x.buyingBatchId || ''),
              items,
            };
          })
          .filter((o) => !o.buyingBatchId),
      );
      setBatches(
        batchesSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            batchId: String(x.batchId || d.id),
            accountAlias: String(x.accountAlias || ''),
            couponCode: String(x.couponCode || ''),
            totalQty: Number(x.totalQty ?? 0),
            netSar: Number(x.netSar ?? 0),
            orderIds: Array.isArray(x.orderIds) ? x.orderIds.map(String) : [],
            claimedByUid: String(x.claimedByUid || ''),
            claimedByName: String(x.claimedByName || ''),
            readyForUpload: x.readyForUpload === true,
            createdAt: x.createdAt,
          };
        }),
      );
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل بيانات التقسيم'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedItems = useMemo(() => {
    const out: V3SplittableItem[] = [];
    for (const o of orders) {
      if (selectedOrderIds.has(o.id)) out.push(...o.items);
    }
    return out;
  }, [orders, selectedOrderIds]);

  const splitPlan = useMemo(
    () => optimizeSplittingV3(selectedItems, coupons, splitMode),
    [selectedItems, coupons, splitMode],
  );

  const toggleOrder = (id: string) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveBucket = async (bucket: V3BuyingBucket) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setError('');
    setMsg('');
    try {
      const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
      const orderIds = Array.from(new Set(bucket.items.map((i) => i.orderId || '').filter(Boolean)));
      const wb = writeBatch(ctx.db);
      wb.set(doc(ctx.db, 'buying_batches', batchId), {
        batchId,
        accountAlias: bucket.accountAlias,
        couponCode: bucket.couponCode,
        subtotalSar: bucket.subtotalSar,
        discountSar: bucket.discountSar,
        netSar: bucket.netSar,
        totalQty: bucket.totalQty,
        orderIds,
        items: bucket.items,
        status: 'planned',
        readyForUpload: false,
        claimedByUid: profile.uid,
        claimedByName: profile.displayName || profile.email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const oid of orderIds) {
        wb.update(doc(ctx.db, 'orders', oid), {
          buyingBatchId: batchId,
          updatedAt: serverTimestamp(),
        });
      }
      await wb.commit();
      await writeSecurityLog(ctx.db, {
        type: 'batch_claimed',
        actorUid: profile.uid,
        details: { batchId, totalQty: bucket.totalQty, orderCount: orderIds.length },
      });
      setMsg(`تم حفظ الدفعة ${batchId} وحجزها باسمك`);
      setSelectedOrderIds(new Set());
      await loadAll();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حفظ دفعة الشراء'));
    }
  };

  const handleClaimBatch = async (batchDocId: string) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setError('');
    setMsg('');
    try {
      await runTransaction(ctx.db, async (tx) => {
        const ref = doc(ctx.db, 'buying_batches', batchDocId);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('الدفعة غير موجودة');
        const data = snap.data();
        if (data.status !== 'planned') throw new Error('الدفعة لم تعد في حالة planned');
        const owner = String(data.claimedByUid || '');
        if (owner && owner !== profile.uid) {
          throw new Error(`الدفعة محجوزة لمقسّم آخر (${String(data.claimedByName || owner)})`);
        }
        tx.update(ref, {
          claimedByUid: profile.uid,
          claimedByName: profile.displayName || profile.email,
          updatedAt: serverTimestamp(),
        });
      });
      await writeSecurityLog(ctx.db, {
        type: 'batch_claimed',
        actorUid: profile.uid,
        details: { batchId: batchDocId },
      });
      setMsg('تم استلام الدفعة بنجاح');
      await loadAll();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر استلام الدفعة'));
    }
  };

  const handleReleaseBatch = async (batchDocId: string) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    try {
      await updateDoc(doc(ctx.db, 'buying_batches', batchDocId), {
        claimedByUid: '',
        claimedByName: '',
        readyForUpload: false,
        updatedAt: serverTimestamp(),
      });
      setMsg('تم فك استلام الدفعة');
      await loadAll();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر فك الاستلام'));
    }
  };

  const handleMarkReady = async (batchDocId: string) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    try {
      await updateDoc(doc(ctx.db, 'buying_batches', batchDocId), {
        readyForUpload: true,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(ctx.db, {
        type: 'batch_ready_for_upload',
        actorUid: profile.uid,
        details: { batchId: batchDocId },
      });
      setMsg('تم تحويل الدفعة إلى «جاهز للرفع»');
      await loadAll();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحديث جاهزية الدفعة'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Scissors className="h-5 w-5 text-amber-600" />
            مساحة المقسّم الذكي (دعم تعدد المقسّمين)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            الكوبونات للقراءة فقط؛ لا يمكن تعديل الأسعار أو الأصناف المالية على الطلبات.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 px-4 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-200">
          {msg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black">طلبات قيد التجهيز ({orders.length})</h2>
            <select
              value={splitMode}
              onChange={(e) => setSplitMode(e.target.value as 'max_savings' | 'priority')}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs font-bold"
            >
              <option value="max_savings">أعلى توفير</option>
              <option value="priority">حسب أولوية الكوبون</option>
            </select>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {orders.map((o) => {
              const checked = selectedOrderIds.has(o.id);
              return (
                <label key={o.id} className="flex items-center gap-3 py-2.5 cursor-pointer text-xs">
                  <input type="checkbox" checked={checked} onChange={() => toggleOrder(o.id)} />
                  <div className="flex-1 min-w-0">
                    <div className="font-black">#{o.orderNo} — {o.customerName}</div>
                    <div className="text-[11px] text-slate-500">{o.items.reduce((s, i) => s + i.qty, 0)} قطعة</div>
                  </div>
                </label>
              );
            })}
            {orders.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">لا توجد طلبات غير مقسّمة حالياً</div>
            )}
          </div>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
            الكوبونات المتاحة للقراءة فقط: {coupons.filter((c) => c.isActive).length} كوبون نشط
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <h2 className="text-sm font-black">خطة التقسيم المقترحة ({splitPlan.buckets.length} دفعة)</h2>
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {splitPlan.buckets.map((b, idx) => (
              <div key={`${b.couponCode}-${idx}`} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black">{b.accountAlias} ({b.couponCode})</span>
                  <span className="font-bold text-emerald-700">توفير {b.discountSar.toFixed(2)} ر.س</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {b.totalQty} قطعة · قبل الخصم {b.subtotalSar.toFixed(2)} · الصافي {b.netSar.toFixed(2)} ر.س
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveBucket(b)}
                  className="w-full rounded-lg bg-amber-600 text-white py-1.5 font-bold"
                >
                  حفظ كدفعة شراء وحجزها باسمي
                </button>
              </div>
            ))}
            {splitPlan.buckets.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">اختر طلباً أو أكثر لتوليد خطة التقسيم</div>
            )}
          </div>
        </section>
      </div>

      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 text-sm font-black">
          الدفعات المخطّطة ({batches.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 dark:bg-slate-800/60">
              <tr>
                <th className="p-3">الدفعة</th>
                <th className="p-3">الكوبون</th>
                <th className="p-3">الكمية / الصافي</th>
                <th className="p-3">المقسّم المستلم</th>
                <th className="p-3">الحالة</th>
                <th className="p-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {batches.map((b) => {
                const isMine = b.claimedByUid === profile.uid;
                const isUnclaimed = !b.claimedByUid;
                return (
                  <tr key={b.id}>
                    <td className="p-3 font-mono font-bold">
                      <div>{b.batchId}</div>
                      <div className="text-[10px] text-slate-400">{formatTimestampAr(b.createdAt)}</div>
                    </td>
                    <td className="p-3">{b.couponCode}</td>
                    <td className="p-3">{b.totalQty} قطعة / {b.netSar.toFixed(2)} ر.س</td>
                    <td className="p-3">{b.claimedByName || 'غير مستلمة'}</td>
                    <td className="p-3">
                      {b.readyForUpload ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                          <CheckCircle2 className="h-3 w-3" /> جاهز للرفع
                        </span>
                      ) : (
                        <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">قيد التجهيز</span>
                      )}
                    </td>
                    <td className="p-3 flex flex-wrap gap-1.5">
                      {isUnclaimed && (
                        <button
                          type="button"
                          onClick={() => void handleClaimBatch(b.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-2.5 py-1 text-[11px] font-bold"
                        >
                          <Hand className="h-3 w-3" /> استلام
                        </button>
                      )}
                      {isMine && !b.readyForUpload && (
                        <button
                          type="button"
                          onClick={() => void handleMarkReady(b.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold"
                        >
                          <Send className="h-3 w-3" /> جاهز للرفع
                        </button>
                      )}
                      {isMine && (
                        <button
                          type="button"
                          onClick={() => void handleReleaseBatch(b.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-bold"
                        >
                          <Unlock className="h-3 w-3" /> فك الحجز
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {batches.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد دفعات مخطّطة حالياً</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
