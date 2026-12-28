import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  MessageSquare,
  Package,
  RefreshCw,
  Truck,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  CANCELLATION_CHANNEL_LABELS,
  CORRECTION_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  formatNumber,
  formatTimestampAr,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface OrderJourneyScreenProps {
  profile: VerifiedStaffProfile;
  initialOrderId?: string;
  onBack?: () => void;
}

export const OrderJourneyScreen: React.FC<OrderJourneyScreenProps> = ({
  initialOrderId = '',
  onBack,
}) => {
  const [searchId, setSearchId] = useState(initialOrderId);
  const [orderId, setOrderId] = useState(initialOrderId);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const [orderData, setOrderData] = useState<Record<string, unknown> | null>(null);
  const [events, setEvents] = useState<Array<Record<string, unknown> & { id: string }>>([]);
  const [receipts, setReceipts] = useState<Array<Record<string, unknown> & { id: string }>>([]);
  const [batchData, setBatchData] = useState<Record<string, unknown> | null>(null);
  const [supportTickets, setSupportTickets] = useState<Array<Record<string, unknown> & { id: string }>>([]);

  const loadJourney = useCallback(async (targetId: string) => {
    const cleanId = targetId.trim();
    if (!cleanId) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    setBatchData(null);
    try {
      const ordSnap = await getDoc(doc(fb.db, 'orders', cleanId));
      if (!ordSnap.exists()) {
        setOrderData(null);
        setEvents([]);
        setReceipts([]);
        setSupportTickets([]);
        setErr('الطلب غير موجود — تحقق من معرّف الطلب.');
        return;
      }
      const data = ordSnap.data() as Record<string, unknown>;
      setOrderData({ id: ordSnap.id, ...data });

      const [evSnap, rcSnap] = await Promise.all([
        getDocs(query(collection(fb.db, 'orders', cleanId, 'events'), orderBy('createdAt', 'desc'), limit(30)))
          .catch(() => getDocs(query(collection(fb.db, 'orders', cleanId, 'events'), limit(30)))),
        getDocs(query(collection(fb.db, 'orders', cleanId, 'receipts'), limit(20))),
      ]);
      setEvents(evSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })));
      setReceipts(rcSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) })));

      const batchId = String(data.buyingBatchId ?? '').trim();
      if (batchId) {
        const bSnap = await getDoc(doc(fb.db, 'buying_batches', batchId)).catch(() => null);
        if (bSnap && bSnap.exists()) {
          setBatchData({ id: bSnap.id, ...(bSnap.data() as Record<string, unknown>) });
        }
      }

      const supSnap = await getDocs(
        query(collection(fb.db, 'support_requests'), where('orderId', '==', cleanId), limit(10)),
      ).catch(() => null);
      setSupportTickets(
        supSnap
          ? supSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
          : [],
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل رحلة الطلب');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialOrderId) {
      setSearchId(initialOrderId);
      setOrderId(initialOrderId);
      void loadJourney(initialOrderId);
    }
  }, [initialOrderId, loadJourney]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setOrderId(searchId.trim());
    void loadJourney(searchId.trim());
  };

  const currency = String(orderData?.currency ?? 'north').toUpperCase();
  const cancelChannel = String(orderData?.cancellationChannel ?? '');
  const corrStatus = String(orderData?.correctionStatus ?? 'none');
  const proposedItems = Array.isArray(orderData?.proposedItems)
    ? (orderData?.proposedItems as Array<Record<string, unknown>>)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              رجوع
            </button>
          )}
          <h1 className="text-lg font-black">رحلة الطلب الكاملة</h1>
        </div>
        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <input
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            placeholder="معرّف الطلب (Order ID)"
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 text-white px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            عرض
          </button>
        </form>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}

      {!orderData ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
          {orderId ? 'لم يتم العثور على بيانات لهذا الطلب.' : 'أدخل معرّف الطلب أو افتحه من قائمة الإشراف على الطلبات.'}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1) Basic Info */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <Package className="h-4 w-4 text-indigo-600" />
              1. البيانات الأساسية للطلب
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-slate-500">رقم الطلب</div>
                <div className="font-black">{String(orderData.orderNo ?? orderData.id)}</div>
              </div>
              <div>
                <div className="text-slate-500">الحالة</div>
                <div className="font-black">{String(orderData.status ?? '—')}</div>
              </div>
              <div>
                <div className="text-slate-500">الإجمالي ({currency})</div>
                <div className="font-black">{formatNumber(Number(orderData.totalLocal ?? 0), 0)}</div>
              </div>
              <div>
                <div className="text-slate-500">المدفوع / المتبقي</div>
                <div className="font-black">
                  {formatNumber(Number(orderData.paidTotalLocal ?? 0), 0)} /{' '}
                  {formatNumber(Number(orderData.remainingLocal ?? 0), 0)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">تاريخ التأكيد</div>
                <div className="font-bold">{formatTimestampAr(orderData.confirmedAt)}</div>
              </div>
              <div>
                <div className="text-slate-500">مهلة الإلغاء الذاتي</div>
                <div className="font-bold">{formatTimestampAr(orderData.canCancelUntil)}</div>
              </div>
              {cancelChannel && (
                <div className="col-span-2">
                  <div className="text-slate-500">جهة الإلغاء</div>
                  <div className="font-black text-rose-700">
                    {CANCELLATION_CHANNEL_LABELS[cancelChannel] || cancelChannel}
                    {orderData.cancellationReasonNote
                      ? ` — ${String(orderData.cancellationReasonNote)}`
                      : ''}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 2) Events */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              2. سجل أحداث الطلب ({events.length})
            </div>
            {events.length === 0 ? (
              <div className="text-xs text-slate-500">لا توجد أحداث مسجلة بعد.</div>
            ) : (
              <div className="space-y-1.5">
                {events.map((ev) => (
                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs">
                    <span className="font-bold">{String(ev.title ?? ev.type ?? ev.status ?? ev.id)}</span>
                    <span className="text-[11px] text-slate-500">{formatTimestampAr(ev.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3) Receipts (NO secret bank account details) */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <CreditCard className="h-4 w-4 text-sky-600" />
              3. حالة الإيصالات ({receipts.length})
            </div>
            {receipts.length === 0 ? (
              <div className="text-xs text-slate-500">لا توجد إيصالات مرفوعة لهذا الطلب.</div>
            ) : (
              <div className="space-y-1.5">
                {receipts.map((rc) => (
                  <div key={rc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs">
                    <span>
                      <strong>{formatNumber(Number(rc.amountLocal ?? rc.amount ?? 0), 0)}</strong> —{' '}
                      الحالة: <strong>{String(rc.status ?? '—')}</strong>
                      {rc.referenceNo ? ` — مرجع: ${String(rc.referenceNo)}` : ''}
                    </span>
                    <span className="text-[11px] text-slate-500">{formatTimestampAr(rc.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4) Buying & Shipping */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <Truck className="h-4 w-4 text-amber-600" />
              4. حالة الشراء والشحن والتتبع
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-slate-500">مرحلة الشحن</div>
                <div className="font-bold">{String(orderData.shippingStage ?? '—')}</div>
              </div>
              <div>
                <div className="text-slate-500">رقم التتبع</div>
                <div className="font-bold">{String(orderData.trackingNo ?? '—')}</div>
              </div>
              <div>
                <div className="text-slate-500">دفعة الشراء</div>
                <div className="font-bold">
                  {batchData
                    ? `${String(batchData.id)} (${String(batchData.status ?? '—')})`
                    : String(orderData.buyingBatchId || 'غير مرتبط بدفعة شراء')}
                </div>
                {batchData && (
                  <div className="text-[11px] text-slate-500 mt-1 space-y-0.5">
                    <div>
                      الوسم: <span className="font-mono font-bold">{String(batchData.accountTag ?? batchData.accountAlias ?? batchData.uploadAccountCode ?? 'Y.S. —')}</span>
                      {Array.isArray(batchData.orderIds) && batchData.orderIds.length > 1 ? ` · 🖇 شحنة مشتركة (${batchData.orderIds.length})` : ''}
                    </div>
                    {Array.isArray(batchData.sheinOrderRefs) && batchData.sheinOrderRefs.length > 0 && (
                      <div className="font-mono">
                        sheinOrderRefs: {(batchData.sheinOrderRefs as unknown[]).map(String).join(' · ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 5) Linked Support Requests */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <MessageSquare className="h-4 w-4 text-indigo-600" />
              5. تذاكر الدعم المرتبطة ({supportTickets.length})
            </div>
            {supportTickets.length === 0 ? (
              <div className="text-xs text-slate-500">لا توجد تذاكر دعم مرتبطة بهذا الطلب.</div>
            ) : (
              <div className="space-y-1.5">
                {supportTickets.map((t) => (
                  <div key={t.id} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">
                        {TICKET_STATUS_LABELS[String(t.status ?? '')] || String(t.status ?? '—')}
                      </span>
                      <span className="text-[11px] text-slate-500">{formatTimestampAr(t.updatedAt ?? t.createdAt)}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{String(t.message ?? '')}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 6) Correction status */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-black">
              <ClipboardList className="h-4 w-4 text-violet-600" />
              6. حالة التصحيح
            </div>
            <div className="text-xs space-y-1">
              <div>
                الحالة:{' '}
                <strong>{CORRECTION_STATUS_LABELS[corrStatus] || corrStatus}</strong>
                {orderData.correctionAssignedToName
                  ? ` — المكلّف: ${String(orderData.correctionAssignedToName)}`
                  : ''}
              </div>
              {orderData.correctionNote ? (
                <div className="text-slate-600 dark:text-slate-300">
                  ملاحظة الموظف: {String(orderData.correctionNote)}
                </div>
              ) : null}
              {proposedItems.length > 0 && (
                <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                  يوجد مقترح أصناف مرسل ({proposedItems.length} صنف) بانتظار اعتماد المشرف.
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
