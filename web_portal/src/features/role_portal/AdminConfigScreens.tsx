import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Save, CheckCircle2, RefreshCw } from 'lucide-react';
import { getCurrentFirebaseIdToken, getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  resolveAuthWorkerUrl,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

export const CurrencyRatesAdminScreen: React.FC = () => {
  const [northRate, setNorthRate] = useState('140');
  const [southRate, setSouthRate] = useState('413');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;
    getDoc(doc(fb.db, 'app_config', 'currency_rates'))
      .then((snap) => {
        const d = snap.data() as Record<string, unknown> | undefined;
        if (!d) return;
        if (d.northRate) setNorthRate(String(d.northRate));
        if (d.southRate) setSouthRate(String(d.southRate));
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const idToken = await getCurrentFirebaseIdToken();
      if (!idToken) throw new Error('يلزم تسجيل الدخول بحساب الإدارة');
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/admin/update-currency-rates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          northRate: Number(northRate),
          southRate: Number(southRate),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setMsg('تم تحديث أسعار الصرف عبر auth_worker وتسجيل الحدث في security_logs.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر حفظ أسعار الصرف');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div>
        <h1 className="text-lg font-black">أسعار الصرف الديناميكية</h1>
        <p className="text-xs text-slate-500">تُحفظ في <code className="font-mono">app_config/currency_rates</code> وتُسجّل في <code className="font-mono">security_logs</code>.</p>
      </div>
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-2.5 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5 text-xs text-emerald-700">{msg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1 text-xs font-bold">
          <span>سعر الشمال (مقابل 1 ر.س)</span>
          <input type="number" step="0.01" value={northRate} onChange={(e) => setNorthRate(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </label>
        <label className="space-y-1 text-xs font-bold">
          <span>سعر الجنوب (مقابل 1 ر.س)</span>
          <input type="number" step="0.01" value={southRate} onChange={(e) => setSouthRate(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </label>
      </div>
      <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 text-white px-4 py-2 text-xs font-black disabled:opacity-50">
        <Save className="h-4 w-4" />
        {saving ? 'جارٍ الحفظ...' : 'حفظ الأسعار'}
      </button>
    </form>
  );
};

const LIMIT_FIELDS: Array<{ key: string; label: string; def: number }> = [
  { key: 'guestMaxChecksPer24h', label: 'فحص الضيف / 24 ساعة', def: 3 },
  { key: 'guestMaxItems', label: 'أقصى قطع للضيف', def: 10 },
  { key: 'guestMaxTotalSar', label: 'أقصى مبلغ للضيف (SAR)', def: 300 },
  { key: 'newCustomerMaxChecksPerDay', label: 'فحص العميل الجديد / يوم', def: 3 },
  { key: 'newCustomerMaxItems', label: 'أقصى قطع للعميل الجديد', def: 10 },
  { key: 'newCustomerMaxTotalSar', label: 'أقصى مبلغ للعميل الجديد (SAR)', def: 300 },
  { key: 'activeCustomerMaxChecksPerDay', label: 'فحص العميل النشط / يوم', def: 10 },
  { key: 'activeCustomerMaxItems', label: 'أقصى قطع للعميل النشط', def: 25 },
  { key: 'activeCustomerMaxTotalSar', label: 'أقصى مبلغ للعميل النشط (SAR)', def: 1000 },
  { key: 'vipScannerThresholdSar', label: 'عتبة فتح ماسح VIP (SAR)', def: 500 },
  { key: 'goldenTrialHours', label: 'مدة التجربة الذهبية (ساعة)', def: 48 },
  { key: 'goldenTrialMaxUses', label: 'استخدامات التجربة الذهبية', def: 3 },
  { key: 'walletAutoRefundHours', label: 'الاسترداد التلقائي للمحفظة (ساعة)', def: 48 },
  { key: 'walletMinUseSar', label: 'الحد الأدنى للمحفظة (SAR)', def: 0 },
];

export const SystemLimitsAdminScreen: React.FC = () => {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, String(f.def)])),
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;
    getDoc(doc(fb.db, 'app_config', 'system_limits'))
      .then((snap) => {
        const d = snap.data() as Record<string, unknown> | undefined;
        if (!d) return;
        setValues((prev) => {
          const next = { ...prev };
          for (const f of LIMIT_FIELDS) {
            if (d[f.key] !== undefined && d[f.key] !== null) next[f.key] = String(d[f.key]);
          }
          return next;
        });
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      for (const f of LIMIT_FIELDS) payload[f.key] = Number(values[f.key] ?? f.def);
      await setDoc(doc(fb.db, 'app_config', 'system_limits'), payload, { merge: true });
      setMsg('تم حفظ حدود النظام في app_config/system_limits.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر الحفظ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div>
        <h1 className="text-lg font-black">حدود النظام</h1>
        <p className="text-xs text-slate-500">إعدادات <code className="font-mono">app_config/system_limits</code>.</p>
      </div>
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-2.5 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5 text-xs text-emerald-700">{msg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {LIMIT_FIELDS.map((f) => (
          <label key={f.key} className="space-y-1 text-xs font-bold">
            <span>{f.label}</span>
            <input
              type="number"
              step="any"
              value={values[f.key] ?? ''}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
          </label>
        ))}
      </div>
      <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 text-white px-4 py-2 text-xs font-black disabled:opacity-50">
        <Save className="h-4 w-4" />
        {saving ? 'جارٍ الحفظ...' : 'حفظ الحدود'}
      </button>
    </form>
  );
};

export const PhoneVerificationAdminScreen: React.FC<{ profile: VerifiedStaffProfile }> = ({ profile }) => {
  const [rows, setRows] = useState<Array<{ uid: string; name: string; phone: string; verifyCode: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(collection(fb.db, 'users'), where('phoneVerified', '==', false), limit(50)),
      );
      setRows(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            uid: d.id,
            name: String(data.displayName ?? data.name ?? d.id),
            phone: String(data.phone ?? data.phoneNormalized ?? ''),
            verifyCode: String(data.verifyCode ?? ''),
          };
        }),
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر تحميل قائمة التوثيق');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const approvePhone = async (uid: string, name: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'users', uid), {
        phoneVerified: true,
        phoneVerifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(fb.db, {
        type: 'admin_manual_phone_verify',
        actorUid: profile.uid,
        uid,
      });
      setRows((prev) => prev.filter((r) => r.uid !== uid));
      setMsg(`تم توثيق رقم هاتف ${name}.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر التوثيق (تحقق من صلاحية الإدارة)');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-black">توثيق أرقام الهواتف</h1>
          <p className="text-xs text-slate-500">حسابات غير موثّقة (<code className="font-mono">phoneVerified == false</code>).</p>
        </div>
        <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
          <RefreshCw className="h-3.5 w-3.5" />
          تحديث
        </button>
      </div>
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-2.5 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5 text-xs text-emerald-700">{msg}</div>}
      {loading ? (
        <div className="p-6 text-center text-xs text-slate-500">جارٍ التحميل...</div>
      ) : rows.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
          لا توجد حسابات بانتظار التوثيق.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((r) => (
            <div key={r.uid} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-2">
              <div className="space-y-0.5 text-xs">
                <div className="font-black">{r.name}</div>
                <div className="text-slate-500">{r.phone || 'بدون رقم'}</div>
                <div className="text-[11px]">
                  رمز التوثيق: <b className="font-mono">{r.verifyCode || '—'}</b>
                </div>
              </div>
              {profile.isAdmin && (
                <button type="button" onClick={() => approvePhone(r.uid, r.name)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  توثيق
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};


export const DriverFeesSettingsScreen: React.FC = () => {
  const [baseDeliveryFeeLocal, setBaseDeliveryFeeLocal] = useState('1000');
  const [freeOwnBikeLocal, setFreeOwnBikeLocal] = useState('1000');
  const [freeCompanyBikeLocal, setFreeCompanyBikeLocal] = useState('0');
  const [maxCsDeliveryIncreaseYer, setMaxCsDeliveryIncreaseYer] = useState('3000');
  const [freeDeliveryThresholdSar, setFreeDeliveryThresholdSar] = useState('300');
  const [enableFreeDeliveryThreshold, setEnableFreeDeliveryThreshold] = useState(true);
  const [delayMinutes, setDelayMinutes] = useState('60');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;
    void (async () => {
      try {
        const [drvSnap, npsSnap] = await Promise.all([
          getDoc(doc(fb.db, 'app_config', 'driver_settings')),
          getDoc(doc(fb.db, 'app_config', 'nps_settings')),
        ]);
        const fees = (drvSnap.data()?.deliveryFees ?? {}) as Record<string, unknown>;
        if (fees.baseDeliveryFeeLocal != null) setBaseDeliveryFeeLocal(String(fees.baseDeliveryFeeLocal));
        if (fees.freeOwnBikeLocal != null) setFreeOwnBikeLocal(String(fees.freeOwnBikeLocal));
        if (fees.freeCompanyBikeLocal != null) setFreeCompanyBikeLocal(String(fees.freeCompanyBikeLocal));
        if (fees.maxCsDeliveryIncreaseYer != null) setMaxCsDeliveryIncreaseYer(String(fees.maxCsDeliveryIncreaseYer));
        if (fees.freeDeliveryThresholdSar != null) setFreeDeliveryThresholdSar(String(fees.freeDeliveryThresholdSar));
        setEnableFreeDeliveryThreshold(fees.enableFreeDeliveryThreshold !== false);
        if (npsSnap.data()?.delayMinutes != null) setDelayMinutes(String(npsSnap.data()?.delayMinutes));
      } catch {
        // Keep defaults
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    setSaving(true);
    setMsg('');
    setErr('');
    try {
      await Promise.all([
        setDoc(
          doc(fb.db, 'app_config', 'driver_settings'),
          {
            deliveryFees: {
              baseDeliveryFeeLocal: Number(baseDeliveryFeeLocal) || 1000,
              freeOwnBikeLocal: Number(freeOwnBikeLocal) || 1000,
              freeCompanyBikeLocal: Number(freeCompanyBikeLocal) || 0,
              maxCsDeliveryIncreaseYer: Number(maxCsDeliveryIncreaseYer) || 3000,
              freeDeliveryThresholdSar: Number(freeDeliveryThresholdSar) || 300,
              enableFreeDeliveryThreshold,
            },
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
        setDoc(
          doc(fb.db, 'app_config', 'nps_settings'),
          {
            delayMinutes: Math.max(0, Number(delayMinutes) || 60),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      ]);
      setMsg('تم حفظ سياسة التوصيل ومهلة تقييم NPS بنجاح.');
    } catch (e2) {
      setErr(String((e2 as Error)?.message || 'تعذّر الحفظ'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4 max-w-2xl">
      <div>
        <h1 className="text-lg font-black">سياسة التوصيل وNPS (الإدارة العليا)</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          سياسة موحّدة بالريال اليمني للشمال والجنوب — التوصيل المجاني التلقائي لا يشمل مكاتب الشحن (gov_office).
        </p>
      </div>
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-700">{msg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs">
        <label className="space-y-1 font-bold">
          <span>رسوم التوصيل الأساسية الموحدة (ر.ي)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={baseDeliveryFeeLocal} onChange={(e) => setBaseDeliveryFeeLocal(e.target.value)} />
        </label>
        <label className="space-y-1 font-bold">
          <span>أجر المندوب للمجاني — دراجة خاصة (ر.ي)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={freeOwnBikeLocal} onChange={(e) => setFreeOwnBikeLocal(e.target.value)} />
        </label>
        <label className="space-y-1 font-bold">
          <span>أجر المندوب للمجاني — دراجة الشركة (ر.ي)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={freeCompanyBikeLocal} onChange={(e) => setFreeCompanyBikeLocal(e.target.value)} />
        </label>
        <label className="space-y-1 font-bold">
          <span>الحد الأقصى لزيادة خدمة العملاء (ر.ي)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={maxCsDeliveryIncreaseYer} onChange={(e) => setMaxCsDeliveryIncreaseYer(e.target.value)} />
        </label>
        <label className="space-y-1 font-bold">
          <span>حد التوصيل المجاني التلقائي (ر.س)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={freeDeliveryThresholdSar} onChange={(e) => setFreeDeliveryThresholdSar(e.target.value)} />
        </label>
        <label className="space-y-1 font-bold">
          <span>مهلة ظهور تقييم NPS بعد التسليم (دقيقة)</span>
          <input type="number" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" value={delayMinutes} onChange={(e) => setDelayMinutes(e.target.value)} />
        </label>
        <label className="sm:col-span-2 flex items-center gap-2 font-bold pt-1">
          <input type="checkbox" checked={enableFreeDeliveryThreshold} onChange={(e) => setEnableFreeDeliveryThreshold(e.target.checked)} />
          تفعيل التوصيل المجاني التلقائي لـ local وgov_courier فقط
        </label>
      </div>
      <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-700 text-white px-5 py-2 text-xs font-black disabled:opacity-60">
        <Save className="h-4 w-4" />
        {saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
      </button>
    </form>
  );
};
