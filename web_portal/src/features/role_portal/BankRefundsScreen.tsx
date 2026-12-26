import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Loader2,
  RefreshCw,
  Upload,
  XCircle,
  Ban,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  formatNumber,
  formatTimestampAr,
  writeSecurityLog,
  type VerifiedStaffProfile,
  CANCELLATION_CHANNEL_LABELS,
} from './rolePortalUtils';

interface BankRefundRow {
  id: string;
  orderId: string;
  orderNo: string;
  userId: string;
  refundRefNo: string;
  source: string;
  status: string;
  amountSar: number;
  amountLocal: number;
  currency: string;
  exchangeRate: number;
  bankOrWalletName: string;
  payoutAccountNumber: string;
  payoutAccountHolder: string;
  transferRefNo: string;
  transferProofUrl: string;
  rejectionReason: string;
  updatedAt: unknown;
}

interface CancelledOrderRow {
  id: string;
  orderNo: string;
  userId: string;
  currency: string;
  totalLocal: number;
  paidTotalLocal: number;
  cancelledRemainingLocal: number;
  refundStatus: string;
  refundMethod: string;
  refundRefNo: string;
  cancellationReason: string;
  cancellationChannel: string;
  cancelledAt: unknown;
}

const REFUND_STATUS_LABELS: Record<string, string> = {
  pending_bank: 'بانتظار مراجعة المدير',
  ready_to_transfer: 'جاهز للتحويل المحاسبي',
  completed: 'مكتمل',
  rejected: 'مرفوض (يتطلب تصحيح العميل)',
  none: 'لا يوجد استرداد',
};

const REFUND_STATUS_BADGES: Record<string, string> = {
  pending_bank: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  ready_to_transfer: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  completed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  none: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function currencyLabel(code: string): string {
  const c = String(code || 'sar').toLowerCase();
  if (c === 'north') return 'ريال ش';
  if (c === 'south') return 'ريال ج';
  if (c === 'usd') return 'USD';
  return 'ر.س';
}

interface BankRefundsScreenProps {
  profile: VerifiedStaffProfile;
}

export const BankRefundsScreen: React.FC<BankRefundsScreenProps> = ({ profile }) => {
  const [tab, setTab] = useState<'requests' | 'cancelled'>('requests');
  const [statusFilter, setStatusFilter] = useState<string>(
    profile.isAdmin ? 'pending_bank' : 'ready_to_transfer',
  );
  const [cancelRefundFilter, setCancelRefundFilter] = useState<string>('all');

  const [requests, setRequests] = useState<BankRefundRow[]>([]);
  const [reqLastDoc, setReqLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [reqHasMore, setReqHasMore] = useState(false);

  const [cancelledOrders, setCancelledOrders] = useState<CancelledOrderRow[]>([]);
  const [canLastDoc, setCanLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [canHasMore, setCanHasMore] = useState(false);

  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');

  // Admin manual verifying-order cancellation box
  const [manualCancelOrderId, setManualCancelOrderId] = useState('');
  const [manualCancelReason, setManualCancelReason] = useState('إلغاء إداري للطلب قيد التحقق');

  // Complete modal state (accountant)
  const [completing, setCompleting] = useState<BankRefundRow | null>(null);
  const [transferRefNo, setTransferRefNo] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  // Reject modal state
  const [rejecting, setRejecting] = useState<BankRefundRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    void getSheinBridgeConfigCachedV3()
      .then((cfg) => {
        if (cfg?.r2WorkerUrl) setR2WorkerUrl(cfg.r2WorkerUrl);
      })
      .catch(() => {});
  }, []);

  const loadRequests = useCallback(
    async (reset = true) => {
      const fb = getSparkFirebase();
      if (!fb) return;
      setLoading(true);
      setError('');
      try {
        const colRef = collection(fb.db, 'refund_requests');
        const q =
          !reset && reqLastDoc
            ? query(colRef, where('status', '==', statusFilter), orderBy('updatedAt', 'desc'), startAfter(reqLastDoc), limit(50))
            : query(colRef, where('status', '==', statusFilter), orderBy('updatedAt', 'desc'), limit(50));
        const snap = await getDocs(q);
        const rows: BankRefundRow[] = snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            orderId: String(m.orderId ?? ''),
            orderNo: String(m.orderNo ?? m.orderId ?? d.id),
            userId: String(m.userId ?? ''),
            refundRefNo: String(m.refundRefNo ?? ''),
            source: String(m.source ?? 'order_cancel'),
            status: String(m.status ?? 'pending_bank'),
            amountSar: Number(m.amountSar ?? 0),
            amountLocal: Number(m.amountLocal ?? 0),
            currency: String(m.currency ?? 'sar'),
            exchangeRate: Number(m.exchangeRate ?? 1),
            bankOrWalletName: String(m.bankOrWalletName ?? ''),
            payoutAccountNumber: String(m.payoutAccountNumber ?? ''),
            payoutAccountHolder: String(m.payoutAccountHolder ?? ''),
            transferRefNo: String(m.transferRefNo ?? ''),
            transferProofUrl: String(m.transferProofUrl ?? ''),
            rejectionReason: String(m.rejectionReason ?? ''),
            updatedAt: m.updatedAt,
          };
        });
        setRequests((prev) => (reset ? rows : [...prev, ...rows]));
        setReqLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setReqHasMore(snap.docs.length === 50);
      } catch (err) {
        setError(`تعذر تحميل طلبات الاسترداد البنكي: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, reqLastDoc],
  );

  const loadCancelled = useCallback(
    async (reset = true) => {
      const fb = getSparkFirebase();
      if (!fb) return;
      setLoading(true);
      setError('');
      try {
        const colRef = collection(fb.db, 'orders');
        const q =
          cancelRefundFilter === 'all'
            ? !reset && canLastDoc
              ? query(colRef, where('status', '==', 'cancelled'), orderBy('cancelledAt', 'desc'), startAfter(canLastDoc), limit(50))
              : query(colRef, where('status', '==', 'cancelled'), orderBy('cancelledAt', 'desc'), limit(50))
            : !reset && canLastDoc
              ? query(colRef, where('status', '==', 'cancelled'), where('refundStatus', '==', cancelRefundFilter), orderBy('cancelledAt', 'desc'), startAfter(canLastDoc), limit(50))
              : query(colRef, where('status', '==', 'cancelled'), where('refundStatus', '==', cancelRefundFilter), orderBy('cancelledAt', 'desc'), limit(50));
        const snap = await getDocs(q);
        const rows: CancelledOrderRow[] = snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            orderNo: String(m.orderNo ?? d.id),
            userId: String(m.userId ?? ''),
            currency: String(m.currency ?? 'sar'),
            totalLocal: Number(m.totalLocal ?? 0),
            paidTotalLocal: Number(m.paidTotalLocal ?? 0),
            cancelledRemainingLocal: Number(m.cancelledRemainingLocal ?? 0),
            refundStatus: String(m.refundStatus ?? 'none'),
            refundMethod: String(m.refundMethod ?? 'none'),
            refundRefNo: String(m.refundRefNo ?? ''),
            cancellationReason: String(m.cancellationReason ?? m.cancelReason ?? ''),
            cancellationChannel: String(m.cancellationChannel ?? ''),
            cancelledAt: m.cancelledAt,
          };
        });
        setCancelledOrders((prev) => (reset ? rows : [...prev, ...rows]));
        setCanLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setCanHasMore(snap.docs.length === 50);
      } catch (err) {
        setError(`تعذر تحميل الطلبات الملغية: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [cancelRefundFilter, canLastDoc],
  );

  useEffect(() => {
    if (tab === 'requests') {
      void loadRequests(true);
    } else {
      void loadCancelled(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, statusFilter, cancelRefundFilter]);

  const handleAdminApprove = async (row: BankRefundRow) => {
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(row.id);
    setError('');
    setNotice('');
    try {
      const batch = writeBatch(fb.db);
      batch.update(doc(fb.db, 'refund_requests', row.id), {
        status: 'ready_to_transfer',
        reviewedBy: profile.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(fb.db, 'orders', row.orderId), {
        refundStatus: 'ready_to_transfer',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeSecurityLog(fb.db, {
        type: 'bank_refund_ready',
        actorUid: profile.uid,
        uid: row.userId,
        details: {
          orderId: row.orderId,
          orderNo: row.orderNo,
          refundRefNo: row.refundRefNo,
          amountSar: row.amountSar,
        },
      });
      setNotice(`تم اعتماد الاسترداد ${row.refundRefNo} وتحويله للمحاسب للتنفيذ.`);
      await loadRequests(true);
    } catch (err) {
      setError(`تعذر اعتماد الاسترداد: ${String(err)}`);
    } finally {
      setBusyId('');
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejecting) return;
    const reason = rejectReason.trim();
    if (reason.length < 5 || reason.length > 500) {
      setError('يجب كتابة سبب الرفض (5 أحرف على الأقل وبحد أقصى 500 حرف).');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(rejecting.id);
    setError('');
    setNotice('');
    try {
      const batch = writeBatch(fb.db);
      batch.update(doc(fb.db, 'refund_requests', rejecting.id), {
        status: 'rejected',
        rejectionReason: reason,
        reviewedBy: profile.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(fb.db, 'orders', rejecting.orderId), {
        refundStatus: 'rejected',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeSecurityLog(fb.db, {
        type: 'bank_refund_rejected',
        actorUid: profile.uid,
        uid: rejecting.userId,
        details: {
          orderId: rejecting.orderId,
          orderNo: rejecting.orderNo,
          refundRefNo: rejecting.refundRefNo,
          reason,
        },
      });
      setNotice(`تم رفض طلب الاسترداد ${rejecting.refundRefNo} وإتاحته للعميل لتصحيح الحساب.`);
      setRejecting(null);
      setRejectReason('');
      await loadRequests(true);
    } catch (err) {
      setError(`تعذر رفض الاسترداد: ${String(err)}`);
    } finally {
      setBusyId('');
    }
  };

  const handleCompleteConfirm = async () => {
    if (!completing) return;
    const refNo = transferRefNo.trim();
    if (!refNo || refNo.length > 100) {
      setError('يرجى إدخال رقم مرجع التحويل البنكي (1 إلى 100 حرف).');
      return;
    }
    if (!proofFile) {
      setError('يرجى إرفاق صورة إثبات التحويل البنكي (تُرفع إلى Cloudflare R2).');
      return;
    }
    if (!r2WorkerUrl.trim()) {
      setError('يرجى ضبط رابط Cloudflare R2 Worker من إعدادات V3.1 أولاً.');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(completing.id);
    setError('');
    setNotice('');
    try {
      const uploaded = await uploadProofToR2({
        workerBaseUrl: r2WorkerUrl,
        folder: 'refund',
        docId: completing.id,
        file: proofFile,
      });
      const batch = writeBatch(fb.db);
      batch.update(doc(fb.db, 'refund_requests', completing.id), {
        status: 'completed',
        transferRefNo: refNo,
        transferProofUrl: uploaded.url,
        completedBy: profile.uid,
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(fb.db, 'orders', completing.orderId), {
        refundStatus: 'completed',
        refundedAt: serverTimestamp(),
        refundedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeSecurityLog(fb.db, {
        type: 'bank_refund_completed',
        actorUid: profile.uid,
        uid: completing.userId,
        details: {
          orderId: completing.orderId,
          orderNo: completing.orderNo,
          refundRefNo: completing.refundRefNo,
          transferRefNo: refNo,
          amountSar: completing.amountSar,
        },
      });
      setNotice(`تم تنفيذ وإغلاق الاسترداد البنكي ${completing.refundRefNo} بنجاح.`);
      setCompleting(null);
      setTransferRefNo('');
      setProofFile(null);
      await loadRequests(true);
    } catch (err) {
      setError(`تعذر إتمام التحويل البنكي: ${String(err)}`);
    } finally {
      setBusyId('');
    }
  };

  // Admin cancels a verifying order and atomically rejects all pending receipts in the same WriteBatch.
  const handleAdminCancelVerifyingOrder = async () => {
    if (!profile.isAdmin) return;
    const oid = manualCancelOrderId.trim();
    if (!oid) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId('manual_cancel');
    setError('');
    setNotice('');
    try {
      const orderRef = doc(fb.db, 'orders', oid);
      const orderSnap = await getDoc(orderRef);
      if (!orderSnap.exists()) throw new Error('الطلب غير موجود');
      const data = orderSnap.data() as Record<string, unknown>;
      const pendingSnap = await getDocs(
        query(collection(orderRef, 'receipts'), where('status', '==', 'pending'), limit(50)),
      );
      const remainingLocal = Number(data.remainingLocal ?? 0);
      const batch = writeBatch(fb.db);
      for (const rDoc of pendingSnap.docs) {
        batch.update(rDoc.ref, {
          status: 'rejected',
          rejectReason: 'تم إلغاء الطلب إدارياً',
          reviewedBy: profile.uid,
          reviewedAt: serverTimestamp(),
        });
      }
      batch.update(orderRef, {
        status: 'cancelled',
        cancelledAt: serverTimestamp(),
        cancelledBy: profile.uid,
        cancellationChannel: 'admin',
        cancellationReason: 'admin_cancel',
        cancellationReasonNote: manualCancelReason.trim() || 'إلغاء إداري',
        remainingLocal: 0,
        cancelledRemainingLocal: remainingLocal,
        refundStatus: Number(data.paidTotalLocal ?? 0) > 0 ? 'pending_bank' : 'none',
        refundMethod: Number(data.paidTotalLocal ?? 0) > 0 ? 'bank' : 'none',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeSecurityLog(fb.db, {
        type: 'order_cancelled',
        actorUid: profile.uid,
        uid: String(data.userId ?? ''),
        details: {
          orderId: oid,
          orderNo: String(data.orderNo ?? oid),
          rejectedReceipts: pendingSnap.docs.length,
          cancelledRemainingLocal: remainingLocal,
          channel: 'admin',
        },
      });
      setNotice(`تم إلغاء الطلب ${oid} ورفض ${pendingSnap.docs.length} إيصال معلّق ذرياً.`);
      setManualCancelOrderId('');
      await loadCancelled(true);
    } catch (err) {
      setError(`تعذر إلغاء الطلب: ${String(err)}`);
    } finally {
      setBusyId('');
    }
  };

  if (!profile.isAdmin && !profile.isAccountant) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-bold text-rose-800">
        هذه الشاشة مخصّصة للمدير والمحاسب فقط — البيانات البنكية معزولة عن باقي الأدوار.
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-violet-600" />
            الاستردادات البنكية والطلبات الملغية
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            البيانات البنكية معزولة داخل refund_requests ولا تُخزّن داخل مستند الطلب أو سجلات الأمان.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (tab === 'requests' ? void loadRequests(true) : void loadCancelled(true))}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('requests')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'requests'
              ? 'bg-violet-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          الاستردادات البنكية
        </button>
        <button
          type="button"
          onClick={() => setTab('cancelled')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            tab === 'cancelled'
              ? 'bg-violet-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          الطلبات الملغية
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {tab === 'requests' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(['pending_bank', 'ready_to_transfer', 'completed', 'rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {REFUND_STATUS_LABELS[st]}
              </button>
            ))}
          </div>

          {loading && requests.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              جارٍ التحميل...
            </div>
          ) : requests.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              لا توجد طلبات استرداد بنكي في هذه الحالة.
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-slate-900 dark:text-white">
                        {r.refundRefNo}
                      </span>
                      <span className="text-xs text-slate-500">طلب: {r.orderNo}</span>
                    </div>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                        REFUND_STATUS_BADGES[r.status] || REFUND_STATUS_BADGES.none
                      }`}
                    >
                      {REFUND_STATUS_LABELS[r.status] || r.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <div>
                      المبلغ: <strong>{formatNumber(r.amountSar, 2)} ر.س</strong> (
                      {formatNumber(r.amountLocal, 2)} {currencyLabel(r.currency)})
                    </div>
                    <div>البنك / المحفظة: <strong>{r.bankOrWalletName}</strong></div>
                    <div>رقم الحساب: <strong dir="ltr">{r.payoutAccountNumber}</strong></div>
                    <div>اسم صاحب الحساب: <strong>{r.payoutAccountHolder}</strong></div>
                    {r.transferRefNo && (
                      <div>مرجع التحويل: <strong>{r.transferRefNo}</strong></div>
                    )}
                    {r.rejectionReason && (
                      <div className="text-rose-600 font-bold">سبب الرفض: {r.rejectionReason}</div>
                    )}
                    <div className="text-slate-500">آخر تحديث: {formatTimestampAr(r.updatedAt)}</div>
                  </div>

                  {r.transferProofUrl && (
                    <a
                      href={r.transferProofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block text-xs font-bold text-violet-600 underline"
                    >
                      عرض صورة إثبات التحويل (R2)
                    </a>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2">
                    {profile.isAdmin && r.status === 'pending_bank' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void handleAdminApprove(r)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          اعتماد للتحويل
                        </button>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => {
                            setRejecting(r);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رفض
                        </button>
                      </>
                    )}
                    {profile.isAccountant && r.status === 'ready_to_transfer' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => {
                            setCompleting(r);
                            setTransferRefNo('');
                            setProofFile(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-violet-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          تنفيذ وإرفاق إثبات التحويل
                        </button>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => {
                            setRejecting(r);
                            setRejectReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-rose-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رفض
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {reqHasMore && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => void loadRequests(false)}
                    disabled={loading}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-1.5 text-xs font-bold"
                  >
                    تحميل المزيد
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {profile.isAdmin && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div className="text-xs font-black flex items-center gap-1.5">
                <Ban className="h-4 w-4 text-rose-600" />
                إلغاء إداري لطلب قيد التحقق (verifying) مع رفض جميع الإيصالات المعلّقة ذرياً
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  value={manualCancelOrderId}
                  onChange={(e) => setManualCancelOrderId(e.target.value)}
                  placeholder="معرّف الطلب (orderId)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                />
                <input
                  value={manualCancelReason}
                  onChange={(e) => setManualCancelReason(e.target.value)}
                  placeholder="سبب الإلغاء الإداري"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!manualCancelOrderId.trim() || busyId === 'manual_cancel'}
                  onClick={() => void handleAdminCancelVerifyingOrder()}
                  className="rounded-xl bg-rose-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  تأكيد الإلغاء الإداري
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {(['all', 'pending_bank', 'ready_to_transfer', 'completed', 'rejected', 'none'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setCancelRefundFilter(st)}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-bold border ${
                  cancelRefundFilter === st
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {st === 'all' ? 'الكل' : REFUND_STATUS_LABELS[st]}
              </button>
            ))}
          </div>

          {cancelledOrders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              لا توجد طلبات ملغية مطابقة للتصفية.
            </div>
          ) : (
            <div className="space-y-2">
              {cancelledOrders.map((o) => (
                <div
                  key={o.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black">{o.orderNo}</span>
                      <span className="text-slate-500">({CANCELLATION_CHANNEL_LABELS[o.cancellationChannel] || o.cancellationChannel || '—'})</span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-200">
                      الإجمالي: <strong>{formatNumber(o.totalLocal, 2)} {currencyLabel(o.currency)}</strong> · المدفوع: <strong>{formatNumber(o.paidTotalLocal, 2)} {currencyLabel(o.currency)}</strong>
                      {o.cancelledRemainingLocal > 0.01 && (
                        <> · متبقٍ مُلغى: <strong>{formatNumber(o.cancelledRemainingLocal, 2)} {currencyLabel(o.currency)}</strong></>
                      )}
                    </div>
                    <div className="text-slate-500">
                      الطريقة: {o.refundMethod} {o.refundRefNo ? `· مرجع: ${o.refundRefNo}` : ''} · أُلغي في: {formatTimestampAr(o.cancelledAt)}
                    </div>
                  </div>
                  <span
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      REFUND_STATUS_BADGES[o.refundStatus] || REFUND_STATUS_BADGES.none
                    }`}
                  >
                    {REFUND_STATUS_LABELS[o.refundStatus] || o.refundStatus}
                  </span>
                </div>
              ))}
              {canHasMore && (
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => void loadCancelled(false)}
                    disabled={loading}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-1.5 text-xs font-bold"
                  >
                    تحميل المزيد
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Complete transfer */}
      {completing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-black">إتمام التحويل البنكي — {completing.refundRefNo}</h2>
            <p className="text-xs text-slate-500">
              المبلغ: {formatNumber(completing.amountSar, 2)} ر.س — إلى {completing.bankOrWalletName} ({completing.payoutAccountNumber})
            </p>
            <input
              value={transferRefNo}
              onChange={(e) => setTransferRefNo(e.target.value)}
              placeholder="رقم مرجع التحويل البنكي"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setProofFile(e.target.files?.[0] || null)}
              className="w-full text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompleting(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyId === completing.id}
                onClick={() => void handleCompleteConfirm()}
                className="rounded-xl bg-emerald-600 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-60"
              >
                تأكيد التحويل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reject */}
      {rejecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-black">رفض الاسترداد — {rejecting.refundRefNo}</h2>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="سبب الرفض (5 أحرف على الأقل ليتمكن العميل من تصحيح بيانات الحساب)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejecting(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyId === rejecting.id}
                onClick={() => void handleRejectConfirm()}
                className="rounded-xl bg-rose-600 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-60"
              >
                تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
