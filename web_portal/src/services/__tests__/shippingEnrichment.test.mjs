import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNIFIED_SHIPPING_MILESTONES,
  detectSharedShipment,
  evaluateBlockingShipment,
  formatYsAccountTag,
  generateSecureTrackingToken,
  resolveMilestoneIndex,
} from '../shippingEnrichment.ts';

test('UNIFIED_SHIPPING_MILESTONES has 9 stages', () => {
  assert.equal(UNIFIED_SHIPPING_MILESTONES.length, 9);
  assert.equal(resolveMilestoneIndex('buying_complete'), 1);
  assert.equal(resolveMilestoneIndex('delivered'), 8);
});

test('formatYsAccountTag extracts Y.S. N tag', () => {
  assert.equal(formatYsAccountTag({ accountAlias: 'YS-Account-12' }), 'Y.S. 12');
  assert.equal(formatYsAccountTag({ uploadAccountCode: '7' }), 'Y.S. 7');
  assert.equal(formatYsAccountTag({}), 'Y.S. 1');
});

test('detectSharedShipment returns 🖇 badge when multiple orders share a batch', () => {
  const shared = detectSharedShipment(['SH-1'], ['ORD-1', 'ORD-2', 'ORD-3']);
  assert.equal(shared.isShared, true);
  assert.equal(shared.badge, '🖇');
  assert.equal(shared.sharedCount, 3);

  const single = detectSharedShipment(['SH-1'], ['ORD-1']);
  assert.equal(single.isShared, false);
  assert.equal(single.badge, '');
});

test('evaluateBlockingShipment marks least-progressed shipment as isBlocking', () => {
  const res = evaluateBlockingShipment([
    { shipmentId: 's1', milestoneKeyOrIndex: 'arrived_yemen_hub' },
    { shipmentId: 's2', milestoneKeyOrIndex: 'purchased_from_shein' },
    { shipmentId: 's3', milestoneKeyOrIndex: 'delivered' },
  ]);

  assert.equal(res.overallMilestoneIndex, 1);
  assert.equal(res.overallMilestone.key, 'purchased_from_shein');
  assert.equal(res.shipments[0].isBlocking, false);
  assert.equal(res.shipments[1].isBlocking, true);
  assert.equal(res.shipments[2].isBlocking, false);
});

test('generateSecureTrackingToken produces unguessable random hex tokens', () => {
  const t1 = generateSecureTrackingToken();
  const t2 = generateSecureTrackingToken();
  assert.ok(t1.length >= 36);
  assert.notEqual(t1, t2);
  assert.match(t1, /^[0-9a-f]+$/);
});
