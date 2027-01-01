import React, { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { ExternalLink, MapPin, Package, RefreshCw, ShieldAlert } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  detectSharedShipment,
  evaluateBlockingShipment,
  formatYsAccountTag,
  UNIFIED_SHIPPING_MILESTONES,
} from '../../services/shippingEnrichment';

interface EnrichedBatchRow {
  id: string;
  ysTag: string;
  sheinOrderRefs: string[];
  linkedOrderIds: string[];
  isShared: boolean;
  sharedBadge: string;
  skus: string[];
  offlineSortStatus: string;
  city: string;
  overallMilestoneLabel: string;
  blockingShipmentId: string;
  shipments: Array<{
    shipmentId: string;
    milestoneIndex: number;
    milestoneLabel: string;
    isBlocking: boolean;
  }>;
}

function buildOsmSearchUrl(place: string): string {
  const q = (place || 'صنعاء اليمن').trim();
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}`;
}

export const ShippingTrackingEnrichmentScreen: React.FC = () => {
  const [rows, setRows] = useState<EnrichedBatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadEnrichment = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const [batchesSnap, shipmentsSnap, sortingSnap] = await Promise.all([
        getDocs(query(collection(fb.db, 'buying_batches'), orderBy('createdAt', 'desc'), limit(30))),
        getDocs(query(collection(fb.db, 'shipments'), limit(60))),
        getDocs(query(collection(fb.db, 'sorting_records'), limit(60))),
      ]);

      const shipmentsByBatch = new Map<string, Array<Record<string, unknown>>>();
      shipmentsSnap.docs.forEach((d) => {
        const m: Record<string, unknown> = { ...(d.data() as Record<string, unknown>), id: d.id };
        const bKey = String(m.buyingBatchId ?? m.batchId ?? '');
        if (!bKey) return;
        const arr = shipmentsByBatch.get(bKey) ?? [];
        arr.push(m);
        shipmentsByBatch.set(bKey, arr);
      });

      const sortingByShipment = new Map<string, string>();
      sortingSnap.docs.forEach((d) => {
        const m = d.data() as Record<string, unknown>;
        const sid = String(m.shipmentId ?? m.orderId ?? d.id);
        sortingByShipment.set(sid, String(m.status ?? 'synced'));
      });

      const enriched: EnrichedBatchRow[] = batchesSnap.docs.map((d) => {
        const m = d.data() as Record<string, unknown>;
        const sheinRefsRaw = Array.isArray(m.sheinOrderRefs)
          ? m.sheinOrderRefs
          : Array.isArray(m.gshNumbers)
            ? m.gshNumbers
            : m.sheinOrderNo
              ? [m.sheinOrderNo]
              : [];
        const sheinOrderRefs = sheinRefsRaw.map((x) => String(x || '').trim()).filter(Boolean);

        const orderIdsRaw = Array.isArray(m.orderIds)
          ? m.orderIds
          : m.orderId
            ? [m.orderId]
            : [];
        const linkedOrderIds = orderIdsRaw.map((x) => String(x || '').trim()).filter(Boolean);

        const shared = detectSharedShipment(sheinOrderRefs, linkedOrderIds);
        const ysTag = formatYsAccountTag({
          accountTag: String(m.accountTag ?? ''),
          accountAlias: String(m.accountAlias ?? ''),
          uploadAccountCode: String(m.uploadAccountCode ?? ''),
        });

        const rawSkus = Array.isArray(m.skus)
          ? m.skus
          : Array.isArray(m.items)
            ? m.items.map((it) => String((it as Record<string, unknown>)?.sku ?? ''))
            : [];
        const skus = rawSkus.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12);

        const matchedShips = shipmentsByBatch.get(d.id) ?? [];
        const partials = matchedShips.map((s) => ({
          shipmentId: String(s.id ?? ''),
          milestoneKeyOrIndex: String(s.milestone ?? s.status ?? 'preparing'),
        }));
        const evalRes = evaluateBlockingShipment(
          partials.length > 0
            ? partials
            : [{ shipmentId: d.id, milestoneKeyOrIndex: String(m.milestone ?? m.status ?? 'preparing') }],
        );

        const offlineSortStatus =
          matchedShips.map((s) => sortingByShipment.get(String(s.id))).find(Boolean) ||
          (m.offlineSynced === false ? 'بانتظار المزامنة' : 'متزامن');

        const city = String(m.city ?? m.shippingGovernorate ?? 'صنعاء');
        return {
          id: d.id,
          ysTag,
          sheinOrderRefs,
          linkedOrderIds,
          isShared: shared.isShared,
          sharedBadge: shared.badge,
          skus,
          offlineSortStatus,
          city,
          overallMilestoneLabel: evalRes.overallMilestone?.labelAr ?? UNIFIED_SHIPPING_MILESTONES[0].labelAr,
          blockingShipmentId: evalRes.shipments.find((s) => s.isBlocking)?.shipmentId ?? '',
          shipments: evalRes.shipments.map((s) => ({
            shipmentId: s.shipmentId,
            milestoneIndex: s.milestoneIndex,
            milestoneLabel: UNIFIED_SHIPPING_MILESTONES[s.milestoneIndex]?.labelAr ?? UNIFIED_SHIPPING_MILESTONES[0].labelAr,
            isBlocking: s.isBlocking,
          })),
        };
      });

      setRows(enriched);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل بيانات إثراء الشحن');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEnrichment();
  }, [loadEnrichment]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
            <Package className="h-5 w-5" />
            معلومات الشحن والتتبع المتقدمة (4C)
          </h1>
          <p className="text-xs text-slate-500">
            إثراء الشحن من buying_batches (sheinOrderRefs، Y.S. N، الشحنات المشتركة 🖇، الشحنة المعيقة isBlocking، SKU، وخرائط OpenStreetMap مجاناً).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadEnrichment()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      <div className="space-y-3">
        {rows.map((r) => (
          <div
            key={r.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-sm">دفعة #{r.id.slice(0, 8)}</span>
                <span className="rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-2 py-0.5 text-[10px] font-mono font-bold">
                  {r.ysTag || 'Y.S. —'}
                </span>
                {r.isShared && (
                  <span className="rounded-lg bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200 px-2 py-0.5 text-[10px] font-bold">
                    {r.sharedBadge} شحنة مشتركة ({r.linkedOrderIds.length} طلبات)
                  </span>
                )}
              </div>
              <a
                href={buildOsmSearchUrl(`${r.city} اليمن`)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 px-2.5 py-1 text-[10px] font-bold"
              >
                <MapPin className="h-3 w-3" />
                خريطة OpenStreetMap ({r.city})
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2">
                <div className="text-slate-500">أرقام شحنات شي إن (sheinOrderRefs)</div>
                <div className="font-mono font-bold mt-0.5">
                  {r.sheinOrderRefs.length > 0 ? r.sheinOrderRefs.join(' · ') : 'قيد الرفع'}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2">
                <div className="text-slate-500">المرحلة الإجمالية (الأقل تقدماً)</div>
                <div className="font-bold mt-0.5 text-indigo-700 dark:text-indigo-300">
                  {r.overallMilestoneLabel}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2">
                <div className="text-slate-500">حالة الفرز الأوفلاين</div>
                <div className="font-bold mt-0.5">{r.offlineSortStatus}</div>
              </div>
            </div>

            {r.skus.length > 0 && (
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-bold">SKU:</span>{' '}
                <span className="font-mono">{r.skus.join(' · ')}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {r.shipments.map((s) => (
                <span
                  key={s.shipmentId}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                    s.isBlocking
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200 border border-rose-300 dark:border-rose-800'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {s.isBlocking && <ShieldAlert className="h-3 w-3" />}
                  {s.shipmentId.slice(0, 6)}: {s.milestoneLabel}
                  {s.isBlocking ? ' (المعيقة isBlocking)' : ''}
                </span>
              ))}
            </div>
          </div>
        ))}
        {!loading && rows.length === 0 && (
          <div className="text-center text-xs text-slate-500 py-8">
            لا توجد دفعات شحن لعرضها حالياً.
          </div>
        )}
      </div>
    </div>
  );
};
