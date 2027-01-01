import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { ArrowRight, RefreshCw, MessageCircle, Receipt, Eye } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { normalizeYemenPhoneDigits } from '../historical_orders/historicalOrderUtils';

interface DebtRow {
  id: string;
  orderNo: string;
  userId: string;
  customerName: string;
  customerPhone: string;
  currency: string;
  exchangeRate: number;
  totalLocal: number;
  paidTotalLocal: number;
  remainingLocal: number;
  paymentPlan: string;
  isHistorical: boolean;
  previousOrderRef: string;
  lastPaymentDate: string;
}

interface CustomerDebtsScreenProps {
  onBack: () => void;
  onOpenOrder?: (orderId: string) => void;
}

type TabFilter = 'all' | 'deferred' | 'historical' | 'both';

export const CustomerDebtsScreen: React.FC<CustomerDebtsScreenProps> = ({ onBack, onOpenOrder }) => {
  const [rows, setRows] = useState<DebtRow[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<TabFilter>('all');

  const fetchPage = async (reset: boolean) => {
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) {
      setError('يرجى تسجيل الدخول في بوابة العمليات V3.1 أولاً.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const q = !reset && lastDoc
        ? query(
            collection(fb.db, 'orders'),
            where('remainingLocal', '>', 0.5),
            orderBy('remainingLocal', 'desc'),
            startAfter(lastDoc),
            limit(50)
          )
        : query(
            collection(fb.db, 'orders'),
            where('remainingLocal', '>', 0.5),
            orderBy('remainingLocal', 'desc'),
            limit(50)
          );
      const snap = await getDocs(q);
      const mapped: DebtRow[] = snap.docs.map((d) => {
        const m = d.data();
        const ts = m.payment?.confirmedAt || m.payment?.submittedAt;
        const lastPaymentDate = ts && typeof ts.toDate === 'function'
          ? ts.toDate().toISOString().slice(0, 10)
          : '—';
        return {
          id: d.id,
          orderNo: String(m.orderNo || d.id),
          userId: String(m.userId || ''),
          customerName: String(m.customerName || m.address?.receiverName || 'عميل'),
          customerPhone: String(m.customerPhone || m.address?.phone || ''),
          currency: String(m.currency || 'north'),
          exchangeRate: Number(m.exchangeRate || 1),
          totalLocal: Number(m.totalLocal || 0),
          paidTotalLocal: Number(m.paidTotalLocal || 0),
          remainingLocal: Number(m.remainingLocal || 0),
          paymentPlan: String(m.paymentPlan || 'full'),
          isHistorical: m.isHistorical === true,
          previousOrderRef: String(m.previousOrderRef || ''),
          lastPaymentDate,
        };
      });
      setRows((prev) => (reset ? mapped : [...prev, ...mapped]));
      setLastDoc(snap.docs.length ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === 50);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const isDef = r.paymentPlan === 'half_deferred';
      if (tab === 'deferred' && !isDef) return false;
      if (tab === 'historical' && !r.isHistorical) return false;
      if (tab === 'both' && !(isDef && r.isHistorical)) return false;
      if (!q) return true;
      return (
        r.customerName.toLowerCase().includes(q) ||
        r.customerPhone.toLowerCase().includes(q) ||
        r.orderNo.toLowerCase().includes(q) ||
        r.previousOrderRef.toLowerCase().includes(q)
      );
    });
  }, [rows, search, tab]);

  const totalRemainingSar = useMemo(
    () =>
      filtered.reduce(
        (sum, r) => sum + (r.exchangeRate > 0 ? r.remainingLocal / r.exchangeRate : r.remainingLocal),
        0
      ),
    [filtered]
  );

  const handleRecordReceipt = async (row: DebtRow) => {
    const raw = window.prompt(`أدخل مبلغ الدفعة للطلب ${row.orderNo} (${row.currency}):`, String(row.remainingLocal));
    const amount = Number(raw || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) return;

    const orderRef = doc(fb.db, 'orders', row.id);
    const receiptRef = doc(collection(orderRef, 'receipts'));
    const counterRef = doc(fb.db, 'counters', 'receipts');
    try {
      await runTransaction(fb.db, async (tx) => {
        const cSnap = await tx.get(counterRef);
        const oSnap = await tx.get(orderRef);
        if (!oSnap.exists()) throw new Error('الطلب غير موجود');
        const data = oSnap.data() || {};
        const orderUserId = String(data.userId ?? row.userId ?? '').trim();
        const isExternal = !orderUserId || orderUserId.startsWith('external_');
        const userRef = !isExternal ? doc(fb.db, 'users', orderUserId) : null;
        const userSnap = userRef ? await tx.get(userRef) : null;

        const nextNo = Number(cSnap.data()?.value ?? 0) + 1;
        const receiptNo = `RCP-${String(nextNo).padStart(4, '0')}`;
        const paidNow = Math.round((Number(data.paidTotalLocal || 0) + amount) * 100) / 100;
        const total = Number(data.totalLocal || row.totalLocal);
        const totalSar = Number(data.totalSar || 0);
        const upfrontDueLocal = Number(data.upfrontDueLocal || 0);
        const exchangeRate = Number(data.exchangeRate || row.exchangeRate || 1);
        const safeRate = exchangeRate > 0 ? exchangeRate : 1;
        const remainingRaw = total - paidNow;
        const remaining = Math.max(0, Math.round(remainingRaw * 100) / 100);
        const payment = { ...(typeof data.payment === 'object' && data.payment ? data.payment : {}) } as Record<string, unknown>;
        if (remainingRaw < 0) {
          payment.creditLocal = Math.round(((Number(payment.creditLocal || 0)) - remainingRaw) * 100) / 100;
        }
        const currentStatus = String(data.status || '');
        const meetsUpfrontOrFull = remaining <= 0.5 || upfrontDueLocal <= 0 || paidNow >= upfrontDueLocal - 0.5;
        const shouldCreditUserStats =
          !isExternal &&
          userRef !== null &&
          Boolean(userSnap?.exists()) &&
          remaining <= 0.5 &&
          totalSar > 0 &&
          data.totalPurchasedCounted !== true;

        tx.set(counterRef, { value: nextNo }, { merge: true });
        tx.set(receiptRef, {
          receiptNo,
          orderId: row.id,
          orderNo: row.orderNo,
          customerId: orderUserId,
          status: 'approved',
          source: 'admin',
          currency: String(data.currency || row.currency || 'north'),
          amountLocal: amount,
          amountSar: amount / safeRate,
          refNo: receiptNo,
          senderName: row.customerName,
          note: 'دفعة من شاشة ذمم العملاء',
          proofUrl: '',
          remainingAfterLocal: remaining,
          reviewedAt: serverTimestamp(),
          reviewedBy: fb.auth.currentUser?.email || fb.auth.currentUser?.uid || 'admin',
          createdAt: serverTimestamp(),
        });
        const orderUpdate: Record<string, unknown> = {
          paidTotalLocal: paidNow,
          remainingLocal: remaining,
          payment,
          updatedAt: serverTimestamp(),
        };
        if (meetsUpfrontOrFull && (currentStatus === 'unpaid' || currentStatus === 'verifying')) {
          orderUpdate.status = 'processing';
          if (!data.confirmedAt) {
            orderUpdate.confirmedAt = serverTimestamp();
            orderUpdate.canCancelUntil = Timestamp.fromDate(
              new Date(Date.now() + 24 * 60 * 60 * 1000),
            );
          }
        }
        if (shouldCreditUserStats) {
          orderUpdate.totalPurchasedCounted = true;
        }
        tx.update(orderRef, orderUpdate);
        if (shouldCreditUserStats && userRef) {
          tx.update(userRef, {
            hasPaidOrder: true,
            totalPurchasedSar: increment(totalSar),
            updatedAt: serverTimestamp(),
          });
        }
      });
      await fetchPage(true);
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onBack} className="rounded-xl border border-slate-300 dark:border-slate-700 p-2">
              <ArrowRight className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-lg font-black">ذمم العملاء</h1>
              <p className="text-xs text-slate-500">إجمالي الذمم المعروضة ({filtered.length}): {totalRemainingSar.toFixed(2)} SAR</p>
            </div>
          </div>
          <button type="button" onClick={() => fetchPage(true)} disabled={loading} className="rounded-xl border border-slate-300 dark:border-slate-700 p-2">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الجوال أو رقم الطلب…"
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          />
          <div className="flex gap-1.5">
            {([
              ['all', 'الكل'],
              ['deferred', 'آجل'],
              ['historical', 'تاريخي'],
              ['both', 'كلاهما'],
            ] as [TabFilter, string][]).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-xl px-3 py-2 text-xs font-bold border ${
                  tab === k
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="rounded-xl bg-rose-50 text-rose-700 p-3 text-xs font-bold">{error}</div>}

        <div className="space-y-2.5">
          {filtered.map((r) => {
            const waDigits = normalizeYemenPhoneDigits(r.customerPhone);
            const waMsg = encodeURIComponent(
              `مرحباً ${r.customerName}، تذكير ودي من يمن سيلو بالمتبقي للطلب ${r.orderNo}: ${r.remainingLocal.toFixed(2)} ${r.currency}.`
            );
            return (
              <div key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-black text-sm">{r.customerName} · {r.orderNo}</div>
                  {r.isHistorical && (
                    <span className="rounded-lg bg-amber-100 text-amber-900 px-2 py-0.5 text-[11px] font-bold">
                      طلب سابق {r.previousOrderRef ? `· ${r.previousOrderRef}` : ''}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {r.customerPhone} · الخطة: {r.paymentPlan} · آخر دفعة: {r.lastPaymentDate}
                </p>
                <p className="text-xs font-bold">
                  الإجمالي: {r.totalLocal.toFixed(2)} {r.currency} · المدفوع: {r.paidTotalLocal.toFixed(2)} · المتبقي: {r.remainingLocal.toFixed(2)} {r.currency}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={() => handleRecordReceipt(r)} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">
                    <Receipt className="h-3.5 w-3.5" /> تسجيل دفعة
                  </button>
                  {onOpenOrder && (
                    <button type="button" onClick={() => onOpenOrder(r.id)} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
                      <Eye className="h-3.5 w-3.5" /> عرض الطلب
                    </button>
                  )}
                  {waDigits && (
                    <a
                      href={`https://wa.me/${waDigits}?text=${waMsg}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-600 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> تذكير واتساب
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {hasMore && !loading && (
          <button type="button" onClick={() => fetchPage(false)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-xs font-bold">
            تحميل 50 طلباً إضافياً
          </button>
        )}
      </div>
    </div>
  );
};
