import 'package:cloud_firestore/cloud_firestore.dart';

/// إعدادات الإشعارات ومفاتيح التحكم بواتساب الآلي (`system_settings/notifications`).
class NotificationSettings {
  static const int defaultMonthlyLimit = 1000;

  final bool autoResetPinEnabled;
  final bool autoOrderStatusEnabled;
  final bool autoStaffAlertsEnabled;
  final int monthlyAutoWhatsappCount;
  final int monthlyAutoWhatsappLimit;
  final String currentMonth; // YYYY-MM

  const NotificationSettings({
    this.autoResetPinEnabled = false,
    this.autoOrderStatusEnabled = false,
    this.autoStaffAlertsEnabled = false,
    this.monthlyAutoWhatsappCount = 0,
    this.monthlyAutoWhatsappLimit = defaultMonthlyLimit,
    required this.currentMonth,
  });

  static String currentMonthKey([DateTime? now]) {
    final dt = (now ?? DateTime.now()).toUtc();
    final m = dt.month.toString().padLeft(2, '0');
    return '${dt.year}-$m';
  }

  static NotificationSettings defaults([DateTime? now]) => NotificationSettings(
        currentMonth: currentMonthKey(now),
      );

  factory NotificationSettings.fromMap(
    Map<String, dynamic>? raw, {
    DateTime? now,
  }) {
    final thisMonth = currentMonthKey(now);
    if (raw == null || raw.isEmpty) {
      return NotificationSettings(currentMonth: thisMonth);
    }
    final storedMonth = '${raw['currentMonth'] ?? ''}'.trim();
    final rolledOver = storedMonth != thisMonth;
    final rawCount = (raw['monthlyAutoWhatsappCount'] as num?)?.toInt() ?? 0;
    final rawLimit =
        (raw['monthlyAutoWhatsappLimit'] as num?)?.toInt() ?? defaultMonthlyLimit;

    return NotificationSettings(
      autoResetPinEnabled: raw['auto_reset_pin_enabled'] == true,
      autoOrderStatusEnabled: raw['auto_order_status_enabled'] == true,
      autoStaffAlertsEnabled: raw['auto_staff_alerts_enabled'] == true,
      monthlyAutoWhatsappCount: rolledOver || rawCount < 0 ? 0 : rawCount,
      monthlyAutoWhatsappLimit: rawLimit > 0 ? rawLimit : defaultMonthlyLimit,
      currentMonth: thisMonth,
    );
  }

  Map<String, dynamic> toMap() => <String, dynamic>{
        'auto_reset_pin_enabled': autoResetPinEnabled,
        'auto_order_status_enabled': autoOrderStatusEnabled,
        'auto_staff_alerts_enabled': autoStaffAlertsEnabled,
        'monthlyAutoWhatsappCount': monthlyAutoWhatsappCount,
        'monthlyAutoWhatsappLimit': monthlyAutoWhatsappLimit,
        'currentMonth': currentMonth,
      };

  NotificationSettings copyWith({
    bool? autoResetPinEnabled,
    bool? autoOrderStatusEnabled,
    bool? autoStaffAlertsEnabled,
    int? monthlyAutoWhatsappCount,
    int? monthlyAutoWhatsappLimit,
    String? currentMonth,
  }) {
    return NotificationSettings(
      autoResetPinEnabled: autoResetPinEnabled ?? this.autoResetPinEnabled,
      autoOrderStatusEnabled:
          autoOrderStatusEnabled ?? this.autoOrderStatusEnabled,
      autoStaffAlertsEnabled:
          autoStaffAlertsEnabled ?? this.autoStaffAlertsEnabled,
      monthlyAutoWhatsappCount:
          monthlyAutoWhatsappCount ?? this.monthlyAutoWhatsappCount,
      monthlyAutoWhatsappLimit:
          monthlyAutoWhatsappLimit ?? this.monthlyAutoWhatsappLimit,
      currentMonth: currentMonth ?? this.currentMonth,
    );
  }

  /// التحقق من إمكانية الإرسال الآلي عبر WhatsApp Cloud API (والعودة لـ `wa.me` عند الإيقاف أو بلوغ الحد).
  bool canSendAuto(String toggleKey) {
    final enabled = switch (toggleKey) {
      'auto_reset_pin_enabled' => autoResetPinEnabled,
      'auto_order_status_enabled' => autoOrderStatusEnabled,
      'auto_staff_alerts_enabled' => autoStaffAlertsEnabled,
      _ => false,
    };
    if (!enabled) return false;
    return monthlyAutoWhatsappCount < monthlyAutoWhatsappLimit;
  }

  String fallbackReason(String toggleKey) {
    final enabled = switch (toggleKey) {
      'auto_reset_pin_enabled' => autoResetPinEnabled,
      'auto_order_status_enabled' => autoOrderStatusEnabled,
      'auto_staff_alerts_enabled' => autoStaffAlertsEnabled,
      _ => false,
    };
    if (!enabled) return 'disabled';
    if (monthlyAutoWhatsappCount >= monthlyAutoWhatsappLimit) {
      return 'quota_exceeded';
    }
    return '';
  }
}

class NotificationSettingsService {
  final FirebaseFirestore? _db;

  NotificationSettingsService({FirebaseFirestore? db}) : _db = db;

  FirebaseFirestore get _firestore => _db ?? FirebaseFirestore.instance;

  Future<NotificationSettings> load() async {
    try {
      final snap = await _firestore
          .collection('system_settings')
          .doc('notifications')
          .get();
      return NotificationSettings.fromMap(snap.data());
    } catch (_) {
      return NotificationSettings.defaults();
    }
  }

  Future<void> save(NotificationSettings settings) async {
    final payload = settings.toMap()
      ..['updatedAt'] = FieldValue.serverTimestamp();
    await _firestore
        .collection('system_settings')
        .doc('notifications')
        .set(payload, SetOptions(merge: true));
  }
}
