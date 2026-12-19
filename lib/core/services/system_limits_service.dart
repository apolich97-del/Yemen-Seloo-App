import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive/hive.dart';
import 'package:uuid/uuid.dart';

import 'vip_delegate_service.dart';

enum UsageQuotaTier {
  guest,
  newCustomer,
  activeCustomer,
  vipDelegate,
  staff,
}

/// حدود النظام المركزية المخزّنة في `app_config/system_limits`.
class SystemLimitsConfig {
  const SystemLimitsConfig({
    this.guestMaxChecksPer24h = 3,
    this.guestMaxItems = 10,
    this.guestMaxTotalSar = 300.0,
    this.newCustomerMaxChecksPerDay = 3,
    this.newCustomerMaxItems = 10,
    this.newCustomerMaxTotalSar = 300.0,
    this.activeCustomerMaxChecksPerDay = 10,
    this.activeCustomerMaxItems = 25,
    this.activeCustomerMaxTotalSar = 1000.0,
    this.goldenTrialHours = 48,
    this.goldenTrialMaxUses = 3,
    this.defaultBubbleSizeDp = 56,
    this.defaultBubbleOpacity = 0.85,
    this.walletAutoRefundHours = 48,
    this.walletMinUseSar = 0.0,
    this.vipScannerThresholdSar =
        VipDelegateService.defaultVipScannerThresholdSar,
  });

  final int guestMaxChecksPer24h;
  final int guestMaxItems;
  final double guestMaxTotalSar;

  final int newCustomerMaxChecksPerDay;
  final int newCustomerMaxItems;
  final double newCustomerMaxTotalSar;

  final int activeCustomerMaxChecksPerDay;
  final int activeCustomerMaxItems;
  final double activeCustomerMaxTotalSar;

  final int goldenTrialHours;
  final int goldenTrialMaxUses;

  final int defaultBubbleSizeDp;
  final double defaultBubbleOpacity;

  final int walletAutoRefundHours;
  final double walletMinUseSar;
  final double vipScannerThresholdSar;

  static const SystemLimitsConfig defaults = SystemLimitsConfig();

  static int _toInt(dynamic raw, int fallback, {int min = 1, int max = 10000}) {
    final int? parsed =
        raw is num ? raw.toInt() : int.tryParse('${raw ?? ''}'.trim());
    if (parsed == null) return fallback;
    return parsed.clamp(min, max);
  }

  static double _toDouble(
    dynamic raw,
    double fallback, {
    double min = 0.0,
    double max = 1000000.0,
  }) {
    final double? parsed =
        raw is num ? raw.toDouble() : double.tryParse('${raw ?? ''}'.trim());
    if (parsed == null || !parsed.isFinite) return fallback;
    return parsed.clamp(min, max).toDouble();
  }

  factory SystemLimitsConfig.fromMap(Map<String, dynamic>? raw) {
    if (raw == null || raw.isEmpty) return defaults;
    return SystemLimitsConfig(
      guestMaxChecksPer24h:
          _toInt(raw['guestMaxChecksPer24h'], 3, min: 1, max: 100),
      guestMaxItems: _toInt(raw['guestMaxItems'], 10, min: 1, max: 200),
      guestMaxTotalSar:
          _toDouble(raw['guestMaxTotalSar'], 300.0, min: 10.0, max: 50000.0),
      newCustomerMaxChecksPerDay:
          _toInt(raw['newCustomerMaxChecksPerDay'], 3, min: 1, max: 100),
      newCustomerMaxItems:
          _toInt(raw['newCustomerMaxItems'], 10, min: 1, max: 200),
      newCustomerMaxTotalSar: _toDouble(
          raw['newCustomerMaxTotalSar'], 300.0,
          min: 10.0, max: 50000.0),
      activeCustomerMaxChecksPerDay:
          _toInt(raw['activeCustomerMaxChecksPerDay'], 10, min: 1, max: 200),
      activeCustomerMaxItems:
          _toInt(raw['activeCustomerMaxItems'], 25, min: 1, max: 200),
      activeCustomerMaxTotalSar: _toDouble(
          raw['activeCustomerMaxTotalSar'], 1000.0,
          min: 10.0, max: 100000.0),
      goldenTrialHours: _toInt(raw['goldenTrialHours'], 48, min: 1, max: 720),
      goldenTrialMaxUses:
          _toInt(raw['goldenTrialMaxUses'], 3, min: 0, max: 50),
      defaultBubbleSizeDp:
          _toInt(raw['defaultBubbleSizeDp'], 56, min: 40, max: 80),
      defaultBubbleOpacity:
          _toDouble(raw['defaultBubbleOpacity'], 0.85, min: 0.20, max: 0.90),
      walletAutoRefundHours:
          _toInt(raw['walletAutoRefundHours'], 48, min: 1, max: 240),
      walletMinUseSar:
          _toDouble(raw['walletMinUseSar'], 0.0, min: 0.0, max: 10000.0),
      vipScannerThresholdSar: _toDouble(
        raw['vipScannerThresholdSar'],
        VipDelegateService.defaultVipScannerThresholdSar,
        min: 1.0,
        max: 100000.0,
      ),
    );
  }

  Map<String, dynamic> toMap() => <String, dynamic>{
        'guestMaxChecksPer24h': guestMaxChecksPer24h,
        'guestMaxItems': guestMaxItems,
        'guestMaxTotalSar': guestMaxTotalSar,
        'newCustomerMaxChecksPerDay': newCustomerMaxChecksPerDay,
        'newCustomerMaxItems': newCustomerMaxItems,
        'newCustomerMaxTotalSar': newCustomerMaxTotalSar,
        'activeCustomerMaxChecksPerDay': activeCustomerMaxChecksPerDay,
        'activeCustomerMaxItems': activeCustomerMaxItems,
        'activeCustomerMaxTotalSar': activeCustomerMaxTotalSar,
        'goldenTrialHours': goldenTrialHours,
        'goldenTrialMaxUses': goldenTrialMaxUses,
        'defaultBubbleSizeDp': defaultBubbleSizeDp,
        'defaultBubbleOpacity': double.parse(
          defaultBubbleOpacity.toStringAsFixed(2),
        ),
        'walletAutoRefundHours': walletAutoRefundHours,
        'walletMinUseSar': walletMinUseSar,
        'vipScannerThresholdSar': vipScannerThresholdSar,
      };
}

class GoldenTrialStatus {
  const GoldenTrialStatus({
    required this.isUnlimited,
    required this.isTrialActive,
    required this.usesLeft,
    required this.hoursRemaining,
    required this.lockedReason,
  });

  final bool isUnlimited;
  final bool isTrialActive;
  final int usesLeft;
  final int hoursRemaining;
  final String lockedReason;

  bool get canUseFloatingScanner => isUnlimited || isTrialActive;
}

/// خدمة قراءة وحفظ حدود النظام + تقييم الحصص والتجربة الذهبية (48 ساعة / 3 محاولات).
class SystemLimitsService {
  SystemLimitsService({FirebaseFirestore? db}) : _db = db;

  static const String _boxName = 'ys_v3_config';
  static const String _cacheKey = 'system_limits_v1';
  static const String _guestDeviceKey = 'seloo_guest_device_id';
  static const Duration _cacheTtl = Duration(hours: 24);

  static const String lockedScannerMessage =
      'الماسح العائم حصري لمناديب يمن سيلو المعتمدين. واصل طلبك لتنضم للنخبة!';

  final FirebaseFirestore? _db;

  FirebaseFirestore get _firestore => _db ?? FirebaseFirestore.instance;

  Future<SystemLimitsConfig> getLimitsCached({bool forceRefresh = false}) async {
    try {
      final Box<dynamic> box = await Hive.openBox<dynamic>(_boxName);
      if (!forceRefresh) {
        final dynamic cached = box.get(_cacheKey);
        if (cached is Map) {
          final int fetchedAt = (cached['_fetchedAtMs'] as num?)?.toInt() ?? 0;
          final int age = DateTime.now().millisecondsSinceEpoch - fetchedAt;
          if (age >= 0 && age < _cacheTtl.inMilliseconds) {
            return SystemLimitsConfig.fromMap(
              Map<String, dynamic>.from(cached),
            );
          }
        }
      }

      if (FirebaseAuth.instance.currentUser == null) {
        return SystemLimitsConfig.defaults;
      }
      final DocumentSnapshot<Map<String, dynamic>> snap =
          await _firestore.collection('app_config').doc('system_limits').get();
      if (snap.exists && snap.data() != null) {
        final Map<String, dynamic> data =
            Map<String, dynamic>.from(snap.data()!);
        final SystemLimitsConfig cfg = SystemLimitsConfig.fromMap(data);
        final Map<String, dynamic> clean = cfg.toMap()
          ..['_fetchedAtMs'] = DateTime.now().millisecondsSinceEpoch;
        await box.put(_cacheKey, clean);
        try {
          await GetStorage().write(
            'seloo_system_limits_sync_v1',
            jsonEncode(cfg.toMap()),
          );
        } catch (_) {}
        return cfg;
      }
    } catch (_) {
      try {
        final Box<dynamic> box = await Hive.openBox<dynamic>(_boxName);
        final dynamic cached = box.get(_cacheKey);
        if (cached is Map) {
          return SystemLimitsConfig.fromMap(Map<String, dynamic>.from(cached));
        }
      } catch (_) {}
    }
    return SystemLimitsConfig.defaults;
  }

  /// حفظ قراءة سريعة من GetStorage لاستخدامات متزامنة (مثل تهيئة الحساب الجديد).
  static SystemLimitsConfig loadCachedSync() {
    try {
      final dynamic raw = GetStorage().read('seloo_system_limits_sync_v1');
      if (raw is String && raw.trim().isNotEmpty) {
        final dynamic decoded = jsonDecode(raw);
        if (decoded is Map) {
          return SystemLimitsConfig.fromMap(Map<String, dynamic>.from(decoded));
        }
      } else if (raw is Map) {
        return SystemLimitsConfig.fromMap(Map<String, dynamic>.from(raw));
      }
    } catch (_) {}
    return SystemLimitsConfig.defaults;
  }

  Future<void> saveLimits(SystemLimitsConfig config) async {
    final Map<String, dynamic> payload = config.toMap()
      ..['updatedAt'] = FieldValue.serverTimestamp();
    await _firestore
        .collection('app_config')
        .doc('system_limits')
        .set(payload, SetOptions(merge: true));

    // مزامنة حد VIP مع app_config/shein_bridge أيضاً للحفاظ على التوافق الكامل
    await _firestore.collection('app_config').doc('shein_bridge').set(
      <String, dynamic>{
        'vipScannerThresholdSar': config.vipScannerThresholdSar,
        'updatedAt': FieldValue.serverTimestamp(),
      },
      SetOptions(merge: true),
    );

    try {
      await GetStorage().write(
        'seloo_system_limits_sync_v1',
        jsonEncode(config.toMap()),
      );
      final Box<dynamic> box = await Hive.openBox<dynamic>(_boxName);
      final Map<String, dynamic> cached = config.toMap()
        ..['_fetchedAtMs'] = DateTime.now().millisecondsSinceEpoch;
      await box.put(_cacheKey, cached);
    } catch (_) {}
  }

  static String getOrCreateGuestDeviceId() {
    try {
      final GetStorage box = GetStorage();
      final String existing = (box.read(_guestDeviceKey) ?? '').toString().trim();
      if (existing.length >= 8) return existing;
      final String created = 'ysd_${const Uuid().v4().replaceAll('-', '')}';
      box.write(_guestDeviceKey, created);
      return created;
    } catch (_) {
      return 'ysd_fallback_${DateTime.now().millisecondsSinceEpoch}';
    }
  }

  static UsageQuotaTier resolveTier(
    Map<String, dynamic>? userData, {
    bool isSignedIn = false,
    String fallbackRole = 'customer',
    List<String> fallbackRoles = const <String>[],
  }) {
    final String role = ((userData?['role'] as String?) ?? fallbackRole).trim();
    final List<String> roles = userData?['roles'] is List
        ? (userData!['roles'] as List).map((dynamic e) => '$e'.trim()).toList()
        : fallbackRoles;
    if (VipDelegateService.isStaffEligible(role: role, roles: roles)) {
      return UsageQuotaTier.staff;
    }
    if (!isSignedIn && userData == null) {
      return UsageQuotaTier.guest;
    }
    if (VipDelegateService.isApprovedDelegateFromUserData(userData)) {
      return UsageQuotaTier.vipDelegate;
    }
    final double totalPurchased =
        (userData?['totalPurchasedSar'] as num?)?.toDouble() ?? 0.0;
    final bool hasPaidOrder = userData?['hasPaidOrder'] == true;
    if (hasPaidOrder || totalPurchased > 0) {
      return UsageQuotaTier.activeCustomer;
    }
    return UsageQuotaTier.newCustomer;
  }

  static DateTime? parseTimestamp(dynamic raw) {
    if (raw == null) return null;
    if (raw is Timestamp) return raw.toDate();
    if (raw is DateTime) return raw;
    if (raw is String) return DateTime.tryParse(raw);
    if (raw is num) {
      return DateTime.fromMillisecondsSinceEpoch(raw.toInt());
    }
    return null;
  }

  static GoldenTrialStatus evaluateGoldenTrial(
    Map<String, dynamic>? userData, {
    bool isSignedIn = false,
    String fallbackRole = 'customer',
    List<String> fallbackRoles = const <String>[],
    SystemLimitsConfig limits = SystemLimitsConfig.defaults,
    DateTime? now,
  }) {
    final UsageQuotaTier tier = resolveTier(
      userData,
      isSignedIn: isSignedIn,
      fallbackRole: fallbackRole,
      fallbackRoles: fallbackRoles,
    );
    if (tier == UsageQuotaTier.staff || tier == UsageQuotaTier.vipDelegate) {
      return GoldenTrialStatus(
        isUnlimited: true,
        isTrialActive: true,
        usesLeft: limits.goldenTrialMaxUses,
        hoursRemaining: limits.goldenTrialHours,
        lockedReason: '',
      );
    }
    if (tier == UsageQuotaTier.guest || userData == null) {
      return const GoldenTrialStatus(
        isUnlimited: false,
        isTrialActive: false,
        usesLeft: 0,
        hoursRemaining: 0,
        lockedReason: lockedScannerMessage,
      );
    }

    final int usesLeft =
        (userData['goldenTrialUsesLeft'] as num?)?.toInt() ?? 0;
    final DateTime? startedAt =
        parseTimestamp(userData['trialStartedAt']) ??
            parseTimestamp(userData['createdAt']);
    final DateTime current = now ?? DateTime.now();

    if (startedAt == null || usesLeft <= 0) {
      return const GoldenTrialStatus(
        isUnlimited: false,
        isTrialActive: false,
        usesLeft: 0,
        hoursRemaining: 0,
        lockedReason: lockedScannerMessage,
      );
    }

    final DateTime expiresAt =
        startedAt.add(Duration(hours: limits.goldenTrialHours));
    final Duration diff = expiresAt.difference(current);
    if (diff <= Duration.zero) {
      return const GoldenTrialStatus(
        isUnlimited: false,
        isTrialActive: false,
        usesLeft: 0,
        hoursRemaining: 0,
        lockedReason: lockedScannerMessage,
      );
    }

    return GoldenTrialStatus(
      isUnlimited: false,
      isTrialActive: true,
      usesLeft: usesLeft,
      hoursRemaining: diff.inHours + (diff.inMinutes % 60 > 0 ? 1 : 0),
      lockedReason: '',
    );
  }

  /// التحقق المسبق في العميل من حد القطع والإجمالي حسب شريحة المستخدم.
  static String? checkCartAgainstLimits({
    required UsageQuotaTier tier,
    required int itemCount,
    required double webTotalSar,
    SystemLimitsConfig limits = SystemLimitsConfig.defaults,
  }) {
    if (tier == UsageQuotaTier.staff || tier == UsageQuotaTier.vipDelegate) {
      return null;
    }
    final int maxItems;
    final double maxSar;
    final String label;
    switch (tier) {
      case UsageQuotaTier.guest:
        maxItems = limits.guestMaxItems;
        maxSar = limits.guestMaxTotalSar;
        label = 'حساب الزائر';
        break;
      case UsageQuotaTier.newCustomer:
        maxItems = limits.newCustomerMaxItems;
        maxSar = limits.newCustomerMaxTotalSar;
        label = 'الحساب الجديد';
        break;
      case UsageQuotaTier.activeCustomer:
        maxItems = limits.activeCustomerMaxItems;
        maxSar = limits.activeCustomerMaxTotalSar;
        label = 'العميل النشط';
        break;
      case UsageQuotaTier.vipDelegate:
      case UsageQuotaTier.staff:
        return null;
    }

    if (itemCount > maxItems) {
      return 'الحد الأقصى للقطع في $label هو $maxItems قطعة — أرسل الطلب لخدمة العملاء للتسعير.';
    }
    if (webTotalSar > maxSar + 0.01) {
      return 'الحد الأقصى للسلة في $label هو ${maxSar.toStringAsFixed(0)} ر.س — أرسل الطلب لخدمة العملاء للتسعير.';
    }
    return null;
  }
}
