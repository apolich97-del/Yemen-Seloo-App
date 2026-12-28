import React, { useCallback, useEffect, useState } from 'react';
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
  where,
} from 'firebase/firestore';
import { CheckCircle2, RefreshCw, CreditCard } from 'lucide-react';
import { getCurrentFirebaseIdToken, getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  formatNumber,
  formatTimestampAr,
  isSafeProofImageUrl,
  resolveAuthWorkerUrl,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface SettlementRow {
  id: string;
  driverId: string;
  orderIds: string[];
  totalCollectedYer: number;
  netHandoverAmount?: number;
  receiptImageUrl: string;
  status: string;
  createdAt?: unknown;
}

interface PendingWaybillRow {
  id: string;
  orderNo: string;
  shippingOffice: string;
  shippingWaybill: string;
  govDropoffWaybillFeeYer: number;
  waybillProofUrl: string;
  waybillPaidFromCustody: boolean;
}

interface CashSettlementsScreenProps {
  profile: VerifiedStaffProfile;
  onOpenDebts?: () => void;
}

export const CashSettlementsScreen: React.FC<CashSettlementsScreenProps> = ({
  profile,
  onOpenDebts,
}) => {
  const [rows, setRows] = useState<SettlementRow[]>([]);
  const [pendingWaybills, setPendingWaybills] = useState<PendingWaybillRow[]>([]);
  const [wbMsg, setWbMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(fb.db, 'cash_settlements'),
            where('status', '==', 'pending'),
            orderBy('createdAt', 'desc'),
            limit(50),
          ),
        );
      } catch {
        snap = await getDocs(
          query(
            collection(fb.db, 'cash_settlements'),
            where('status', '==', 'pending'),
            limit(50),
          ),
        );
      }
      setRows(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            driverId: String(m.driverId ?? ''),
            orderIds: Array.isArray(m.orderIds) ? m.orderIds.map(String) : [],
            totalCollectedYer: Number(m.totalCollectedYer ?? 0),
            receiptImageUrl: String(m.receiptImageUrl ?? ''),
            status: String(m.status ?? 'pending'),
            createdAt: m.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل التسويات النقدية');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmSettled = async (row: SettlementRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyId(row.id);
    setErr('');
    setMsg('');
    try {
      const settlementRef = doc(fb.db, 'cash_settlements', row.id);
      const nowUtc = new Date();
      const dateKey = `${nowUtc.getUTCFullYear()}-${String(nowUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(nowUtc.getUTCDate()).padStart(2, '0')}`;
      const statsRef = doc(fb.db, 'daily_stats', dateKey);
      const STATS_CUTOFF_MS = Date.parse('2026-12-25T22:45:00.000Z');

      await runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(settlementRef);
        if (!snap.exists()) throw new Error('التسوية غير موجودة');
        const d = snap.data() as Record<string, unknown>;
        const curStatus = String(d.status ?? '');
        if (curStatus === 'settled' || curStatus === 'verified') {
          throw new Error('تم اعتماد هذه التسوية مسبقاً');
        }
        const isHistorical = d.isHistorical === true;
        const alreadyCounted = d.statsCounted === true;
        const rawCreated = d.createdAt as { toMillis?: () => number; toDate?: () => Date } | string | undefined;
        const createdMs =
          rawCreated && typeof rawCreated === 'object' && typeof rawCreated.toMillis === 'function'
            ? rawCreated.toMillis()
            : rawCreated && typeof rawCreated === 'object' && typeof rawCreated.toDate === 'function'
              ? rawCreated.toDate().getTime()
              : typeof rawCreated === 'string'
                ? Date.parse(rawCreated)
                : NaN;
        const hasExplicitFlag = Object.prototype.hasOwnProperty.call(d, 'statsCounted');
        const isLegacyPreFix = !hasExplicitFlag && (!Number.isFinite(createdMs) || createdMs < STATS_CUTOFF_MS);
        const shouldIncrementStats = !isHistorical && !alreadyCounted && !isLegacyPreFix;

        tx.update(settlementRef, {
          status: 'settled',
          statsCounted: true,
          verifiedByUid: profile.uid,
          settledByUid: profile.uid,
          settledAt: serverTimestamp(),
          verifiedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (shouldIncrementStats) {
          tx.set(
            statsRef,
            {
              date: dateKey,
              settlementsCount: increment(1),
              totalCollectedYer: increment(Number(d.totalCollectedYer ?? row.totalCollectedYer ?? 0)),
              ordersSettledCount: increment(
                Array.isArray(d.orderIds) ? d.orderIds.length : row.orderIds.length,
              ),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
        }
      });
      await writeSecurityLog(fb.db, {
        type: 'cash_settlement_settled',
        actorUid: profile.uid,
        uid: row.driverId || undefined,
        details: {
          settlementId: row.id,
          totalCollectedYer: row.totalCollectedYer,
          orderCount: row.orderIds.length,
        },
      });
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setMsg(`تم تأكيد تحصيل التسوية ${row.id} وإغلاق ذمة المندوب.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تأكيد التحصيل');
    } finally {
      setBusyId(null);
    }
  };


  const loadPendingWaybills = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    try {
      const snap = await getDocs(
        query(
          collection(fb.db, 'orders'),
          where('waybillApprovalStatus', '==', 'pending_waybill_approval'),
          limit(25),
        ),
      );
      setPendingWaybills(
        snap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            orderNo: String(x.orderNo || d.id),
            shippingOffice: String(x.shippingOffice || ''),
            shippingWaybill: String(x.shippingWaybill || ''),
            govDropoffWaybillFeeYer: Number(x.govDropoffWaybillFeeYer ?? 0),
            waybillProofUrl: String(x.waybillProofUrl || x.proofImageUrl || ''),
            waybillPaidFromCustody: x.waybillPaidFromCustody === true,
          };
        }),
      );
    } catch {
      // Ignore if index or empty
    }
  }, []);

  useEffect(() => {
    void loadPendingWaybills();
  }, [loadPendingWaybills]);

  const handleWaybillDecision = async (wb: PendingWaybillRow, action: 'approve' | 'reject') => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const token = await getCurrentFirebaseIdToken();
    if (!token) return;
    setBusyId(wb.id);
    setWbMsg('');
    try {
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/settlements/approve-waybill`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: wb.id,
          action,
          approvedFeeYer: wb.govDropoffWaybillFeeYer,
          rejectReason: action === 'reject' ? 'صورة البوليصة أو المبلغ غير مطابق' : '',
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || `فشل الإجراء (${res.status})`);
      setWbMsg(action === 'approve' ? `تم اعتماد بوليصة #${wb.orderNo} وخصمها من الأرباح.` : `تم رفض بوليصة #${wb.orderNo}.`);
      await loadPendingWaybills();
    } catch (e) {
      setWbMsg(String((e as Error)?.message || 'تعذّر تنفيذ القرار'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDailySettlement = async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const token = await getCurrentFirebaseIdToken();
    if (!token) return;
    setBusyId('__daily__');
    setWbMsg('');
    try {
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/settlements/run-daily`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = (await res.json().catch(() => ({}))) as { driverCount?: number; error?: string };
      if (!res.ok) throw new Error(payload.error || `فشل التشغيل (${res.status})`);
      setWbMsg(`تم تشغيل التسوية اليومية (${payload.driverCount ?? 0} مندوب).`);
    } catch (e) {
      setWbMsg(String((e as Error)?.message || 'تعذّر تشغيل التسوية اليومية'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 p-3">
        <div className="text-xs font-black text-amber-900 dark:text-amber-200">
          بوالص مكاتب الشحن بانتظار الاعتماد: {pendingWaybills.length}
        </div>
        <button
          type="button"
          disabled={busyId === '__daily__'}
          onClick={() => void handleRunDailySettlement()}
          className="rounded-xl bg-amber-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
        >
          {busyId === '__daily__' ? 'جارٍ التشغيل...' : 'تشغيل التسوية اليومية الآن'}
        </button>
      </div>
      {wbMsg && (
        <div className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold">{wbMsg}</div>
      )}
      {pendingWaybills.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {pendingWaybills.map((wb) => (
            <div key={wb.id} className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs">
              <div className="font-black">طلب #{wb.orderNo} — {wb.shippingOffice || 'مكتب شحن'}</div>
              <div className="text-[11px] text-slate-500">
                البوليصة: <span className="font-mono">{wb.shippingWaybill || '—'}</span> · المبلغ: <strong>{formatNumber(wb.govDropoffWaybillFeeYer, 0)} ر.ي</strong>
                {wb.waybillPaidFromCustody ? ' (من عهدة المندوب)' : ''}
              </div>
              {isSafeProofImageUrl(wb.waybillProofUrl) && (
                <img src={wb.waybillProofUrl} alt="بوليصة الشحن" className="w-full h-32 object-contain rounded-xl border border-slate-200" />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId === wb.id}
                  onClick={() => void handleWaybillDecision(wb, 'approve')}
                  className="flex-1 rounded-lg bg-emerald-600 text-white py-1.5 font-bold disabled:opacity-50"
                >
                  اعتماد وخصم من الأرباح
                </button>
                <button
                  type="button"
                  disabled={busyId === wb.id}
                  onClick={() => void handleWaybillDecision(wb, 'reject')}
                  className="flex-1 rounded-lg border border-rose-300 text-rose-700 py-1.5 font-bold disabled:opacity-50"
                >
                  رفض
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black">التسويات النقدية للمناديب</h1>
          <p className="text-xs text-slate-500">
            قائمة <code className="font-mono">cash_settlements</code> بحالة <code className="font-mono">pending</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenDebts && (
            <button
              type="button"
              onClick={onOpenDebts}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 px-3 py-2 text-xs font-bold"
            >
              <CreditCard className="h-3.5 w-3.5" />
              ذمم العملاء
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            تحديث
          </button>
        </div>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">جارٍ التحميل...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
          لا توجد تسويات نقدية معلقة.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((row) => (
            <div
              key={row.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5 text-xs">
                  <div className="font-black text-sm">تسوية {row.id.slice(0, 10)}</div>
                  <div className="text-slate-500">
                    المندوب: <code className="font-mono">{row.driverId || '—'}</code>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    الطلبات ({row.orderIds.length}): {row.orderIds.join(', ') || '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">{formatTimestampAr(row.createdAt)}</div>
                </div>
                <div className="text-base font-black text-emerald-700 dark:text-emerald-400">
                  {formatNumber(row.totalCollectedYer, 0)} YER
                </div>
              </div>
              {typeof row.netHandoverAmount === 'number' && row.netHandoverAmount < 0 && (
                <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 px-3 py-1.5 text-[11px] font-black text-teal-800 dark:text-teal-200">
                  مستحق للمندوب من الشركة: {formatNumber(Math.abs(row.netHandoverAmount), 0)} ر.ي
                </div>
              )}
              {isSafeProofImageUrl(row.receiptImageUrl) && (
                <img
                  src={row.receiptImageUrl}
                  alt="سند التسوية"
                  className="w-full h-36 object-contain rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              )}
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => confirmSettled(row)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-black disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                تأكيد التحصيل
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
