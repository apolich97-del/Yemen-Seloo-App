import React, { useCallback, useEffect, useState } from 'react';
import {
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { CheckCircle2, XCircle, RefreshCw, CreditCard, ExternalLink } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  formatNumber,
  formatTimestampAr,
  isSafeProofImageUrl,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface PendingReceiptRow {
  id: string;
  path: string;
  orderId: string;
  receiptNo: string;
  orderNo: string;
  senderName: string;
  customerId: string;
  amountLocal: number;
  currency: string;
  refNo: string;
  proofUrl: string;
  note: string;
  createdAt?: unknown;
}

interface ReceiptsApprovalScreenProps {
  profile: VerifiedStaffProfile;
  onOpenDebts?: () => void;
}

export const ReceiptsApprovalScreen: React.FC<ReceiptsApprovalScreenProps> = ({
  profile,
  onOpenDebts,
}) => {
  const [rows, setRows] = useState<PendingReceiptRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setError('');
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collectionGroup(fb.db, 'receipts'),
            where('status', '==', 'pending'),
            orderBy('createdAt', 'desc'),
            limit(50),
          ),
        );
      } catch {
        // Fallback while composite COLLECTION_GROUP index is still building
        snap = await getDocs(
          query(
            collectionGroup(fb.db, 'receipts'),
            where('status', '==', 'pending'),
            limit(50),
          ),
        );
      }

      const rawRows: PendingReceiptRow[] = snap.docs.map((d) => {
        const m = d.data() as Record<string, unknown>;
        const parentOrderId = d.ref.parent.parent?.id ?? String(m.orderId ?? '');
        return {
          id: d.id,
          path: d.ref.path,
          orderId: String(m.orderId ?? parentOrderId),
          receiptNo: String(m.receiptNo ?? d.id),
          orderNo: String(m.orderNo ?? parentOrderId),
          senderName: String(m.senderName ?? 'غير محدد'),
          customerId: String(m.customerId ?? ''),
          amountLocal: Number(m.amountLocal ?? 0),
          currency: String(m.currency ?? '').trim().toUpperCase(),
          refNo: String(m.refNo ?? ''),
          proofUrl: String(m.proofUrl ?? ''),
          note: String(m.note ?? ''),
          createdAt: m.createdAt,
        };
      });
      const missingCurrencyIds = Array.from(
        new Set(rawRows.filter((r) => !r.currency && r.orderId).map((r) => r.orderId)),
      );
      const orderCurrencyMap = new Map<string, string>();
      await Promise.all(
        missingCurrencyIds.map(async (oid) => {
          try {
            const oSnap = await getDoc(doc(fb.db, 'orders', oid));
            if (oSnap.exists()) {
              const cur = String(oSnap.data()?.currency ?? '').trim().toUpperCase();
              if (cur) orderCurrencyMap.set(oid, cur);
            }
          } catch {
            // ignore unreadable parent order
          }
        }),
      );
      const mapped = rawRows.map((r) => ({
        ...r,
        currency: r.currency || orderCurrencyMap.get(r.orderId) || 'غير محددة',
      }));
      setRows(mapped);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل إيصالات السداد المعلقة');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const handleApprove = async (r: PendingReceiptRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    if (!r.orderId) {
      setError('معرف الطلب مفقود في هذا الإيصال.');
      return;
    }
    setBusyId(r.id);
    setError('');
    setMessage('');
    try {
      const orderRef = doc(fb.db, 'orders', r.orderId);
      const receiptRef = doc(fb.db, 'orders', r.orderId, 'receipts', r.id);
      let completedUserUid = '';
      let completedSar = 0;
      let nextOrderStatus = '';

      await runTransaction(fb.db, async (tx) => {
        const orderSnap = await tx.get(orderRef);
        const recSnap = await tx.get(receiptRef);
        if (!orderSnap.exists()) throw new Error('الطلب غير موجود');
        if (!recSnap.exists()) throw new Error('الإيصال غير موجود');
        const recData = recSnap.data() as Record<string, unknown>;
        if (String(recData.status ?? '') !== 'pending') {
          throw new Error('تمت مراجعة هذا الإيصال مسبقاً');
        }

        const data = orderSnap.data() as Record<string, unknown>;
        const totalLocal = Number(data.totalLocal ?? 0);
        const paidBefore = Number(data.paidTotalLocal ?? 0);
        const upfrontDueLocal = Number(data.upfrontDueLocal ?? 0);
        const totalSar = Number(data.totalSar ?? 0);
        const currentStatus = String(data.status ?? '');
        const orderUserId = String(data.userId ?? '').trim();
        const isExternalCustomer = !orderUserId || orderUserId.startsWith('external_');
        const userRef = !isExternalCustomer ? doc(fb.db, 'users', orderUserId) : null;
        const userSnap = userRef ? await tx.get(userRef) : null;

        const paidAfter = Math.round((paidBefore + r.amountLocal) * 100) / 100;
        const remainingRaw = totalLocal - paidAfter;
        const remainingAfter = Math.max(0, Math.round(remainingRaw * 100) / 100);
        const payment = { ...(typeof data.payment === 'object' && data.payment ? data.payment : {}) } as Record<string, unknown>;
        if (remainingRaw < 0) {
          payment.creditLocal = Math.round(((Number(payment.creditLocal ?? 0)) - remainingRaw) * 100) / 100;
        }
        const meetsUpfrontOrFull =
          remainingAfter <= 0.5 ||
          upfrontDueLocal <= 0 ||
          paidAfter >= upfrontDueLocal - 0.5;
        const shouldCreditUserStats =
          !isExternalCustomer &&
          userRef !== null &&
          Boolean(userSnap?.exists()) &&
          remainingAfter <= 0.5 &&
          totalSar > 0 &&
          data.totalPurchasedCounted !== true;

        const orderUpdate: Record<string, unknown> = {
          paidTotalLocal: paidAfter,
          remainingLocal: remainingAfter,
          payment,
          updatedAt: serverTimestamp(),
        };
        if (
          meetsUpfrontOrFull &&
          (currentStatus === 'unpaid' || currentStatus === 'verifying')
        ) {
          orderUpdate.status = 'processing';
          nextOrderStatus = 'processing';
          if (!data.confirmedAt) {
            orderUpdate.confirmedAt = serverTimestamp();
            orderUpdate.canCancelUntil = Timestamp.fromDate(
              new Date(Date.now() + 24 * 60 * 60 * 1000),
            );
          }
        }
        if (shouldCreditUserStats) {
          orderUpdate.totalPurchasedCounted = true;
        }
        tx.update(orderRef, orderUpdate);

        tx.update(receiptRef, {
          status: 'approved',
          remainingAfterLocal: remainingAfter,
          reviewedAt: serverTimestamp(),
          reviewedBy: profile.email || profile.uid,
        });

        if (shouldCreditUserStats && userRef) {
          completedUserUid = orderUserId;
          completedSar = totalSar;
          tx.update(userRef, {
            hasPaidOrder: true,
            totalPurchasedSar: increment(totalSar),
            updatedAt: serverTimestamp(),
          });
        }
      });

      await writeSecurityLog(fb.db, {
        type: 'receipt_approved',
        actorUid: profile.uid,
        uid: completedUserUid || r.customerId || undefined,
        details: {
          orderId: r.orderId,
          orderNo: r.orderNo,
          receiptId: r.id,
          receiptNo: r.receiptNo,
          amountLocal: r.amountLocal,
          ...(nextOrderStatus ? { nextOrderStatus } : {}),
          ...(completedSar > 0 ? { totalPurchasedSarAdded: completedSar } : {}),
        },
      });

      setRows((prev) => prev.filter((item) => item.id !== r.id));
      setMessage(
        `تم اعتماد الإيصال ${r.receiptNo} (${formatNumber(r.amountLocal)} ${r.currency})${
          nextOrderStatus ? ' وتحويل الطلب إلى processing' : ''
        }.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر اعتماد الإيصال');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (r: PendingReceiptRow) => {
    const reason = rejectReason.trim();
    if (!reason) {
      setError('أدخل سبب الرفض أولاً.');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(r.id);
    setError('');
    try {
      await updateDoc(doc(fb.db, 'orders', r.orderId, 'receipts', r.id), {
        status: 'rejected',
        rejectReason: reason,
        reviewedAt: serverTimestamp(),
        reviewedBy: profile.email || profile.uid,
      });
      await writeSecurityLog(fb.db, {
        type: 'receipt_rejected',
        actorUid: profile.uid,
        uid: r.customerId || undefined,
        details: {
          orderId: r.orderId,
          receiptId: r.id,
          receiptNo: r.receiptNo,
          rejectReason: reason,
        },
      });
      setRows((prev) => prev.filter((item) => item.id !== r.id));
      setRejectingId(null);
      setRejectReason('');
      setMessage(`تم رفض الإيصال ${r.receiptNo}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر رفض الإيصال');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">اعتماد إيصالات السداد</h1>
          <p className="text-xs text-slate-500">
            من المجموعة الفرعية الفعلية <code className="font-mono">collectionGroup(&apos;receipts&apos;)</code> بحالة <code className="font-mono">pending</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenDebts && (
            <button
              type="button"
              onClick={onOpenDebts}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 px-3 py-2 text-xs font-bold"
            >
              <CreditCard className="h-3.5 w-3.5" />
              ذمم العملاء
            </button>
          )}
          <button
            type="button"
            onClick={loadPending}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            تحديث
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">جارٍ تحميل الإيصالات المعلقة...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد إيصالات سداد بانتظار المراجعة.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((r) => {
            const safeImg = isSafeProofImageUrl(r.proofUrl);
            const isRejecting = rejectingId === r.id;
            return (
              <div
                key={r.path}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-sm font-black">
                      إيصال {r.receiptNo}
                    </div>
                    <div className="text-xs text-slate-500">
                      طلب: <b className="font-mono">{r.orderNo}</b> · المرسل: <b>{r.senderName}</b>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      المرجع: <code className="font-mono">{r.refNo || '—'}</code> · {formatTimestampAr(r.createdAt)}
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-base font-black text-emerald-700 dark:text-emerald-400">
                      {formatNumber(r.amountLocal)} {r.currency}
                    </div>
                  </div>
                </div>

                {safeImg && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(r.proofUrl)}
                      className="block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <img
                        src={r.proofUrl}
                        alt={`إيصال ${r.receiptNo}`}
                        className="w-full h-40 object-contain"
                      />
                    </button>
                    {/^https?:\/\//i.test(r.proofUrl) && (
                      <a
                        href={r.proofUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 dark:text-violet-300"
                      >
                        <ExternalLink className="h-3 w-3" />
                        فتح الصورة الأصلية
                      </a>
                    )}
                  </div>
                )}

                {r.note && (
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2 text-[11px] text-slate-600 dark:text-slate-300">
                    ملاحظة: {r.note}
                  </div>
                )}

                {isRejecting ? (
                  <div className="space-y-2">
                    <input
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="اكتب سبب الرفض (إلزامي)"
                      className="w-full rounded-xl border border-rose-300 bg-transparent px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => handleReject(r)}
                        className="flex-1 rounded-xl bg-rose-600 text-white py-2 text-xs font-black disabled:opacity-50"
                      >
                        تأكيد الرفض
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingId(null);
                          setRejectReason('');
                        }}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleApprove(r)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-black disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      اعتماد
                    </button>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => {
                        setRejectingId(r.id);
                        setRejectReason('');
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 px-4 py-2 text-xs font-bold disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      رفض
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {previewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <img
            src={previewUrl}
            alt="معاينة الإيصال"
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain bg-white"
          />
        </div>
      )}
    </div>
  );
};
