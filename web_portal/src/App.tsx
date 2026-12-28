import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Headphones,
  Home,
  LayoutGrid,
  Moon,
  ReceiptText,
  Shield,
  ShoppingCart,
  Store,
  Sun,
  User,
  X,
} from 'lucide-react';
import { AccountStatementView } from './components/AccountStatementView';
import { AdminShell } from './components/AdminShell';
import { Base44SimulatorShell } from './components/Base44SimulatorShell';
import { BrandLogo } from './components/BrandLogo';
import { CartTab } from './components/CartTab';
import { CatalogTab } from './components/CatalogTab';
import { CheckoutScreen } from './components/CheckoutScreen';
import { CurrencyModal } from './components/CurrencyModal';
import { HomeTab } from './components/HomeTab';
import { InteractiveGuideBanner } from './components/InteractiveGuideBanner';
import { OfflineStatusBanner } from './components/OfflineStatusBanner';
import { OrderConfirmationView } from './components/OrderConfirmationView';
import { OrderDetailView } from './components/OrderDetailView';
import { OrdersTab } from './components/OrdersTab';
import { PaymentScreen } from './components/PaymentScreen';
import { PoliciesScreen } from './components/PoliciesScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { ReceiptPdfActions } from './components/ReceiptPdfActions';
import { ReceiptsScreen } from './components/ReceiptsScreen';
import { SheinStoreTab } from './components/SheinStoreTab';
import {
  ContactSupportInlineView,
  SupportRequestModal,
} from './components/SupportRequestModal';
import { SupportRequestsStaffScreen } from './components/SupportRequestsStaffScreen';
import { NotificationSettingsScreen } from './components/NotificationSettingsScreen';
import { WelcomeOnboarding } from './components/WelcomeOnboarding';
import { formatDateAr } from './config/selooConfig';
import { T } from './config/themeTokens';
import { SelooProvider, useSeloo } from './context/SelooContext';
import { PublicTrackingView } from './features/v3/PublicTrackingView';
import { PWAInstallButton } from './features/v3/PWAInstallButton';
import { V3OperationsHub } from './features/v3/V3OperationsHub';
import { HistoricalOrderForm } from './features/historical_orders/HistoricalOrderForm';
import { CustomerDebtsScreen } from './features/debts/CustomerDebtsScreen';
import { RolePortalShell } from './features/role_portal/RolePortalShell';
import { RoleProtectedRoute } from './features/role_portal/RoleProtectedRoute';
import type { CustomerNotificationType, MainTabKey } from './types/seloo';

const TAB_TITLES_AR: Record<MainTabKey, string> = {
  home: 'يمن سيلو',
  catalog: 'الكتالوج',
  store: 'متجر SHEIN',
  cart: 'السلة',
  orders: 'طلباتي',
  me: 'أنا',
  support: 'الدعم',
};

const TAB_TITLES_EN: Record<MainTabKey, string> = {
  home: 'Yemen Seloo',
  catalog: 'Catalog',
  store: 'SHEIN Store',
  cart: 'Cart',
  orders: 'Orders',
  me: 'Me',
  support: 'Support',
};

const NOTIF_TYPE_LABELS: Record<CustomerNotificationType, string> = {
  receipt: 'إيصال',
  shipping: 'الشحن',
  replacement: 'البديل',
  alert: 'تنبيه',
  order: 'الطلب',
  price_drop: 'عرض وخصم',
  marketer_discount: 'تنبيه المسوّق',
};

const AppShell: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    subView,
    openSubView,
    openOrderDetail,
    openCatalogProduct,
    openMarketerCatalogWithFocus,
    cartCount,
    isStaff,
    isMarketer,
    orders,
    notifications,
    unreadNotificationsCount,
    unreadSupportForCustomerCount,
    markNotificationRead,
    markAllNotificationsRead,
    language,
    theme,
    toggleTheme,
    onboardingOpen,
    closeOnboarding,
    toast,
  } = useSeloo();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | CustomerNotificationType>('all');
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [directPoliciesRoute, setDirectPoliciesRoute] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/policies' || window.location.hash === '#/policies';
    } catch {
      return false;
    }
  });
  const [directPortalRoute, setDirectPortalRoute] = useState<boolean>(() => {
    try {
      return window.location.pathname === '/portal' || window.location.hash.startsWith('#/portal');
    } catch {
      return false;
    }
  });
  const [publicTrackToken, setPublicTrackToken] = useState<string>(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const q = searchParams.get('track')?.trim();
      if (q) return q;
      const pathMatch = window.location.pathname.match(/^\/track\/([^/?#]+)/);
      if (pathMatch) return decodeURIComponent(pathMatch[1]);
      const hashMatch = window.location.hash.match(/^#\/track\/([^/?#]+)/);
      return hashMatch ? decodeURIComponent(hashMatch[1]) : '';
    } catch {
      return '';
    }
  });
  const [isPhoneFrame, setIsPhoneFrame] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('seloo_simulator_phone_frame');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
      return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
    } catch {
      return true;
    }
  });

  const handleSetPhoneFrame = (next: boolean) => {
    setIsPhoneFrame(next);
    try {
      window.localStorage.setItem('seloo_simulator_phone_frame', next ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  useEffect(() => {
    if (!isMarketer && notifFilter === 'marketer_discount') {
      setNotifFilter('all');
    }
  }, [isMarketer, notifFilter]);

  const filteredNotifications = notifications.filter((n) => {
    const t: CustomerNotificationType = n.type || 'receipt';
    if (!isMarketer && t === 'marketer_discount') return false;
    if (notifFilter === 'all') return true;
    return t === notifFilter;
  });

  const isEn = language === 'en';
  const titlesMap = isEn ? TAB_TITLES_EN : TAB_TITLES_AR;

  const renderContent = () => {
    if (publicTrackToken) {
      return (
        <PublicTrackingView
          token={publicTrackToken}
          onExit={() => {
            setPublicTrackToken('');
            try {
              const url = new URL(window.location.href);
              url.searchParams.delete('track');
              url.hash = '';
              window.history.replaceState({}, '', url.toString());
            } catch {
              // ignore
            }
          }}
        />
      );
    }
    if (subView === 'checkout') return <CheckoutScreen />;
    if (directPoliciesRoute || subView === 'policies') {
      return (
        <PoliciesScreen
          onBack={() => {
            setDirectPoliciesRoute(false);
            if (subView === 'policies') openSubView(null);
            try {
              if (window.location.pathname === '/policies' || window.location.hash === '#/policies') {
                window.history.replaceState({}, '', '/');
              }
            } catch {
              // ignore
            }
          }}
        />
      );
    }
    if (subView === 'payment') return <PaymentScreen />;
    if (subView === 'orderConfirm') return <OrderConfirmationView />;
    if (subView === 'receipts') return <ReceiptsScreen />;
    if (subView === 'statement') return <AccountStatementView />;
    if (subView === 'orderDetail') return <OrderDetailView />;
    if (subView === 'profile') return <ProfileScreen />;
    if (subView === 'admin') return <AdminShell simulatorPhoneMode={isPhoneFrame} />;
    if (subView === 'supportRequests') {
      return <SupportRequestsStaffScreen onBack={() => openSubView(null)} />;
    }
    if (subView === 'notificationSettings') {
      return (
        <NotificationSettingsScreen
          onBack={() => openSubView(null)}
          onOpenSupportRequests={() => openSubView('supportRequests')}
        />
      );
    }
    if (subView === 'historicalOrders') {
      return (
        <HistoricalOrderForm
          onBack={() => openSubView('v3ops')}
          onSaved={() => openSubView('customerDebts')}
        />
      );
    }
    if (subView === 'customerDebts') {
      return (
        <CustomerDebtsScreen
          onBack={() => openSubView('v3ops')}
          onOpenOrder={(orderId) => openOrderDetail(orderId)}
        />
      );
    }
    if (directPortalRoute || subView === 'rolePortal') {
      return (
        <RolePortalShell
          onExit={() => {
            setDirectPortalRoute(false);
            if (subView === 'rolePortal') openSubView(null);
            try {
              if (window.location.pathname === '/portal' || window.location.hash.startsWith('#/portal')) {
                window.history.replaceState({}, '', '/');
              }
            } catch {
              // ignore
            }
          }}
          onOpenOrder={(orderId) => openOrderDetail(orderId)}
          onOpenTrackingToken={(tok) => setPublicTrackToken(tok)}
        />
      );
    }
    if (subView === 'v3ops') {
      return (
        <RoleProtectedRoute allowedPortals={['admin']} onExit={() => openSubView(null)}>
          {(profile) => (
            <V3OperationsHub
              isAdminUser={profile.isAdmin}
              onBack={() => openSubView(null)}
              onOpenTrackingToken={(tok) => setPublicTrackToken(tok)}
              onOpenSupportRequests={() => openSubView('supportRequests')}
              onOpenNotificationSettings={() => openSubView('notificationSettings')}
              onOpenHistoricalOrders={() => openSubView('historicalOrders')}
              onOpenCustomerDebts={() => openSubView('customerDebts')}
            />
          )}
        </RoleProtectedRoute>
      );
    }

    return (
      <div className={`flex min-h-screen flex-col ${T.bgPage}`}>
        <header className={`sticky top-0 z-30 shadow-sm ${T.header}`}>
          <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2.5">
              <BrandLogo className="h-8 w-8" roundedClass="rounded-lg" />
              <span className="text-base font-extrabold">{titlesMap[activeTab]}</span>
            </div>

            <div className="flex items-center gap-1">
              <PWAInstallButton variant="header" />
              {isStaff && (
                <>
                  <button
                    type="button"
                    onClick={() => openSubView('rolePortal')}
                    title={isEn ? 'Role Portal' : 'بوابة الأدوار'}
                    className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold hover:bg-white/25 whitespace-nowrap"
                  >
                    <span>{isEn ? 'Portal' : 'البوابة'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSubView('v3ops')}
                    title={isEn ? 'Operations V3.1' : 'عمليات V3.1'}
                    className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold hover:bg-white/25 whitespace-nowrap"
                  >
                    <span>V3.1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSubView('admin')}
                    title={isEn ? 'Admin Panel' : 'لوحة الإدارة'}
                    className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold hover:bg-white/25"
                  >
                    <Shield className="h-4 w-4" />
                    <span>{isEn ? 'Admin' : 'الإدارة'}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
                className="rounded-xl p-2 transition hover:bg-white/15"
              >
                {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </button>
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                title={isEn ? 'Notifications' : 'مركز الإشعارات'}
                className="relative rounded-xl p-2 transition hover:bg-white/15"
              >
                <Bell className="h-5 w-5" />
                {unreadNotificationsCount > 0 && (
                  <span className={`absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${T.badgeAlert}`}>
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSupportModalOpen(true)}
                title={isEn ? 'Contact Support' : '💬 تواصل مع الدعم'}
                className="relative rounded-xl p-2 transition hover:bg-white/15"
              >
                <Headphones className="h-5 w-5" />
                {unreadSupportForCustomerCount > 0 && (
                  <span className={`absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${T.badgeAlert}`}>
                    {unreadSupportForCustomerCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCurrencyOpen(true)}
                title={isEn ? 'Currency' : 'تغيير العملة'}
                className="rounded-xl p-2 transition hover:bg-white/15"
              >
                <ArrowLeftRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>

        <OfflineStatusBanner />

        <main className="flex-1 pb-20">
          {activeTab === 'home' && <HomeTab />}
          {activeTab === 'catalog' && <CatalogTab simulatorPhoneMode={isPhoneFrame} />}
          {activeTab === 'store' && <SheinStoreTab simulatorPhoneMode={isPhoneFrame} />}
          {activeTab === 'cart' && <CartTab />}
          {activeTab === 'orders' && <OrdersTab />}
          {activeTab === 'me' && <ProfileScreen embedded />}
          {activeTab === 'support' && <ContactSupportInlineView />}
        </main>

        <nav className={`fixed inset-x-0 bottom-0 z-30 ${T.navBar}`}>
          <div className="mx-auto flex max-w-4xl">
            {(
              [
                { key: 'home', label: isEn ? 'Home' : 'الرئيسية', icon: Home },
                { key: 'catalog', label: isEn ? 'Catalog' : 'الكتالوج', icon: LayoutGrid },
                { key: 'store', label: 'SHEIN', icon: Store },
                { key: 'cart', label: isEn ? 'Cart' : 'السلة', icon: ShoppingCart, badge: cartCount },
                { key: 'orders', label: isEn ? 'Orders' : 'طلباتي', icon: ReceiptText },
                {
                  key: 'me',
                  label: isEn ? 'Me' : 'أنا',
                  icon: User,
                  badge: unreadSupportForCustomerCount,
                },
              ] as Array<{
                key: MainTabKey;
                label: string;
                icon: React.ElementType;
                badge?: number;
              }>
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold whitespace-nowrap transition ${
                    active
                      ? 'text-t-brand-accent'
                      : 'text-t-muted hover:text-t-ink'
                  }`}
                >
                  <div className="relative">
                    <Icon className="h-5 w-5" />
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className={`absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${T.badgeAlert}`}>
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <CurrencyModal open={currencyOpen} onClose={() => setCurrencyOpen(false)} />
        <SupportRequestModal open={supportModalOpen} onClose={() => setSupportModalOpen(false)} />

        {/* Unified Notifications Center Modal */}
        {notifOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4 dark:bg-black/70"
            onClick={() => setNotifOpen(false)}
          >
            <div
              className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl space-y-3 sm:rounded-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  مركز الإشعارات والتنبيهات
                </h3>
                <div className="flex items-center gap-2">
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
                    >
                      تحديد الكل كمقروء
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Filter Tabs by Notification Category */}
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                {(
                  [
                    { key: 'all', label: 'الكل' },
                    ...(isMarketer
                      ? [{ key: 'marketer_discount' as const, label: 'تنبيهات المسوّق' }]
                      : []),
                    { key: 'price_drop', label: 'العروض والأسعار' },
                    { key: 'shipping', label: 'الشحن' },
                    { key: 'receipt', label: 'الإيصالات' },
                    { key: 'replacement', label: 'البدائل' },
                    { key: 'alert', label: 'التنبيهات' },
                    { key: 'order', label: 'الطلبات' },
                  ] as const
                ).map((ft) => (
                  <button
                    key={ft.key}
                    type="button"
                    onClick={() => setNotifFilter(ft.key)}
                    className={`shrink-0 rounded-xl border px-3 py-1 text-[11px] font-bold whitespace-nowrap transition ${
                      notifFilter === ft.key ? T.pillActive : T.pillIdle
                    }`}
                  >
                    {ft.label}
                  </button>
                ))}
              </div>

              {filteredNotifications.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#6B7671] dark:text-[#A79CC8]">
                  لا توجد إشعارات في هذا التصنيف حتى الآن.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {filteredNotifications.map((n) => {
                    const notifType: CustomerNotificationType = n.type || 'receipt';
                    const matchedOrder = orders.find((o) => o.id === n.orderId);
                    const matchedReceipt = matchedOrder?.receipts.find(
                      (r) => r.receiptNo === n.receiptNo,
                    );
                    return (
                      <div
                        key={n.id}
                        className={`w-full rounded-2xl border p-3 text-right transition ${
                          n.read
                            ? 'border-gray-200 bg-white dark:border-[#2D2354] dark:bg-[#1B1536]'
                            : 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#221947]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            markNotificationRead(n.id);
                            setNotifOpen(false);
                            if (notifType === 'marketer_discount') {
                              openMarketerCatalogWithFocus(n.orderNo);
                            } else if (notifType === 'price_drop' && n.orderNo) {
                              openCatalogProduct(n.orderNo);
                            } else if (n.orderNo === 'CART-24H') {
                              setActiveTab('cart');
                            } else if (n.orderId) {
                              openOrderDetail(n.orderId);
                            }
                          }}
                          className="w-full text-right"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="shrink-0 rounded-md bg-t-surface-muted px-1.5 py-0.5 text-[10px] font-extrabold text-t-brand-ink">
                                {NOTIF_TYPE_LABELS[notifType]}
                              </span>
                              <span className="truncate text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                                {n.titleAr}
                              </span>
                            </div>
                            <span className="shrink-0 text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                              {formatDateAr(n.createdAt)}
                            </span>
                          </div>
                          <div
                            className={`mt-1 text-xs font-bold ${
                              notifType === 'receipt' && n.remainingAfterLocal === 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : notifType === 'shipping'
                                ? 'text-t-brand-accent'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {n.messageAr}
                          </div>
                          {n.note && (
                            <div className="mt-1 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                              ملاحظة: {n.note}
                            </div>
                          )}
                          {n.proofUrl && (
                            <img
                              src={n.proofUrl}
                              alt={n.receiptNo || n.titleAr}
                              className="mt-2 h-24 w-full rounded-lg object-cover border border-gray-100 dark:border-[#2D2354]"
                            />
                          )}
                        </button>
                        {matchedOrder && matchedReceipt && (
                          <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 dark:border-[#2D2354]">
                            <button
                              type="button"
                              onClick={() => {
                                markNotificationRead(n.id);
                                setNotifOpen(false);
                                openOrderDetail(n.orderId);
                              }}
                              className="text-[11px] font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
                            >
                              عرض تفاصيل الطلب
                            </button>
                            <ReceiptPdfActions
                              order={matchedOrder}
                              receipt={matchedReceipt}
                              compact
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <Base44SimulatorShell isPhoneFrame={isPhoneFrame} onSetPhoneFrame={handleSetPhoneFrame}>
      {mapsQuotaExceeded && (
        <div
          dir="ltr"
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {subView !== null && (
        <div className="sticky top-0 z-40">
          <OfflineStatusBanner />
        </div>
      )}
      {renderContent()}
      <InteractiveGuideBanner />
      <WelcomeOnboarding open={onboardingOpen} onComplete={closeOnboarding} />
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 px-4">
          <div
            className={`rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-lg ${
              toast.tone === 'error'
                ? T.dangerBg
                : toast.tone === 'success'
                ? T.successBg
                : 'bg-[#1B1F1D] dark:bg-t-surface-muted dark:border dark:border-t-border'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}
    </Base44SimulatorShell>
  );
};

export default function App() {
  return (
    <SelooProvider>
      <AppShell />
    </SelooProvider>
  );
}
