import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Download,
  LogIn,
  Package,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { T } from '../../config/themeTokens';
import { buildOrderInvoicePdf } from '../../services/orderInvoicePdf';
import { resolveAuthWorkerUrl } from '../role_portal/rolePortalUtils';
import {
  getCurrentFirebaseIdToken,
  getSparkFirebase,
} from '../v3/firebaseSparkClient';
import {
  CANCELLATION_REASON_OPTIONS,
  NPS_TAG_OPTIONS,
  canRateOrder,
  classifyOrderBucket,
  isWithin24hCancelWindow,
} from './customerCartStore';
import {
  DEFAULT_AUTH_WORKER_URL,
  ORDER_STATUS_LABELS_AR,
  formatCustomerDateAr,
} from './customerPortalUtils';

interface OrderDocRow {
  id: string;
  data: Record<string, unknown>;
}

interface RealMyOrdersTabProps {
  authUser: FirebaseUser | null;
  onNavigateTab: (tab: 'account' | 'shein') => void;
  onOpenTrackingToken: (token: string) => void;
  successBanner?: string;
}

export const RealMyOrdersTab: React.FC<RealMyOrdersTabProps> = ({
  authUser,
  onNavigateTab,
  onOpenTrackingToken,
  successBanner,
}) => {
  const [bucket, setBucket] = useState<'active' | 'completed' | 'cancelled'>('active');
  const [rows, setRows] = useState<OrderDocRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState('');

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<OrderDocRow | null>(null);
  const [cancelReason, setCancelReason] = useState<string>('changed_mind');
  const [cancelNote, setCancelNote] = useState('');
  const [refundMethod, setRefundMethod] = useState<'wallet' | 'bank'>('wallet');

  // Bank correction modal (rejected -> pending_bank)
  const [bankTarget, setBankTarget] = useState<OrderDocRow | null>(null);
  const [bankName, setBankName] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankHolder, setBankHolder] = useState('');

  // Deferral modal
  const [deferTarget, setDeferTarget] = useState<OrderDocRow | null>(null);
  const [deferDate, setDeferDate] = useState('');
  const [deferReason, setDeferReason] = useState('');

  // NPS modal
  const [npsTarget, setNpsTarget] = useState<OrderDocRow | null>(null);
  const [npsStars, setNpsStars] = useState(5);
  const [npsTags, setNpsTags] = useState<string[]>([]);
  const [npsComplete, setNpsComplete] = useState(true);
  const [npsNote, setNpsNote] = useState('');

  const loadOrders = useCallback(
    async (append = false, cursor: QueryDocumentSnapshot | null = null) => {
      if (!authUser) return;
      const fb = getSparkFirebase();
      if (!fb) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setErr('');
      try {
        let snap;
        try {
          const q =
            append && cursor
              ? query(
                  collection(fb.db, 'orders'),
                  where('userId', '==', authUser.uid),
                  orderBy('createdAt', 'desc'),
                  startAfter(cursor),
                  limit(30),
                )
              : query(
                  collection(fb.db, 'orders'),
                  where('userId', '==', authUser.uid),
                  orderBy('createdAt', 'desc'),
                  limit(30),
                );
          snap = await getDocs(q);
        } catch {
          snap = await getDocs(
            query(
              collection(fb.db, 'orders'),
              where('userId', '==', authUser.uid),
              limit(30),
            ),
          );
        }
        const mapped = snap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, unknown>,
        }));
        setRows((prev) => (append ? [...prev, ...mapped] : mapped));
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(snap.docs.length === 30);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'تعذّر تحميل الطلبات');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [authUser],
  );

  useEffect(() => {
    if (!authUser) {
      setRows([]);
      return;
    }
    void loadOrders(false, null);
  }, [authUser, loadOrders]);

  if (!authUser) {
    return (
      <div className="mx-auto max-w-md px-4 py-10 pb-24">
        <div className={`rounded-3xl border p-6 text-center space-y-4 ${T.card}`}>
          <Package className="mx-auto h-10 w-10 text-t-brand-ink" />
          <h2 className="text-base font-black text-t-ink">طلباتي</h2>
          <p className="text-xs font-bold text-t-ink-soft">
            سجّل الدخول لعرض طلباتك الحالية والمكتملة، الفواتير PDF، والتقييم.
          </p>
          <button
            type="button"
            onClick={() => onNavigateTab('account')}
            className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-black ${T.brandBtn}`}
          >
            <LogIn className="h-4 w-4" />
            <span>تسجيل الدخول</span>
          </button>
        </div>
      </div>
    );
  }

  const filtered = rows.filter((r) => classifyOrderBucket(r.data) === bucket);

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    const status = String(cancelTarget.data.status ?? '');
    if (cancelReason === 'other' && cancelNote.trim().length < 5) {
      setErr('عند اختيار «سبب آخر» أدخل وصفاً لا يقل عن 5 أحرف.');
      return;
    }
    setBusyId(cancelTarget.id);
    setErr('');
    setMsg('');
    try {
      if (status === 'unpaid') {
        await updateDoc(doc(fb.db, 'orders', cancelTarget.id), {
          status: 'cancelled',
          cancelledBy: authUser.uid,
          cancellationChannel: 'customer',
          cancellationReason: cancelReason,
          cancellationReasonNote: cancelNote.trim().slice(0, 500),
          refundStatus: 'none',
          refundMethod: 'none',
          remainingLocal: 0,
          cancelledRemainingLocal: Math.max(0, Number(cancelTarget.data.remainingLocal ?? 0)),
          cancelledAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setMsg('تم إلغاء الطلب غير المدفوع بنجاح.');
      } else {
        const idToken = await getCurrentFirebaseIdToken();
        if (!idToken) throw new Error('انتهت الجلسة — أعد تسجيل الدخول.');
        const workerBase = (await resolveAuthWorkerUrl(fb.db)) || DEFAULT_AUTH_WORKER_URL;
        const res = await fetch(`${workerBase}/cancel-order`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            orderId: cancelTarget.id,
            refundMethod,
            reason: cancelReason,
            note: cancelNote.trim(),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'تعذّر إلغاء الطلب.');
        setMsg('تم إرسال إلغاء الطلب ومعالجة الاسترداد بنجاح.');
      }
      setCancelTarget(null);
      setCancelNote('');
      await loadOrders(false, null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر إلغاء الطلب');
    } finally {
      setBusyId('');
    }
  };

  const handleBankCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankTarget) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(bankTarget.id);
    setErr('');
    try {
      const qSnap = await getDocs(
        query(
          collection(fb.db, 'refund_requests'),
          where('orderId', '==', bankTarget.id),
          where('userId', '==', authUser.uid),
          limit(1),
        ),
      );
      if (qSnap.empty) throw new Error('تعذّر العثور على طلب الاسترداد البنكي المرتبط.');
      const batch = writeBatch(fb.db);
      batch.update(doc(fb.db, 'orders', bankTarget.id), {
        refundStatus: 'pending_bank',
        updatedAt: serverTimestamp(),
      });
      batch.update(qSnap.docs[0].ref, {
        bankOrWalletName: bankName.trim(),
        payoutAccountNumber: bankAccount.trim(),
        payoutAccountHolder: bankHolder.trim(),
        status: 'pending_bank',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setBankTarget(null);
      setMsg('تم إعادة إرسال بيانات الحساب البنكي للمراجعة ✓');
      await loadOrders(false, null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر تحديث بيانات البنك');
    } finally {
      setBusyId('');
    }
  };

  const handleMarkReady = async (row: OrderDocRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(row.id);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'orders', row.id), {
        customer_ready: true,
        customerReadyAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsg('تم إبلاغ المندوب بأنك جاهز للاستلام ✓');
      await loadOrders(false, null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر تحديث حالة الجاهزية');
    } finally {
      setBusyId('');
    }
  };

  const handleConfirmDefer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deferTarget || !deferDate) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    const targetDt = new Date(`${deferDate}T12:00:00Z`);
    if (Number.isNaN(targetDt.getTime()) || targetDt.getTime() <= Date.now()) {
      setErr('اختر تاريخاً مستقبلياً للتأجيل.');
      return;
    }
    setBusyId(deferTarget.id);
    setErr('');
    try {
      const oldCount = Number(deferTarget.data.deferralCount ?? 0);
      const oldHistory = Array.isArray(deferTarget.data.deferralHistory)
        ? deferTarget.data.deferralHistory
        : [];
      const entry = {
        at: new Date().toISOString(),
        by: authUser.uid,
        reason: deferReason.trim() || 'طلب العميل',
        until: targetDt.toISOString(),
        channel: 'customer',
      };
      await updateDoc(doc(fb.db, 'orders', deferTarget.id), {
        isDeferred: true,
        deferredUntil: Timestamp.fromDate(targetDt),
        deferralCount: oldCount + 1,
        deferralFee: 0,
        deferralReason: deferReason.trim() || 'طلب العميل',
        deferralBy: authUser.uid,
        deferralByName: authUser.displayName || 'العميل',
        deferralChannel: 'customer',
        deferralHistory: [...oldHistory, entry],
        customerPostponedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDeferTarget(null);
      setDeferReason('');
      setMsg('تم تأجيل موعد التوصيل مجاناً ✓');
      await loadOrders(false, null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر تأجيل الطلب');
    } finally {
      setBusyId('');
    }
  };

  const handleSubmitNps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!npsTarget) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(npsTarget.id);
    setErr('');
    try {
      const safeStars = Math.max(1, Math.min(5, Math.round(npsStars)));
      const orderNo = String(npsTarget.data.orderNo ?? npsTarget.id);
      const batch = writeBatch(fb.db);
      const reviewRef = doc(collection(fb.db, 'order_reviews'));
      batch.set(reviewRef, {
        orderId: npsTarget.id,
        userId: authUser.uid,
        orderNo,
        stars: safeStars,
        tags: npsTags,
        isComplete: npsComplete,
        note: npsNote.trim(),
        driverUid: String(npsTarget.data.assignedDriverId ?? ''),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(fb.db, 'orders', npsTarget.id), {
        npsPending: false,
        npsSubmittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (safeStars <= 2) {
        const ticketRef = doc(collection(fb.db, 'support_requests'));
        batch.set(ticketRef, {
          customerId: authUser.uid,
          claimedByUid: '',
          status: 'pending',
          category: 'complaint',
          priority: 'high',
          source: 'nps_auto',
          orderId: npsTarget.id,
          orderNo,
          subject: `تقييم منخفض (${safeStars}/5) للطلب #${orderNo}`,
          message: npsNote.trim() || `أُرسلت شكوى تلقائية بعد تقييم NPS (${safeStars} من 5 نجوم).`,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setNpsTarget(null);
      setNpsNote('');
      setNpsTags([]);
      setMsg(safeStars <= 2 ? 'شكراً لتقييمك — تم فتح تذكرة متابعة لدى خدمة العملاء.' : 'شكراً لتقييمك الرائع!');
      await loadOrders(false, null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذّر إرسال التقييم');
    } finally {
      setBusyId('');
    }
  };

  const handleDownloadInvoice = (row: OrderDocRow) => {
    const d = row.data;
    const remoteUrl = String(d.invoicePdfUrl ?? '').trim();
    if (remoteUrl.startsWith('https://')) {
      const a = document.createElement('a');
      a.href = remoteUrl;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.click();
      return;
    }
    const orderNo = String(d.orderNo ?? row.id);
    const rawItems = Array.isArray(d.items) ? d.items : [];
    const items = rawItems.map((it) => {
      const m = it as Record<string, unknown>;
      return {
        name: String(m.title ?? m.name ?? 'منتج'),
        quantity: Number(m.qty ?? m.quantity ?? 1),
        unitPriceSar: Number(m.unitPriceSar ?? m.priceSar ?? 0),
      };
    });
    const pdf = buildOrderInvoicePdf({
      orderNo,
      approvedAt: typeof d.createdAt === 'string' ? d.createdAt : new Date(),
      customerName: String(d.customerName ?? 'عميل يمن سيلو'),
      customerPhone: String(d.customerPhone ?? ''),
      customerCity: String(d.city ?? ''),
      items,
      totalSar: Number(d.totalSar ?? 0),
      currency: String(d.currency ?? 'YER_S'),
      totalLocal: Number(d.totalLocal ?? 0),
      paidTotalLocal: Number(d.paidTotalLocal ?? 0),
      remainingLocal: Number(d.remainingLocal ?? 0),
      isHalfDeferred: String(d.paymentPlan ?? '') === 'half_deferred',
      trackingToken: String(d.publicTrackingToken ?? row.id),
    });
    const url = URL.createObjectURL(pdf.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoice-${orderNo}.pdf`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 pb-24">
      <div className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-black text-t-ink">
          <Package className="h-5 w-5 text-t-brand-ink" />
          طلباتي
        </h1>
        <button
          type="button"
          onClick={() => void loadOrders(false, null)}
          className="inline-flex items-center gap-1 rounded-xl border border-t-border px-3 py-1.5 text-xs font-bold text-t-ink"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {successBanner && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          {successBanner}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-t-surface p-1">
        {([
          { k: 'active', label: 'الجارية' },
          { k: 'completed', label: 'المكتملة' },
          { k: 'cancelled', label: 'الملغية' },
        ] as const).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setBucket(t.k)}
            className={`rounded-xl py-2 text-xs font-black ${bucket === t.k ? T.brandBtn : 'text-t-ink-soft'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className={`rounded-3xl border p-8 text-center text-xs font-bold text-t-muted ${T.card}`}>
          جارٍ تحميل طلباتك...
        </div>
      ) : filtered.length === 0 ? (
        <div className={`rounded-3xl border p-8 text-center space-y-3 ${T.card}`}>
          <p className="text-xs font-bold text-t-muted">لا توجد طلبات في هذا القسم حالياً.</p>
          <button
            type="button"
            onClick={() => onNavigateTab('shein')}
            className={`rounded-2xl px-4 py-2 text-xs font-black ${T.brandBtn}`}
          >
            إنشاء طلب جديد
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((row) => {
            const d = row.data;
            const orderNo = String(d.orderNo ?? row.id);
            const status = String(d.status ?? '');
            const totalLocal = Number(d.totalLocal ?? 0);
            const remainingLocal = Number(d.remainingLocal ?? 0);
            const isDeferredPay = d.paymentPlan === 'half_deferred' || remainingLocal > 0.5;
            const currencyStr = String(d.currency ?? 'YER_S');
            const trackTok = String(d.publicTrackingToken ?? '');
            const refundStatus = String(d.refundStatus ?? '');
            const canCancelUnpaid = status === 'unpaid' && Number(d.paidTotalLocal ?? 0) === 0;
            const canCancelProcessing = isWithin24hCancelWindow(d);
            const isVerifying = status === 'verifying';
            const showReady = status === 'outForDelivery' && d.customer_ready !== true;
            const showDefer = status === 'shipped' || status === 'outForDelivery';
            const showRate = canRateOrder(d);

            return (
              <article key={row.id} className={`rounded-2xl border p-4 space-y-3 ${T.card}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-black text-t-ink">#{orderNo}</div>
                    <div className="text-[11px] text-t-muted">{formatCustomerDateAr(d.createdAt)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-ink">
                      {ORDER_STATUS_LABELS_AR[status] || status}
                    </span>
                    {isDeferredPay && status !== 'cancelled' && (
                      <span className="rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-black text-amber-900">
                        آجل · متبقٍ {remainingLocal.toLocaleString('en-US')} {currencyStr}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-t-ink-soft">
                  <span>الإجمالي: <b>{totalLocal.toLocaleString('en-US')} {currencyStr}</b></span>
                  <span dir="ltr">({Number(d.totalSar ?? 0).toFixed(2)} SAR)</span>
                  {d.city ? <span>· {String(d.city)}</span> : null}
                </div>

                {isVerifying && (
                  <p className="rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    لا يمكن الإلغاء أثناء مراجعة إيصال الحوالة.
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {trackTok && (
                    <button
                      type="button"
                      onClick={() => onOpenTrackingToken(trackTok)}
                      className="inline-flex items-center gap-1 rounded-xl border border-t-border px-3 py-1.5 text-xs font-bold text-t-ink"
                    >
                      <Search className="h-3.5 w-3.5" />
                      تتبع الشحنة
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadInvoice(row)}
                    className="inline-flex items-center gap-1 rounded-xl border border-t-border px-3 py-1.5 text-xs font-bold text-t-ink"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تحميل الفاتورة PDF
                  </button>

                  {showReady && (
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void handleMarkReady(row)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      جاهز للاستلام
                    </button>
                  )}

                  {showDefer && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeferTarget(row);
                        const dflt = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
                        setDeferDate(dflt);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-400 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      تأجيل
                    </button>
                  )}

                  {showRate && (
                    <button
                      type="button"
                      onClick={() => {
                        setNpsTarget(row);
                        setNpsStars(5);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-black text-white"
                    >
                      <Star className="h-3.5 w-3.5" />
                      قيّم
                    </button>
                  )}

                  {(canCancelUnpaid || canCancelProcessing) && (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(row)}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 dark:bg-rose-950/30 dark:text-rose-200"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      إلغاء الطلب
                    </button>
                  )}

                  {status === 'cancelled' && refundStatus === 'rejected' && (
                    <button
                      type="button"
                      onClick={() => setBankTarget(row)}
                      className="inline-flex items-center gap-1 rounded-xl bg-violet-700 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      تصحيح الحساب البنكي للاسترداد
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {hasMore && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadOrders(true, lastDoc)}
                className="rounded-2xl border border-t-border bg-t-card px-5 py-2 text-xs font-bold text-t-ink"
              >
                {loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Cancel Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setCancelTarget(null)}>
          <form onSubmit={handleConfirmCancel} onClick={(e) => e.stopPropagation()} className={`w-full max-w-sm rounded-3xl border p-5 space-y-3 ${T.card}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">إلغاء الطلب #{String(cancelTarget.data.orderNo ?? cancelTarget.id)}</h3>
              <button type="button" onClick={() => setCancelTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <select value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`}>
              {CANCELLATION_REASON_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
              ))}
            </select>
            {cancelTarget.data.status === 'processing' && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button type="button" onClick={() => setRefundMethod('wallet')} className={`rounded-xl border py-2 font-bold ${refundMethod === 'wallet' ? T.brandBtn : 'border-t-border'}`}>استرداد للمحفظة</button>
                <button type="button" onClick={() => setRefundMethod('bank')} className={`rounded-xl border py-2 font-bold ${refundMethod === 'bank' ? T.brandBtn : 'border-t-border'}`}>استرداد بنكي</button>
              </div>
            )}
            <textarea value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} placeholder="ملاحظة إضافية (إلزامية عند سبب آخر)" className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} rows={2} />
            <button type="submit" disabled={busyId === cancelTarget.id} className="w-full rounded-2xl bg-rose-600 py-2.5 text-xs font-black text-white">
              تأكيد الإلغاء
            </button>
          </form>
        </div>
      )}

      {/* Bank Correction Modal */}
      {bankTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setBankTarget(null)}>
          <form onSubmit={handleBankCorrection} onClick={(e) => e.stopPropagation()} className={`w-full max-w-sm rounded-3xl border p-5 space-y-3 ${T.card}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">تصحيح بيانات الحساب البنكي</h3>
              <button type="button" onClick={() => setBankTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <input required minLength={2} value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="اسم البنك أو المحفظة *" className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} />
            <input required minLength={4} dir="ltr" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} placeholder="رقم الحساب *" className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} />
            <input required minLength={3} value={bankHolder} onChange={(e) => setBankHolder(e.target.value)} placeholder="اسم صاحب الحساب *" className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} />
            <button type="submit" disabled={busyId === bankTarget.id} className={`w-full rounded-2xl py-2.5 text-xs font-black ${T.brandBtn}`}>
              إعادة إرسال للمراجعة
            </button>
          </form>
        </div>
      )}

      {/* Defer Modal */}
      {deferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setDeferTarget(null)}>
          <form onSubmit={handleConfirmDefer} onClick={(e) => e.stopPropagation()} className={`w-full max-w-sm rounded-3xl border p-5 space-y-3 ${T.card}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">تأجيل موعد التوصيل (مجاناً)</h3>
              <button type="button" onClick={() => setDeferTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <input required type="date" dir="ltr" value={deferDate} onChange={(e) => setDeferDate(e.target.value)} className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} />
            <input value={deferReason} onChange={(e) => setDeferReason(e.target.value)} placeholder="سبب التأجيل (اختياري)" className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} />
            <button type="submit" disabled={busyId === deferTarget.id} className={`w-full rounded-2xl py-2.5 text-xs font-black ${T.brandBtn}`}>
              تأكيد التأجيل
            </button>
          </form>
        </div>
      )}

      {/* NPS Modal */}
      {npsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setNpsTarget(null)}>
          <form onSubmit={handleSubmitNps} onClick={(e) => e.stopPropagation()} className={`w-full max-w-sm rounded-3xl border p-5 space-y-3 ${T.card}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">تقييم الطلب #{String(npsTarget.data.orderNo ?? npsTarget.id)}</h3>
              <button type="button" onClick={() => setNpsTarget(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setNpsStars(n)} className="p-1">
                  <Star className={`h-7 w-7 ${n <= npsStars ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {NPS_TAG_OPTIONS.map((tag) => {
                const active = npsTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setNpsTags((prev) => (active ? prev.filter((x) => x !== tag) : [...prev, tag]))}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${active ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-t-border text-t-ink-soft'}`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-t-ink-soft">
              <input type="checkbox" checked={npsComplete} onChange={(e) => setNpsComplete(e.target.checked)} />
              <span>الطلب وصل مكتملاً بدون نواقص</span>
            </label>
            <textarea value={npsNote} onChange={(e) => setNpsNote(e.target.value)} placeholder="ملاحظتك حول التجربة..." className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`} rows={2} />
            <button type="submit" disabled={busyId === npsTarget.id} className={`w-full rounded-2xl py-2.5 text-xs font-black ${T.brandBtn}`}>
              إرسال التقييم
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
