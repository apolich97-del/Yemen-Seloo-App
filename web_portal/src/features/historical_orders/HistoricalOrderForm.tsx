import React, { useMemo, useState } from 'react';
import {
  Timestamp,
  doc,
  runTransaction,
  serverTimestamp,
  collection,
} from 'firebase/firestore';
import { ArrowRight, Camera, CheckCircle2, Lock, AlertTriangle } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  DEFAULT_RATES,
  HISTORICAL_ALLOWED_STATUSES,
  HistoricalCurrency,
  HistoricalStatus,
  computeHistoricalTotals,
  extractSkuLast4FromText,
  last4FromSku,
  normalizePreviousOrderRef,
  normalizeYemenPhoneDigits,
} from './historicalOrderUtils';

interface HistoricalOrderFormProps {
  onBack: () => void;
  onSaved?: (orderId: string, orderNo: string) => void;
}

const LAST_CUR_KEY = 'ys_hist_last_currency';

export const HistoricalOrderForm: React.FC<HistoricalOrderFormProps> = ({ onBack, onSaved }) => {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [city, setCity] = useState('تعز');
  const [addressLine, setAddressLine] = useState('');
  const [previousOrderRef, setPreviousOrderRef] = useState('');
  const [historicalDate, setHistoricalDate] = useState(() => {
    const d = new Date(Date.now() - 7 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [status, setStatus] = useState<HistoricalStatus>('verifying');
  const [currency, setCurrency] = useState<HistoricalCurrency>(() => {
    try {
      const saved = localStorage.getItem(LAST_CUR_KEY) as HistoricalCurrency | null;
      if (saved && saved in DEFAULT_RATES) return saved;
    } catch {}
    return 'north';
  });
  const [totalSarStr, setTotalSarStr] = useState('');
  const [paidLocalStr, setPaidLocalStr] = useState('0');
  const [manualLocalStr, setManualLocalStr] = useState('');
  const [confirmDiff, setConfirmDiff] = useState(false);
  const [linksText, setLinksText] = useState('');
  const [paymentMethodInitial, setPaymentMethodInitial] = useState('');
  const [sourceChannel, setSourceChannel] = useState('');
  const [historicalNotes, setHistoricalNotes] = useState('');
  const [cartSnapshotUrl, setCartSnapshotUrl] = useState('');
  const [barcodeProbe, setBarcodeProbe] = useState('');
  const [barcodeProbeMsg, setBarcodeProbeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const normalizedRef = useMemo(
    () => normalizePreviousOrderRef(previousOrderRef),
    [previousOrderRef]
  );

  const extractedSkus = useMemo(() => extractSkuLast4FromText(linksText), [linksText]);

  const totals = useMemo(() => {
    const totalSar = Number(totalSarStr) || 0;
    const paidTotalLocal = Number(paidLocalStr) || 0;
    const manualParsed = manualLocalStr.trim() ? Number(manualLocalStr) : null;
    return computeHistoricalTotals({
      totalSar,
      paidTotalLocal,
      currency,
      exchangeRate: DEFAULT_RATES[currency],
      manualTotalLocal: manualParsed,
    });
  }, [totalSarStr, paidLocalStr, manualLocalStr, currency]);

  const handleGenerateLegacy = async () => {
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) {
      setFeedback({ type: 'err', text: 'يرجى تسجيل الدخول في بوابة العمليات V3.1 أولاً.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const counterRef = doc(fb.db, 'counters', 'legacy_refs');
      const generated = await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(counterRef);
        const next = Number(snap.data()?.value ?? 0) + 1;
        tx.set(counterRef, { value: next }, { merge: true });
        return `LEGACY-${String(next).padStart(3, '0')}`;
      });
      setPreviousOrderRef(generated);
    } catch (err) {
      setFeedback({ type: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBarcodeProbe = () => {
    const l4 = last4FromSku(barcodeProbe);
    if (!l4) {
      setBarcodeProbeMsg({ ok: false, text: 'أدخل رمز SKU أو باركود صالحاً (4 أحرف/أرقام على الأقل).' });
      return;
    }
    const ok = extractedSkus.includes(l4);
    setBarcodeProbeMsg({
      ok,
      text: ok
        ? `✅ تطابق مؤكد: آخر 4 أرقام (${l4}) موجودة في قائمة skuLast4`
        : `❌ عدم تطابق: (${l4}) غير موجود ضمن [${extractedSkus.join(', ') || 'فارغ'}]`,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!HISTORICAL_ALLOWED_STATUSES.includes(status)) {
      setFeedback({ type: 'err', text: 'الحالة غير مسموحة للطلب التاريخي.' });
      return;
    }
    const normPhone = normalizeYemenPhoneDigits(customerPhone);
    if (!customerName.trim() || normPhone.length < 9 || !city.trim() || !addressLine.trim()) {
      setFeedback({ type: 'err', text: 'يرجى إكمال الاسم، الجوال الصحيح، المدينة والعنوان.' });
      return;
    }
    if (!normalizedRef) {
      setFeedback({ type: 'err', text: 'رقم الطلب السابق إلزامي.' });
      return;
    }
    if (extractedSkus.length === 0) {
      setFeedback({
        type: 'err',
        text: 'تعذر استخراج آخر 4 أرقام من SKU الفعلي للروابط (لا يُستخدم goodsId).',
      });
      return;
    }
    const totalSar = Number(totalSarStr) || 0;
    const paidLocal = Number(paidLocalStr) || 0;
    if (totalSar <= 0 || paidLocal < 0) {
      setFeedback({ type: 'err', text: 'تحقق من قيم الإجمالي (SAR) والمدفوع.' });
      return;
    }
    if (totals.requiresDiffConfirmation && !confirmDiff) {
      setFeedback({
        type: 'err',
        text: `الفرق ${(totals.diffRatio * 100).toFixed(1)}% يتجاوز 20%. يرجى تأكيد مربع الموافقة.`,
      });
      return;
    }

    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) {
      setFeedback({ type: 'err', text: 'يرجى تسجيل الدخول في بوابة العمليات V3.1 أولاً.' });
      return;
    }

    setBusy(true);
    try {
      const uid = fb.auth.currentUser.uid;
      const staffName = fb.auth.currentUser.email || 'موظف';
      const orderRef = doc(collection(fb.db, 'orders'));
      const lockRef = doc(fb.db, 'previous_order_refs', normalizedRef);
      const histDate = Timestamp.fromDate(new Date(`${historicalDate}T12:00:00Z`));
      const links = linksText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      await runTransaction(fb.db, async (tx) => {
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists()) {
          throw new Error(`رقم الطلب السابق ${previousOrderRef.trim()} مستخدم بالفعل — اختر رقماً آخر`);
        }
        tx.set(lockRef, {
          orderId: orderRef.id,
          previousOrderRef: previousOrderRef.trim(),
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
        tx.set(orderRef, {
          orderNo: normalizedRef,
          userId: `external_${normPhone}`,
          isExternalOrder: true,
          isHistorical: true,
          historicalDate: histDate,
          previousOrderRef: previousOrderRef.trim(),
          previousOrderRefNormalized: normalizedRef,
          historicalNotes: historicalNotes.trim(),
          paymentMethodInitial: paymentMethodInitial.trim(),
          sourceChannel: sourceChannel.trim(),
          skippedInDailyStats: true,
          manualTotalLocalOverride: totals.manualTotalLocalOverride,
          skuLast4List: extractedSkus,
          ...(cartSnapshotUrl.trim() ? { orderSummaryImageUrl: cartSnapshotUrl.trim() } : {}),
          externalSource: sourceChannel.trim() || 'historical',
          createdByStaffUid: uid,
          createdByStaffName: staffName,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerPhoneNormalized: normPhone,
          currency,
          exchangeRate: totals.exchangeRate,
          subtotalSar: totalSar,
          shippingFeeSar: 0,
          serviceFeeSar: 0,
          deliveryFeeSar: 0,
          discountSar: 0,
          totalSar,
          totalLocal: totals.totalLocal,
          paymentPlan: totals.paymentPlan,
          upfrontDueLocal: totals.totalLocal,
          paidTotalLocal: paidLocal,
          remainingLocal: totals.remainingLocal,
          address: {
            id: `hist_${Date.now()}`,
            label: 'طلب سابق',
            city: city.trim(),
            district: '',
            line: addressLine.trim(),
            phone: customerPhone.trim(),
            receiverName: customerName.trim(),
          },
          status,
          items: links.length
            ? links.map((url, idx) => ({
                goodsId: '',
                sku: extractedSkus[idx] ? `HIST-${extractedSkus[idx]}` : '',
                title: `قطعة طلب سابق #${idx + 1}`,
                imageUrl: '',
                qty: 1,
                unitPriceSar: 0,
                productUrl: url,
              }))
            : [
                {
                  goodsId: '',
                  sku: `HIST-${extractedSkus[0]}`,
                  title: `طلب سابق ${previousOrderRef.trim()}`,
                  imageUrl: '',
                  qty: 1,
                  unitPriceSar: totalSar,
                  productUrl: '',
                },
              ],
          timeline: [
            {
              status,
              at: histDate,
              byName: staffName,
              note: `طلب سابق (مؤرشف) — ${previousOrderRef.trim()}`,
            },
          ],
          revision: 1,
          editingLocked: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      try {
        localStorage.setItem(LAST_CUR_KEY, currency);
      } catch {}
      setFeedback({ type: 'ok', text: `تم حفظ الطلب السابق بنجاح (${normalizedRef}).` });
      onSaved?.(orderRef.id, normalizedRef);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl border border-slate-300 dark:border-slate-700 p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-lg font-black">إدخال طلب سابق (تاريخي)</h1>
            <p className="text-xs text-slate-500">سعر الطلب يُثبّت نهائياً وقت الاعتماد ويُستبعد من daily_stats.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="اسم العميل *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="جوال العميل *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="المدينة *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="العنوان *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <input value={previousOrderRef} onChange={(e) => setPreviousOrderRef(e.target.value)} placeholder="رقم الطلب السابق *" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
              {normalizedRef && <p className="mt-1 text-[11px] text-slate-500">المطبَّع: {normalizedRef}</p>}
            </div>
            <button type="button" onClick={handleGenerateLegacy} disabled={busy} className="rounded-xl border border-emerald-600 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              توليد LEGACY-XXX
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="date" value={historicalDate} onChange={(e) => setHistoricalDate(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <select value={status} onChange={(e) => setStatus(e.target.value as HistoricalStatus)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm">
              <option value="verifying">verifying (قيد المراجعة)</option>
              <option value="processing">processing (جاري التجهيز)</option>
              <option value="shipped">shipped (تم الشحن)</option>
              <option value="outForDelivery">outForDelivery (جاري التوصيل)</option>
            </select>
            <select value={currency} onChange={(e) => { setCurrency(e.target.value as HistoricalCurrency); setConfirmDiff(false); }} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm">
              <option value="north">شمال (north)</option>
              <option value="south">جنوب (south)</option>
              <option value="sar">ريال سعودي (sar)</option>
              <option value="usd">دولار (usd)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="number" step="0.01" value={totalSarStr} onChange={(e) => { setTotalSarStr(e.target.value); setConfirmDiff(false); }} placeholder="الإجمالي (SAR) *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input type="number" step="0.01" value={paidLocalStr} onChange={(e) => setPaidLocalStr(e.target.value)} placeholder={`المدفوع (${currency}) *`} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input type="number" step="0.01" value={manualLocalStr} onChange={(e) => { setManualLocalStr(e.target.value); setConfirmDiff(false); }} placeholder="totalLocal يدوي (اختياري)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Lock className="h-3.5 w-3.5" />
            <span>
              المحسوب تلقائياً: {totals.autoTotalLocal} {currency} · المتبقي: {totals.remainingLocal} {currency} · الخطة: {totals.paymentPlan}
            </span>
          </div>

          {totals.requiresDiffConfirmation && (
            <div className="rounded-xl border border-amber-500 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2 text-xs">
              <div className="flex items-start gap-2 font-bold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  القيمة المدخلة تختلف كثيراً عن سعر الصرف الحالي (الفرق: {(totals.diffRatio * 100).toFixed(1)}%). تأكد أنها سعر الطلب الأصلي وليس خطأ إدخال.
                </span>
              </div>
              <label className="flex items-center gap-2 font-bold">
                <input type="checkbox" checked={confirmDiff} onChange={(e) => setConfirmDiff(e.target.checked)} />
                <span>أؤكد أن هذا هو السعر الفعلي للطلب وقت اعتماده.</span>
              </label>
            </div>
          )}

          <textarea value={linksText} onChange={(e) => setLinksText(e.target.value)} rows={3} placeholder="روابط شي إن (onelink / shc=) أو نصوص تحوي SKU — رابط في كل سطر *" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
            skuLast4 المستخرجة ({extractedSkus.length}): {extractedSkus.join(', ') || 'لم يُستخرج بعد'}
          </p>

          <div className="flex gap-2">
            <input value={barcodeProbe} onChange={(e) => setBarcodeProbe(e.target.value)} placeholder="اختبر الباركود / SKU قبل الحفظ" className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <button type="button" onClick={handleBarcodeProbe} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold">
              <Camera className="h-4 w-4" />
              اختبر الباركود
            </button>
          </div>
          {barcodeProbeMsg && (
            <p className={`text-xs font-bold ${barcodeProbeMsg.ok ? 'text-emerald-600' : 'text-rose-600'}`}>
              {barcodeProbeMsg.text}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input value={paymentMethodInitial} onChange={(e) => setPaymentMethodInitial(e.target.value)} placeholder="طريقة الدفع المبدئية (كريمي / كاش / محفظة)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={sourceChannel} onChange={(e) => setSourceChannel(e.target.value)} placeholder="قناة المصدر (اختياري)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          </div>
          <input value={cartSnapshotUrl} onChange={(e) => setCartSnapshotUrl(e.target.value)} placeholder="رابط لقطة سلة شي إن (اختياري)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          <textarea value={historicalNotes} onChange={(e) => setHistoricalNotes(e.target.value)} rows={2} placeholder="ملاحظات تاريخية (اختياري)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />

          {feedback && (
            <div className={`rounded-xl p-3 text-xs font-bold ${feedback.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
              {feedback.type === 'ok' && <CheckCircle2 className="inline h-4 w-4 ml-1" />}
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || (totals.requiresDiffConfirmation && !confirmDiff)}
            className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-black text-white disabled:opacity-50"
          >
            {busy ? 'جارٍ الحفظ الذرّي…' : 'حفظ الطلب السابق'}
          </button>
        </form>
      </div>
    </div>
  );
};
