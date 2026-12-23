import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { ShieldAlert, Lock, LogOut, ArrowRight } from 'lucide-react';
import {
  getSparkFirebase,
  signInSparkStaff,
  signOutSparkStaff,
  subscribeSparkAuth,
} from '../v3/firebaseSparkClient';
import {
  resolveStaffProfile,
  type PortalKey,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface RoleProtectedRouteProps {
  allowedPortals?: PortalKey[];
  onExit: () => void;
  children: (profile: VerifiedStaffProfile, onSignOut: () => Promise<void>) => React.ReactNode;
}

export const RoleProtectedRoute: React.FC<RoleProtectedRouteProps> = ({
  allowedPortals,
  onExit,
  children,
}) => {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<VerifiedStaffProfile | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const fb = getSparkFirebase();

  useEffect(() => {
    if (!fb) {
      setLoading(false);
      return;
    }
    const unsub = subscribeSparkAuth(async (authUser) => {
      if (!authUser) {
        setProfile(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const snap = await getDoc(doc(fb.db, 'users', authUser.uid));
        const resolved = resolveStaffProfile(
          authUser.uid,
          authUser.email ?? '',
          snap.exists() ? (snap.data() as Record<string, unknown>) : null,
        );
        setProfile(resolved);
      } catch (e) {
        setProfile(null);
        setError(e instanceof Error ? e.message : 'تعذر التحقق من صلاحية الحساب');
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [fb]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSigningIn(true);
    setError('');
    try {
      await signInSparkStaff(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدخول');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutSparkStaff();
    setProfile(null);
  };

  if (!fb) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div className="max-w-md w-full rounded-2xl border border-amber-300 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
          <ShieldAlert className="h-10 w-10 text-amber-600 mx-auto" />
          <h2 className="text-base font-black text-slate-900 dark:text-white">
            إعدادات Firebase غير مهيأة
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            اضبط إعدادات Firebase Web SDK من شاشة عمليات V3.1 ثم أعد الدخول لبوابة الأدوار.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-4 py-2 text-xs font-bold text-white"
          >
            <ArrowRight className="h-4 w-4" />
            العودة
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div className="text-sm font-bold text-slate-600 dark:text-slate-300">
          جارٍ التحقق من الصلاحيات من Firestore...
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <form
          onSubmit={handleLogin}
          className="max-w-sm w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-violet-700" />
              <h2 className="text-base font-black">دخول بوابة الأدوار</h2>
            </div>
            <button
              type="button"
              onClick={onExit}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-bold"
            >
              رجوع
            </button>
          </div>
          <p className="text-xs text-slate-500">
            يُتحقق من دورك مباشرة من وثيقة <code className="font-mono">users/{'{uid}'}</code> في Firestore.
          </p>
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-2.5 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="البريد الإلكتروني للموظف"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={signingIn}
            className="w-full rounded-xl bg-violet-700 hover:bg-violet-800 disabled:opacity-50 py-2.5 text-sm font-black text-white"
          >
            {signingIn ? 'جارٍ التحقق...' : 'دخول آمن'}
          </button>
        </form>
      </div>
    );
  }

  const hasPortal =
    profile.isActive &&
    profile.allowedPortals.length > 0 &&
    (!allowedPortals ||
      profile.isAdmin ||
      allowedPortals.some((p) => profile.allowedPortals.includes(p)));

  if (!hasPortal) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div className="max-w-md w-full rounded-2xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
          <ShieldAlert className="h-10 w-10 text-rose-600 mx-auto" />
          <h2 className="text-base font-black text-slate-900 dark:text-white">
            غير مصرح بالدخول
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            حسابك ({profile.email || profile.uid}) لا يملك صلاحية الوصول إلى هذه البوابة
            {!profile.isActive ? ' (الحساب معطّل).' : ` (الدور: ${profile.role}).`}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onExit}
              className="rounded-xl bg-slate-800 text-white px-4 py-2 text-xs font-bold"
            >
              العودة للمتجر
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
            >
              <LogOut className="h-3.5 w-3.5" />
              خروج
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children(profile, handleSignOut)}</>;
};
