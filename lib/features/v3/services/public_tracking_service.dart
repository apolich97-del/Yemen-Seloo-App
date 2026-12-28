import 'package:cloud_firestore/cloud_firestore.dart';
import '../../../core/services/shipping_enrichment_service.dart';
import 'package:hive/hive.dart';

class PublicTrackingService {
  static const String _configBoxName = 'ys_v3_config';
  static const String _bridgeCacheKey = 'shein_bridge_v1';
  static const Duration _cacheTtl = Duration(hours: 24);

  final FirebaseFirestore _db;

  PublicTrackingService({FirebaseFirestore? firestore})
      : _db = firestore ?? FirebaseFirestore.instance;

  /// قراءة إعدادات جسر شي إن وعنوان R2 Worker بحد أقصى قراءة واحدة يومياً عبر Hive.
  Future<Map<String, dynamic>> getSheinBridgeConfigCached({
    bool forceRefresh = false,
  }) async {
    final box = await Hive.openBox<dynamic>(_configBoxName);
    if (!forceRefresh) {
      final cached = box.get(_bridgeCacheKey);
      if (cached is Map) {
        final fetchedAtMs = (cached['_fetchedAtMs'] as num?)?.toInt() ?? 0;
        final ageMs = DateTime.now().millisecondsSinceEpoch - fetchedAtMs;
        if (ageMs >= 0 && ageMs < _cacheTtl.inMilliseconds) {
          return Map<String, dynamic>.from(cached);
        }
      }
    }

    try {
      final snap = await _db.collection('app_config').doc('shein_bridge').get();
      final data = snap.exists
          ? Map<String, dynamic>.from(snap.data() ?? <String, dynamic>{})
          : <String, dynamic>{};
      final sanitized = _sanitizeMap(data);
      sanitized['_fetchedAtMs'] = DateTime.now().millisecondsSinceEpoch;
      await box.put(_bridgeCacheKey, sanitized);
      return sanitized;
    } catch (_) {
      final cached = box.get(_bridgeCacheKey);
      if (cached is Map) return Map<String, dynamic>.from(cached);
      return <String, dynamic>{};
    }
  }

  Future<void> saveSheinBridgeConfig(Map<String, dynamic> config) async {
    final payload = Map<String, dynamic>.from(config)
      ..remove('_fetchedAtMs')
      ..['updatedAt'] = FieldValue.serverTimestamp();
    await _db
        .collection('app_config')
        .doc('shein_bridge')
        .set(payload, SetOptions(merge: true));

    final box = await Hive.openBox<dynamic>(_configBoxName);
    final cached = _sanitizeMap(config)
      ..['_fetchedAtMs'] = DateTime.now().millisecondsSinceEpoch;
    await box.put(_bridgeCacheKey, cached);
  }

  /// بناء سجل تتبع عام مُعقّم تماماً من أرقام الجوال أو العنوان أو الأسعار (Anti-Scraping).
  static Map<String, dynamic> buildSanitizedPayload({
    required String trackingToken,
    required String orderId,
    required String customerName,
    required String city,
    required String status,
    required int totalItemsCount,
    List<String> gshNumbers = const [],
  }) {
    final firstName = customerName.trim().split(RegExp(r'\s+')).firstWhere(
          (e) => e.isNotEmpty,
          orElse: () => 'عميل يمن سيلو',
        );
    final gshLast4 = gshNumbers
        .map((g) => g.trim())
        .where((g) => g.isNotEmpty)
        .map((g) => g.length > 4 ? g.substring(g.length - 4) : g)
        .toList();

    return <String, dynamic>{
      'trackingToken': trackingToken.trim(),
      'orderId': orderId.trim(),
      'customerFirstName': firstName,
      'city': city.trim(),
      'status': status.trim(),
      'statusLabelAr': statusLabelAr(status),
      'gshLast4': gshLast4,
      'totalItemsCount': totalItemsCount,
      'updatedAtIso': DateTime.now().toUtc().toIso8601String(),
    };
  }

  static String statusLabelAr(String status) => switch (status.trim()) {
        'pending_buy' || 'processing' => 'قيد الشراء من شي إن',
        'ordered_shein' => 'تم الرفع والشراء في شي إن',
        'ksa_received' || 'in_transit_to_yemen' => 'في طريق الشحن إلى اليمن',
        'yemen_sorting' || 'sorting' => 'قيد الفرز بمقر يمن سيلو',
        'collected_bag' || 'ready_for_delivery' => 'مُجهّز داخل الكيس للتسليم',
        'out_for_delivery' || 'outForDelivery' => 'خرج مع مندوب التوصيل',
        'delivered' => 'تم التسليم للعميل بنجاح',
        _ => 'قيد المتابعة التشغيلية',
      };

  Future<String> publishSanitizedTracking({
    required String orderId,
    required String customerName,
    required String city,
    required String status,
    required int totalItemsCount,
    List<String> gshNumbers = const [],
    String? existingToken,
  }) async {
    final token = (existingToken != null && existingToken.trim().isNotEmpty)
        ? existingToken.trim()
        : ShippingEnrichmentService().generateSecureTrackingToken(byteLength: 18);

    final sanitized = buildSanitizedPayload(
      trackingToken: token,
      orderId: orderId,
      customerName: customerName,
      city: city,
      status: status,
      totalItemsCount: totalItemsCount,
      gshNumbers: gshNumbers,
    );

    await _db.collection('public_tracking').doc(token).set(<String, dynamic>{
      ...sanitized,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));

    if (orderId.trim().isNotEmpty) {
      await _db.collection('orders').doc(orderId.trim()).set(<String, dynamic>{
        'publicTrackingToken': token,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    }

    return token;
  }

  /// جلب آخر الشحنات الرئيسية (بحد أقصى 50 التزاماً بخطة Spark).
  Future<List<Map<String, dynamic>>> fetchMasterShipments({int limit = 50}) async {
    final safeLimit = limit.clamp(1, 50);
    final snap = await _db
        .collection('master_shipments')
        .orderBy('createdAt', descending: true)
        .limit(safeLimit)
        .get();
    return snap.docs.map((d) => <String, dynamic>{'id': d.id, ...d.data()}).toList();
  }

  Future<String> createMasterShipment({
    required String ksaOfficeName,
    required double totalShippingCostSar,
    required List<String> childShipmentIds,
    String receiptImageUrl = '',
    String status = 'in_transit',
  }) async {
    final ref = _db.collection('master_shipments').doc();
    final safeIds = childShipmentIds.where((e) => e.trim().isNotEmpty).toList();
    final perShipmentSar = safeIds.isEmpty
        ? totalShippingCostSar
        : double.parse((totalShippingCostSar / safeIds.length).toStringAsFixed(2));

    await ref.set(<String, dynamic>{
      'masterId': ref.id,
      'ksaOfficeName': ksaOfficeName.trim(),
      'totalShippingCostSar': totalShippingCostSar,
      'perShipmentSar': perShipmentSar,
      'childShipmentIds': safeIds,
      'receiptImageUrl': receiptImageUrl.trim(),
      'status': status,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    return ref.id;
  }

  Future<void> markMasterArrivedHq(String masterId) async {
    await _db.collection('master_shipments').doc(masterId).update(<String, dynamic>{
      'status': 'arrived_hq',
      'arrivedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  static String buildWhatsAppTrackingMessage({
    required String customerName,
    required String orderId,
    required String trackingToken,
    required String status,
  }) {
    final first = customerName.trim().split(RegExp(r'\s+')).firstWhere(
          (e) => e.isNotEmpty,
          orElse: () => 'عميلنا الكريم',
        );
    final statusAr = statusLabelAr(status);
    return 'أهلاً $first، تحديث طلبك ($orderId) في يمن سيلو:\n'
        'الحالة الحالية: $statusAr\n'
        'رابط التتبع العام الآمن:\n'
        'https://yemen-seloo-app.web.app/?track=$trackingToken';
  }

  static dynamic _sanitizeValue(dynamic v) {
    if (v is Timestamp) return v.toDate().toIso8601String();
    if (v is Map) return _sanitizeMap(Map<String, dynamic>.from(v));
    if (v is List) return v.map(_sanitizeValue).toList();
    return v;
  }

  static Map<String, dynamic> _sanitizeMap(Map<String, dynamic> input) {
    final out = <String, dynamic>{};
    input.forEach((k, v) {
      out[k] = _sanitizeValue(v);
    });
    return out;
  }
}
