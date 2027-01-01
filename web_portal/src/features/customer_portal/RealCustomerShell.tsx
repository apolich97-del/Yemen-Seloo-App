import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  Home,
  LogIn,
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
import { RealHomeTab } from './RealHomeTab';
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

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const unsub = subscribeSparkAuth(async (user) => {
      setAuthUser(user);
      if (!user) {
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

  const renderTabPlaceholder = () => (
    <div className="mx-auto max-w-md px-4 py-10 pb-24">
      <div className={`rounded-3xl border p-6 text-center shadow-sm space-y-4 ${T.card}`}>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-t-surface text-t-brand-ink">
          <activeMeta.icon className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h2 className="text-base font-black text-t-ink">{activeMeta.title}</h2>
          <p className="text-xs font-bold leading-relaxed text-t-ink-soft">
            جارٍ تفعيل المتجر المباشر على الويب — يمكنك حالياً الدخول، تتبع الطلبات، واستخدام تطبيق الأندرويد.
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          {!authUser && (
            <button
              type="button"
              onClick={() => setActiveTab('account')}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-black ${T.brandBtn}`}
            >
              <LogIn className="h-4 w-4" />
              <span>تسجيل الدخول</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTrackOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-t-border bg-t-surface px-4 py-2.5 text-xs font-bold text-t-ink hover:opacity-90"
          >
            <Search className="h-4 w-4 text-t-brand-ink" />
            <span>تتبع طلب</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-t-border px-4 py-2.5 text-xs font-bold text-t-ink-soft hover:text-t-ink"
          >
            <Home className="h-4 w-4" />
            <span>العودة للرئيسية</span>
          </button>
        </div>
      </div>
    </div>
  );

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
        {activeTab === 'account' && (
          <RealAccountTab
            authUser={authUser}
            onOpenRolePortal={onOpenRolePortal}
          />
        )}
        {(activeTab === 'catalog' ||
          activeTab === 'shein' ||
          activeTab === 'cart' ||
          activeTab === 'orders') &&
          renderTabPlaceholder()}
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
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition ${
                  active
                    ? 'text-t-brand-ink'
                    : 'text-t-muted hover:text-t-ink'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'scale-105' : ''}`} />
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
