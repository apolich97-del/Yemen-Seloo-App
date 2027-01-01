import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyCustomerOrder,
  normalizeYemeniPhoneInput,
  summarizeCustomerOrders,
} from "../customerPortalUtils.ts";

test("classifyCustomerOrder separates paymentPlan/remainingLocal from deliveryDeferred", () => {
  // deliveryDeferred alone is NOT a deferred payment
  const delivDef = classifyCustomerOrder({
    status: "paid",
    paymentPlan: "full",
    remainingLocal: 0,
    deliveryDeferred: true,
  });
  assert.equal(delivDef.isActive, true);
  assert.equal(delivDef.isDeferredPayment, false);

  // half_deferred counts as deferred payment
  const half = classifyCustomerOrder({
    status: "paid",
    paymentPlan: "half_deferred",
    remainingLocal: 0,
  });
  assert.equal(half.isActive, true);
  assert.equal(half.isDeferredPayment, true);

  // remainingLocal > 0.5 counts as deferred payment even if paymentPlan is full
  const rem = classifyCustomerOrder({
    status: "verifying",
    paymentPlan: "full",
    remainingLocal: 1500,
  });
  assert.equal(rem.isActive, true);
  assert.equal(rem.isDeferredPayment, true);

  // cancelled orders are neither active nor deferred
  const cancelled = classifyCustomerOrder({
    status: "cancelled",
    paymentPlan: "half_deferred",
    remainingLocal: 5000,
  });
  assert.equal(cancelled.isActive, false);
  assert.equal(cancelled.isDeferredPayment, false);
});

test("summarizeCustomerOrders returns real totals without mock defaults", () => {
  assert.deepEqual(summarizeCustomerOrders([]), { total: 0, activeCount: 0, deferredCount: 0 });
  const summary = summarizeCustomerOrders([
    { status: "paid", paymentPlan: "half_deferred", remainingLocal: 12000 },
    { status: "processing", paymentPlan: "full", remainingLocal: 0, deliveryDeferred: true },
    { status: "delivered", paymentPlan: "full", remainingLocal: 0 },
    { status: "cancelled", paymentPlan: "half_deferred", remainingLocal: 5000 },
  ]);
  assert.deepEqual(summary, { total: 4, activeCount: 2, deferredCount: 1 });
});

test("normalizeYemeniPhoneInput normalizes Arabic digits and prefixes", () => {
  assert.equal(normalizeYemeniPhoneInput("٧٧٠٥١٨٧٥٧"), "967770518757");
  assert.equal(normalizeYemeniPhoneInput("+967 770 518 757"), "967770518757");
  assert.equal(normalizeYemeniPhoneInput("00967737383637"), "967737383637");
  assert.equal(normalizeYemeniPhoneInput("0770518757"), "967770518757");
});
