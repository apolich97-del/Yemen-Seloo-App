import 'package:cloud_firestore/cloud_firestore.dart';

class OrderFinancialSummary {
  const OrderFinancialSummary({
    required this.orderId,
    required this.netSheinCostSar,
    required this.shippingCostSar,
    required this.exchangeRateAtOrder,
    required this.exchangeRateAtPurchase,
    required this.fxVarianceYer,
    required this.codRevenueYer,
    required this.driverCommissionYer,
    required this.netProfitYer,
    this.isFinancialLocked = false,
  });

  final String orderId;
  final double netSheinCostSar;
  final double shippingCostSar;
  final double exchangeRateAtOrder;
  final double exchangeRateAtPurchase;
  final double fxVarianceYer;
  final double codRevenueYer;
  final double driverCommissionYer;
  final double netProfitYer;
  final bool isFinancialLocked;

  Map<String, dynamic> toMap() => <String, dynamic>{
        'orderId': orderId,
        'netSheinCostSar': netSheinCostSar,
        'shippingCostSar': shippingCostSar,
        'exchangeRateAtOrder': exchangeRateAtOrder,
        'exchangeRateAtPurchase': exchangeRateAtPurchase,
        'fxVarianceYer': fxVarianceYer,
        'codRevenueYer': codRevenueYer,
        'driverCommissionYer': driverCommissionYer,
        'netProfitYer': netProfitYer,
        'isFinancialLocked': isFinancialLocked,
      };
}

class FinancialCalculatorService {
  final FirebaseFirestore _db;

  FinancialCalculatorService({FirebaseFirestore? firestore})
      : _db = firestore ?? FirebaseFirestore.instance;

  /// حساب صافي الربح مع فرق الصرف (FX Variance) بين سعر الصرف عند الطلب وعند الشراء الفعلي.
  static OrderFinancialSummary calculate({
    required String orderId,
    required double netSheinCostSar,
    required double shippingCostSar,
    required double exchangeRateAtOrder,
    required double exchangeRateAtPurchase,
    required double codRevenueYer,
    required double driverCommissionYer,
    bool lockOnSave = false,
  }) {
    final fxVarianceYer = double.parse(
      (netSheinCostSar * (exchangeRateAtPurchase - exchangeRateAtOrder)).toStringAsFixed(2),
    );
    final totalCostAtOrderYer = (netSheinCostSar + shippingCostSar) * exchangeRateAtOrder;
    final netProfitYer = double.parse(
      (codRevenueYer - totalCostAtOrderYer - driverCommissionYer - fxVarianceYer)
          .toStringAsFixed(2),
    );

    return OrderFinancialSummary(
      orderId: orderId,
      netSheinCostSar: double.parse(netSheinCostSar.toStringAsFixed(2)),
      shippingCostSar: double.parse(shippingCostSar.toStringAsFixed(2)),
      exchangeRateAtOrder: exchangeRateAtOrder,
      exchangeRateAtPurchase: exchangeRateAtPurchase,
      fxVarianceYer: fxVarianceYer,
      codRevenueYer: codRevenueYer,
      driverCommissionYer: driverCommissionYer,
      netProfitYer: netProfitYer,
      isFinancialLocked: lockOnSave,
    );
  }

  Future<void> saveOrderFinancials(OrderFinancialSummary summary) async {
    await _db.collection('order_financials').doc(summary.orderId).set(<String, dynamic>{
      ...summary.toMap(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }

  Future<List<Map<String, dynamic>>> fetchOrderFinancials({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db.collection('order_financials').limit(safeLimit).get();
    return snap.docs.map((d) => <String, dynamic>{'id': d.id, ...d.data()}).toList();
  }

  Future<String> submitCashSettlement({
    required String driverId,
    required List<String> orderIds,
    required double totalCollectedYer,
    required String receiptImageUrl,
    required String verifiedByUid,
    String status = 'pending',
    bool isHistorical = false,
  }) async {
    final ref = _db.collection('cash_settlements').doc();
    await ref.set(<String, dynamic>{
      'settlementId': ref.id,
      'driverId': driverId,
      'orderIds': orderIds,
      'totalCollectedYer': totalCollectedYer,
      'receiptImageUrl': receiptImageUrl,
      'verifiedByUid': verifiedByUid,
      'status': status,
      'isHistorical': isHistorical,
      'statsCounted': false,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    // daily_stats is now incremented atomically ONLY when settled (status == 'settled').
    return ref.id;
  }

  /// Settlement cutoff protecting legacy pending docs created before IMP-HOTFIX-FINANCE
  /// (those already incremented daily_stats at submit time).
  static final DateTime kStatsCountedCutoffUtc = DateTime.utc(2026, 12, 25, 22, 45, 0);

  Future<void> verifyCashSettlement(String settlementId, String verifierUid) async {
    final ref = _db.collection('cash_settlements').doc(settlementId);
    final now = DateTime.now().toUtc();
    final dateKey =
        '${now.year.toString().padLeft(4, '0')}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    final statsRef = _db.collection('daily_stats').doc(dateKey);

    await _db.runTransaction((tx) async {
      final snap = await tx.get(ref);
      if (!snap.exists) throw 'التسوية غير موجودة';
      final d = snap.data() ?? <String, dynamic>{};
      final currentStatus = (d['status'] ?? '').toString();
      if (currentStatus == 'settled' || currentStatus == 'verified') {
        return; // already finalized
      }
      final bool isHistorical = d['isHistorical'] == true;
      final bool alreadyCounted = d['statsCounted'] == true;
      final dynamic createdRaw = d['createdAt'];
      final DateTime? createdAtUtc = createdRaw is Timestamp ? createdRaw.toDate().toUtc() : null;
      final bool hasExplicitFlag = d.containsKey('statsCounted');
      final bool isLegacyPreFix = !hasExplicitFlag &&
          (createdAtUtc == null || createdAtUtc.isBefore(kStatsCountedCutoffUtc));
      final bool shouldIncrementStats =
          !isHistorical && !alreadyCounted && !isLegacyPreFix;

      final double totalCollectedYer = (d['totalCollectedYer'] as num?)?.toDouble() ?? 0.0;
      final List<dynamic> orderIds = (d['orderIds'] as List?) ?? const <dynamic>[];

      tx.update(ref, <String, dynamic>{
        'status': 'settled',
        'statsCounted': true,
        'verifiedByUid': verifierUid,
        'settledByUid': verifierUid,
        'verifiedAt': FieldValue.serverTimestamp(),
        'settledAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });

      if (shouldIncrementStats) {
        tx.set(statsRef, <String, dynamic>{
          'date': dateKey,
          'settlementsCount': FieldValue.increment(1),
          'totalCollectedYer': FieldValue.increment(totalCollectedYer),
          'ordersSettledCount': FieldValue.increment(orderIds.length),
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true));
      }
    });
  }

  Future<List<Map<String, dynamic>>> fetchCashSettlements({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db
        .collection('cash_settlements')
        .orderBy('createdAt', descending: true)
        .limit(safeLimit)
        .get();
    return snap.docs.map((d) => <String, dynamic>{'id': d.id, ...d.data()}).toList();
  }

  Future<List<Map<String, dynamic>>> fetchLocalInventory({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db
        .collection('local_inventory')
        .where('status', isEqualTo: 'available')
        .limit(safeLimit)
        .get();
    return snap.docs.map((d) => <String, dynamic>{'id': d.id, ...d.data()}).toList();
  }

  Future<void> addLocalInventoryItem({
    required String sku,
    required String title,
    required double costYer,
    required double resalePriceYer,
    required String sourceOrderId,
    String reason = 'returned',
  }) async {
    final ref = _db.collection('local_inventory').doc();
    await ref.set(<String, dynamic>{
      'itemId': ref.id,
      'sku': sku.trim(),
      'title': title.trim(),
      'costYer': costYer,
      'resalePriceYer': resalePriceYer,
      'status': 'available',
      'sourceOrderId': sourceOrderId.trim(),
      'reason': reason,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> markLocalItemSold(String itemId) async {
    await _db.collection('local_inventory').doc(itemId).update(<String, dynamic>{
      'status': 'sold_locally',
      'soldAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }
}
