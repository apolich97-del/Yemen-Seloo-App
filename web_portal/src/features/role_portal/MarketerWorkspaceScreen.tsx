import React, { useCallback, useEffect, useState } from 'react';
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
  updateDoc,
  where,
} from 'firebase/firestore';
import { Clock, Pencil, Plus, RefreshCw, ShoppingBag, Upload, Wallet, X } from 'lucide-react';
import { getCurrentFirebaseIdToken, getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  formatNumber,
  formatTimestampAr,
  resolveAuthWorkerUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface CatalogRow {
  id: string;
  title: string;
  goodsId: string;
  sourceUrl: string;
  imageUrl: string;
  category: string;
  colors: string[];
  sizes: string[];
  basePriceSar: number;
  marginSar: number;
  marketerProfitSar: number;
  region: string;
  badge: string;
  active: boolean;
  approvedByAdmin: boolean;
  nonRefundable: boolean;
  nonRefundableReason: string;
  marketerUid: string;
}

interface CommissionRow {
  id: string;
  orderId: string;
  orderNo: string;
  amountSar: number;
  status: string;
  eligibleAt: string;
  createdAt?: unknown;
}

interface WalletTxRow {
  id: string;
  type: string;
  amountSar: number;
  reasonAr: string;
  orderNo: string;
  createdAt?: unknown;
}

interface Props {
  profile: VerifiedStaffProfile;
}

function formatCountdown(iso: string, nowMs: number): { ready: boolean; label: string } {
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return { ready: false, label: '—' };
  const diff = target - nowMs;
  if (diff <= 0) return { ready: true, label: 'مستحق للتحويل الآن' };
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return { ready: false, label: `متبقٍ ${hrs}س ${mins}د` };
}

export const MarketerWorkspaceScreen: React.FC<Props> = ({ profile }) => {
  const [tab, setTab] = useState<'catalog' | 'wallet'>('catalog');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tab 1: Catalog
  const [items, setItems] = useState<CatalogRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [goodsId, setGoodsId] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [category, setCategory] = useState('عام');
  const [colorsStr, setColorsStr] = useState('');
  const [sizesStr, setSizesStr] = useState('');
  const [basePriceSar, setBasePriceSar] = useState('');
  const [region, setRegion] = useState('south');
  const [badge, setBadge] = useState('');
  const [nonRefundable, setNonRefundable] = useState(false);
  const [nonRefundableReason, setNonRefundableReason] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Tab 2: Wallet & Commissions
  const [balanceSar, setBalanceSar] = useState(0);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [transactions, setTransactions] = useState<WalletTxRow[]>([]);
  const [claiming, setClaiming] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [requestingWithdraw, setRequestingWithdraw] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const loadCatalog = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setError('');
    try {
      const q = profile.isAdmin
        ? query(collection(ctx.db, 'catalog'), orderBy('createdAt', 'desc'), limit(40))
        : query(
            collection(ctx.db, 'catalog'),
            where('marketerUid', '==', profile.uid),
            orderBy('createdAt', 'desc'),
            limit(40),
          );
      const snap = await getDocs(q);
      setItems(
        snap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            title: String(x.title || ''),
            goodsId: String(x.goodsId || ''),
            sourceUrl: String(x.sourceUrl || ''),
            imageUrl: String(x.imageUrl || ''),
            category: String(x.category || 'عام'),
            colors: Array.isArray(x.colors) ? x.colors.map(String) : [],
            sizes: Array.isArray(x.sizes) ? x.sizes.map(String) : [],
            basePriceSar: Number(x.basePriceSar ?? 0),
            marginSar: Number(x.marginSar ?? 0),
            marketerProfitSar: Number(x.marketerProfitSar ?? 0),
            region: String(x.region || 'south'),
            badge: String(x.badge || ''),
            active: x.active === true,
            approvedByAdmin: x.approvedByAdmin === true,
            nonRefundable: x.nonRefundable === true,
            nonRefundableReason: String(x.nonRefundableReason || ''),
            marketerUid: String(x.marketerUid || ''),
          };
        }),
      );
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل منتجات الكتالوج'));
    } finally {
      setLoading(false);
    }
  }, [profile.isAdmin, profile.uid]);

  const loadWallet = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setError('');
    try {
      const [walletSnap, commSnap, txSnap] = await Promise.all([
        getDoc(doc(ctx.db, 'wallets', profile.uid)),
        getDocs(
          query(
            collection(ctx.db, 'marketer_commissions'),
            where('marketerUid', '==', profile.uid),
            limit(50),
          ),
        ),
        getDocs(
          query(
            collection(ctx.db, 'wallet_transactions'),
            where('userId', '==', profile.uid),
            limit(30),
          ),
        ),
      ]);
      setBalanceSar(Number(walletSnap.data()?.balanceSar ?? 0));
      const commList = commSnap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          orderId: String(x.orderId || ''),
          orderNo: String(x.orderNo || x.orderId || d.id),
          amountSar: Number(x.amountSar ?? 0),
          status: String(x.status || 'pending_24h'),
          eligibleAt: String(x.eligibleAt || ''),
          createdAt: x.createdAt,
        };
      });
      commList.sort((a, b) => Date.parse(b.eligibleAt || '') - Date.parse(a.eligibleAt || ''));
      setCommissions(commList);
      setTransactions(
        txSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            type: String(x.type || ''),
            amountSar: Number(x.amountSar ?? 0),
            reasonAr: String(x.reasonAr || x.note || ''),
            orderNo: String(x.orderNo || ''),
            createdAt: x.createdAt,
          };
        }),
      );
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل بيانات المحفظة والأرباح'));
    } finally {
      setLoading(false);
    }
  }, [profile.uid]);

  useEffect(() => {
    void getSheinBridgeConfigCachedV3().then((cfg) => setR2WorkerUrl(cfg.r2WorkerUrl || ''));
  }, []);

  useEffect(() => {
    if (tab === 'catalog') void loadCatalog();
    else void loadWallet();
  }, [tab, loadCatalog, loadWallet]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setGoodsId('');
    setSourceUrl('');
    setImageUrl('');
    setCategory('عام');
    setColorsStr('');
    setSizesStr('');
    setBasePriceSar('');
    setRegion('south');
    setBadge('');
    setNonRefundable(false);
    setNonRefundableReason('');
    setImageFile(null);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const ctx = getSparkFirebase();
    if (!ctx) return;
    if (!title.trim()) {
      setError('أدخل عنوان المنتج');
      return;
    }
    setSavingProduct(true);
    setError('');
    setMsg('');
    try {
      const colors = colorsStr.split(',').map((s) => s.trim()).filter(Boolean);
      const sizes = sizesStr.split(',').map((s) => s.trim()).filter(Boolean);
      let finalImageUrl = imageUrl.trim();

      if (editingId) {
        if (imageFile) {
          if (!r2WorkerUrl.trim()) throw new Error('رابط Cloudflare R2 Worker غير مضبوط');
          const up = await uploadProofToR2({
            workerBaseUrl: r2WorkerUrl,
            folder: 'catalog',
            docId: editingId,
            file: imageFile,
          });
          finalImageUrl = up.url;
        }
        // Strict allowlist matching firestore.rules marketer update rule
        await updateDoc(doc(ctx.db, 'catalog', editingId), {
          title: title.trim(),
          goodsId: goodsId.trim(),
          sourceUrl: sourceUrl.trim(),
          imageUrl: finalImageUrl,
          category: category.trim() || 'عام',
          colors,
          sizes,
          basePriceSar: Math.max(0, Number(basePriceSar) || 0),
          region,
          badge,
          nonRefundable,
          nonRefundableReason: nonRefundableReason.trim(),
          updatedAt: serverTimestamp(),
        });
        setMsg('تم تحديث بيانات المنتج (الهامش والاعتماد من الإدارة فقط)');
      } else {
        const docRef = await addDoc(collection(ctx.db, 'catalog'), {
          title: title.trim(),
          goodsId: goodsId.trim(),
          sourceUrl: sourceUrl.trim(),
          imageUrl: finalImageUrl,
          category: category.trim() || 'عام',
          colors,
          sizes,
          basePriceSar: Math.max(0, Number(basePriceSar) || 0),
          marginSar: 0,
          marketerProfitSar: 0,
          region,
          badge,
          nonRefundable,
          nonRefundableReason: nonRefundableReason.trim(),
          active: false,
          approvedByAdmin: false,
          marketerUid: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (imageFile) {
          if (!r2WorkerUrl.trim()) throw new Error('تم حفظ المسودة ولكن رابط R2 Worker غير مضبوط لرفع الصورة');
          const up = await uploadProofToR2({
            workerBaseUrl: r2WorkerUrl,
            folder: 'catalog',
            docId: docRef.id,
            file: imageFile,
          });
          await updateDoc(doc(ctx.db, 'catalog', docRef.id), {
            imageUrl: up.url,
            updatedAt: serverTimestamp(),
          });
        }
        setMsg('تم رفع مسوّدة المنتج بانتظار اعتماد الإدارة وتحديد الهامش');
      }
      resetForm();
      await loadCatalog();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حفظ المنتج'));
    } finally {
      setSavingProduct(false);
    }
  };

  const handleClaimCommissions = async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setClaiming(true);
    setError('');
    setMsg('');
    try {
      const token = await getCurrentFirebaseIdToken();
      if (!token) throw new Error('سجّل الدخول أولاً');
      const workerUrl = await resolveAuthWorkerUrl(ctx.db);
      const res = await fetch(`${workerUrl}/marketer/claim-commissions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        claimedCount?: number;
        totalCreditedSar?: number;
        cancelledCount?: number;
        skippedCount?: number;
      };
      if (!res.ok) throw new Error(data.error || `تعذّر تحويل الأرباح (${res.status})`);
      setMsg(
        `تم تحويل ${data.claimedCount ?? 0} عمولة بإجمالي ${formatNumber(data.totalCreditedSar ?? 0)} ر.س للمحفظة (ملغى: ${data.cancelledCount ?? 0}، قيد الانتظار: ${data.skippedCount ?? 0})`,
      );
      await loadWallet();
    } catch (err) {
      setError(String((err as Error)?.message || 'فشل تحويل الأرباح'));
    } finally {
      setClaiming(false);
    }
  };

  const handleWithdrawRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const ctx = getSparkFirebase();
    if (!ctx) return;
    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('أدخل مبلغاً صحيحاً للسحب');
      return;
    }
    setRequestingWithdraw(true);
    setError('');
    setMsg('');
    try {
      await addDoc(collection(ctx.db, 'wallet_requests'), {
        userId: profile.uid,
        type: 'withdraw',
        amountSar: Math.round(amt * 100) / 100,
        note: withdrawNote.trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setWithdrawAmount('');
      setWithdrawNote('');
      setMsg('تم إرسال طلب سحب الرصيد بنجاح للمحاسبة');
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر إرسال طلب السحب'));
    } finally {
      setRequestingWithdraw(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-teal-600" />
            مساحة المسوّق ومدير الكتالوج
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            رفع المنتجات بانتظار اعتماد الإدارة، ومتابعة العمولات المحمية بمهلة الـ 24 ساعة.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (tab === 'catalog' ? void loadCatalog() : void loadWallet())}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('catalog')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'catalog' ? 'bg-teal-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          كتالوجي ومنتجاتي ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('wallet')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'wallet' ? 'bg-teal-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          محفظتي وأرباحي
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

      {tab === 'catalog' ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={handleSaveProduct}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">{editingId ? 'تعديل منتج' : 'إضافة مسوّدة منتج'}</h2>
              {editingId && (
                <button type="button" onClick={resetForm} className="text-slate-400">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input
              required
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="عنوان المنتج *"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                placeholder="goodsId"
                value={goodsId}
                onChange={(e) => setGoodsId(e.target.value)}
              />
              <input
                type="number"
                step="0.01"
                min={0}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                placeholder="السعر الأساسي ر.س"
                value={basePriceSar}
                onChange={(e) => setBasePriceSar(e.target.value)}
              />
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رابط المصدر (SHEIN)"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رابط الصورة (أو ارفع ملفاً بالأسفل)"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
            />
            <label className="block text-[11px] font-bold space-y-1">
              <span>رفع صورة المنتج إلى R2 (≤ 150KB)</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                className="w-full text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                placeholder="التصنيف"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-2 text-xs"
              >
                <option value="south">جنوب</option>
                <option value="north">شمال</option>
                <option value="sar">سعودي</option>
              </select>
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="الألوان مفصولة بفاصلة"
              value={colorsStr}
              onChange={(e) => setColorsStr(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="المقاسات مفصولة بفاصلة"
              value={sizesStr}
              onChange={(e) => setSizesStr(e.target.value)}
            />
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
              الهامش وربح المسوّق وحالة النشر: <strong>يُحدّد من الإدارة فقط</strong>.
            </div>
            <button
              type="submit"
              disabled={savingProduct}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 text-white py-2 text-xs font-bold disabled:opacity-60"
            >
              {savingProduct ? <Upload className="h-4 w-4 animate-bounce" /> : <Plus className="h-4 w-4" />}
              {editingId ? 'حفظ تعديلات المسوّدة' : 'إرسال للمراجعة والاعتماد'}
            </button>
          </form>

          <div className="lg:col-span-2 grid gap-3 sm:grid-cols-2 h-fit">
            {items.map((it) => (
              <div key={it.id} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
                <div className="flex gap-3">
                  {it.imageUrl ? (
                    <img src={it.imageUrl} alt={it.title} className="h-16 w-16 rounded-xl object-cover shrink-0 border border-slate-200" />
                  ) : (
                    <div className="h-16 w-16 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0 flex items-center justify-center text-[10px] text-slate-400">
                      بلا صورة
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-black truncate">{it.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      الأساسي: {formatNumber(it.basePriceSar)} ر.س · الهامش: {formatNumber(it.marginSar)} ر.س
                    </div>
                    <div className="text-[11px] text-teal-700 dark:text-teal-300 font-bold">
                      ربحي: {formatNumber(it.marketerProfitSar)} ر.س (يُحدّد من الإدارة)
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${it.active ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {it.active ? 'منشور ومعتمد' : 'بانتظار اعتماد الإدارة'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(it.id);
                      setTitle(it.title);
                      setGoodsId(it.goodsId);
                      setSourceUrl(it.sourceUrl);
                      setImageUrl(it.imageUrl);
                      setCategory(it.category);
                      setColorsStr(it.colors.join(', '));
                      setSizesStr(it.sizes.join(', '));
                      setBasePriceSar(String(it.basePriceSar));
                      setRegion(it.region);
                      setBadge(it.badge);
                      setNonRefundable(it.nonRefundable);
                      setNonRefundableReason(it.nonRefundableReason);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold"
                  >
                    <Pencil className="h-3 w-3" /> تعديل
                  </button>
                </div>
              </div>
            ))}
            {items.length === 0 && (
              <div className="sm:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-400">
                لا توجد منتجات في كتالوجك بعد
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl bg-teal-700 text-white p-5 space-y-2">
              <div className="text-xs opacity-90 flex items-center gap-1.5">
                <Wallet className="h-4 w-4" /> رصيد محفظتي المتاح
              </div>
              <div className="text-3xl font-black">{formatNumber(balanceSar)} ر.س</div>
              <button
                type="button"
                disabled={claiming}
                onClick={() => void handleClaimCommissions()}
                className="mt-2 w-full rounded-xl bg-white text-teal-800 py-2 text-xs font-black disabled:opacity-70"
              >
                {claiming ? 'جارٍ التحقق والتحويل...' : 'تحويل الأرباح المستحقة للمحفظة'}
              </button>
            </div>

            <form
              onSubmit={handleWithdrawRequest}
              className="md:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <h2 className="text-sm font-black">طلب سحب أرباح من المحفظة</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  placeholder="المبلغ المطلوب (ر.س)"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                />
                <input
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  placeholder="ملاحظة / طريقة الاستلام المفضلة"
                  value={withdrawNote}
                  onChange={(e) => setWithdrawNote(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={requestingWithdraw}
                className="rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {requestingWithdraw ? 'جارٍ الإرسال...' : 'إرسال طلب سحب للمحاسبة'}
              </button>
            </form>
          </div>

          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 text-sm font-black flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" /> عمولاتي المحمية بمهلة الـ 24 ساعة ({commissions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="p-3">الطلب</th>
                    <th className="p-3">الربح</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">العد التنازلي / الاستحقاق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {commissions.map((c) => {
                    const cd = formatCountdown(c.eligibleAt, nowMs);
                    return (
                      <tr key={c.id}>
                        <td className="p-3 font-black">#{c.orderNo}</td>
                        <td className="p-3 font-bold text-teal-700">{formatNumber(c.amountSar)} ر.س</td>
                        <td className="p-3">
                          {c.status === 'pending_24h' && (
                            <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">معلّق (مهلة 24س)</span>
                          )}
                          {c.status === 'credited' && (
                            <span className="rounded-lg bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">تم التحويل للمحفظة</span>
                          )}
                          {c.status === 'cancelled' && (
                            <span className="rounded-lg bg-rose-100 text-rose-800 px-2 py-0.5 text-[10px] font-bold">ملغى لإلغاء الطلب</span>
                          )}
                        </td>
                        <td className="p-3 text-[11px] font-bold">
                          {c.status === 'pending_24h' ? cd.label : formatTimestampAr(c.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                  {commissions.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-slate-400">لا توجد عمولات مسجّلة حتى الآن</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 text-sm font-black">
              حركات محفظتي ({transactions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60">
                  <tr>
                    <th className="p-3">النوع</th>
                    <th className="p-3">المبلغ</th>
                    <th className="p-3">البيان</th>
                    <th className="p-3">التاريخ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.map((t) => (
                    <tr key={t.id}>
                      <td className="p-3 font-bold">{t.type}</td>
                      <td className="p-3 font-black">{formatNumber(t.amountSar)} ر.س</td>
                      <td className="p-3">{t.reasonAr || '—'}</td>
                      <td className="p-3 text-[11px] text-slate-500">{formatTimestampAr(t.createdAt)}</td>
                    </tr>
                  ))}
                  {transactions.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-slate-400">لا توجد حركات مالية</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
