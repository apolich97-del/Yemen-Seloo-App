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
  AlertTriangle,
  BookOpen,
  ClipboardList,
  UserPlus,
} from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  DEFAULT_RATES,
  normalizeYemenPhoneDigits,
  type HistoricalCurrency,
} from '../historical_orders/historicalOrderUtils';
import {
  TICKET_STATUS_LABELS,
  SUPPORT_CATEGORY_LABELS,
  formatNumber,
  formatTimestampAr,
  resolveAuthWorkerUrl,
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
  const [tab, setTab] = useState<'pricing' | 'support' | 'external' | 'corrections'>('pricing');
  const [correctionRows, setCorrectionRows] = useState<Array<{ id: string; orderNo: string; status: string; correctionStatus: string; items: Array<{ sku: string; title: string; qty: number; unitPriceSar: number }> }>>([]);
  const [correctionNotes, setCorrectionNotes] = useState<Record<string, string>>({});
  const [urgentFinalWarning, setUrgentFinalWarning] = useState<string>('');
  const [supportRows, setSupportRows] = useState<Array<{ id: string; customerId: string; name: string; phone: string; message: string; category: string; status: string; claimedByUid: string; claimedByName: string; updatedAt?: unknown }>>([]);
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

  const loadSupport = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(fb.db, 'support_requests'),
            where('status', 'in', ['pending', 'open', 'in_review', 'in_progress']),
            orderBy('updatedAt', 'desc'),
            limit(30),
          ),
        );
      } catch {
        snap = await getDocs(
          query(
            collection(fb.db, 'support_requests'),
            where('status', 'in', ['pending', 'open', 'in_review', 'in_progress']),
            limit(30),
          ),
        );
      }
      setSupportRows(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            customerId: String(m.customerId ?? ''),
            name: String(m.name ?? 'عميل'),
            phone: String(m.phone ?? ''),
            message: String(m.message ?? ''),
            category: String(m.category ?? 'general'),
            status: String(m.status ?? 'pending'),
            claimedByUid: String(m.claimedByUid ?? ''),
            claimedByName: String(m.claimedByName ?? ''),
            updatedAt: m.updatedAt ?? m.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل تذاكر الدعم');
    } finally {
      setLoading(false);
    }
  }, []);

  const claimSupport = async (reqId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      const ref = doc(fb.db, 'support_requests', reqId);
      await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('التذكرة غير موجودة');
        const data = snap.data() as Record<string, unknown>;
        const curUid = String(data.claimedByUid ?? '').trim();
        if (curUid) throw new Error('تم استلام التذكرة من موظف آخر');
        const prevCount = typeof data.claimCount === 'number' ? data.claimCount : 0;
        const patch: Record<string, unknown> = {
          claimedByUid: profile.uid,
          claimedByName: profile.displayName || profile.email || 'موظف',
          claimedAt: serverTimestamp(),
          claimCount: prevCount + 1,
          status: 'in_progress',
          updatedAt: serverTimestamp(),
        };
        if (!data.firstClaimedAt) patch.firstClaimedAt = serverTimestamp();
        tx.update(ref, patch);
      });
      setMsg('تم استلام تذكرة الدعم باسمك.');
      await loadSupport();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m.includes('permission-denied') ? 'تم استلام التذكرة من موظف آخر' : m);
    } finally {
      setBusyId(null);
    }
  };

  const unclaimSupport = async (reqId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      const ref = doc(fb.db, 'support_requests', reqId);
      await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('التذكرة غير موجودة');
        const data = snap.data() as Record<string, unknown>;
        const prevUnclaim = typeof data.unclaimCount === 'number' ? data.unclaimCount : 0;
        tx.update(ref, {
          claimedByUid: '',
          claimedByName: '',
          claimedAt: null,
          unclaimCount: prevUnclaim + 1,
          lastUnclaimedAt: serverTimestamp(),
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
      });
      setMsg('تم إرجاع التذكرة إلى الطابور العام.');
      await loadSupport();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إرجاع التذكرة للطابور');
    } finally {
      setBusyId(null);
    }
  };

  const updateSupportCategory = async (reqId: string, category: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'support_requests', reqId), {
        category,
        updatedAt: serverTimestamp(),
      });
      setSupportRows((prev) => prev.map((r) => (r.id === reqId ? { ...r, category } : r)));
      setMsg('تم تحديث تصنيف التذكرة.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث التصنيف');
    } finally {
      setBusyId(null);
    }
  };

  const resolveSupport = async (reqId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(reqId);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'support_requests', reqId), {
        status: 'resolved',
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMsg('تم إغلاق التذكرة بنجاح.');
      await loadSupport();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إغلاق التذكرة');
    } finally {
      setBusyId(null);
    }
  };

  const unassignViaWorker = async (collectionName: 'pricing_requests' | 'support_requests', ticketId: string) => {
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) return;
    setBusyId(ticketId);
    setErr('');
    try {
      const token = await fb.auth.currentUser.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/reassign-ticket`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: collectionName, ticketId, targetUid: '' }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر إعادة الإسناد');
      setMsg('تم فك إسناد التذكرة وإعادتها للطابور عبر الخادم.');
      if (collectionName === 'pricing_requests') await loadPricing();
      else await loadSupport();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تنفيذ العملية');
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    const fb = getSparkFirebase();
    if (!fb) return;
    void getDocs(
      query(
        collection(fb.db, 'staff_warnings'),
        where('targetUid', '==', profile.uid),
        orderBy('createdAt', 'desc'),
        limit(10),
      ),
    )
      .then((snap) => {
        const urgent = snap.docs.find((d) => {
          const data = d.data() as Record<string, unknown>;
          return (
            data.status === 'active' &&
            data.severity === 'final_warning' &&
            !data.acknowledgedAt
          );
        });
        setUrgentFinalWarning(urgent ? String(urgent.data().reason ?? '') : '');
      })
      .catch(() => {});
  }, [profile.uid]);

  const loadCorrections = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(
          collection(fb.db, 'orders'),
          where('correctionAssignedToUid', '==', profile.uid),
          where('correctionStatus', 'in', ['assigned', 'in_progress']),
          orderBy('updatedAt', 'desc'),
          limit(20),
        ),
      );
      setCorrectionRows(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          const rawItems = Array.isArray(m.items) ? m.items : [];
          return {
            id: d.id,
            orderNo: String(m.orderNo ?? d.id),
            status: String(m.status ?? ''),
            correctionStatus: String(m.correctionStatus ?? 'assigned'),
            items: rawItems.map((it) => {
              const im = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
              return {
                sku: String(im.sku ?? im.goodsSn ?? ''),
                title: String(im.title ?? im.name ?? ''),
                qty: Math.max(1, Number(im.qty ?? im.quantity ?? 1) || 1),
                unitPriceSar: Math.max(0, Number(im.unitPriceSar ?? im.sourcePrice ?? 0) || 0),
              };
            }),
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل مهام التصحيح');
    } finally {
      setLoading(false);
    }
  }, [profile.uid]);

  const submitCorrectionProposal = async (row: { id: string; items: Array<{ sku: string; title: string; qty: number; unitPriceSar: number }> }) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(row.id);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'orders', row.id), {
        proposedItems: row.items,
        correctionNote: (correctionNotes[row.id] || '').trim(),
        correctionStatus: 'submitted',
        updatedAt: serverTimestamp(),
      });
      setMsg('تم إرسال مقترح التعديل للمشرف لاعتماده خادمياً.');
      await loadCorrections();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إرسال مقترح التعديل');
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    if (tab === 'pricing') void loadPricing();
    else if (tab === 'support') void loadSupport();
    else if (tab === 'corrections') void loadCorrections();
  }, [tab, loadPricing, loadSupport, loadCorrections]);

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
          throw new Error('حالة الطلب لم تعد متاحة للاستلام');
        }
        if (curUid && curUid !== profile.uid) {
          throw new Error('تم استلام التذكرة من موظف آخر');
        }
        const prevCount = typeof data.claimCount === 'number' ? data.claimCount : 0;
        const patch: Record<string, unknown> = {
          status: 'in_review',
          claimedByUid: profile.uid,
          claimedByName: profile.displayName || profile.email || 'موظف',
          claimedAt: serverTimestamp(),
          claimCount: prevCount + 1,
          updatedAt: serverTimestamp(),
        };
        if (!data.firstClaimedAt) {
          patch.firstClaimedAt = serverTimestamp();
        }
        tx.update(ref, patch);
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
      setMsg('تم استلام طلب التسعير باسمك.');
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(m.includes('permission-denied') ? 'تم استلام التذكرة من موظف آخر' : m || 'تعذر استلام الطلب');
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
      const ref = doc(fb.db, 'pricing_requests', reqId);
      await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('الطلب غير موجود');
        const data = snap.data() as Record<string, unknown>;
        const prevUnclaim = typeof data.unclaimCount === 'number' ? data.unclaimCount : 0;
        tx.update(ref, {
          status: 'pending_review',
          claimedByUid: '',
          claimedByName: '',
          claimedAt: null,
          unclaimCount: prevUnclaim + 1,
          lastUnclaimedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      setPricingRows((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? { ...r, status: 'pending_review', claimedByUid: '', claimedByName: '' }
            : r,
        ),
      );
      setMsg('تم إرجاع للطابور وإعادة الطلب إلى الانتظار.');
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
          <button
            type="button"
            onClick={() => onNavigate('myWarnings')}
            className="inline-flex items-center gap-1 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 px-3 py-1.5 text-xs font-bold"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            إنذاراتي وتعاميمي
          </button>
          <button
            type="button"
            onClick={() => onNavigate('orderJourney')}
            className="inline-flex items-center gap-1 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50/70 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200 px-3 py-1.5 text-xs font-bold"
          >
            <ClipboardList className="h-3.5 w-3.5" />
            رحلة الطلب
          </button>
          <button
            type="button"
            onClick={() => onNavigate('staffGuides')}
            className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 px-3 py-1.5 text-xs font-bold"
          >
            <BookOpen className="h-3.5 w-3.5" />
            الدليل المصوّر
          </button>
        </div>
      </div>

      {urgentFinalWarning && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-black text-rose-800 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4" />
              تنبيه حرج: لديك إنذار نهائي بانتظار الإقرار
            </div>
            <p className="text-xs text-rose-900 dark:text-rose-100">{urgentFinalWarning}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('myWarnings')}
            className="rounded-xl bg-rose-700 text-white px-4 py-2 text-xs font-bold"
          >
            فتح والإقرار الآن
          </button>
        </div>
      )}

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
        <button
          type="button"
          onClick={() => setTab('support')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'support'
              ? 'bg-sky-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          تذاكر الدعم
        </button>
        <button
          type="button"
          onClick={() => setTab('corrections')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'corrections'
              ? 'bg-sky-700 text-white'
              : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          تصحيحات مُسندة لي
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
                        {TICKET_STATUS_LABELS[r.status] || 'بانتظار المراجعة'}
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
                          استلام الطلب
                        </button>
                      )}
                      {isMine && (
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
                      {isLockedOther && (profile.isAdmin || profile.isCsManager) && (
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void unassignViaWorker('pricing_requests', r.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-400 text-amber-800 dark:text-amber-200 px-3 py-1.5 text-xs font-bold"
                        >
                          إعادة إسناد / إرجاع إداري
                        </button>
                      )}
                      {isLockedOther && !profile.isAdmin && !profile.isCsManager && (
                        <span className="text-[11px] text-slate-500">مستلمة من موظف آخر</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'support' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void loadSupport()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              تحديث
            </button>
          </div>
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-500">جارٍ التحميل...</div>
          ) : supportRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              لا توجد تذاكر دعم مفتوحة حالياً.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {supportRows.map((s) => {
                const isMine = s.claimedByUid === profile.uid;
                const isLockedOther = Boolean(s.claimedByUid) && !isMine;
                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-black">{s.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.phone || '—'} · {formatTimestampAr(s.updatedAt)}
                        </div>
                      </div>
                      <span className="rounded-md bg-sky-100 text-sky-900 px-2 py-0.5 text-[10px] font-bold">
                        {TICKET_STATUS_LABELS[s.status] || 'بانتظار الرد'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-200">{s.message}</div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-slate-500">التصنيف:</span>
                      {isMine ? (
                        <select
                          value={s.category}
                          disabled={busyId === s.id}
                          onChange={(e) => void updateSupportCategory(s.id, e.target.value)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px] font-bold"
                        >
                          {Object.entries(SUPPORT_CATEGORY_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>{label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-bold">{SUPPORT_CATEGORY_LABELS[s.category] || 'عام'}</span>
                      )}
                    </div>
                    {s.claimedByUid && (
                      <div className="text-[11px] text-amber-800 dark:text-amber-200">
                        مستلمة لدى: <b>{s.claimedByName || 'موظف'}</b>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {!s.claimedByUid && (
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => void claimSupport(s.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-700 text-white px-3 py-1.5 text-xs font-bold"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          استلام الطلب
                        </button>
                      )}
                      {isMine && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => void resolveSupport(s.id)}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold"
                          >
                            تم الحل
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => void unclaimSupport(s.id)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            إرجاع للطابور
                          </button>
                        </>
                      )}
                      {isLockedOther && (profile.isAdmin || profile.isCsManager) && (
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => void unassignViaWorker('support_requests', s.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-amber-400 text-amber-800 dark:text-amber-200 px-3 py-1.5 text-xs font-bold"
                        >
                          إعادة إسناد / إرجاع إداري
                        </button>
                      )}
                      {isLockedOther && !profile.isAdmin && !profile.isCsManager && (
                        <span className="text-[11px] text-slate-500">مستلمة من موظف آخر</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'corrections' ? (
        <div className="space-y-3">
          {correctionRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              لا توجد طلبات مُسندة لك للتصحيح حالياً.
            </div>
          ) : (
            correctionRows.map((row) => (
              <div key={row.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black">الطلب: {row.orderNo}</span>
                  <span className="rounded bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                    {row.correctionStatus}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">عدد الأصناف الحالية: {row.items.length}</div>
                <textarea
                  rows={2}
                  value={correctionNotes[row.id] || ''}
                  onChange={(e) => setCorrectionNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                  placeholder="ملاحظة التصحيح وتفاصيل التعديل المطلوب..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={busyId === row.id}
                  onClick={() => void submitCorrectionProposal(row)}
                  className="rounded-xl bg-indigo-700 text-white px-4 py-1.5 text-xs font-bold"
                >
                  إرسال مقترح التعديل للمدير
                </button>
              </div>
            ))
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
