import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  ChevronLeft,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  formatNumber,
  formatTimestampAr,
  isSafeProofImageUrl,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

type ExpenseCategory =
  | 'ksa_shipping'
  | 'rent'
  | 'salaries'
  | 'utilities'
  | 'marketing'
  | 'other';

const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  ksa_shipping: 'شحن السعودية',
  rent: 'إيجار ومقر',
  salaries: 'رواتب',
  utilities: 'كهرباء وإنترنت',
  marketing: 'تسويق',
  other: 'أخرى',
};

const PAGE_SIZE = 25;

interface AccountingExpenseRow {
  id: string;
  category: string;
  tripId: string;
  tripNo: string;
  title: string;
  carrierName: string;
  amountSar: number;
  amountYer: number;
  sarToYerRate: number;
  receiptVoucherUrl: string;
  shipmentIds: string[];
  orderIds: string[];
  createdBy: string;
  occurredAt: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function mapExpenseDoc(id: string, d: Record<string, unknown>): AccountingExpenseRow {
  const shipmentIds = Array.isArray(d.shipmentIds)
    ? d.shipmentIds.map((x) => String(x)).filter(Boolean)
    : [];
  const orderIds = Array.isArray(d.orderIds)
    ? d.orderIds.map((x) => String(x)).filter(Boolean)
    : [];
  return {
    id,
    category: String(d.category ?? 'other'),
    tripId: String(d.tripId ?? ''),
    tripNo: String(d.tripNo ?? ''),
    title: String(d.title ?? ''),
    carrierName: String(d.carrierName ?? ''),
    amountSar: Number(d.amountSar ?? 0),
    amountYer: Number(d.amountYer ?? 0),
    sarToYerRate: Number(d.sarToYerRate ?? 140),
    receiptVoucherUrl: String(d.receiptVoucherUrl ?? ''),
    shipmentIds,
    orderIds,
    createdBy: String(d.createdBy ?? ''),
    occurredAt: String(d.occurredAt ?? ''),
    notes: String(d.notes ?? ''),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

interface ExpenseFormState {
  id: string | null;
  category: ExpenseCategory;
  title: string;
  amountSar: string;
  amountYer: string;
  sarToYerRate: string;
  carrierName: string;
  tripId: string;
  tripNo: string;
  shipmentIdsText: string;
  receiptVoucherUrl: string;
  occurredAt: string;
  notes: string;
}

function toDateTimeLocal(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface AccountingExpensesScreenProps {
  profile: VerifiedStaffProfile;
}

export const AccountingExpensesScreen: React.FC<AccountingExpensesScreenProps> = ({
  profile,
}) => {
  const canAccess = profile.isAdmin || profile.isAccountant;

  const [rows, setRows] = useState<AccountingExpenseRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');
  const [form, setForm] = useState<ExpenseFormState | null>(null);

  useEffect(() => {
    void getSheinBridgeConfigCachedV3()
      .then((cfg) => setR2WorkerUrl(cfg.r2WorkerUrl ?? ''))
      .catch(() => {});
  }, []);

  const loadPage = useCallback(
    async (opts: { reset: boolean; cat: 'all' | ExpenseCategory; cursor?: QueryDocumentSnapshot<DocumentData> | null }) => {
      if (!canAccess) return;
      const fb = getSparkFirebase();
      if (!fb) {
        setError('إعدادات Firebase غير مهيأة.');
        return;
      }
      setLoading(true);
      setError('');
      try {
        const constraints: QueryConstraint[] = [];
        if (opts.cat !== 'all') {
          constraints.push(where('category', '==', opts.cat));
        }
        constraints.push(orderBy('createdAt', 'desc'));
        if (!opts.reset && opts.cursor) {
          constraints.push(startAfter(opts.cursor));
        }
        constraints.push(limit(PAGE_SIZE));

        const snap = await getDocs(query(collection(fb.db, 'accounting_expenses'), ...constraints));
        const mapped = snap.docs.map((d) => mapExpenseDoc(d.id, d.data() as Record<string, unknown>));
        setRows((prev) => (opts.reset ? mapped : [...prev, ...mapped]));
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل مصاريف المكتب والشحن');
      } finally {
        setLoading(false);
      }
    },
    [canAccess],
  );

  useEffect(() => {
    void loadPage({ reset: true, cat: categoryFilter });
  }, [loadPage, categoryFilter]);

  const totals = useMemo(() => {
    let sar = 0;
    let yer = 0;
    for (const r of rows) {
      sar += r.amountSar;
      yer += r.amountYer;
    }
    return { sar, yer };
  }, [rows]);

  const openNew = () => {
    setForm({
      id: null,
      category: 'ksa_shipping',
      title: '',
      amountSar: '',
      amountYer: '',
      sarToYerRate: '140',
      carrierName: '',
      tripId: '',
      tripNo: '',
      shipmentIdsText: '',
      receiptVoucherUrl: '',
      occurredAt: toDateTimeLocal(),
      notes: '',
    });
    setError('');
    setMessage('');
  };

  const openEdit = (row: AccountingExpenseRow) => {
    const validCat: ExpenseCategory = (Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).includes(
      row.category as ExpenseCategory,
    )
      ? (row.category as ExpenseCategory)
      : 'other';
    setForm({
      id: row.id,
      category: validCat,
      title: row.title,
      amountSar: String(row.amountSar),
      amountYer: String(row.amountYer),
      sarToYerRate: String(row.sarToYerRate || 140),
      carrierName: row.carrierName,
      tripId: row.tripId,
      tripNo: row.tripNo,
      shipmentIdsText: row.shipmentIds.join(', '),
      receiptVoucherUrl: row.receiptVoucherUrl,
      occurredAt: toDateTimeLocal(row.occurredAt),
      notes: row.notes,
    });
    setError('');
    setMessage('');
  };

  const handleUploadReceipt = async (file: File) => {
    if (!form) return;
    if (!r2WorkerUrl.trim()) {
      setError('رابط Cloudflare R2 Worker غير مضبوط — يمكنك لصق رابط السند يدوياً أو ضبط R2.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const docId = form.id || `exp_${Date.now().toString(36)}`;
      const uploaded = await uploadProofToR2({
        workerBaseUrl: r2WorkerUrl,
        folder: 'proof',
        docId,
        file,
      });
      setForm((prev) => (prev ? { ...prev, receiptVoucherUrl: uploaded.url } : null));
      setMessage('تم رفع صورة السند إلى R2 بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع صورة السند');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const title = form.title.trim();
    if (!title) {
      setError('عنوان المصروف مطلوب.');
      return;
    }
    const rate = Number(form.sarToYerRate) || 140;
    const sar = Number(form.amountSar) || 0;
    const yerRaw = Number(form.amountYer);
    const yer = Number.isFinite(yerRaw) && yerRaw > 0 ? yerRaw : Math.round(sar * rate);
    const shipmentIds = form.shipmentIdsText
      .split(/[\s,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const occurredDate = form.occurredAt ? new Date(form.occurredAt) : new Date();
    const occurredAtIso = Number.isNaN(occurredDate.getTime())
      ? new Date().toISOString()
      : occurredDate.toISOString();

    const fb = getSparkFirebase();
    if (!fb) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        category: form.category,
        tripId: form.tripId.trim(),
        tripNo: form.tripNo.trim(),
        title,
        carrierName: form.carrierName.trim(),
        amountSar: sar,
        amountYer: yer,
        sarToYerRate: rate,
        receiptVoucherUrl: form.receiptVoucherUrl.trim(),
        shipmentIds,
        createdBy: profile.displayName || profile.email || profile.uid,
        occurredAt: occurredAtIso,
        notes: form.notes.trim(),
        updatedAt: serverTimestamp(),
      };

      if (form.id) {
        await updateDoc(doc(fb.db, 'accounting_expenses', form.id), payload);
        await writeSecurityLog(fb.db, {
          type: 'accounting_expense_updated',
          actorUid: profile.uid,
          details: { expenseId: form.id, category: form.category, amountSar: sar, amountYer: yer },
        });
        setMessage('تم تحديث المصروف في Firestore.');
      } else {
        const ref = await addDoc(collection(fb.db, 'accounting_expenses'), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        await writeSecurityLog(fb.db, {
          type: 'accounting_expense_created',
          actorUid: profile.uid,
          details: { expenseId: ref.id, category: form.category, amountSar: sar, amountYer: yer },
        });
        setMessage('تم تسجيل المصروف الجديد في Firestore.');
      }
      setForm(null);
      await loadPage({ reset: true, cat: categoryFilter });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المصروف');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row: AccountingExpenseRow) => {
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setError('');
    setMessage('');
    try {
      await deleteDoc(doc(fb.db, 'accounting_expenses', row.id));
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setMessage(`تم حذف المصروف "${row.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف المصروف');
    }
  };

  if (!canAccess) {
    return (
      <div className="rounded-2xl border border-rose-300 bg-white dark:bg-slate-900 p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
        <h2 className="text-sm font-black text-rose-700 dark:text-rose-300">
          وصول محظور
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          شاشة مصاريف المكتب والشحن متاحة للمحاسب والإدارة العليا فقط.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2">
            <Receipt className="h-5 w-5 text-emerald-700" />
            مصاريف المكتب والشحن
          </h1>
          <p className="text-xs text-slate-500">
            مربوطة مباشرةً بمجموعة <code className="font-mono">accounting_expenses</code> في Firestore ومتوافقة مع نموذج Flutter.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-black text-white hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            إضافة مصروف
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPage({ reset: true, cat: categoryFilter })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">عدد القيود المعروضة</div>
          <div className="mt-1 text-lg font-black font-mono tabular-nums">{rows.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">الإجمالي بالريال السعودي</div>
          <div className="mt-1 text-lg font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
            {formatNumber(totals.sar)} ر.س
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-[11px] font-bold text-slate-500">الإجمالي بالريال اليمني</div>
          <div className="mt-1 text-lg font-black font-mono tabular-nums text-sky-700 dark:text-sky-300">
            {formatNumber(totals.yer, 0)} ر.ي
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
            categoryFilter === 'all'
              ? 'bg-emerald-700 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          الكل
        </button>
        {(Object.entries(EXPENSE_CATEGORY_LABELS) as Array<[ExpenseCategory, string]>).map(
          ([cat, label]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                categoryFilter === cat
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {label}
            </button>
          ),
        )}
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
          لا توجد مصاريف مسجّلة في هذا التصنيف حالياً.
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((exp) => {
            const catLabel =
              EXPENSE_CATEGORY_LABELS[exp.category as ExpenseCategory] ?? exp.category;
            const hasSafeReceipt = isSafeProofImageUrl(exp.receiptVoucherUrl);
            return (
              <div
                key={exp.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 px-2 py-0.5 text-[10px] font-bold">
                        {catLabel}
                      </span>
                      <span className="text-sm font-black">{exp.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {exp.carrierName ? `الناقل: ${exp.carrierName} · ` : ''}
                      {exp.tripNo ? `رحلة: ${exp.tripNo} · ` : ''}
                      بواسطة: {exp.createdBy || '—'} ·{' '}
                      {exp.occurredAt ? formatTimestampAr(exp.occurredAt) : formatTimestampAr(exp.createdAt)}
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="font-mono font-black text-emerald-700 dark:text-emerald-300 text-sm">
                      {formatNumber(exp.amountSar)} ر.س
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {formatNumber(exp.amountYer, 0)} ر.ي (سعر: {formatNumber(exp.sarToYerRate)})
                    </div>
                  </div>
                </div>

                {(exp.shipmentIds.length > 0 || exp.orderIds.length > 0 || exp.notes) && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/40 p-2.5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                    {exp.shipmentIds.length > 0 && (
                      <div>
                        الشحنات المرتبطة (<code className="font-mono">shipmentIds</code>):{' '}
                        <span className="font-mono">{exp.shipmentIds.join(', ')}</span>
                      </div>
                    )}
                    {exp.orderIds.length > 0 && (
                      <div>
                        طلبات قديمة (<code className="font-mono">orderIds</code>):{' '}
                        <span className="font-mono">{exp.orderIds.join(', ')}</span>
                      </div>
                    )}
                    {exp.notes && <div>ملاحظات: {exp.notes}</div>}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {hasSafeReceipt && (
                    <a
                      href={exp.receiptVoucherUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-sky-300 text-sky-700 dark:text-sky-300 px-2.5 py-1 text-[11px] font-bold hover:bg-sky-50 dark:hover:bg-sky-950/30"
                    >
                      عرض السند
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(exp)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-3 w-3" />
                    تعديل
                  </button>
                  {profile.isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(exp)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 text-rose-700 dark:text-rose-300 px-2.5 py-1 text-[11px] font-bold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 className="h-3 w-3" />
                      حذف
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPage({ reset: false, cat: categoryFilter, cursor: lastDoc })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" />
            {loading ? 'جارٍ التحميل...' : 'تحميل 25 مصروف إضافي'}
          </button>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">
                {form.id ? 'تعديل مصروف' : 'إضافة مصروف جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold">التصنيف</span>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                >
                  {(Object.entries(EXPENSE_CATEGORY_LABELS) as Array<[ExpenseCategory, string]>).map(
                    ([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-bold">تاريخ المصروف</span>
                <input
                  type="datetime-local"
                  value={form.occurredAt}
                  onChange={(e) => setForm({ ...form, occurredAt: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-bold">الوصف / العنوان</span>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="مثال: تكلفة شحن خارجي رحلة رقم ..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">المبلغ (ر.س)</span>
                <input
                  type="number"
                  step="0.01"
                  value={form.amountSar}
                  onChange={(e) => {
                    const sarVal = e.target.value;
                    const rateNum = Number(form.sarToYerRate) || 140;
                    const sarNum = Number(sarVal);
                    setForm({
                      ...form,
                      amountSar: sarVal,
                      amountYer: Number.isFinite(sarNum) && sarNum > 0 ? String(Math.round(sarNum * rateNum)) : form.amountYer,
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">سعر الصرف (ر.س ← ر.ي)</span>
                <input
                  type="number"
                  step="0.01"
                  value={form.sarToYerRate}
                  onChange={(e) => setForm({ ...form, sarToYerRate: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">المبلغ (ر.ي)</span>
                <input
                  type="number"
                  step="1"
                  value={form.amountYer}
                  onChange={(e) => setForm({ ...form, amountYer: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">اسم الناقل (اختياري)</span>
                <input
                  value={form.carrierName}
                  onChange={(e) => setForm({ ...form, carrierName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">رقم الرحلة tripNo (اختياري)</span>
                <input
                  value={form.tripNo}
                  onChange={(e) => setForm({ ...form, tripNo: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-bold">معرّف الرحلة tripId (اختياري)</span>
                <input
                  value={form.tripId}
                  onChange={(e) => setForm({ ...form, tripId: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-bold">معرّفات الشحنات (shipmentIds مفصولة بفاصلة)</span>
                <input
                  value={form.shipmentIdsText}
                  onChange={(e) => setForm({ ...form, shipmentIdsText: e.target.value })}
                  placeholder="SHP-1, SHP-2"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                />
              </label>

              <div className="sm:col-span-2 space-y-1.5">
                <span className="font-bold block">رابط سند المصروف (receiptVoucherUrl)</span>
                <div className="flex gap-2">
                  <input
                    value={form.receiptVoucherUrl}
                    onChange={(e) => setForm({ ...form, receiptVoucherUrl: e.target.value })}
                    placeholder="https://..."
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 font-mono"
                  />
                  <label className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? 'جارٍ الرفع...' : 'رفع R2'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadReceipt(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              <label className="sm:col-span-2 space-y-1">
                <span className="font-bold">ملاحظات</span>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ المصروف'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
