import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { getFirebaseClient } from '../../services/firebase';
import {
  UNIFIED_SHIPPING_MILESTONES,
  detectSharedShipment,
  evaluateBlockingShipment,
  formatYsAccountTag,
} from '../../services/shippingEnrichment';

interface BuyingBatchItem {
  id: string;
  orderNo: string;
  accountTag: string;
  sheinOrderRefs: string[];
  batchOrderIds: string[];
  skus: string[];
  governorate: string;
  osmLat: number;
  osmLng: number;
  shipments: Array<{ shipmentId: string; milestoneKeyOrIndex: string | number }>;
}

export const ShippingTrackingEnrichmentScreen: React.FC = () => {
  const [batches, setBatches] = useState<BuyingBatchItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBatches = async () => {
    setLoading(true);
    try {
      const fb = getFirebaseClient();
      if (!fb) {
        setBatches([]);
        return;
      }
      const q = query(
        collection(fb.db, 'buying_batches'),
        orderBy('createdAt', 'desc'),
        limit(25)
      );
      const snap = await getDocs(q);
      const rows: BuyingBatchItem[] = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          orderNo: String(data.orderNo || d.id),
          accountTag: formatYsAccountTag({
            accountTag: data.accountTag,
            accountAlias: data.accountAlias,
            uploadAccountCode: data.uploadAccountCode,
          }),
          sheinOrderRefs: Array.isArray(data.sheinOrderRefs)
            ? data.sheinOrderRefs.map(String)
            : [],
          batchOrderIds: Array.isArray(data.orderIds) ? data.orderIds.map(String) : [],
          skus: Array.isArray(data.skus) ? data.skus.map(String) : [],
          governorate: String(data.governorate || 'صنعاء'),
          osmLat: Number(data.osmLat || 15.3694),
          osmLng: Number(data.osmLng || 44.191),
          shipments: Array.isArray(data.shipments) ? data.shipments : [],
        };
      });
      setBatches(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBatches();
  }, []);

  return (
    <div dir="rtl" className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إثراء التتبع والشحن المتقدم (4C)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            مراقبة الشحنات المشتركة (🖇)، وسم الحساب (Y.S. N)، والشحنة المعيقة (isBlocking)
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadBatches()}
          className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          تحديث
        </button>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500">جاري تحميل الدفعات...</div>
      ) : batches.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          لا توجد دفعات شراء مسجلة حالياً.
        </div>
      ) : (
        <div className="space-y-4">
          {batches.map((batch) => {
            const shared = detectSharedShipment(batch.sheinOrderRefs, batch.batchOrderIds);
            const blockingEval = evaluateBlockingShipment(batch.shipments);
            const osmUrl = `https://www.openstreetmap.org/?mlat=${batch.osmLat}&mlon=${batch.osmLng}#map=13/${batch.osmLat}/${batch.osmLng}`;

            return (
              <div
                key={batch.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      دفعة #{batch.orderNo}
                    </span>
                    <span className="rounded-lg bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200">
                      {batch.accountTag}
                    </span>
                    {shared.isShared && (
                      <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                        {shared.badge} شحنة مشتركة ({shared.sharedCount} طلبات)
                      </span>
                    )}
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    المرحلة الإجمالية: {blockingEval.overallMilestone.labelAr} (
                    {blockingEval.overallMilestoneIndex + 1}/{UNIFIED_SHIPPING_MILESTONES.length})
                  </span>
                </div>

                {/* GSH Refs */}
                {batch.sheinOrderRefs.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    مراجع SHEIN (GSH): {batch.sheinOrderRefs.join(' ، ')}
                  </div>
                )}

                {/* Blocking Shipments */}
                {blockingEval.shipments.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {blockingEval.shipments.map((s) => (
                      <span
                        key={s.shipmentId}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          s.isBlocking
                            ? 'border border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {s.shipmentId}: {UNIFIED_SHIPPING_MILESTONES[s.milestoneIndex]?.labelAr}
                        {s.isBlocking ? ' (شحنة معيقة)' : ''}
                      </span>
                    ))}
                  </div>
                )}

                {/* Offline SKU list & Free OpenStreetMap */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <div className="text-slate-600 dark:text-slate-400">
                    قائمة SKU للفرز الأوفلاين:{' '}
                    {batch.skus.length > 0 ? batch.skus.join(', ') : 'لا توجد SKUs'}
                  </div>
                  <a
                    href={osmUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    عرض موقع مكتب الشحن ({batch.governorate}) على OpenStreetMap ↗
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
