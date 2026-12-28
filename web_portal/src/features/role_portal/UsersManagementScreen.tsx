import React, { useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Search,
  KeyRound,
  Copy,
  MessageCircle,
  UserCheck,
  UserX,
  Crown,
  DollarSign,
  Sliders,
  Bell,
  PhoneCall,
} from 'lucide-react';
import {
  getCurrentFirebaseIdToken,
  getSparkFirebase,
} from '../v3/firebaseSparkClient';
import { buildWhatsappChatUrl } from '../v3/whatsappTemplates';
import { normalizeYemenPhoneDigits } from '../historical_orders/historicalOrderUtils';
import {
  formatNumber,
  formatTimestampAr,
  phoneSearchCandidates,
  resolveAuthWorkerUrl,
  writeSecurityLog,
  type RolePortalScreenKey,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface UserRow {
  uid: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  email: string;
  role: string;
  roles: string[];
  bikeOwnership: 'own' | 'company' | '';
  bikePlateNumber: string;
  customerTier: string;
  isScannerUnlocked: boolean;
  totalPurchasedSar: number;
  phoneVerified: boolean;
  verifyCode: string;
  isActive: boolean;
  delegateBadgeApprovedBy: string;
  createdAt?: unknown;
}

interface UsersManagementScreenProps {
  profile: VerifiedStaffProfile;
  onNavigate?: (screen: RolePortalScreenKey) => void;
}

function mapUserDoc(uid: string, d: Record<string, unknown>): UserRow {
  return {
    uid,
    name: String(d.displayName ?? d.name ?? 'بدون اسم'),
    phone: String(d.phone ?? d.phoneNormalized ?? ''),
    phoneNormalized: String(d.phoneNormalized ?? ''),
    email: String(d.email ?? ''),
    role: String(d.role ?? 'customer'),
    roles: Array.isArray(d.roles) ? d.roles.map((r) => String(r).toLowerCase()) : [],
    bikeOwnership:
      d.bikeOwnership === 'own' || d.bikeOwnership === 'company'
        ? d.bikeOwnership
        : '',
    bikePlateNumber: String(d.bikePlateNumber ?? ''),
    customerTier: String(d.customerTier ?? 'regular'),
    isScannerUnlocked: d.isScannerUnlocked === true,
    totalPurchasedSar: Number(d.totalPurchasedSar ?? 0),
    phoneVerified: d.phoneVerified === true,
    verifyCode: String(d.verifyCode ?? ''),
    isActive: d.isActive !== false,
    delegateBadgeApprovedBy: String(d.delegateBadgeApprovedBy ?? ''),
    createdAt: d.createdAt,
  };
}

export const UsersManagementScreen: React.FC<UsersManagementScreenProps> = ({
  profile,
  onNavigate,
}) => {
  const [searchText, setSearchText] = useState('');
  const [searchMode, setSearchMode] = useState<'phone' | 'name' | 'orderNo'>('phone');
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [tempPins, setTempPins] = useState<Record<string, { pin: string; phone: string; expiresInSec: number }>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [bikeFilter, setBikeFilter] = useState<'all' | 'own' | 'company' | 'unset'>('all');
  const [plateDrafts, setPlateDrafts] = useState<Record<string, string>>({});

  const canSeeVerifyCode = profile.isAdmin || profile.isCs;

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const qText = searchText.trim();
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const found = new Map<string, UserRow>();

      if (!qText) {
        const snap = await getDocs(query(collection(fb.db, 'users'), limit(30)));
        snap.docs.forEach((d) => found.set(d.id, mapUserDoc(d.id, d.data() as Record<string, unknown>)));
      } else if (searchMode === 'phone') {
        const candidates = phoneSearchCandidates(qText);
        for (const cand of candidates.slice(0, 4)) {
          const snap = await getDocs(
            query(
              collection(fb.db, 'users'),
              where('phoneNormalized', '==', cand),
              limit(15),
            ),
          );
          snap.docs.forEach((d) => found.set(d.id, mapUserDoc(d.id, d.data() as Record<string, unknown>)));
        }
      } else if (searchMode === 'orderNo') {
        const orderSnap = await getDocs(
          query(
            collection(fb.db, 'orders'),
            where('orderNo', '==', qText.toUpperCase()),
            limit(5),
          ),
        );
        const uids = Array.from(
          new Set(
            orderSnap.docs
              .map((d) => String((d.data() as Record<string, unknown>).userId ?? '').trim())
              .filter((u) => u && !u.startsWith('external_')),
          ),
        );
        for (const uid of uids) {
          const uSnap = await getDoc(doc(fb.db, 'users', uid));
          if (uSnap.exists()) {
            found.set(uSnap.id, mapUserDoc(uSnap.id, uSnap.data() as Record<string, unknown>));
          }
        }
      } else {
        // Bounded fetch + client-side name filter to stay Spark-friendly
        const snap = await getDocs(query(collection(fb.db, 'users'), limit(50)));
        const needle = qText.toLowerCase();
        snap.docs.forEach((d) => {
          const mapped = mapUserDoc(d.id, d.data() as Record<string, unknown>);
          if (
            mapped.name.toLowerCase().includes(needle) ||
            mapped.email.toLowerCase().includes(needle) ||
            mapped.phone.includes(qText)
          ) {
            found.set(d.id, mapped);
          }
        });
      }

      setRows(Array.from(found.values()));
      if (found.size === 0) setMessage('لم يتم العثور على مستخدمين مطابقين.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنفيذ البحث');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPin = async (row: UserRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyUid(row.uid);
    setError('');
    setMessage('');
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) throw new Error('يلزم تسجيل الدخول بحساب موظف موثق');
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/admin/create-temp-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          targetUid: row.uid,
          phone: row.phoneNormalized || row.phone,
        }),
      });
      const json = (await res.json()) as { tempPin?: string; phone?: string; expiresInSec?: number; error?: string };
      if (!res.ok || !json.tempPin) {
        throw new Error(json.error || `فشل إصدار PIN مؤقت (HTTP ${res.status})`);
      }
      setTempPins((prev) => ({
        ...prev,
        [row.uid]: {
          pin: json.tempPin as string,
          phone: String(json.phone ?? row.phone),
          expiresInSec: Number(json.expiresInSec ?? 1800),
        },
      }));
      setMessage(`تم إصدار PIN مؤقت للمستخدم ${row.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إصدار PIN مؤقت');
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleActive = async (row: UserRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const nextActive = !row.isActive;
    setBusyUid(row.uid);
    setError('');
    try {
      await updateDoc(doc(fb.db, 'users', row.uid), {
        isActive: nextActive,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'admin_toggle_user_active',
        actorUid: profile.uid,
        uid: row.uid,
        details: { isActive: nextActive },
      });
      setRows((prev) =>
        prev.map((r) => (r.uid === row.uid ? { ...r, isActive: nextActive } : r)),
      );
      setMessage(nextActive ? `تم تفعيل حساب ${row.name}` : `تم تعطيل حساب ${row.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب');
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggleVip = async (row: UserRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const isCurrentlyVip = row.customerTier === 'vip_delegate' || row.isScannerUnlocked;
    const nextTier = isCurrentlyVip ? 'regular' : 'vip_delegate';
    const nextScanner = !isCurrentlyVip;
    const approvedBy = nextScanner ? profile.uid : '';
    setBusyUid(row.uid);
    setError('');
    try {
      await updateDoc(doc(fb.db, 'users', row.uid), {
        customerTier: nextTier,
        isScannerUnlocked: nextScanner,
        delegateBadgeApprovedBy: approvedBy,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'admin_toggle_vip_delegate',
        actorUid: profile.uid,
        uid: row.uid,
        details: { customerTier: nextTier, isScannerUnlocked: nextScanner },
      });
      setRows((prev) =>
        prev.map((r) =>
          r.uid === row.uid
            ? {
                ...r,
                customerTier: nextTier,
                isScannerUnlocked: nextScanner,
                delegateBadgeApprovedBy: approvedBy,
              }
            : r,
        ),
      );
      setMessage(
        nextScanner
          ? `تم اعتماد ${row.name} كمندوب VIP`
          : `تم إلغاء اعتماد VIP عن ${row.name}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة VIP');
    } finally {
      setBusyUid(null);
    }
  };

  const handleUpdateBikeOwnership = async (
    row: UserRow,
    nextVal: 'own' | 'company' | '',
  ) => {
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyUid(row.uid);
    setError('');
    setMessage('');
    try {
      const firestoreVal = nextVal === 'own' || nextVal === 'company' ? nextVal : null;
      await updateDoc(doc(fb.db, 'users', row.uid), {
        bikeOwnership: firestoreVal,
        bikeOwnershipUpdatedAt: serverTimestamp(),
        bikeOwnershipUpdatedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'bike_ownership_updated',
        actorUid: profile.uid,
        uid: row.uid,
        details: {
          previousValue: row.bikeOwnership || null,
          bikeOwnership: firestoreVal,
          role: row.role,
        },
      });
      setRows((prev) =>
        prev.map((r) => (r.uid === row.uid ? { ...r, bikeOwnership: nextVal } : r)),
      );
      setMessage(
        nextVal === 'own'
          ? `تم ضبط ملكية دراجة ${row.name}: دراجة خاصة بالمندوب.`
          : nextVal === 'company'
            ? `تم ضبط ملكية دراجة ${row.name}: دراجة تابعة للشركة.`
            : `تم مسح ملكية دراجة ${row.name}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث ملكية الدراجة');
    } finally {
      setBusyUid(null);
    }
  };

  const handleUpdateBikePlate = async (row: UserRow) => {
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    const nextPlate = (plateDrafts[row.uid] ?? row.bikePlateNumber).trim();
    setBusyUid(row.uid);
    setError('');
    setMessage('');
    try {
      await updateDoc(doc(fb.db, 'users', row.uid), {
        bikePlateNumber: nextPlate,
        bikePlateNumberUpdatedAt: serverTimestamp(),
        bikePlateNumberUpdatedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'bike_plate_updated',
        actorUid: profile.uid,
        uid: row.uid,
        details: {
          previousValue: row.bikePlateNumber || null,
          bikePlateNumber: nextPlate || null,
          role: row.role,
        },
      });
      setRows((prev) =>
        prev.map((r) => (r.uid === row.uid ? { ...r, bikePlateNumber: nextPlate } : r)),
      );
      setMessage(
        nextPlate
          ? `تم تحديث رقم لوحة دراجة ${row.name}: ${nextPlate}.`
          : `تم مسح رقم لوحة دراجة ${row.name}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث رقم لوحة الدراجة');
    } finally {
      setBusyUid(null);
    }
  };

  const isCourierOrDriver = (r: UserRow) =>
    r.role === 'courier' ||
    r.role === 'driver' ||
    r.roles.includes('courier') ||
    r.roles.includes('driver');

  const visibleRows = rows.filter((r) => {
    if (bikeFilter === 'all') return true;
    if (!isCourierOrDriver(r)) return false;
    if (bikeFilter === 'unset') return !r.bikeOwnership;
    return r.bikeOwnership === bikeFilter;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">إدارة المستخدمين</h1>
          <p className="text-xs text-slate-500">
            بحث بـ <code className="font-mono">phoneNormalized</code> أو الاسم أو <code className="font-mono">orderNo</code>.
          </p>
        </div>

        {onNavigate && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('currencyRates')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <DollarSign className="h-3.5 w-3.5" />
              أسعار الصرف
            </button>
            <button
              type="button"
              onClick={() => onNavigate('systemLimits')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Sliders className="h-3.5 w-3.5" />
              حدود النظام
            </button>
            <button
              type="button"
              onClick={() => onNavigate('notificationSettings')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="h-3.5 w-3.5" />
              الإشعارات
            </button>
            <button
              type="button"
              onClick={() => onNavigate('phoneVerification')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              توثيق الهواتف
            </button>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSearch}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap gap-2"
      >
        <select
          value={searchMode}
          onChange={(e) => setSearchMode(e.target.value as 'phone' | 'name' | 'orderNo')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-bold"
        >
          <option value="phone">رقم الجوال</option>
          <option value="name">الاسم / البريد</option>
          <option value="orderNo">رقم الطلب (orderNo)</option>
        </select>
        <input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="أدخل نص البحث أو اتركه فارغاً لآخر 30 مستخدماً"
          className="flex-1 min-w-[200px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
        />
        <select
          value={bikeFilter}
          onChange={(e) => setBikeFilter(e.target.value as 'all' | 'own' | 'company' | 'unset')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold"
          title="تصفية ملكية الدراجة للمندوبين"
        >
          <option value="all">كل المستخدمين</option>
          <option value="own">مندوب: دراجة خاصة</option>
          <option value="company">مندوب: دراجة شركة</option>
          <option value="unset">مندوب: غير محددة</option>
        </select>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
        >
          <Search className="h-4 w-4" />
          {loading ? 'جارٍ البحث...' : 'بحث'}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {visibleRows.map((row) => {
          const pinInfo = tempPins[row.uid];
          const isRider = isCourierOrDriver(row);
          const isVip = row.customerTier === 'vip_delegate' || row.isScannerUnlocked;
          const waPhone = normalizeYemenPhoneDigits(pinInfo?.phone || row.phone);
          return (
            <div
              key={row.uid}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black">{row.name}</span>
                    <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold">
                      {row.role}
                    </span>
                    {!row.isActive && (
                      <span className="rounded-md bg-rose-100 text-rose-800 px-1.5 py-0.5 text-[10px] font-bold">
                        معطّل
                      </span>
                    )}
                    {isVip && (
                      <span className="rounded-md bg-amber-100 text-amber-900 px-1.5 py-0.5 text-[10px] font-bold">
                        VIP
                      </span>
                    )}
                    {isRider && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                          row.bikeOwnership === 'company'
                            ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200'
                            : row.bikeOwnership === 'own'
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {row.bikeOwnership === 'company'
                          ? 'دراجة تابعة للشركة'
                          : row.bikeOwnership === 'own'
                            ? 'دراجة خاصة بالمندوب'
                            : 'ملكية الدراجة غير محددة'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {row.phone || 'بدون جوال'} · {row.email || 'بدون بريد'}
                  </div>
                </div>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  {formatNumber(row.totalPurchasedSar)} SAR
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/40 rounded-xl p-2.5">
                <div>الفئة: <b>{row.customerTier}</b></div>
                <div>الماسح: <b>{row.isScannerUnlocked ? 'مفتوح' : 'مغلق'}</b></div>
                <div>الهاتف موثّق: <b>{row.phoneVerified ? 'نعم' : 'لا'}</b></div>
                <div>الانضمام: <b>{formatTimestampAr(row.createdAt)}</b></div>
                {canSeeVerifyCode && (
                  <div className="col-span-2">
                    رمز التوثيق (<code className="font-mono">verifyCode</code>):{' '}
                    <b className="font-mono">{row.verifyCode || '—'}</b>
                  </div>
                )}
                {isRider && profile.isAdmin && (
                  <div className="col-span-2 flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-700 mt-1">
                    <span className="font-bold">ملكية الدراجة:</span>
                    <select
                      value={row.bikeOwnership}
                      disabled={busyUid === row.uid}
                      onChange={(e) =>
                        void handleUpdateBikeOwnership(
                          row,
                          e.target.value as 'own' | 'company' | '',
                        )
                      }
                      className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-bold"
                    >
                      <option value="">غير محددة</option>
                      <option value="own">دراجة خاصة بالمندوب (own)</option>
                      <option value="company">دراجة تابعة للشركة (company)</option>
                    </select>
                    <span className="font-bold mr-2">رقم اللوحة:</span>
                    <input
                      type="text"
                      value={plateDrafts[row.uid] ?? row.bikePlateNumber}
                      disabled={busyUid === row.uid}
                      onChange={(e) =>
                        setPlateDrafts((prev) => ({ ...prev, [row.uid]: e.target.value }))
                      }
                      placeholder="مثال: 12345 أ ب"
                      className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono w-32"
                    />
                    <button
                      type="button"
                      disabled={busyUid === row.uid}
                      onClick={() => void handleUpdateBikePlate(row)}
                      className="rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
                    >
                      حفظ اللوحة
                    </button>
                  </div>
                )}
              </div>

              {pinInfo && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      PIN مؤقت: <span className="font-mono text-base font-black tracking-widest">{pinInfo.pin}</span>
                    </span>
                    <span className="text-[10px] text-amber-700">
                      صالح {Math.round(pinInfo.expiresInSec / 60)} دقيقة
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(pinInfo.pin)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400 px-2.5 py-1 text-[11px] font-bold"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      نسخ الرمز
                    </button>
                    {waPhone && (
                      <a
                        href={buildWhatsappChatUrl(
                          waPhone,
                          `مرحباً ${row.name}،\nتم إصدار رمز دخول مؤقت (PIN) لحسابك في يمن سيلو:\n${pinInfo.pin}\nيرجى تغييره فور تسجيل الدخول.`,
                        )}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        إرسال واتساب
                      </a>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyUid === row.uid}
                  onClick={() => handleResetPin(row)}
                  className="inline-flex items-center gap-1 rounded-xl bg-violet-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  إعادة تعيين PIN
                </button>
                {profile.isAdmin && (
                  <>
                    <button
                      type="button"
                      disabled={busyUid === row.uid}
                      onClick={() => handleToggleActive(row)}
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold border disabled:opacity-50 ${
                        row.isActive
                          ? 'border-rose-300 text-rose-700 hover:bg-rose-50'
                          : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      {row.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                      {row.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                    </button>
                    <button
                      type="button"
                      disabled={busyUid === row.uid}
                      onClick={() => handleToggleVip(row)}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-300 text-amber-800 dark:text-amber-200 px-3 py-1.5 text-xs font-bold hover:bg-amber-50 dark:hover:bg-amber-950/30 disabled:opacity-50"
                    >
                      <Crown className="h-3.5 w-3.5" />
                      {isVip ? 'إلغاء مندوب VIP' : 'اعتماد مندوب VIP'}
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
};
