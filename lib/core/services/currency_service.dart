import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:get_storage/get_storage.dart';

/// إعدادات أسعار الصرف (الشمال / الجنوب) المخزنة في app_config/currency_rates.
class CurrencyRates {
  final double northRate;
  final double southRate;
  final DateTime? updatedAt;
  final String updatedBy;

  const CurrencyRates({
    this.northRate = CurrencyService.defaultNorthRate,
    this.southRate = CurrencyService.defaultSouthRate,
    this.updatedAt,
    this.updatedBy = '',
  });

  double rateFor(String? region) =>
      CurrencyService.normalizeRegion(region) == 'south'
          ? southRate
          : northRate;

  factory CurrencyRates.fromMap(Map<String, dynamic>? d) {
    if (d == null) return const CurrencyRates();
    final double n = (d['northRate'] as num?)?.toDouble() ??
        CurrencyService.defaultNorthRate;
    final double s = (d['southRate'] as num?)?.toDouble() ??
        CurrencyService.defaultSouthRate;
    DateTime? at;
    final dynamic rawAt = d['updatedAt'];
    if (rawAt is Timestamp) {
      at = rawAt.toDate();
    } else if (rawAt is String) {
      at = DateTime.tryParse(rawAt);
    }
    return CurrencyRates(
      northRate: n > 0 ? n : CurrencyService.defaultNorthRate,
      southRate: s > 0 ? s : CurrencyService.defaultSouthRate,
      updatedAt: at,
      updatedBy: (d['updatedBy'] ?? '').toString(),
    );
  }
}

/// خدمة أسعار الصرف الديناميكية: قراءة مرة واحدة مع Cache للجلسة (بدون onSnapshot دائم).
class CurrencyService {
  CurrencyService({FirebaseFirestore? firestore}) : _firestore = firestore;

  static const double defaultNorthRate = 140.0;
  static const double defaultSouthRate = 413.0;
  static const String guestRegionKey = 'seloo_guest_region';

  final FirebaseFirestore? _firestore;

  static CurrencyRates? _cachedRates;

  static CurrencyRates get cachedOrDefault =>
      _cachedRates ?? const CurrencyRates();

  static void clearCache() {
    _cachedRates = null;
  }

  static void setCacheForTesting(CurrencyRates rates) {
    _cachedRates = rates;
  }

  /// تطبيع المنطقة: north أو south فقط (الافتراضي north عند الغياب).
  static String normalizeRegion(String? raw) {
    final String v = (raw ?? '').trim().toLowerCase();
    return v == 'south' ? 'south' : 'north';
  }

  static String regionLabelAr(String? raw) =>
      normalizeRegion(raw) == 'south' ? 'الجنوب (عدن)' : 'الشمال (صنعاء)';

  static String readGuestRegion() {
    try {
      return normalizeRegion(GetStorage().read(guestRegionKey)?.toString());
    } catch (_) {
      return 'north';
    }
  }

  static Future<void> saveGuestRegion(String region) async {
    try {
      await GetStorage().write(guestRegionKey, normalizeRegion(region));
    } catch (_) {}
  }

  /// يجلب أسعار الصرف من app_config/currency_rates مرة واحدة لكل جلسة.
  Future<CurrencyRates> fetchRates({bool forceRefresh = false}) async {
    if (!forceRefresh && _cachedRates != null) {
      return _cachedRates!;
    }
    try {
      final db = _firestore ?? FirebaseFirestore.instance;
      final snap = await db.collection('app_config').doc('currency_rates').get();
      final rates = CurrencyRates.fromMap(snap.data());
      _cachedRates = rates;
      return rates;
    } catch (_) {
      return cachedOrDefault;
    }
  }

  /// تحويل من ريال سعودي إلى ريال يمني: yer = sar * rate(region).
  static double sarToYer(
    double sar,
    String? region, {
    CurrencyRates? rates,
  }) {
    final CurrencyRates r = rates ?? cachedOrDefault;
    final double safeSar = sar.isFinite && sar > 0 ? sar : 0.0;
    return safeSar * r.rateFor(region);
  }

  /// تحويل عكسي من ريال يمني إلى ريال سعودي: sar = yer / rate(region).
  static double yerToSar(
    double yer,
    String? region, {
    CurrencyRates? rates,
  }) {
    final CurrencyRates r = rates ?? cachedOrDefault;
    final double rate = r.rateFor(region);
    final double safeYer = yer.isFinite && yer > 0 ? yer : 0.0;
    return rate > 0 ? safeYer / rate : 0.0;
  }

  static String formatSar(double sar) {
    final double safe = sar.isFinite && sar >= 0 ? sar : 0.0;
    return '${safe.toStringAsFixed(2)} ر.س';
  }

  static String formatYer(double yer) {
    final int rounded = yer.isFinite && yer >= 0 ? yer.round() : 0;
    final String raw = rounded.toString();
    final StringBuffer out = StringBuffer();
    for (int i = 0; i < raw.length; i++) {
      if (i > 0 && (raw.length - i) % 3 == 0) out.write(',');
      out.write(raw[i]);
    }
    return '$out ر.ي';
  }
}
