import React, { useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ImagePlus,
  LogIn,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { T } from '../../config/themeTokens';
import { resolveAuthWorkerUrl } from '../role_portal/rolePortalUtils';
import {
  getCurrentFirebaseIdToken,
  getSparkFirebase,
} from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  PRICE_MATCH_WORKER_URL,
  buildCustomerOrderPayload,
  computeCartTotals,
  extractSheinGoodsId,
  formatLocalMoney,
  rateForCurrency,
  roundMoney,
  type CurrencyRatesConfig,
  type CustomerCartItem,
  type CustomerCurrencyKey,
} from './customerCartStore';
import {
  DEFAULT_AUTH_WORKER_URL,
  normalizeYemeniPhoneInput,
} from './customerPortalUtils';

interface RealSheinCartTabProps {
  mode: 'shein' | 'cart';
  authUser: FirebaseUser | null;
  currency: CustomerCurrencyKey;
  rates: CurrencyRatesConfig;
  items: CustomerCartItem[];
  onChangeCurrency: (c: CustomerCurrencyKey) => void;
  onAddItem: (item: CustomerCartItem) => void;
  onUpdateQty: (lineId: string, delta: number) => void;
  onRemoveItem: (lineId: string) => void;
  onUpdateMatchedPrices: (updates: Map<string, { priceSar: number; status: string }>) => void;
  onClearCart: () => void;
  onNavigateTab: (tab: 'account' | 'orders' | 'cart' | 'shein') => void;
  onOrderCreated: (orderNo: string) => void;
}

async function fileToBase64(file: File): Promise<{ mimeType: string; dataBase64: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذّر تجهيز الصورة للتحليل');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  const [, b64] = dataUrl.split(',');
  if (!b64) throw new Error('تعذّر قراءة بيانات الصورة');
  return { mimeType: 'image/jpeg', dataBase64: b64 };
}

export const RealSheinCartTab: React.FC<RealSheinCartTabProps> = ({
  mode,
  authUser,
  currency,
  rates,
  items,
  onChangeCurrency,
  onAddItem,
  onUpdateQty,
  onRemoveItem,
  onUpdateMatchedPrices,
  onClearCart,
  onNavigateTab,
  onOrderCreated,
}) => {
  // SHEIN item form
  const [sheinUrl, setSheinUrl] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemPriceSar, setItemPriceSar] = useState('');
  const [itemColor, setItemColor] = useState('');
  const [itemSize, setItemSize] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemCustom, setItemCustom] = useState(false);

  // Price match screenshots
  const [matchFiles, setMatchFiles] = useState<File[]>([]);
  const [matching, setMatching] = useState(false);
  const [matchMsg, setMatchMsg] = useState('');
  const [matchErr, setMatchErr] = useState('');
  const [matchAuditId, setMatchAuditId] = useState('');

  // Config & profile
  const [freeThresholdSar, setFreeThresholdSar] = useState(300);
  const [deliveryFeeSar, setDeliveryFeeSar] = useState(10);
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [walletBalanceSar, setWalletBalanceSar] = useState<number>(0);

  // Checkout state
  const [city, setCity] = useState('تعز');
  const [district, setDistrict] = useState('');
  const [line, setLine] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [phone, setPhone] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [paymentPlan, setPaymentPlan] = useState<'full' | 'half_deferred'>('full');
  const [payMethod, setPayMethod] = useState<'bank' | 'wallet' | 'unpaid'>('bank');
  const [walletPin, setWalletPin] = useState('');
  const [senderName, setSenderName] = useState('');
  const [transferRef, setTransferRef] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');
  const [formMsg, setFormMsg] = useState('');

  useEffect(() => {
    void getSheinBridgeConfigCachedV3().then((cfg) => setR2WorkerUrl(cfg.r2WorkerUrl || ''));
    const fb = getSparkFirebase();
    if (!fb || !authUser) {
      setPhoneVerified(false);
      setWalletBalanceSar(0);
      return;
    }
    let active = true;
    void Promise.all([
      getDoc(doc(fb.db, 'users', authUser.uid)).catch(() => null),
      getDoc(doc(fb.db, 'wallets', authUser.uid)).catch(() => null),
      getDoc(doc(fb.db, 'app_config', 'driver_settings')).catch(() => null),
    ]).then(([uSnap, wSnap, dSnap]) => {
      if (!active) return;
      if (uSnap?.exists()) {
        const u = uSnap.data() as Record<string, unknown>;
        setPhoneVerified(u.phoneVerified === true);
        const name = String(u.fullName ?? u.displayName ?? '').trim() || [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
        if (name) {
          setReceiverName((prev) => prev || name);
          setSenderName((prev) => prev || name);
        }
        if (u.phone) setPhone((prev) => prev || String(u.phone));
        if (u.city) setCity((prev) => prev || String(u.city));
        if (u.addressLine) setAddressLine((prev) => prev || String(u.addressLine));
      }
      if (wSnap?.exists()) {
        setWalletBalanceSar(Number(wSnap.data()?.balanceSar ?? 0));
      }
      if (dSnap?.exists()) {
        const d = dSnap.data() as Record<string, unknown>;
        if (Number(d.freeDeliveryThresholdSar) > 0) {
          setFreeThresholdSar(Number(d.freeDeliveryThresholdSar));
        }
        if (d.defaultDeliveryFeeSar != null && Number(d.defaultDeliveryFeeSar) >= 0) {
          setDeliveryFeeSar(Number(d.defaultDeliveryFeeSar));
        }
      }
    });
    return () => {
      active = false;
    };
  }, [authUser]);

  const rate = rateForCurrency(currency, rates);
  const totals = useMemo(
    () =>
      computeCartTotals({
        items,
        currency,
        exchangeRate: rate,
        paymentPlan,
        freeDeliveryThresholdSar: freeThresholdSar,
        deliveryFeeSar,
      }),
    [items, currency, rate, paymentPlan, freeThresholdSar, deliveryFeeSar],
  );

  const hasNonRefundable = items.some((it) => it.nonRefundable === true);
  const freePct = freeThresholdSar > 0 ? Math.min(100, Math.round((totals.subtotalSar / freeThresholdSar) * 100)) : 0;

  const handleAddSheinItem = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(itemPriceSar);
    if (!itemTitle.trim() || !Number.isFinite(price) || price <= 0) return;
    const goodsId = extractSheinGoodsId(sheinUrl);
    onAddItem({
      lineId: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      goodsId,
      title: itemTitle.trim(),
      variant: [itemColor.trim(), itemSize.trim()].filter(Boolean).join(' / '),
      color: itemColor.trim(),
      size: itemSize.trim(),
      qty: Math.max(1, Math.min(99, Math.floor(Number(itemQty) || 1))),
      unitPriceSar: Math.round(price * 100) / 100,
      webPriceSar: Math.round(price * 100) / 100,
      imageUrl: '',
      productUrl: sheinUrl.trim().startsWith('http') ? sheinUrl.trim() : goodsId ? `https://m.shein.com/ar/pdsearch/${goodsId}/` : '',
      nonRefundable: itemCustom,
      nonRefundableReason: itemCustom ? 'قطعة مخصصة — غير قابلة للإرجاع أو الاستبدال' : '',
      source: 'shein',
    });
    setSheinUrl('');
    setItemTitle('');
    setItemPriceSar('');
    setItemColor('');
    setItemSize('');
    setItemQty('1');
    setItemCustom(false);
    setFormMsg('تمت إضافة القطعة إلى السلة ✓');
    window.setTimeout(() => setFormMsg(''), 2400);
  };

  const handleRunPriceMatch = async () => {
    if (items.length === 0) {
      setMatchErr('أضف قطعة واحدة على الأقل للسلة قبل تشغيل مطابقة الأسعار.');
      return;
    }
    if (matchFiles.length < 1 || matchFiles.length > 5) {
      setMatchErr('ارفع من 1 إلى 5 لقطات شاشة لسلة SHEIN بالريال السعودي.');
      return;
    }
    setMatching(true);
    setMatchErr('');
    setMatchMsg('');
    try {
      const encoded = await Promise.all(matchFiles.slice(0, 5).map(fileToBase64));
      const token = await getCurrentFirebaseIdToken();
      let deviceId = localStorage.getItem('ys_device_id') || '';
      if (deviceId.length < 8) {
        deviceId = `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('ys_device_id', deviceId);
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceId,
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(PRICE_MATCH_WORKER_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source: 'screenshot',
          deviceId,
          images: encoded,
          items: items.map((it) => ({
            lineId: it.lineId,
            goodsId: it.goodsId,
            title: it.title,
            variant: it.variant,
            qty: it.qty,
            webPrice: it.webPriceSar ?? it.unitPriceSar,
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        auditId?: string;
        matchedCount?: number;
        approvedTotalSar?: number;
        results?: Array<{ lineId?: string; appPrice?: number; unitPrice?: number; status?: string }>;
      };
      if (!res.ok) throw new Error(json.error || `تعذّرت المطابقة (${res.status})`);

      const updates = new Map<string, { priceSar: number; status: string }>();
      for (const r of json.results ?? []) {
        if (!r.lineId) continue;
        const p = Number(r.appPrice ?? r.unitPrice ?? 0);
        if (p > 0) updates.set(r.lineId, { priceSar: Math.round(p * 100) / 100, status: String(r.status ?? 'matched') });
      }
      if (updates.size > 0) onUpdateMatchedPrices(updates);
      if (json.auditId) setMatchAuditId(json.auditId);
      setMatchMsg(
        `تمت مطابقة ${json.matchedCount ?? updates.size} من ${items.length} عناصر${json.approvedTotalSar ? ` · الإجمالي المعتمد: ${Number(json.approvedTotalSar).toFixed(2)} SAR` : ''}`,
      );
    } catch (err) {
      setMatchErr(err instanceof Error ? err.message : 'تعذّر تشغيل مطابقة الأسعار');
    } finally {
      setMatching(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      onNavigateTab('account');
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;
    if (items.length === 0) {
      setCheckoutErr('السلة فارغة — أضف قطعاً أولاً.');
      return;
    }
    if (!receiverName.trim() || !phone.trim() || !city.trim()) {
      setCheckoutErr('أدخل الاسم، رقم الهاتف، والمدينة لإتمام الطلب.');
      return;
    }
    setSubmitting(true);
    setCheckoutErr('');
    try {
      const orderRef = doc(collection(fb.db, 'orders'));
      const orderId = orderRef.id;
      const orderNo = `YS-${new Date().getFullYear()}-${orderId.slice(-6).toUpperCase()}`;
      const phoneNorm = normalizeYemeniPhoneInput(phone);

      if (payMethod === 'wallet') {
        if (!phoneVerified) {
          throw new Error('يرجى توثيق هاتفك من تبويب «أنا» قبل استخدام المحفظة.');
        }
        if (!/^\d{4}$/.test(walletPin.trim())) {
          throw new Error('أدخل الرمز السري (PIN) المكوّن من 4 أرقام.');
        }
        const debitSar =
          paymentPlan === 'half_deferred'
            ? Math.round(totals.totalSar * 0.5 * 100) / 100
            : totals.totalSar;
        if (walletBalanceSar < debitSar) {
          throw new Error(`رصيد المحفظة (${walletBalanceSar.toFixed(2)} SAR) أقل من المطلوب (${debitSar.toFixed(2)} SAR).`);
        }
        const idToken = await getCurrentFirebaseIdToken();
        if (!idToken) throw new Error('انتهت الجلسة — أعد تسجيل الدخول.');
        const workerBase = (await resolveAuthWorkerUrl(fb.db)) || DEFAULT_AUTH_WORKER_URL;
        const orderData = buildCustomerOrderPayload({
          orderNo,
          uid: authUser.uid,
          customerEmail: authUser.email ?? '',
          customerName: receiverName,
          customerPhone: phone,
          customerPhoneNormalized: phoneNorm,
          city,
          district,
          line,
          addressLine,
          currency,
          exchangeRate: rate,
          rates,
          items,
          paymentPlan,
          deliveryFeeSar: totals.deliveryFeeSar,
          subtotalSar: totals.subtotalSar,
          totalSar: totals.totalSar,
          totalLocal: totals.totalLocal,
          upfrontDueLocal: totals.upfrontDueLocal,
          status: 'processing',
          walletUsedSar: debitSar,
          priceMatchAuditId: matchAuditId || undefined,
        });
        const res = await fetch(`${workerBase}/wallet-checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            checkoutRequestId: `web_${orderId}`,
            amountSar: debitSar,
            orderId,
            pin: walletPin.trim(),
            orderData,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'تعذّر الدفع من المحفظة.');
      } else if (payMethod === 'bank') {
        if (!proofFile) {
          throw new Error('أرفق صورة سند الحوالة البنكية.');
        }
        if (senderName.trim().length < 3) {
          throw new Error('أدخل اسم المرسِل (3 أحرف على الأقل).');
        }
        if (!r2WorkerUrl.trim()) {
          throw new Error('رابط Cloudflare R2 Worker غير مضبوط — لا يمكن رفع السند.');
        }
        const up = await uploadProofToR2({
          workerBaseUrl: r2WorkerUrl,
          folder: 'proof',
          docId: orderId,
          file: proofFile,
        });
        const dueAmount = roundMoney(totals.upfrontDueLocal, currency);
        const orderData = buildCustomerOrderPayload({
          orderNo,
          uid: authUser.uid,
          customerEmail: authUser.email ?? '',
          customerName: receiverName,
          customerPhone: phone,
          customerPhoneNormalized: phoneNorm,
          city,
          district,
          line,
          addressLine,
          currency,
          exchangeRate: rate,
          rates,
          items,
          paymentPlan,
          deliveryFeeSar: totals.deliveryFeeSar,
          subtotalSar: totals.subtotalSar,
          totalSar: totals.totalSar,
          totalLocal: totals.totalLocal,
          upfrontDueLocal: totals.upfrontDueLocal,
          status: 'verifying',
          walletUsedSar: 0,
          payment: {
            method: 'bank_transfer',
            senderName: senderName.trim(),
            amount: dueAmount,
            proofUrl: up.url,
            ...(transferRef.trim() ? { reference: transferRef.trim() } : {}),
          },
          priceMatchAuditId: matchAuditId || undefined,
        });
        const batch = writeBatch(fb.db);
        batch.set(orderRef, {
          ...orderData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const receiptRef = doc(collection(fb.db, 'orders', orderId, 'receipts'));
        batch.set(receiptRef, {
          source: 'customer',
          status: 'pending',
          customerId: authUser.uid,
          senderName: senderName.trim(),
          proofUrl: up.url,
          amountLocal: dueAmount,
          currency,
          ...(transferRef.trim() ? { reference: transferRef.trim() } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        // unpaid draft order (can be cancelled directly by customer via firestore.rules)
        const orderData = buildCustomerOrderPayload({
          orderNo,
          uid: authUser.uid,
          customerEmail: authUser.email ?? '',
          customerName: receiverName,
          customerPhone: phone,
          customerPhoneNormalized: phoneNorm,
          city,
          district,
          line,
          addressLine,
          currency,
          exchangeRate: rate,
          rates,
          items,
          paymentPlan,
          deliveryFeeSar: totals.deliveryFeeSar,
          subtotalSar: totals.subtotalSar,
          totalSar: totals.totalSar,
          totalLocal: totals.totalLocal,
          upfrontDueLocal: totals.upfrontDueLocal,
          status: 'unpaid',
          walletUsedSar: 0,
          priceMatchAuditId: matchAuditId || undefined,
        });
        const batch = writeBatch(fb.db);
        batch.set(orderRef, {
          ...orderData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      }

      onClearCart();
      setProofFile(null);
      setWalletPin('');
      setMatchFiles([]);
      setMatchAuditId('');
      onOrderCreated(orderNo);
    } catch (err) {
      setCheckoutErr(err instanceof Error ? err.message : 'تعذّر إنشاء الطلب');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-black text-t-ink">
          {mode === 'shein' ? <Store className="h-5 w-5 text-t-brand-ink" /> : <ShoppingCart className="h-5 w-5 text-t-brand-ink" />}
          {mode === 'shein' ? 'استيراد من SHEIN' : `السلة (${totals.piecesCount})`}
        </h1>
        <select
          value={currency}
          onChange={(e) => onChangeCurrency(e.target.value as CustomerCurrencyKey)}
          className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${T.input}`}
        >
          <option value="YER_S">ر.ي (جنوب) · {rates.southRate}</option>
          <option value="YER_N">ر.ي (شمال) · {rates.northRate}</option>
          <option value="SAR">ريال سعودي (SAR)</option>
        </select>
      </div>

      {/* SHEIN Importer Section */}
      {(mode === 'shein' || items.length === 0) && (
        <section className={`rounded-3xl border p-4 space-y-4 ${T.card}`}>
          <div className="space-y-1">
            <h2 className="text-sm font-black text-t-ink">أضف منتجاً من رابط SHEIN</h2>
            <p className="text-[11px] leading-relaxed text-t-muted">
              الصق رابط المنتج لاستخراج رقمه تلقائياً، ثم أدخل السعر بالريال السعودي. للتحقق الآلي من السلة الكاملة، ارفع لقطات الشاشة أدناه لمطابقتها عبر خادم <code className="font-mono">price_match_worker</code>.
            </p>
          </div>

          {formMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              {formMsg}
            </div>
          )}

          <form onSubmit={handleAddSheinItem} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              dir="ltr"
              value={sheinUrl}
              onChange={(e) => setSheinUrl(e.target.value)}
              placeholder="رابط أو رقم منتج SHEIN (اختياري)"
              className={`rounded-xl border px-3 py-2 text-xs sm:col-span-2 ${T.input}`}
            />
            <input
              required
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder="اسم المنتج *"
              className={`rounded-xl border px-3 py-2 text-xs ${T.input}`}
            />
            <input
              required
              type="number"
              step="0.01"
              min="0.1"
              dir="ltr"
              value={itemPriceSar}
              onChange={(e) => setItemPriceSar(e.target.value)}
              placeholder="السعر بالريال السعودي (SAR) *"
              className={`rounded-xl border px-3 py-2 text-xs ${T.input}`}
            />
            <input
              value={itemColor}
              onChange={(e) => setItemColor(e.target.value)}
              placeholder="اللون (اختياري)"
              className={`rounded-xl border px-3 py-2 text-xs ${T.input}`}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={itemSize}
                onChange={(e) => setItemSize(e.target.value)}
                placeholder="المقاس"
                className={`rounded-xl border px-3 py-2 text-xs ${T.input}`}
              />
              <input
                type="number"
                min="1"
                max="99"
                dir="ltr"
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                placeholder="الكمية"
                className={`rounded-xl border px-3 py-2 text-xs ${T.input}`}
              />
            </div>
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-bold text-t-ink-soft cursor-pointer">
              <input
                type="checkbox"
                checked={itemCustom}
                onChange={(e) => setItemCustom(e.target.checked)}
              />
              <span>قطعة مخصصة / طلب خاص (غير قابلة للإرجاع أو الاستبدال)</span>
            </label>
            <button
              type="submit"
              className={`sm:col-span-2 flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-black ${T.brandBtn}`}
            >
              <Plus className="h-4 w-4" />
              <span>أضف للسلة</span>
            </button>
          </form>

          {/* Screenshot Price Match */}
          <div className="border-t border-t-border pt-3 space-y-2.5">
            <div className="text-xs font-black text-t-ink flex items-center gap-1.5">
              <ImagePlus className="h-4 w-4 text-t-brand-ink" />
              مطابقة أسعار السلة عبر لقطات الشاشة (1–5 صور)
            </div>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setMatchFiles(Array.from(e.target.files ?? []).slice(0, 5))}
              className="text-xs"
            />
            {matchErr && <div className="text-xs font-bold text-rose-600">{matchErr}</div>}
            {matchMsg && <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{matchMsg}</div>}
            <button
              type="button"
              disabled={matching || matchFiles.length === 0 || items.length === 0}
              onClick={() => void handleRunPriceMatch()}
              className="rounded-xl border border-t-border bg-t-surface px-4 py-2 text-xs font-black text-t-ink disabled:opacity-50"
            >
              {matching ? 'جارٍ مطابقة الأسعار...' : 'تشغيل مطابقة الأسعار'}
            </button>
          </div>
        </section>
      )}

      {/* Custom non-refundable notice */}
      {hasNonRefundable && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            تحتوي سلتك على قطعة مخصصة: وفق سياسة الاسترجاع (refund_policy)، القطع المخصصة غير قابلة للإرجاع أو الاستبدال بعد تأكيد الشراء.
          </span>
        </div>
      )}

      {/* Cart Items */}
      {items.length > 0 && (
        <section className={`rounded-3xl border p-4 space-y-3 ${T.card}`}>
          {/* Free Delivery Bar */}
          <div className="rounded-2xl bg-t-surface p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="flex items-center gap-1.5 text-t-ink">
                <Truck className="h-4 w-4 text-t-brand-ink" />
                {totals.qualifiesFreeDelivery
                  ? 'مبروك! تأهّل طلبك للتوصيل المجاني داخل المدينة'
                  : `أضف ${totals.remainingForFreeDeliverySar.toFixed(2)} SAR للتوصيل المجاني`}
              </span>
              <span dir="ltr" className="text-[11px] text-t-muted">{freePct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-t-border">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all"
                style={{ width: `${freePct}%` }}
              />
            </div>
          </div>

          <div className="divide-y divide-t-border">
            {items.map((it) => (
              <div key={it.lineId} className="flex items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-black text-t-ink truncate">{it.title}</div>
                  <div className="text-[11px] text-t-muted">
                    {[it.variant, it.goodsId ? `#${it.goodsId}` : ''].filter(Boolean).join(' · ')}
                  </div>
                  {it.nonRefundable && (
                    <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                      مخصصة — غير قابلة للإرجاع
                    </span>
                  )}
                  <div className="font-bold text-t-brand-ink">
                    {formatLocalMoney(it.unitPriceSar * rate, currency)} ({it.unitPriceSar.toFixed(2)} SAR)
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateQty(it.lineId, -1)}
                    className="rounded-lg border border-t-border p-1"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-6 text-center font-black">{it.qty}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateQty(it.lineId, 1)}
                    className="rounded-lg border border-t-border p-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(it.lineId)}
                    className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-t-border pt-3 space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-t-muted">المجموع الفرعي:</span><span dir="ltr" className="font-bold">{totals.subtotalSar.toFixed(2)} SAR</span></div>
            <div className="flex justify-between"><span className="text-t-muted">رسوم التوصيل:</span><span dir="ltr" className="font-bold">{totals.deliveryFeeSar === 0 ? 'مجاني' : `${totals.deliveryFeeSar.toFixed(2)} SAR`}</span></div>
            <div className="flex justify-between text-sm font-black text-t-ink pt-1">
              <span>الإجمالي:</span>
              <span>{formatLocalMoney(totals.totalLocal, currency)}</span>
            </div>
            {paymentPlan === 'half_deferred' && (
              <div className="flex justify-between text-xs font-bold text-amber-700 dark:text-amber-300">
                <span>دفعة مقدّمة (50%):</span>
                <span>{formatLocalMoney(totals.upfrontDueLocal, currency)}</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Checkout Form */}
      {items.length > 0 && (
        <section className={`rounded-3xl border p-4 space-y-4 ${T.card}`}>
          <h2 className="text-sm font-black text-t-ink">إتمام الطلب</h2>

          {!authUser ? (
            <div className="text-center space-y-3 py-3">
              <p className="text-xs font-bold text-t-ink-soft">
                سجّل الدخول برقم هاتفك أولاً لإتمام الطلب ومتابعته.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-black ${T.brandBtn}`}
              >
                <LogIn className="h-4 w-4" />
                <span>الذهاب لتسجيل الدخول</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleCheckout} className="space-y-3.5">
              {checkoutErr && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                  {checkoutErr}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input required value={receiverName} onChange={(e) => setReceiverName(e.target.value)} placeholder="اسم المستلم *" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                <input required dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم الهاتف *" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                <input required value={city} onChange={(e) => setCity(e.target.value)} placeholder="المدينة *" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="الحي / المديرية" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="خط السير / المربع" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                <input value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="وصف العنوان التفصيلي" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentPlan('full')}
                  className={`rounded-xl border py-2 text-xs font-black ${paymentPlan === 'full' ? T.brandBtn : 'border-t-border text-t-ink-soft'}`}
                >
                  دفع كامل (100%)
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentPlan('half_deferred')}
                  className={`rounded-xl border py-2 text-xs font-black ${paymentPlan === 'half_deferred' ? T.brandBtn : 'border-t-border text-t-ink-soft'}`}
                >
                  نصف الآن / نصف آجل (50%)
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setPayMethod('bank')}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 font-bold ${payMethod === 'bank' ? 'border-violet-600 bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200' : 'border-t-border text-t-ink-soft'}`}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>حوالة بنكية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethod('wallet')}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 font-bold ${payMethod === 'wallet' ? 'border-violet-600 bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200' : 'border-t-border text-t-ink-soft'}`}
                >
                  <Wallet className="h-4 w-4" />
                  <span>المحفظة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPayMethod('unpaid')}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 font-bold ${payMethod === 'unpaid' ? 'border-violet-600 bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-200' : 'border-t-border text-t-ink-soft'}`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>حجز غير مدفوع</span>
                </button>
              </div>

              {payMethod === 'wallet' && !phoneVerified && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900 space-y-2 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    <span>يرجى توثيق هاتفك من الحساب لاستخدام المحفظة.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('account')}
                    className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white"
                  >
                    فتح توثيق الهاتف (OTP / واتساب)
                  </button>
                </div>
              )}

              {payMethod === 'wallet' && phoneVerified && (
                <div className="space-y-2">
                  <div className="text-xs text-t-ink-soft">
                    الرصيد المتاح: <b dir="ltr">{walletBalanceSar.toFixed(2)} SAR</b>
                  </div>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    dir="ltr"
                    required
                    value={walletPin}
                    onChange={(e) => setWalletPin(e.target.value)}
                    placeholder="أدخل الرمز السري (PIN) من 4 أرقام"
                    className={`w-full rounded-xl border px-3 py-2 text-xs ${T.input}`}
                  />
                </div>
              )}

              {payMethod === 'bank' && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input required value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="اسم المرسِل *" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                  <input value={transferRef} onChange={(e) => setTransferRef(e.target.value)} placeholder="رقم المرجع (اختياري)" className={`rounded-xl border px-3 py-2 text-xs ${T.input}`} />
                  <label className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-t-border px-3 py-2 text-xs cursor-pointer">
                    <span className="font-bold text-t-ink-soft">صورة سند الحوالة (≤ 150 KB عبر R2) *:</span>
                    <input type="file" accept="image/*" onChange={(e) => setProofFile(e.target.files?.[0] ?? null)} />
                    {proofFile && <span className="font-bold text-emerald-700">{proofFile.name}</span>}
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || (payMethod === 'wallet' && !phoneVerified)}
                className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-black shadow-sm disabled:opacity-50 ${T.brandBtn}`}
              >
                {submitting ? 'جارٍ إرسال الطلب...' : 'تأكيد وإرسال الطلب'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
};
