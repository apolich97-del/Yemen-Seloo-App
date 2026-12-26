import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import {
  Calculator,
  ChevronLeft,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { calculateOrderFinancials } from '../v3/financialCalculator';
import {
  formatNumber,
  formatTimestampAr,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface OrderFinancialRow {
  orderId: string;
  netSheinCostSar: number;
  shippingCostSar: number;
  exchangeRateAtOrder: number;
  exchangeRateAtPurchase: number;
  fxVarianceYer: number;
  codRevenueYer: number;
  driverCommissionYer: number;
  netProfitYer: number;
  isFinancialLocked: boolean;
  lockedByUid?: string;
  lockedAt?: unknown;
  unlockedByUid?: string;
  unlockedAt?: unknown;
  unlockReason?: string;
  updatedAt?: unknown;
}

type LockFilter = 'all' | 'unlocked' | 'locked';

const PAGE_SIZE = 25;

function mapFinancialDoc(id: string, d: Record<string, unknown>): OrderFinancialRow {
  return {
    orderId: String(d.orderId ?? id),
    netSheinCostSar: Number(d.netSheinCostSar ?? 0),
    shippingCostSar: Number(d.shippingCostSar ?? 0),
    exchangeRateAtOrder: Number(d.exchangeRateAtOrder ?? 0),
    exchangeRateAtPurchase: Number(d.exchangeRateAtPurchase ?? 0),
    fxVarianceYer: Number(d.fxVarianceYer ?? 0),
    codRevenueYer: Number(d.codRevenueYer ?? 0),
    driverCommissionYer: Number(d.driverCommissionYer ?? 0),
    netProfitYer: Number(d.netProfitYer ?? 0),
    isFinancialLocked: d.isFinancialLocked === true,
    lockedByUid: d.lockedByUid ? String(d.lockedByUid) : undefined,
    lockedAt: d.lockedAt,
    unlockedByUid: d.unlockedByUid ? String(d.unlockedByUid) : undefined,
    unlockedAt: d.unlockedAt,
    unlockReason: d.unlockReason ? String(d.unlockReason) : undefined,
    updatedAt: d.updatedAt,
  };
}

interface OrderProfitabilityScreenProps {
  profile: VerifiedStaffProfile;
}

interface EditFormState {
  isNew: boolean;
  orderId: string;
  netSheinCostSar: string;
  shippingCostSar: string;
  exchangeRateAtOrder: string;
  exchangeRateAtPurchase: string;
  codRevenueYer: string;
  driverCommissionYer: string;
  lockOnSave: boolean;
}

export const OrderProfitabilityScreen: React.FC<OrderProfitabilityScreenProps> = ({
  profile,
}) => {
  const [rows, setRows] = useState<OrderFinancialRow[]>([]);
  const [lockFilter, setLockFilter] = useState<LockFilter>('all');
  const [searchText, setSearchText] = useState('');
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [editForm, setEditForm] = useState<EditFormState | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<OrderFinancialRow | null>(null);
  const [unlockReason, setUnlockReason] = useState('');

  const loadPage = useCallback(
    async (opts: { reset: boolean; filter: LockFilter; cursor?: QueryDocumentSnapshot<DocumentData> | null }) => {
      if (!profile.isAdmin) return;
      const fb = getSparkFirebase();
      if (!fb) {
        setError('إعدادات Firebase غير مهيأة.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const constraints: QueryConstraint[] = [];
        if (opts.filter === 'locked') {
          constraints.push(where('isFinancialLocked', '==', true));
        } else if (opts.filter === 'unlocked') {
          constraints.push(where('isFinancialLocked', '==', false));
        }
        constraints.push(orderBy('updatedAt', 'desc'));
        if (!opts.reset && opts.cursor) {
          constraints.push(startAfter(opts.cursor));
        }
        constraints.push(limit(PAGE_SIZE));

        const snap = await getDocs(query(collection(fb.db, 'order_financials'), ...constraints));
        const mapped = snap.docs.map((d) => mapFinancialDoc(d.id, d.data() as Record<string, unknown>));
        setRows((prev) => (opts.reset ? mapped : [...prev, ...mapped]));
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل سجلات ربحية الطلبات');
      } finally {
        setLoading(false);
      }
    },
    [profile.isAdmin],
  );

  useEffect(() => {
    void loadPage({ reset: true, filter: lockFilter });
  }, [loadPage, lockFilter]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = searchText.trim();
    if (!term) {
      void loadPage({ reset: true, filter: lockFilter });
      return;
    }
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const found = new Map<string, OrderFinancialRow>();
      const direct = await getDoc(doc(fb.db, 'order_financials', term));
      if (direct.exists()) {
        found.set(direct.id, mapFinancialDoc(direct.id, direct.data() as Record<string, unknown>));
      }
      // Also allow lookup by orderNo via orders collection
      const ordSnap = await getDocs(
        query(collection(fb.db, 'orders'), where('orderNo', '==', term.toUpperCase()), limit(5)),
      );
      for (const ordDoc of ordSnap.docs) {
        if (found.has(ordDoc.id)) continue;
        const finSnap = await getDoc(doc(fb.db, 'order_financials', ordDoc.id));
        if (finSnap.exists()) {
          found.set(finSnap.id, mapFinancialDoc(finSnap.id, finSnap.data() as Record<string, unknown>));
        }
      }
      const list = Array.from(found.values());
      setRows(list);
      setHasMore(false);
      setLastDoc(null);
      if (list.length === 0) {
        setMessage(`لا يوجد سجل مالي مطابق للطلب "${term}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر البحث عن السجل المالي');
    } finally {
      setLoading(false);
    }
  };

  const summary = useMemo(() => {
    let totalRevenueYer = 0;
    let totalCostYer = 0;
    let totalProfitYer = 0;
    for (const r of rows) {
      totalRevenueYer += r.codRevenueYer;
      const baseCostYer = (r.netSheinCostSar + r.shippingCostSar) * r.exchangeRateAtOrder;
      totalCostYer += baseCostYer + r.driverCommissionYer + r.fxVarianceYer;
      totalProfitYer += r.netProfitYer;
    }
    return {
      totalRevenueYer,
      totalCostYer,
      totalProfitYer,
      lockedCount: rows.filter((r) => r.isFinancialLocked).length,
    };
  }, [rows]);

  const previewCalc = useMemo(() => {
    if (!editForm) return null;
    return calculateOrderFinancials({
      orderId: editForm.orderId.trim(),
      netSheinCostSar: Number(editForm.netSheinCostSar) || 0,
      shippingCostSar: Number(editForm.shippingCostSar) || 0,
      exchangeRateAtOrder: Number(editForm.exchangeRateAtOrder) || 0,
      exchangeRateAtPurchase: Number(editForm.exchangeRateAtPurchase) || 0,
      codRevenueYer: Number(editForm.codRevenueYer) || 0,
      driverCommissionYer: Number(editForm.driverCommissionYer) || 0,
      isFinancialLocked: editForm.lockOnSave,
    });
  }, [editForm]);

  const openNewForm = () => {
    setEditForm({
      isNew: true,
      orderId: '',
      netSheinCostSar: '0',
      shippingCostSar: '0',
      exchangeRateAtOrder: '140',
      exchangeRateAtPurchase: '140',
      codRevenueYer: '0',
      driverCommissionYer: '0',
      lockOnSave: false,
    });
    setError('');
    setMessage('');
  };

  const openEditForm = (row: OrderFinancialRow) => {
    if (row.isFinancialLocked) {
      setError('هذا السجل مقفل — فك القفل أولاً مع ذكر السبب للتعديل.');
      return;
    }
    setEditForm({
      isNew: false,
      orderId: row.orderId,
      netSheinCostSar: String(row.netSheinCostSar),
      shippingCostSar: String(row.shippingCostSar),
      exchangeRateAtOrder: String(row.exchangeRateAtOrder),
      exchangeRateAtPurchase: String(row.exchangeRateAtPurchase),
      codRevenueYer: String(row.codRevenueYer),
      driverCommissionYer: String(row.driverCommissionYer),
      lockOnSave: false,
    });
    setError('');
    setMessage('');
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editForm || !previewCalc) return;
    const cleanId = editForm.orderId.trim();
    if (!cleanId) {
      setError('أدخل معرّف الطلب (orderId).');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(cleanId);
    setError('');
    setMessage('');
    try {
      const payload: Record<string, unknown> = {
        ...previewCalc,
        orderId: cleanId,
        updatedAt: serverTimestamp(),
      };
      if (editForm.lockOnSave) {
        payload.isFinancialLocked = true;
        payload.lockedByUid = profile.uid;
        payload.lockedAt = serverTimestamp();
      }
      await setDoc(doc(fb.db, 'order_financials', cleanId), payload, { merge: true });
      if (editForm.lockOnSave) {
        await writeSecurityLog(fb.db, {
          type: 'financial_locked',
          actorUid: profile.uid,
          details: {
            orderId: cleanId,
            netProfitYer: previewCalc.netProfitYer,
          },
        });
      }
      setEditForm(null);
      setMessage(
        editForm.lockOnSave
          ? `تم حفظ وقفل السجل المالي للطلب ${cleanId}.`
          : `تم حفظ السجل المالي للطلب ${cleanId}.`,
      );
      await loadPage({ reset: true, filter: lockFilter });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ السجل المالي');
    } finally {
      setBusyId(null);
    }
  };

  const handleLockRow = async (row: OrderFinancialRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(row.orderId);
    setError('');
    setMessage('');
    try {
      await updateDoc(doc(fb.db, 'order_financials', row.orderId), {
        isFinancialLocked: true,
        lockedByUid: profile.uid,
        lockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'financial_locked',
        actorUid: profile.uid,
        details: {
          orderId: row.orderId,
          netProfitYer: row.netProfitYer,
        },
      });
      setRows((prev) =>
        prev.map((r) =>
          r.orderId === row.orderId
            ? { ...r, isFinancialLocked: true, lockedByUid: profile.uid }
            : r,
        ),
      );
      setMessage(`تم قفل الحساب المالي للطلب ${row.orderId} نهائياً.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قفل السجل المالي');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTarget) return;
    const reason = unlockReason.trim();
    if (reason.length < 5 || reason.length > 500) {
      setError('سبب فك القفل إلزامي ويجب أن يكون بين 5 و 500 حرف.');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(unlockTarget.orderId);
    setError('');
    setMessage('');
    try {
      await updateDoc(doc(fb.db, 'order_financials', unlockTarget.orderId), {
        isFinancialLocked: false,
        unlockedByUid: profile.uid,
        unlockedAt: serverTimestamp(),
        unlockReason: reason,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'financial_unlocked',
        actorUid: profile.uid,
        details: {
          orderId: unlockTarget.orderId,
          unlockReason: reason,
        },
      });
      setRows((prev) =>
        prev.map((r) =>
          r.orderId === unlockTarget.orderId
            ? { ...r, isFinancialLocked: false, unlockedByUid: profile.uid, unlockReason: reason }
            : r,
        ),
      );
      setMessage(`تم فك قفل السجل المالي للطلب ${unlockTarget.orderId} وتوثيق السبب.`);
      setUnlockTarget(null);
      setUnlockReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فك قفل السجل المالي');
    } finally {
      setBusyId(null);
    }
  };

  if (!profile.isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-300 bg-white dark:bg-slate-900 p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
        <h2 className="text-sm font-black text-rose-700 dark:text-rose-300">
          وصول محظور — الإدارة العليا فقط
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          بيانات ربحية الشحنات والطلبات (`order_financials`) محصورة بالمدير الأعلى فقط.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2">
            <Calculator className="h-5 w-5 text-violet-700" />
            ربحية الشحنات والطلبات
          </h1>
          <p className="text-xs text-slate-500">
            حصرية للمدير الأعلى فقط — قراءة مرقّمة بصفحات (25 سجل/صفحة بدون استماع دائم).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-3 py-2 text-xs font-black text-white hover:bg-violet-800"
          >
            <Plus className="h-4 w-4" />
            سجل مالي جديد
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPage({ reset: true, filter: lockFilter })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">إجمالي التحصيل (المعروض)</div>
          <div className="mt-1 text-lg font-black font-mono tabular-nums text-sky-700 dark:text-sky-300">
            {formatNumber(summary.totalRevenueYer, 0)} ر.ي
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">إجمالي التكاليف (شاملاً الصرف والعمولة)</div>
          <div className="mt-1 text-lg font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
            {formatNumber(summary.totalCostYer, 0)} ر.ي
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">
            صافي الربح ({rows.length} سجل · مقفل: {summary.lockedCount})
          </div>
          <div
            className={`mt-1 text-lg font-black font-mono tabular-nums ${
              summary.totalProfitYer >= 0
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-rose-700 dark:text-rose-300'
            }`}
          >
            {formatNumber(summary.totalProfitYer, 0)} ر.ي
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        <div className="flex items-center gap-1">
          {([
            ['all', 'الكل'],
            ['unlocked', 'غير مقفلة'],
            ['locked', 'مقفلة'],
          ] as Array<[LockFilter, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLockFilter(key)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                lockFilter === key
                  ? 'bg-violet-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={handleSearch} className="flex flex-1 min-w-[220px] items-center gap-2">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="بحث بـ orderId أو orderNo..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent pr-8 pl-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-slate-900 dark:bg-slate-700 text-white px-3 py-1.5 text-xs font-bold"
          >
            بحث
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      {rows.length === 0 && !loading ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد سجلات ربحية مطابقة حالياً.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] font-black text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2.5 whitespace-nowrap">رقم الطلب</th>
                <th className="px-3 py-2.5 whitespace-nowrap">تكلفة SHEIN (ر.س)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">الشحن (ر.س)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">صرف الطلب</th>
                <th className="px-3 py-2.5 whitespace-nowrap">صرف الشراء</th>
                <th className="px-3 py-2.5 whitespace-nowrap">فرق الصرف (ر.ي)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">تحصيل COD (ر.ي)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">عمولة المندوب (ر.ي)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">صافي الربح (ر.ي)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">القفل</th>
                <th className="px-3 py-2.5 whitespace-nowrap">آخر تحديث</th>
                <th className="px-3 py-2.5 whitespace-nowrap">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.orderId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-3 py-2.5 font-mono font-bold whitespace-nowrap">{r.orderId}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.netSheinCostSar)}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.shippingCostSar)}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.exchangeRateAtOrder)}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.exchangeRateAtPurchase)}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap text-amber-700 dark:text-amber-300">
                    {formatNumber(r.fxVarianceYer)}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.codRevenueYer, 0)}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums whitespace-nowrap">{formatNumber(r.driverCommissionYer, 0)}</td>
                  <td
                    className={`px-3 py-2.5 font-mono font-black tabular-nums whitespace-nowrap ${
                      r.netProfitYer >= 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {formatNumber(r.netProfitYer, 0)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {r.isFinancialLocked ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 dark:bg-rose-900/40 text-rose-800 dark:text-rose-200 px-2 py-0.5 text-[10px] font-bold">
                        <Lock className="h-3 w-3" />
                        مقفلة
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 px-2 py-0.5 text-[10px] font-bold">
                        <LockOpen className="h-3 w-3" />
                        مفتوحة
                      </span>
                    )}
                    {r.unlockReason && !r.isFinancialLocked && (
                      <div className="text-[10px] text-slate-500 mt-0.5 max-w-[160px] truncate" title={r.unlockReason}>
                        سبب الفتح: {r.unlockReason}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                    {formatTimestampAr(r.updatedAt)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {!r.isFinancialLocked ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === r.orderId}
                            onClick={() => openEditForm(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            disabled={busyId === r.orderId}
                            onClick={() => void handleLockRow(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-700 text-white px-2 py-1 text-[11px] font-bold hover:bg-rose-800 disabled:opacity-50"
                          >
                            <Lock className="h-3 w-3" />
                            قفل الحساب نهائياً
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === r.orderId}
                          onClick={() => {
                            setUnlockTarget(r);
                            setUnlockReason('');
                            setError('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-200 px-2 py-1 text-[11px] font-bold hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
                        >
                          <LockOpen className="h-3 w-3" />
                          فك القفل
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPage({ reset: false, filter: lockFilter, cursor: lastDoc })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" />
            {loading ? 'جارٍ التحميل...' : 'تحميل 25 سجل إضافي'}
          </button>
        </div>
      )}

      {editForm && previewCalc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSaveForm}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">
                {editForm.isNew ? 'إضافة سجل ربحية طلب' : `تعديل ربحية الطلب ${editForm.orderId}`}
              </h2>
              <button
                type="button"
                onClick={() => setEditForm(null)}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="sm:col-span-2 space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">معرّف الطلب (orderId)</span>
                <input
                  required
                  readOnly={!editForm.isNew}
                  value={editForm.orderId}
                  onChange={(e) => setEditForm({ ...editForm, orderId: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono disabled:opacity-60"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">صافي تكلفة SHEIN (ر.س)</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.netSheinCostSar}
                  onChange={(e) => setEditForm({ ...editForm, netSheinCostSar: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">تكلفة الشحن (ر.س)</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.shippingCostSar}
                  onChange={(e) => setEditForm({ ...editForm, shippingCostSar: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">سعر الصرف عند الطلب</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.exchangeRateAtOrder}
                  onChange={(e) => setEditForm({ ...editForm, exchangeRateAtOrder: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">سعر الصرف عند الشراء</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.exchangeRateAtPurchase}
                  onChange={(e) => setEditForm({ ...editForm, exchangeRateAtPurchase: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">تحصيل COD (ر.ي)</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.codRevenueYer}
                  onChange={(e) => setEditForm({ ...editForm, codRevenueYer: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">عمولة المندوب (ر.ي)</span>
                <input
                  type="number"
                  step="0.01"
                  value={editForm.driverCommissionYer}
                  onChange={(e) => setEditForm({ ...editForm, driverCommissionYer: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="text-slate-500">فرق الصرف (FX Variance)</div>
                <div className="font-mono font-bold text-amber-700 dark:text-amber-300">
                  {formatNumber(previewCalc.fxVarianceYer)} ر.ي
                </div>
              </div>
              <div>
                <div className="text-slate-500">صافي الربح المحسوب</div>
                <div
                  className={`font-mono font-black ${
                    previewCalc.netProfitYer >= 0
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {formatNumber(previewCalc.netProfitYer)} ر.ي
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={editForm.lockOnSave}
                onChange={(e) => setEditForm({ ...editForm, lockOnSave: e.target.checked })}
              />
              <span>قفل الحساب نهائياً بعد الحفظ</span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditForm(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyId !== null}
                className="rounded-xl bg-violet-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
              >
                {busyId ? 'جارٍ الحفظ...' : 'حفظ السجل'}
              </button>
            </div>
          </form>
        </div>
      )}

      {unlockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleUnlockSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">فك قفل السجل المالي ({unlockTarget.orderId})</h2>
              <button
                type="button"
                onClick={() => {
                  setUnlockTarget(null);
                  setUnlockReason('');
                }}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              يُشترط إدخال سبب فك القفل (5 إلى 500 حرف)، ويُسجَّل الحدث تلقائياً في سجل الأمان (`financial_unlocked`).
            </p>
            <textarea
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={unlockReason}
              onChange={(e) => setUnlockReason(e.target.value)}
              placeholder="مثال: تعديل عمولة المندوب بعد المراجعة المستندية..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="text-[11px] text-slate-500 text-left font-mono">
              {unlockReason.trim().length} / 500
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setUnlockTarget(null);
                  setUnlockReason('');
                }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyId !== null || unlockReason.trim().length < 5}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-black text-white hover:bg-amber-700 disabled:opacity-50"
              >
                تأكيد فك القفل
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
