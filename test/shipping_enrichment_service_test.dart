import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo_app/core/services/shipping_enrichment_service.dart';

void main() {
  const service = ShippingEnrichmentService();

  test('unifiedMilestones has 9 stages and resolves V3 aliases', () {
    expect(ShippingEnrichmentService.unifiedMilestones.length, 9);
    expect(service.resolveMilestoneIndex('buying_complete'), 1);
    expect(service.resolveMilestoneIndex('delivered'), 8);
  });

  test('formatYsAccountTag extracts Y.S. N tag', () {
    expect(service.formatYsAccountTag(accountAlias: 'YS-14'), 'Y.S. 14');
    expect(service.formatYsAccountTag(uploadAccountCode: '3'), 'Y.S. 3');
    expect(service.formatYsAccountTag(), 'Y.S. 1');
  });

  test('detectSharedShipment detects shared batch with 🖇 badge', () {
    final shared = service.detectSharedShipment(
      sheinOrderRefs: ['SH-1'],
      batchOrderIds: ['O1', 'O2'],
    );
    expect(shared.isShared, true);
    expect(shared.badge, '🖇');
    expect(shared.sharedCount, 2);
  });

  test('evaluateBlockingShipment marks least-progressed shipment as isBlocking', () {
    final res = service.evaluateBlockingShipment(const [
      PartialShipmentInput(shipmentId: 's1', milestoneKeyOrIndex: 'arrived_yemen_hub'),
      PartialShipmentInput(shipmentId: 's2', milestoneKeyOrIndex: 'purchased_from_shein'),
      PartialShipmentInput(shipmentId: 's3', milestoneKeyOrIndex: 'delivered'),
    ]);

    expect(res.overallMilestoneIndex, 1);
    expect(res.overallMilestone.key, 'purchased_from_shein');
    expect(res.shipments[0].isBlocking, false);
    expect(res.shipments[1].isBlocking, true);
    expect(res.shipments[2].isBlocking, false);
  });

  test('generateSecureTrackingToken produces unique random hex tokens', () {
    final t1 = service.generateSecureTrackingToken();
    final t2 = service.generateSecureTrackingToken();
    expect(t1.length, greaterThanOrEqualTo(36));
    expect(t1, isNot(equals(t2)));
  });
}
