import React, { useCallback, useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Pencil, Plus, RefreshCw, Tag, Trash2, X } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import type { V3VirtualCoupon } from '../v3/smartSplitterEngine';
import {
  deleteVirtualCouponV3,
  fetchVirtualCouponsBounded,
  saveVirtualCouponV3,
} from '../v3/v3FirestoreSync';
import { formatTimestampAr, writeSecurityLog, type VerifiedStaffProfile } from './rolePortalUtils';

interface AccountCouponRow {
  id: string;
  accountCode: string;
  accountEmail: string;
  couponCode: string;
  discountPercent: number;
  minSpendSar: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  notes: string;
  updatedAt?: unknown;
}

interface Props {
  profile: VerifiedStaffProfile;
}

export const CouponerWorkspaceScreen: React.FC<Props> = ({ profile }) => {
  const [tab, setTab] = useState<'virtual' | 'accounts'>('virtual');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [virtuals, setVirtuals] = useState<V3VirtualCoupon[]>([]);
  const [editingVirtual, setEditingVirtual] = useState<V3VirtualCoupon | null>(null);
  const [vCode, setVCode] = useState('');
  const [vAlias, setVAlias] = useState('');
  const [vRate, setVRate] = useState('20');
  const [vMin, setVMin] = useState('0');
  const [vCap, setVCap] = useState('150');
  const [vPrio, setVPrio] = useState('1');
  const [vActive, setVActive] = useState(true);

  const [accounts, setAccounts] = useState<AccountCouponRow[]>([]);
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [aAccountCode, setAAccountCode] = useState('');
  const [aEmail, setAEmail] = useState('');
  const [aCoupon, setACoupon] = useState('');
  const [aDiscount, setADiscount] = useState('20');
  const [aMin, setAMin] = useState('0');
  const [aMaxUses, setAMaxUses] = useState('1');
  const [aNotes, setANotes] = useState('');
  const [aActive, setAActive] = useState(true);

  const loadVirtuals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchVirtualCouponsBounded();
      setVirtuals(list);
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل الكوبونات الافتراضية'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    setLoading(true);
    setError('');
    try {
      const snap = await getDocs(
        query(collection(ctx.db, 'shein_account_coupons'), orderBy('updatedAt', 'desc'), limit(40)),
      );
      setAccounts(
        snap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            accountCode: String(x.accountCode || x.accountAlias || d.id),
            accountEmail: String(x.accountEmail || ''),
            couponCode: String(x.couponCode || x.code || ''),
            discountPercent: Number(x.discountPercent ?? x.discountRate ?? 0),
            minSpendSar: Number(x.minSpendSar ?? 0),
            maxUses: Number(x.maxUses ?? 1),
            usedCount: Number(x.usedCount ?? 0),
            active: x.active !== false,
            notes: String(x.notes || ''),
            updatedAt: x.updatedAt,
          };
        }),
      );
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل كوبونات حسابات شي إن'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'virtual') void loadVirtuals();
    else void loadAccounts();
  }, [tab, loadVirtuals, loadAccounts]);

  const resetVirtualForm = () => {
    setEditingVirtual(null);
    setVCode('');
    setVAlias('');
    setVRate('20');
    setVMin('0');
    setVCap('150');
    setVPrio('1');
    setVActive(true);
  };

  const handleSaveVirtual = async (e: React.FormEvent) => {
    e.preventDefault();
    const ctx = getSparkFirebase();
    if (!ctx) return;
    const code = vCode.trim().toUpperCase();
    if (!code) {
      setError('أدخل رمز الكوبون أولاً');
      return;
    }
    const rateNum = Number(vRate);
    const rateNormalized = rateNum > 1 ? rateNum / 100 : rateNum;
    const payload: V3VirtualCoupon = {
      id: editingVirtual?.id || `vc_${code.replace(/[^A-Z0-9_-]/g, '')}_${Date.now().toString(36)}`,
      code,
      accountAlias: vAlias.trim() || code,
      discountRate: Math.max(0, Math.min(0.95, Number.isFinite(rateNormalized) ? rateNormalized : 0)),
      minSpendSar: Math.max(0, Number(vMin) || 0),
      maxDiscountCapSar: Math.max(0, Number(vCap) || 0),
      priority: Math.max(1, Number(vPrio) || 1),
      isActive: vActive,
    };
    setError('');
    setMsg('');
    try {
      await saveVirtualCouponV3(payload);
      await writeSecurityLog(ctx.db, {
        type: 'coupon_updated',
        actorUid: profile.uid,
        details: { couponId: payload.id, code: payload.code, active: payload.isActive },
      });
      setMsg('تم حفظ الكوبون الافتراضي بنجاح');
      resetVirtualForm();
      await loadVirtuals();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حفظ الكوبون'));
    }
  };

  const handleDeleteVirtual = async (id: string) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    try {
      await deleteVirtualCouponV3(id);
      await writeSecurityLog(ctx.db, {
        type: 'coupon_updated',
        actorUid: profile.uid,
        details: { couponId: id, action: 'delete' },
      });
      setMsg('تم حذف الكوبون');
      await loadVirtuals();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حذف الكوبون'));
    }
  };

  const resetAccForm = () => {
    setEditingAccId(null);
    setAAccountCode('');
    setAEmail('');
    setACoupon('');
    setADiscount('20');
    setAMin('0');
    setAMaxUses('1');
    setANotes('');
    setAActive(true);
  };

  const handleSaveAccountCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const ctx = getSparkFirebase();
    if (!ctx) return;
    const accountCode = aAccountCode.trim();
    const couponCode = aCoupon.trim().toUpperCase();
    if (!accountCode || !couponCode) {
      setError('أدخل رمز الحساب ورمز الكوبون');
      return;
    }
    setError('');
    setMsg('');
    try {
      const data = {
        accountCode,
        accountEmail: aEmail.trim(),
        couponCode,
        discountPercent: Math.max(0, Math.min(95, Number(aDiscount) || 0)),
        minSpendSar: Math.max(0, Number(aMin) || 0),
        maxUses: Math.max(1, Math.floor(Number(aMaxUses) || 1)),
        active: aActive,
        notes: aNotes.trim(),
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      };
      if (editingAccId) {
        await updateDoc(doc(ctx.db, 'shein_account_coupons', editingAccId), data);
      } else {
        await addDoc(collection(ctx.db, 'shein_account_coupons'), {
          ...data,
          usedCount: 0,
          createdAt: serverTimestamp(),
        });
      }
      await writeSecurityLog(ctx.db, {
        type: 'account_coupon_updated',
        actorUid: profile.uid,
        details: { accountCode, couponCode, active: aActive },
      });
      setMsg('تم حفظ كوبون حساب شي إن');
      resetAccForm();
      await loadAccounts();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حفظ كوبون الحساب'));
    }
  };

  const handleToggleAccountActive = async (row: AccountCouponRow) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    try {
      await updateDoc(doc(ctx.db, 'shein_account_coupons', row.id), {
        active: !row.active,
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await loadAccounts();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحديث الحالة'));
    }
  };

  const handleDeleteAccount = async (id: string) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    try {
      await deleteDoc(doc(ctx.db, 'shein_account_coupons', id));
      setMsg('تم حذف سجل الحساب');
      await loadAccounts();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر حذف السجل'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Tag className="h-5 w-5 text-fuchsia-600" />
            إدارة الكوبونات (موظف الكوبونات)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            مساحة معزولة لإدارة كوبونات التقسيم الافتراضية وكوبونات حسابات شي إن فقط.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (tab === 'virtual' ? void loadVirtuals() : void loadAccounts())}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('virtual')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'virtual'
              ? 'bg-fuchsia-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          الكوبونات الافتراضية ({virtuals.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('accounts')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'accounts'
              ? 'bg-fuchsia-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          كوبونات حسابات شي إن ({accounts.length})
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-4 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-200">
          {msg}
        </div>
      )}

      {tab === 'virtual' ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={handleSaveVirtual}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">{editingVirtual ? 'تعديل كوبون' : 'إضافة كوبون افتراضي'}</h2>
              {editingVirtual && (
                <button type="button" onClick={resetVirtualForm} className="text-slate-400 hover:text-slate-600">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رمز الكوبون (مثال: SAVE20)"
              value={vCode}
              onChange={(e) => setVCode(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="اسم الحساب / الوصف المختصر"
              value={vAlias}
              onChange={(e) => setVAlias(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-bold space-y-1">
                <span>نسبة الخصم %</span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  step="0.5"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  value={vRate}
                  onChange={(e) => setVRate(e.target.value)}
                />
              </label>
              <label className="text-[11px] font-bold space-y-1">
                <span>الأولوية</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  value={vPrio}
                  onChange={(e) => setVPrio(e.target.value)}
                />
              </label>
              <label className="text-[11px] font-bold space-y-1">
                <span>الحد الأدنى (ر.س)</span>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  value={vMin}
                  onChange={(e) => setVMin(e.target.value)}
                />
              </label>
              <label className="text-[11px] font-bold space-y-1">
                <span>سقف الخصم (ر.س)</span>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  value={vCap}
                  onChange={(e) => setVCap(e.target.value)}
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={vActive} onChange={(e) => setVActive(e.target.checked)} />
              مفعّل للمقسّم
            </label>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-fuchsia-700 text-white py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              {editingVirtual ? 'حفظ التعديلات' : 'إضافة الكوبون'}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-3">الكوبون</th>
                    <th className="p-3">الحساب</th>
                    <th className="p-3">الخصم</th>
                    <th className="p-3">الحد/السقف</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {virtuals.map((c) => (
                    <tr key={c.id}>
                      <td className="p-3 font-black font-mono">{c.code}</td>
                      <td className="p-3">{c.accountAlias}</td>
                      <td className="p-3 font-bold">{Math.round((c.discountRate > 1 ? c.discountRate : c.discountRate * 100) * 10) / 10}%</td>
                      <td className="p-3">{c.minSpendSar} / {c.maxDiscountCapSar} ر.س</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${c.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                          {c.isActive ? 'نشط' : 'معطّل'}
                        </span>
                      </td>
                      <td className="p-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingVirtual(c);
                            setVCode(c.code);
                            setVAlias(c.accountAlias);
                            setVRate(String(c.discountRate > 1 ? c.discountRate : Math.round(c.discountRate * 1000) / 10));
                            setVMin(String(c.minSpendSar));
                            setVCap(String(c.maxDiscountCapSar));
                            setVPrio(String(c.priority));
                            setVActive(c.isActive);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteVirtual(c.id)}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {virtuals.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد كوبونات افتراضية حالياً</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={handleSaveAccountCoupon}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black">{editingAccId ? 'تعديل حساب وكوبون' : 'إضافة كوبون حساب شي إن'}</h2>
              {editingAccId && (
                <button type="button" onClick={resetAccForm} className="text-slate-400 hover:text-slate-600">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رمز الحساب (مثال: ACC-01)"
              value={aAccountCode}
              onChange={(e) => setAAccountCode(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="بريد الحساب (اختياري)"
              value={aEmail}
              onChange={(e) => setAEmail(e.target.value)}
            />
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="رمز الكوبون"
              value={aCoupon}
              onChange={(e) => setACoupon(e.target.value)}
            />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] font-bold space-y-1">
                <span>خصم %</span>
                <input
                  type="number"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  value={aDiscount}
                  onChange={(e) => setADiscount(e.target.value)}
                />
              </label>
              <label className="text-[11px] font-bold space-y-1">
                <span>أدنى ر.س</span>
                <input
                  type="number"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  value={aMin}
                  onChange={(e) => setAMin(e.target.value)}
                />
              </label>
              <label className="text-[11px] font-bold space-y-1">
                <span>الاستخدامات</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
                  value={aMaxUses}
                  onChange={(e) => setAMaxUses(e.target.value)}
                />
              </label>
            </div>
            <input
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              placeholder="ملاحظات"
              value={aNotes}
              onChange={(e) => setANotes(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={aActive} onChange={(e) => setAActive(e.target.checked)} />
              مفعّل
            </label>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-fuchsia-700 text-white py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              {editingAccId ? 'حفظ التعديل' : 'حفظ الحساب'}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="p-3">الحساب</th>
                    <th className="p-3">الكوبون</th>
                    <th className="p-3">الخصم</th>
                    <th className="p-3">الاستخدام</th>
                    <th className="p-3">آخر تحديث</th>
                    <th className="p-3">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {accounts.map((row) => (
                    <tr key={row.id}>
                      <td className="p-3 font-bold">
                        <div>{row.accountCode}</div>
                        {row.accountEmail && <div className="text-[10px] text-slate-400">{row.accountEmail}</div>}
                      </td>
                      <td className="p-3 font-mono font-bold">{row.couponCode}</td>
                      <td className="p-3">{row.discountPercent}%</td>
                      <td className="p-3">{row.usedCount} / {row.maxUses}</td>
                      <td className="p-3 text-[11px] text-slate-500">{formatTimestampAr(row.updatedAt)}</td>
                      <td className="p-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleAccountActive(row)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold ${row.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}
                        >
                          {row.active ? 'نشط' : 'تفعيل'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAccId(row.id);
                            setAAccountCode(row.accountCode);
                            setAEmail(row.accountEmail);
                            setACoupon(row.couponCode);
                            setADiscount(String(row.discountPercent));
                            setAMin(String(row.minSpendSar));
                            setAMaxUses(String(row.maxUses));
                            setANotes(row.notes);
                            setAActive(row.active);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAccount(row.id)}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {accounts.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد كوبونات حسابات حالياً</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
