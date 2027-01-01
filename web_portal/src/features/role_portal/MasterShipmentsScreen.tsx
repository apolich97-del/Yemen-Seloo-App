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
  updateDoc,
  where,
} from 'firebase/firestore';
import { Package, Plus, Copy, MessageCircle, CheckCircle2, RefreshCw, ExternalLink } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  buildMasterShipmentTemplate,
  buildWhatsappChatUrl,
} from '../v3/whatsappTemplates';
import { formatNumber, formatTimestampAr } from './rolePortalUtils';

interface MasterRow {
  masterId: string;
  masterTrackingNumber: string;
  ksaOfficeName: string;
  totalShippingCostSar: number;
  perShipmentSar: number;
  childShipmentIds: string[];
  gshNumbers: string[];
  orderIds: string[];
  totalPieces: number;
  receiptImageUrl: string;
  status: string;
  createdAt?: unknown;
}

export const MasterShipmentsScreen: React.FC = () => {
  const [rows, setRows] = useState<MasterRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_transit' | 'arrived_hq'>('all');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Form
  const [masterTracking, setMasterTracking] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [shippingCostSar, setShippingCostSar] = useState('');
  const [gshInput, setGshInput] = useState('');
  const [orderIdsInput, setOrderIdsInput] = useState('');
  const [totalPieces, setTotalPieces] = useState('0');
  const [waPhone, setWaPhone] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');

  const load = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const col = collection(fb.db, 'master_shipments');
      let snap;
      if (statusFilter === 'all') {
        snap = await getDocs(query(col, orderBy('createdAt', 'desc'), limit(50)));
      } else {
        try {
          snap = await getDocs(
            query(col, where('status', '==', statusFilter), orderBy('createdAt', 'desc'), limit(50)),
          );
        } catch {
          snap = await getDocs(query(col, where('status', '==', statusFilter), limit(50)));
        }
      }
      setRows(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          const childIds = Array.isArray(m.childShipmentIds) ? m.childShipmentIds.map(String) : [];
          return {
            masterId: d.id,
            masterTrackingNumber: String(m.masterTrackingNumber ?? d.id),
            ksaOfficeName: String(m.ksaOfficeName ?? ''),
            totalShippingCostSar: Number(m.totalShippingCostSar ?? 0),
            perShipmentSar: Number(m.perShipmentSar ?? 0),
            childShipmentIds: childIds,
            gshNumbers: Array.isArray(m.gshNumbers) ? m.gshNumbers.map(String) : childIds,
            orderIds: Array.isArray(m.orderIds) ? m.orderIds.map(String) : [],
            totalPieces: Number(m.totalPieces ?? 0),
            receiptImageUrl: String(m.receiptImageUrl ?? ''),
            status: String(m.status ?? 'in_transit'),
            createdAt: m.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الشحنات الموحدة');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
    void getSheinBridgeConfigCachedV3().then((cfg) => setR2WorkerUrl(cfg.r2WorkerUrl || ''));
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    const gshNumbers = gshInput
      .split(/[\s,،\n]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const orderIds = orderIdsInput
      .split(/[\s,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const cost = Number(shippingCostSar) || 0;
    const pieces = Math.max(0, Number(totalPieces) || 0);
    if (!officeName.trim() || gshNumbers.length === 0) {
      setErr('أدخل اسم مكتب الشحن ورقم GSH واحد على الأقل.');
      return;
    }
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const masterId = `MST-${Date.now().toString(36).toUpperCase()}`;
      const perShipmentSar =
        gshNumbers.length > 0 ? Math.round((cost / gshNumbers.length) * 100) / 100 : cost;
      const tracking = masterTracking.trim() || masterId;
      let receiptImageUrl = '';
      if (receiptFile) {
        if (!r2WorkerUrl.trim()) {
          throw new Error('رابط Cloudflare R2 Worker غير مضبوط — لا يمكن رفع صورة الإيصال');
        }
        const up = await uploadProofToR2({
          workerBaseUrl: r2WorkerUrl,
          folder: 'master',
          docId: masterId,
          file: receiptFile,
        });
        receiptImageUrl = up.url;
      }
      await setDoc(doc(fb.db, 'master_shipments', masterId), {
        masterId,
        masterTrackingNumber: tracking,
        ksaOfficeName: officeName.trim(),
        totalShippingCostSar: cost,
        perShipmentSar,
        childShipmentIds: gshNumbers,
        gshNumbers,
        orderIds,
        totalPieces: pieces,
        receiptImageUrl,
        status: 'in_transit',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMasterTracking('');
      setOfficeName('');
      setShippingCostSar('');
      setGshInput('');
      setOrderIdsInput('');
      setTotalPieces('0');
      setReceiptFile(null);
      setMsg(`تم إنشاء الشحنة الموحدة ${tracking}.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إنشاء الشحنة الموحدة');
    } finally {
      setSaving(false);
    }
  };

  const markArrived = async (masterId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    try {
      await updateDoc(doc(fb.db, 'master_shipments', masterId), {
        status: 'arrived_hq',
        arrivedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsg(`تم تأكيد وصول الشحنة ${masterId} إلى المقر.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث الحالة');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">الشحنات الموحدة (master_shipments)</h1>
          <p className="text-xs text-slate-500">ربط عدة أرقام GSH وطلبات (🖇 شحنات مشتركة + عقل الشحنة المعيقة isBlocking) تحت رقم تتبع شحن موحد مع قالب واتساب جاهز.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'in_transit' | 'arrived_hq')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs font-bold"
          >
            <option value="all">الكل</option>
            <option value="in_transit">في الطريق</option>
            <option value="arrived_hq">وصلت المقر</option>
          </select>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            تحديث
          </button>
        </div>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-black">
          <Plus className="h-4 w-4 text-amber-600" />
          إنشاء شحنة موحدة جديدة
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <input value={masterTracking} onChange={(e) => setMasterTracking(e.target.value)} placeholder="رقم التتبع الموحد (اختياري)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <input required value={officeName} onChange={(e) => setOfficeName(e.target.value)} placeholder="اسم مكتب الشحن (السعودية) *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <input type="number" step="0.01" value={shippingCostSar} onChange={(e) => setShippingCostSar(e.target.value)} placeholder="إجمالي تكلفة الشحن (SAR)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <input required value={gshInput} onChange={(e) => setGshInput(e.target.value)} placeholder="أرقام GSH (مفصولة بفاصلة) *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs sm:col-span-2" />
          <input type="number" value={totalPieces} onChange={(e) => setTotalPieces(e.target.value)} placeholder="إجمالي القطع" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <input value={orderIdsInput} onChange={(e) => setOrderIdsInput(e.target.value)} placeholder="أرقام الطلبات المرتبطة (مفصولة بفاصلة)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs sm:col-span-2" />
          <input value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="رقم واتساب المكتب (اختياري للإرسال)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <label className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-xs cursor-pointer">
            <span className="font-bold text-slate-600 dark:text-slate-300">إيصال مكتب الشحن (يُضغط تلقائياً ≤ 150 KB عبر R2):</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              className="text-xs"
            />
            {receiptFile && <span className="text-emerald-700 dark:text-emerald-300 font-bold">{receiptFile.name}</span>}
          </label>
        </div>
        <button type="submit" disabled={saving} className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-black disabled:opacity-50">
          {saving ? 'جارٍ الإنشاء...' : 'حفظ الشحنة الموحدة'}
        </button>
      </form>

      {loading ? (
        <div className="p-6 text-center text-xs text-slate-500">جارٍ التحميل...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد شحنات موحدة مطابقة.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((r) => {
            const tpl = buildMasterShipmentTemplate({
              masterTrackingNumber: r.masterTrackingNumber,
              gshNumbers: r.gshNumbers,
              orderIds: r.orderIds,
              totalPieces: r.totalPieces,
            });
            return (
              <div key={r.masterId} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 font-black text-sm">
                      <Package className="h-4 w-4 text-amber-600" />
                      {r.masterTrackingNumber}
                    </div>
                    <div className="text-xs text-slate-500">{r.ksaOfficeName} · {formatTimestampAr(r.createdAt)}</div>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      r.status === 'arrived_hq'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {r.status === 'arrived_hq' ? 'وصلت المقر' : 'في الطريق'}
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                  <div>GSH ({r.gshNumbers.length}): <code className="font-mono text-[11px]">{r.gshNumbers.join(', ') || '—'}</code></div>
                  <div>الطلبات ({r.orderIds.length}): <code className="font-mono text-[11px]">{r.orderIds.join(', ') || '—'}</code></div>
                  <div>التكلفة: <b>{formatNumber(r.totalShippingCostSar)} SAR</b> ({formatNumber(r.perShipmentSar)} / شحنة) · القطع: <b>{r.totalPieces}</b></div>
                  {r.receiptImageUrl && (
                    <a
                      href={r.receiptImageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700 dark:text-cyan-300 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      عرض إيصال الشحن
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(tpl);
                      setMsg('تم نسخ قالب واتساب للحافظة.');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    نسخ القالب
                  </button>
                  <a
                    href={buildWhatsappChatUrl(waPhone || '', tpl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    wa.me
                  </a>
                  {r.status !== 'arrived_hq' && (
                    <button
                      type="button"
                      onClick={() => markArrived(r.masterId)}
                      className="inline-flex items-center gap-1 rounded-xl bg-violet-700 text-white px-3 py-1.5 text-xs font-bold"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      وصول للمقر
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
