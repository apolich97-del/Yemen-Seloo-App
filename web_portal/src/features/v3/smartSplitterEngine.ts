export interface V3VirtualCoupon {
  id: string;
  code: string;
  accountAlias: string;
  discountRate: number; // 0.20 => 20%
  minSpendSar: number;
  maxDiscountCapSar: number;
  priority: number;
  isActive: boolean;
  channel?: string;
}

export interface V3SplittableItem {
  sku: string;
  title: string;
  unitPriceSar: number;
  qty: number;
  orderId?: string;
  customerName?: string;
  isCouponEligible: boolean;
  isCustom?: boolean;
  size?: string;
}

export interface V3BuyingBucket {
  accountAlias: string;
  couponCode: string;
  items: V3SplittableItem[];
  subtotalSar: number;
  discountSar: number;
  netSar: number;
  meetsMinSpend: boolean;
  minSpendShortfallSar: number;
  totalQty: number;
}

export interface V3SplitPlanResult {
  buckets: V3BuyingBucket[];
  excludedItems: V3SplittableItem[];
  grossSar: number;
  totalDiscountSar: number;
  netSar: number;
}

function lineHalalas(item: V3SplittableItem): number {
  return Math.round(item.unitPriceSar * item.qty * 100);
}

export function optimizeSplittingV3(
  items: V3SplittableItem[],
  coupons: V3VirtualCoupon[],
  mode: 'max_savings' | 'priority' = 'max_savings',
): V3SplitPlanResult {
  const excluded: V3SplittableItem[] = [];
  const eligible: V3SplittableItem[] = [];

  for (const item of items) {
    if (item.unitPriceSar <= 0 || item.qty <= 0) continue;
    if (!item.isCouponEligible) excluded.push(item);
    else eligible.push(item);
  }

  const activeCoupons = coupons
    .filter((c) => c.isActive && c.discountRate > 0)
    .map((c) => ({
      ...c,
      discountRate: c.discountRate > 1 ? c.discountRate / 100 : c.discountRate,
    }));

  if (activeCoupons.length === 0 || eligible.length === 0) {
    const eligH = eligible.reduce((s, e) => s + lineHalalas(e), 0);
    const exclH = excluded.reduce((s, e) => s + lineHalalas(e), 0);
    const grossH = eligH + exclH;
    return {
      buckets:
        eligible.length > 0
          ? [
              {
                accountAlias: 'سلة بدون كوبون',
                couponCode: 'NO_COUPON',
                items: eligible,
                subtotalSar: eligH / 100,
                discountSar: 0,
                netSar: eligH / 100,
                meetsMinSpend: true,
                minSpendShortfallSar: 0,
                totalQty: eligible.reduce((s, e) => s + e.qty, 0),
              },
            ]
          : [],
      excludedItems: excluded,
      grossSar: grossH / 100,
      totalDiscountSar: 0,
      netSar: grossH / 100,
    };
  }

  activeCoupons.sort((a, b) => {
    if (mode === 'priority' && a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    if (b.discountRate !== a.discountRate) {
      return b.discountRate - a.discountRate;
    }
    return b.maxDiscountCapSar - a.maxDiscountCapSar;
  });

  const sortedItems = [...eligible].sort((a, b) => lineHalalas(b) - lineHalalas(a));
  const allocated: V3SplittableItem[][] = activeCoupons.map(() => []);
  const sumsHalalas: number[] = activeCoupons.map(() => 0);
  const overflow: V3SplittableItem[] = [];

  for (const item of sortedItems) {
    const itemH = lineHalalas(item);
    let bestIdx = -1;
    let bestGain = -1;

    for (let i = 0; i < activeCoupons.length; i++) {
      const c = activeCoupons[i];
      const capH =
        c.maxDiscountCapSar > 0 ? Math.round(c.maxDiscountCapSar * 100) : 100_000_000;
      const beforeDisc = Math.min(Math.round(sumsHalalas[i] * c.discountRate), capH);
      const afterSum = sumsHalalas[i] + itemH;
      const afterDisc = Math.min(Math.round(afterSum * c.discountRate), capH);
      const gain = afterDisc - beforeDisc;

      const minH = Math.round(c.minSpendSar * 100);
      const bonus = sumsHalalas[i] < minH && c.minSpendSar > 0 ? 1000 : 0;

      if (gain > 0 && gain + bonus > bestGain) {
        bestGain = gain + bonus;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      allocated[bestIdx].push(item);
      sumsHalalas[bestIdx] += itemH;
    } else {
      overflow.push(item);
    }
  }

  const buckets: V3BuyingBucket[] = [];
  let totalDiscountH = 0;

  for (let i = 0; i < activeCoupons.length; i++) {
    const bItems = allocated[i];
    if (bItems.length === 0) continue;

    const c = activeCoupons[i];
    const sumH = sumsHalalas[i];
    const minH = Math.round(c.minSpendSar * 100);
    const meetsMin = sumH >= minH;
    const capH =
      c.maxDiscountCapSar > 0 ? Math.round(c.maxDiscountCapSar * 100) : 100_000_000;
    const discH = meetsMin ? Math.min(Math.round(sumH * c.discountRate), capH) : 0;

    totalDiscountH += discH;
    buckets.push({
      accountAlias: c.accountAlias,
      couponCode: c.code,
      items: bItems,
      subtotalSar: sumH / 100,
      discountSar: discH / 100,
      netSar: (sumH - discH) / 100,
      meetsMinSpend: meetsMin,
      minSpendShortfallSar: meetsMin ? 0 : (minH - sumH) / 100,
      totalQty: bItems.reduce((s, e) => s + e.qty, 0),
    });
  }

  if (overflow.length > 0) {
    const overH = overflow.reduce((s, e) => s + lineHalalas(e), 0);
    buckets.push({
      accountAlias: 'فائض بدون كوبون',
      couponCode: 'NO_COUPON',
      items: overflow,
      subtotalSar: overH / 100,
      discountSar: 0,
      netSar: overH / 100,
      meetsMinSpend: true,
      minSpendShortfallSar: 0,
      totalQty: overflow.reduce((s, e) => s + e.qty, 0),
    });
  }

  const grossH = items
    .filter((e) => e.unitPriceSar > 0 && e.qty > 0)
    .reduce((s, e) => s + lineHalalas(e), 0);

  return {
    buckets,
    excludedItems: excluded,
    grossSar: grossH / 100,
    totalDiscountSar: totalDiscountH / 100,
    netSar: (grossH - totalDiscountH) / 100,
  };
}
