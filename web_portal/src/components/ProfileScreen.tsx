import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Compass,
  CreditCard,
  Gift,
  Globe,
  Headphones,
  LogOut,
  MapPin,
  MessageSquareText,
  Moon,
  Package,
  Plus,
  Receipt,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sun,
  Ticket,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  CURRENCY_META,
  ROLE_LABELS,
  YEMEN_GOVERNORATES,
  formatDateAr,
  formatMoney,
  roundMoney,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import { CUSTOMER_TIER_META, isSamePhone } from '../services/accountingStatementService';
import { rateForCurrency } from '../services/pricingService';
import type { Address, AppCurrency, PayoutMethod, UserRole } from '../types/seloo';
import { AddressFormModal } from './AddressFormModal';
import { BrandHeader } from './BrandHeader';
import { BrandLogo } from './BrandLogo';

export const ProfileScreen: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const {
    user,
    isStaff,
    isPrimaryManager,
    login,
    logout,
    switchRole,
    updateProfile,
    addresses,
    defaultAddress,
    deleteAddress,
    setDefaultAddress,
    closeSubView,
    openSubView,
    setActiveTab,
    theme,
    setTheme,
    toggleTheme,
    language,
    setLanguage,
    interactiveGuideEnabled,
    setInteractiveGuideEnabled,
    resetInteractiveGuide,
    openOnboarding,
    seenGuideKeys,
    orders,
    reviews,
    coupons,
    currency,
    setCurrency,
    settings,
    walletBalanceSar,
    walletMovements,
    walletWithdrawals,
    requestWalletWithdrawal,
    resetSimulationData,
    customers,
    savedAccounts,
    switchSavedAccount,
    removeSavedAccount,
    showToast,
  } = useSeloo();

  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const [phone, setPhone] = useState(user.phone);
  const [loginFirstName, setLoginFirstName] = useState('');
  const [loginLastName, setLoginLastName] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginCity, setLoginCity] = useState('صنعاء');
  const [loginDistrict, setLoginDistrict] = useState('');
  const [loginAddressLine, setLoginAddressLine] = useState('');

  useEffect(() => {
    setFirstName(user.firstName);
    setLastName(user.lastName);
    setPhone(user.phone);
  }, [user.uid, user.firstName, user.lastName, user.phone]);

  const currentCustomerRecord = useMemo(
    () =>
      customers.find((c) => c.uid === user.uid) ||
      customers.find((c) => isSamePhone(c.phone, user.phone)) ||
      null,
    [customers, user.phone, user.uid],
  );

  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);

  // Customer Wallet Modal State
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletModalTab, setWalletModalTab] = useState<'history' | 'withdraw'>('history');
  const [withdrawAmountSar, setWithdrawAmountSar] = useState('');
  const [withdrawMethod, setWithdrawMethod] = useState<PayoutMethod>('kuraimi');
  const [withdrawAccountNo, setWithdrawAccountNo] = useState('');
  const [withdrawHolder, setWithdrawHolder] = useState(
    `${user.firstName} ${user.lastName}`.trim(),
  );
  const [withdrawNote, setWithdrawNote] = useState('');

  const awaitingReviewCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'delivered' &&
          !o.review &&
          !reviews.some((r) => r.orderId === o.id),
      ).length,
    [orders, reviews],
  );

  const activeCouponsCount = useMemo(
    () => coupons.filter((c) => c.active).length,
    [coupons],
  );

  const activeRate = rateForCurrency(currency, settings);
  const walletLocalEquivalent = roundMoney(walletBalanceSar * activeRate, currency);

  const handleSavePersonal = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfile(firstName, lastName, phone);
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const f = loginFirstName.trim();
    const l = loginLastName.trim();
    const cleanPhoneDigits = loginPhone.replace(/\D/g, '');
    const emailTrimmed = loginEmail.trim();
    const city = loginCity.trim() || 'صنعاء';
    const district = loginDistrict.trim();
    const addr = loginAddressLine.trim();

    if (f.length < 2 || l.length < 2) {
      showToast('الاسم الأول واللقب إلزاميان للتسجيل في يمن سيلو', 'error');
      return;
    }
    if (!emailTrimmed && cleanPhoneDigits.length < 9) {
      showToast('أدخل رقم هاتف صحيحاً (9 أرقام على الأقل) أو البريد الوظيفي', 'error');
      return;
    }
    if (!emailTrimmed && (!city || addr.length < 4)) {
      showToast('المحافظة والعنوان التفصيلي بيانات مطلوبة لإتمام تسجيل العميل', 'error');
      return;
    }

    login({
      firstName: f,
      lastName: l,
      phone: loginPhone.trim(),
      email: emailTrimmed || undefined,
      city,
      district,
      addressLine: addr || (emailTrimmed ? 'حساب موظف / إدارة يمن سيلو' : ''),
      role: 'customer',
    });
  };

  const appSettingsCard = (
    <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-4 dark:border-[#342370] dark:bg-[#130F24]">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
        <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          إعدادات التطبيق
        </h3>
      </div>

      {/* Theme Selector with both logos */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
            مظهر التطبيق وهوية الشعار
          </span>
          <span className="text-[11px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
            {theme === 'dark' ? 'الليلي (أسود)' : 'النهاري (أبيض)'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`flex flex-col items-center gap-2 rounded-2xl border p-3 text-center transition ${
              theme === 'light'
                ? 'border-[#7C3AED] bg-[#FAF7FF] ring-2 ring-[#7C3AED]/25 dark:bg-[#211746]'
                : 'border-gray-200 bg-white hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536] dark:hover:bg-[#231B45]'
            }`}
          >
            <BrandLogo forceTheme="light" className="h-14 w-14 border border-gray-200" />
            <div className="flex items-center gap-1 text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              <Sun className="h-3.5 w-3.5 text-amber-500" />
              <span>الثيم الأبيض</span>
            </div>
            <span className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
              نهاري مريح وواضح
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`flex flex-col items-center gap-2 rounded-2xl border p-3 text-center transition ${
              theme === 'dark'
                ? 'border-[#7C3AED] bg-[#1F1449] ring-2 ring-[#7C3AED]/40'
                : 'border-gray-200 bg-white hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536]'
            }`}
          >
            <BrandLogo forceTheme="dark" className="h-14 w-14" />
            <div
              className={`flex items-center gap-1 text-xs font-extrabold ${
                theme === 'dark' ? 'text-white' : 'text-[#1B1F1D] dark:text-[#F5F3FF]'
              }`}
            >
              <Moon className="h-3.5 w-3.5 text-[#A78BFA]" />
              <span>الثيم الأسود</span>
            </div>
            <span
              className={`text-[10px] ${
                theme === 'dark' ? 'text-[#C4B5FD]' : 'text-[#6B7671] dark:text-[#A79CC8]'
              }`}
            >
              ليلي بهوية يمن سيلو الداكنة
            </span>
          </button>
        </div>
      </div>

      {/* Language, Currency & Default Location Quick Preferences */}
      <div className="space-y-3 border-t border-gray-100 pt-3 dark:border-[#2D2354]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            <Globe className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
            <span>اللغة المفضلة</span>
          </div>
          <div className="inline-flex rounded-xl bg-[#FAF7FF] p-1 dark:bg-[#1B1536]">
            {(
              [
                { key: 'ar', label: 'العربية' },
                { key: 'en', label: 'English' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setLanguage(opt.key)}
                className={`rounded-lg px-3 py-1 text-[11px] font-extrabold transition ${
                  language === opt.key
                    ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                    : 'text-[#6B7671] hover:text-[#1B1F1D] dark:text-[#A79CC8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            عملة العرض والتسعير الافتراضية
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(['sar', 'usd', 'north', 'south'] as AppCurrency[]).map((cur) => {
              const active = currency === cur;
              return (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                    active
                      ? 'border-[#7C3AED] bg-[#FAF7FF] text-[#7C3AED] ring-1 ring-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#211746] dark:text-[#C4B5FD]'
                      : 'border-gray-200 bg-white text-[#1B1F1D] hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#DDD6FE]'
                  }`}
                >
                  {CURRENCY_META[cur].labelAr}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF]/60 px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#A78BFA]" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                الموقع والعنوان الافتراضي
              </div>
              <div className="truncate text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                {defaultAddress
                  ? `${defaultAddress.city}${defaultAddress.district ? ` — ${defaultAddress.district}` : ''} · ${defaultAddress.line}`
                  : 'لم يتم تعيين عنوان افتراضي بعد'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingAddress(defaultAddress || null);
              setAddressModalOpen(true);
            }}
            className="shrink-0 rounded-lg bg-[#7C3AED] px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            {defaultAddress ? 'تعديل الموقع' : 'إضافة موقع'}
          </button>
        </div>
      </div>

      {/* Interactive Guide Notifications Toggle */}
      <div className="space-y-2.5 border-t border-gray-100 pt-3 dark:border-[#2D2354]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#241A4D] dark:text-[#A78BFA]">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                الإشعارات الإرشادية التفاعلية
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#6B7671] dark:text-[#A79CC8]">
                تظهر لك إشعارات تلقائية تشرح كل صفحة تتصفحها أو زر تضغطه لأول مرة.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={interactiveGuideEnabled}
            onClick={() => setInteractiveGuideEnabled(!interactiveGuideEnabled)}
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-1 transition ${
              interactiveGuideEnabled
                ? 'bg-[#7C3AED] dark:bg-[#5B2EFF]'
                : 'bg-gray-300 dark:bg-[#2D2354]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                interactiveGuideEnabled ? '-translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF7FF] px-3 py-2 text-[11px] dark:bg-[#1B1536]">
          <span className="font-semibold text-[#6B7671] dark:text-[#A79CC8]">
            {interactiveGuideEnabled ? 'الحالة: مفعّل تلقائياً' : 'الحالة: متوقف'} · تمت معاينة{' '}
            {seenGuideKeys.length} إرشاد
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openOnboarding}
              className="inline-flex items-center gap-1 font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>عرض جولة التعريف بالخدمات</span>
            </button>
            <button
              type="button"
              onClick={() => openSubView('policies')}
              className="inline-flex items-center gap-1 font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
            >
              <span>سياسة يمن سيلو وميثاقها</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="inline-flex items-center gap-1 font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
            >
              <span>💬 تواصل مع الدعم</span>
            </button>
            <button
              type="button"
              onClick={resetInteractiveGuide}
              className="inline-flex items-center gap-1 font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>إعادة عرض الإرشادات من البداية</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const savedAccountsCard = savedAccounts.length > 0 && (
    <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
          <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            الحسابات المسجلة والتنقل بينها ({savedAccounts.length})
          </h3>
        </div>
        {user.isSignedIn && (
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-bold text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة / تسجيل حساب آخر</span>
          </button>
        )}
      </div>

      <div className="space-y-2">
        {savedAccounts.map((acc) => {
          const isCurrent = user.isSignedIn && user.uid === acc.uid;
          const displayName = `${acc.firstName} ${acc.lastName}`.trim() || acc.email || acc.phone;
          return (
            <div
              key={acc.uid}
              className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                isCurrent
                  ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#5B2EFF] dark:bg-[#211746]'
                  : 'border-gray-200 bg-white dark:border-[#2D2354] dark:bg-[#1B1536]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C3AED]/15 text-xs font-black text-[#7C3AED] dark:bg-[#5B2EFF]/30 dark:text-[#DDD6FE]">
                  {displayName.slice(0, 1)}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {displayName}
                    </span>
                    <span className="rounded-md bg-[#FAF7FF] px-1.5 py-0.5 text-[10px] font-bold text-[#7C3AED] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                      {ROLE_LABELS[acc.role]}
                    </span>
                    {isCurrent && (
                      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        النشط حالياً
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[10px] text-[#6B7671] dark:text-[#A79CC8]" dir="ltr">
                    {acc.phone || acc.email}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {!isCurrent && (
                  <>
                    <button
                      type="button"
                      onClick={() => switchSavedAccount(acc.uid)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#7C3AED] px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      <span>تبديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSavedAccount(acc.uid)}
                      title="إزالة من القائمة"
                      className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className={`min-h-screen bg-[#F7F5FB] dark:bg-[#090714] ${
        embedded ? 'pb-24' : 'pb-14'
      }`}
    >
      {!embedded && (
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3 dark:border-[#2D2354] dark:bg-[#130F24]">
          <button
            type="button"
            onClick={closeSubView}
            className="rounded-xl p-2 text-[#1B1F1D] hover:bg-gray-100 dark:text-[#F5F3FF] dark:hover:bg-[#221A40]"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2">
            <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
            <span className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              حسابي والإعدادات
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
            className="rounded-xl p-2 text-[#1B1F1D] transition hover:bg-gray-100 dark:text-[#F5F3FF] dark:hover:bg-[#221A40]"
          >
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </header>
      )}

      {!user.isSignedIn ? (
        <div className="mx-auto max-w-md space-y-4 p-4 sm:p-6">
          <BrandHeader
            title="حسابي وإعدادات يمن سيلو"
            subtitle="سجّل الدخول لإدارة حسابك وطلباتك وعناوين التوصيل"
            badgeText="تسجيل الدخول"
          />
          <div className="rounded-2xl bg-white p-6 text-center shadow-xs space-y-4 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="mx-auto flex justify-center">
              <BrandLogo className="h-20 w-20" roundedClass="rounded-2xl" />
            </div>
            <div>
              <h2 className="text-lg font-black text-[#5B21B6] dark:text-[#C4B5FD]">يمن سيلو</h2>
              <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
                سجّل الدخول لإدارة حسابك وطلباتك
              </p>
            </div>
            {customers.length > 0 && (
              <div className="rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-right space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
                <div className="text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                  دخول سريع بحساب محفوظ سابقاً (بدون إعادة كتابة البيانات):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {customers.slice(0, 6).map((c) => {
                    const parts = c.fullName.trim().split(/\s+/);
                    const f = parts[0] || c.fullName;
                    const l = parts.slice(1).join(' ') || 'العميل';
                    return (
                      <button
                        key={c.uid || c.customerCode || c.phone}
                        type="button"
                        onClick={() =>
                          login({
                            firstName: f,
                            lastName: l,
                            phone: c.phone,
                            city: c.city || 'صنعاء',
                            district: c.district || '',
                            addressLine: c.addressLine || c.city || 'العنوان المحفوظ',
                            role: 'customer',
                          })
                        }
                        className="rounded-xl border border-[#7C3AED]/30 bg-white px-3 py-1.5 text-[11px] font-bold text-[#1B1F1D] hover:border-[#7C3AED] dark:border-[#43337D] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      >
                        {c.fullName} · {c.phone}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <form onSubmit={handleLoginSubmit} className="space-y-3 text-right">
              <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-2 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                تُسجّل بياناتك مرة واحدة فقط لكل حساب في قاعدة بيانات عملاء يمن سيلو (المديرية اختيارية)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    الاسم الأول <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={loginFirstName}
                    onChange={(e) => setLoginFirstName(e.target.value)}
                    placeholder="مثال: أحمد"
                    className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    اللقب / العائلة <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={loginLastName}
                    onChange={(e) => setLoginLastName(e.target.value)}
                    placeholder="مثال: الحميري"
                    className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  رقم الهاتف / واتساب <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required={!loginEmail.trim()}
                  value={loginPhone}
                  onChange={(e) => setLoginPhone(e.target.value)}
                  placeholder="96777xxxxxxx"
                  dir="ltr"
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  البريد الإلكتروني (للموظفين والإدارة — اختياري للعملاء)
                </label>
                <input
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="support@yemenseloo.shop أو بريدك الوظيفي"
                  dir="ltr"
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-xs text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    المحافظة {!loginEmail.trim() && <span className="text-red-500">*</span>}
                  </label>
                  <select
                    required={!loginEmail.trim()}
                    value={loginCity}
                    onChange={(e) => setLoginCity(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-xs font-bold text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  >
                    {YEMEN_GOVERNORATES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    المديرية / الحي (اختياري)
                  </label>
                  <input
                    type="text"
                    value={loginDistrict}
                    onChange={(e) => setLoginDistrict(e.target.value)}
                    placeholder="اختياري (مثال: حدة)"
                    className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-xs text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  العنوان التفصيلي {!loginEmail.trim() && <span className="text-red-500">*</span>}
                </label>
                <input
                  type="text"
                  required={!loginEmail.trim()}
                  value={loginAddressLine}
                  onChange={(e) => setLoginAddressLine(e.target.value)}
                  placeholder="الشارع، المعلم القريب، رقم المنزل..."
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-xs text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-extrabold text-white dark:bg-[#5B2EFF]"
              >
                حفظ البيانات والتسجيل في يمن سيلو ✓
              </button>
            </form>
          </div>
          {savedAccountsCard}
          {appSettingsCard}
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-3 p-4">
          <BrandHeader
            title="حسابي وإعدادات يمن سيلو"
            subtitle={`${user.firstName} ${user.lastName} · ${user.phone}`}
            badgeText={ROLE_LABELS[user.role]}
          />
          {/* Identity Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] text-lg font-black text-[#7C3AED] dark:border-[#43337D] dark:bg-[#221947] dark:text-[#C4B5FD]">
                {user.firstName.slice(0, 1)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {user.firstName} {user.lastName}
                  </span>
                  {currentCustomerRecord?.customerCode && (
                    <span className="rounded-md bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-black text-[#7C3AED] dark:bg-[#221947] dark:text-[#C4B5FD]">
                      {currentCustomerRecord.customerCode}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">{user.phone}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {currentCustomerRecord?.tier && (
                <span
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-extrabold ${
                    CUSTOMER_TIER_META[currentCustomerRecord.tier].badgeClass
                  }`}
                >
                  {CUSTOMER_TIER_META[currentCustomerRecord.tier].labelAr}
                </span>
              )}
              <span className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1 text-xs font-bold text-[#7C3AED] dark:border-[#43337D] dark:bg-[#221947] dark:text-[#C4B5FD]">
                {ROLE_LABELS[user.role]}
              </span>
            </div>
          </div>

          {/* SHEIN-style Wallet, Receipts, Points & Coupons Stats Bar */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
            <div className="grid grid-cols-4 gap-1 text-center">
              <button
                type="button"
                onClick={() => {
                  setWithdrawHolder(`${user.firstName} ${user.lastName}`.trim());
                  setWalletModalTab('history');
                  setWalletOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-xl p-2 transition hover:bg-[#FAF7FF] dark:hover:bg-[#1B1536]"
              >
                <span className="text-xs font-black text-emerald-600 tabular-nums dark:text-emerald-400">
                  SAR {walletBalanceSar.toFixed(2)}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  <Wallet className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
                  محفظة
                </span>
              </button>

              <button
                type="button"
                onClick={() => openSubView('receipts')}
                className="flex flex-col items-center justify-center gap-1 rounded-xl p-2 transition hover:bg-[#FAF7FF] dark:hover:bg-[#1B1536]"
              >
                <Receipt className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
                <span className="text-[11px] font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  إيصال
                </span>
              </button>

              <div className="flex flex-col items-center justify-center gap-1 rounded-xl p-2">
                <span className="text-xs font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                  75
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  <Gift className="h-3.5 w-3.5 text-amber-500" />
                  نقاط
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  closeSubView();
                  setActiveTab('cart');
                }}
                className="flex flex-col items-center justify-center gap-1 rounded-xl p-2 transition hover:bg-[#FAF7FF] dark:hover:bg-[#1B1536]"
              >
                <span className="text-xs font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                  {activeCouponsCount}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  <Ticket className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
                  كوبونات
                </span>
              </button>
            </div>

            {walletBalanceSar > 0 && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] dark:border-emerald-800/50 dark:bg-emerald-950/30">
                <div className="font-bold text-emerald-900 dark:text-emerald-300">
                  رصيد متبقي متاح: {walletBalanceSar.toFixed(2)} ر.س (
                  {formatMoney(walletLocalEquivalent, currency)})
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setWalletModalTab('withdraw');
                      setWalletOpen(true);
                    }}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-emerald-700"
                  >
                    طلب سحب
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeSubView();
                      setActiveTab('catalog');
                    }}
                    className="rounded-lg border border-emerald-500 px-2 py-1 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300"
                  >
                    استخدم في طلب
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Saved Accounts Switcher */}
          {savedAccountsCard}

          {/* App Settings: Theme + Language + Currency + Address + Interactive Guide */}
          {appSettingsCard}

          {/* Personal Info Form */}
          <form
            onSubmit={handleSavePersonal}
            className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
          >
            <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              البيانات الشخصية
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="الاسم"
                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="اللقب"
                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>
            <div>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="967xxxxxxxxx"
                dir="ltr"
                className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <p className="mt-1 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                يُستخدم للتواصل عبر واتساب بخصوص الطلب
              </p>
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#7C3AED] py-2.5 text-sm font-bold text-white dark:bg-[#5B2EFF]"
            >
              حفظ التغييرات
            </button>
          </form>

          {/* Saved Addresses */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                عناوين التوصيل
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingAddress(null);
                  setAddressModalOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#7C3AED] dark:text-[#A78BFA]"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة عنوان
              </button>
            </div>

            {addresses.map((addr) => (
              <div
                key={addr.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-gray-200 p-3 dark:border-[#2D2354] dark:bg-[#1B1536]"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
                    <span className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {addr.label} · {addr.city} — {addr.district}
                    </span>
                    {addr.isDefault && (
                      <span className="rounded-md bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-bold text-[#7C3AED] dark:bg-[#2B1F59] dark:text-[#C4B5FD]">
                        افتراضي
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">{addr.line}</div>
                  <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    {addr.receiverName} · {addr.phone}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {!addr.isDefault && (
                    <button
                      type="button"
                      onClick={() => setDefaultAddress(addr.id)}
                      className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#A78BFA] dark:hover:bg-[#251C47]"
                    >
                      تعيين افتراضي
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteAddress(addr.id)}
                    className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Quick Orders & Support Shortcuts (SHEIN-style طلبي bar) */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">طلبي</h3>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.sessionStorage.removeItem('seloo_orders_initial_filter');
                  } catch {
                    // ignore
                  }
                  window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: null }));
                  closeSubView();
                  setActiveTab('orders');
                }}
                className="inline-flex items-center gap-0.5 text-xs font-bold text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
              >
                <span>عرض الكل</span>
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5 text-center">
              {[
                {
                  label: 'غير مدفوع',
                  icon: CreditCard,
                  count: orders.filter((o) => o.status === 'unpaid').length,
                  action: () => {
                    try {
                      window.sessionStorage.setItem('seloo_orders_initial_filter', 'unpaid');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: 'unpaid' }));
                    closeSubView();
                    setActiveTab('orders');
                  },
                },
                {
                  label: 'قيد التجهيز',
                  icon: Package,
                  count: orders.filter((o) => o.status === 'processing').length,
                  action: () => {
                    try {
                      window.sessionStorage.setItem('seloo_orders_initial_filter', 'processing');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(
                      new CustomEvent('seloo:orders-filter', { detail: 'processing' }),
                    );
                    closeSubView();
                    setActiveTab('orders');
                  },
                },
                {
                  label: 'تم الشحن',
                  icon: Truck,
                  count: orders.filter(
                    (o) => o.status === 'shipped' || o.status === 'outForDelivery',
                  ).length,
                  action: () => {
                    try {
                      window.sessionStorage.setItem('seloo_orders_initial_filter', 'shipped');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: 'shipped' }));
                    closeSubView();
                    setActiveTab('orders');
                  },
                },
                {
                  label: 'تعليق',
                  icon: MessageSquareText,
                  count: awaitingReviewCount,
                  action: () => {
                    try {
                      window.sessionStorage.setItem('seloo_orders_initial_filter', 'reviews');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: 'reviews' }));
                    closeSubView();
                    setActiveTab('orders');
                  },
                },
                {
                  label: 'المنتجات المسترجعة',
                  icon: RotateCcw,
                  count: orders.filter((o) => (o.refunds?.length ?? 0) > 0).length,
                  action: () => {
                    try {
                      window.sessionStorage.setItem('seloo_orders_initial_filter', 'refunds');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(new CustomEvent('seloo:orders-filter', { detail: 'refunds' }));
                    closeSubView();
                    setActiveTab('orders');
                  },
                },
              ].map((sc) => {
                const Icon = sc.icon;
                return (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={sc.action}
                    className="relative flex flex-col items-center gap-1.5 rounded-xl p-2 transition hover:bg-[#FAF7FF] dark:hover:bg-[#1B1536]"
                  >
                    <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-t-surface text-t-ink">
                      <Icon className="h-4 w-4 text-t-brand-accent" />
                      {sc.count > 0 && (
                        <span className={`absolute -left-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black ${T.badgeAlert}`}>
                          {sc.count}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-bold leading-tight text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {sc.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-gray-100 pt-2.5 dark:border-[#2D2354]">
              <button
                type="button"
                onClick={() => openSubView('statement')}
                className="flex items-center justify-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] py-2 text-xs font-extrabold text-[#5B21B6] transition hover:border-[#7C3AED] dark:border-[#342370] dark:bg-[#221947] dark:text-[#C4B5FD]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>كشف الحساب</span>
              </button>
              <button
                type="button"
                onClick={() => openSubView('receipts')}
                className="flex items-center justify-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 py-2 text-xs font-bold text-[#1B1F1D] transition hover:border-[#7C3AED] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              >
                <Receipt className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
                <span>إيصال</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  closeSubView();
                  setActiveTab('support');
                }}
                className="flex items-center justify-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 py-2 text-xs font-bold text-[#1B1F1D] transition hover:border-[#7C3AED] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              >
                <Headphones className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
                <span>الدعم</span>
              </button>
            </div>
          </div>

          {/* Role Switcher & Admin Panel Access */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
                <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  تجربة الأدوار / لوحة الإدارة
                </h3>
              </div>
              {isStaff && (
                <span
                  className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                    isPrimaryManager
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {isPrimaryManager ? 'مدير رئيسي (كامل الصلاحيات)' : 'حساب موظف/مشترك مقيّد'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
              جرّب كل دور لترى كيف تتغير صلاحيات اللوحة: المدير الرئيسي وحده يوزّع الأدوار ويعدّل أخطاء الموظفين، و«مسوّق الكتالوج» ينشر من SHEIN إلى كتالوج يمن سيلو.
            </p>
            <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-2 text-[11px] leading-relaxed text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
              <span className="font-extrabold">حسابات المحاكاة الجاهزة:</span>{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                apolich97@gmail.com
              </span>{' '}
              و{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                abode212k@gmail.com
              </span>{' '}
              (مديران رئيسيان محميان) ·{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                marketer@yemenseloo.shop
              </span>{' '}
              ·{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                support@yemenseloo.shop
              </span>{' '}
              ·{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                accounting@yemenseloo.shop
              </span>{' '}
              ·{' '}
              <span dir="ltr" className="font-mono text-[10px]">
                shipping@yemenseloo.shop
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => switchRole(r)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    user.role === r
                      ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                      : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]'
                  }`}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
            {isStaff && (
              <button
                type="button"
                onClick={() => openSubView('admin')}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#7C3AED] bg-[#FAF7FF] py-2.5 text-sm font-extrabold text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#5B2EFF] dark:bg-[#221947] dark:text-[#C4B5FD] dark:hover:bg-[#2B2057]"
              >
                <Shield className="h-4 w-4" />
                الدخول إلى لوحة الإدارة ({ROLE_LABELS[user.role]})
              </button>
            )}
            <button
              type="button"
              onClick={resetSimulationData}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-gray-50 py-2 text-xs font-bold text-[#1B1F1D] transition hover:bg-gray-100 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#DDD6FE] dark:hover:bg-[#231B45]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
              <span>إعادة ضبط بيانات المحاكاة (استعادة العينات)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-red-200 bg-white py-3 text-sm font-bold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-[#130F24] dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <LogOut className="h-4 w-4" />
            تسجيل الخروج
          </button>
        </div>
      )}

      <AddressFormModal
        open={addressModalOpen}
        existing={editingAddress}
        onClose={() => setAddressModalOpen(false)}
      />

      {walletOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4 dark:bg-black/80"
          onClick={() => setWalletOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl dark:border dark:border-[#342370] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Wallet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    محفظة العميل
                  </h3>
                  <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    مبالغك المتبقية — استخدمها في الطلب أو اطلب سحبها
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWalletOpen(false)}
                className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:text-[#C4B5FD] dark:hover:bg-[#231B45]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Balance Card */}
            <div className="mt-4 rounded-2xl bg-gradient-to-l from-[#10B981] to-[#059669] p-4 text-white shadow-sm">
              <div className="text-xs font-bold opacity-90">الرصيد المتاح حالياً</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-black tabular-nums">
                  {walletBalanceSar.toFixed(2)} ر.س
                </span>
                <span className="text-xs font-bold opacity-90">
                  (≈ {formatMoney(walletLocalEquivalent, currency)})
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setWalletOpen(false);
                    closeSubView();
                    setActiveTab('catalog');
                  }}
                  className="flex-1 rounded-xl bg-white py-2 text-xs font-extrabold text-emerald-800 shadow-xs hover:bg-emerald-50"
                >
                  استخدام الرصيد في طلب جديد
                </button>
                <button
                  type="button"
                  onClick={() => setWalletModalTab('withdraw')}
                  className="flex-1 rounded-xl border border-white/60 bg-white/15 py-2 text-xs font-extrabold text-white hover:bg-white/25"
                >
                  تقديم طلب سحب نقدي
                </button>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1 dark:bg-[#1B1536]">
              <button
                type="button"
                onClick={() => setWalletModalTab('history')}
                className={`rounded-lg py-2 text-xs font-extrabold transition ${
                  walletModalTab === 'history'
                    ? 'bg-white text-[#7C3AED] shadow-xs dark:bg-[#2B1F59] dark:text-white'
                    : 'text-gray-600 dark:text-[#A79CC8]'
                }`}
              >
                الحركات وطلبات السحب ({walletMovements.length})
              </button>
              <button
                type="button"
                onClick={() => setWalletModalTab('withdraw')}
                className={`rounded-lg py-2 text-xs font-extrabold transition ${
                  walletModalTab === 'withdraw'
                    ? 'bg-white text-[#7C3AED] shadow-xs dark:bg-[#2B1F59] dark:text-white'
                    : 'text-gray-600 dark:text-[#A79CC8]'
                }`}
              >
                سحب الرصيد النقدي
              </button>
            </div>

            {walletModalTab === 'withdraw' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const ok = requestWalletWithdrawal({
                    amountSar: Number(withdrawAmountSar),
                    payoutMethod: withdrawMethod,
                    accountNumber: withdrawAccountNo,
                    accountHolderName: withdrawHolder,
                    note: withdrawNote,
                  });
                  if (ok) {
                    setWithdrawAmountSar('');
                    setWithdrawAccountNo('');
                    setWithdrawNote('');
                    setWalletModalTab('history');
                  }
                }}
                className="mt-4 space-y-3"
              >
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      المبلغ المطلوب سحبه (ر.س)
                    </label>
                    {walletBalanceSar > 0 && (
                      <button
                        type="button"
                        onClick={() => setWithdrawAmountSar(String(walletBalanceSar))}
                        className="text-[11px] font-extrabold text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                      >
                        سحب كامل الرصيد ({walletBalanceSar.toFixed(2)} ر.س)
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    max={walletBalanceSar}
                    required
                    value={withdrawAmountSar}
                    onChange={(e) => setWithdrawAmountSar(e.target.value)}
                    placeholder={`الحد الأقصى ${walletBalanceSar.toFixed(2)} ر.س`}
                    className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    وسيلة الاستلام
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { key: 'kuraimi' as const, label: 'بنك الكريمي' },
                      { key: 'onecash' as const, label: 'محفظة ون كاش' },
                      { key: 'jawali' as const, label: 'محفظة جوالي' },
                      { key: 'bank_transfer' as const, label: 'تحويل بنكي آخر' },
                    ].map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setWithdrawMethod(m.key)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                          withdrawMethod === m.key ? T.pillActive : T.pillIdle
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  required
                  value={withdrawAccountNo}
                  onChange={(e) => setWithdrawAccountNo(e.target.value)}
                  placeholder="رقم الحساب أو رقم المحفظة للتحويل"
                  dir="ltr"
                  className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
                />

                <input
                  type="text"
                  required
                  value={withdrawHolder}
                  onChange={(e) => setWithdrawHolder(e.target.value)}
                  placeholder="الاسم الكامل لصاحب الحساب"
                  className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
                />

                <input
                  type="text"
                  value={withdrawNote}
                  onChange={(e) => setWithdrawNote(e.target.value)}
                  placeholder="ملاحظة إضافية للمحاسبة (اختياري)"
                  className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
                />

                <button
                  type="submit"
                  disabled={walletBalanceSar <= 0}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold ${T.brandBtn} disabled:opacity-50`}
                >
                  <Banknote className="h-4 w-4" />
                  <span>إرسال طلب السحب للإدارة</span>
                </button>
              </form>
            ) : (
              <div className="mt-4 space-y-4">
                {walletWithdrawals.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      طلبات السحب النقدي
                    </h4>
                    {walletWithdrawals.map((w) => (
                      <div
                        key={w.id}
                        className="rounded-xl border border-gray-200 p-3 text-xs space-y-1 dark:border-[#2D2354] dark:bg-[#1B1536]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                            {w.requestNo} · {w.amountSar.toFixed(2)} ر.س
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                              w.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : w.status === 'rejected'
                                ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {w.status === 'approved' && <CheckCircle2 className="h-3 w-3" />}
                            {w.status === 'pending' && <Clock className="h-3 w-3" />}
                            {w.status === 'rejected' && <XCircle className="h-3 w-3" />}
                            {w.status === 'approved'
                              ? 'تم التحويل'
                              : w.status === 'rejected'
                              ? 'مرفوض (أعيد للمحفظة)'
                              : 'قيد مراجعة الإدارة'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                          {w.accountHolderName} · رقم {w.accountNumber} · {formatDateAr(w.createdAt)}
                        </div>
                        {w.rejectReason && (
                          <div className="text-[11px] font-bold text-red-600 dark:text-red-400">
                            سبب الرفض: {w.rejectReason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    حركات المحفظة
                  </h4>
                  {walletMovements.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#6B7671] dark:text-[#A79CC8]">
                      لا توجد حركات في المحفظة بعد
                    </p>
                  ) : (
                    walletMovements.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-gray-200 p-3 text-xs dark:border-[#2D2354] dark:bg-[#1B1536]"
                      >
                        <div className="flex items-start gap-2">
                          <div
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                              m.type === 'credit'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            }`}
                          >
                            {m.type === 'credit' ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                              {m.reasonAr}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                              {formatDateAr(m.createdAt)}
                              {m.orderNo ? ` · طلب ${m.orderNo}` : ''}
                            </div>
                          </div>
                        </div>
                        <div
                          className={`shrink-0 font-black tabular-nums ${
                            m.type === 'credit'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {m.type === 'credit' ? '+' : '-'}
                          {m.amountSar.toFixed(2)} ر.س
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
