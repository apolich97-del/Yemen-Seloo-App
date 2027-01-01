import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCustomerOrderPayload,
  buildUnpaidCancelPatch,
  canRateOrder,
  classifyOrderBucket,
  computeCartTotals,
  extractSheinGoodsId,
  isWithin24hCancelWindow,
} from "../customerCartStore.ts";

test("extractSheinGoodsId extracts numeric IDs from SHEIN URLs and raw codes", () => {
  assert.equal(extractSheinGoodsId("https://ar.shein.com/Dress-p-24567891.html"), "24567891");
  assert.equal(extractSheinGoodsId("https://m.shein.com/ar/pdsearch/12345678/"), "12345678");
  assert.equal(extractSheinGoodsId("https://shein.com/item?goods_id=98765432"), "98765432");
  assert.equal(extractSheinGoodsId("55667788"), "55667788");
  assert.equal(extractSheinGoodsId("invalid"), "");
});

test("computeCartTotals computes full vs half_deferred and free delivery threshold", () => {
  const items = [
    {
      lineId: "1",
      goodsId: "1001",
      title: "Dress",
      variant: "Red/M",
      color: "Red",
      size: "M",
      qty: 2,
      unitPriceSar: 100,
      imageUrl: "",
      productUrl: "",
      source: "shein",
    },
  ];
  const fullBelow = computeCartTotals({
    items,
    currency: "YER_S",
    exchangeRate: 413,
    paymentPlan: "full",
    freeDeliveryThresholdSar: 300,
    deliveryFeeSar: 10,
  });
  assert.equal(fullBelow.subtotalSar, 200);
  assert.equal(fullBelow.qualifiesFreeDelivery, false);
  assert.equal(fullBelow.deliveryFeeSar, 10);
  assert.equal(fullBelow.totalSar, 210);
  assert.equal(fullBelow.remainingForFreeDeliverySar, 100);

  const halfAbove = computeCartTotals({
    items: [{ ...items[0], qty: 3 }],
    currency: "SAR",
    exchangeRate: 1,
    paymentPlan: "half_deferred",
    freeDeliveryThresholdSar: 300,
    deliveryFeeSar: 10,
  });
  assert.equal(halfAbove.qualifiesFreeDelivery, true);
  assert.equal(halfAbove.deliveryFeeSar, 0);
  assert.equal(halfAbove.totalSar, 300);
  assert.equal(halfAbove.upfrontDueLocal, 150);
  assert.equal(halfAbove.remainingIfUpfrontPaid, 150);
});

test("buildCustomerOrderPayload preserves catalogId, marketerUid, and firestore.rules invariants", () => {
  const payload = buildCustomerOrderPayload({
    orderNo: "YS-2027-1234",
    uid: "ph_967770518757",
    customerName: "سالم علي",
    customerPhone: "967770518757",
    customerPhoneNormalized: "967770518757",
    city: "تعز",
    district: "صالة",
    line: "خط الجامعة",
    addressLine: "بجوار البوابة",
    currency: "YER_S",
    exchangeRate: 413,
    rates: { southRate: 413, northRate: 140 },
    items: [
      {
        lineId: "l1",
        goodsId: "77889900",
        title: "Blouse",
        variant: "White/S",
        color: "White",
        size: "S",
        qty: 1,
        unitPriceSar: 50,
        imageUrl: "",
        productUrl: "",
        catalogId: "cat_001",
        marketerUid: "mkt_42",
        nonRefundable: true,
        nonRefundableReason: "custom",
        source: "catalog",
      },
    ],
    paymentPlan: "half_deferred",
    deliveryFeeSar: 10,
    subtotalSar: 50,
    totalSar: 60,
    totalLocal: 24780,
    upfrontDueLocal: 12390,
    status: "verifying",
    payment: {
      method: "bank_transfer",
      senderName: "سالم علي",
      amount: 12390,
      proofUrl: "https://r2.example.com/proof/o1.webp",
    },
  });

  assert.equal(payload.isHistorical, false);
  assert.equal(payload.userId, "ph_967770518757");
  assert.equal(payload.paymentPlan, "half_deferred");
  assert.equal(payload.remainingLocal, 12390);
  assert.equal(payload.items[0].catalogId, "cat_001");
  assert.equal(payload.items[0].marketerUid, "mkt_42");
  assert.equal(payload.items[0].nonRefundable, true);
  assert.ok(payload.publicTrackingToken.length >= 36);
});

test("buildUnpaidCancelPatch matches firestore.rules allowlist", () => {
  const patch = buildUnpaidCancelPatch({
    uid: "u1",
    currentRemainingLocal: 15000,
    reason: "changed_mind",
    note: "",
  });
  assert.deepEqual(patch, {
    status: "cancelled",
    cancelledBy: "u1",
    cancellationChannel: "customer",
    cancellationReason: "changed_mind",
    cancellationReasonNote: "",
    refundStatus: "none",
    refundMethod: "none",
    remainingLocal: 0,
    cancelledRemainingLocal: 15000,
  });
});

test("classifyOrderBucket, isWithin24hCancelWindow, and canRateOrder", () => {
  assert.equal(classifyOrderBucket({ status: "processing" }), "active");
  assert.equal(classifyOrderBucket({ status: "delivered" }), "completed");
  assert.equal(classifyOrderBucket({ status: "cancelled" }), "cancelled");

  const now = Date.now();
  assert.equal(
    isWithin24hCancelWindow({ status: "processing", confirmedAt: new Date(now - 3600_000).toISOString() }, now),
    true,
  );
  assert.equal(
    isWithin24hCancelWindow({ status: "processing", confirmedAt: new Date(now - 30 * 3600_000).toISOString() }, now),
    false,
  );
  assert.equal(
    isWithin24hCancelWindow({ status: "verifying", confirmedAt: new Date(now - 1000).toISOString() }, now),
    false,
  );

  assert.equal(canRateOrder({ status: "delivered", npsPending: true }, now), true);
  assert.equal(canRateOrder({ status: "delivered", npsSubmittedAt: "2027-01-01" }, now), false);
  assert.equal(canRateOrder({ status: "processing" }, now), false);
});

test("buildCustomerOrderPayload tracks remainingLocal accurately for half_deferred wallet checkout", () => {
  const halfWallet = buildCustomerOrderPayload({
    orderNo: "YS-2027-5678",
    uid: "u_wallet",
    customerName: "نادر حسن",
    customerPhone: "967770518757",
    customerPhoneNormalized: "967770518757",
    city: "عدن",
    district: "المنصورة",
    line: "خط التسعين",
    addressLine: "بجوار الجسر",
    currency: "SAR",
    exchangeRate: 1,
    rates: { southRate: 413, northRate: 140 },
    items: [
      {
        lineId: "l1",
        goodsId: "12345678",
        title: "Bag",
        variant: "Black/One",
        color: "Black",
        size: "One",
        qty: 1,
        unitPriceSar: 200,
        imageUrl: "",
        productUrl: "",
        source: "shein",
      },
    ],
    paymentPlan: "half_deferred",
    deliveryFeeSar: 10,
    subtotalSar: 200,
    totalSar: 210,
    totalLocal: 210,
    upfrontDueLocal: 105,
    status: "processing",
    walletUsedSar: 105,
  });
  assert.equal(halfWallet.status, "processing");
  assert.equal(halfWallet.paidTotalLocal, 105);
  assert.equal(halfWallet.remainingLocal, 105);
  assert.equal(halfWallet.netDueLocal, 105);
});
