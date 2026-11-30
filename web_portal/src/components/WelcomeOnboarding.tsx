import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { SELOO_CONFIG } from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { BrandLogo } from './BrandLogo';

export const WELCOME_ONBOARDING_STORAGE_KEY = 'seloo_welcome_onboarding_seen_v1';

interface OnboardingSlide {
  id: string;
  kicker: string;
  title: string;
  description: string;
  highlights: string[];
  icon: React.ElementType;
  accentGradient: string;
}

const SLIDES: OnboardingSlide[] = [
  {
    id: 'shein_import',
    kicker: 'الخطوة 1 · تسوّق عالمي بسعر محلي',
    title: 'استيراد فوري من SHEIN والكتالوج',
    description:
      'انسخ رابط أي منتج أو سلة شي إن كاملة (حتى 99 قطعة) أو امسح الباركود بالكاميرا، وسيجلب التطبيق الصور والمقاسات والألوان والأسعار تلقائياً.',
    highlights: [
      'عرض الأسعار بالريال السعودي والدولار واليمني (شمال وجنوب)',
      'اختيار المقاسات والألوان وتحديث السعر الفعلي لكل مقاس',
      'احتساب تلقائي للوزن، رسوم الخدمة، والشحن المجاني عند تجاوز الحد',
    ],
    icon: ShoppingBag,
    accentGradient: 'from-[#7C3AED] via-[#6D28D9] to-[#4C1D95]',
  },
  {
    id: 'flexible_pay',
    kicker: 'الخطوة 2 · مرونة مالية وثبات الصرف',
    title: 'دفع كامل أو تقسيط آجل 50%',
    description:
      'ثبّت سعر الصرف المعتمد يوم تأكيد طلبك وادفع كاملاً أو 50% مقدماً للطلبات المؤهلة مع توثيق كل دفعة بإيصالات PDF معتمدة.',
    highlights: [
      'دعم الكوبونات والخصومات ومحفظة الاسترداد الفوري',
      'إرسال استمارة التأكيد الرسمية ولقطة شاشة الطلب بضغطة واحدة',
      'كشف حساب مالي واضح ومتابعة لحظية لكل حوالة وإيصال',
    ],
    icon: Wallet,
    accentGradient: 'from-[#5B21B6] via-[#7C3AED] to-[#6D28D9]',
  },
  {
    id: 'price_alerts',
    kicker: 'الخطوة 3 · أسعار حقيقية بلا مفاجآت',
    title: 'مراقبة العروض ومزامنة الأسعار المخفضة',
    description:
      'تابع أي منتج في كتالوج يمن سيلو لتصلك إشعارات فورية عند نزول سعره، وزامن سلتك مباشرة مع الأسعار الترويجية الفعلية في SHEIN.',
    highlights: [
      'مقارنة السعر الترويجي بعد الخصم مع السعر الأصلي ونسبة التوفير',
      'استوديو المسوّق لنشر المنتجات وتحديد هامش الربح في الكتالوج',
      'تذكير تلقائي للسلة غير المكتملة للحفاظ على اختياراتك',
    ],
    icon: BellRing,
    accentGradient: 'from-[#6D28D9] via-[#5B21B6] to-[#3B0764]',
  },
  {
    id: 'shipping_track',
    kicker: 'الخطوة 4 · من الصين حتى بابك أو محافظتك',
    title: 'خريطة شحن حية وتوقيع استلام إلكتروني',
    description:
      'راقب رحلة شحنتك عبر كل محطة من مستودعات الصين والإمارات والسعودية وحتى مقر الشركة في تعز أو مكتب النقل لمحافظتك.',
    highlights: [
      'بوليصة شحن وبوليصة تسليم مخصصة جاهزة للطباعة والمشاركة',
      'إمكانية تعديل الطلب أو الإلغاء مجاناً خلال أول 24 ساعة',
      'دعم ذكي مرتبط بطلباتك وفريق خدمة عملاء مباشر عبر واتساب',
    ],
    icon: Truck,
    accentGradient: 'from-[#4C1D95] via-[#6D28D9] to-[#7C3AED]',
  },
];

interface WelcomeOnboardingProps {
  open: boolean;
  onComplete: () => void;
}

export const WelcomeOnboarding: React.FC<WelcomeOnboardingProps> = ({
  open,
  onComplete,
}) => {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open]);

  if (!open) return null;

  const slide = SLIDES[stepIndex];
  const SlideIcon = slide.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === SLIDES.length - 1;

  const finishOnboarding = () => {
    try {
      window.localStorage.setItem(WELCOME_ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore storage failure
    }
    onComplete();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-onboarding-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4 dark:bg-black/80"
    >
      <div
        className={`flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl shadow-2xl sm:rounded-3xl ${T.card}`}
      >
        {/* Top Hero Banner */}
        <div
          className={`relative bg-gradient-to-l ${slide.accentGradient} px-5 pt-5 pb-6 text-white`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo
                className="h-10 w-10 shrink-0 border border-white/25 bg-white"
                roundedClass="rounded-xl"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-white/85">
                  أهلاً بك في {SELOO_CONFIG.appName}
                </div>
                <div className="truncate text-[11px] text-white/75">
                  {SELOO_CONFIG.tagline}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={finishOnboarding}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/25"
            >
              <span>تخطي التجربة</span>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-5 flex items-start gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
              <SlideIcon className="h-7 w-7 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-white/80 tabular-nums">
                {slide.kicker}
              </div>
              <h2
                id="welcome-onboarding-title"
                className="mt-1 text-lg font-black leading-snug text-white"
              >
                {slide.title}
              </h2>
            </div>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-sm leading-relaxed text-t-ink-soft">
            {slide.description}
          </p>

          <div className="space-y-2.5 rounded-2xl border border-t-border bg-t-surface/75 p-4">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-t-brand-ink">
              <Sparkles className="h-4 w-4 text-t-brand-accent" />
              <span>أبرز ما ستحصل عليه:</span>
            </div>
            <ul className="space-y-2">
              {slide.highlights.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-t-ink"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-t-muted">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="h-4 w-4 text-t-brand-accent" />
              تجربة تسوق وشحن موثوقة لجميع المحافظات اليمنية
            </span>
            <span className="font-extrabold text-t-brand-ink tabular-nums">
              {stepIndex + 1} / {SLIDES.length}
            </span>
          </div>
        </div>

        {/* Bottom Step Controls */}
        <div className="border-t border-t-subtle bg-t-card px-5 py-4 space-y-3">
          {/* Interactive Step Tabs */}
          <div className="flex items-center justify-center gap-2">
            {SLIDES.map((s, idx) => {
              const active = idx === stepIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`الانتقال إلى الخطوة ${idx + 1}`}
                  onClick={() => setStepIndex(idx)}
                  className={`h-2.5 rounded-full transition-all ${
                    active
                      ? 'w-8 bg-t-brand'
                      : 'w-2.5 bg-t-border hover:bg-t-brand-accent/60'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            {!isFirst ? (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
              >
                <ArrowRight className="h-4 w-4" />
                <span>السابق</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={finishOnboarding}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-t-subtle px-4 py-2.5 text-xs font-bold text-t-muted transition hover:bg-t-surface hover:text-t-ink"
              >
                تخطي والبدء
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={finishOnboarding}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black shadow-sm ${T.brandBtn}`}
              >
                <span>ابدأ التسوق في يمن سيلو</span>
                <CheckCircle2 className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(SLIDES.length - 1, i + 1))}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black shadow-sm ${T.brandBtn}`}
              >
                <span>التالي</span>
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
