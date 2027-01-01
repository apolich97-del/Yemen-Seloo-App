import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { CheckCircle2, ChevronLeft, FileUp, RefreshCw, Upload, X } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import { buildUnifiedShipmentPayload } from '../../services/shipmentSyncPayload';
import { formatTimestampAr, writeSecurityLog, type VerifiedStaffProfile } from './rolePortalUtils';

interface PlannedBatchRow {
  id: string;
  batchId: string;
  accountAlias: string;
  couponCode: string;
  totalQty: number;
  netSar: number;
  claimedByName: string;
  readyForUpload: boolean;
  createdAt?: unknown;
  rawSnap: QueryDocumentSnapshot;
}

interface Props {
  profile: VerifiedStaffProfile;
}

export const UploaderWorkspaceScreen: React.FC<Props> = ({ profile }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [batches, setBatches] = useState<PlannedBatchRow[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');

  const [selected, setSelected] = useState<PlannedBatchRow | null>(null);
  const [gshNumber, setGshNumber] = useState('');
  const [sheinOrderNo, setSheinOrderNo] = useState('');
  const [uploadAccountCode, setUploadAccountCode] = useState('');
  const [orderedQty, setOrderedQty] = useState('');
  const [orderedDateLabel, setOrderedDateLabel] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [createShipment, setCreateShipment] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadBatches = useCallback(async (append = false, cursor: QueryDocumentSnapshot | null = null) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setError('');
    try {
      const q = append && cursor
        ? query(
            collection(ctx.db, 'buying_batches'),
            where('status', '==', 'planned'),
            orderBy('createdAt', 'desc'),
            startAfter(cursor),
            limit(25),
          )
        : query(
            collection(ctx.db, 'buying_batches'),
            where('status', '==', 'planned'),
            orderBy('createdAt', 'desc'),
            limit(25),
          );
      const snap = await getDocs(q);
      const rows = snap.docs
        .map((d) => {
          const x = d.data();
          return {
            id: d.id,
            batchId: String(x.batchId || d.id),
            accountAlias: String(x.accountAlias || ''),
            couponCode: String(x.couponCode || ''),
            totalQty: Number(x.totalQty ?? 0),
            netSar: Number(x.netSar ?? 0),
            claimedByName: String(x.claimedByName || '—'),
            readyForUpload: x.readyForUpload === true,
            createdAt: x.createdAt,
            rawSnap: d,
          };
        })
        .sort((a, b) => Number(b.readyForUpload) - Number(a.readyForUpload));
      setBatches((prev) => (append ? [...prev, ...rows] : rows));
      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === 25);
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل دفعات الشراء'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBatches(false, null);
    void getSheinBridgeConfigCachedV3().then((cfg) => setR2WorkerUrl(cfg.r2WorkerUrl || ''));
  }, [loadBatches]);

  const openModal = (b: PlannedBatchRow) => {
    setSelected(b);
    setGshNumber('');
    setSheinOrderNo('');
    setUploadAccountCode(b.accountAlias);
    setOrderedQty(String(b.totalQty));
    setOrderedDateLabel(new Date().toISOString().slice(0, 10));
    setInvoiceFile(null);
    setCreateShipment(true);
    setError('');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const ctx = getSparkFirebase();
    if (!ctx) return;
    const cleanGsh = gshNumber.trim().toUpperCase();
    if (!cleanGsh) {
      setError('أدخل رقم GSH قبل اعتماد الرفع');
      return;
    }
    setSubmitting(true);
    setError('');
    setMsg('');
    try {
      let invoiceImageUrl = '';
      if (invoiceFile) {
        if (!r2WorkerUrl.trim()) {
          throw new Error('رابط Cloudflare R2 Worker غير مضبوط — لا يمكن رفع صورة الفاتورة');
        }
        const up = await uploadProofToR2({
          workerBaseUrl: r2WorkerUrl,
          folder: 'invoice',
          docId: selected.id,
          file: invoiceFile,
        });
        invoiceImageUrl = up.url;
      }

      const qtyNum = Math.max(0, Math.floor(Number(orderedQty) || selected.totalQty));
      // Strict allowlisted fields matching firestore.rules uploader update rule
      await updateDoc(doc(ctx.db, 'buying_batches', selected.id), {
        status: 'ordered',
        gshNumber: cleanGsh,
        sheinOrderNo: sheinOrderNo.trim(),
        invoiceImageUrl,
        uploadAccountCode: uploadAccountCode.trim(),
        orderedQty: qtyNum,
        orderedDateLabel: orderedDateLabel.trim(),
        uploadedByUid: profile.uid,
        uploadedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (createShipment) {
        const sheinRef = doc(collection(ctx.db, 'shein_shipments'));
        await setDoc(sheinRef, {
          gshNumber: cleanGsh,
          sheinOrderNo: sheinOrderNo.trim(),
          buyingBatchId: selected.id,
          uploadAccountCode: uploadAccountCode.trim(),
          orderedQty: qtyNum,
          invoiceImageUrl,
          statusStage: 'ordered',
          uploadedByUid: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const unifiedPayload = buildUnifiedShipmentPayload({
          sheinShipmentId: sheinRef.id,
          buyingBatchId: selected.id,
          batchData: (selected.rawSnap.data() ?? {}) as Record<string, unknown>,
          gshNumber: cleanGsh,
          sheinOrderNo: sheinOrderNo.trim(),
          uploadAccountCode: uploadAccountCode.trim(),
          orderedQty: qtyNum,
          invoiceImageUrl,
          uploadedByUid: profile.uid,
        });
        await setDoc(doc(ctx.db, 'shipments', sheinRef.id), {
          ...unifiedPayload,
          uploadedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await writeSecurityLog(ctx.db, {
        type: 'batch_ordered',
        actorUid: profile.uid,
        details: { batchId: selected.id, gshNumber: cleanGsh, orderedQty: qtyNum },
      });

      setMsg(`تم اعتماد رفع الدفعة ${selected.batchId} برقم ${cleanGsh}`);
      setSelected(null);
      await loadBatches(false, null);
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر اعتماد رفع الدفعة'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <FileUp className="h-5 w-5 text-cyan-600" />
            مساحة رافع الطلبات
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            تنفيذ دفعات الشراء المخطّطة ورفع الفاتورة عبر R2 (≤ 150 KB) دون الوصول لأي تقارير ربحية.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBatches(false, null)}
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

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 dark:bg-slate-800/60">
              <tr>
                <th className="p-3">الدفعة</th>
                <th className="p-3">الكوبون / الحساب</th>
                <th className="p-3">الكمية / الصافي</th>
                <th className="p-3">المقسّم</th>
                <th className="p-3">الجاهزية</th>
                <th className="p-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {batches.map((b) => (
                <tr key={b.id} className={b.readyForUpload ? 'bg-emerald-50/40 dark:bg-emerald-950/10' : ''}>
                  <td className="p-3 font-mono font-bold">
                    <div>{b.batchId}</div>
                    <div className="text-[10px] text-slate-400">{formatTimestampAr(b.createdAt)}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-bold">{b.couponCode}</div>
                    <div className="text-[10px] text-slate-400">{b.accountAlias}</div>
                  </td>
                  <td className="p-3">{b.totalQty} قطعة / {b.netSar.toFixed(2)} ر.س</td>
                  <td className="p-3">{b.claimedByName}</td>
                  <td className="p-3">
                    {b.readyForUpload ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                        <CheckCircle2 className="h-3 w-3" /> جاهز للرفع
                      </span>
                    ) : (
                      <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">بانتظار المقسّم</span>
                    )}
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => openModal(b)}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-700 text-white px-3 py-1.5 text-[11px] font-bold"
                    >
                      <Upload className="h-3.5 w-3.5" /> تنفيذ ورفع الفاتورة
                    </button>
                  </td>
                </tr>
              ))}
              {batches.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد دفعات بانتظار الرفع</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {hasMore && (
          <div className="p-3 border-t border-slate-100 dark:border-slate-800 flex justify-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadBatches(true, lastDoc)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-1.5 text-xs font-bold"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> تحميل المزيد
            </button>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitOrder}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">رفع الدفعة {selected.batchId}</h2>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رقم GSH *"
              value={gshNumber}
              onChange={(e) => setGshNumber(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رقم طلب شي إن (اختياري)"
              value={sheinOrderNo}
              onChange={(e) => setSheinOrderNo(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                placeholder="رمز الحساب"
                value={uploadAccountCode}
                onChange={(e) => setUploadAccountCode(e.target.value)}
              />
              <input
                type="number"
                min={1}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                placeholder="الكمية المرفوعة"
                value={orderedQty}
                onChange={(e) => setOrderedQty(e.target.value)}
              />
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="تاريخ الرفع (مثال: 2026-12-26)"
              value={orderedDateLabel}
              onChange={(e) => setOrderedDateLabel(e.target.value)}
            />
            <label className="block text-[11px] font-bold space-y-1">
              <span>صورة الفاتورة (تُضغط وتُرفع إلى R2 بحد أقصى 150KB)</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setInvoiceFile(e.target.files?.[0] || null)}
                className="w-full text-xs"
              />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={createShipment} onChange={(e) => setCreateShipment(e.target.checked)} />
              إنشاء وربط سجل شحنة في shein_shipments
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-cyan-700 text-white py-2 text-xs font-bold disabled:opacity-60"
            >
              {submitting ? 'جارٍ الرفع والاعتماد...' : 'اعتماد الطلب وتغيير الحالة إلى ordered'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
