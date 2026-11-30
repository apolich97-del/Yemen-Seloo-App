import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileDown,
  FileSpreadsheet,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  MessageCircle,
  Moon,
  Package,
  Phone,
  ReceiptText,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sun,
  User,
  X,
} from 'lucide-react';
import {
  CURRENCY_META,
  SELOO_CONFIG,
  formatDateAr,
  formatMoney,
  formatRemainingHoursAr,
  remainingCancelWindowMs,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  buildFullCartShareUrl,
  buildMandatoryCompanyOrderWhatsAppMessage,
  shortenShareUrl,
} from '../services/pricingService';
import {
  buildOrderSummaryInputFromOrder,
  captureDomScreenshotAsFile,
  downloadOrderSummaryPdf,
  downloadOrderSummaryPng,
  generateOrderSummaryPreviewDataUrl,
  shareScreenshotFileToWhatsApp,
} from '../services/receiptPdfService';
import { BrandLogo } from './BrandLogo';

async function dataUrlToPngFile(dataUrl: string, fileName: string): Promise<File | null> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], fileName, { type: blob.type || 'image/png' });
  } catch {
    return null;
  }
}

export const OrderConfirmationView: React.FC = () => {
  const {
    orders,
    selectedOrderId,
    settings,
    markOrderWhatsAppCopySent,
    openOrderDetail,
    openSubView,
    closeSubView,
    setActiveTab,
    showToast,
    theme,
    toggleTheme,
  } = useSeloo();

  const order = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || orders[0] || null,
    [orders, selectedOrderId],
  );

  const orderCaptureRef = useRef<HTMLDivElement | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [shotLoading, setShotLoading] = useState(false);
  const [capturingLiveShot, setCapturingLiveShot] = useState(false);
  const [realShotUrl, setRealShotUrl] = useState<string>('');
  const [realShotFile, setRealShotFile] = useState<File | null>(null);
  const [customShotUrl, setCustomShotUrl] = useState<string>('');
  const [customShotFile, setCustomShotFile] = useState<File | null>(null);
  const [summaryShotUrl, setSummaryShotUrl] = useState<string>('');
  const [shortCartUrl, setShortCartUrl] = useState<string>('');
  const [shotZoomOpen, setShotZoomOpen] = useState(false);

  const primaryPhone = settings.supportPhone || SELOO_CONFIG.supportPhone;
  const secondaryPhone = SELOO_CONFIG.alternatePhone;
  const primaryWhatsApp = (
    settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp
  ).replace(/[^0-9]/g, '');
  const secondaryWhatsApp = SELOO_CONFIG.alternateWhatsApp.replace(/[^0-9]/g, '');

  const rawCartUrl = useMemo(() => {
    if (!order) return '';
    return order.cartShareUrl || buildFullCartShareUrl(order.items);
  }, [order]);

  useEffect(() => {
    let active = true;
    setShortCartUrl('');
    if (!rawCartUrl) return;
    shortenShareUrl(rawCartUrl).then((shortened) => {
      if (active && shortened) setShortCartUrl(shortened);
    });
    return () => {
      active = false;
    };
  }, [rawCartUrl]);

  useEffect(() => {
    setCustomShotUrl('');
    setCustomShotFile(null);
    setRealShotUrl('');
    setRealShotFile(null);
  }, [order?.id]);

  const captureLiveOrderScreenshot = useCallback(
    async (silent = false): Promise<{ file: File; dataUrl: string } | null> => {
      if (!order || !orderCaptureRef.current) return null;
      setCapturingLiveShot(true);
      try {
        const imgs = Array.from(orderCaptureRef.current.querySelectorAll('img'));
        await Promise.race([
          Promise.all(
            imgs.map(
              (img) =>
                img.complete ||
                new Promise<void>((resolve) => {
                  img.addEventListener('load', () => resolve(), { once: true });
                  img.addEventListener('error', () => resolve(), { once: true });
                }),
            ),
          ),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
        ]);

        const captured = await captureDomScreenshotAsFile({
          element: orderCaptureRef.current,
          fileName: `YemenSeloo-Order-${order.orderNo}.png`,
          backgroundColor: theme === 'dark' ? '#130F24' : '#FFFFFF',
        });
        setRealShotUrl(captured.dataUrl);
        setRealShotFile(captured.file);
        if (!silent) {
          showToast('تم التقاط لقطة شاشة حقيقية للاستمارة والقطع والحوالة ✓', 'success');
        }
        return { file: captured.file, dataUrl: captured.dataUrl };
      } catch {
        try {
          const fallbackUrl = await generateOrderSummaryPreviewDataUrl(
            buildOrderSummaryInputFromOrder(order, settings),
          );
          setSummaryShotUrl(fallbackUrl);
          const fallbackFile = await dataUrlToPngFile(
            fallbackUrl,
            `YemenSeloo-Order-${order.orderNo}.png`,
          );
          if (fallbackFile) {
            setRealShotUrl(fallbackUrl);
            setRealShotFile(fallbackFile);
            return { file: fallbackFile, dataUrl: fallbackUrl };
          }
        } catch {
          // ignore
        }
        if (!silent) {
          showToast('تعذر التقاط لقطة شاشة حقيقية — يمكنك إرفاق لقطة من جهازك', 'error');
        }
        return null;
      } finally {
        setCapturingLiveShot(false);
      }
    },
    [order, settings, showToast, theme],
  );

  useEffect(() => {
    let active = true;
    if (!order) {
      setSummaryShotUrl('');
      return;
    }
    const timer = window.setTimeout(() => {
      if (active) void captureLiveOrderScreenshot(true);
    }, 450);

    generateOrderSummaryPreviewDataUrl(buildOrderSummaryInputFromOrder(order, settings))
      .then((url) => {
        if (active) setSummaryShotUrl(url);
      })
      .catch(() => {
        // optional thumbnail fallback
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [order, settings, shortCartUrl, captureLiveOrderScreenshot]);

  const mandatoryWaText = useMemo(() => {
    if (!order) return '';
    return buildMandatoryCompanyOrderWhatsAppMessage(
      order,
      settings,
      shortCartUrl || rawCartUrl,
    );
  }, [order, settings, shortCartUrl, rawCartUrl]);

  const buildWaUrl = (phoneWa: string) =>
    mandatoryWaText
      ? `https://wa.me/${phoneWa}?text=${encodeURIComponent(mandatoryWaText)}`
      : '#';

  if (!order) {
    return (
      <div className={`flex min-h-full flex-col items-center justify-center p-6 ${T.bgPage}`}>
        <p className={`text-sm font-bold ${T.muted}`}>لا يوجد طلب لعرض تأكيده</p>
        <button
          type="button"
          onClick={closeSubView}
          className={`mt-3 rounded-xl px-5 py-2.5 text-xs font-extrabold ${T.brandBtn}`}
        >
          العودة للرئيسية
        </button>
      </div>
    );
  }

  const cancelLeftMs = remainingCancelWindowMs(order);
  const totalPieces = order.items.reduce((sum, it) => sum + it.qty, 0);
  const isWaSent = Boolean(order.whatsappCopySent);
  const activeShotUrl = customShotUrl || realShotUrl || summaryShotUrl;
  const activeShotFile = customShotFile || realShotFile;

  const ensureReadyScreenshot = async (): Promise<{ file: File; dataUrl: string } | null> => {
    if (customShotFile && customShotUrl) {
      return { file: customShotFile, dataUrl: customShotUrl };
    }
    if (realShotFile && realShotUrl) {
      return { file: realShotFile, dataUrl: realShotUrl };
    }
    return captureLiveOrderScreenshot(true);
  };

  const guardMandatoryDispatch = (action: () => void) => {
    if (!isWaSent) {
      showToast(
        'مسار إجباري: يجب إرسال الاستمارة ولقطة شاشة الملخص إلى أحد رقمي واتساب يمن سيلو أولاً',
        'error',
      );
      return;
    }
    action();
  };

  const handleCustomShotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomShotUrl(reader.result);
        setCustomShotFile(file);
        showToast('تم إرفاق لقطة شاشة حقيقية من جهازك لإرسالها مع التأكيد ✓', 'success');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDispatchWhatsApp = async (targetWa: string, label: string) => {
    setShotLoading(true);
    try {
      const ready = await ensureReadyScreenshot();
      if (ready) {
        const dl = document.createElement('a');
        dl.href = ready.dataUrl;
        dl.download = ready.file.name;
        document.body.appendChild(dl);
        dl.click();
        document.body.removeChild(dl);
      } else {
        await downloadOrderSummaryPng(order, settings);
      }

      navigator.clipboard?.writeText(mandatoryWaText).catch(() => {});

      const anchor = document.createElement('a');
      anchor.href = buildWaUrl(targetWa);
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      markOrderWhatsAppCopySent(order.id);
      showToast(
        `تم تنزيل لقطة الشاشة الحقيقية وفتح واتساب (${label}) لإرسالها مع الاستمارة ✓`,
        'success',
      );
    } catch {
      showToast('تعذر تجهيز لقطة الشاشة — يمكنك نسخ الاستمارة ومشاركتها يدوياً', 'error');
    } finally {
      setShotLoading(false);
    }
  };

  const handleShareWithScreenshot = async () => {
    setShotLoading(true);
    try {
      const ready = await ensureReadyScreenshot();
      if (!ready) {
        showToast('تعذر التقاط لقطة شاشة حقيقية للطلب', 'error');
        return;
      }
      const mode = await shareScreenshotFileToWhatsApp({
        file: ready.file,
        dataUrl: ready.dataUrl,
        fileName: ready.file.name,
        title: `استمارة تأكيد طلب يمن سيلو ${order.orderNo}`,
        whatsappText: mandatoryWaText,
        targetWhatsApp: primaryWhatsApp,
      });
      markOrderWhatsAppCopySent(order.id);
      showToast(
        mode === 'shared'
          ? 'تم إرسال لقطة الشاشة الحقيقية + استمارة الطلب بنجاح ✓'
          : 'تم تنزيل لقطة الشاشة الحقيقية وفتح واتساب يمن سيلو الرئيسي ✓',
        'success',
      );
    } catch {
      showToast('تعذر مشاركة لقطة شاشة الطلب', 'error');
    } finally {
      setShotLoading(false);
    }
  };

  const handleDownloadShotOnly = async () => {
    setShotLoading(true);
    try {
      const ready = await ensureReadyScreenshot();
      if (ready) {
        const dl = document.createElement('a');
        dl.href = ready.dataUrl;
        dl.download = ready.file.name;
        document.body.appendChild(dl);
        dl.click();
        document.body.removeChild(dl);
        showToast(`تم تنزيل لقطة الشاشة الحقيقية (${ready.file.name}) ✓`, 'success');
      } else {
        const fileName = await downloadOrderSummaryPng(order, settings);
        showToast(`تم تنزيل لقطة شاشة الملخص (${fileName}) ✓`, 'success');
      }
    } catch {
      showToast('تعذر حفظ لقطة الشاشة', 'error');
    } finally {
      setShotLoading(false);
    }
  };

  const handleCopyOrderNo = () => {
    navigator.clipboard?.writeText(order.orderNo);
    showToast(`تم نسخ رقم الطلب الوحيد ${order.orderNo} ✓`, 'success');
  };

  const handleCopyMessage = () => {
    navigator.clipboard?.writeText(mandatoryWaText);
    showToast('تم نسخ نص استمارة تأكيد الطلب كاملة ✓', 'success');
  };

  const handleDownloadPdf = async () => {
    setPdfLoading(true);
    try {
      await downloadOrderSummaryPdf(buildOrderSummaryInputFromOrder(order, settings));
      showToast(`تم تحميل فاتورة الطلب ${order.orderNo} PDF ✓`, 'success');
    } catch {
      showToast('تعذر إنشاء ملف PDF', 'error');
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className={`min-h-full pb-12 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={() =>
            guardMandatoryDispatch(() => {
              closeSubView();
              setActiveTab('orders');
            })
          }
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl p-2 hover:bg-t-surface"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold">استمارة تأكيد الطلب</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl p-2 transition hover:bg-t-surface"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div className="mx-auto max-w-2xl space-y-4 p-4">
        {/* Official Yemen Seloo Branded Confirmation Form Card (Target of Live Screenshot Capture) */}
        <div
          ref={orderCaptureRef}
          className="overflow-hidden rounded-3xl border border-t-border bg-t-card shadow-md"
        >
          <div className="bg-gradient-to-l from-[#7C3AED] via-[#6D28D9] to-[#5B21B6] p-5 text-white dark:from-[#36169E] dark:via-[#25116E] dark:to-[#170A46]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo className="h-12 w-12 shrink-0 border border-white/25" roundedClass="rounded-2xl" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-white/85">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                    <span className="truncate">مستند طلب مؤكد برقم فريد غير قابل للتكرار</span>
                  </div>
                  <h1 className="truncate text-lg font-black">
                    استمارة تأكيد طلب رسمية — {settings.companyNameAr || 'يمن سيلو'}
                  </h1>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyOrderNo}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-black hover:bg-white/25"
              >
                <span dir="ltr" className="tabular-nums">
                  {order.orderNo}
                </span>
                <Copy data-screenshot-ignore="true" className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-white/12 p-3 text-center text-xs">
              <div>
                <div className="text-[10px] text-white/75">الإجمالي الكلي</div>
                <div className="mt-0.5 font-black tabular-nums">
                  {formatMoney(order.totalLocal, order.currency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-white/75">إجمالي القطع</div>
                <div className="mt-0.5 font-black tabular-nums">{totalPieces} قطعة</div>
              </div>
              <div>
                <div className="text-[10px] text-white/75">تاريخ التسجيل</div>
                <div className="mt-0.5 font-black">{formatDateAr(order.createdAt)}</div>
              </div>
            </div>
          </div>

          <div className="space-y-3 p-4 text-xs">
            {/* Customer & Delivery Data */}
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-t-subtle bg-t-surface/60 p-3 sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 shrink-0 text-t-brand-accent" />
                <div>
                  <div className="text-[10px] text-t-muted">اسم العميل المستلم</div>
                  <div className="font-extrabold text-t-ink">{order.address.receiverName}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-t-brand-accent" />
                <div>
                  <div className="text-[10px] text-t-muted">رقم التواصل</div>
                  <div dir="ltr" className="text-right font-extrabold text-t-ink tabular-nums">
                    {order.address.phone}
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-2 sm:col-span-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-t-brand-accent" />
                <div>
                  <div className="text-[10px] text-t-muted">عنوان التوصيل وطريقة الشحن</div>
                  <div className="font-bold text-t-ink">
                    {order.address.city}
                    {order.address.district ? ` — ${order.address.district}` : ''}
                    {order.address.line ? ` · ${order.address.line}` : ''}
                  </div>
                  {order.shippingDetails && (
                    <div className="mt-0.5 text-[11px] font-bold text-t-brand-ink">
                      {order.shippingDetails.method === 'governorate_office'
                        ? `شحن للمحافظات (${order.shippingDetails.governorate || order.address.city}) — ${
                            order.shippingDetails.transportCompany || 'اختيار يمن سيلو'
                          }`
                        : order.shippingDetails.method === 'customer_driver'
                        ? `تسليم لسائق خاص (${order.shippingDetails.driverName || ''} · ${
                            order.shippingDetails.driverPhone || ''
                          })`
                        : 'توصيل محلي مباشر داخل المدينة'}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Financial & Payment Breakdown */}
            <div className="rounded-2xl border border-t-subtle bg-t-surface/60 p-3 space-y-1.5">
              <div className="flex items-center justify-between font-bold text-t-ink">
                <span>طريقة الدفع والعملة</span>
                <span className="text-t-brand-ink">
                  {order.paymentPlan === 'half_deferred' ? 'طلب آجل (50% مقدم)' : 'دفع كامل 100%'} ·{' '}
                  {CURRENCY_META[order.currency].shortAr}
                </span>
              </div>
              {order.paymentPlan === 'half_deferred' && (
                <div className="flex items-center justify-between rounded-xl border border-amber-300/70 bg-amber-50/80 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200">
                  <span>طلب آجل مسجّل (يلزم إرسال الاستمارة لواتساب يمن سيلو)</span>
                  <span className="tabular-nums">
                    المقدم: {formatMoney(order.upfrontDueLocal, order.currency)}
                  </span>
                </div>
              )}
              {order.payment && (
                <div className="flex items-center justify-between text-[11px] text-t-ink-soft">
                  <span>الحوالة المسجلة: {order.payment.senderName}</span>
                  <span className="font-extrabold text-t-brand-accent">
                    مرجع: {order.payment.refNo}
                  </span>
                </div>
              )}
              {order.remainingLocal > 0 && (
                <div className="flex items-center justify-between rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-800 dark:bg-amber-950/35 dark:text-amber-300">
                  <span>المتبقي للسداد الآجل</span>
                  <span className="tabular-nums">{formatMoney(order.remainingLocal, order.currency)}</span>
                </div>
              )}
            </div>

            {/* Ordered Items Included in Live Screenshot */}
            <div className="rounded-2xl border border-t-subtle bg-t-surface/60 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span>القطع المشمولة بالاستمارة ({order.items.length})</span>
                <span className="text-t-brand-accent">
                  {order.status === 'verifying'
                    ? 'تم إرسال الحوالة للمراجعة'
                    : order.status === 'processing'
                    ? 'قيد التجهيز'
                    : 'بانتظار السداد'}
                </span>
              </div>
              <div className="space-y-1.5">
                {order.items.map((it, idx) => (
                  <div
                    key={`${it.goodsId}_${idx}`}
                    className="flex items-center gap-2.5 rounded-xl border border-t-subtle bg-t-card p-2 text-xs"
                  >
                    {it.imageUrl ? (
                      <img
                        src={sheinProxyImageUrl(it.imageUrl)}
                        alt={it.title}
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-t-surface-muted text-t-brand-accent">
                        <ShoppingBag className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-t-ink">{it.title}</div>
                      <div className="text-[11px] text-t-muted">
                        {[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'} · ×{it.qty}
                      </div>
                    </div>
                    <span className="font-black text-t-brand-accent tabular-nums">
                      {(it.unitPriceSar * it.qty).toFixed(2)} ر.س
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Transfer Slip & Cart Share Link Inside Captured Sheet */}
            {(order.payment?.proofUrl || shortCartUrl || rawCartUrl) && (
              <div className="grid grid-cols-1 gap-2 rounded-2xl border border-t-subtle bg-t-surface/60 p-3 sm:grid-cols-2">
                {order.payment?.proofUrl && (
                  <div className="flex items-center gap-2.5">
                    <img
                      src={order.payment.proofUrl}
                      alt="إيصال الحوالة"
                      className="h-14 w-14 shrink-0 rounded-xl border border-t-border bg-white object-cover"
                    />
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-t-muted">صورة الحوالة المرفقة</div>
                      <div className="truncate font-extrabold text-t-ink">
                        {order.payment.senderName || 'محوِّل'}
                      </div>
                      <div className="text-[10px] font-bold text-t-brand-accent" dir="ltr">
                        #{order.payment.refNo}
                      </div>
                    </div>
                  </div>
                )}
                {(shortCartUrl || rawCartUrl) && (
                  <div className={order.payment?.proofUrl ? '' : 'sm:col-span-2'}>
                    <div className="flex items-center gap-1 text-[10px] font-bold text-t-muted">
                      <Link2 className="h-3 w-3 text-t-brand-accent" />
                      <span>رابط سلة يمن سيلو المرجعي</span>
                    </div>
                    <div
                      dir="ltr"
                      className="mt-1 truncate rounded-lg border border-t-subtle bg-t-card px-2 py-1.5 text-[10px] font-mono text-t-ink-soft"
                    >
                      {shortCartUrl || rawCartUrl}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Live Real Order Screenshot Preview & Upload Controls */}
        <div className={`rounded-2xl border border-t-border p-4 space-y-3 ${T.card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-t-brand-ink">
              <Camera className="h-4 w-4 text-t-brand-accent" />
              <span>
                {customShotUrl
                  ? 'لقطة الشاشة الحقيقية المرفقة من جهازك'
                  : 'لقطة الشاشة الحقيقية الجاهزة للإرسال عند التأكيد'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={capturingLiveShot}
                onClick={() => void captureLiveOrderScreenshot(false)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-t-border bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-brand-ink hover:bg-t-surface-muted disabled:opacity-50"
              >
                {capturingLiveShot ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>التقاط الآن</span>
              </button>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-xl border border-t-border bg-t-card px-2.5 py-1 text-[11px] font-bold text-t-brand-ink hover:bg-t-surface">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>إرفاق لقطة</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCustomShotUpload}
                  className="hidden"
                />
              </label>
              {customShotUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomShotUrl('');
                    setCustomShotFile(null);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>استخدام الالتقاط التلقائي</span>
                </button>
              )}
              <button
                type="button"
                disabled={shotLoading || !activeShotUrl}
                onClick={handleDownloadShotOnly}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-t-border bg-t-card px-2.5 py-1 text-[11px] font-bold text-t-brand-ink hover:bg-t-surface disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تنزيل PNG</span>
              </button>
            </div>
          </div>

          {activeShotUrl ? (
            <div className="relative group">
              <img
                src={activeShotUrl}
                alt={`لقطة شاشة حقيقية لطلب ${order.orderNo}`}
                onClick={() => setShotZoomOpen(true)}
                className="max-h-72 w-full cursor-pointer rounded-2xl border border-t-subtle bg-white object-contain dark:bg-[#0D091B]"
              />
              <button
                type="button"
                onClick={() => setShotZoomOpen(true)}
                className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-xl bg-black/65 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-black/80"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>معاينة مكبّرة</span>
              </button>
              {activeShotFile && (
                <span className="absolute top-2.5 right-2.5 rounded-lg bg-emerald-600/90 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  PNG حقيقي جاهز ({Math.max(1, Math.round(activeShotFile.size / 1024))} KB)
                </span>
              )}
            </div>
          ) : (
            <div className="flex h-28 items-center justify-center gap-2 rounded-2xl border border-dashed border-t-border text-xs font-bold text-t-muted">
              <Loader2 className="h-4 w-4 animate-spin text-t-brand-accent" />
              <span>جاري التقاط لقطة الشاشة الحقيقية للاستمارة والقطع...</span>
            </div>
          )}
        </div>

        {/* MANDATORY WHATSAPP DISPATCH GATE (STRICT — NO UNSENT BYPASS) */}
        <div
          className={`rounded-2xl border-2 p-4 shadow-sm space-y-3 ${
            isWaSent
              ? 'border-emerald-500 bg-emerald-50/75 dark:border-emerald-700 dark:bg-emerald-950/25'
              : 'border-[#25D366] bg-t-card ring-2 ring-[#25D366]/20'
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#25D366] text-white shadow-xs">
              <MessageCircle className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black text-t-ink">
                  إرسال استمارة تأكيد الطلب + لقطة الشاشة الحقيقية لواتساب يمن سيلو
                </h2>
                <span
                  className={`text-[11px] font-black ${
                    isWaSent
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {isWaSent ? '✓ تم التوجيه والإرسال' : '🔒 إلزامي — يُفتح التتبع بعد الإرسال'}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-t-muted">
                {isWaSent
                  ? 'تم توثيق إرسال الاستمارة الرسمية ولقطة الشاشة الحقيقية التي تضم تفاصيل الطلب وصور القطع والحوالة إلى واتساب يمن سيلو.'
                  : 'يُرسل هذا الزر لقطة الشاشة الحقيقية الفعلية للاستمارة (بجميع القطع والأسعار وصورة الحوالة ورابط السلة) مباشرة عند التأكيد:'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={shotLoading || capturingLiveShot}
            onClick={handleShareWithScreenshot}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black shadow-sm disabled:opacity-60 ${T.brandBtn}`}
          >
            {shotLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
            <span>إرسال لقطة الشاشة الحقيقية + الاستمارة مباشرة</span>
          </button>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={shotLoading || capturingLiveShot}
              onClick={() => handleDispatchWhatsApp(primaryWhatsApp, `الرئيسي ${primaryPhone}`)}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-black shadow-sm disabled:opacity-60 ${T.whatsappBtn}`}
            >
              <Send className="h-4 w-4 shrink-0" />
              <span dir="ltr" className="truncate">
                واتساب الرئيسي ({primaryPhone})
              </span>
            </button>
            <button
              type="button"
              disabled={shotLoading || capturingLiveShot}
              onClick={() => handleDispatchWhatsApp(secondaryWhatsApp, `الثانوي ${secondaryPhone}`)}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#25D366] bg-[#25D366]/10 px-3.5 py-2.5 text-xs font-black text-emerald-700 transition hover:bg-[#25D366]/20 disabled:opacity-60 dark:text-emerald-300"
            >
              <Send className="h-4 w-4 shrink-0" />
              <span dir="ltr" className="truncate">
                واتساب الثانوي ({secondaryPhone})
              </span>
            </button>
          </div>

          <details className="rounded-xl border border-t-subtle bg-t-surface/70 p-2.5 text-xs">
            <summary className="cursor-pointer font-bold text-t-brand-ink">
              معاينة نص استمارة الواتساب الرسمية (رابط السلة + روابط SHEIN المباشرة)
            </summary>
            <textarea
              readOnly
              value={mandatoryWaText}
              rows={9}
              className={`mt-2 w-full rounded-xl p-2.5 text-[11px] leading-relaxed ${T.input}`}
            />
            <button
              type="button"
              onClick={handleCopyMessage}
              className={`mt-2 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold ${T.brandOutlineBtn}`}
            >
              <Copy className="h-3.5 w-3.5" />
              نسخ الاستمارة كاملة
            </button>
          </details>
        </div>

        {/* 24h Cancel Window Notice */}
        {cancelLeftMs > 0 && (
          <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              يحق لك تعديل أو إلغاء الطلب مجاناً خلال 24 ساعة من الآن (المتبقي:{' '}
              {formatRemainingHoursAr(cancelLeftMs)}).
            </span>
          </div>
        )}

        {/* Secondary Navigation Actions (Strictly Locked until Mandatory WhatsApp Dispatch) */}
        <div className="space-y-2">
          {!isWaSent && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              <span>أرسل الاستمارة إلى واتساب يمن سيلو أعلاه لفك القفل وتفعيل المتابعة</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => guardMandatoryDispatch(() => openOrderDetail(order.id))}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-3 text-xs font-extrabold transition ${
                isWaSent ? T.brandBtn : 'bg-gray-200 text-gray-500 dark:bg-[#1B1536] dark:text-[#786BA6]'
              }`}
            >
              <Package className="h-4 w-4" />
              تتبّع وتفاصيل الطلب
            </button>
            <button
              type="button"
              disabled={pdfLoading}
              onClick={() => guardMandatoryDispatch(handleDownloadPdf)}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-3 text-xs font-extrabold disabled:opacity-50 ${
                isWaSent
                  ? T.brandOutlineBtn
                  : 'border border-gray-200 bg-gray-100 text-gray-400 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#786BA6]'
              }`}
            >
              {pdfLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              تحميل فاتورة PDF
            </button>
            <button
              type="button"
              onClick={() => guardMandatoryDispatch(() => openSubView('statement'))}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold ${
                isWaSent
                  ? 'border border-t-border bg-t-card text-t-brand-ink hover:bg-t-surface'
                  : 'border border-gray-200 bg-gray-100 text-gray-400 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#786BA6]'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4" />
              كشف الحساب المالي
            </button>
            <button
              type="button"
              onClick={() => guardMandatoryDispatch(() => openSubView('receipts'))}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold ${
                isWaSent
                  ? 'border border-t-border bg-t-card text-t-brand-ink hover:bg-t-surface'
                  : 'border border-gray-200 bg-gray-100 text-gray-400 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#786BA6]'
              }`}
            >
              <ReceiptText className="h-4 w-4" />
              صفحة «إيصال»
            </button>
            <button
              type="button"
              onClick={() =>
                guardMandatoryDispatch(() => {
                  closeSubView();
                  setActiveTab('store');
                })
              }
              className={`col-span-2 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold ${
                isWaSent
                  ? 'border border-t-subtle bg-t-card text-t-ink-soft hover:bg-t-surface'
                  : 'border border-gray-200 bg-gray-100 text-gray-400 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#786BA6]'
              }`}
            >
              <ShoppingBag className="h-4 w-4" />
              متابعة التسوق في المتجر
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Zoom Modal for Live Screenshot */}
      {shotZoomOpen && activeShotUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setShotZoomOpen(false)}
        >
          <div
            className="relative max-h-[92vh] w-full max-w-2xl overflow-auto rounded-2xl bg-t-card p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-extrabold text-t-ink">
                معاينة لقطة الشاشة الحقيقية — {order.orderNo}
              </span>
              <button
                type="button"
                onClick={() => setShotZoomOpen(false)}
                className="rounded-lg p-1.5 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={activeShotUrl}
              alt={`معاينة لقطة طلب ${order.orderNo}`}
              className="w-full rounded-xl border border-t-subtle object-contain bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
