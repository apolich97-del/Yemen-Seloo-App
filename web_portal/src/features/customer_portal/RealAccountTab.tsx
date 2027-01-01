import React, { useCallback, useEffect, useState } from 'react';
import { signInWithCustomToken, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeftRight,
  CheckCircle2,
  Headphones,
  LogIn,
  LogOut,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { T } from '../../config/themeTokens';
import { resolveAuthWorkerUrl } from '../role_portal/rolePortalUtils';
import { getCurrentFirebaseIdToken, getSparkFirebase, signOutSparkStaff } from '../v3/firebaseSparkClient';
import {
  CUSTOMER_OFFICIAL_CONTACT,
  DEFAULT_AUTH_WORKER_URL,
  SUPPORT_STATUS_LABELS_AR,
  WALLET_REQUEST_STATUS_LABELS_AR,
  WALLET_TX_TYPE_LABELS_AR,
  formatCustomerDateAr,
  formatSar,
  isStaffRole,
  normalizeYemeniPhoneInput,
  toLatinDigits,
} from './customerPortalUtils';

interface UserProfileView {
  fullName: string;
  phone: string;
  phoneVerified: boolean;
  city: string;
  role: string;
  roles: string[];
}

interface TxRow {
  id: string;
  type: string;
  amountSar: number;
  note: string;
  createdAt?: unknown;
}

interface WalletReqRow {
  id: string;
  amountSar: number;
  status: string;
  createdAt?: unknown;
}

interface SupportRow {
  id: string;
  subject: string;
  status: string;
  createdAt?: unknown;
}

interface RealAccountTabProps {
  authUser: FirebaseUser | null;
  onOpenRolePortal: () => void;
}

export const RealAccountTab: React.FC<RealAccountTabProps> = ({
  authUser,
  onOpenRolePortal,
}) => {
  // Auth form state
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');

  // Signed-in data state
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [profile, setProfile] = useState<UserProfileView | null>(null);
  const [walletBalanceSar, setWalletBalanceSar] = useState<number | null>(null);
  const [walletTxs, setWalletTxs] = useState<TxRow[]>([]);
  const [walletRequests, setWalletRequests] = useState<WalletReqRow[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportRow[]>([]);
  // OTP state
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMsg, setOtpMsg] = useState('');
  const [otpErr, setOtpErr] = useState('');
  const [manualWaFallback, setManualWaFallback] = useState(false);

  const loadAccountData = useCallback(async (user: FirebaseUser) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoadingData(true);
    setDataError('');

    try {
      const [userSnap, walletSnap] = await Promise.all([
        getDoc(doc(fb.db, 'users', user.uid)),
        getDoc(doc(fb.db, 'wallets', user.uid)).catch(() => null),
      ]);

      if (userSnap.exists()) {
        const d = userSnap.data() as Record<string, unknown>;
        const rolesRaw = Array.isArray(d.roles) ? d.roles.map(String) : [];
        const full =
          String(d.fullName ?? d.displayName ?? '').trim() ||
          [d.firstName, d.lastName].filter(Boolean).join(' ').trim() ||
          user.displayName ||
          'عميل يمن سيلو';
        setProfile({
          fullName: full,
          phone: String(d.phone ?? d.phoneE164 ?? user.phoneNumber ?? '').trim(),
          phoneVerified: d.phoneVerified === true,
          city: String(d.city ?? '').trim(),
          role: String(d.role ?? 'customer').trim(),
          roles: rolesRaw,
        });
      } else {
        setProfile({
          fullName: user.displayName || 'عميل يمن سيلو',
          phone: user.phoneNumber || '',
          phoneVerified: false,
          city: '',
          role: 'customer',
          roles: ['customer'],
        });
      }

      if (walletSnap && walletSnap.exists()) {
        setWalletBalanceSar(Number(walletSnap.data()?.balanceSar ?? 0));
      } else {
        setWalletBalanceSar(0);
      }

      // Parallel bounded Spark-safe queries
      const loadTx = async () => {
        try {
          return await getDocs(
            query(
              collection(fb.db, 'wallet_transactions'),
              where('userId', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(20),
            ),
          );
        } catch {
          return await getDocs(
            query(
              collection(fb.db, 'wallet_transactions'),
              where('userId', '==', user.uid),
              limit(20),
            ),
          );
        }
      };

      const loadReqs = async () => {
        try {
          return await getDocs(
            query(
              collection(fb.db, 'wallet_requests'),
              where('userId', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(10),
            ),
          );
        } catch {
          return await getDocs(
            query(
              collection(fb.db, 'wallet_requests'),
              where('userId', '==', user.uid),
              limit(10),
            ),
          );
        }
      };

      const loadSupport = async () => {
        // NOTE: Uses customerId == uid matching firestore.rules and firestore.indexes.json
        try {
          return await getDocs(
            query(
              collection(fb.db, 'support_requests'),
              where('customerId', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(10),
            ),
          );
        } catch {
          return await getDocs(
            query(
              collection(fb.db, 'support_requests'),
              where('customerId', '==', user.uid),
              limit(10),
            ),
          );
        }
      };

      const [txSnap, reqSnap, supSnap] = await Promise.all([
        loadTx().catch(() => null),
        loadReqs().catch(() => null),
        loadSupport().catch(() => null),
      ]);

      setWalletTxs(
        txSnap
          ? txSnap.docs.map((d) => {
              const m = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                type: String(m.type ?? m.txType ?? 'adjustment').toLowerCase(),
                amountSar: Number(m.amountSar ?? m.amount ?? 0),
                note: String(m.note ?? m.description ?? ''),
                createdAt: m.createdAt,
              };
            })
          : [],
      );

      setWalletRequests(
        reqSnap
          ? reqSnap.docs.map((d) => {
              const m = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                amountSar: Number(m.amountSar ?? 0),
                status: String(m.status ?? 'pending'),
                createdAt: m.createdAt,
              };
            })
          : [],
      );

      setSupportTickets(
        supSnap
          ? supSnap.docs.map((d) => {
              const m = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                subject: String(m.subject ?? m.category ?? m.message ?? 'تذكرة دعم').slice(0, 80),
                status: String(m.status ?? 'pending'),
                createdAt: m.createdAt,
              };
            })
          : [],
      );
    } catch (e) {
      setDataError(e instanceof Error ? e.message : 'تعذّر تحميل بيانات الحساب');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authUser) {
      setProfile(null);
      setWalletBalanceSar(null);
      setWalletTxs([]);
      setWalletRequests([]);
      setSupportTickets([]);
      return;
    }
    void loadAccountData(authUser);
  }, [authUser, loadAccountData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) {
      setAuthError('تعذّر الاتصال بخدمة الحسابات حالياً.');
      return;
    }
    const cleanPhone = normalizeYemeniPhoneInput(phone);
    const cleanPin = toLatinDigits(pin).trim();
    if (cleanPhone.length < 9) {
      setAuthError('أدخل رقم هاتف يمني صالحاً.');
      return;
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setAuthError('يجب أن يتكون الرمز السري (PIN) من 4 أرقام.');
      return;
    }
    if (mode === 'signup') {
      if (fullName.trim().length < 3) {
        setAuthError('أدخل الاسم الكامل (3 أحرف على الأقل).');
        return;
      }
      const cleanConfirm = toLatinDigits(confirmPin).trim();
      if (cleanPin !== cleanConfirm) {
        setAuthError('الرمز السري وتأكيده غير متطابقين.');
        return;
      }
    }

    setSubmitting(true);
    setAuthError('');
    setAuthMessage('');

    try {
      const workerBase = (await resolveAuthWorkerUrl(fb.db)) || DEFAULT_AUTH_WORKER_URL;
      const endpoint = mode === 'signup' ? '/signup-phone' : '/signin-phone';
      const payload =
        mode === 'signup'
          ? {
              phone: cleanPhone,
              pin: cleanPin,
              confirmPin: toLatinDigits(confirmPin).trim(),
              fullName: fullName.trim(),
              city: city.trim(),
              addressLine: addressLine.trim(),
            }
          : {
              phone: cleanPhone,
              pin: cleanPin,
            };

      const res = await fetch(`${workerBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        customToken?: string;
        error?: string;
      };
      if (!res.ok || !data.customToken) {
        throw new Error(data.error || 'تعذّر إتمام عملية الدخول، تحقق من البيانات.');
      }

      await signInWithCustomToken(fb.auth, data.customToken);
      setPin('');
      setConfirmPin('');
      setAuthMessage(mode === 'signup' ? 'تم إنشاء حسابك وتسجيل الدخول بنجاح.' : 'تم تسجيل الدخول بنجاح.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذّر تسجيل الدخول.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestOtp = async () => {
    const fb = getSparkFirebase();
    if (!fb || !authUser) return;
    setOtpBusy(true);
    setOtpErr('');
    setOtpMsg('');
    setManualWaFallback(false);
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) throw new Error('انتهت الجلسة — أعد تسجيل الدخول.');
      const workerBase = (await resolveAuthWorkerUrl(fb.db)) || DEFAULT_AUTH_WORKER_URL;
      const res = await fetch(`${workerBase}/request-phone-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ phone: profile?.phone || '' }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (json.code === 'AUTO_OTP_DISABLED') {
        setManualWaFallback(true);
        setOtpMsg(json.error || 'التحقق الآلي عبر واتساب غير مفعّل حالياً — استخدم التوثيق اليدوي عبر واتساب.');
        return;
      }
      if (!res.ok) throw new Error(json.error || 'تعذّر إرسال رمز التحقق.');
      setOtpMsg('تم إرسال رمز التحقق عبر واتساب — أدخله أدناه.');
    } catch (e) {
      setOtpErr(e instanceof Error ? e.message : 'تعذّر طلب رمز التحقق.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb || !authUser) return;
    setOtpBusy(true);
    setOtpErr('');
    setOtpMsg('');
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) throw new Error('انتهت الجلسة — أعد تسجيل الدخول.');
      const workerBase = (await resolveAuthWorkerUrl(fb.db)) || DEFAULT_AUTH_WORKER_URL;
      const res = await fetch(`${workerBase}/verify-phone-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code: toLatinDigits(otpCode).trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; phoneVerified?: boolean };
      if (!res.ok || !json.phoneVerified) throw new Error(json.error || 'رمز التحقق غير صحيح.');
      setOtpMsg('تم توثيق رقم هاتفك بنجاح ✓');
      setOtpCode('');
      setOtpOpen(false);
      await loadAccountData(authUser);
    } catch (e) {
      setOtpErr(e instanceof Error ? e.message : 'تعذّر التحقق من الرمز.');
    } finally {
      setOtpBusy(false);
    }
  };

  if (!authUser) {
    return (
      <div className="mx-auto max-w-md space-y-5 px-4 py-6 pb-24">
        <div className={`rounded-3xl border p-5 shadow-sm space-y-4 ${T.card}`}>
          <div className="text-center space-y-1">
            <h1 className="text-lg font-black text-t-ink">حسابي في يمن سيلو</h1>
            <p className="text-xs text-t-muted">
              سجّل الدخول برقم الهاتف والرمز السري (PIN) لمتابعة طلباتك ومحفظتك.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-t-surface p-1">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setAuthError('');
              }}
              className={`rounded-xl py-2 text-xs font-black transition ${
                mode === 'signin' ? T.brandBtn : 'text-t-ink-soft hover:text-t-ink'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setAuthError('');
              }}
              className={`rounded-xl py-2 text-xs font-black transition ${
                mode === 'signup' ? T.brandBtn : 'text-t-ink-soft hover:text-t-ink'
              }`}
            >
              حساب جديد
            </button>
          </div>

          {authError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              {authError}
            </div>
          )}
          {authMessage && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              {authMessage}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-bold text-t-ink-soft">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="مثال: محمد علي سالم"
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${T.input}`}
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-t-ink-soft">رقم الهاتف *</label>
              <input
                type="tel"
                dir="ltr"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="77xxxxxxx أو 96777xxxxxxx"
                className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${T.input}`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-t-ink-soft">
                الرمز السري (4 أرقام PIN) *
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                dir="ltr"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••"
                className={`w-full rounded-xl border px-3 py-2.5 text-sm tracking-widest outline-none ${T.input}`}
              />
            </div>

            {mode === 'signup' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-bold text-t-ink-soft">
                    تأكيد الرمز السري (PIN) *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    dir="ltr"
                    required
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    placeholder="••••"
                    className={`w-full rounded-xl border px-3 py-2.5 text-sm tracking-widest outline-none ${T.input}`}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-t-ink-soft">المدينة (اختياري)</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="تعز، صنعاء، عدن..."
                      className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${T.input}`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-t-ink-soft">العنوان (اختياري)</label>
                    <input
                      type="text"
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                      placeholder="الحي / الشارع"
                      className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none ${T.input}`}
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-black shadow-sm disabled:opacity-60 ${T.brandBtn}`}
            >
              {mode === 'signin' ? (
                <LogIn className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>
                {submitting
                  ? 'جارٍ التحقق...'
                  : mode === 'signin'
                    ? 'تسجيل الدخول'
                    : 'إنشاء الحساب والدخول'}
              </span>
            </button>
          </form>

          <div className="border-t border-t-border pt-3">
            <button
              type="button"
              onClick={onOpenRolePortal}
              className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold border-t-border text-t-ink hover:bg-t-surface`}
            >
              <ShieldCheck className="h-4 w-4 text-t-brand-ink" />
              <span>بوابة الموظفين والأدوار</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const showStaffShortcut = profile ? isStaffRole(profile.role, profile.roles) : false;

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 pb-24">
      <div className={`rounded-3xl border p-5 shadow-sm ${T.card}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-lg font-black text-t-ink">
              {profile?.fullName || 'حسابي'}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-t-ink-soft">
              {profile?.phone && (
                <span className="inline-flex items-center gap-1" dir="ltr">
                  <Phone className="h-3.5 w-3.5" />
                  {profile.phone}
                </span>
              )}
              {profile?.phoneVerified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  موثّق
                </span>
              )}
              {profile?.city && <span>· {profile.city}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAccountData(authUser)}
              disabled={loadingData}
              className="inline-flex items-center gap-1 rounded-xl border border-t-border px-3 py-1.5 text-xs font-bold text-t-ink hover:bg-t-surface"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              تحديث
            </button>
            <button
              type="button"
              onClick={() => void signOutSparkStaff()}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              خروج
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-t-border bg-t-surface p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-t-muted">رصيد المحفظة</div>
            <div dir="ltr" className="mt-1 text-2xl font-black text-t-ink">
              {walletBalanceSar === null ? '—' : `${formatSar(walletBalanceSar)} SAR`}
            </div>
          </div>
          <Wallet className="h-8 w-8 text-t-brand-ink opacity-80" />
        </div>

        {profile && !profile.phoneVerified && (
          <div className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs space-y-2.5 dark:border-amber-800 dark:bg-amber-950/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-amber-900 dark:text-amber-200">
                رقم هاتفك غير موثّق — وثّقه لتفعيل الدفع من المحفظة.
              </span>
              <button
                type="button"
                onClick={() => setOtpOpen((v) => !v)}
                className="rounded-xl bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white"
              >
                {otpOpen ? 'إخفاء' : 'توثيق الهاتف'}
              </button>
            </div>
            {otpOpen && (
              <div className="space-y-2 border-t border-amber-200 pt-2.5 dark:border-amber-800">
                {otpErr && <div className="font-bold text-rose-700">{otpErr}</div>}
                {otpMsg && <div className="font-bold text-emerald-800 dark:text-emerald-300">{otpMsg}</div>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={otpBusy}
                    onClick={() => void handleRequestOtp()}
                    className="rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:bg-slate-900 dark:text-amber-200"
                  >
                    إرسال رمز OTP
                  </button>
                  <a
                    href={`https://wa.me/${CUSTOMER_OFFICIAL_CONTACT.primaryWhatsappDigits}?text=${encodeURIComponent(`توثيق رقم الهاتف: ${profile.phone}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-black text-white"
                  >
                    توثيق عبر واتساب
                  </a>
                </div>
                {!manualWaFallback && (
                  <form onSubmit={handleVerifyOtp} className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      dir="ltr"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="رمز التحقق"
                      className={`flex-1 rounded-xl border px-3 py-1.5 text-xs ${T.input}`}
                    />
                    <button
                      type="submit"
                      disabled={otpBusy || otpCode.trim().length < 4}
                      className="rounded-xl bg-violet-700 px-4 py-1.5 text-[11px] font-black text-white disabled:opacity-50"
                    >
                      تحقق
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {showStaffShortcut && (
          <button
            type="button"
            onClick={onOpenRolePortal}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-violet-300 bg-violet-50 px-4 py-2.5 text-xs font-black text-violet-800 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-200"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>بوابة الموظفين والأدوار</span>
          </button>
        )}
      </div>

      {dataError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          {dataError}
        </div>
      )}

      {/* Wallet Transactions */}
      <section className={`rounded-2xl border p-4 space-y-3 ${T.card}`}>
        <h2 className="flex items-center gap-2 text-sm font-black text-t-ink">
          <ArrowLeftRight className="h-4 w-4 text-t-brand-ink" />
          حركات المحفظة
        </h2>
        {walletTxs.length === 0 ? (
          <p className="text-xs text-t-muted">لا توجد حركات محفظة مسجلة حالياً.</p>
        ) : (
          <div className="divide-y divide-t-border">
            {walletTxs.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-bold text-t-ink">
                    {tx.note || WALLET_TX_TYPE_LABELS_AR[tx.type] || 'حركة محفظة'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-t-muted">
                    {formatCustomerDateAr(tx.createdAt)}
                  </div>
                </div>
                <span
                  dir="ltr"
                  className={`shrink-0 font-black ${
                    tx.amountSar >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {tx.amountSar >= 0 ? '+' : ''}
                  {formatSar(tx.amountSar)} SAR
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Wallet Requests */}
      {walletRequests.length > 0 && (
        <section className={`rounded-2xl border p-4 space-y-3 ${T.card}`}>
          <h2 className="flex items-center gap-2 text-sm font-black text-t-ink">
            <Wallet className="h-4 w-4 text-t-brand-ink" />
            طلبات السحب
          </h2>
          <div className="divide-y divide-t-border">
            {walletRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div>
                  <div dir="ltr" className="font-black text-t-ink">
                    {formatSar(req.amountSar)} SAR
                  </div>
                  <div className="mt-0.5 text-[11px] text-t-muted">
                    {formatCustomerDateAr(req.createdAt)}
                  </div>
                </div>
                <span className="rounded-lg bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-ink-soft">
                  {WALLET_REQUEST_STATUS_LABELS_AR[req.status] || req.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Support Requests */}
      <section className={`rounded-2xl border p-4 space-y-3 ${T.card}`}>
        <h2 className="flex items-center gap-2 text-sm font-black text-t-ink">
          <Headphones className="h-4 w-4 text-t-brand-ink" />
          تذاكر الدعم الفني
        </h2>
        {supportTickets.length === 0 ? (
          <p className="text-xs text-t-muted">لا توجد تذاكر دعم مفتوحة حالياً.</p>
        ) : (
          <div className="divide-y divide-t-border">
            {supportTickets.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-bold text-t-ink">{t.subject}</div>
                  <div className="mt-0.5 text-[11px] text-t-muted">
                    {formatCustomerDateAr(t.createdAt)}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-ink-soft">
                  {SUPPORT_STATUS_LABELS_AR[t.status] || t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <button
        type="button"
        onClick={onOpenRolePortal}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-t-border bg-t-card px-4 py-3 text-xs font-bold text-t-ink hover:bg-t-surface"
      >
        <ShieldCheck className="h-4 w-4 text-t-brand-ink" />
        <span>بوابة الموظفين والأدوار</span>
      </button>
    </div>
  );
};
