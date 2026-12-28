import 'dart:math';

class UnifiedMilestone {
  final int index;
  final String key;
  final String labelAr;

  const UnifiedMilestone({
    required this.index,
    required this.key,
    required this.labelAr,
  });
}

class SharedShipmentResult {
  final bool isShared;
  final String badge;
  final int sharedCount;

  const SharedShipmentResult({
    required this.isShared,
    required this.badge,
    required this.sharedCount,
  });
}

class PartialShipmentInput {
  final String shipmentId;
  final Object milestoneKeyOrIndex;

  const PartialShipmentInput({
    required this.shipmentId,
    required this.milestoneKeyOrIndex,
  });
}

class EvaluatedShipment {
  final String shipmentId;
  final int milestoneIndex;
  final bool isBlocking;

  const EvaluatedShipment({
    required this.shipmentId,
    required this.milestoneIndex,
    required this.isBlocking,
  });
}

class BlockingShipmentEvaluation {
  final int overallMilestoneIndex;
  final UnifiedMilestone overallMilestone;
  final List<EvaluatedShipment> shipments;

  const BlockingShipmentEvaluation({
    required this.overallMilestoneIndex,
    required this.overallMilestone,
    required this.shipments,
  });
}

class ShippingEnrichmentService {
  const ShippingEnrichmentService();

  static const List<UnifiedMilestone> unifiedMilestones = [
    UnifiedMilestone(index: 0, key: 'order_confirmed', labelAr: 'تم تأكيد الطلب'),
    UnifiedMilestone(index: 1, key: 'purchased_from_shein', labelAr: 'تم الشراء من شي إن'),
    UnifiedMilestone(index: 2, key: 'shipped_to_ksa_warehouse', labelAr: 'في الطريق لمستودع السعودية'),
    UnifiedMilestone(index: 3, key: 'arrived_ksa_warehouse', labelAr: 'وصلت مستودع السعودية'),
    UnifiedMilestone(index: 4, key: 'departed_to_yemen', labelAr: 'غادرت إلى اليمن'),
    UnifiedMilestone(index: 5, key: 'customs_clearance', labelAr: 'التخليص الجمركي'),
    UnifiedMilestone(index: 6, key: 'arrived_yemen_hub', labelAr: 'وصلت مركز الفرز باليمن'),
    UnifiedMilestone(index: 7, key: 'ready_for_delivery', labelAr: 'جاهزة للتسليم / التوصيل'),
    UnifiedMilestone(index: 8, key: 'delivered', labelAr: 'تم التسليم للعميل'),
  ];

  static const Map<String, int> _aliases = {
    'confirmed': 0,
    'order_confirmed': 0,
    'purchased': 1,
    'purchased_from_shein': 1,
    'buying_complete': 1,
    'in_transit_ksa': 2,
    'shipped_to_ksa_warehouse': 2,
    'ksa_warehouse': 3,
    'arrived_ksa_warehouse': 3,
    'shipped_yemen': 4,
    'departed_to_yemen': 4,
    'customs': 5,
    'customs_clearance': 5,
    'yemen_hub': 6,
    'arrived_yemen_hub': 6,
    'sorting_complete': 7,
    'ready_for_delivery': 7,
    'delivered': 8,
  };

  int resolveMilestoneIndex(Object keyOrIndex) {
    if (keyOrIndex is int) {
      return keyOrIndex.clamp(0, 8);
    }
    final normalized = keyOrIndex.toString().trim().toLowerCase();
    if (_aliases.containsKey(normalized)) {
      return _aliases[normalized]!;
    }
    for (final m in unifiedMilestones) {
      if (m.key == normalized) return m.index;
    }
    return 0;
  }

  String formatYsAccountTag({
    String? accountTag,
    String? accountAlias,
    String? uploadAccountCode,
  }) {
    final raw = (accountTag ?? accountAlias ?? uploadAccountCode ?? '').trim();
    if (raw.isEmpty) return 'Y.S. 1';
    final match = RegExp(r'(\d+)').firstMatch(raw);
    if (match != null) {
      return 'Y.S. ${match.group(1)}';
    }
    return 'Y.S. $raw';
  }

  SharedShipmentResult detectSharedShipment({
    List<String> sheinOrderRefs = const [],
    List<String> batchOrderIds = const [],
  }) {
    final uniqueOrders =
        batchOrderIds.map((e) => e.trim()).where((e) => e.isNotEmpty).toSet();
    final uniqueRefs =
        sheinOrderRefs.map((e) => e.trim()).where((e) => e.isNotEmpty).toSet();
    final isShared = uniqueOrders.length > 1;
    final sharedCount =
        isShared ? (uniqueOrders.length > uniqueRefs.length ? uniqueOrders.length : uniqueRefs.length) : 0;
    return SharedShipmentResult(
      isShared: isShared,
      badge: isShared ? '🖇' : '',
      sharedCount: sharedCount,
    );
  }

  BlockingShipmentEvaluation evaluateBlockingShipment(
      List<PartialShipmentInput> shipments) {
    if (shipments.isEmpty) {
      return BlockingShipmentEvaluation(
        overallMilestoneIndex: 0,
        overallMilestone: unifiedMilestones[0],
        shipments: const [],
      );
    }

    int minIndex = 8;
    final indices = <int>[];
    for (final s in shipments) {
      final idx = resolveMilestoneIndex(s.milestoneKeyOrIndex);
      indices.add(idx);
      if (idx < minIndex) minIndex = idx;
    }

    bool blockingAssigned = false;
    final evaluated = <EvaluatedShipment>[];
    for (int i = 0; i < shipments.length; i++) {
      final idx = indices[i];
      final isBlocking = !blockingAssigned && idx == minIndex;
      if (isBlocking) blockingAssigned = true;
      evaluated.add(EvaluatedShipment(
        shipmentId: shipments[i].shipmentId,
        milestoneIndex: idx,
        isBlocking: isBlocking,
      ));
    }

    return BlockingShipmentEvaluation(
      overallMilestoneIndex: minIndex,
      overallMilestone: unifiedMilestones[minIndex],
      shipments: evaluated,
    );
  }

  String normalizeMilestoneKey(Object keyOrIndex) {
    final idx = resolveMilestoneIndex(keyOrIndex);
    return unifiedMilestones[idx].key;
  }

  String generateSecureTrackingToken({int byteLength = 18}) {
    final len = byteLength < 16 ? 16 : byteLength;
    final rng = Random.secure();
    final bytes = List<int>.generate(len, (_) => rng.nextInt(256));
    return bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  }
}
