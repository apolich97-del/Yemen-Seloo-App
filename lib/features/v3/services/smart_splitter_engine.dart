import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:hive/hive.dart';

class VirtualCoupon {
  const VirtualCoupon({
    required this.id,
    required this.code,
    required this.accountAlias,
    required this.discountRate,
    required this.minSpendSar,
    required this.maxDiscountCapSar,
    this.priority = 1,
    this.isActive = true,
    this.channel = 'web',
    this.notes = '',
  });

  final String id;
  final String code;
  final String accountAlias;
  final double discountRate; // e.g. 0.20 for 20%
  final double minSpendSar;
  final double maxDiscountCapSar;
  final int priority;
  final bool isActive;
  final String channel;
  final String notes;

  factory VirtualCoupon.fromMap(String id, Map<String, dynamic> map) {
    final rawRate = (map['discountRate'] as num?)?.toDouble() ?? 0.0;
    final normalizedRate = rawRate > 1.0 ? (rawRate / 100.0) : rawRate;
    return VirtualCoupon(
      id: id,
      code: (map['code'] ?? id).toString().trim().toUpperCase(),
      accountAlias: (map['accountAlias'] ?? map['accountTag'] ?? 'حساب 1').toString().trim(),
      discountRate: normalizedRate.clamp(0.0, 0.90),
      minSpendSar: (map['minSpendSar'] as num?)?.toDouble() ?? 0.0,
      maxDiscountCapSar: (map['maxDiscountCapSar'] as num?)?.toDouble() ?? 0.0,
      priority: (map['priority'] as num?)?.toInt() ?? 1,
      isActive: map['isActive'] != false,
      channel: (map['channel'] ?? 'web').toString().trim(),
      notes: (map['notes'] ?? '').toString().trim(),
    );
  }

  Map<String, dynamic> toMap() => <String, dynamic>{
        'code': code,
        'accountAlias': accountAlias,
        'discountRate': discountRate,
        'minSpendSar': minSpendSar,
        'maxDiscountCapSar': maxDiscountCapSar,
        'priority': priority,
        'isActive': isActive,
        'channel': channel,
        'notes': notes,
      };
}

class SplittableCartItem {
  const SplittableCartItem({
    required this.sku,
    required this.title,
    required this.unitPriceSar,
    required this.qty,
    this.orderId = '',
    this.customerName = '',
    this.isCouponEligible = true,
    this.isCustom = false,
    this.size = '',
  });

  final String sku;
  final String title;
  final double unitPriceSar;
  final int qty;
  final String orderId;
  final String customerName;
  final bool isCouponEligible;
  final bool isCustom;
  final String size;

  int get lineHalalas => (unitPriceSar * qty * 100).round();
  double get lineTotalSar => lineHalalas / 100.0;

  Map<String, dynamic> toMap() => <String, dynamic>{
        'sku': sku,
        'title': title,
        'unitPriceSar': unitPriceSar,
        'qty': qty,
        'orderId': orderId,
        'customerName': customerName,
        'isCouponEligible': isCouponEligible,
        'isCustom': isCustom,
        'size': size,
      };
}

class AccountBuyingBucket {
  const AccountBuyingBucket({
    required this.accountAlias,
    required this.couponCode,
    required this.items,
    required this.subtotalSar,
    required this.discountSar,
    required this.netSar,
    required this.meetsMinSpend,
    this.minSpendShortfallSar = 0,
  });

  final String accountAlias;
  final String couponCode;
  final List<SplittableCartItem> items;
  final double subtotalSar;
  final double discountSar;
  final double netSar;
  final bool meetsMinSpend;
  final double minSpendShortfallSar;

  int get totalQty => items.fold<int>(0, (s, e) => s + e.qty);
}

class SplitPlanResult {
  const SplitPlanResult({
    required this.buckets,
    required this.excludedItems,
    required this.grossSar,
    required this.totalDiscountSar,
    required this.netSar,
  });

  final List<AccountBuyingBucket> buckets;
  final List<SplittableCartItem> excludedItems;
  final double grossSar;
  final double totalDiscountSar;
  final double netSar;
}

class SmartSplitterEngine {
  /// محرك التقسيم الذكي (بالهللات الدقيقة) لتوزيع القطع المؤهلة على الكوبونات
  /// لتحقيق أعلى توفير مع عزل القطع غير المؤهلة (عناصر أخرى) في سلة مستقلة.
  static SplitPlanResult optimizeSplitting({
    required List<SplittableCartItem> items,
    required List<VirtualCoupon> coupons,
    String mode = 'max_savings', // 'max_savings' | 'priority'
  }) {
    final excluded = <SplittableCartItem>[];
    final eligible = <SplittableCartItem>[];

    for (final item in items) {
      if (item.unitPriceSar <= 0 || item.qty <= 0) continue;
      if (!item.isCouponEligible) {
        excluded.add(item);
      } else {
        eligible.add(item);
      }
    }

    final activeCoupons = coupons.where((c) => c.isActive && c.discountRate > 0).toList();
    if (activeCoupons.isEmpty || eligible.isEmpty) {
      final excludedHalalas = excluded.fold<int>(0, (s, e) => s + e.lineHalalas);
      final eligibleHalalas = eligible.fold<int>(0, (s, e) => s + e.lineHalalas);
      final grossHalalas = eligibleHalalas + excludedHalalas;
      final buckets = <AccountBuyingBucket>[
        if (eligible.isNotEmpty)
          AccountBuyingBucket(
            accountAlias: 'سلة بدون كوبون',
            couponCode: 'NO_COUPON',
            items: eligible,
            subtotalSar: eligibleHalalas / 100.0,
            discountSar: 0,
            netSar: eligibleHalalas / 100.0,
            meetsMinSpend: true,
          ),
      ];
      return SplitPlanResult(
        buckets: buckets,
        excludedItems: excluded,
        grossSar: grossHalalas / 100.0,
        totalDiscountSar: 0,
        netSar: grossHalalas / 100.0,
      );
    }

    activeCoupons.sort((a, b) {
      if (mode == 'priority') {
        final p = a.priority.compareTo(b.priority);
        if (p != 0) return p;
      }
      final r = b.discountRate.compareTo(a.discountRate);
      if (r != 0) return r;
      return b.maxDiscountCapSar.compareTo(a.maxDiscountCapSar);
    });

    // ترتيب القطع من الأغلى للأرخص لتعظيم ملء الحد الأدنى وأعلى خصم
    final sortedItems = List<SplittableCartItem>.from(eligible)
      ..sort((a, b) => b.lineHalalas.compareTo(a.lineHalalas));

    final allocated = <int, List<SplittableCartItem>>{
      for (int i = 0; i < activeCoupons.length; i++) i: <SplittableCartItem>[],
    };
    final sumsHalalas = List<int>.filled(activeCoupons.length, 0);
    final overflow = <SplittableCartItem>[];

    for (final item in sortedItems) {
      int bestIdx = -1;
      int bestMarginalGain = -1;

      for (int i = 0; i < activeCoupons.length; i++) {
        final c = activeCoupons[i];
        final capHalalas = c.maxDiscountCapSar > 0
            ? (c.maxDiscountCapSar * 100).round()
            : 100000000;
        final beforeDiscount = min(
          (sumsHalalas[i] * c.discountRate).round(),
          capHalalas,
        );
        final afterSum = sumsHalalas[i] + item.lineHalalas;
        final afterDiscount = min(
          (afterSum * c.discountRate).round(),
          capHalalas,
        );
        final gain = afterDiscount - beforeDiscount;

        // أولوية للكوبون الذي لم يكتمل سقفه أو ما زال دون الحد الأدنى
        final minHalalas = (c.minSpendSar * 100).round();
        final bonusScore = (sumsHalalas[i] < minHalalas && c.minSpendSar > 0) ? 1000 : 0;

        if (gain > 0 && (gain + bonusScore) > bestMarginalGain) {
          bestMarginalGain = gain + bonusScore;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        allocated[bestIdx]!.add(item);
        sumsHalalas[bestIdx] += item.lineHalalas;
      } else {
        overflow.add(item);
      }
    }

    final buckets = <AccountBuyingBucket>[];
    int totalDiscountHalalas = 0;

    for (int i = 0; i < activeCoupons.length; i++) {
      final bucketItems = allocated[i]!;
      if (bucketItems.isEmpty) continue;

      final c = activeCoupons[i];
      final sumH = sumsHalalas[i];
      final minH = (c.minSpendSar * 100).round();
      final meetsMin = sumH >= minH;
      final capH = c.maxDiscountCapSar > 0
          ? (c.maxDiscountCapSar * 100).round()
          : 100000000;

      final discH = meetsMin
          ? min((sumH * c.discountRate).round(), capH)
          : 0;

      totalDiscountHalalas += discH;
      buckets.add(
        AccountBuyingBucket(
          accountAlias: c.accountAlias,
          couponCode: c.code,
          items: bucketItems,
          subtotalSar: sumH / 100.0,
          discountSar: discH / 100.0,
          netSar: (sumH - discH) / 100.0,
          meetsMinSpend: meetsMin,
          minSpendShortfallSar: meetsMin ? 0 : (minH - sumH) / 100.0,
        ),
      );
    }

    if (overflow.isNotEmpty) {
      final overH = overflow.fold<int>(0, (s, e) => s + e.lineHalalas);
      buckets.add(
        AccountBuyingBucket(
          accountAlias: 'فائض بدون كوبون',
          couponCode: 'NO_COUPON',
          items: overflow,
          subtotalSar: overH / 100.0,
          discountSar: 0,
          netSar: overH / 100.0,
          meetsMinSpend: true,
        ),
      );
    }

    final grossHalalas = items
        .where((e) => e.unitPriceSar > 0 && e.qty > 0)
        .fold<int>(0, (s, e) => s + e.lineHalalas);

    return SplitPlanResult(
      buckets: buckets,
      excludedItems: excluded,
      grossSar: grossHalalas / 100.0,
      totalDiscountSar: totalDiscountHalalas / 100.0,
      netSar: (grossHalalas - totalDiscountHalalas) / 100.0,
    );
  }
}

class SmartSplitterFirestoreService {
  static const String _boxName = 'ys_v3_coupons';
  final FirebaseFirestore _db;

  SmartSplitterFirestoreService({FirebaseFirestore? firestore})
      : _db = firestore ?? FirebaseFirestore.instance;

  Future<Box<dynamic>> _openBox() => Hive.openBox<dynamic>(_boxName);

  Future<List<VirtualCoupon>> fetchCoupons({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db
        .collection('virtual_coupons')
        .limit(safeLimit)
        .get();
    final list = snap.docs
        .map((d) => VirtualCoupon.fromMap(d.id, d.data()))
        .toList();
    final box = await _openBox();
    await box.put(
      'coupons_cache',
      list.map((c) => <String, dynamic>{'id': c.id, ...c.toMap()}).toList(),
    );
    return list;
  }

  Future<List<VirtualCoupon>> getCachedCoupons() async {
    final box = await _openBox();
    final raw = box.get('coupons_cache');
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((m) {
          final map = Map<String, dynamic>.from(m);
          final id = (map['id'] ?? map['code'] ?? '').toString();
          return VirtualCoupon.fromMap(id, map);
        })
        .toList();
  }

  Future<void> saveCoupon(VirtualCoupon coupon) async {
    final docId = coupon.id.trim().isEmpty
        ? coupon.code.toUpperCase()
        : coupon.id.trim();
    await _db.collection('virtual_coupons').doc(docId).set(<String, dynamic>{
      ...coupon.toMap(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }

  Future<void> deleteCoupon(String couponId) async {
    await _db.collection('virtual_coupons').doc(couponId).delete();
  }

  Future<String> createBuyingBatch({
    required AccountBuyingBucket bucket,
    required List<String> orderIds,
    String gshNumber = '',
  }) async {
    final ref = _db.collection('buying_batches').doc();
    final uniqueOrderIds =
        orderIds.map((e) => e.trim()).where((e) => e.isNotEmpty).toSet().toList();
    final batch = _db.batch();
    batch.set(ref, <String, dynamic>{
      'batchId': ref.id,
      'accountAlias': bucket.accountAlias,
      'couponCode': bucket.couponCode,
      'subtotalSar': bucket.subtotalSar,
      'discountSar': bucket.discountSar,
      'netSar': bucket.netSar,
      'totalQty': bucket.totalQty,
      'orderIds': uniqueOrderIds,
      'gshNumber': gshNumber.trim().toUpperCase(),
      'items': bucket.items.map((e) => e.toMap()).toList(),
      'status': gshNumber.trim().isNotEmpty ? 'ordered' : 'planned',
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    for (final oid in uniqueOrderIds) {
      batch.update(_db.collection('orders').doc(oid), <String, dynamic>{
        'buyingBatchId': ref.id,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    return ref.id;
  }

  Future<List<Map<String, dynamic>>> fetchBuyingBatches({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db
        .collection('buying_batches')
        .orderBy('createdAt', descending: true)
        .limit(safeLimit)
        .get();
    return snap.docs.map((d) => <String, dynamic>{'id': d.id, ...d.data()}).toList();
  }
}
