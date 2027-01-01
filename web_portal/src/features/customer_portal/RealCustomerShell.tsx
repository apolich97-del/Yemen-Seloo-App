import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  Home,
  Moon,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  User,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { T } from '../../config/themeTokens';
import { PWAInstallButton } from '../v3/PWAInstallButton';
import { getSparkFirebase, subscribeSparkAuth } from '../v3/firebaseSparkClient';
import { RealAccountTab } from './RealAccountTab';
import { RealCatalogTab } from './RealCatalogTab';
import { RealHomeTab } from './RealHomeTab';
import { RealMyOrdersTab } from './RealMyOrdersTab';
import { RealSheinCartTab } from './RealSheinCartTab';
import {
  DEFAULT_RATES,
  loadCartDraft,
  mergeGuestCartIntoUser,
  saveCartDraft,
  type CurrencyRatesConfig,
  type CustomerCartItem,
  type CustomerCurrencyKey,
} from './customerCartStore';
import {
  isStaffRole,
  type CustomerTabKey,
} from './customerPortalUtils';

const TAB_ITEMS: Array<{
  key: CustomerTabKey;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'home', label: 'الرئيسية', title: 'يمن سيلو', icon: Home },
  { key: 'catalog', label: 'الكتالوج', title: 'الكتالوج', icon: ShoppingBag },
  { key: 'shein', label: 'SHEIN', title: 'متجر SHEIN', icon: Store },
  { key: 'cart', label: 'السلة', title: 'السلة', icon: ShoppingCart },
  { key: 'orders', label: 'طلباتي', title: 'طلباتي', icon: Package },
  { key: 'account', label: 'أنا', title: 'أنا', icon: User },
];

function readInitialDark(): boolean {
  try {
    return JSON.parse(localStorage.getItem('seloo_theme_v1') || '"light"') === 'dark';
  } catch {
    return false;
  }
}

interface RealCustomerShellProps {
  onOpenPolicies: () => void;
  onOpenRolePortal: () => void;
  onOpenTrackingToken: (token: string) => void;
}

export const RealCustomerShell: React.FC<RealCustomerShellProps> = ({
  onOpenPolicies,
  onOpenRolePortal,
  onOpenTrackingToken,
}) => {
  const [activeTab, setActiveTab] = useState<CustomerTabKey>('home');
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [isStaff, setIsStaff] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackInput, setTrackInput] = useState('');
  const [currency, setCurrency] = useState<CustomerCurrencyKey>('YER_S');
  const [rates, setRates] = useState<CurrencyRatesConfig>(DEFAULT_RATES);
  const [cartItems, setCartItems] = useState<CustomerCartItem[]>(() => loadCartDraft(null));
  const [orderCreatedBanner, setOrderCreatedBanner] = useState('');

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;

    // Public currency rates
    getDoc(doc(fb.db, 'app_config', 'currency_rates'))
      .then((snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const northRate = Number(d.northRate ?? d.rateNorth ?? DEFAULT_RATES.northRate);
        const southRate = Number(d.southRate ?? d.rateSouth ?? DEFAULT_RATES.southRate);
        setRates({
          northRate: northRate > 0 ? northRate : DEFAULT_RATES.northRate,
          southRate: southRate > 0 ? southRate : DEFAULT_RATES.southRate,
        });
      })
      .catch(() => {});

    const unsub = subscribeSparkAuth(async (user) => {
      setAuthUser(user);
      if (user) {
        setCartItems(mergeGuestCartIntoUser(user.uid));
      } else {
        setCartItems(loadCartDraft(null));
        setIsStaff(false);
        return;
      }
      try {
        const snap = await getDoc(doc(fb.db, 'users', user.uid));
        if (snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          const roles = Array.isArray(d.roles) ? d.roles.map(String) : [];
          setIsStaff(isStaffRole(String(d.role ?? 'customer'), roles));
        } else {
          setIsStaff(false);
        }
      } catch {
        setIsStaff(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    saveCartDraft(authUser?.uid ?? null, cartItems);
  }, [authUser, cartItems]);

  const handleAddItem = (item: CustomerCartItem) => {
    setCartItems((prev) => {
      const idx = prev.findIndex(
        (x) =>
          (item.goodsId && x.goodsId === item.goodsId && x.color === item.color && x.size === item.size && (x.catalogId || '') === (item.catalogId || '')) ||
          x.lineId === item.lineId,
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Math.min(99, next[idx].qty + item.qty) };
        return next;
      }
      return [...prev, item];
    });
  };

  const handleUpdateQty = (lineId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((it) => (it.lineId === lineId ? { ...it, qty: Math.max(0, Math.min(99, it.qty + delta)) } : it))
        .filter((it) => it.qty > 0),
    );
  };

  const handleRemoveItem = (lineId: string) => {
    setCartItems((prev) => prev.filter((it) => it.lineId !== lineId));
  };

  const handleUpdateMatchedPrices = (updates: Map<string, { priceSar: number; status: string }>) => {
    setCartItems((prev) =>
      prev.map((it) => {
        const u = updates.get(it.lineId);
        return u ? { ...it, unitPriceSar: u.priceSar, priceMatchStatus: u.status } : it;
      }),
    );
  };

  const cartCount = cartItems.reduce((s, it) => s + Math.max(1, it.qty), 0);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    try {
      localStorage.setItem('seloo_theme_v1', JSON.stringify(next ? 'dark' : 'light'));
      document.documentElement.classList.toggle('dark', next);
      document.documentElement.style.colorScheme = next ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', next ? '#1A0E4D' : '#7C3AED');
    } catch {
      // ignore storage errors
    }
  };

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackInput.trim();
    if (!cleaned) return;
    setTrackOpen(false);
    setTrackInput('');
    onOpenTrackingToken(cleaned);
  };

  const activeMeta = TAB_ITEMS.find((t) => t.key === activeTab) ?? TAB_ITEMS[0];

  return (
    <div dir="rtl" className={`flex min-h-screen flex-col ${T.bgPage}`}>
      <header className={`sticky top-0 z-30 shadow-sm ${T.header}`}>
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-8 w-8" roundedClass="rounded-lg" />
            <span className="text-base font-extrabold">{activeMeta.title}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <PWAInstallButton variant="header" />
            {isStaff && (
              <button
                type="button"
                onClick={onOpenRolePortal}
                title="بوابة الأدوار"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-white/15 px-2.5 py-1.5 text-xs font-bold hover:bg-white/25"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">بوابة الموظفين</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
              className="rounded-xl bg-white/15 p-1.5 hover:bg-white/25"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {activeTab === 'home' && (
          <RealHomeTab
            authUser={authUser}
            onNavigateTab={setActiveTab}
            onOpenTracking={() => setTrackOpen(true)}
            onOpenPolicies={onOpenPolicies}
          />
        )}
        {activeTab === 'catalog' && (
          <RealCatalogTab
            currency={currency}
            rates={rates}
            onChangeCurrency={setCurrency}
            onAddToCart={handleAddItem}
            onOpenShein={() => setActiveTab('shein')}
          />
        )}
        {(activeTab === 'shein' || activeTab === 'cart') && (
          <RealSheinCartTab
            mode={activeTab}
            authUser={authUser}
            currency={currency}
            rates={rates}
            items={cartItems}
            onChangeCurrency={setCurrency}
            onAddItem={handleAddItem}
            onUpdateQty={handleUpdateQty}
            onRemoveItem={handleRemoveItem}
            onUpdateMatchedPrices={handleUpdateMatchedPrices}
            onClearCart={() => setCartItems([])}
            onNavigateTab={setActiveTab}
            onOrderCreated={(orderNo) => {
              setOrderCreatedBanner(`تم إنشاء طلبك #${orderNo} بنجاح ✓`);
              setActiveTab('orders');
              window.setTimeout(() => setOrderCreatedBanner(''), 6000);
            }}
          />
        )}
        {activeTab === 'orders' && (
          <RealMyOrdersTab
            authUser={authUser}
            onNavigateTab={setActiveTab}
            onOpenTrackingToken={onOpenTrackingToken}
            successBanner={orderCreatedBanner}
          />
        )}
        {activeTab === 'account' && (
          <RealAccountTab
            authUser={authUser}
            onOpenRolePortal={onOpenRolePortal}
          />
        )}
      </main>

      {/* Bottom 6-Tab Navigation */}
      <nav
        aria-label="التنقل الرئيسي"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-t-border bg-t-card/95 backdrop-blur"
      >
        <div className="mx-auto grid max-w-4xl grid-cols-6 px-1 py-1.5">
          {TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            const showBadge = item.key === 'cart' && cartCount > 0;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition ${
                  active
                    ? 'text-t-brand-ink'
                    : 'text-t-muted hover:text-t-ink'
                }`}
              >
                <span className="relative">
                  <Icon className={`h-5 w-5 ${active ? 'scale-105' : ''}`} />
                  {showBadge && (
                    <span className="absolute -left-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-black text-white">
                      {cartCount}
                    </span>
                  )}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Tracking Token Modal */}
      {trackOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setTrackOpen(false)}
        >
          <div
            className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl space-y-4 ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">تتبع طلبك</h3>
              <button
                type="button"
                onClick={() => setTrackOpen(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleTrackSubmit} className="space-y-3">
              <input
                type="text"
                dir="ltr"
                required
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value)}
                placeholder="أدخل رمز التتبع العام"
                className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${T.input}`}
              />
              <button
                type="submit"
                className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-black ${T.brandBtn}`}
              >
                <Search className="h-4 w-4" />
                <span>عرض حالة الطلب</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
