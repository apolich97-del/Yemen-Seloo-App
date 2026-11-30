import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  FileDown,
  Home,
  Link2,
  Loader2,
  MapPin,
  Moon,
  Plus,
  Share2,
  ShieldAlert,
  Sun,
  Tag,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  SELOO_CONFIG,
  TRANSPORT_OFFICES,
  YEMEN_GOVERNORATES,
  formatMoney,
  formatShortDayMonth,
  roundMoney,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  buildFullCartShareUrl,
  buildWhatsAppCheckoutSummaryMessage,
  computeFourWayMatrix,
  estimateCheckoutPrice,
} from '../services/pricingService';
import {
  buildOrderSummaryInputFromCheckout,
  captureDomScreenshotAsFile,
  downloadOrderSummaryPdf,
  shareScreenshotFileToWhatsApp,
} from '../services/receiptPdfService';
import { isSamePhone } from '../services/accountingStatementService';
import type {
  Address,
  AppCurrency,
  Coupon,
  DeliveryMethod,
  PaymentPlan,
  ShippingDispatchDetails,
} from '../types/seloo';
import { AddressFormModal } from './AddressFormModal';
import { BrandHeader } from './BrandHeader';
import { BrandLogo } from './BrandLogo';

export const CheckoutScreen: React.FC = () => {
  const {
    user,
    customers,
    cartItems,
    checkoutDraft,
    currency,
    setCurrency,
    settings,
    addresses,
    defaultAddress,
    findCoupon,
    commissionInfo,
    walletBalanceSar,
    prepareCheckout,
    createUnpaidOrder,
    getCustomerDeferredStatus,
    checkoutAlerts,
    openSubView,
    closeSubView,
    triggerActionGuide,
    showToast,
    theme,
    toggleTheme,
  } = useSeloo();

  const customerRecord = useMemo(
    () =>
      customers.find((c) => c.uid === user.uid) ||
      customers.find((c) => isSamePhone(c.phone, user.phone)) ||
      null,
    [customers, user.phone, user.uid],
  );

  const deferredStatus = useMemo(
    () => getCustomerDeferredStatus(user.uid, user.phone),
    [getCustomerDeferredStatus, user.phone, user.uid],
  );

  const fallbackCustomerAddress = useMemo<Address | null>(() => {
    if (defaultAddress) return defaultAddress;
    if (!customerRecord?.city && !customerRecord?.addressLine) return null;
    return {
      id: `cust_addr_${customerRecord.uid}`,
      label: 'بيانات العميل المسجلة',
      city: customerRecord.city || 'صنعاء',
      district: customerRecord.district || 'المركز',
      line: customerRecord.addressLine || customerRecord.city || '',
      phone: customerRecord.phone || user.phone,
      receiverName: customerRecord.fullName || `${user.firstName} ${user.lastName}`.trim(),
      isDefault: true,
    };
  }, [customerRecord, defaultAddress, user.firstName, user.lastName, user.phone]);

  const selectedLineIds = useMemo(() => {
    if (checkoutDraft?.selectedLineIds && checkoutDraft.selectedLineIds.length > 0) {
      return checkoutDraft.selectedLineIds;
    }
    return cartItems.map((i) => i.lineId);
  }, [cartItems, checkoutDraft?.selectedLineIds]);

  const checkoutItems = useMemo(() => {
    const set = new Set(selectedLineIds);
    const matched = cartItems.filter((c) => set.has(c.lineId));
    return matched.length > 0 ? matched : cartItems;
  }, [cartItems, selectedLineIds]);

  const [selectedAddress, setSelectedAddress] = useState<Address | null>(fallbackCustomerAddress);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [alertsAcknowledged, setAlertsAcknowledged] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<Coupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<string>('');
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>('full');
  const [useWalletBalance, setUseWalletBalance] = useState<boolean>(false);
  const [waPreviewText, setWaPreviewText] = useState<string | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);

  const activeAlerts = useMemo(
    () => checkoutAlerts.filter((a) => a.active),
    [checkoutAlerts],
  );
  const hasRequiredAck = useMemo(
    () => activeAlerts.some((a) => a.requiresAck),
    [activeAlerts],
  );
  const hasNonRefundable = useMemo(
    () => checkoutItems.some((i) => i.nonRefundable),
    [checkoutItems],
  );

  // Feature 3: Governorate Shipping & Customer's Own Driver
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>(
    checkoutDraft?.shippingDetails?.method ?? 'local',
  );
  const [governorate, setGovernorate] = useState<string>(
    checkoutDraft?.shippingDetails?.governorate ||
      defaultAddress?.city ||
      YEMEN_GOVERNORATES[0],
  );
  const [transportCompany, setTransportCompany] = useState<string>(
    checkoutDraft?.shippingDetails?.transportCompany || TRANSPORT_OFFICES[0],
  );
  const [driverName, setDriverName] = useState<string>(
    checkoutDraft?.shippingDetails?.driverName || '',
  );
  const [driverPhone, setDriverPhone] = useState<string>(
    checkoutDraft?.shippingDetails?.driverPhone || '',
  );
  const [routeNote, setRouteNote] = useState<string>(
    checkoutDraft?.shippingDetails?.routeNote || '',
  );

  const shippingDetails: ShippingDispatchDetails = useMemo(() => {
    if (deliveryMethod === 'governorate_office') {
      return {
        method: 'governorate_office',
        governorate: governorate.trim(),
        transportCompany: transportCompany.trim() || TRANSPORT_OFFICES[0],
        transportFeeCollection: 'undecided',
      };
    }
    if (deliveryMethod === 'customer_driver') {
      return {
        method: 'customer_driver',
        governorate: governorate.trim(),
        driverName: driverName.trim(),
        driverPhone: driverPhone.trim(),
        routeNote: routeNote.trim(),
        transportFeeCollection: 'undecided',
      };
    }
    return {
      method: 'local',
      transportFeeCollection: 'undecided',
    };
  }, [deliveryMethod, driverName, driverPhone, governorate, routeNote, transportCompany]);

  const fullCartUrl = useMemo(
    () => buildFullCartShareUrl(checkoutItems),
    [checkoutItems],
  );

  const estimate = useMemo(
    () =>
      estimateCheckoutPrice({
        items: checkoutItems,
        currency,
        settings,
        coupon: appliedCoupon,
        deliveryMethod,
      }),
    [checkoutItems, currency, settings, appliedCoupon, deliveryMethod],
  );

  const pieces = useMemo(
    () => checkoutItems.reduce((s, x) => s + x.quantity, 0),
    [checkoutItems],
  );

  const activeCommission = useMemo(() => {
    if (!commissionInfo || !commissionInfo.approved) return null;
    if (checkoutDraft?.commission) return checkoutDraft.commission;
    return commissionInfo;
  }, [checkoutDraft?.commission, commissionInfo]);

  const finalTotalLocal =
    estimate.totalLocal + (activeCommission ? activeCommission.totalLocal : 0);
  const finalTotalSar =
    estimate.totalSar + (activeCommission ? activeCommission.totalSar : 0);

  const walletDeductedSar =
    useWalletBalance && walletBalanceSar > 0
      ? roundMoney(Math.min(walletBalanceSar, finalTotalSar), 'sar')
      : 0;
  const walletDeductedLocal =
    walletDeductedSar > 0
      ? roundMoney(Math.min(walletBalanceSar * estimate.rate, finalTotalLocal), currency)
      : 0;

  const netTotalLocal = Math.max(0, roundMoney(finalTotalLocal - walletDeductedLocal, currency));
  const netTotalSar = Math.max(0, roundMoney(finalTotalSar - walletDeductedSar, 'sar'));

  const candidateUpfrontRatio = (settings.deferredUpfrontPercent || 50) / 100;
  const candidateDeferredRemainingSar = roundMoney(
    netTotalSar * (1 - candidateUpfrontRatio),
    'sar',
  );
  const isDeferredThresholdMet =
    settings.deferredEnabled && estimate.subtotalSar >= settings.deferredThresholdSar;
  const isDeferredTierBlocked = deferredStatus.tier === 'blocked_deferred';
  const isCreditLimitExceeded =
    deferredStatus.activeRemainingSar + candidateDeferredRemainingSar >
    deferredStatus.creditLimitSar;

  const deferredEligible =
    isDeferredThresholdMet && !isDeferredTierBlocked && !isCreditLimitExceeded;

  const deferredBlockedReason = !settings.deferredEnabled
    ? 'نظام الطلبات الآجلة متوقف حالياً من الإدارة'
    : isDeferredTierBlocked
    ? 'الدفع الآجل غير متاح لهذا الحساب — يرجى التواصل مع الإدارة'
    : !isDeferredThresholdMet
    ? `غير متاح — إجمالي السلة (${estimate.subtotalSar.toFixed(1)} ر.س) أقل من ${settings.deferredThresholdSar} ر.س`
    : isCreditLimitExceeded
    ? `تجاوز حد الآجل (${deferredStatus.creditLimitSar} ر.س) — الرصيد الآجل القائم ${deferredStatus.activeRemainingSar.toFixed(0)} ر.س`
    : '';

  const activePlan: PaymentPlan = deferredEligible ? paymentPlan : 'full';

  const upfrontRatio =
    activePlan === 'half_deferred'
      ? candidateUpfrontRatio
      : 1;
  const dueNowLocal = roundMoney(netTotalLocal * upfrontRatio, currency);
  const remainingLaterLocal = Math.max(
    0,
    roundMoney(netTotalLocal - dueNowLocal, currency),
  );

  const deliveryWindowText = useMemo(() => {
    const now = new Date();
    const minDays = settings.deliveryMinDays > 0 ? settings.deliveryMinDays : 15;
    const maxDays =
      settings.deliveryMaxDays >= minDays ? settings.deliveryMaxDays : minDays;
    const from = new Date(now.getTime() + minDays * 86400_000);
    const to = new Date(now.getTime() + maxDays * 86400_000);
    return `من ${minDays} إلى ${maxDays} يوماً (${formatShortDayMonth(from)} – ${formatShortDayMonth(to)})`;
  }, [settings.deliveryMinDays, settings.deliveryMaxDays]);

  const handleApplyCoupon = () => {
    const found = findCoupon(couponInput);
    if (!found) {
      setAppliedCoupon(null);
      setCouponFeedback('كود الخصم غير موجود');
      return;
    }
    const testEst = estimateCheckoutPrice({
      items: checkoutItems,
      currency,
      settings,
      coupon: found,
      deliveryMethod,
    });
    if (testEst.couponError) {
      setAppliedCoupon(null);
      setCouponFeedback(testEst.couponError);
      return;
    }
    setAppliedCoupon(found);
    setCouponFeedback(`تم تطبيق خصم ${found.code} بنجاح!`);
  };

  const validateCheckout = (): Address | null => {
    if (hasRequiredAck && !alertsAcknowledged) {
      showToast('يرجى الإقرار بقراءة تنبيهات الشحن والأسعار أعلاه قبل المتابعة', 'error');
      return null;
    }
    const addr = selectedAddress ?? fallbackCustomerAddress;
    if (!addr || !addr.city || !addr.line) {
      showToast('يرجى إضافة عنوان توصيل أولاً', 'error');
      setEditingAddress(null);
      setAddressModalOpen(true);
      return null;
    }
    if (deliveryMethod === 'governorate_office' && !governorate.trim()) {
      showToast('اختر المحافظة للشحن عبر مكتب النقل', 'error');
      return null;
    }
    if (deliveryMethod === 'customer_driver') {
      if (driverName.trim().length < 2) {
        showToast('أدخل اسم السائق الخاص بك', 'error');
        return null;
      }
      if (driverPhone.replace(/\D/g, '').length < 6) {
        showToast('أدخل رقم هاتف السائق للتنسيق معه', 'error');
        return null;
      }
    }
    return addr;
  };

  const handleContinueToPayment = () => {
    const addr = validateCheckout();
    if (!addr) return;
    if (netTotalLocal <= 0 && walletDeductedSar > 0) {
      createUnpaidOrder({
        address: addr,
        currency,
        estimate,
        commission: activeCommission,
        paymentPlan: 'full',
        selectedLineIds: checkoutItems.map((i) => i.lineId),
        shippingDetails,
        walletDeductedSar,
        walletDeductedLocal,
      });
      return;
    }
    prepareCheckout({
      address: addr,
      currency,
      estimate,
      commission: activeCommission,
      paymentPlan: activePlan,
      selectedLineIds: checkoutItems.map((i) => i.lineId),
      shippingDetails,
      walletDeductedSar,
      walletDeductedLocal,
    });
    openSubView('payment');
  };

  const handleSaveUnpaid = () => {
    const addr = validateCheckout();
    if (!addr) return;
    triggerActionGuide('save_unpaid');
    createUnpaidOrder({
      address: addr,
      currency,
      estimate,
      commission: activeCommission,
      paymentPlan: activePlan,
      selectedLineIds: checkoutItems.map((i) => i.lineId),
      shippingDetails,
      walletDeductedSar,
      walletDeductedLocal,
    });
  };

  const handleDownloadSummaryPdf = async () => {
    if (checkoutItems.length === 0) return;
    setPdfDownloading(true);
    try {
      const addr = selectedAddress ?? defaultAddress;
      await downloadOrderSummaryPdf(
        buildOrderSummaryInputFromCheckout({
          items: checkoutItems,
          currency,
          address: addr,
          estimate,
          commission: activeCommission,
          paymentPlan: activePlan,
          dueNowLocal,
          remainingLaterLocal,
          finalTotalLocal,
          finalTotalSar,
          settings,
        }),
      );
      showToast('تم تحميل ملخص الطلب PDF متضمناً رابط السلة ✓', 'success');
    } catch {
      showToast('تعذر إنشاء ملف PDF، حاول مجدداً', 'error');
    } finally {
      setPdfDownloading(false);
    }
  };

  const checkoutCaptureRef = useRef<HTMLDivElement | null>(null);
  const [checkoutShotBusy, setCheckoutShotBusy] = useState(false);

  const handleCaptureAndSendCheckoutShot = async () => {
    if (!checkoutCaptureRef.current || checkoutItems.length === 0) return;
    setCheckoutShotBusy(true);
    try {
      const addr = selectedAddress ?? defaultAddress;
      const msg = buildWhatsAppCheckoutSummaryMessage({
        items: checkoutItems,
        estimate,
        currency,
        address: addr,
        commission: activeCommission,
        paymentPlan: activePlan,
        dueNowLocal,
        remainingLaterLocal,
        finalTotalLocal,
        finalTotalSar,
        supportPhone: settings.supportPhone || SELOO_CONFIG.supportPhone,
        shippingDetails,
      });
      const captured = await captureDomScreenshotAsFile({
        element: checkoutCaptureRef.current,
        fileName: `YemenSeloo-Checkout-${Date.now().toString(36)}.png`,
        backgroundColor: theme === 'dark' ? '#090714' : '#F7F5FB',
      });
      const mode = await shareScreenshotFileToWhatsApp({
        file: captured.file,
        dataUrl: captured.dataUrl,
        fileName: captured.fileName,
        title: 'ملخص طلب يمن سيلو',
        whatsappText: msg,
        targetWhatsApp: settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp,
      });
      showToast(
        mode === 'shared'
          ? 'تم التقاط ومشاركة لقطة الشاشة الحقيقية للطلب بنجاح ✓'
          : 'تم تنزيل لقطة الشاشة الحقيقية وفتح واتساب يمن سيلو ✓',
        'success',
      );
    } catch {
      showToast('تعذر التقاط لقطة شاشة للطلب حالياً', 'error');
    } finally {
      setCheckoutShotBusy(false);
    }
  };

  return (
    <div className={`min-h-screen pb-28 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={closeSubView}
          className="rounded-xl p-2 hover:bg-t-surface"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold">ملخص وتأكيد الطلب</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="rounded-xl p-2 transition hover:bg-t-surface"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div ref={checkoutCaptureRef} className="mx-auto max-w-2xl space-y-3 p-4">
        <BrandHeader
          title="يمن سيلو"
          subtitle="وسيطك الموثوق للتسوق العالمي"
          badgeText={`${pieces} قطعة`}
        />

        {/* Staff Checkout & Shipping Alerts */}
        {activeAlerts.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-3.5 shadow-xs dark:border-amber-700/60 dark:bg-amber-950/35">
            <div className="flex items-center gap-1.5 text-xs font-black text-amber-900 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>تنبيهات هامة من الإدارة والشحن قبل تأكيد الطلب</span>
            </div>
            <div className="space-y-2">
              {activeAlerts.map((al) => {
                const badgeCls =
                  al.severity === 'urgent'
                    ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200'
                    : al.severity === 'warning'
                    ? 'border-amber-300 bg-white text-amber-950 dark:border-amber-700/60 dark:bg-[#1B1536] dark:text-amber-200'
                    : 'border-t-border bg-white text-t-ink dark:bg-[#1B1536]';
                return (
                  <div
                    key={al.id}
                    className={`rounded-xl border p-2.5 text-xs space-y-0.5 ${badgeCls}`}
                  >
                    <div className="flex items-center justify-between gap-2 font-extrabold">
                      <span>{al.titleAr}</span>
                      {al.requiresAck && (
                        <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-black">
                          موافقة مطلوبة
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">{al.messageAr}</p>
                  </div>
                );
              })}
            </div>
            {hasRequiredAck && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-400 bg-white px-3 py-2 text-xs font-extrabold text-amber-950 dark:border-amber-700 dark:bg-[#130F24] dark:text-amber-200">
                <input
                  type="checkbox"
                  checked={alertsAcknowledged}
                  onChange={(e) => setAlertsAcknowledged(e.target.checked)}
                  className="h-4 w-4 accent-[#7C3AED]"
                />
                <span>أقرّ بأنني قرأت التنبيهات أعلاه وأوافق عليها قبل إتمام الطلب</span>
              </label>
            )}
          </div>
        )}

        {/* Delivery Address */}
        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold">عنوان التوصيل الأساسي</h3>
            <button
              type="button"
              onClick={() => {
                setEditingAddress(null);
                setAddressModalOpen(true);
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-t-brand-accent hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة عنوان
            </button>
          </div>

          {addresses.length === 0 ? (
            fallbackCustomerAddress ? (
              <div className="mt-3 rounded-xl border border-t-brand bg-t-surface p-3 text-right">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-t-brand-ink">
                    {fallbackCustomerAddress.label} · {fallbackCustomerAddress.city} —{' '}
                    {fallbackCustomerAddress.district}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAddress(fallbackCustomerAddress);
                      setAddressModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-t-border bg-t-card px-2 py-1 text-[11px] font-bold text-t-brand-accent"
                  >
                    <Edit3 className="h-3 w-3" />
                    تعديل
                  </button>
                </div>
                <div className="mt-1 text-xs text-t-ink">{fallbackCustomerAddress.line}</div>
                <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                  تم الاستيراد تلقائياً من قاعدة عملاء يمن سيلو ({fallbackCustomerAddress.receiverName} · {fallbackCustomerAddress.phone})
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingAddress(null);
                  setAddressModalOpen(true);
                }}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-t-brand py-4 text-xs font-bold text-t-brand-accent"
              >
                <MapPin className="h-4 w-4" />
                أضف عنوان التوصيل للمتابعة
              </button>
            )
          ) : (
            <div className="mt-3 space-y-2">
              {addresses.map((addr) => {
                const active = (selectedAddress?.id ?? defaultAddress?.id) === addr.id;
                return (
                  <div
                    key={addr.id}
                    className={`rounded-xl border p-3 text-right transition ${
                      active
                        ? 'border-t-brand bg-t-surface'
                        : 'border-t-subtle bg-t-card hover:bg-t-surface/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAddress(addr);
                          if (!governorate) setGovernorate(addr.city);
                        }}
                        className="flex-1 text-right"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-t-brand-ink">
                            {addr.label} · {addr.city} — {addr.district}
                          </span>
                          <span className={`text-[11px] ${T.muted}`}>{addr.phone}</span>
                        </div>
                        <div className="mt-1 text-xs text-t-ink">{addr.line}</div>
                        <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                          المستلم: {addr.receiverName}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAddress(addr);
                          setAddressModalOpen(true);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-t-border bg-t-card px-2 py-1 text-[11px] font-bold text-t-brand-accent hover:bg-t-surface-muted"
                      >
                        <Edit3 className="h-3 w-3" />
                        تعديل
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Feature 3: Shipping Option (Local vs Governorate Office vs Customer Driver) */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.card}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-extrabold">
              <Truck className="h-4 w-4 text-t-brand-accent" />
              <span>وسيلة الشحن والتوصيل</span>
            </div>
            <span className={`text-[11px] font-bold ${T.muted}`}>اختر الأنسب لمنطقتك</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                {
                  key: 'local',
                  icon: Home,
                  title: 'توصيل محلي للمنزل',
                  desc: 'توصيل مباشر داخل المدينة',
                },
                {
                  key: 'governorate_office',
                  icon: Building2,
                  title: 'شحن للمحافظات (مكتب نقل)',
                  desc: 'أجور النقل اختيارية تُحدد بالاتفاق',
                },
                {
                  key: 'customer_driver',
                  icon: Car,
                  title: 'تسليم لسائق خاص بك',
                  desc: 'أدخل اسم ورقم السائق للتسليم',
                },
              ] as Array<{
                key: DeliveryMethod;
                icon: React.ElementType;
                title: string;
                desc: string;
              }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = deliveryMethod === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDeliveryMethod(opt.key)}
                  className={`flex flex-col items-start rounded-xl border p-3 text-right transition ${
                    active
                      ? 'border-t-brand bg-t-surface ring-1 ring-t-brand/25'
                      : 'border-t-subtle bg-t-card hover:bg-t-surface/40'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <Icon className="h-4 w-4 text-t-brand-accent" />
                    {active && (
                      <CheckCircle2 className="h-4 w-4 text-t-brand-accent" />
                    )}
                  </div>
                  <div className="mt-2 text-xs font-extrabold text-t-ink">{opt.title}</div>
                  <div className={`mt-0.5 text-[10px] leading-snug ${T.muted}`}>
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {deliveryMethod === 'governorate_office' && (
            <div className={`rounded-xl p-3 space-y-2.5 ${T.surface}`}>
              <div>
                <label className="mb-1 block text-xs font-bold">المحافظة المطلوب الشحن إليها *</label>
                <select
                  value={governorate}
                  onChange={(e) => setGovernorate(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-xs font-bold ${T.input}`}
                >
                  {YEMEN_GOVERNORATES.map((gov) => (
                    <option key={gov} value={gov}>
                      {gov}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">مكتب النقل المفضّل (اختياري)</label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {TRANSPORT_OFFICES.map((office) => (
                    <button
                      key={office}
                      type="button"
                      onClick={() => setTransportCompany(office)}
                      className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                        transportCompany === office ? T.pillActive : T.pillIdle
                      }`}
                    >
                      {office}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={transportCompany}
                  onChange={(e) => setTransportCompany(e.target.value)}
                  placeholder="أو اكتب اسم مكتب الشحن..."
                  className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                />
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11px] font-bold leading-relaxed text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
                💬 رسوم نقل المحافظات <strong>اختيارية الآن</strong> — لا تُضاف للفاتورة وقت الطلب بسبب اختلاف أسعار المكاتب، ويتم إدخال السعر أو تحديده بعد اتفاق يمن سيلو مع العميل ومكتب الشحن.
              </div>
            </div>
          )}

          {deliveryMethod === 'customer_driver' && (
            <div className={`rounded-xl p-3 space-y-2.5 ${T.surface}`}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold">اسم السائق الخاص بك *</label>
                  <input
                    type="text"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="مثال: أحمد علي الحميري"
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold">رقم هاتف السائق *</label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={driverPhone}
                    onChange={(e) => setDriverPhone(e.target.value)}
                    placeholder="77xxxxxxx"
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold">المحافظة / خط السير</label>
                  <input
                    type="text"
                    value={governorate}
                    onChange={(e) => setGovernorate(e.target.value)}
                    placeholder="مثال: تعز — التربة"
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold">ملاحظة التسليم للسائق (اختياري)</label>
                  <input
                    type="text"
                    value={routeNote}
                    onChange={(e) => setRouteNote(e.target.value)}
                    placeholder="مثال: فرزة الستين — الساعة 4 عصراً"
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>
              </div>
              <div className="rounded-xl border border-t-border bg-t-card px-3 py-2 text-[11px] font-bold text-t-brand-ink">
                🚗 سيتواصل فريق يمن سيلو مباشرة مع السائق عبر الرقم المدخل لتنسيق تسليم الطرد، ولا تُحسب رسوم توصيل محلي على الفاتورة الآن.
              </div>
            </div>
          )}
        </div>

        {/* Order Items & Delivery Estimate */}
        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <h3 className="text-sm font-extrabold">تفاصيل الطلب ({pieces} قطعة)</h3>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {checkoutItems.map((item) => (
              <div
                key={item.lineId}
                className="flex w-40 shrink-0 items-center gap-2 rounded-xl border border-t-subtle bg-t-surface p-2"
              >
                {item.imageUrl && (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-bold text-t-ink">
                    {item.title}
                  </div>
                  <div className={`text-[10px] ${T.muted}`}>
                    ×{item.quantity} · {item.sourcePrice.toFixed(1)} ر.س
                  </div>
                  {item.nonRefundable && (
                    <div className="mt-0.5 text-[9px] font-extrabold text-amber-700 dark:text-amber-300">
                      غير قابل للاسترداد
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {hasNonRefundable && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>تنبيه: يحتوي طلبك على قطعة غير قابلة للاسترجاع أو الاستبدال بعد الشراء.</span>
            </div>
          )}
          <div className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${T.surfaceMuted}`}>
            <Calendar className="h-4 w-4 shrink-0" />
            <span>المدة المتوقعة للوصول: {deliveryWindowText}</span>
          </div>

          {fullCartUrl && (
            <div className={`mt-3 rounded-xl p-3 space-y-2 ${T.surface}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-t-brand-ink">
                  <Link2 className="h-3.5 w-3.5" />
                  رابط السلة كاملة ({checkoutItems.length} منتج · {pieces} قطعة)
                </span>
              </div>
              <div
                dir="ltr"
                className="truncate rounded-lg border border-t-border bg-t-card px-2.5 py-1.5 text-[11px] font-mono text-t-ink-soft"
              >
                {fullCartUrl}
              </div>
              <div data-screenshot-ignore="true" className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullCartUrl);
                    showToast('تم نسخ رابط السلة كاملة ✓', 'success');
                  }}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${T.brandOutlineBtn}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                  نسخ رابط السلة
                </button>
                <button
                  type="button"
                  disabled={checkoutShotBusy}
                  onClick={handleCaptureAndSendCheckoutShot}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-60 ${T.brandOutlineBtn}`}
                >
                  {checkoutShotBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  لقطة شاشة حقيقية
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const addr = selectedAddress ?? defaultAddress;
                    const msg = buildWhatsAppCheckoutSummaryMessage({
                      items: checkoutItems,
                      estimate,
                      currency,
                      address: addr,
                      commission: activeCommission,
                      paymentPlan: activePlan,
                      dueNowLocal,
                      remainingLaterLocal,
                      finalTotalLocal,
                      finalTotalSar,
                      supportPhone: settings.supportPhone || SELOO_CONFIG.supportPhone,
                      shippingDetails,
                    });
                    setWaPreviewText(msg);
                  }}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${T.whatsappBtn}`}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  إرسال الملخص واتساب
                </button>
                <button
                  type="button"
                  disabled={pdfDownloading}
                  onClick={handleDownloadSummaryPdf}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-60 ${T.brandBtn}`}
                >
                  {pdfDownloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileDown className="h-3.5 w-3.5" />
                  )}
                  ملخص PDF
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Currency Switcher */}
        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <h3 className="text-sm font-extrabold">عملة الدفع والعرض</h3>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                { key: 'sar', label: 'ريال سعودي (SAR)' },
                { key: 'usd', label: 'دولار أمريكي ($)' },
                { key: 'north', label: 'يمني (شمال)' },
                { key: 'south', label: 'يمني (جنوب)' },
              ] as Array<{ key: AppCurrency; label: string }>
            ).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setCurrency(c.key);
                  triggerActionGuide('currency_switch');
                }}
                className={`rounded-xl border py-2 text-xs font-bold transition ${
                  currency === c.key ? T.pillActive : T.pillIdle
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {/* Deferred vs Cash Payment Plan Selection */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.card}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold">طريقة السداد</h3>
            <span className="text-[11px] font-bold text-t-brand-accent">
              سقف الآجل: {settings.deferredThresholdSar} ر.س
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setPaymentPlan('full')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-right transition ${
                activePlan === 'full'
                  ? 'border-t-brand bg-t-surface'
                  : 'border-t-subtle bg-t-card'
              }`}
            >
              <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-t-brand-accent" />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold">دفع كامل (كاش 100%)</span>
                  {activePlan === 'full' && (
                    <CheckCircle2 className="h-4 w-4 text-t-brand-accent" />
                  )}
                </div>
                <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                  سداد المبلغ كاملاً الآن: {formatMoney(finalTotalLocal, currency)}
                </div>
              </div>
            </button>

            <button
              type="button"
              disabled={!deferredEligible}
              onClick={() => {
                if (!deferredEligible) return;
                setPaymentPlan('half_deferred');
                triggerActionGuide('deferred_plan');
              }}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-right transition ${
                !deferredEligible
                  ? 'cursor-not-allowed border-t-subtle bg-t-surface/50 opacity-60'
                  : activePlan === 'half_deferred'
                  ? 'border-t-brand bg-t-surface'
                  : 'border-t-subtle bg-t-card hover:bg-t-surface/50'
              }`}
            >
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold">
                    طلب آجل (السداد بالنصف {settings.deferredUpfrontPercent}%)
                  </span>
                  {activePlan === 'half_deferred' && (
                    <CheckCircle2 className="h-4 w-4 text-t-brand-accent" />
                  )}
                </div>
                {deferredEligible ? (
                  <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                    ادفع الآن{' '}
                    {formatMoney(
                      roundMoney(
                        finalTotalLocal * ((settings.deferredUpfrontPercent || 50) / 100),
                        currency,
                      ),
                      currency,
                    )}{' '}
                    والباقي لاحقاً · المتاح من حدك: {deferredStatus.availableCreditSar.toFixed(0)} ر.س
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                    {deferredBlockedReason}
                  </div>
                )}
              </div>
            </button>
          </div>

          {walletBalanceSar > 0 && (
            <label
              className={`mt-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${
                useWalletBalance
                  ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-600/70 dark:bg-emerald-950/30'
                  : 'border-t-subtle bg-t-surface/60 hover:bg-t-surface'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={useWalletBalance}
                  onChange={(e) => setUseWalletBalance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 accent-emerald-600"
                />
                <div>
                  <div className="text-xs font-extrabold text-t-ink">
                    استخدام رصيد المحفظة ({walletBalanceSar.toFixed(2)} ر.س)
                  </div>
                  <div className={`mt-0.5 text-[11px] ${T.muted}`}>
                    خصم من الإجمالي ما يعادل{' '}
                    {formatMoney(roundMoney(walletBalanceSar * estimate.rate, currency), currency)}
                  </div>
                </div>
              </div>
              {useWalletBalance && walletDeductedLocal > 0 && (
                <span className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">
                  -{formatMoney(walletDeductedLocal, currency)}
                </span>
              )}
            </label>
          )}

          {activePlan === 'half_deferred' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1 dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200">
              <div className="flex justify-between font-bold">
                <span>المطلوب تحويله الآن (الدفعة الأولى):</span>
                <span>{formatMoney(dueNowLocal, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>المتبقي عليك لاحقاً (يُسدد بإيصالات / عند الاستلام):</span>
                <span className="font-bold">{formatMoney(remainingLaterLocal, currency)}</span>
              </div>
              <div className="pt-1 text-[11px] font-extrabold text-amber-800 dark:text-amber-300">
                ✓ يشمل مسار تأكيد واتساب الإجباري، ويُثبَّت سعر الصرف المعتمد يوم إنشاء الطلب لجميع الدفعات المتبقية دون تأثر بتقلبات الصرف لاحقاً.
              </div>
            </div>
          )}
        </div>

        {/* Financial Breakdown */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2 text-sm ${T.card}`}>
          <h3 className="mb-2 text-sm font-extrabold">الملخص المالي</h3>
          <Row
            label="قيمة السلة (المنتجات)"
            value={formatMoney(estimate.subtotalSar * estimate.rate, currency)}
          />
          <Row
            label="الشحن الدولي"
            value={
              estimate.shippingFeeSar === 0
                ? 'مجاني'
                : formatMoney(estimate.shippingFeeSar * estimate.rate, currency)
            }
            free={estimate.shippingFeeSar === 0}
          />
          <Row
            label="رسوم الخدمة"
            value={formatMoney(estimate.serviceFeeSar * estimate.rate, currency)}
          />
          <Row
            label={
              deliveryMethod === 'governorate_office'
                ? 'أجور نقل المحافظات'
                : deliveryMethod === 'customer_driver'
                ? 'التوصيل (سائق العميل)'
                : 'رسوم التوصيل المحلي'
            }
            value={
              deliveryMethod === 'governorate_office'
                ? 'اختيارية (تُتفق لاحقاً)'
                : deliveryMethod === 'customer_driver'
                ? '0 (تُنسق مع السائق)'
                : estimate.deliveryLocal === 0
                ? 'مجاني'
                : formatMoney(estimate.deliveryLocal, currency)
            }
            free={estimate.deliveryLocal === 0}
          />
          {estimate.discountSar > 0 && (
            <Row
              label={`خصم الكوبون (${estimate.couponCode})`}
              value={`-${formatMoney(estimate.discountSar * estimate.rate, currency)}`}
              free
            />
          )}
          {activeCommission && (
            <Row
              label="عمولة المندوب (مستحق بعد خصم المنتجات)"
              value={formatMoney(activeCommission.totalLocal, currency)}
            />
          )}
          {walletDeductedLocal > 0 && (
            <Row
              label="مخصوم من محفظة العميل"
              value={`-${formatMoney(walletDeductedLocal, currency)}`}
              free
            />
          )}
          <hr className="border-t-subtle" />
          <div className="flex items-center justify-between pt-1 text-base font-black text-t-ink">
            <span>{walletDeductedLocal > 0 ? 'الصافي المطلوب سداده' : 'الإجمالي الكلي للطلب'}</span>
            <span className="text-t-brand-accent tabular-nums">
              {formatMoney(netTotalLocal, currency)}
              {currency !== 'sar' && (
                <span className={`mr-1 text-xs font-semibold ${T.muted}`}>
                  ({netTotalSar.toFixed(2)} ر.س)
                </span>
              )}
            </span>
          </div>

          {(() => {
            const m = computeFourWayMatrix(netTotalSar, settings);
            return (
              <div className="mt-2 rounded-xl border border-t-subtle bg-t-surface p-2.5 text-[11px]">
                <div className="mb-1.5 font-extrabold text-t-brand-ink">
                  معادل الإجمالي بالعملات الأربع (سعودي / دولار × شمال / جنوب):
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <div className="rounded-lg bg-t-card px-2 py-1">
                    <div className={T.muted}>سعودي (SAR)</div>
                    <div className="font-black text-t-ink tabular-nums">{m.sar.toFixed(2)} ر.س</div>
                  </div>
                  <div className="rounded-lg bg-t-card px-2 py-1">
                    <div className={T.muted}>دولار ($)</div>
                    <div className="font-black text-t-ink tabular-nums">${m.usd.toFixed(2)}</div>
                  </div>
                  <div className="rounded-lg bg-t-card px-2 py-1">
                    <div className={T.muted}>يمني شمال</div>
                    <div className="font-black text-t-ink tabular-nums">
                      {m.northFromSar.toLocaleString('en-US')} ر.ي
                    </div>
                  </div>
                  <div className="rounded-lg bg-t-card px-2 py-1">
                    <div className={T.muted}>يمني جنوب</div>
                    <div className="font-black text-t-ink tabular-nums">
                      {m.southFromSar.toLocaleString('en-US')} ر.ي
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Coupon Box (Strictly at Checkout Only) */}
        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <div className="flex items-center gap-1.5 text-sm font-extrabold">
            <Tag className="h-4 w-4 text-t-brand-accent" />
            <span>كود الخصم</span>
          </div>
          <div className="mt-2.5 flex gap-2">
            <input
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value)}
              placeholder="جرّب SELOO10 أو WELCOME5"
              className={`flex-1 rounded-xl px-3 py-2 text-sm uppercase ${T.input}`}
            />
            <button
              type="button"
              onClick={handleApplyCoupon}
              className={`rounded-xl px-4 py-2 text-xs font-bold ${T.brandOutlineBtn}`}
            >
              تطبيق
            </button>
          </div>
          {couponFeedback && (
            <p
              className={`mt-1.5 text-xs font-semibold ${
                appliedCoupon
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {couponFeedback}
            </p>
          )}
        </div>
      </div>

      {/* Bottom Sticky Action Bar */}
      <div className={`fixed inset-x-0 bottom-0 z-20 px-4 py-3 ${T.navBar}`}>
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="flex-1">
            <div className={`text-[11px] ${T.muted}`}>
              {netTotalLocal <= 0 && walletDeductedSar > 0
                ? 'مسدد بالكامل من المحفظة'
                : activePlan === 'half_deferred'
                ? `المطلوب دفعه الآن (${settings.deferredUpfrontPercent || 50}% آجل)`
                : 'الإجمالي المطلوب الآن'}
            </div>
            <div className="text-base font-black text-t-brand-ink tabular-nums">
              {formatMoney(dueNowLocal, currency)}
            </div>
          </div>
          {!(netTotalLocal <= 0 && walletDeductedSar > 0) && (
            <button
              type="button"
              onClick={handleSaveUnpaid}
              className={`rounded-xl px-3.5 py-3 text-xs font-bold ${T.brandOutlineBtn}`}
            >
              {activePlan === 'half_deferred'
                ? 'تأكيد آجل + استمارة واتساب'
                : 'تأكيد وحفظ غير مدفوع'}
            </button>
          )}
          <button
            type="button"
            onClick={handleContinueToPayment}
            className={`flex-[1.5] rounded-xl py-3 text-sm font-extrabold shadow-sm ${T.brandBtn}`}
          >
            {netTotalLocal <= 0 && walletDeductedSar > 0
              ? 'تأكيد وسداد بالمحفظة فوراً ✓'
              : 'متابعة الدفع'}
          </button>
        </div>
      </div>

      <AddressFormModal
        open={addressModalOpen}
        existing={editingAddress}
        onClose={() => {
          setAddressModalOpen(false);
          setEditingAddress(null);
        }}
        onSaved={(addr) => {
          setSelectedAddress(addr);
          if (addr.city) setGovernorate(addr.city);
        }}
      />

      {waPreviewText && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/75"
          onClick={() => setWaPreviewText(null)}
        >
          <div
            className={`w-full max-w-lg rounded-2xl p-5 shadow-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-t-ink">
                مشاركة ملخص الطلب عبر واتساب
              </h3>
              <button
                type="button"
                onClick={() => setWaPreviewText(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              readOnly
              value={waPreviewText}
              rows={11}
              className={`mt-3 w-full rounded-xl p-3 text-xs leading-relaxed ${T.inputSoft}`}
            />
            <div className="mt-3 flex gap-2">
              <a
                href={`https://wa.me/${
                  settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp
                }?text=${encodeURIComponent(waPreviewText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold ${T.whatsappBtn}`}
              >
                <Share2 className="h-4 w-4" />
                إرسال في واتساب
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(waPreviewText);
                  showToast('تم نسخ ملخص الطلب ورابط السلة ✓', 'success');
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
              >
                <Copy className="h-4 w-4" />
                نسخ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; free?: boolean }> = ({
  label,
  value,
  free,
}) => (
  <div className="flex items-center justify-between gap-2">
    <span className={T.text}>{label}</span>
    <span
      className={
        free
          ? 'font-bold text-emerald-700 dark:text-emerald-400'
          : `font-semibold ${T.muted}`
      }
    >
      {value}
    </span>
  </div>
);
