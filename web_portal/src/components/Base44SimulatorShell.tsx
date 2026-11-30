import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  ChevronLeft,
  Circle,
  Eye,
  Headphones,
  LayoutDashboard,
  Maximize2,
  Megaphone,
  MessageCircle,
  Moon,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Square,
  Store,
  Sun,
  Truck,
  User,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { CURRENCY_META, ROLE_LABELS } from '../config/selooConfig';
import { useSeloo } from '../context/SelooContext';
import type { AppCurrency, UserRole } from '../types/seloo';
import { BrandLogo } from './BrandLogo';

interface Base44SimulatorShellProps {
  isPhoneFrame: boolean;
  onSetPhoneFrame: (next: boolean) => void;
  children: React.ReactNode;
}

type PhonePreset = 'android' | 'compact';

export const Base44SimulatorShell: React.FC<Base44SimulatorShellProps> = ({
  isPhoneFrame,
  onSetPhoneFrame,
  children,
}) => {
  const {
    user,
    isPrimaryManager,
    currency,
    setCurrency,
    subView,
    activeTab,
    switchRole,
    setActiveTab,
    openSubView,
    openOrderDetail,
    closeSubView,
    theme,
    toggleTheme,
    resetSimulationData,
    showToast,
  } = useSeloo();

  const [phonePreset, setPhonePreset] = useState<PhonePreset>('android');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dockTab, setDockTab] = useState<'live_preview' | 'shortcuts'>('live_preview');
  const [activeCheckpoint, setActiveCheckpoint] = useState<string>('live_cart_99');
  const [clockText, setClockText] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      setClockText(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      );
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const jumpToAdminTab = (role: UserRole, adminTab: string, checkpointId: string) => {
    setActiveCheckpoint(checkpointId);
    switchRole(role);
    try {
      window.sessionStorage.setItem('seloo_admin_initial_tab', adminTab);
    } catch {
      // ignore
    }
    openSubView('admin');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('seloo:admin-tab', { detail: adminTab }));
    }, 30);
    setDrawerOpen(false);
  };

  const jumpToOrdersFilter = (role: UserRole, filter: string | null, checkpointId: string) => {
    setActiveCheckpoint(checkpointId);
    switchRole(role);
    try {
      if (filter) {
        window.sessionStorage.setItem('seloo_orders_initial_filter', filter);
      } else {
        window.sessionStorage.removeItem('seloo_orders_initial_filter');
      }
    } catch {
      // ignore
    }
    closeSubView();
    setActiveTab('orders');
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: filter }));
    }, 30);
    setDrawerOpen(false);
  };

  const livePreviewFeatures: Array<{
    id: string;
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ElementType;
    onClick: () => void;
  }> = [
    {
      id: 'live_cart_99',
      title: 'سلة شي إن حتى 99 قطعة + الروابط المختصرة',
      subtitle: 'استيراد السلال الكبيرة ومعالجة روابط المشاركة القصيرة مباشرة',
      badge: 'جديد',
      icon: ShoppingCart,
      onClick: () => {
        setActiveCheckpoint('live_cart_99');
        switchRole('customer');
        closeSubView();
        setActiveTab('store');
        setDrawerOpen(false);
      },
    },
    {
      id: 'coupons_split',
      title: 'الكوبون المفتوح + OCR العربي + التقسيم بالاتجاهين',
      subtitle: 'بدون حد أدنى (0 ر.س) + مقارنة رابط شي إن + إرسال دفعة لمتصفح شي إن',
      badge: 'تفاعلي',
      icon: Scissors,
      onClick: () => jumpToAdminTab('manager', 'coupons_split', 'coupons_split'),
    },
    {
      id: 'external_orders',
      title: 'الطلبات الخارجية (خدمة العملاء — واتساب)',
      subtitle: 'تسجيل طلبات عملاء الواتساب واستيراد القطع والدفعات مباشرة',
      badge: 'خدمة العملاء',
      icon: MessageCircle,
      onClick: () => jumpToAdminTab('support', 'external_orders', 'external_orders'),
    },
    {
      id: 'marketer_browse',
      title: 'وضع تصفح المسوّق + حاسبة الربح',
      subtitle: 'صفحة شي إن ويب للمسوّق للنشر الفوري في الكتالوج وحساب الهامش',
      badge: 'المسوّق',
      icon: Megaphone,
      onClick: () => {
        setActiveCheckpoint('marketer_browse');
        switchRole('marketer');
        try {
          window.sessionStorage.setItem('seloo_marketer_shein_browser', '1');
        } catch {
          // ignore
        }
        closeSubView();
        setActiveTab('store');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('seloo:marketer-browse'));
        }, 40);
        setDrawerOpen(false);
      },
    },
    {
      id: 'shipping_map',
      title: 'خريطة الشحن التفاعلية والتوقيع الإلكتروني',
      subtitle: 'مسار الصين ⬅️ الإمارات ⬅️ السعودية ⬅️ تعز اليمن',
      badge: 'الشحن',
      icon: Truck,
      onClick: () => jumpToAdminTab('shipping', 'shipping', 'shipping_map'),
    },
  ];

  const checkpoints: Array<{
    id: string;
    title: string;
    subtitle: string;
    icon: React.ElementType;
    onClick: () => void;
  }> = [
    {
      id: 'team',
      title: 'المديران الرئيسيان والفريق الديناميكي',
      subtitle: 'apolich97 & abode212k محميان + إضافة/تغيير الأدوار',
      icon: Users,
      onClick: () => jumpToAdminTab('manager', 'team', 'team'),
    },
    {
      id: 'marketer',
      title: 'استوديو المسوّق + الأسعار الثلاثية',
      subtitle: 'استخراج رابط/كود SHEIN والتحويل التلقائي للشمال/الجنوب',
      icon: Megaphone,
      onClick: () => jumpToAdminTab('marketer', 'catalog', 'marketer'),
    },
    {
      id: 'store',
      title: 'المتجر والكتالوج بعملات الشمال/الجنوب',
      subtitle: 'تصفح كتالوج يمن سيلو ومبدّل العملات الثلاث',
      icon: Store,
      onClick: () => {
        setActiveCheckpoint('store');
        switchRole('customer');
        closeSubView();
        setActiveTab('store');
        setDrawerOpen(false);
      },
    },
    {
      id: 'receipts',
      title: 'صفحة «إيصال» للعميل',
      subtitle: 'عرض الإيصالات المعتمدة ورفع حوالات الطلبات الآجلة',
      icon: LayoutDashboard,
      onClick: () => {
        setActiveCheckpoint('receipts');
        switchRole('customer');
        openSubView('receipts');
        setDrawerOpen(false);
      },
    },
    {
      id: 'delivered_review',
      title: 'طلب مسلّم (تقييم + صورة استلام)',
      subtitle: 'اختبار تقييم العميل وإرفاق صورة الاستلام الإلزامية',
      icon: ShieldCheck,
      onClick: () => {
        setActiveCheckpoint('delivered_review');
        switchRole('customer');
        openOrderDetail('ord_sample_delivered_1');
        setDrawerOpen(false);
      },
    },
    {
      id: 'admin_reviews',
      title: 'مراجعة آراء العملاء (الإدارة)',
      subtitle: 'فحص التعليقات وصور الاستلام واعتماد النشر للرئيسية',
      icon: Search,
      onClick: () => jumpToAdminTab('manager', 'reviews', 'admin_reviews'),
    },
    {
      id: 'refunds',
      title: 'المنتجات المسترجعة (RF-2026-0001/0002)',
      subtitle: 'سجل الاستردادات + الخط الزمني + إدخال الحساب + PDF',
      icon: RotateCcw,
      onClick: () => jumpToOrdersFilter('customer', 'refunds', 'refunds'),
    },
    {
      id: 'admin_refunds',
      title: 'إدارة الاستردادات (لوحة الإدارة)',
      subtitle: 'إنشاء استرداد من أي طلب وتنفيذ التحويل أو الإلغاء',
      icon: LayoutDashboard,
      onClick: () => jumpToAdminTab('manager', 'refunds', 'admin_refunds'),
    },
    {
      id: 'support',
      title: 'خدمة العملاء الذكية + الأسئلة الساخنة',
      subtitle: 'بطاقات سريعة، أكثر، إرسال الطلب، والتحويل للموظف',
      icon: Headphones,
      onClick: () => {
        setActiveCheckpoint('support');
        switchRole('customer');
        closeSubView();
        setActiveTab('support');
        setDrawerOpen(false);
      },
    },
    {
      id: 'staff_search',
      title: 'بحث وفلترة الموظفين في «طلباتي»',
      subtitle: 'بحث برقم الطلب/العميل + فلاتر قيد الانتظار/التوصيل/مكتمل',
      icon: Search,
      onClick: () => jumpToOrdersFilter('support', null, 'staff_search'),
    },
    {
      id: 'profile',
      title: 'شريط «طلبي» وحسابي والإعدادات',
      subtitle: 'الأيقونات الخمس السريعة + إعدادات الثيم والإرشادات',
      icon: User,
      onClick: () => {
        setActiveCheckpoint('profile');
        openSubView('profile');
        setDrawerOpen(false);
      },
    },
  ];

  const controlDockContent = (
    <div className="space-y-4">
      {/* Simulator Identity & Frame Controls */}
      <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-sm space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-9 w-9" roundedClass="rounded-xl" />
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  محاكي Base44 المباشر
                </h2>
                <span className="rounded-md bg-[#F3E8FF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#6D28D9] dark:bg-[#2A1D54] dark:text-[#C4B5FD]">
                  v1.0.487
                </span>
              </div>
              <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                معاينة حية لتعديلات تطبيق يمن سيلو
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
            className="rounded-xl border border-gray-200 p-2 text-[#7C3AED] transition hover:bg-[#FAF7FF] dark:border-[#342370] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* Display mode & screen size toggles */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSetPhoneFrame(true)}
            className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
              isPhoneFrame
                ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
                : 'border border-gray-200 bg-gray-50 text-[#374151] hover:bg-gray-100 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>محاكي الجوال</span>
          </button>
          <button
            type="button"
            onClick={() => onSetPhoneFrame(false)}
            className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
              !isPhoneFrame
                ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
                : 'border border-gray-200 bg-gray-50 text-[#374151] hover:bg-gray-100 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>ملء الشاشة</span>
          </button>
        </div>

        {isPhoneFrame && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FAF7FF] px-3 py-1.5 text-[11px] dark:bg-[#1B1536]">
            <span className="font-bold text-[#6B7671] dark:text-[#A79CC8]">مقاس الشاشة:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPhonePreset('android')}
                className={`rounded-lg px-2 py-0.5 font-bold transition ${
                  phonePreset === 'android'
                    ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                    : 'text-[#5B21B6] hover:bg-white dark:text-[#C4B5FD] dark:hover:bg-[#231B45]'
                }`}
              >
                Android 412px
              </button>
              <button
                type="button"
                onClick={() => setPhonePreset('compact')}
                className={`rounded-lg px-2 py-0.5 font-bold transition ${
                  phonePreset === 'compact'
                    ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                    : 'text-[#5B21B6] hover:bg-white dark:text-[#C4B5FD] dark:hover:bg-[#231B45]'
                }`}
              >
                مضغوط 375px
              </button>
            </div>
          </div>
        )}

        {/* Active Identity Strip */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-2 dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                {ROLE_LABELS[user.role]}
              </span>
              {isPrimaryManager && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  محمي
                </span>
              )}
            </div>
            <div className="truncate text-[10px] font-mono text-[#6B7671] dark:text-[#A79CC8]" dir="ltr">
              {user.email || user.phone}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              resetSimulationData();
              showToast('تمت استعادة جميع بيانات وعينات المحاكاة ✓', 'success');
            }}
            title="إعادة ضبط بيانات المحاكاة"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B21B6] hover:bg-[#F3EBFF] dark:border-[#43337D] dark:bg-[#221947] dark:text-[#DDD6FE]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>استعادة</span>
          </button>
        </div>
      </div>

      {/* Dock Mode Switcher: المعاينة الحية vs الاختصارات والأدوار */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E9D5FF] bg-white p-1.5 shadow-sm dark:border-[#342370] dark:bg-[#130F24]">
        <button
          type="button"
          onClick={() => setDockTab('live_preview')}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-black transition ${
            dockTab === 'live_preview'
              ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
              : 'text-[#5B21B6] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
          <span>المعاينة الحية</span>
        </button>
        <button
          type="button"
          onClick={() => setDockTab('shortcuts')}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-black transition ${
            dockTab === 'shortcuts'
              ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
              : 'text-[#5B21B6] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>الاختصارات والأدوار</span>
        </button>
      </div>

      {dockTab === 'live_preview' ? (
        <div className="space-y-3">
          {/* Interactive Currency + Role Quick Strip */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3.5 shadow-sm space-y-2.5 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                تبديل العملة المباشر بالمعاينة
              </span>
              <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                تحديث فوري
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(CURRENCY_META) as AppCurrency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => {
                    setCurrency(cur);
                    showToast(`تم تبديل المعاينة إلى ${CURRENCY_META[cur].labelAr}`, 'info');
                  }}
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                    currency === cur
                      ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
                      : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#5B21B6] hover:bg-[#F3E8FF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]'
                  }`}
                >
                  {CURRENCY_META[cur].labelAr}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Live Preview Features */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3.5 shadow-sm space-y-2 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                تجربة التعديلات تفاعلياً
              </span>
              <span className="text-[10px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
                إطلاق مباشر
              </span>
            </div>
            <div className="space-y-1.5">
              {livePreviewFeatures.map((feat) => {
                const Icon = feat.icon;
                const selected = activeCheckpoint === feat.id;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    onClick={feat.onClick}
                    className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-right transition ${
                      selected
                        ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#211746]'
                        : 'border-gray-100 bg-white hover:border-[#DDD6FE] hover:bg-[#FAF7FF]/60 dark:border-[#2D2354] dark:bg-[#1B1536] dark:hover:bg-[#231B45]'
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        selected
                          ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                          : 'bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#261D4B] dark:text-[#A78BFA]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {feat.title}
                        </span>
                        <span className="shrink-0 rounded bg-[#F3E8FF] px-1.5 py-0.5 text-[9px] font-extrabold text-[#6D28D9] dark:bg-[#2A1D54] dark:text-[#C4B5FD]">
                          {feat.badge}
                        </span>
                      </div>
                      <div className="truncate text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                        {feat.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Role Switcher */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3.5 shadow-sm space-y-2.5 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              تبديل الحساب والدور فوراً
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => switchRole(role)}
                  className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                    user.role === role
                      ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
                      : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#5B21B6] hover:bg-[#F3E8FF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD] dark:hover:bg-[#231B45]'
                  }`}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          </div>

          {/* Base44 Modification Checkpoints */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3.5 shadow-sm space-y-2 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                اختصارات فحص تعديلات Base44
              </span>
              <span className="text-[10px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
                نقرة واحدة للانتقال
              </span>
            </div>

            <div className="space-y-1.5">
              {checkpoints.map((cp) => {
                const Icon = cp.icon;
                const selected = activeCheckpoint === cp.id;
                return (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={cp.onClick}
                    className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-right transition ${
                      selected
                        ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#211746]'
                        : 'border-gray-100 bg-white hover:border-[#DDD6FE] hover:bg-[#FAF7FF]/60 dark:border-[#2D2354] dark:bg-[#1B1536] dark:hover:bg-[#231B45]'
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        selected
                          ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                          : 'bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#261D4B] dark:text-[#A78BFA]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {cp.title}
                      </div>
                      <div className="truncate text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                        {cp.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );

  // Fullscreen Mode (or Mobile device view) + Floating Base44 Simulator Pill & Drawer
  if (!isPhoneFrame) {
    return (
      <div className="relative min-h-screen">
        {children}

        {/* Floating Base44 Simulator Launcher */}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="fixed bottom-20 left-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-[#DDD6FE] bg-[#1B133B]/95 px-3 py-2 text-xs font-extrabold text-white shadow-lg backdrop-blur-md transition hover:scale-[1.02] dark:border-[#5B2EFF] dark:bg-[#5B2EFF]"
        >
          <Smartphone className="h-4 w-4 text-[#C4B5FD] dark:text-white" />
          <span>محاكي Base44</span>
        </button>

        {drawerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-xs sm:items-center sm:p-4"
            onClick={() => setDrawerOpen(false)}
          >
            <div
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-[#F7F5FB] p-4 shadow-2xl sm:rounded-3xl dark:border dark:border-[#342370] dark:bg-[#0D0A1B]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                  لوحة محاكاة Base44
                </span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-gray-500 hover:bg-white dark:text-[#A79CC8] dark:hover:bg-[#1B1536]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {controlDockContent}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Interactive Android Phone Frame Simulator Workbench
  const phoneWidthClass = phonePreset === 'compact' ? 'w-[375px]' : 'w-[412px]';

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#EFEAF9] via-[#F7F5FB] to-[#E9E2F8] px-4 py-5 dark:from-[#06040E] dark:via-[#0B0818] dark:to-[#130D2B]">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-6 lg:flex-row lg:items-start">
        {/* Simulator Inspector & Control Dock */}
        <aside className="w-full max-w-md lg:sticky lg:top-5 lg:w-[360px] lg:shrink-0">
          {controlDockContent}
        </aside>

        {/* Realistic Android Device Emulator */}
        <div className="flex flex-col items-center">
          <div
            className={`relative flex h-[min(830px,calc(100vh-2.5rem))] ${phoneWidthClass} max-w-full flex-col overflow-hidden rounded-[42px] border-[10px] border-[#1A162B] bg-[#1A162B] shadow-[0_28px_70px_-15px_rgba(36,16,84,0.45)] dark:border-[#2C2255] dark:bg-[#16112B]`}
          >
            {/* Android Status Bar + Camera Punch-Hole */}
            <div
              dir="ltr"
              className="relative flex h-8 shrink-0 items-center justify-between bg-[#120E21] px-5 text-[11px] font-bold text-white select-none"
            >
              <div className="flex items-center gap-1.5">
                <span className="tabular-nums">{clockText}</span>
                <span className="rounded bg-[#7C3AED]/40 px-1.5 py-0.2 text-[9px] font-extrabold text-[#DDD6FE]">
                  Base44 APK
                </span>
              </div>

              {/* Camera Notch */}
              <div className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-black ring-1 ring-white/15">
                <div className="h-1.5 w-1.5 rounded-full bg-[#312466]" />
              </div>

              <div className="flex items-center gap-1.5 text-white/90">
                <span className="text-[10px]">5G</span>
                <Wifi className="h-3.5 w-3.5" />
                <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
              </div>
            </div>

            {/* Containing Viewport for Fixed Modals, Bottom Navs & Toasts */}
            <div className="relative flex-1 overflow-hidden bg-[#F7F5FB] transform-gpu dark:bg-[#090714]">
              <div className="no-scrollbar h-full w-full overflow-y-auto overflow-x-hidden">
                {children}
              </div>
            </div>

            {/* Classic Android System Bottom Navigation Bar */}
            <div
              dir="ltr"
              className="flex h-10 shrink-0 items-center justify-around border-t border-white/10 bg-[#120E21] px-8 text-white/75 select-none"
            >
              <button
                type="button"
                title="القائمة"
                onClick={() => setDrawerOpen((v) => !v)}
                className="rounded-lg p-1.5 transition hover:bg-white/10 hover:text-white"
              >
                <Square className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="الشاشة الرئيسية للتطبيق"
                onClick={() => {
                  closeSubView();
                  setActiveTab('home');
                }}
                className="rounded-lg p-1.5 transition hover:bg-white/10 hover:text-white"
              >
                <Circle className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="رجوع"
                onClick={() => {
                  if (subView) {
                    closeSubView();
                  } else if (activeTab !== 'home') {
                    setActiveTab('home');
                  }
                }}
                className="rounded-lg p-1.5 transition hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-2 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
            <span>وضع المحاكاة التفاعلي · الشاشة: {phonePreset === 'compact' ? '375px' : '412px'}</span>
            <span>·</span>
            <span>الدور النشط: {ROLE_LABELS[user.role]}</span>
          </div>
        </div>
      </div>

      {/* Quick drawer if user taps Android Square button inside frame */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-3xl bg-[#F7F5FB] p-4 shadow-2xl dark:border dark:border-[#342370] dark:bg-[#0D0A1B]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                تطبيقات محاكي Base44
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-gray-500 hover:bg-white dark:text-[#A79CC8] dark:hover:bg-[#1B1536]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {controlDockContent}
          </div>
        </div>
      )}
    </div>
  );
};
