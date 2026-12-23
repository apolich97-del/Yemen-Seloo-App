import React, { useCallback, useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Lock,
  Unlock,
  RefreshCw,
  MessageSquare,
  History,
  PhoneCall,
  UserPlus,
} from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  DEFAULT_RATES,
  normalizeYemenPhoneDigits,
  type HistoricalCurrency,
} from '../historical_orders/historicalOrderUtils';
import {
  formatNumber,
  formatTimestampAr,
  type RolePortalScreenKey,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface PricingRequestRow {
  id: string;
  customerId: string;
  customerName: string;
  status: string;
  claimedByUid: string;
  claimedByName: string;
  itemsCount: number;
  note: string;
  createdAt?: unknown;
}

interface CsWorkspaceScreenProps {
  profile: VerifiedStaffProfile;
  onNavigate: (screen: RolePortalScreenKey) => void;
}

export const CsWorkspaceScreen: React.FC<CsWorkspaceScreenProps> = ({
  profile,
  onNavigate,
}) => {
  const [tab, setTab] = useState<'pricing' | 'external'>('pricing');
  const [pricingRows, setPricingRows] = useState<PricingRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // External Order Form state
  const [extName, setExtName] = useState('');
  const [extPhone, setExtPhone] = useState('');
  const [extCity, setExtCity] = useState('تعز');
  const [extAddress, setExtAddress] = useState('');
  const [extItemTitle, setExtItemTitle] = useState('');
  const [extTotalSar, setExtTotalSar] = useState('');
  const [extPaidLocal, setExtPaidLocal] = useState('0');
  const [extCurrency, setExtCurrency] = useState<HistoricalCurrency>('sar');
  const [extNote, setExtNote] = useState('');
  const [savingExt, setSavingExt] = useState(false);

  const loadPricing = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(fb.db, 'pricing_requests'),
            where('status', 'in', ['pending_review', 'in_review']),
            orderBy('createdAt', 'desc'),
            limit(50),
          ),
        );
      } catch {
        snap = await getDocs(
          query(
            collection(fb.db, 'pricing_requests'),
            where('status', 'in', ['pending_review', 'in_review']),
            limit(50),
          ),
        );
      }
      setPricingRows(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            customerId: String(m.customerId ?? ''),
            customerName: String(m.customerName ?? 'عميل'),
            status: String(m.status ?? 'pending_review'),
            claimedByUid: String(m.claimedByUid ?? ''),
            claimedByName: String(m.claimedByName ?? ''),
            itemsCount: Array.isArray(m.items) ? m.items.length : Number(m.itemsCount ?? 0),
            note: String(m.note ?? ''),
            createdAt: m.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل طابور التسعير');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPricing();
  }, [loadPricing]);

  const claimRequest = async (reqId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      const ref = doc(fb.db, 'pricing_requests', reqId);
      await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('الطلب غير موجود');
        const data = snap.data() as Record<string, unknown>;
        const curUid = String(data.claimedByUid ?? '').trim();
        const status = String(data.status ?? '');
        if (status !== 'pending_review' && status !== 'in_review') {
          throw new Error('حالة الطلب لم تعد متاحة للمراجعة');
        }
        if (curUid && curUid !== profile.uid) {
          throw new Error(`الطلب مقفول بالفعل لدى ${String(data.claimedByName ?? 'موظف آخر')}`);
        }
        tx.update(ref, {
          status: 'in_review',
          claimedByUid: profile.uid,
          claimedByName: profile.displayName || profile.email || 'موظف',
          updatedAt: serverTimestamp(),
        });
      });
      setPricingRows((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: 'in_review',
                claimedByUid: profile.uid,
                claimedByName: profile.displayName || profile.email || 'موظف',
              }
            : r,
        ),
      );
      setMsg('تم قفل طلب التسعير باسمك.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر قفل الطلب');
    } finally {
      setBusyId(null);
    }
  };

  const releaseRequest = async (reqId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'pricing_requests', reqId), {
        status: 'pending_review',
        claimedByUid: '',
        claimedByName: '',
        updatedAt: serverTimestamp(),
      });
      setPricingRows((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? { ...r, status: 'pending_review', claimedByUid: '', claimedByName: '' }
            : r,
        ),
      );
      setMsg('تم فك القفل وإعادة الطلب إلى الانتظار.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر فك القفل');
    } finally {
      setBusyId(null);
    }
  };

  const submitExternalOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    const normPhone = normalizeYemenPhoneDigits(extPhone);
    const totalSar = Number(extTotalSar) || 0;
    const paidLocal = Number(extPaidLocal) || 0;
    if (!extName.trim() || normPhone.length < 9 || totalSar <= 0) {
      setErr('أدخل اسم العميل، ورقم جوال صحيح (9 أرقام+)، وإجمالي SAR > 0.');
      return;
    }
    setSavingExt(true);
    setErr('');
    setMsg('');
    try {
      const rate = DEFAULT_RATES[extCurrency];
      const totalLocal = Math.round(totalSar * rate * 100) / 100;
      const remainingLocal = Math.max(0, Math.round((totalLocal - paidLocal) * 100) / 100);
      const orderNo = `YS-EXT-${Date.now().toString(36).toUpperCase()}`;
      await addDoc(collection(fb.db, 'orders'), {
        orderNo,
        userId: `external_${normPhone}`,
        isExternalOrder: true,
        isHistorical: false,
        skippedInDailyStats: false,
        customerName: extName.trim(),
        customerPhone: extPhone.trim(),
        customerPhoneNormalized: normPhone,
        address: {
          receiverName: extName.trim(),
          phone: extPhone.trim(),
          city: extCity.trim() || 'تعز',
          line: extAddress.trim(),
        },
        currency: extCurrency,
        exchangeRate: rate,
        subtotalSar: totalSar,
        totalSar,
        totalLocal,
        upfrontDueLocal: totalLocal,
        paidTotalLocal: paidLocal,
        remainingLocal,
        paymentPlan: paidLocal >= totalLocal ? 'full' : 'half_deferred',
        status: paidLocal > 0 ? 'verifying' : 'unpaid',
        items: [
          {
            title: extItemTitle.trim() || `طلب خارجي — ${extName.trim()}`,
            qty: 1,
            unitPriceSar: totalSar,
          },
        ],
        supportNotes: extNote.trim(),
        createdByStaffUid: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsg(`تم تسجيل الطلب الخارجي ${orderNo} بنجاح.`);
      setExtName('');
      setExtPhone('');
      setExtAddress('');
      setExtItemTitle('');
      setExtTotalSar('');
      setExtPaidLocal('0');
      setExtNote('');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'تعذر تسجيل الطلب الخارجي');
    } finally {
      setSavingExt(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">مساحة خدمة العملاء</h1>
          <p className="text-xs text-slate-500">
            تنسيق طابور التسعير، طلبات التواصل، والطلبات الخارجية والسابقة.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onNavigate('supportRequests')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            طلبات التواصل
          </button>
          <button
            type="button"
            onClick={() => onNavigate('historicalOrders')}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 px-3 py-1.5 text-xs font-bold"
          >
            <History className="h-3.5 w-3.5" />
            طلب تاريخي
          </button>
          <button
            type="button"
            onClick={() => onNavigate('phoneVerification')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            توثيق الهواتف
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('pricing')}
          className={`rounded-xl px-4 py-2 text-xs font-black ${
            tab === 'pricing'
              ? 'bg-sky-700 text-white'
              : 'border border-slate-300 dark:border-slate-700'
          }`}
        >
          طابور طلبات التسعير ({pricingRows.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('external')}
          className={`inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-black ${
            tab === 'external'
              ? 'bg-sky-700 text-white'
              : 'border border-slate-300 dark:border-slate-700'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          تسجيل طلب خارجي
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      {tab === 'pricing' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={loadPricing}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              تحديث
            </button>
          </div>
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-500">جارٍ التحميل...</div>
          ) : pricingRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              لا توجد طلبات تسعير معلقة حالياً.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pricingRows.map((r) => {
                const isMine = r.claimedByUid === profile.uid;
                const isLockedOther = Boolean(r.claimedByUid) && !isMine;
                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-black">{r.customerName}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.itemsCount} قطعة · {formatTimestampAr(r.createdAt)}
                        </div>
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          r.status === 'in_review'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {r.status === 'in_review' ? 'قيد المراجعة' : 'بانتظار المراجعة'}
                      </span>
                    </div>
                    {r.claimedByUid && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-200">
                        محجوز لدى: <b>{r.claimedByName}</b>
                      </div>
                    )}
                    {r.note && <div className="text-xs text-slate-600 dark:text-slate-300">{r.note}</div>}
                    <div className="flex gap-2 pt-1">
                      {!r.claimedByUid && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => claimRequest(r.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-700 text-white px-3 py-1.5 text-xs font-bold"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          قفل للمراجعة (in_review)
                        </button>
                      )}
                      {(isMine || (profile.isAdmin && r.claimedByUid)) && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => releaseRequest(r.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          فك القفل
                        </button>
                      )}
                      {isLockedOther && !profile.isAdmin && (
                        <span className="text-[11px] text-slate-500">محجوز لموظف آخر</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <form
          onSubmit={submitExternalOrder}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 max-w-2xl"
        >
          <h2 className="text-sm font-black">نموذج طلب خارجي (عميل بدون تطبيق)</h2>
          <p className="text-[11px] text-slate-500">
            يُربط تلقائياً بحساب العميل عند تسجيله بنفس رقم الجوال (<code className="font-mono">customerPhoneNormalized</code>).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required value={extName} onChange={(e) => setExtName(e.target.value)} placeholder="اسم العميل *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required value={extPhone} onChange={(e) => setExtPhone(e.target.value)} placeholder="رقم الجوال *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={extCity} onChange={(e) => setExtCity(e.target.value)} placeholder="المدينة" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={extAddress} onChange={(e) => setExtAddress(e.target.value)} placeholder="العنوان التفصيلي" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input value={extItemTitle} onChange={(e) => setExtItemTitle(e.target.value)} placeholder="وصف مختصر للطلب/القطعة" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm sm:col-span-2" />
            <input required type="number" step="0.01" value={extTotalSar} onChange={(e) => setExtTotalSar(e.target.value)} placeholder="الإجمالي (SAR) *" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <select value={extCurrency} onChange={(e) => setExtCurrency(e.target.value as HistoricalCurrency)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm">
              <option value="sar">ريال سعودي (SAR)</option>
              <option value="north">ريال يمني شمال (140)</option>
              <option value="south">ريال يمني جنوب (413)</option>
              <option value="usd">دولار (USD)</option>
            </select>
            <input type="number" step="0.01" value={extPaidLocal} onChange={(e) => setExtPaidLocal(e.target.value)} placeholder="المدفوع (بالعملة المختارة)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <div className="flex items-center text-xs font-bold text-slate-600 dark:text-slate-300">
              المعادل: {formatNumber((Number(extTotalSar) || 0) * DEFAULT_RATES[extCurrency])} {extCurrency.toUpperCase()}
            </div>
            <textarea value={extNote} onChange={(e) => setExtNote(e.target.value)} placeholder="ملاحظات خدمة العملاء" rows={2} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm sm:col-span-2" />
          </div>
          <button
            type="submit"
            disabled={savingExt}
            className="rounded-xl bg-sky-700 text-white px-5 py-2.5 text-xs font-black disabled:opacity-50"
          >
            {savingExt ? 'جارٍ الحفظ...' : 'تسجيل الطلب الخارجي'}
          </button>
        </form>
      )}
    </div>
  );
};
