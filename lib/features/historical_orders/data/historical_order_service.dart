import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';

import '../../../core/models/app_settings.dart';
import '../../../core/models/currency.dart';
import '../../../core/models/order.dart';
import '../../../core/services/order_service.dart';
import '../../../core/services/settings_service.dart';
import '../../shein/data/shein_share_api.dart';

/// الحالات المسموحة عند إدخال الطلب التاريخي (ممنوع `delivered`).
const List<String> kHistoricalAllowedStatuses = <String>[
  'verifying',
  'processing',
  'shipped',
  'outForDelivery',
];

class HistoricalBarcodeMatch {
  final String orderId;
  final String orderNo;
  final String previousOrderRef;
  final String customerName;
  final double remainingLocal;
  final AppCurrency currency;
  final String matchedSkuLast4;

  const HistoricalBarcodeMatch({
    required this.orderId,
    required this.orderNo,
    required this.previousOrderRef,
    required this.customerName,
    required this.remainingLocal,
    required this.currency,
    required this.matchedSkuLast4,
  });

  String get cardMessage =>
      'طلب سابق — $customerName — المتبقي: ${formatMoney(remainingLocal, currency)}';
}

class HistoricalTotalsResult {
  final double exchangeRate;
  final double totalLocal;
  final double autoTotalLocal;
  final double remainingLocal;
  final String paymentPlan;
  final bool manualOverride;
  final double diffRatio;
  final bool requiresDiffConfirmation;

  const HistoricalTotalsResult({
    required this.exchangeRate,
    required this.totalLocal,
    required this.autoTotalLocal,
    required this.remainingLocal,
    required this.paymentPlan,
    required this.manualOverride,
    required this.diffRatio,
    required this.requiresDiffConfirmation,
  });
}

class HistoricalOrderService {
  final FirebaseFirestore? _dbOverride;
  final FirebaseAuth? _authOverride;

  HistoricalOrderService({
    FirebaseFirestore? db,
    FirebaseAuth? auth,
  })  : _dbOverride = db,
        _authOverride = auth;

  FirebaseFirestore get _db => _dbOverride ?? FirebaseFirestore.instance;
  FirebaseAuth get _auth => _authOverride ?? FirebaseAuth.instance;

  /// تطبيع رقم الطلب السابق:
  /// - تحويل الأرقام العربية (٠-٩) إلى إنجليزية (0-9)
  /// - trim + toUpperCase
  /// - توحيد الفواصل (`' '` / `'_'` / `'.'` → `'-'`)
  static String normalizePreviousOrderRef(String raw) {
    const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
    const latinDigits = '0123456789';
    final buf = StringBuffer();
    for (final ch in raw.trim().split('')) {
      final idx = arabicDigits.indexOf(ch);
      buf.write(idx >= 0 ? latinDigits[idx] : ch);
    }
    return buf
        .toString()
        .toUpperCase()
        .replaceAll(RegExp(r'[\s_.]+'), '-')
        .replaceAll(RegExp(r'-+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
  }

  static String last4FromSku(String rawSku) {
    final clean = rawSku.trim().toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
    if (clean.length < 4) return '';
    return clean.substring(clean.length - 4);
  }

  /// استخراج قائمة `skuLast4` الحقيقية من نصوص/JSON (يستبعد `goodsId` صراحة).
  static List<String> extractSkuLast4FromText(String rawText) {
    final found = <String>{};
    if (rawText.trim().isEmpty) return const <String>[];

    // 1) حقول SKU صريحة داخل JSON أو بيانات روابط شي إن
    final jsonSkuRx = RegExp(
      r'"(?:sku|goods_sn|sku_code|skuCode|product_sn)"\s*:\s*"([A-Za-z0-9_-]{5,32})"',
      caseSensitive: false,
    );
    for (final m in jsonSkuRx.allMatches(rawText)) {
      final last4 = last4FromSku(m.group(1) ?? '');
      if (last4.isNotEmpty) found.add(last4);
    }

    // 2) معاملات SKU صريحة داخل روابط (query string)
    final qsSkuRx = RegExp(
      r'(?:[?&](?:sku|goods_sn|sku_code|skuCode)=)([A-Za-z0-9_-]{5,32})',
      caseSensitive: false,
    );
    for (final m in qsSkuRx.allMatches(rawText)) {
      final last4 = last4FromSku(m.group(1) ?? '');
      if (last4.isNotEmpty) found.add(last4);
    }

    // 3) نمط SKU شي إن القياسي (حرفان + 6 إلى 16 رقماً) أو SKU مُلصق مباشرةً
    final sheinSkuRx = RegExp(r'\b([A-Za-z]{2}\d{6,16}[A-Za-z0-9]*)\b');
    for (final m in sheinSkuRx.allMatches(rawText)) {
      final last4 = last4FromSku(m.group(1) ?? '');
      if (last4.isNotEmpty) found.add(last4);
    }

    return found.toList();
  }

  /// استخراج `skuLast4List` الفعلية من روابط شي إن (`onelink` / `shc=` / نصوص SKU).
  /// يرفض الاعتماد على `goodsId` لضمان تطابق باركود الأكياس.
  Future<List<String>> extractSkuLast4FromLinks(List<String> rawLinks) async {
    final result = <String>{};
    final api = SheinShareApi();

    for (final raw in rawLinks) {
      final line = raw.trim();
      if (line.isEmpty) continue;

      // استخراج مباشر من النص أو معاملات الرابط
      result.addAll(extractSkuLast4FromText(line));

      // حل روابط شي إن عبر SheinShareApi للحصول على حقل sku الفعلي فقط
      if (line.contains('http://') || line.contains('https://')) {
        try {
          final seeds = await api.fetchSeedItemsFallback(line);
          for (final item in seeds) {
            final sku = (item['sku'] ?? '').toString().trim();
            if (sku.isEmpty) continue;
            final l4 = last4FromSku(sku);
            if (l4.isNotEmpty) result.add(l4);
          }
        } catch (_) {}
      }
    }

    return result.toList();
  }

  /// حساب الفرق النسبي وحالة التأكيد الإلزامي (> 20%).
  static double calculateManualDiffRatio(double manualLocal, double autoLocal) {
    if (manualLocal <= 0) return 0;
    return (manualLocal - autoLocal).abs() / manualLocal;
  }

  static HistoricalTotalsResult computeTotals({
    required double totalSar,
    required double paidTotalLocal,
    required AppCurrency currency,
    required AppSettings settings,
    double? manualTotalLocal,
  }) {
    final double rate = currency == AppCurrency.sar
        ? 1.0
        : settings.rateFor(currency.key);
    final double autoLocal = currency == AppCurrency.sar
        ? roundMoney(totalSar, AppCurrency.sar)
        : roundMoney(totalSar * rate, currency);
    final bool hasManual = manualTotalLocal != null && manualTotalLocal > 0;
    final double finalLocal = hasManual
        ? roundMoney(manualTotalLocal, currency)
        : autoLocal;
    final double diffRatio =
        hasManual ? calculateManualDiffRatio(finalLocal, autoLocal) : 0.0;
    final double remaining = max(0.0, finalLocal - paidTotalLocal);
    final String plan = paidTotalLocal >= finalLocal ? 'full' : 'half_deferred';

    return HistoricalTotalsResult(
      exchangeRate: rate,
      totalLocal: finalLocal,
      autoTotalLocal: autoLocal,
      remainingLocal: remaining,
      paymentPlan: plan,
      manualOverride: hasManual,
      diffRatio: diffRatio,
      requiresDiffConfirmation: hasManual && diffRatio > 0.20,
    );
  }

  /// توليد رقم `LEGACY-XXX` تلقائياً عبر `counters/legacy_refs`.
  Future<String> generateLegacyRef() async {
    final ref = _db.collection('counters').doc('legacy_refs');
    return _db.runTransaction<String>((tx) async {
      final snap = await tx.get(ref);
      final next = ((snap.data()?['value'] as num?)?.toInt() ?? 0) + 1;
      tx.set(ref, <String, dynamic>{'value': next}, SetOptions(merge: true));
      return 'LEGACY-${next.toString().padLeft(3, '0')}';
    });
  }

  Future<SubmittedOrderRef> submitHistoricalOrder({
    required String customerName,
    required String customerPhone,
    required String city,
    required String addressLine,
    required String previousOrderRef,
    required DateTime historicalDate,
    required List<String> sheinLinks,
    required List<String> preExtractedSkuLast4,
    required double totalSar,
    required double paidTotalLocal,
    required AppCurrency currency,
    double? manualTotalLocal,
    bool confirmLargePriceDiff = false,
    String status = 'verifying',
    String paymentMethodInitial = '',
    String sourceChannel = '',
    String historicalNotes = '',
    String cartSnapshotUrl = '',
  }) async {
    if (!kHistoricalAllowedStatuses.contains(status)) {
      throw 'الحالة غير مسموحة للطلب التاريخي (مسموح: verifying, processing, shipped, outForDelivery فقط).';
    }
    final cleanName = customerName.trim();
    final normPhone = OrderService.normalizeYemenPhone(customerPhone);
    if (cleanName.isEmpty) throw 'أدخل اسم العميل';
    if (normPhone.length < 9) throw 'أدخل رقم جوال صحيح للعميل (9 أرقام على الأقل)';
    if (city.trim().isEmpty || addressLine.trim().isEmpty) {
      throw 'أدخل المدينة والعنوان';
    }

    final cleanPrevRef = previousOrderRef.trim();
    final normPrevRef = normalizePreviousOrderRef(cleanPrevRef);
    if (normPrevRef.isEmpty) throw 'أدخل رقم الطلب السابق';

    if (totalSar <= 0) throw 'أدخل إجمالي الطلب بالريال السعودي (> 0)';
    if (paidTotalLocal < 0) throw 'المبلغ المدفوع لا يمكن أن يكون سالباً';

    final cleanSkuLast4 = preExtractedSkuLast4
        .map((e) => e.trim().toUpperCase())
        .where((e) => e.length == 4)
        .toSet()
        .toList();
    if (cleanSkuLast4.isEmpty) {
      throw 'تعذر استخراج آخر 4 أرقام من SKU الفعلي للروابط — تحقق من روابط شي إن وأعد المحاولة.';
    }

    final settings = Get.isRegistered<SettingsService>()
        ? Get.find<SettingsService>().settings.value
        : const AppSettings();

    final totals = computeTotals(
      totalSar: totalSar,
      paidTotalLocal: paidTotalLocal,
      currency: currency,
      settings: settings,
      manualTotalLocal: manualTotalLocal,
    );

    if (totals.requiresDiffConfirmation && !confirmLargePriceDiff) {
      final pct = (totals.diffRatio * 100).toStringAsFixed(1);
      throw 'القيمة المدخلة تختلف كثيراً عن سعر الصرف الحالي (الفرق: $pct%). يرجى تأكيد مربع الموافقة قبل الحفظ.';
    }

    final user = _auth.currentUser;
    final staffUid = user?.uid ?? '';
    final staffName = (user?.email ?? '').trim().isNotEmpty
        ? user!.email!.trim()
        : 'الموظف';

    final orderRef = _db.collection('orders').doc();
    final lockRef = _db.collection('previous_order_refs').doc(normPrevRef);
    final orderNo = normPrevRef;

    final itemsPayload = sheinLinks
        .map((l) => l.trim())
        .where((l) => l.isNotEmpty)
        .toList()
        .asMap()
        .entries
        .map((entry) => <String, dynamic>{
              'goodsId': '',
              'sku': entry.key < cleanSkuLast4.length
                  ? 'HIST-${cleanSkuLast4[entry.key]}'
                  : '',
              'title': 'قطعة طلب سابق #${entry.key + 1}',
              'imageUrl': '',
              'size': '',
              'color': '',
              'qty': 1,
              'unitPriceSar': 0.0,
              'productUrl': entry.value,
              'nonRefundable': false,
              'stockStatus': 'ok',
            })
        .toList();

    final addr = Address(
      id: 'hist_${DateTime.now().millisecondsSinceEpoch}',
      label: 'طلب سابق',
      city: city.trim(),
      district: '',
      line: addressLine.trim(),
      phone: customerPhone.trim(),
      receiverName: cleanName,
    );

    await _db.runTransaction((tx) async {
      final existingLock = await tx.get(lockRef);
      if (existingLock.exists) {
        throw 'رقم الطلب السابق $cleanPrevRef مستخدم بالفعل — اختر رقماً آخر';
      }

      tx.set(lockRef, <String, dynamic>{
        'orderId': orderRef.id,
        'previousOrderRef': cleanPrevRef,
        'createdBy': staffUid,
        'createdAt': FieldValue.serverTimestamp(),
      });

      tx.set(orderRef, <String, dynamic>{
        'orderNo': orderNo,
        'userId': 'external_$normPhone',
        'isExternalOrder': true,
        'isHistorical': true,
        'historicalDate': Timestamp.fromDate(historicalDate),
        'previousOrderRef': cleanPrevRef,
        'previousOrderRefNormalized': normPrevRef,
        'historicalNotes': historicalNotes.trim(),
        'paymentMethodInitial': paymentMethodInitial.trim(),
        'sourceChannel': sourceChannel.trim(),
        'skippedInDailyStats': true,
        'manualTotalLocalOverride': totals.manualOverride,
        'skuLast4List': cleanSkuLast4,
        if (cartSnapshotUrl.trim().isNotEmpty)
          'orderSummaryImageUrl': cartSnapshotUrl.trim(),
        'externalSource': sourceChannel.trim().isNotEmpty ? sourceChannel.trim() : 'historical',
        'createdByStaffUid': staffUid,
        'createdByStaffName': staffName,
        'customerEmail': '',
        'customerName': cleanName,
        'customerPhone': customerPhone.trim(),
        'customerPhoneNormalized': normPhone,
        'currency': currency.key,
        'exchangeRate': totals.exchangeRate,
        'usdRateNorth': settings.usdRateNorth,
        'usdRateSouth': settings.usdRateSouth,
        'sarPerUsd': settings.sarPerUsd,
        'shippingStage': status == 'shipped'
            ? 'china_warehouse'
            : (status == 'outForDelivery' ? 'out_for_delivery' : 'preparing'),
        'deliveryPin': (1000 + Random.secure().nextInt(9000)).toString(),
        'deliverySigned': false,
        'items': itemsPayload.isNotEmpty
            ? itemsPayload
            : <Map<String, dynamic>>[
                <String, dynamic>{
                  'goodsId': '',
                  'sku': 'HIST-${cleanSkuLast4.first}',
                  'title': 'طلب سابق $cleanPrevRef',
                  'imageUrl': '',
                  'qty': 1,
                  'unitPriceSar': totalSar,
                  'productUrl': '',
                }
              ],
        'shippingMode': 'home',
        'shippingGovernorate': city.trim(),
        'shippingOffice': '',
        'shippingOfficeChoice': 'seloo',
        'receiverName': cleanName,
        'receiverPhone': customerPhone.trim(),
        'courierPhone': '',
        'transportFeeLocal': 0,
        'transportFeeCollect': 'office',
        'deliveryMinDays': 15,
        'deliveryMaxDays': 20,
        'subtotalSar': roundMoney(totalSar, AppCurrency.sar),
        'shippingFeeSar': 0.0,
        'serviceFeeSar': 0.0,
        'deliveryFeeSar': 0.0,
        'discountSar': 0.0,
        'totalSar': roundMoney(totalSar, AppCurrency.sar),
        'totalLocal': totals.totalLocal,
        'paymentPlan': totals.paymentPlan,
        'upfrontDueLocal': totals.totalLocal,
        'paidTotalLocal': roundMoney(paidTotalLocal, currency),
        'remainingLocal': roundMoney(totals.remainingLocal, currency),
        'couponCode': '',
        'address': addr.toMap(),
        'status': status,
        'payment': paidTotalLocal > 0
            ? <String, dynamic>{
                'accountTitleAr': paymentMethodInitial.trim().isNotEmpty
                    ? paymentMethodInitial.trim()
                    : 'دفعة أولية (طلب سابق)',
                'amount': roundMoney(paidTotalLocal, currency),
                'senderName': cleanName,
                'refNo': cleanPrevRef,
                'note': historicalNotes.trim(),
                'submittedAt': Timestamp.fromDate(historicalDate),
                'confirmedAt': Timestamp.fromDate(historicalDate),
                'confirmedByName': staffName,
              }
            : null,
        'supportNotes': historicalNotes.trim(),
        'timeline': <Map<String, dynamic>>[
          <String, dynamic>{
            'status': status,
            'at': Timestamp.fromDate(historicalDate),
            'byName': staffName,
            'note': 'طلب سابق (مؤرشف) — $cleanPrevRef',
          }
        ],
        'revision': 1,
        'editingLocked': true,
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    });

    return SubmittedOrderRef(orderRef.id, orderNo);
  }

  /// البحث المستقل عن الطلبات التاريخية بواسطة آخر 4 أرقام من SKU (دون لمس `sorting_fulfillment_tab.dart`).
  Future<List<HistoricalBarcodeMatch>> findHistoricalBySkuLast4(
    List<String> candidateCodes, {
    int limit = 20,
  }) async {
    final last4Set = candidateCodes
        .map((c) => last4FromSku(c))
        .where((c) => c.length == 4)
        .toSet();
    if (last4Set.isEmpty) return const <HistoricalBarcodeMatch>[];

    final out = <HistoricalBarcodeMatch>[];
    final seenOrderIds = <String>{};

    for (final code in last4Set.take(10)) {
      try {
        final snap = await _db
            .collection('orders')
            .where('isHistorical', isEqualTo: true)
            .where('skuLast4List', arrayContains: code)
            .limit(limit)
            .get();
        for (final doc in snap.docs) {
          if (!seenOrderIds.add(doc.id)) continue;
          final d = doc.data();
          final o = Order.fromDoc(doc.id, d);
          final cName = (d['customerName'] ?? o.address.receiverName).toString();
          out.add(HistoricalBarcodeMatch(
            orderId: doc.id,
            orderNo: o.orderNo,
            previousOrderRef: o.previousOrderRef,
            customerName: cName.isEmpty ? 'عميل' : cName,
            remainingLocal: o.remainingLocal,
            currency: o.currency,
            matchedSkuLast4: code,
          ));
        }
      } catch (_) {}
    }

    return out;
  }
}
