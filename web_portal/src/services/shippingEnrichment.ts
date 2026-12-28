export interface UnifiedMilestone {
  index: number;
  key: string;
  labelAr: string;
}

export const UNIFIED_SHIPPING_MILESTONES: readonly UnifiedMilestone[] = [
  { index: 0, key: 'order_confirmed', labelAr: 'تم تأكيد الطلب' },
  { index: 1, key: 'purchased_from_shein', labelAr: 'تم الشراء من شي إن' },
  { index: 2, key: 'shipped_to_ksa_warehouse', labelAr: 'في الطريق لمستودع السعودية' },
  { index: 3, key: 'arrived_ksa_warehouse', labelAr: 'وصلت مستودع السعودية' },
  { index: 4, key: 'departed_to_yemen', labelAr: 'غادرت إلى اليمن' },
  { index: 5, key: 'customs_clearance', labelAr: 'التخليص الجمركي' },
  { index: 6, key: 'arrived_yemen_hub', labelAr: 'وصلت مركز الفرز باليمن' },
  { index: 7, key: 'ready_for_delivery', labelAr: 'جاهزة للتسليم / التوصيل' },
  { index: 8, key: 'delivered', labelAr: 'تم التسليم للعميل' },
] as const;

const V3_MILESTONE_ALIASES: Record<string, number> = {
  confirmed: 0,
  order_confirmed: 0,
  purchased: 1,
  purchased_from_shein: 1,
  buying_complete: 1,
  in_transit_ksa: 2,
  shipped_to_ksa_warehouse: 2,
  ksa_warehouse: 3,
  arrived_ksa_warehouse: 3,
  shipped_yemen: 4,
  departed_to_yemen: 4,
  customs: 5,
  customs_clearance: 5,
  yemen_hub: 6,
  arrived_yemen_hub: 6,
  sorting_complete: 7,
  ready_for_delivery: 7,
  delivered: 8,
};

export function resolveMilestoneIndex(keyOrIndex: string | number): number {
  if (typeof keyOrIndex === 'number' && Number.isFinite(keyOrIndex)) {
    return Math.max(0, Math.min(8, Math.floor(keyOrIndex)));
  }
  const normalized = String(keyOrIndex || '').trim().toLowerCase();
  if (normalized in V3_MILESTONE_ALIASES) {
    return V3_MILESTONE_ALIASES[normalized];
  }
  const found = UNIFIED_SHIPPING_MILESTONES.find((m) => m.key === normalized);
  return found ? found.index : 0;
}

/**
 * Extracts or normalizes the unified Y.S. N tag from accountTag / accountAlias / uploadAccountCode.
 */
export function formatYsAccountTag(input: {
  accountTag?: string;
  accountAlias?: string;
  uploadAccountCode?: string;
}): string {
  const raw =
    input.accountTag || input.accountAlias || input.uploadAccountCode || '';
  const cleaned = String(raw).trim();
  if (!cleaned) return 'Y.S. 1';
  const match = cleaned.match(/(\d+)/);
  if (match) {
    return `Y.S. ${match[1]}`;
  }
  return `Y.S. ${cleaned}`;
}

/**
 * Detects shared shipments/batches (🖇) across sheinOrderRefs[] or buying_batches.
 */
export function detectSharedShipment(
  sheinOrderRefs: string[] = [],
  batchOrderIds: string[] = []
): { isShared: boolean; badge: string; sharedCount: number } {
  const uniqueRefs = new Set(sheinOrderRefs.map((r) => r.trim()).filter(Boolean));
  const uniqueOrders = new Set(batchOrderIds.map((id) => id.trim()).filter(Boolean));
  const sharedCount = Math.max(uniqueOrders.size, uniqueRefs.size > 1 ? uniqueRefs.size : 0);
  const isShared = uniqueOrders.size > 1;
  return {
    isShared,
    badge: isShared ? '🖇' : '',
    sharedCount: isShared ? sharedCount : 0,
  };
}

export interface PartialShipmentInput {
  shipmentId: string;
  milestoneKeyOrIndex: string | number;
}

export interface EvaluatedShipment extends PartialShipmentInput {
  milestoneIndex: number;
  isBlocking: boolean;
}

/**
 * Evaluates multiple partial shipments and marks the least-progressed one
 * with isBlocking = true, computing the overall order milestone from it.
 */
export function evaluateBlockingShipment(shipments: PartialShipmentInput[]): {
  overallMilestoneIndex: number;
  overallMilestone: UnifiedMilestone;
  shipments: EvaluatedShipment[];
} {
  if (!shipments.length) {
    return {
      overallMilestoneIndex: 0,
      overallMilestone: UNIFIED_SHIPPING_MILESTONES[0],
      shipments: [],
    };
  }

  let minIndex = 8;
  const resolved = shipments.map((s) => {
    const idx = resolveMilestoneIndex(s.milestoneKeyOrIndex);
    if (idx < minIndex) minIndex = idx;
    return { ...s, milestoneIndex: idx };
  });

  let blockingAssigned = false;
  const evaluated: EvaluatedShipment[] = resolved.map((s) => {
    const isBlocking = !blockingAssigned && s.milestoneIndex === minIndex;
    if (isBlocking) blockingAssigned = true;
    return { ...s, isBlocking };
  });

  return {
    overallMilestoneIndex: minIndex,
    overallMilestone: UNIFIED_SHIPPING_MILESTONES[minIndex],
    shipments: evaluated,
  };
}

/**
 * Generates a cryptographically secure, unguessable trackingToken using crypto.getRandomValues.
 */
export function generateSecureTrackingToken(byteLength = 18): string {
  const bytes = new Uint8Array(Math.max(16, byteLength));
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * خريطة تحويل عكسية آمنة توحّد أي مفاتيح V3 قديمة أو أرقام مراحل إلى مفتاح المرحلة القياسي من الـ 9 مراحل.
 */
export function normalizeMilestoneKey(keyOrIndex: string | number): string {
  const idx = resolveMilestoneIndex(keyOrIndex);
  return UNIFIED_SHIPPING_MILESTONES[idx]?.key ?? UNIFIED_SHIPPING_MILESTONES[0].key;
}
