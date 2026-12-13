import 'package:cloud_firestore/cloud_firestore.dart';

import '../../features/v3/services/public_tracking_service.dart';

/// بوابة مندوبي VIP (VIP Delegate) والماسح الذكي:
/// - الحد الافتراضي للترقية يُقرأ بكاش آمن من `app_config/shein_bridge.vipScannerThresholdSar` (افتراضي 500 ر.س).
/// - زيادة إجمالي المشتريات `totalPurchasedSar` تتم عبر `FieldValue.increment` عند اكتمال/تسوية الطلب.
class VipDelegateService {
  VipDelegateService({
    FirebaseFirestore? db,
    PublicTrackingService? trackingConfig,
  })  : _db = db ?? FirebaseFirestore.instance,
        _trackingConfig = trackingConfig;

  static const double defaultVipScannerThresholdSar = 500.0;

  static const Set<String> scannerEligibleStaffRoles = <String>{
    'admin',
    'manager',
    'owner',
    'cs',
    'support',
    'splitter',
    'divider',
    'couponer',
    'uploader',
  };

  static const Set<String> settlementAuthorizedRoles = <String>{
    'admin',
    'manager',
    'owner',
    'accountant',
    'accounting',
  };

  final FirebaseFirestore _db;
  final PublicTrackingService? _trackingConfig;

  PublicTrackingService get _cfg =>
      _trackingConfig ?? PublicTrackingService(firestore: _db);

  static double parseThresholdSar(Map<String, dynamic>? cfg) {
    final dynamic raw = cfg?['vipScannerThresholdSar'];
    if (raw is num) {
      final double v = raw.toDouble();
      if (v.isFinite && v > 0) return v;
    }
    final double? parsed = double.tryParse('${raw ?? ''}'.trim());
    if (parsed != null && parsed.isFinite && parsed > 0) return parsed;
    return defaultVipScannerThresholdSar;
  }

  static double remainingToVipSar({
    required double totalPurchasedSar,
    required double thresholdSar,
  }) {
    final double safeTotal =
        totalPurchasedSar.isFinite && totalPurchasedSar > 0
            ? totalPurchasedSar
            : 0.0;
    final double safeThreshold =
        thresholdSar.isFinite && thresholdSar > 0
            ? thresholdSar
            : defaultVipScannerThresholdSar;
    final double diff = safeThreshold - safeTotal;
    return diff > 0 ? double.parse(diff.toStringAsFixed(2)) : 0.0;
  }

  static double progressRatio({
    required double totalPurchasedSar,
    required double thresholdSar,
  }) {
    final double safeThreshold =
        thresholdSar.isFinite && thresholdSar > 0
            ? thresholdSar
            : defaultVipScannerThresholdSar;
    final double safeTotal =
        totalPurchasedSar.isFinite && totalPurchasedSar > 0
            ? totalPurchasedSar
            : 0.0;
    return (safeTotal / safeThreshold).clamp(0.0, 1.0);
  }

  static bool isStaffEligible({
    required String role,
    List<String> roles = const <String>[],
  }) {
    if (scannerEligibleStaffRoles.contains(role.trim())) return true;
    return roles.any((r) => scannerEligibleStaffRoles.contains(r.trim()));
  }

  static bool canAccessScannerFromUserData(
    Map<String, dynamic>? data, {
    String fallbackRole = 'customer',
    List<String> fallbackRoles = const <String>[],
  }) {
    final String docRole = ((data?['role'] as String?) ?? fallbackRole).trim();
    final List<String> docRoles = data?['roles'] is List
        ? (data!['roles'] as List).map((e) => e.toString().trim()).toList()
        : fallbackRoles;
    if (isStaffEligible(role: docRole, roles: docRoles)) return true;
    return data?['isScannerUnlocked'] == true;
  }

  static bool isApprovedDelegateFromUserData(Map<String, dynamic>? data) {
    if (data == null) return false;
    return data['isScannerUnlocked'] == true ||
        '${data['customerTier'] ?? ''}'.trim() == 'vip_delegate';
  }

  Future<double> getVipScannerThresholdSar({bool forceRefresh = false}) async {
    final Map<String, dynamic> cfg = await _cfg.getSheinBridgeConfigCached(
      forceRefresh: forceRefresh,
    );
    return parseThresholdSar(cfg);
  }

  Future<void> saveVipScannerThresholdSar(double thresholdSar) async {
    final double safe = thresholdSar > 0
        ? thresholdSar
        : defaultVipScannerThresholdSar;
    await _cfg.saveSheinBridgeConfig(<String, dynamic>{
      'vipScannerThresholdSar': safe,
    });
  }

  /// زيادة `totalPurchasedSar` في وثيقة العميل عبر `FieldValue.increment`
  /// عند اكتمال أو تسوية الطلب بواسطة `admin` أو `accountant`.
  Future<bool> incrementTotalPurchasedSar({
    required String userId,
    required double amountSar,
    String? orderId,
  }) async {
    final String uid = userId.trim();
    if (uid.isEmpty || uid.startsWith('external_')) return false;
    if (!amountSar.isFinite || amountSar <= 0) return false;

    final double safeAmount = double.parse(amountSar.toStringAsFixed(2));
    final DocumentReference<Map<String, dynamic>> userRef =
        _db.collection('users').doc(uid);

    if (orderId != null && orderId.trim().isNotEmpty) {
      final DocumentReference<Map<String, dynamic>> orderRef =
          _db.collection('orders').doc(orderId.trim());
      try {
        bool alreadyCredited = false;
        await _db.runTransaction((Transaction tx) async {
          final orderSnap = await tx.get(orderRef);
          if (orderSnap.exists &&
              orderSnap.data()?['vipPurchaseCredited'] == true) {
            alreadyCredited = true;
            return;
          }
          tx.set(
            userRef,
            <String, dynamic>{
              'totalPurchasedSar': FieldValue.increment(safeAmount),
              'updatedAt': FieldValue.serverTimestamp(),
            },
            SetOptions(merge: true),
          );
          if (orderSnap.exists) {
            tx.update(orderRef, <String, dynamic>{
              'vipPurchaseCredited': true,
              'updatedAt': FieldValue.serverTimestamp(),
            });
          }
        });
        return !alreadyCredited;
      } catch (_) {
        return false;
      }
    }

    await userRef.set(
      <String, dynamic>{
        'totalPurchasedSar': FieldValue.increment(safeAmount),
        'updatedAt': FieldValue.serverTimestamp(),
      },
      SetOptions(merge: true),
    );
    return true;
  }

  /// اعتماد العميل كمندوب VIP وفتح الماسح الذكي.
  Future<void> approveVipDelegate({
    required String targetUid,
    required String approvedByUid,
  }) async {
    await _db.collection('users').doc(targetUid).update(<String, dynamic>{
      'customerTier': 'vip_delegate',
      'isScannerUnlocked': true,
      'delegateBadgeApprovedBy': approvedByUid.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// إلغاء ميزة الماسح فوراً (يُغلق الماسح مباشرة عبر المستمع الدائم عند العميل).
  Future<void> revokeScannerAccess({
    required String targetUid,
  }) async {
    await _db.collection('users').doc(targetUid).update(<String, dynamic>{
      'isScannerUnlocked': false,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }
}
