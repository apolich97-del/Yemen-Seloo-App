import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Users,
  DollarSign,
  Sliders,
  Bell,
  PhoneCall,
  Receipt,
  Wallet,
  CreditCard,
  Headphones,
  MessageSquare,
  History,
  Package,
  ScanBarcode,
  ShoppingBag,
  Layers,
  Tag,
  Scissors,
  FileUp,
  CheckCircle2,
  LogOut,
  ArrowRight,
} from 'lucide-react';
import {
  canAccessScreen,
  ROLE_LABELS_AR,
  type PortalKey,
  type RolePortalScreenKey,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface SidebarItem {
  key: RolePortalScreenKey;
  label: string;
  icon: React.ReactNode;
}

interface SidebarSection {
  portal: PortalKey;
  title: string;
  badgeColor: string;
  items: SidebarItem[];
}

const SECTIONS: SidebarSection[] = [
  {
    portal: 'admin',
    title: 'بوابة المدير',
    badgeColor: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
    items: [
      { key: 'adminStats', label: 'إحصائيات اليوم والأمن', icon: <BarChart3 className="h-4 w-4" /> },
      { key: 'users', label: 'إدارة المستخدمين', icon: <Users className="h-4 w-4" /> },
      { key: 'currencyRates', label: 'أسعار الصرف', icon: <DollarSign className="h-4 w-4" /> },
      { key: 'systemLimits', label: 'حدود النظام', icon: <Sliders className="h-4 w-4" /> },
      { key: 'notificationSettings', label: 'إعدادات الإشعارات', icon: <Bell className="h-4 w-4" /> },
      { key: 'phoneVerification', label: 'توثيق الهواتف', icon: <PhoneCall className="h-4 w-4" /> },
      { key: 'adminAlerts', label: 'التنبيهات الحمراء', icon: <AlertTriangle className="h-4 w-4" /> },
      { key: 'orderProfitability', label: 'ربحية الشحنات والطلبات', icon: <DollarSign className="h-4 w-4" /> },
      { key: 'catalogApproval', label: 'اعتماد الكتالوج', icon: <CheckCircle2 className="h-4 w-4" /> },
      { key: 'driverFeesSettings', label: 'سياسة التوصيل وNPS', icon: <Sliders className="h-4 w-4" /> },
      { key: 'v3ops', label: 'مركز V3.1 (إدارة)', icon: <Layers className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'accountant',
    title: 'بوابة المحاسب',
    badgeColor: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
    items: [
      { key: 'receiptsApproval', label: 'اعتماد الإيصالات', icon: <Receipt className="h-4 w-4" /> },
      { key: 'cashSettlements', label: 'التسويات النقدية', icon: <Wallet className="h-4 w-4" /> },
      { key: 'customerDebts', label: 'ذمم العملاء', icon: <CreditCard className="h-4 w-4" /> },
      { key: 'bankRefunds', label: 'الاستردادات والملغية', icon: <CreditCard className="h-4 w-4" /> },
      { key: 'accountingExpenses', label: 'مصاريف المكتب والشحن', icon: <Receipt className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'cs_manager',
    title: 'إشراف خدمة العملاء',
    badgeColor: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
    items: [
      { key: 'csManagerDashboard', label: 'لوحة مشرف CS', icon: <Users className="h-4 w-4" /> },
      { key: 'orderJourney', label: 'رحلة الطلب', icon: <Layers className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'cs',
    title: 'خدمة العملاء',
    badgeColor: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
    items: [
      { key: 'csWorkspace', label: 'مساحة خدمة العملاء', icon: <Headphones className="h-4 w-4" /> },
      { key: 'myWarnings', label: 'إنذاراتي وتعاميمي', icon: <AlertTriangle className="h-4 w-4" /> },
      { key: 'supportRequests', label: 'طلبات التواصل', icon: <MessageSquare className="h-4 w-4" /> },
      { key: 'historicalOrders', label: 'الطلبات السابقة', icon: <History className="h-4 w-4" /> },
      { key: 'phoneVerification', label: 'توثيق الهواتف', icon: <PhoneCall className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'ops',
    title: 'العمليات والمستودع',
    badgeColor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
    items: [
      { key: 'masterShipments', label: 'الشحنات الموحدة', icon: <Package className="h-4 w-4" /> },
      { key: 'sortingAssignment', label: 'إسناد الفرز', icon: <ScanBarcode className="h-4 w-4" /> },
      { key: 'sortingGamification', label: 'تحفيز وعمولة الفرز', icon: <ScanBarcode className="h-4 w-4" /> },
      { key: 'collectorPortal', label: 'بوابة المجمّع', icon: <ShoppingBag className="h-4 w-4" /> },
      { key: 'dispatchControl', label: 'مركز التوزيع وخط السير', icon: <Package className="h-4 w-4" /> },
      { key: 'shippingEnrichment', label: 'إثراء الشحن والتتبع (4C)', icon: <Package className="h-4 w-4" /> },
      { key: 'deliveryTasksTabs', label: 'توصيل محلي / محافظات', icon: <Package className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'couponer',
    title: 'موظف الكوبونات',
    badgeColor: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/40 dark:text-fuchsia-200',
    items: [
      { key: 'couponerWorkspace', label: 'إدارة الكوبونات', icon: <Tag className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'splitter',
    title: 'المقسّم',
    badgeColor: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200',
    items: [
      { key: 'splitterWorkspace', label: 'مساحة التقسيم الذكي', icon: <Scissors className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'uploader',
    title: 'رافع الطلبات',
    badgeColor: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200',
    items: [
      { key: 'uploaderWorkspace', label: 'رفع دفعات الشراء', icon: <FileUp className="h-4 w-4" /> },
    ],
  },
  {
    portal: 'marketer',
    title: 'المسوّق والكتالوج',
    badgeColor: 'bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200',
    items: [
      { key: 'marketerWorkspace', label: 'كتالوجي وأرباحي', icon: <ShoppingBag className="h-4 w-4" /> },
    ],
  },
];

interface RoleSidebarProps {
  profile: VerifiedStaffProfile;
  activeScreen: RolePortalScreenKey;
  onSelect: (screen: RolePortalScreenKey) => void;
  onExit: () => void;
  onSignOut: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const RoleSidebar: React.FC<RoleSidebarProps> = ({
  profile,
  activeScreen,
  onSelect,
  onExit,
  onSignOut,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const visibleSections = SECTIONS.filter((sec) =>
    profile.allowedPortals.includes(sec.portal),
  )
    .map((sec) => ({
      ...sec,
      items: sec.items.filter((item) => canAccessScreen(profile, item.key)),
    }))
    .filter((sec) => sec.items.length > 0);

  const navContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <div className="text-sm font-black text-slate-900 dark:text-white">
          بوابة يمن سيلو
        </div>
        <div className="mt-1 text-xs text-slate-500 truncate">
          {profile.displayName || profile.email}
        </div>
        <div className="mt-1.5 inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
          الدور: {ROLE_LABELS_AR[profile.role] || profile.role}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-4">
        {visibleSections.map((sec) => (
          <div key={sec.portal} className="space-y-1">
            <div className={`px-2.5 py-1 rounded-lg text-[11px] font-black ${sec.badgeColor}`}>
              {sec.title}
            </div>
            {sec.items.map((item) => {
              const active = activeScreen === item.key;
              return (
                <button
                  key={`${sec.portal}-${item.key}`}
                  type="button"
                  onClick={() => {
                    onSelect(item.key);
                    onCloseMobile?.();
                  }}
                  className={`w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-violet-700 text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
        {profile.allowedPortals.length > 0 && (
          <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                onSelect('staffGuides');
                onCloseMobile?.();
              }}
              className={`w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                activeScreen === 'staffGuides'
                  ? 'bg-violet-700 text-white shadow-sm'
                  : 'text-indigo-700 dark:text-indigo-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/30'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span className="truncate">الدليل المصوّر</span>
            </button>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <button
          type="button"
          onClick={onExit}
          className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          العودة للتطبيق
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-200 py-2 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-900/40"
        >
          <LogOut className="h-3.5 w-3.5" />
          تسجيل الخروج
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {navContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{navContent}</div>
          <div className="flex-1 bg-black/40" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};
