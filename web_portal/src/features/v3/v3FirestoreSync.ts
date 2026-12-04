import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getSparkFirebase } from './firebaseSparkClient';
import type { V3BuyingBucket, V3VirtualCoupon } from './smartSplitterEngine';
import type { V3OrderFinancialSummary } from './financialCalculator';

export interface V3ShipmentRecord {
  shipmentId: string;
  gshNumber: string;
  trackingNumber: string;
  assignedSorterId: string;
  status: string;
  totalOrderedQty: number;
  totalScannedQty: number;
  orderIds: string[];
  items: Record<
    string,
    {
      sku: string;
      skuLast4: string;
      orderId: string;
      orderedQty: number;
      scannedQty: number;
      scanStatus: string;
    }
  >;
}

export interface V3MasterShipment {
  masterId: string;
  ksaOfficeName: string;
  totalShippingCostSar: number;
  perShipmentSar: number;
  childShipmentIds: string[];
  receiptImageUrl: string;
  status: string;
}

export interface V3LocalInventoryItem {
  itemId: string;
  sku: string;
  title: string;
  costYer: number;
  resalePriceYer: number;
  status: 'available' | 'sold_locally';
  sourceOrderId: string;
}

export interface V3SheinBridgeConfig {
  r2WorkerUrl?: string;
  hideSelectors?: string[];
  cartItemSelectors?: string[];
  otherItemsKeywords?: string[];
  couponInputSelectors?: string[];
  couponApplySelectors?: string[];
  _fetchedAtMs?: number;
}

export interface V3PublicTrackingRecord {
  trackingToken: string;
  orderId: string;
  customerFirstName: string;
  city: string;
  status: string;
  statusLabelAr: string;
  gshLast4: string[];
  totalItemsCount: number;
  updatedAtIso?: string;
}

const CACHE_PREFIX = 'ys_v3_cache_';
const BRIDGE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function readLocalCache<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalCache<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore quota issues
  }
}

export async function fetchVirtualCouponsBounded(): Promise<V3VirtualCoupon[]> {
  const ctx = getSparkFirebase();
  if (!ctx) return readLocalCache<V3VirtualCoupon[]>('coupons', []);
  const snap = await getDocs(query(collection(ctx.db, 'virtual_coupons'), limit(50)));
  const out: V3VirtualCoupon[] = snap.docs.map((d) => {
    const m = d.data() as Record<string, unknown>;
    const rawRate = Number(m.discountRate ?? 0);
    return {
      id: d.id,
      code: String(m.code ?? d.id).toUpperCase(),
      accountAlias: String(m.accountAlias ?? 'حساب 1'),
      discountRate: rawRate > 1 ? rawRate / 100 : rawRate,
      minSpendSar: Number(m.minSpendSar ?? 0),
      maxDiscountCapSar: Number(m.maxDiscountCapSar ?? 0),
      priority: Number(m.priority ?? 1),
      isActive: m.isActive !== false,
      channel: String(m.channel ?? 'web'),
    };
  });
  writeLocalCache('coupons', out);
  return out;
}

export async function saveVirtualCouponV3(coupon: V3VirtualCoupon): Promise<void> {
  const id = (coupon.id || coupon.code).trim().toUpperCase();
  const cached = readLocalCache<V3VirtualCoupon[]>('coupons', []);
  const updated = [
    { ...coupon, id, code: coupon.code.toUpperCase() },
    ...cached.filter((c) => c.id !== id),
  ];
  writeLocalCache('coupons', updated);

  const ctx = getSparkFirebase();
  if (!ctx) return;
  await setDoc(
    doc(ctx.db, 'virtual_coupons', id),
    {
      code: coupon.code.toUpperCase(),
      accountAlias: coupon.accountAlias,
      discountRate: coupon.discountRate,
      minSpendSar: coupon.minSpendSar,
      maxDiscountCapSar: coupon.maxDiscountCapSar,
      priority: coupon.priority,
      isActive: coupon.isActive,
      channel: coupon.channel || 'web',
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function deleteVirtualCouponV3(id: string): Promise<void> {
  const cached = readLocalCache<V3VirtualCoupon[]>('coupons', []);
  writeLocalCache(
    'coupons',
    cached.filter((c) => c.id !== id),
  );
  const ctx = getSparkFirebase();
  if (!ctx) return;
  await deleteDoc(doc(ctx.db, 'virtual_coupons', id));
}

export async function saveBuyingBatchV3(
  bucket: V3BuyingBucket,
  gshNumber = '',
): Promise<string> {
  const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
  const orderIds = Array.from(
    new Set(bucket.items.map((i) => i.orderId || '').filter(Boolean)),
  );
  const ctx = getSparkFirebase();
  if (!ctx) return batchId;

  await setDoc(doc(ctx.db, 'buying_batches', batchId), {
    batchId,
    accountAlias: bucket.accountAlias,
    couponCode: bucket.couponCode,
    subtotalSar: bucket.subtotalSar,
    discountSar: bucket.discountSar,
    netSar: bucket.netSar,
    totalQty: bucket.totalQty,
    orderIds,
    gshNumber: gshNumber.trim().toUpperCase(),
    items: bucket.items,
    status: gshNumber.trim() ? 'ordered' : 'planned',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return batchId;
}

export async function fetchShipmentsBounded(): Promise<V3ShipmentRecord[]> {
  const ctx = getSparkFirebase();
  if (!ctx) return readLocalCache<V3ShipmentRecord[]>('shipments', []);
  const snap = await getDocs(query(collection(ctx.db, 'shipments'), limit(50)));
  const out: V3ShipmentRecord[] = snap.docs.map((d) => {
    const m = d.data() as Record<string, unknown>;
    return {
      shipmentId: d.id,
      gshNumber: String(m.gshNumber ?? d.id),
      trackingNumber: String(m.trackingNumber ?? ''),
      assignedSorterId: String(m.assignedSorterId ?? ''),
      status: String(m.status ?? 'arrived_yemen'),
      totalOrderedQty: Number(m.totalOrderedQty ?? 0),
      totalScannedQty: Number(m.totalScannedQty ?? 0),
      orderIds: Array.isArray(m.orderIds) ? m.orderIds.map(String) : [],
      items: (m.items as V3ShipmentRecord['items']) || {},
    };
  });
  writeLocalCache('shipments', out);
  return out;
}

export async function scanShipmentSkuTransaction(
  shipmentId: string,
  skuOrLast4: string,
): Promise<{ matched: boolean; message: string }> {
  const clean = skuOrLast4.trim().toLowerCase();
  if (!clean) return { matched: false, message: 'أدخل SKU أو آخر 4 أرقام' };

  const ctx = getSparkFirebase();
  if (!ctx) {
    return { matched: false, message: 'العمل أوفلاين بالمتصفح: اتصل بمشروع Firebase لإجراء المعاملة الذرية' };
  }

  let matched = false;
  let message = 'لم يُعثر على قطعة متبقية بهذا الباركود';

  await runTransaction(ctx.db, async (tx) => {
    const ref = doc(ctx.db, 'shipments', shipmentId);
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Record<string, unknown>;
    const items = { ...((data.items as Record<string, Record<string, unknown>>) || {}) };

    for (const [k, item] of Object.entries(items)) {
      const sku = String(item.sku ?? '').toLowerCase();
      const last4 = String(item.skuLast4 ?? '').toLowerCase();
      const ordered = Number(item.orderedQty ?? 1);
      const scanned = Number(item.scannedQty ?? 0);
      if (scanned >= ordered) continue;
      if (sku === clean || last4 === clean || (clean.length >= 4 && sku.endsWith(clean))) {
        const next = scanned + 1;
        items[k] = {
          ...item,
          scannedQty: next,
          scanStatus: next >= ordered ? 'completed' : 'partial',
        };
        const totalOrdered = Number(data.totalOrderedQty ?? 0);
        const prevTotal = Number(data.totalScannedQty ?? 0);
        tx.update(ref, {
          items,
          totalScannedQty: increment(1),
          status: totalOrdered > 0 && prevTotal + 1 >= totalOrdered ? 'sorted_complete' : 'sorting',
          updatedAt: serverTimestamp(),
        });
        matched = true;
        message = `تم فرز ${String(item.sku ?? k)} (${next}/${ordered})`;
        break;
      }
    }
  });

  return { matched, message };
}

export async function fetchMasterShipmentsBounded(): Promise<V3MasterShipment[]> {
  const ctx = getSparkFirebase();
  if (!ctx) return readLocalCache<V3MasterShipment[]>('masters', []);
  const snap = await getDocs(
    query(collection(ctx.db, 'master_shipments'), orderBy('createdAt', 'desc'), limit(50)),
  );
  const out = snap.docs.map((d) => {
    const m = d.data() as Record<string, unknown>;
    return {
      masterId: d.id,
      ksaOfficeName: String(m.ksaOfficeName ?? ''),
      totalShippingCostSar: Number(m.totalShippingCostSar ?? 0),
      perShipmentSar: Number(m.perShipmentSar ?? 0),
      childShipmentIds: Array.isArray(m.childShipmentIds)
        ? m.childShipmentIds.map(String)
        : [],
      receiptImageUrl: String(m.receiptImageUrl ?? ''),
      status: String(m.status ?? 'in_transit'),
    };
  });
  writeLocalCache('masters', out);
  return out;
}

export async function createMasterShipmentV3(input: {
  ksaOfficeName: string;
  totalShippingCostSar: number;
  childShipmentIds: string[];
  receiptImageUrl?: string;
}): Promise<string> {
  const masterId = `MST-${Date.now().toString(36).toUpperCase()}`;
  const perShipmentSar =
    input.childShipmentIds.length > 0
      ? Number((input.totalShippingCostSar / input.childShipmentIds.length).toFixed(2))
      : input.totalShippingCostSar;

  const ctx = getSparkFirebase();
  if (ctx) {
    await setDoc(doc(ctx.db, 'master_shipments', masterId), {
      masterId,
      ksaOfficeName: input.ksaOfficeName.trim(),
      totalShippingCostSar: input.totalShippingCostSar,
      perShipmentSar,
      childShipmentIds: input.childShipmentIds,
      receiptImageUrl: input.receiptImageUrl || '',
      status: 'in_transit',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return masterId;
}

export async function saveOrderFinancialV3(
  summary: V3OrderFinancialSummary,
): Promise<void> {
  const ctx = getSparkFirebase();
  if (!ctx) return;
  await setDoc(
    doc(ctx.db, 'order_financials', summary.orderId),
    {
      ...summary,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function fetchLocalInventoryBounded(): Promise<V3LocalInventoryItem[]> {
  const ctx = getSparkFirebase();
  if (!ctx) return readLocalCache<V3LocalInventoryItem[]>('local_inv', []);
  const snap = await getDocs(
    query(
      collection(ctx.db, 'local_inventory'),
      where('status', '==', 'available'),
      limit(50),
    ),
  );
  const out = snap.docs.map((d) => {
    const m = d.data() as Record<string, unknown>;
    return {
      itemId: d.id,
      sku: String(m.sku ?? ''),
      title: String(m.title ?? ''),
      costYer: Number(m.costYer ?? 0),
      resalePriceYer: Number(m.resalePriceYer ?? 0),
      status: (m.status === 'sold_locally' ? 'sold_locally' : 'available') as
        | 'available'
        | 'sold_locally',
      sourceOrderId: String(m.sourceOrderId ?? ''),
    };
  });
  writeLocalCache('local_inv', out);
  return out;
}

export async function markLocalInventorySoldV3(itemId: string): Promise<void> {
  const ctx = getSparkFirebase();
  if (!ctx) return;
  await updateDoc(doc(ctx.db, 'local_inventory', itemId), {
    status: 'sold_locally',
    soldAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function publishSanitizedPublicTrackingV3(params: {
  orderId: string;
  customerName: string;
  city: string;
  status: string;
  totalItemsCount: number;
  gshNumbers: string[];
}): Promise<V3PublicTrackingRecord> {
  const firstName =
    params.customerName.trim().split(/\s+/).find(Boolean) || 'عميل يمن سيلو';
  const gshLast4 = params.gshNumbers
    .map((g) => g.trim())
    .filter(Boolean)
    .map((g) => (g.length > 4 ? g.slice(-4) : g));

  const token = `YS-${params.orderId.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'TRK'}-${Date.now() % 10000}`;
  const statusLabels: Record<string, string> = {
    pending_buy: 'قيد الشراء من شي إن',
    ordered_shein: 'تم الشراء والرفع في شي إن',
    ksa_received: 'وصلت مخزن السعودية',
    yemen_sorting: 'قيد الفرز بمقر يمن سيلو',
    collected_bag: 'مُجهّز داخل الكيس للتسليم',
    out_for_delivery: 'خرج مع مندوب التوصيل',
    delivered: 'تم التسليم بنجاح',
  };

  const payload: V3PublicTrackingRecord = {
    trackingToken: token,
    orderId: params.orderId.trim(),
    customerFirstName: firstName,
    city: params.city.trim(),
    status: params.status,
    statusLabelAr: statusLabels[params.status] || 'قيد المتابعة التشغيلية',
    gshLast4,
    totalItemsCount: params.totalItemsCount,
    updatedAtIso: new Date().toISOString(),
  };

  writeLocalCache(`public_track_${token}`, payload);

  const ctx = getSparkFirebase();
  if (ctx) {
    await setDoc(
      doc(ctx.db, 'public_tracking', token),
      {
        ...payload,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }
  return payload;
}

export async function getPublicTrackingByToken(
  token: string,
): Promise<V3PublicTrackingRecord | null> {
  const clean = token.trim();
  if (!clean) return null;
  const ctx = getSparkFirebase();
  if (!ctx) {
    return readLocalCache<V3PublicTrackingRecord | null>(`public_track_${clean}`, null);
  }
  const snap = await getDoc(doc(ctx.db, 'public_tracking', clean));
  if (!snap.exists()) return null;
  const m = snap.data() as Record<string, unknown>;
  return {
    trackingToken: clean,
    orderId: String(m.orderId ?? ''),
    customerFirstName: String(m.customerFirstName ?? 'عميل يمن سيلو'),
    city: String(m.city ?? ''),
    status: String(m.status ?? ''),
    statusLabelAr: String(m.statusLabelAr ?? 'قيد المتابعة'),
    gshLast4: Array.isArray(m.gshLast4) ? m.gshLast4.map(String) : [],
    totalItemsCount: Number(m.totalItemsCount ?? 0),
    updatedAtIso: String(m.updatedAtIso ?? ''),
  };
}

export async function getSheinBridgeConfigCachedV3(
  force = false,
): Promise<V3SheinBridgeConfig> {
  const cached = readLocalCache<V3SheinBridgeConfig>('shein_bridge', {});
  const envWorkerUrl = (import.meta.env.VITE_R2_WORKER_URL || '').trim();

  if (
    !force &&
    cached._fetchedAtMs &&
    Date.now() - cached._fetchedAtMs < BRIDGE_CACHE_TTL_MS
  ) {
    return {
      r2WorkerUrl: envWorkerUrl || cached.r2WorkerUrl || '',
      ...cached,
    };
  }

  const ctx = getSparkFirebase();
  if (!ctx) {
    return { r2WorkerUrl: envWorkerUrl || cached.r2WorkerUrl || '', ...cached };
  }

  try {
    const snap = await getDoc(doc(ctx.db, 'app_config', 'shein_bridge'));
    const next: V3SheinBridgeConfig = {
      ...(snap.exists() ? (snap.data() as V3SheinBridgeConfig) : {}),
      _fetchedAtMs: Date.now(),
    };
    writeLocalCache('shein_bridge', next);
    return {
      r2WorkerUrl: envWorkerUrl || next.r2WorkerUrl || '',
      ...next,
    };
  } catch {
    return cached;
  }
}

export async function saveSheinBridgeConfigV3(
  cfg: V3SheinBridgeConfig,
): Promise<void> {
  const payload = { ...cfg, _fetchedAtMs: Date.now() };
  writeLocalCache('shein_bridge', payload);
  const ctx = getSparkFirebase();
  if (!ctx) return;
  const toSave = { ...cfg };
  delete toSave._fetchedAtMs;
  await setDoc(
    doc(ctx.db, 'app_config', 'shein_bridge'),
    { ...toSave, updatedAt: serverTimestamp() },
    { merge: true },
  );
}
