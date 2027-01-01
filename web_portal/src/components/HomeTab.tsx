import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Headphones,
  Info,
  MapPin,
  Phone,
  Receipt,
  ReceiptText,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { SELOO_CONFIG, formatDateAr, formatMoney, sheinProxyImageUrl } from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import { BrandLogo } from './BrandLogo';

export const HomeTab: React.FC = () => {
  const {
    setActiveTab,
    settings,
    theme,
    currency,
    isMarketer,
    openSubView,
    orders,
    reviews,
    abandonedCartReminder,
    dismissAbandonedCartReminder,
  } = useSeloo();
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled' && o.status !== 'delivered').length,
    [orders],
  );
  const deferredRemainingCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.paymentPlan === 'half_deferred' &&
          o.remainingLocal > 0 &&
          o.status !== 'cancelled',
      ).length,
    [orders],
  );
  const approvedReceiptsCount = useMemo(
    () =>
      orders.reduce(
        (sum, o) => sum + o.receipts.filter((r) => r.status === 'approved').length,
        0,
      ),
    [orders],
  );

  const approvedReviews = useMemo(
    () => reviews.filter((r) => r.status === 'approved'),
    [reviews],
  );
  const avgRating = useMemo(() => {
    if (approvedReviews.length === 0) return '5.0';
    const sum = approvedReviews.reduce((acc, r) => acc + r.rating, 0);
    return (sum / approvedReviews.length).toFixed(1);
  }, [approvedReviews]);

  const services: Array<{
    icon: React.ElementType;
    title: string;
    subtitle: string;
    onClick: () => void;
  }> = [
    {
      icon: ShoppingBag,
      title: 'كتالوج يمن سيلو المختار',
      subtitle: 'قطع جاهزة ومختارة بأسعار شفافة بالريال والدولار واليمني',
      onClick: () => setActiveTab('catalog'),
    },
    {
      icon: Store,
      title: 'متجر واستيراد روابط SHEIN',
      subtitle: 'الصق أي رابط من شي إن وأضفه للسلة مع تسعير فوري',
      onClick: () => setActiveTab('store'),
    },
    {
      icon: ArrowLeftRight,
      title: 'تسعير شفاف: سعودي · دولار · شمال · جنوب',
      subtitle: `1$ = ${(settings.sarPerUsd || 3.75).toFixed(2)} ر.س · ${settings.rateNorth} شمال · ${settings.rateSouth} جنوب`,
      onClick: () => setActiveTab('cart'),
    },
    {
      icon: Truck,
      title: 'متابعة الطلبات ومراحل الشحن والتسليم',
      subtitle: 'تتبع حي (الصين ← الإمارات ← السعودية ← اليمن) وإلغاء خلال 24 ساعة',
      onClick: () => setActiveTab('orders'),
    },
    {
      icon: Headphones,
      title: 'دعم ذكي ومباشر',
      subtitle: 'مساعد فوري مرتبط بطلباتك وفريق خدمة عملاء',
      onClick: () => setActiveTab('support'),
    },
  ];

  return (
    <div className={`mx-auto min-h-full max-w-2xl px-5 py-6 ${T.bgPage}`}>
      <div className="flex flex-col items-center text-center">
        <BrandLogo
          className={
            theme === 'dark'
              ? 'mt-1 h-32 w-32 shadow-xl shadow-t-brand/35 ring-2 ring-t-brand/60'
              : 'mt-1 h-28 w-28 border-2 border-t-border bg-t-surface p-2 shadow-sm'
          }
          roundedClass={theme === 'dark' ? 'rounded-3xl' : 'rounded-full'}
          alt={SELOO_CONFIG.appName}
        />

        <h1 className="mt-4 text-2xl font-black text-t-brand-accent">
          شركة يمن سيلو
        </h1>
        <p className="mt-0.5 text-[11px] font-semibold tracking-[0.25em] text-t-brand-accent">
          YEMEN SELOO
        </p>
        <p className="mt-1.5 text-xs text-t-muted">{SELOO_CONFIG.tagline}</p>

        {/* إشعار تلقائي للسلة المتروكة بعد مرور 24 ساعة */}
        {abandonedCartReminder.active && (
          <div className="mt-4 w-full rounded-2xl border-2 border-amber-400 bg-gradient-to-l from-amber-50 via-white to-amber-50/70 p-4 text-right shadow-sm dark:border-amber-600/70 dark:from-amber-950/50 dark:via-[#1B1536] dark:to-amber-950/30">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-black text-amber-950 dark:text-amber-100">
                      منتجات في سلتك لم يُكتمل شراؤها!
                    </span>
                    <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900 dark:text-amber-200 tabular-nums">
                      منذ {abandonedCartReminder.hoursElapsed} ساعة
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-bold text-amber-900/90 dark:text-amber-200/90">
                    لديك {abandonedCartReminder.unitsCount} قطعة في السلة بقيمة{' '}
                    <span className="font-black text-t-brand-accent tabular-nums">
                      {formatMoney(abandonedCartReminder.totalLocal, currency)}
                    </span>{' '}
                    — أكمل طلبك قبل تغير الأسعار أو نفاد الكمية.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissAbandonedCartReminder}
                title="إخفاء التذكير مؤقتاً"
                className="rounded-lg p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {abandonedCartReminder.previewItems.length > 0 && (
              <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
                {abandonedCartReminder.previewItems.map((item) => (
                  <div
                    key={item.lineId}
                    className="flex shrink-0 items-center gap-2 rounded-xl border border-amber-200 bg-white px-2 py-1.5 dark:border-amber-800/60 dark:bg-[#130F24]"
                  >
                    {item.imageUrl ? (
                      <img
                        src={sheinProxyImageUrl(item.imageUrl)}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 rounded-lg object-cover"
                      />
                    ) : (
                      <ShoppingBag className="h-5 w-5 text-amber-600" />
                    )}
                    <div className="max-w-[130px]">
                      <div className="truncate text-[11px] font-bold text-t-ink">{item.title}</div>
                      <div className="text-[10px] text-t-muted">الكمية: {item.quantity}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('cart')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold shadow-xs ${T.brandBtn}`}
              >
                <ShoppingCart className="h-4 w-4" />
                <span>إكمال الشراء الآن</span>
              </button>
              <button
                type="button"
                onClick={dismissAbandonedCartReminder}
                className="rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-50 dark:border-amber-700 dark:bg-[#130F24] dark:text-amber-200"
              >
                تذكير لاحقاً
              </button>
            </div>
          </div>
        )}

        {/* البطاقات السريعة: طلباتي + إيصال */}
        <div className="mt-5 grid w-full grid-cols-2 gap-3 text-right">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`group flex flex-col justify-between rounded-2xl p-3.5 text-right shadow-xs transition hover:border-t-brand ${T.cardBrand}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-t-surface-muted text-t-brand-accent">
                <ReceiptText className="h-5 w-5" />
              </div>
              {activeOrdersCount > 0 && (
                <span className="rounded-lg bg-t-surface-muted px-2 py-0.5 text-[10px] font-extrabold text-t-brand-ink tabular-nums">
                  {activeOrdersCount} نشط
                </span>
              )}
            </div>
            <div className="mt-3">
              <div className="text-sm font-black text-t-ink">طلباتي</div>
              <div className="mt-0.5 text-[11px] text-t-muted">
                متابعة الشحن والطلبات الآجلة
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openSubView('receipts')}
            className={`group flex flex-col justify-between rounded-2xl p-3.5 text-right shadow-xs transition hover:border-t-brand ${T.cardBrand}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Receipt className="h-5 w-5" />
              </div>
              {deferredRemainingCount > 0 ? (
                <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold text-amber-700 tabular-nums dark:text-amber-300">
                  {deferredRemainingCount} آجل متبقٍ
                </span>
              ) : (
                <span className="rounded-lg bg-emerald-500/10 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 tabular-nums dark:text-emerald-300">
                  {approvedReceiptsCount} معتمد
                </span>
              )}
            </div>
            <div className="mt-3">
              <div className="text-sm font-black text-t-ink">إيصال</div>
              <div className="mt-0.5 text-[11px] text-t-muted">
                رفع حوالة وسجل إيصالات السداد
              </div>
            </div>
          </button>
        </div>

        <div className={`mt-4 w-full rounded-2xl p-4 ${T.surface}`}>
          <Info className="mx-auto h-6 w-6 text-t-brand-accent" />
          <p className="mt-2 text-sm leading-relaxed text-t-ink-soft">
            تصفّح منتجات <strong>كتالوج يمن سيلو</strong> المختارة أو استورد أي رابط من <strong>SHEIN</strong> مباشرة، وأكّد طلبك بعملة منطقتك.
          </p>
          <div className="mt-3.5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold shadow-sm ${T.brandBtn}`}
            >
              <ShoppingBag className="h-4 w-4" />
              كتالوج يمن سيلو
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('store')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
            >
              <Store className="h-4 w-4" />
              {isMarketer ? 'متجر SHEIN واستوديو المسوّق' : 'استيراد من SHEIN'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cart')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
            >
              عرض السلة
            </button>
            {isMarketer && (
              <button
                type="button"
                onClick={() => openSubView('admin')}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-200"
              >
                لوحة الإدارة والكتالوج
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 w-full space-y-2.5 text-right">
          {services.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.title}
                type="button"
                onClick={s.onClick}
                className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-right transition hover:border-t-brand ${T.cardBrand}`}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-t-border bg-t-surface">
                  <Icon className="h-5 w-5 text-t-brand-accent" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-bold text-t-ink">{s.title}</div>
                  <div className="text-xs text-t-muted">{s.subtitle}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* آراء عملاؤنا في اليمن */}
        {approvedReviews.length > 0 && (
          <section className="mt-6 w-full space-y-3 text-right">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-t-ink">آراء عملاؤنا في اليمن</h2>
                <p className="text-[11px] text-t-muted">
                  تقييمات موثّقة بالصور بعد استلام الطلبات ومراجعتها من الإدارة
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-amber-500/15 px-2.5 py-1 text-xs font-black text-amber-700 tabular-nums dark:text-amber-300">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                <span>{avgRating}</span>
                <span className="text-[10px] font-bold">({approvedReviews.length})</span>
              </div>
            </div>

            <div className="space-y-3">
              {approvedReviews.slice(0, 6).map((rev) => (
                <div
                  key={rev.id}
                  className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.cardBrand}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black text-t-ink">
                          {rev.customerName}
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          طلب موثّق
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-t-muted">
                        <MapPin className="h-3 w-3 text-t-brand-accent" />
                        <span>{rev.governorate}</span>
                        <span>·</span>
                        <span>{formatDateAr(rev.createdAt)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`h-3.5 w-3.5 ${
                            n <= rev.rating
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-t-subtle-strong'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {rev.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-bold text-t-brand-ink">
                      {rev.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-lg bg-t-surface-muted px-2 py-0.5"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {rev.comment && (
                    <p className="text-xs leading-relaxed text-t-ink-soft">
                      «{rev.comment}»
                    </p>
                  )}

                  {rev.deliveryPhotoUrl && (
                    <button
                      type="button"
                      onClick={() => setZoomPhotoUrl(rev.deliveryPhotoUrl)}
                      className="block w-full overflow-hidden rounded-xl border border-t-subtle text-right transition hover:opacity-95"
                    >
                      <img
                        src={rev.deliveryPhotoUrl}
                        alt={`صورة استلام طلب ${rev.orderNo}`}
                        className="h-40 w-full object-cover"
                      />
                      <div className="bg-t-surface px-2.5 py-1 text-[10px] font-bold text-t-muted">
                        صورة استلام الطلب #{rev.orderNo} · اضغط للتكبير
                      </div>
                    </button>
                  )}

                  {rev.adminReply && (
                    <div className={`rounded-xl p-2.5 text-[11px] ${T.surface}`}>
                      <span className="font-black text-t-brand-ink">رد إدارة يمن سيلو: </span>
                      <span className="text-t-ink-soft">{rev.adminReply}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <a
          href={`tel:${settings.supportPhone || SELOO_CONFIG.supportPhone}`}
          className={`mt-6 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold shadow-sm ${T.brandBtn}`}
        >
          <Phone className="h-4 w-4" />
          <span>للتواصل: {settings.supportPhone || SELOO_CONFIG.supportPhone}</span>
        </a>

        <footer
          aria-label="معلومات يمن سيلو والتواصل الرسمي"
          className={`mt-6 rounded-2xl border p-4 text-center space-y-2.5 ${T.card}`}
        >
          <div className="space-y-1">
            <h2 className="text-sm font-black text-t-ink">يمن سيلو — Yemen Seloo</h2>
            <p className="text-[11px] font-bold leading-relaxed text-t-ink-soft">
              وسيطك الموثوق للتسوق من شي إن والتوصيل إلى اليمن
            </p>
            <p dir="ltr" className="text-[11px] leading-relaxed text-t-muted">
              Trusted shopping intermediary &amp; parcel delivery service from SHEIN to Yemen
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-t-ink-soft">
            <a href="tel:+967737383637" dir="ltr" className="hover:underline">
              +967737383637
            </a>
            <span className="text-t-muted">·</span>
            <span>Taiz, Yemen (تعز - اليمن)</span>
            <span className="text-t-muted">·</span>
            <a href="mailto:yemenseloo.shop@gmail.com" dir="ltr" className="hover:underline">
              yemenseloo.shop@gmail.com
            </a>
          </div>
          <div>
            <button
              type="button"
              onClick={() => openSubView('policies')}
              className="text-[11px] font-bold text-t-brand-ink hover:underline"
            >
              سياسة الخصوصية والشروط / Privacy &amp; Terms
            </button>
          </div>
        </footer>
      </div>

      {/* Image Lightbox Modal */}
      {zoomPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomPhotoUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-lg overflow-hidden rounded-2xl bg-t-card p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomPhotoUrl(null)}
              className="absolute left-3 top-3 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              aria-label="إغلاق"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={zoomPhotoUrl}
              alt="معاينة صورة الاستلام"
              className="max-h-[82vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
