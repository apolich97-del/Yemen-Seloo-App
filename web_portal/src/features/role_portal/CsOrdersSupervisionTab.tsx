import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Edit3,
  Eye,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  addDoc,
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
  type DocumentReference,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  CANCELLATION_CHANNEL_LABELS,
  CORRECTION_STATUS_LABELS,
  formatNumber,
  formatTimestampAr,
  resolveAuthWorkerUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';
import type { SimpleCsStaff } from './CsWarningsDirectivesTabs';

interface EditableItem {
  sku: string;
  title: string;
  qty: number;
  unitPriceSar: number;
}

interface SupervisedOrder {
  id: string;
  orderNo: string;
  userId: string;
  refundStatus: string;
  publicTrackingToken: string;
  customerName: string;
  customerPhone: string;
  status: string;
  currency: string;
  exchangeRate: number;
  totalSar: number;
  totalLocal: number;
  paidTotalLocal: number;
  walletUsedSar: number;
  remainingLocal: number;
  hasPaymentProof: boolean;
  isHistorical: boolean;
  manualTotalLocalOverride: number | null;
  buyingBatchId: string;
  editLockVersion: number;
  correctionStatus: string;
  correctionAssignedToName: string;
  cancellationChannel: string;
  items: EditableItem[];
  proposedItems: EditableItem[];
  deliveryLocal: number;
  serviceFeeSar: number;
  createdAt?: unknown;
}

const EDITABLE_STATUSES = new Set(['unpaid', 'pending_payment', 'pending_review']);

function parseItems(raw: unknown): EditableItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((it) => {
    const m = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    return {
      sku: String(m.sku ?? m.goodsSn ?? m.productId ?? ''),
      title: String(m.title ?? m.name ?? ''),
      qty: Math.max(1, Number(m.qty ?? m.quantity ?? 1) || 1),
      unitPriceSar: Math.max(0, Number(m.unitPriceSar ?? m.sourcePrice ?? m.priceSar ?? 0) || 0),
    };
  });
}

export const CsOrdersSupervisionTab: React.FC<{
  profile: VerifiedStaffProfile;
  staff: SimpleCsStaff[];
  onEnsureStaff: () => void;
  onOpenJourney: (orderId: string) => void;
}> = ({ profile, staff, onEnsureStaff, onOpenJourney }) => {
  const [orders, setOrders] = useState<SupervisedOrder[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  // Modals
  const [deleteTarget, setDeleteTarget] = useState<SupervisedOrder | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [hardDeleteTarget, setHardDeleteTarget] = useState<SupervisedOrder | null>(null);
  const [hardDeleteReason, setHardDeleteReason] = useState('');

  // المدير الأعلى فقط (admin / owner / manager) — محجوب تماماً عن cs_manager والمحاسب وغيرهما
  const isTopAdmin =
    profile.isAdmin &&
    profile.roles.some((r) => r === 'admin' || r === 'owner' || r === 'manager');
  const [assignTarget, setAssignTarget] = useState<SupervisedOrder | null>(null);
  const [assignUid, setAssignUid] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [editTarget, setEditTarget] = useState<SupervisedOrder | null>(null);
  const [editItems, setEditItems] = useState<EditableItem[]>([]);
  const [editReason, setEditReason] = useState('');

  const assignableCs = useMemo(
    () =>
      staff.filter(
        (s) =>
          (s.role === 'cs' || s.role === 'support') && s.isActive && !s.isTemporarilySuspended,
      ),
    [staff],
  );

  const loadOrders = useCallback(
    async (reset = true) => {
      const fb = getSparkFirebase();
      if (!fb) return;
      setLoading(true);
      setErr('');
      try {
        const constraints = [];
        if (statusFilter !== 'all') {
          constraints.push(where('status', '==', statusFilter));
        }
        constraints.push(orderBy('createdAt', 'desc'));
        if (!reset && lastDoc) {
          constraints.push(startAfter(lastDoc));
        }
        constraints.push(limit(25));

        const snap = await getDocs(query(collection(fb.db, 'orders'), ...constraints));
        const mapped: SupervisedOrder[] = snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            orderNo: String(m.orderNo ?? d.id),
            userId: String(m.userId ?? ''),
            refundStatus: String(m.refundStatus ?? 'none'),
            publicTrackingToken: String(m.publicTrackingToken ?? ''),
            customerName: String(m.customerName ?? ''),
            customerPhone: String(m.customerPhone ?? m.phone ?? ''),
            status: String(m.status ?? 'unpaid'),
            currency: String(m.currency ?? 'north'),
            exchangeRate: Number(m.exchangeRate ?? 1) || 1,
            totalSar: Number(m.totalSar ?? 0) || 0,
            totalLocal: Number(m.totalLocal ?? 0) || 0,
            paidTotalLocal: Number(m.paidTotalLocal ?? 0) || 0,
            walletUsedSar: Number(m.walletUsedSar ?? 0) || 0,
            remainingLocal: Number(m.remainingLocal ?? 0) || 0,
            hasPaymentProof: m.hasPaymentProof === true,
            isHistorical: m.isHistorical === true,
            manualTotalLocalOverride:
              m.manualTotalLocalOverride === null || m.manualTotalLocalOverride === undefined
                ? null
                : Number(m.manualTotalLocalOverride),
            buyingBatchId: String(m.buyingBatchId ?? ''),
            editLockVersion: Number(m.editLockVersion ?? 0) || 0,
            correctionStatus: String(m.correctionStatus ?? 'none'),
            correctionAssignedToName: String(m.correctionAssignedToName ?? ''),
            cancellationChannel: String(m.cancellationChannel ?? ''),
            items: parseItems(m.items),
            proposedItems: parseItems(m.proposedItems),
            deliveryLocal: Number(m.deliveryLocal ?? 0) || 0,
            serviceFeeSar: Number(m.serviceFeeSar ?? 0) || 0,
            createdAt: m.createdAt,
          };
        });
        setOrders((prev) => (reset ? mapped : [...prev, ...mapped]));
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(snap.docs.length === 25);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'تعذر تحميل الطلبات');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, lastDoc],
  );

  useEffect(() => {
    onEnsureStaff();
    void loadOrders(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const canModifyOrder = (o: SupervisedOrder) =>
    EDITABLE_STATUSES.has(o.status) &&
    o.paidTotalLocal === 0 &&
    o.walletUsedSar === 0 &&
    !o.hasPaymentProof &&
    !o.isHistorical &&
    !o.buyingBatchId;

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q),
    );
  }, [orders, searchText]);

  const callWorker = async (path: string, body: Record<string, unknown>) => {
    const fb = getSparkFirebase();
    const user = fb?.auth.currentUser;
    if (!fb || !user) throw new Error('يرجى تسجيل الدخول أولاً');
    const idToken = await user.getIdToken();
    const workerUrl = await resolveAuthWorkerUrl(fb.db);
    const res = await fetch(`${workerUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idToken, ...body }),
    });
    const payload = (await res.json().catch(() => ({}))) as { error?: string; amountSar?: number };
    if (!res.ok) throw new Error(payload.error || 'فشل تنفيذ العملية');
    return payload;
  };

  const handleManagerHardDelete = async (refundFirst: boolean) => {
    if (!hardDeleteTarget || !isTopAdmin) return;
    const fb = getSparkFirebase();
    const user = fb?.auth.currentUser;
    if (!fb || !user) {
      setErr('يرجى تسجيل الدخول أولاً');
      return;
    }
    const target = hardDeleteTarget;
    const reason = hardDeleteReason.trim();
    setBusyKey(target.id);
    setErr('');
    setMsg('');
    try {
      const orderRef = doc(fb.db, 'orders', target.id);
      const snap = await getDoc(orderRef);
      const snapshotData: Record<string, unknown> = snap.exists()
        ? { ...(snap.data() as Record<string, unknown>) }
        : { orderNo: target.orderNo, totalSar: target.totalSar };

      const paidTotalLocal = Number(snapshotData.paidTotalLocal ?? target.paidTotalLocal) || 0;
      const walletUsedSar = Number(snapshotData.walletUsedSar ?? target.walletUsedSar) || 0;
      const isPaidOrder = paidTotalLocal > 0.009 || walletUsedSar > 0.009;

      let refundedFirst = false;
      let refundedAmountSar = 0;
      if (refundFirst && paidTotalLocal > 0.009) {
        const wRes = await callWorker('/wallet-refund', { orderId: target.id });
        refundedFirst = true;
        refundedAmountSar = Number(wRes?.amountSar ?? 0) || 0;
      }

      const orderNo = String(snapshotData.orderNo ?? target.orderNo);
      snapshotData.orderNo = orderNo;
      snapshotData.deletedPaidTotalLocal = paidTotalLocal;
      snapshotData.deletedWalletUsedSar = walletUsedSar;
      snapshotData.refundedToWalletBeforeDelete = refundedFirst;
      snapshotData.refundedAmountSarBeforeDelete = refundedAmountSar;

      const summary = isPaidOrder
        ? `حذف طلب مدفوع ${orderNo} (مدفوع: ${paidTotalLocal.toFixed(2)}، محفظة: ${walletUsedSar.toFixed(2)} ر.س${refundedFirst ? ' — بعد الاسترداد للمحفظة' : ' — حذف مباشر'})`
        : `حذف الطلب ${orderNo} (بقيمة ${target.totalSar.toFixed(2)} ر.س)`;

      await addDoc(collection(fb.db, 'deleted_records'), {
        collection: 'orders',
        docId: target.id,
        summary,
        reason,
        snapshot: snapshotData,
        deletedByUid: profile.uid,
        deletedByEmail: profile.email,
        deletedAt: serverTimestamp(),
      });

      await addDoc(collection(fb.db, 'audit_logs'), {
        action: 'delete',
        collection: 'orders',
        docId: target.id,
        summary,
        meta: { reason, isPaidOrder, refundedFirst, refundedAmountSar },
        byUid: profile.uid,
        byEmail: profile.email,
        at: serverTimestamp(),
      });

      if (isPaidOrder) {
        await addDoc(collection(fb.db, 'security_logs'), {
          type: 'paid_order_deleted_by_manager',
          actorUid: profile.uid,
          actorEmail: profile.email,
          orderId: target.id,
          orderNo,
          customerUid: String(snapshotData.userId ?? target.userId ?? ''),
          paidTotalLocal,
          walletUsedSar,
          currency: String(snapshotData.currency ?? target.currency ?? 'north'),
          refundedFirst,
          refundedAmountSar,
          reason,
          createdAt: serverTimestamp(),
        });
      }

      const refsToDelete: DocumentReference[] = [];
      for (const sub of ['receipts', 'events', 'messages'] as const) {
        const subSnap = await getDocs(collection(fb.db, 'orders', target.id, sub));
        subSnap.forEach((d) => refsToDelete.push(d.ref));
      }
      const trackingToken = String(snapshotData.publicTrackingToken ?? target.publicTrackingToken ?? '').trim();
      if (trackingToken) {
        refsToDelete.push(doc(fb.db, 'public_tracking', trackingToken));
      }
      refsToDelete.push(orderRef);

      const chunkSize = 400;
      for (let i = 0; i < refsToDelete.length; i += chunkSize) {
        const batch = writeBatch(fb.db);
        for (const r of refsToDelete.slice(i, i + chunkSize)) {
          batch.delete(r);
        }
        await batch.commit();
      }

      setMsg(
        refundedFirst
          ? `تم استرداد المبلغ لمحفظة العميل ثم أرشفة وحذف الطلب ${orderNo} نهائياً.`
          : `تم أرشفة وحذف الطلب ${orderNo} نهائياً مع الاحتفاظ بسجلات الأرشيف.`,
      );
      setHardDeleteTarget(null);
      setHardDeleteReason('');
      await loadOrders(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر الحذف النهائي للطلب');
    } finally {
      setBusyKey('');
    }
  };

  const handleSoftDelete = async () => {
    if (!deleteTarget) return;
    setBusyKey(deleteTarget.id);
    setErr('');
    setMsg('');
    try {
      await callWorker('/cs-manager/soft-delete-order', {
        orderId: deleteTarget.id,
        deletionReason: deleteReason.trim(),
      });
      setMsg(`تم الحذف الناعم (الإلغاء) للطلب ${deleteTarget.orderNo} وسيظهر في قائمة الملغية.`);
      setDeleteTarget(null);
      setDeleteReason('');
      await loadOrders(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر الحذف الناعم');
    } finally {
      setBusyKey('');
    }
  };

  const handleAssign = async () => {
    if (!assignTarget) return;
    setBusyKey(assignTarget.id);
    setErr('');
    setMsg('');
    try {
      await callWorker('/cs-manager/assign-order-correction', {
        orderId: assignTarget.id,
        targetUid: assignUid,
        note: assignNote.trim(),
      });
      setMsg(assignUid ? 'تم إسناد مهمة التصحيح للموظف.' : 'تم إلغاء إسناد التصحيح.');
      setAssignTarget(null);
      setAssignUid('');
      setAssignNote('');
      await loadOrders(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إسناد التصحيح');
    } finally {
      setBusyKey('');
    }
  };

  const openEditModal = (o: SupervisedOrder) => {
    setEditTarget(o);
    setEditItems(o.proposedItems.length > 0 ? o.proposedItems.map((i) => ({ ...i })) : o.items.map((i) => ({ ...i })));
    setEditReason('');
  };

  const previewSubtotalSar = useMemo(
    () => editItems.reduce((sum, i) => sum + i.unitPriceSar * i.qty, 0),
    [editItems],
  );

  const handleEditItems = async () => {
    if (!editTarget) return;
    setBusyKey(editTarget.id);
    setErr('');
    setMsg('');
    try {
      await callWorker('/cs-manager/edit-order-items', {
        orderId: editTarget.id,
        newItems: editItems,
        expectedEditLockVersion: editTarget.editLockVersion,
        reason: editReason.trim(),
      });
      setMsg(`تم تعديل أصناف الطلب ${editTarget.orderNo} وإعادة التسعير خادمياً بنجاح.`);
      setEditTarget(null);
      setEditReason('');
      await loadOrders(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تعديل الأصناف');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-4">
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="بحث برقم الطلب / الهاتف / الاسم"
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">جميع الحالات</option>
            <option value="unpaid">غير مدفوع</option>
            <option value="pending_payment">بانتظار الدفع</option>
            <option value="pending_review">بانتظار المراجعة</option>
            <option value="verifying">قيد التحقق</option>
            <option value="processing">قيد المعالجة</option>
            <option value="cancelled">ملغي</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          لا توجد طلبات مطابقة.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => {
            const eligible = canModifyOrder(o);
            return (
              <div
                key={o.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black">{o.orderNo}</span>
                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold">
                      {o.status}
                    </span>
                    {o.isHistorical && (
                      <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                        تاريخي
                      </span>
                    )}
                    {o.correctionStatus !== 'none' && (
                      <span className="rounded-lg bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                        التصحيح: {CORRECTION_STATUS_LABELS[o.correctionStatus] || o.correctionStatus}
                      </span>
                    )}
                    {o.cancellationChannel && (
                      <span className="rounded-lg bg-rose-100 text-rose-800 px-2 py-0.5 text-[10px] font-bold">
                        {CANCELLATION_CHANNEL_LABELS[o.cancellationChannel] || o.cancellationChannel}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500">{formatTimestampAr(o.createdAt)}</span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {o.customerName || 'عميل'} {o.customerPhone ? `(${o.customerPhone})` : ''} — الإجمالي:{' '}
                  <strong>{formatNumber(o.totalSar)} SAR</strong> /{' '}
                  <strong>{formatNumber(o.totalLocal, 0)} {o.currency.toUpperCase()}</strong> — المدفوع:{' '}
                  <strong>{formatNumber(o.paidTotalLocal, 0)}</strong>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenJourney(o.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 text-indigo-700 dark:text-indigo-200 px-3 py-1.5 text-xs font-bold"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    عرض رحلة الطلب
                  </button>
                  {eligible && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignTarget(o);
                          setAssignUid('');
                          setAssignNote('');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-sky-300 text-sky-700 px-3 py-1.5 text-xs font-bold"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        إسناد للتصحيح
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(o)}
                        disabled={o.manualTotalLocalOverride !== null && !profile.isAdmin}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 text-emerald-700 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        تعديل الأصناف وإعادة التسعير
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(o);
                          setDeleteReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-300 text-rose-700 px-3 py-1.5 text-xs font-bold"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف ناعم (إلغاء)
                      </button>
                    </>
                  )}
                  {isTopAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setHardDeleteTarget(o);
                        setHardDeleteReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-700 text-white px-3 py-1.5 text-xs font-bold hover:bg-rose-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف نهائي (للمدير فقط)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {hasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadOrders(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2 text-xs font-bold"
              >
                تحميل المزيد (25 طلباً)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Manager-Only Permanent Delete Modal (supports paid orders + optional wallet refund) */}
      {isTopAdmin && hardDeleteTarget && (() => {
        const isPaid = hardDeleteTarget.paidTotalLocal > 0.009 || hardDeleteTarget.walletUsedSar > 0.009;
        const canRefund =
          hardDeleteTarget.paidTotalLocal > 0.009 &&
          !hardDeleteTarget.userId.startsWith('external_') &&
          hardDeleteTarget.refundStatus !== 'completed' &&
          hardDeleteTarget.refundStatus !== 'ready_to_transfer';
        const isBusy = busyKey === hardDeleteTarget.id;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-black text-rose-700 dark:text-rose-400">
                {isPaid ? 'تحذير: حذف نهائي لطلب مدفوع (للمدير فقط)' : `حذف نهائي للطلب ${hardDeleteTarget.orderNo}`}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                سيُؤرشف الطلب <strong>{hardDeleteTarget.orderNo}</strong> في <code>deleted_records</code> و<code>audit_logs</code> مع حذف التتبع العام وجميع المستندات الفرعية، وبقاء رقم الطلب محجوزاً.
              </p>
              {isPaid && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3 text-xs text-rose-800 dark:text-rose-200 space-y-1">
                  <div className="font-bold">تنبيه مالي: هذا الطلب يحتوي على مبالغ مدفوعة وسيُسجّل في <code>security_logs</code>.</div>
                  {hardDeleteTarget.paidTotalLocal > 0.009 && (
                    <div>المدفوع المحلي: <strong>{formatNumber(hardDeleteTarget.paidTotalLocal, 2)}</strong> ({hardDeleteTarget.currency})</div>
                  )}
                  {hardDeleteTarget.walletUsedSar > 0.009 && (
                    <div>مستخدم من المحفظة: <strong>{formatNumber(hardDeleteTarget.walletUsedSar, 2)} ر.س</strong></div>
                  )}
                  {!canRefund && hardDeleteTarget.paidTotalLocal > 0.009 && (
                    <div className="text-[11px] opacity-80">الاسترداد التلقائي للمحفظة غير متاح (عميل خارجي أو استُرد مسبقاً).</div>
                  )}
                </div>
              )}
              <textarea
                rows={3}
                value={hardDeleteReason}
                onChange={(e) => setHardDeleteReason(e.target.value)}
                placeholder="سبب الحذف النهائي (اختياري)"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setHardDeleteTarget(null)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold"
                >
                  إلغاء
                </button>
                {isPaid && canRefund && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleManagerHardDelete(true)}
                    className="rounded-xl bg-amber-600 text-white px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                  >
                    استرداد لمحفظة العميل أولاً ثم الحذف
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleManagerHardDelete(false)}
                  className="rounded-xl bg-rose-700 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  {isPaid ? 'حذف مباشر مع الأرشفة' : 'تأكيد الحذف النهائي'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Soft Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-black">حذف ناعم للطلب {deleteTarget.orderNo}</h2>
            <p className="text-xs text-slate-500">
              سيتحول الطلب إلى ملغي بجهة «ملغي من إدارة خدمة العملاء» ويظهر في تبويب الملغية مع إشعار الإدارة.
            </p>
            <textarea
              rows={3}
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="سبب الحذف الناعم (5 إلى 500 حرف)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold">
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleteReason.trim().length < 5 || busyKey === deleteTarget.id}
                onClick={() => void handleSoftDelete()}
                className="rounded-xl bg-rose-700 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-50"
              >
                تأكيد الحذف الناعم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign Correction Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-black">إسناد تصحيح للطلب {assignTarget.orderNo}</h2>
            <select
              value={assignUid}
              onChange={(e) => setAssignUid(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            >
              <option value="">إلغاء الإسناد</option>
              {assignableCs.map((s) => (
                <option key={s.uid} value={s.uid}>
                  {s.fullName} ({s.role})
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={assignNote}
              onChange={(e) => setAssignNote(e.target.value)}
              placeholder="ملاحظة للموظف (اختياري)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssignTarget(null)} className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold">
                إغلاق
              </button>
              <button
                type="button"
                disabled={busyKey === assignTarget.id}
                onClick={() => void handleAssign()}
                className="rounded-xl bg-sky-700 text-white px-4 py-1.5 text-xs font-bold"
              >
                حفظ الإسناد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Order Items Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">تعديل أصناف الطلب {editTarget.orderNo}</h2>
              {editTarget.proposedItems.length > 0 && (
                <span className="rounded-lg bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[11px] font-bold">
                  تم تحميل مقترح الموظف للمعاينة
                </span>
              )}
            </div>
            <div className="space-y-2">
              {editItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    value={it.sku}
                    onChange={(e) => setEditItems((p) => p.map((x, i) => (i === idx ? { ...x, sku: e.target.value } : x)))}
                    placeholder="SKU"
                    className="col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  />
                  <input
                    value={it.title}
                    onChange={(e) => setEditItems((p) => p.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                    placeholder="الوصف"
                    className="col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={it.qty}
                    onChange={(e) => setEditItems((p) => p.map((x, i) => (i === idx ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))}
                    className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={it.unitPriceSar}
                    onChange={(e) => setEditItems((p) => p.map((x, i) => (i === idx ? { ...x, unitPriceSar: Math.max(0, Number(e.target.value) || 0) } : x)))}
                    className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setEditItems((p) => p.filter((_, i) => i !== idx))}
                    disabled={editItems.length <= 1}
                    className="col-span-1 text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4 mx-auto" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setEditItems((p) => [...p, { sku: '', title: '', qty: 1, unitPriceSar: 0 }])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة صنف
              </button>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs">
              معاينة مجموع الأصناف: <strong>{formatNumber(previewSubtotalSar)} SAR</strong> — (يتم إعادة الحساب النهائي للرسوم والتوصيل والخصم خادمياً بسعر الصرف المثبّت {editTarget.exchangeRate}).
            </div>
            <textarea
              rows={2}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="سبب التعديل وإعادة التسعير (5 إلى 500 حرف)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTarget(null)} className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold">
                إلغاء
              </button>
              <button
                type="button"
                disabled={editReason.trim().length < 5 || busyKey === editTarget.id}
                onClick={() => void handleEditItems()}
                className="rounded-xl bg-emerald-700 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-50"
              >
                اعتماد وتعديل خادمياً
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
