import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Copy,
  Edit3,
  ImagePlus,
  MapPin,
  Moon,
  Sun,
  Truck,
  Upload,
  UserCheck,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  accountsForCurrency,
  formatMoney,
  getAccountNoteAr,
  roundMoney,
  sanitizeImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import type { PaymentAccount, TransferVerificationResult } from '../types/seloo';
import { AddressFormModal } from './AddressFormModal';
import { BrandLogo } from './BrandLogo';
import { TransferVerificationBox } from './TransferVerificationBox';
import { readAndNormalizeReceiptFile } from '../services/transferVerifyService';

export const PaymentScreen: React.FC = () => {
  const {
    checkoutDraft,
    orders,
    selectedOrderId,
    settings,
    createOrderWithPayment,
    submitPaymentForOrder,
    updateCheckoutDraftAddress,
    updateOrderDeliveryAddress,
    findDuplicateTransferRef,
    openSubView,
    triggerActionGuide,
    showToast,
    theme,
    toggleTheme,
  } = useSeloo();

  const existingOrder = useMemo(
    () => (selectedOrderId ? orders.find((o) => o.id === selectedOrderId) || null : null),
    [orders, selectedOrderId],
  );

  const activeCurrency = checkoutDraft?.currency ?? existingOrder?.currency ?? 'north';
  const activePlan =
    checkoutDraft?.paymentPlan ?? existingOrder?.paymentPlan ?? 'full';
  const shippingDetails = checkoutDraft?.shippingDetails ?? existingOrder?.shippingDetails;

  const walletDeductedLocal =
    checkoutDraft?.walletDeductedLocal ?? existingOrder?.walletDeductedLocal ?? 0;

  const grossTotalLocal = checkoutDraft
    ? checkoutDraft.estimate.totalLocal +
      (checkoutDraft.commission ? checkoutDraft.commission.totalLocal : 0)
    : existingOrder?.totalLocal ?? 0;

  const fullTotalLocal = Math.max(
    0,
    roundMoney(grossTotalLocal - walletDeductedLocal, activeCurrency),
  );

  const dueNowLocal = checkoutDraft
    ? activePlan === 'half_deferred'
      ? roundMoney(
          fullTotalLocal * ((settings.deferredUpfrontPercent || 50) / 100),
          activeCurrency,
        )
      : fullTotalLocal
    : existingOrder?.remainingLocal ?? fullTotalLocal;

  const remainingAfterUpfront = Math.max(
    0,
    roundMoney(fullTotalLocal - dueNowLocal, activeCurrency),
  );

  const accounts = useMemo(() => accountsForCurrency(activeCurrency), [activeCurrency]);
  const [selectedAccount, setSelectedAccount] = useState<PaymentAccount | null>(
    accounts[0] ?? null,
  );
  const [selectedNumber, setSelectedNumber] = useState<string>(
    accounts[0]?.numbers[0] ?? '',
  );

  const [senderName, setSenderName] = useState(
    () => existingOrder?.payment?.senderName || '',
  );
  const [refNo, setRefNo] = useState(() => existingOrder?.payment?.refNo || '');
  const [amount, setAmount] = useState(
    dueNowLocal > 0 ? String(roundMoney(dueNowLocal, activeCurrency)) : '',
  );
  const [amountEdited, setAmountEdited] = useState(false);
  const [note, setNote] = useState(() => existingOrder?.payment?.note || '');
  const [proofUrl, setProofUrl] = useState(() => existingOrder?.payment?.proofUrl || '');
  const [verification, setVerification] = useState<TransferVerificationResult | null>(
    () => existingOrder?.payment?.verification ?? null,
  );
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [slipZoomOpen, setSlipZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState<1 | 1.5 | 2>(1);

  useEffect(() => {
    if (!selectedAccount || !accounts.some((a) => a.id === selectedAccount.id)) {
      const next = accounts[0] ?? null;
      setSelectedAccount(next);
      setSelectedNumber(next?.numbers[0] ?? '');
    }
  }, [accounts, selectedAccount]);

  useEffect(() => {
    if (!amountEdited) {
      setAmount(dueNowLocal > 0 ? String(roundMoney(dueNowLocal, activeCurrency)) : '');
    }
  }, [activeCurrency, amountEdited, dueNowLocal]);

  const activeAddress = checkoutDraft?.address ?? existingOrder?.address ?? null;

  const duplicateMatch = useMemo(
    () => findDuplicateTransferRef(refNo, existingOrder?.id),
    [existingOrder?.id, findDuplicateTransferRef, refNo],
  );

  const handleSelectAccount = (acc: PaymentAccount) => {
    setSelectedAccount(acc);
    setSelectedNumber(acc.numbers[0] ?? '');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const normalized = await readAndNormalizeReceiptFile(file);
      if (!normalized.ok) {
        showToast(normalized.error, 'error');
        return;
      }
      const safeUrl = sanitizeImageUrl(normalized.dataUrl);
      if (!safeUrl) {
        showToast('تعذر قبول هذه الصورة، اختر صورة بصيغة JPG أو PNG أو WEBP', 'error');
        return;
      }
      setProofUrl(safeUrl);
      setVerification(null);
      showToast('تم إرفاق صورة إشعار الحوالة — يمكنك فحص المطابقة الآن', 'success');
    } catch {
      showToast('تعذر قراءة ملف الصورة المختار — حاول مجدداً', 'error');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) {
      showToast('اختر حساب التحويل أولاً', 'error');
      return;
    }
    if (senderName.trim().length < 3) {
      showToast('أدخل اسم المرسل كاملاً', 'error');
      return;
    }
    if (refNo.trim().length < 3) {
      showToast('أدخل رقم العملية المرجعي', 'error');
      return;
    }
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showToast('أدخل مبلغاً صحيحاً', 'error');
      return;
    }

    if (!acceptedTerms) {
      showToast('يرجى الموافقة على سياسة يمن سيلو للمتابعة.', 'error');
      return;
    }
    const payment = {
      accountId: selectedAccount.id,
      accountNumber: selectedNumber || selectedAccount.numbers[0],
      senderName: senderName.trim(),
      refNo: refNo.trim(),
      note: note.trim(),
      proofUrl,
      amount: parsedAmount,
      submittedAt: new Date().toISOString(),
      termsAcceptedAt: new Date().toISOString(),
      verification,
    };

    if (checkoutDraft) {
      createOrderWithPayment({ draft: checkoutDraft, payment });
    } else if (existingOrder) {
      submitPaymentForOrder(existingOrder.id, payment);
      openSubView('orderConfirm');
    }
  };

  const inputCls = `w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`;

  return (
    <div className={`min-h-screen pb-12 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={() => openSubView(checkoutDraft ? 'checkout' : 'orderDetail')}
          className="rounded-xl p-2 text-t-ink hover:bg-t-surface-muted"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold text-t-ink">
            الدفع وتأكيد الحوالة
          </span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="rounded-xl p-2 text-t-ink transition hover:bg-t-surface-muted"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <div className="rounded-2xl border-2 border-[#D4AF37]/85 bg-gradient-to-l from-[#7C3AED] via-[#6D28D9] to-[#5B21B6] p-4 text-white shadow-md dark:border-[#FBBF24]/70 dark:from-[#36169E] dark:via-[#25116E] dark:to-[#170A46]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-white/80">
              {activePlan === 'half_deferred'
                ? 'المبلغ المطلوب تحويله الآن (50% — طلب آجل)'
                : 'المبلغ المطلوب تحويله (دفع كامل)'}
            </div>
            {activePlan === 'half_deferred' && (
              <span className="rounded-lg bg-amber-400/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                آجل 50%
              </span>
            )}
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums">
            {formatMoney(dueNowLocal, activeCurrency)}
          </div>
          {activePlan === 'half_deferred' && (
            <div className="mt-1 text-[11px] text-amber-200 tabular-nums">
              المتبقي لاحقاً: {formatMoney(remainingAfterUpfront, activeCurrency)} (من أصل{' '}
              {formatMoney(fullTotalLocal, activeCurrency)})
            </div>
          )}
          <div className="mt-1 text-[11px] text-white/80">
            باسم: عبدالله عبدالعالم عبدالله · حوّل ثم أرفق بيانات الحوالة أدناه
          </div>
        </div>

        {/* Inline Delivery Address Review & Edit before Payment — Always shown */}
        <div className={`flex items-start justify-between gap-2.5 rounded-2xl p-3 text-xs ${T.card}`}>
          <div className="flex items-start gap-2 min-w-0">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-t-brand-accent" />
            {activeAddress && activeAddress.city ? (
              <div className="min-w-0">
                <div className="font-extrabold text-t-ink">
                  عنوان التوصيل: {activeAddress.city}
                  {activeAddress.district ? ` — ${activeAddress.district}` : ''}
                </div>
                <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                  {activeAddress.line} · {activeAddress.receiverName} ({activeAddress.phone})
                </div>
              </div>
            ) : (
              <div className="min-w-0">
                <div className="font-extrabold text-amber-700 dark:text-amber-300">
                  لم يُحدد عنوان توصيل حتى الآن
                </div>
                <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                  أضف عنوان التوصيل واسم المستلم قبل إرسال الحوالة
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setAddressModalOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-t-border bg-t-surface px-2.5 py-1.5 text-[11px] font-bold text-t-brand-accent hover:bg-t-surface-muted"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{activeAddress && activeAddress.city ? 'تعديل العنوان' : 'إضافة عنوان توصيل'}</span>
          </button>
        </div>

        {shippingDetails && (
          <div className={`flex items-center gap-2.5 rounded-2xl p-3 text-xs ${T.surface}`}>
            {shippingDetails.method === 'governorate_office' ? (
              <Building2 className="h-4 w-4 shrink-0 text-t-brand-accent" />
            ) : shippingDetails.method === 'customer_driver' ? (
              <UserCheck className="h-4 w-4 shrink-0 text-t-brand-accent" />
            ) : (
              <Truck className="h-4 w-4 shrink-0 text-t-brand-accent" />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-extrabold text-t-ink">
                {shippingDetails.method === 'governorate_office'
                  ? `شحن للمحافظات · ${shippingDetails.governorate || 'محافظة يمنية'} (${shippingDetails.transportCompany || 'مكتب نقل'})`
                  : shippingDetails.method === 'customer_driver'
                  ? `استلام عبر سائقك الخاص · ${shippingDetails.driverName || 'سائق'} (${shippingDetails.driverPhone || ''})`
                  : 'توصيل محلي مباشر داخل المدينة'}
              </div>
              {shippingDetails.method !== 'local' && (
                <div className="mt-0.5 text-[11px] text-t-muted">
                  أجور النقل بالاتفاق لاحقاً بعد التواصل — غير مضافة لإجمالي الحوالة الآن
                </div>
              )}
            </div>
          </div>
        )}

        {/* Payment Accounts List */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.card}`}>
          <h3 className="text-sm font-extrabold text-t-ink">
            اختر حساب التحويل المتاح لعملة الطلب
          </h3>
          {accounts.map((acc) => {
            const active = selectedAccount?.id === acc.id;
            return (
              <div
                key={acc.id}
                onClick={() => handleSelectAccount(acc)}
                className={`cursor-pointer rounded-2xl border p-3 transition ${
                  active
                    ? 'border-t-brand bg-t-surface-muted'
                    : 'border-t-subtle bg-t-card hover:bg-t-surface'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className="h-10 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: acc.brandColor }}
                  />
                  {acc.logoAsset ? (
                    <img
                      src={acc.logoAsset}
                      alt={acc.bankAr}
                      className="h-9 w-9 shrink-0 rounded-lg border border-t-subtle object-cover"
                    />
                  ) : (
                    <span
                      className="shrink-0 rounded-md px-2 py-1 text-xs font-bold"
                      style={{
                        backgroundColor: `${acc.brandColor}20`,
                        color: acc.brandColor,
                      }}
                    >
                      {acc.brandShortAr}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-t-ink">
                        {acc.titleAr}
                      </span>
                      <span className="rounded-md bg-t-surface-muted px-1.5 py-0.5 text-[10px] font-bold text-t-brand-ink">
                        {acc.regionAr}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {acc.numbers.map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedAccount(acc);
                            setSelectedNumber(num);
                            navigator.clipboard?.writeText(num);
                            triggerActionGuide('copy_bank_account');
                            showToast(`تم نسخ الرقم ${num}`, 'success');
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold transition ${
                            active && selectedNumber === num
                              ? T.pillActive
                              : 'bg-t-surface text-t-ink hover:bg-t-surface-muted'
                          }`}
                          dir="ltr"
                        >
                          <Copy className="h-3 w-3" />
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                  {active && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-t-brand-accent" />
                  )}
                </div>
                {active && (
                  <p className="mt-2 rounded-xl bg-t-card p-2 text-[11px] leading-relaxed text-t-muted">
                    {getAccountNoteAr(acc, settings)}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Transfer Details Form */}
        <form
          onSubmit={handleSubmit}
          className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.card}`}
        >
          <h3 className="text-sm font-extrabold text-t-ink">
            بيانات الحوالة
          </h3>

          <div>
            <label className="mb-1 block text-xs font-bold text-t-ink">
              اسم المرسل *
            </label>
            <input
              type="text"
              required
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="الاسم الثلاثي كما في الإشعار"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-t-ink">
                رقم العملية / الحوالة *
              </label>
              <input
                type="text"
                required
                value={refNo}
                onChange={(e) => setRefNo(e.target.value)}
                placeholder="مثال: KR-928174"
                className={inputCls}
              />
              {duplicateMatch && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    تنبيه: رقم المرجع مستخدم مسبقاً في الطلب {duplicateMatch.orderNo}
                    {duplicateMatch.receiptNo ? ` (${duplicateMatch.receiptNo})` : ''} — تأكد من عدم التكرار
                  </span>
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-t-ink">
                المبلغ المحوّل *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => {
                  setAmountEdited(true);
                  setAmount(e.target.value);
                }}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-t-ink">
              ملاحظة (اختياري)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="اسم الفرع أو وقت التحويل"
              className={inputCls}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-t-ink">
              صورة إشعار الإيداع أو الحوالة
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-t-brand bg-t-surface px-4 py-3 text-xs font-bold text-t-brand-ink hover:bg-t-surface-muted">
              {proofUrl ? <Upload className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
              <span>
                {proofUrl
                  ? 'تم إرفاق صورة الحوالة ✓ (اضغط للتغيير)'
                  : 'إرفاق صورة إشعار الإيداع أو الحوالة'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
            </label>

            {proofUrl && (
              <div className="mt-2.5 space-y-2.5 rounded-2xl border border-t-border bg-t-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-t-ink">
                    معاينة صورة الحوالة المرفقة (بدقة كاملة)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setZoomScale(1);
                        setSlipZoomOpen(true);
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${T.brandOutlineBtn}`}
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                      تكبير الصورة
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProofUrl('');
                        setVerification(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                    >
                      حذف الصورة
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setZoomScale(1);
                    setSlipZoomOpen(true);
                  }}
                  className="group relative block w-full overflow-hidden rounded-xl border border-t-brand bg-white dark:bg-[#0D0A1B]"
                >
                  <img
                    src={proofUrl}
                    alt="صورة الحوالة المرفقة"
                    className="max-h-56 w-full object-contain"
                  />
                  <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-black/65 px-2.5 py-1 text-[11px] font-bold text-white">
                    <ZoomIn className="h-3.5 w-3.5" />
                    اضغط للتكبير والتحقق
                  </span>
                </button>
                <p className="text-[11px] text-t-muted">
                  تأكد من وضوح رقم المرجع، اسم المرسل، والمبلغ قبل الإرسال.
                </p>
              </div>
            )}
          </div>

          <TransferVerificationBox
            proofUrl={proofUrl}
            expectedAmount={amount}
            expectedRefNo={refNo}
            expectedSenderName={senderName}
            currency={activeCurrency}
            verification={verification}
            onVerified={setVerification}
          />

          <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-[#2D2354] dark:bg-[#1B1536]">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="h-4 w-4 accent-[#7C3AED]"
              />
              <span>أوافق على سياسة يمن سيلو</span>
            </label>
            <button
              type="button"
              onClick={() => openSubView('policies')}
              className="mt-1.5 mr-6 text-[11px] font-bold text-[#7C3AED] underline dark:text-[#A78BFA]"
            >
              قراءة سياسة يمن سيلو وميثاقها كاملة
            </button>
          </div>

          <button
            type="submit"
            disabled={!acceptedTerms}
            className={`w-full rounded-xl py-3.5 text-base font-extrabold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${T.brandBtn}`}
          >
            إرسال وتأكيد الطلب
          </button>
        </form>
      </div>

      <AddressFormModal
        open={addressModalOpen}
        existing={activeAddress}
        onClose={() => setAddressModalOpen(false)}
        onSaved={(saved) => {
          if (checkoutDraft) {
            updateCheckoutDraftAddress(saved);
          } else if (existingOrder) {
            updateOrderDeliveryAddress(existingOrder.id, saved);
          }
        }}
      />

      {slipZoomOpen && proofUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-5"
          onClick={() => setSlipZoomOpen(false)}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-t-card p-3 shadow-2xl space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-t-ink">
                معاينة إشعار الحوالة بالدقة الكاملة
              </span>
              <div className="flex items-center gap-1.5">
                {([1, 1.5, 2] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setZoomScale(sc)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-black transition ${
                      zoomScale === sc ? T.pillActive : T.pillIdle
                    }`}
                  >
                    {sc}x
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSlipZoomOpen(false)}
                  className="rounded-lg bg-t-surface p-1.5 text-t-ink hover:bg-t-surface-muted"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto rounded-xl bg-black/90 p-2 text-center">
              <img
                src={proofUrl}
                alt="معاينة إشعار الحوالة"
                style={{ transform: `scale(${zoomScale})`, transformOrigin: 'top center' }}
                className="mx-auto max-h-[78vh] w-auto rounded-lg object-contain transition-transform duration-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
