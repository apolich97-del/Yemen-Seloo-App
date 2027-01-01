import test from "node:test";
import assert from "node:assert/strict";
import { buildUnifiedShipmentPayload } from "../shipmentSyncPayload.ts";

test("buildUnifiedShipmentPayload populates fields required by enrichment, sorting, and collector readers", () => {
  const payload = buildUnifiedShipmentPayload({
    sheinShipmentId: "shp-abc-123",
    buyingBatchId: "batch-99",
    batchData: {
      batchId: "B-2027-099",
      accountAlias: "YS-Account-4",
      totalQty: 12,
      orderIds: ["ORD-101", "ORD-102", "ORD-101"],
      sheinOrderRefs: ["gsh-old"],
      items: [
        { orderId: "ORD-101", sku: "sw2401", qty: 5 },
        { orderId: "ORD-102", sku: "sw2402", qty: 7 },
      ],
    },
    gshNumber: " gsh-123456 ",
    sheinOrderNo: " SH-9988 ",
    uploadAccountCode: "YS-4",
    orderedQty: 12,
    invoiceImageUrl: "https://yemen-seloo-r2-proofs.yemen-seloo.workers.dev/invoice/batch-99.webp",
    uploadedByUid: "uid-uploader-1",
  });

  // Links back to both shein_shipments and buying_batches
  assert.equal(payload.sheinShipmentId, "shp-abc-123");
  assert.equal(payload.buyingBatchId, "batch-99");
  assert.equal(payload.batchId, "B-2027-099");

  // Normalized identifiers and deduplicated references
  assert.equal(payload.gshNumber, "GSH-123456");
  assert.equal(payload.sheinOrderNo, "SH-9988");
  assert.deepEqual(payload.sheinOrderRefs, ["gsh-old", "GSH-123456", "SH-9988"]);
  assert.deepEqual(payload.orderIds, ["ORD-101", "ORD-102"]);

  // Fields read by SortingAssignmentScreen, CollectorPortalScreen, ShippingTrackingEnrichmentScreen
  assert.equal(payload.totalOrderedQty, 12);
  assert.equal(payload.totalQty, 12);
  assert.equal(payload.totalScannedQty, 0);
  assert.equal(payload.status, "ordered");
  assert.equal(payload.milestone, "purchased_from_shein");
  assert.equal(payload.uploadAccountCode, "YS-4");
  assert.equal(payload.uploadedByUid, "uid-uploader-1");
  assert.equal(payload.items.length, 2);
});

test("buildUnifiedShipmentPayload falls back cleanly when batch metadata is minimal", () => {
  const payload = buildUnifiedShipmentPayload({
    sheinShipmentId: "shp-min",
    buyingBatchId: "batch-min",
    gshNumber: "gshmin01",
    sheinOrderNo: "",
    uploadAccountCode: "",
    orderedQty: 0,
    uploadedByUid: "uid-uploader-2",
  });

  assert.equal(payload.batchId, "batch-min");
  assert.equal(payload.gshNumber, "GSHMIN01");
  assert.deepEqual(payload.sheinOrderRefs, ["GSHMIN01"]);
  assert.deepEqual(payload.orderIds, []);
  assert.deepEqual(payload.items, []);
  assert.equal(payload.totalOrderedQty, 0);
  assert.equal(payload.totalScannedQty, 0);
  assert.equal(payload.status, "ordered");
  assert.equal(payload.milestone, "purchased_from_shein");
});
