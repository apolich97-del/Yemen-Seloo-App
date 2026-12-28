import { generateSecureTrackingToken, normalizeMilestoneKey, UNIFIED_SHIPPING_MILESTONES } from '../../services/shippingEnrichment';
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
  writeBatch,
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
  size?: string;
  availableQty: number;
  costYer: number;
  resalePriceYer: number;
  status: 'available' | 'sold_locally' | 'sold_out';
  sourceOrderId: string;
}

export interface V3SheinBridgeConfig {
  r2WorkerUrl?: string;
  fcmWorkerUrl?: string;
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

  const batch = writeBatch(ctx.db);
  batch.set(doc(ctx.db, 'buying_batches', batchId), {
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
  for (const oid of orderIds) {
    batch.update(doc(ctx.db, 'orders', oid), {
      buyingBatchId: batchId,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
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
  actorUid?: string,
): Promise<void> {
  const ctx = getSparkFirebase();
  if (!ctx) return;
  const uid = actorUid || ctx.auth.currentUser?.uid || '';
  const payload: Record<string, unknown> = {
    ...summary,
    updatedAt: serverTimestamp(),
  };
  if (summary.isFinancialLocked && uid) {
    payload.lockedByUid = uid;
    payload.lockedAt = serverTimestamp();
  }
  await setDoc(
    doc(ctx.db, 'order_financials', summary.orderId),
    payload,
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
      size: String(m.size ?? ''),
      availableQty: Number(m.availableQty ?? 1),
      costYer: Number(m.costYer ?? 0),
      resalePriceYer: Number(m.sellPriceYer ?? m.resalePriceYer ?? 0),
      status: (m.status === 'sold_out'
        ? 'sold_out'
        : m.status === 'sold_locally'
          ? 'sold_locally'
          : 'available') as 'available' | 'sold_locally' | 'sold_out',
      sourceOrderId: String(m.sourceOrderId ?? ''),
    };
  });
  writeLocalCache('local_inv', out);
  return out;
}

export async function moveRejectedToLocalInventoryV3(input: {
  sourceOrderId: string;
  sku: string;
  title: string;
  size: string;
  qty: number;
  costYer: number;
  sellPriceYer: number;
}): Promise<string> {
  const itemId = `INV-${Date.now().toString(36).toUpperCase()}`;
  const cleanSku = input.sku.trim();
  const skuLast4 = cleanSku.length >= 4 ? cleanSku.slice(-4) : cleanSku;
  const ctx = getSparkFirebase();
  if (!ctx) {
    const cached = readLocalCache<V3LocalInventoryItem[]>('local_inv', []);
    writeLocalCache('local_inv', [
      {
        itemId,
        sku: cleanSku,
        title: input.title.trim(),
        size: input.size.trim(),
        availableQty: Math.max(1, input.qty),
        costYer: input.costYer,
        resalePriceYer: input.sellPriceYer,
        status: 'available',
        sourceOrderId: input.sourceOrderId.trim(),
      },
      ...cached,
    ]);
    return itemId;
  }

  await setDoc(doc(ctx.db, 'local_inventory', itemId), {
    itemId,
    sourceOrderId: input.sourceOrderId.trim(),
    sku: cleanSku,
    skuLast4,
    title: input.title.trim(),
    size: input.size.trim(),
    availableQty: Math.max(1, input.qty),
    costYer: input.costYer,
    sellPriceYer: input.sellPriceYer,
    resalePriceYer: input.sellPriceYer,
    status: 'available',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return itemId;
}

export async function sellLocalInventoryAtomicV3(
  itemId: string,
  soldQty = 1,
): Promise<number> {
  if (soldQty <= 0) throw new Error('الكمية المباعة يجب أن تكون أكبر من صفر');
  const ctx = getSparkFirebase();
  if (!ctx) {
    const cached = readLocalCache<V3LocalInventoryItem[]>('local_inv', []);
    const target = cached.find((c) => c.itemId === itemId);
    if (!target) throw new Error('العنصر غير موجود');
    if (target.availableQty < soldQty) {
      throw new Error(`الكمية المتوفرة غير كافية (${target.availableQty})`);
    }
    const remaining = target.availableQty - soldQty;
    writeLocalCache(
      'local_inv',
      cached
        .map((c) =>
          c.itemId === itemId
            ? {
                ...c,
                availableQty: remaining,
                status: remaining === 0 ? ('sold_out' as const) : ('available' as const),
              }
            : c,
        )
        .filter((c) => c.availableQty > 0),
    );
    return remaining;
  }

  let remaining = 0;
  await runTransaction(ctx.db, async (tx) => {
    const ref = doc(ctx.db, 'local_inventory', itemId);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('العنصر غير موجود');
    const data = snap.data() as Record<string, unknown>;
    const currentQty = Number(data.availableQty ?? 1);
    if (currentQty < soldQty) {
      throw new Error(`الكمية المتوفرة غير كافية (${currentQty})`);
    }
    remaining = currentQty - soldQty;
    tx.update(ref, {
      availableQty: remaining,
      status: remaining === 0 ? 'sold_out' : 'available',
      ...(remaining === 0 ? { soldAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
  });
  return remaining;
}

export async function markLocalInventorySoldV3(itemId: string): Promise<void> {
  await sellLocalInventoryAtomicV3(itemId, 1);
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

  const token = generateSecureTrackingToken(18);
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
    statusLabelAr: statusLabels[params.status] || UNIFIED_SHIPPING_MILESTONES.find((m) => m.key === normalizeMilestoneKey(params.status))?.labelAr || 'قيد المتابعة التشغيلية',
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
  const envFcmUrl = (import.meta.env.VITE_FCM_WORKER_URL || '').trim();

  if (
    !force &&
    cached._fetchedAtMs &&
    Date.now() - cached._fetchedAtMs < BRIDGE_CACHE_TTL_MS
  ) {
    return {
      ...cached,
      r2WorkerUrl: envWorkerUrl || cached.r2WorkerUrl || '',
      fcmWorkerUrl: envFcmUrl || cached.fcmWorkerUrl || '',
    };
  }

  const ctx = getSparkFirebase();
  if (!ctx) {
    return {
      ...cached,
      r2WorkerUrl: envWorkerUrl || cached.r2WorkerUrl || '',
      fcmWorkerUrl: envFcmUrl || cached.fcmWorkerUrl || '',
    };
  }

  try {
    const snap = await getDoc(doc(ctx.db, 'app_config', 'shein_bridge'));
    const next: V3SheinBridgeConfig = {
      ...(snap.exists() ? (snap.data() as V3SheinBridgeConfig) : {}),
      _fetchedAtMs: Date.now(),
    };
    writeLocalCache('shein_bridge', next);
    return {
      ...next,
      r2WorkerUrl: envWorkerUrl || next.r2WorkerUrl || '',
      fcmWorkerUrl: envFcmUrl || next.fcmWorkerUrl || '',
    };
  } catch {
    return cached;
  }
}

export async function sendFcmViaWorkerV3(params: {
  workerUrl?: string;
  fcmToken: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<boolean> {
  const cfg = await getSheinBridgeConfigCachedV3();
  const targetUrl = (params.workerUrl || cfg.fcmWorkerUrl || '').trim();
  if (!targetUrl || !params.fcmToken.trim()) return false;
  const ctx = getSparkFirebase();
  const idToken = await ctx?.auth.currentUser?.getIdToken();
  if (!idToken) throw new Error('يلزم تسجيل الدخول عبر Firebase Auth لإرسال إشعار FCM');

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fcmToken: params.fcmToken.trim(),
      title: params.title.trim(),
      body: params.body.trim(),
      data: params.data || {},
    }),
  });
  return res.ok;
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
