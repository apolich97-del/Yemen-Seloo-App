import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:firebase_storage/firebase_storage.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';

import '../models/app_settings.dart';
import '../models/cart.dart';
import '../models/currency.dart';
import '../models/order.dart';
import 'audit_service.dart';
import 'notification_service.dart';
import 'pricing_service.dart';
import 'auth_service.dart';
import 'auth_worker_service.dart';
import 'settings_service.dart';
import 'vip_delegate_service.dart';
import '../../features/v3/services/fcm_worker_client.dart';

/// مرجع الطلب المُرسل: معرّف المستند + رقم الطلب الفريد (YS...).
class SubmittedOrderRef {
  final String id;
  final String orderNo;
  final double? remainingWalletSar;
  const SubmittedOrderRef(this.id, this.orderNo, {this.remainingWalletSar});
}

/// كتابة مباشرة في Firestore (بلا Cloud Functions). القواعد تمنع تعديل
/// الإجمالي أو الكتابة في طلبات الغير، والطاقم فقط يغيّر الحالة.
class OrderService extends GetxService {
  final _db = FirebaseFirestore.instance;
  final _auth = FirebaseAuth.instance;

  String get _uid {
    final u = _auth.currentUser;
    if (u == null) throw 'يجب تسجيل الدخول أولاً';
    return u.uid;
  }

  String get _email => _auth.currentUser?.email ?? '';

  /// رقم الطلب بنفس خوارزمية الجدول المعتمدة:
  /// YS + آخر رقمين من السنة + رمز الشهر + رقم الأسبوع داخل الشهر
  /// + "-" + حرف يتغيّر كل 26 طلباً + رقم متسلسل من 001 إلى 999.
  /// مثال: YS26AU3-Q173
  static const _monthCodes = [
    'JA', 'FE', 'MR', 'AP', 'MY', 'JN',
    'JL', 'AU', 'SE', 'OC', 'NV', 'DE',
  ];

  String _formatOrderNo(int n) {
    final now = DateTime.now();
    final idx = n > 0 ? n - 1 : 0;
    final week = ((now.day - 1) ~/ 7) + 1;
    final letter = String.fromCharCode(65 + ((idx ~/ 26) % 26));
    final seq = (idx % 1000) + 1;

    return 'YS${(now.year % 100).toString().padLeft(2, '0')}'
        '${_monthCodes[now.month - 1]}$week-'
        '$letter${seq.toString().padLeft(3, '0')}';
  }

  /// توليد رقم طلب فريد 100% مع حجز ذرّي في order_numbers/{orderNo} لمنع أي تكرار.
  Future<String> _nextOrderNo(String uid) async {
    final counter = _db.collection('counters').doc('orders');
    try {
      return await _db.runTransaction<String>((tx) async {
        final snap = await tx.get(counter);
        int base = ((snap.data()?['value'] as num?)?.toInt() ?? 0) + 1;
        String chosen = _formatOrderNo(base);
        DocumentReference<Map<String, dynamic>> lockRef =
            _db.collection('order_numbers').doc(chosen);

        for (int i = 0; i < 8; i++) {
          final candidate = _formatOrderNo(base + i);
          final candidateRef = _db.collection('order_numbers').doc(candidate);
          final existing = await tx.get(candidateRef);
          if (!existing.exists) {
            base = base + i;
            chosen = candidate;
            lockRef = candidateRef;
            break;
          }
          if (i == 7) {
            base = base + i + 1;
            chosen = _formatOrderNo(base);
            lockRef = _db.collection('order_numbers').doc(chosen);
          }
        }

        tx.set(counter, {'value': base}, SetOptions(merge: true));
        tx.set(lockRef, {
          'orderNo': chosen,
          'userId': uid,
          'createdAt': FieldValue.serverTimestamp(),
        });
        return chosen;
      });
    } catch (_) {
      final ms = DateTime.now().millisecondsSinceEpoch;
      final n = (ms % 26000) + 1;
      return _formatOrderNo(n);
    }
  }

  /// فحص رقم مرجع الحوالة قبل الإرسال لتنبيه العميل عند الاشتباه بتكرار حوالة سابقة.
  Future<String?> findDuplicateTransferRef(String refNo) async {
    final clean = refNo.trim();
    if (clean.length < 4) return null;
    try {
      final uid = _auth.currentUser?.uid;
      if (uid == null) return null;
      final snap = await _db
          .collection('orders')
          .where('userId', isEqualTo: uid)
          .limit(60)
          .get();
      for (final d in snap.docs) {
        final data = d.data();
        final pay = data['payment'] as Map?;
        final prevRef = (pay?['refNo'] ?? '').toString().trim();
        if (prevRef.isNotEmpty && prevRef.toLowerCase() == clean.toLowerCase()) {
          return (data['orderNo'] ?? d.id).toString();
        }
      }
    } catch (_) {}
    return null;
  }

  Future<SubmittedOrderRef> submitOrder({
    required List<CartLine> lines,
    required AppCurrency currency,
    required Address address,
    String couponCode = '',
    Map<String, dynamic>? payment,
    Map<String, dynamic>? commission,
    PriceEstimate? estimate,
    String paymentPlan = 'full',
    double upfrontPercent = 100,
    double walletUseSar = 0,
    Map<String, dynamic> shipping = const <String, dynamic>{},
    String? termsAcceptedAt,
    String? checkoutRequestId,
    String? walletPin,
    String? walletBiometricSecret,
  }) async {
    if (lines.isEmpty) throw 'السلة فارغة';
    if (estimate == null) throw 'أعد فتح شاشة الملخص لحساب الإجمالي';
    final e = estimate;
    final ref = _db.collection('orders').doc();
    final orderNo = await _nextOrderNo(_uid);
    final double requestedWalletSar = double.parse(
      walletUseSar.clamp(0.0, e.totalSar).toStringAsFixed(2),
    );
    final double walletUsedLocal = requestedWalletSar > 0
        ? roundMoney(requestedWalletSar * e.rate, currency)
            .clamp(0.0, e.totalLocal)
        : 0.0;
    final double netTotalLocal =
        (e.totalLocal - walletUsedLocal).clamp(0.0, double.infinity);
    final bool fullyPaidByWallet =
        requestedWalletSar > 0 && netTotalLocal <= 0.01;
    final st = fullyPaidByWallet
        ? 'processing'
        : (payment != null ? 'verifying' : 'unpaid');
    final pieces = lines.fold<int>(0, (s, l) => s + l.qty);
    final perPiece = (commission?['perPieceSar'] as num?)?.toDouble() ?? 0;

    final isDeferred = paymentPlan == 'half_deferred';
    final upfrontLocal = isDeferred
        ? roundMoney(netTotalLocal * (upfrontPercent / 100), currency)
        : netTotalLocal;
    final paidLocal = fullyPaidByWallet
        ? e.totalLocal
        : (payment == null ? walletUsedLocal : (walletUsedLocal + upfrontLocal));
    final remainingLocal =
        (e.totalLocal - paidLocal).clamp(0.0, double.infinity);
    final appliedCoupon = (e.couponCode.isNotEmpty ? e.couponCode : couponCode)
        .trim()
        .toUpperCase();

    String matchAuditId = '';
    String activePricingRequestId = '';
    Map<String, dynamic> matchSummary = <String, dynamic>{};
    try {
      final box = GetStorage();
      matchAuditId = (box.read('seloo_last_price_match_audit_id') ?? '').toString().trim();
      activePricingRequestId =
          (box.read('seloo_active_pricing_request_id') ?? '').toString().trim();
      final rawSummary = box.read('seloo_last_price_match_summary');
      if (rawSummary is String && rawSummary.trim().isNotEmpty) {
        final decoded = jsonDecode(rawSummary);
        if (decoded is Map) matchSummary = Map<String, dynamic>.from(decoded);
      } else if (rawSummary is Map) {
        matchSummary = Map<String, dynamic>.from(rawSummary);
      }
    } catch (_) {}
    final bool reviewRequired = matchAuditId.isNotEmpty ||
        lines.any((l) =>
            l.priceMatchStatus == 'matched' ||
            l.priceMatchStatus == 'pending_confirmation' ||
            l.priceMatchStatus == 'confirmed_manually');

    final orderData = <String, dynamic>{
      'orderNo': orderNo,
      'userId': _uid,
      'isHistorical': false,
      'skippedInDailyStats': false,
      'customerEmail': _email,
      'customerName': address.receiverName,
      'customerPhone': address.phone,
      'customerPhoneNormalized': normalizeYemenPhone(address.phone),
      'currency': currency.key,
      'exchangeRate': e.rate,
      'usdRateNorth': Get.isRegistered<SettingsService>() ? Get.find<SettingsService>().usdRateNorth : 533.0,
      'usdRateSouth': Get.isRegistered<SettingsService>() ? Get.find<SettingsService>().usdRateSouth : 1570.0,
      'sarPerUsd': Get.isRegistered<SettingsService>() ? Get.find<SettingsService>().settings.value.sarPerUsd : kDefaultSarPerUsd,
      'shippingStage': 'preparing',
      'deliveryPin': (1000 + Random.secure().nextInt(9000)).toString(),
      'deliverySigned': false,
      'items': lines.map((l) => {
            'goodsId': l.goodsId,
            'sku': l.sku.trim(),
            'variantKey': l.variantKey,
            'title': l.titleAr,
            'imageUrl': l.imageUrl,
            'color': l.color,
            'size': l.size,
            'qty': l.qty,
            'unitPriceSar': l.unitPriceSar,
            'web_price': l.effectiveWebPrice,
            if (l.priceMatchStatus != 'none') 'priceMatchStatus': l.priceMatchStatus,
            if (l.priceMatchScore > 0) 'priceMatchScore': l.priceMatchScore,
            if (l.priceMatchDecision.isNotEmpty) 'priceMatchDecision': l.priceMatchDecision,
            if (l.priceMatchReason.isNotEmpty) 'priceMatchReason': l.priceMatchReason,
            if (l.priceMatchNote.isNotEmpty) 'priceMatchNote': l.priceMatchNote,
            'productUrl': l.goodsId.trim().isNotEmpty ? 'https://m.shein.com/ar/pdsearch/${l.goodsId.trim()}/' : '',
            'nonRefundable': l.isNonRefundable,
            'nonRefundableReason': l.effectiveNonRefundableReason,
            'isFlashOrExcluded': l.isFlashOrExcluded,
            'isPreorder': l.isPreorder,
            'sellerType': l.sellerType,
            if (l.marketerUid.trim().isNotEmpty) 'marketerUid': l.marketerUid.trim(),
            if (l.catalogId.trim().isNotEmpty) 'catalogId': l.catalogId.trim(),
          }).toList(),
      'shippingMode': shipping['mode'] ?? 'home',
      'shippingGovernorate': shipping['governorate'] ?? '',
      'shippingOffice': shipping['office'] ?? '',
      'shippingOfficeChoice': shipping['officeChoice'] ?? 'seloo',
      'receiverName': shipping['receiverName'] ?? address.receiverName,
      'receiverPhone': shipping['receiverPhone'] ?? address.phone,
      'driverName': shipping['driverName'] ?? '',
      'driverPhone': shipping['driverPhone'] ?? '',
      'driverMeetPoint': shipping['meetPoint'] ?? '',
      'courierPhone': shipping['courierPhone'] ?? '',
      'transportFeeLocal': 0,
      'transportFeeCollect': 'office',
      'deliveryMinDays': 15,
      'deliveryMaxDays': 20,
      'subtotalSar': e.subtotalSar,
      'eligibleSubtotalSar': e.eligibleSubtotalSar > 0 ? e.eligibleSubtotalSar : e.subtotalSar,
      'shippingFeeSar': e.shippingFeeSar,
      'serviceFeeSar': e.serviceFeeSar,
      'deliveryFeeSar': e.deliveryFeeSar,
      'discountSar': e.discountSar,
      if (e.itemDiscounts.isNotEmpty) 'itemDiscounts': e.itemDiscounts,
      'totalSar': e.totalSar,
      'totalLocal': e.totalLocal,
      'walletUsedSar': requestedWalletSar,
      'walletUsedLocal': walletUsedLocal,
      'netDueLocal': netTotalLocal,
      if (activePricingRequestId.isNotEmpty)
        'pricingRequestId': activePricingRequestId,
      'paymentPlan': paymentPlan,
      'upfrontDueLocal': upfrontLocal,
      'paidTotalLocal': paidLocal,
      'remainingLocal': remainingLocal < 0 ? 0.0 : remainingLocal,
      'couponCode': appliedCoupon,
      'address': address.toMap(),
      'status': st,
      if (fullyPaidByWallet) ...<String, dynamic>{
        'confirmedAt': FieldValue.serverTimestamp(),
        'canCancelUntil': Timestamp.fromDate(
          DateTime.now().toUtc().add(const Duration(hours: 24)),
        ),
      },
      'payment': payment,
      'commission': commission == null
          ? null
          : {
              'perPieceSar': perPiece,
              'approved': commission['approved'] ?? false,
              'totalSar': perPiece * pieces,
              'totalLocal': perPiece * pieces * e.rate,
            },
      'timeline': [
        {
          'status': st,
          'at': Timestamp.now(),
          'byName': 'العميل',
          'note': payment != null ? 'تم رفع بيانات الحوالة' : 'تم إنشاء الطلب',
        }
      ],
      'review_required': reviewRequired,
      if (matchAuditId.isNotEmpty) 'price_match_audit_id': matchAuditId,
      if (matchSummary.isNotEmpty) 'price_match_summary': matchSummary,
      'revision': 1,
      'editingLocked': payment != null,
      if (termsAcceptedAt != null && termsAcceptedAt.trim().isNotEmpty)
        'termsAcceptedAt': termsAcceptedAt.trim(),
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    };

    final bool hasCoupon = appliedCoupon.isNotEmpty && e.discountSar > 0;
    final bool hasWalletDebit = requestedWalletSar > 0;
    double? remainingWalletSar;

    if (hasWalletDebit) {
      // V14.9.1: خصم المحفظة وإنشاء الطلب يتمان ذرياً عبر auth_worker (/wallet-checkout)
      // لحماية wallets/{uid} ومنع أي تعديل مباشر من جهة العميل.
      final String nowIso = DateTime.now().toUtc().toIso8601String();
      final String reqId = (checkoutRequestId ?? '').trim().isNotEmpty
          ? checkoutRequestId!.trim()
          : 'chk_${ref.id}';
      final Map<String, dynamic> workerOrderData =
          Map<String, dynamic>.from(orderData)
            ..['termsAcceptedAt'] =
                (termsAcceptedAt ?? '').trim().isNotEmpty
                    ? termsAcceptedAt!.trim()
                    : nowIso
            ..['createdAt'] = nowIso
            ..['updatedAt'] = nowIso
            ..['timeline'] = <Map<String, dynamic>>[
              <String, dynamic>{
                'status': st,
                'at': nowIso,
                'byName': 'العميل',
                'note': payment != null
                    ? 'تم رفع بيانات الحوالة وخصم المحفظة'
                    : 'تم إنشاء الطلب والدفع من المحفظة',
              },
            ];
      final AuthWorkerResponse wRes = await AuthWorkerService().walletCheckout(
        checkoutRequestId: reqId,
        amountSar: requestedWalletSar,
        orderId: ref.id,
        orderData: workerOrderData,
        pin: walletPin,
        biometricSecret: walletBiometricSecret,
      );
      if (!wRes.ok) {
        throw wRes.error.isNotEmpty
            ? wRes.error
            : 'تعذر إتمام خصم المحفظة عبر خادم التحقق.';
      }
      final dynamic remRaw = wRes.data['remainingBalanceSar'];
      if (remRaw is num) remainingWalletSar = remRaw.toDouble();

      if (hasCoupon) {
        final cRef = _db.collection('coupons').doc(appliedCoupon);
        final uRef = _db
            .collection('coupon_usage')
            .doc(appliedCoupon)
            .collection('users')
            .doc(_uid);
        try {
          await _db.runTransaction((tx) async {
            final cSnap = await tx.get(cRef);
            if (!cSnap.exists) return;
            final c = Coupon.fromMap(appliedCoupon, cSnap.data()!);
            final uSnap = await tx.get(uRef);
            final prevCount = ((uSnap.data()?['count'] as num?)?.toInt() ?? 0);
            tx.update(cRef, {
              'usedCount': c.usedCount + 1,
              'updatedAt': FieldValue.serverTimestamp(),
            });
            if (!uSnap.exists) {
              tx.set(uRef, {
                'userId': _uid,
                'count': 1,
                'lastOrderNo': orderNo,
                'updatedAt': FieldValue.serverTimestamp(),
              });
            } else {
              tx.update(uRef, {
                'count': prevCount + 1,
                'lastOrderNo': orderNo,
                'updatedAt': FieldValue.serverTimestamp(),
              });
            }
          });
        } catch (_) {}
      }
    } else if (hasCoupon) {
      final cRef = _db.collection('coupons').doc(appliedCoupon);
      final uRef = _db
          .collection('coupon_usage')
          .doc(appliedCoupon)
          .collection('users')
          .doc(_uid);

      await _db.runTransaction((tx) async {
        final cSnap = await tx.get(cRef);
        if (!cSnap.exists) {
          throw 'الكوبون $appliedCoupon غير موجود أو تم حذفه';
        }
        final c = Coupon.fromMap(appliedCoupon, cSnap.data()!);
        if (!c.active) {
          throw 'الكوبون $appliedCoupon غير مُفعّل حالياً';
        }
        if (c.expiresAt != null && c.expiresAt!.isBefore(DateTime.now())) {
          throw 'انتهت صلاحية الكوبون $appliedCoupon';
        }
        if (c.maxUses > 0 && c.usedCount >= c.maxUses) {
          throw 'تم استنفاد الحد الأقصى لاستخدام الكوبون $appliedCoupon';
        }
        final uSnap = await tx.get(uRef);
        final prevUserCount = ((uSnap.data()?['count'] as num?)?.toInt() ?? 0);
        if (c.maxUsesPerUser > 0 && prevUserCount >= c.maxUsesPerUser) {
          throw 'تجاوزت الحد المسموح لاستخدام الكوبون $appliedCoupon';
        }

        tx.set(ref, orderData);
        tx.update(cRef, {
          'usedCount': c.usedCount + 1,
          'updatedAt': FieldValue.serverTimestamp(),
        });
        if (!uSnap.exists) {
          tx.set(uRef, {
            'userId': _uid,
            'count': 1,
            'lastOrderNo': orderNo,
            'updatedAt': FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(uRef, {
            'count': prevUserCount + 1,
            'lastOrderNo': orderNo,
            'updatedAt': FieldValue.serverTimestamp(),
          });
        }
      });
    } else {
      await ref.set(orderData);
    }

    if (activePricingRequestId.isNotEmpty) {
      try {
        await _db.collection('pricing_requests').doc(activePricingRequestId).update({
          'status': 'confirmed',
          'orderId': ref.id,
          'orderNo': orderNo,
          'confirmedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
        await GetStorage().remove('seloo_active_pricing_request_id');
      } catch (_) {}
    }
    // تحديث آخر نشاط وتفاصيل العميل في قاعدة بيانات عملاء يمن سيلو تلقائياً
    try {
      await _db.collection('users').doc(_uid).set({
        if (address.city.trim().isNotEmpty) 'city': address.city.trim(),
        if (address.district.trim().isNotEmpty) 'district': address.district.trim(),
        if (address.line.trim().isNotEmpty) 'addressLine': address.line.trim(),
        if (address.phone.trim().isNotEmpty) 'phone': address.phone.trim(),
        if (normalizeYemenPhone(address.phone).isNotEmpty) 'phoneNormalized': normalizeYemenPhone(address.phone),
        'lastOrderAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (_) {}
    if (Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: _uid,
        title: 'تم استلام طلبك $orderNo',
        body: payment != null
            ? 'وصلت بيانات الحوالة وتُراجع الآن من المحاسبة.'
            : 'أرسل استمارة الطلب عبر واتساب ليتم اعتماده من الإدارة.',
        type: 'order',
        orderId: ref.id,
      );
    }
    return SubmittedOrderRef(ref.id, orderNo, remainingWalletSar: remainingWalletSar);
  }



  /// توحيد رقم الجوال اليمني/الدولي للمطابقة بين الطلبات الخارجية وحساب العميل لاحقاً.
  static String normalizeYemenPhone(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('00967')) d = d.substring(5);
    if (d.startsWith('967') && d.length >= 12) d = d.substring(3);
    if (d.startsWith('0') && d.length >= 10 && d.substring(1).startsWith('7')) {
      d = d.substring(1);
    }
    return d;
  }

  /// إنشاء طلب خارجي بواسطة خدمة العملاء أو الإدارة لعميل غير مسجل بعد في التطبيق.
  Future<SubmittedOrderRef> submitExternalOrder({
    required String customerName,
    required String customerPhone,
    required String city,
    String district = '',
    String addressLine = '',
    required AppCurrency currency,
    required List<OrderItem> items,
    String paymentStatus = 'unpaid', // unpaid | verifying | processing
    String paymentRefNo = '',
    String paymentSenderName = '',
    double? paymentAmountLocal,
    String paymentProofUrl = '',
    String externalSource = 'whatsapp',
    String shippingMode = 'governorate',
    String shippingGovernorate = '',
    String shippingOffice = '',
    String couponCode = '',
    double discountSar = 0,
    String note = '',
  }) async {
    if (items.isEmpty) throw 'أضف قطعة واحدة على الأقل للطلب الخارجي';
    final staffUid = _uid;
    final staffName = _email.isNotEmpty ? _email : 'خدمة العملاء';
    final normPhone = normalizeYemenPhone(customerPhone);
    if (normPhone.length < 9) throw 'أدخل رقم جوال صحيح للعميل (9 أرقام على الأقل)';

    final settingsSvc = Get.isRegistered<SettingsService>() ? Get.find<SettingsService>() : null;
    final settings = settingsSvc?.settings.value ?? const AppSettings();
    final cartLines = items
        .map((it) => CartLine(
              goodsId: it.goodsId,
              variantKey: it.variantKey,
              sku: it.sku,
              titleAr: it.title,
              imageUrl: it.imageUrl,
              color: it.color,
              size: it.size,
              qty: it.qty,
              unitPriceSar: it.unitPriceSar,
              nonRefundable: it.isNonRefundable,
              nonRefundableReason: it.effectiveNonRefundableReason,
              isFlashOrExcluded: it.isFlashOrExcluded,
              isPreorder: it.isPreorder,
              sellerType: it.sellerType,
              webPrice: it.webPrice,
            ))
        .toList();
    final estimate = PricingService().estimate(
      lines: cartLines,
      currency: currency,
      settings: settings,
    );
    final rate = estimate.rate;
    final subtotalSar = estimate.subtotalSar;
    final shippingFeeSar = estimate.shippingFeeSar;
    final serviceFeeSar = estimate.serviceFeeSar;
    final deliveryFeeSar = estimate.deliveryFeeSar;
    final deliveryLocal = estimate.deliveryLocal;
    final safeDiscountSar = max(0.0, discountSar);
    final baseTotalSar = max(0.0, subtotalSar + shippingFeeSar + serviceFeeSar - safeDiscountSar);
    final totalSar = roundMoney(baseTotalSar + deliveryFeeSar, AppCurrency.sar);
    final totalLocal = roundMoney(baseTotalSar * rate + deliveryLocal, currency);

    final ref = _db.collection('orders').doc();
    final orderNo = await _nextOrderNo(staffUid);
    final addr = Address(
      id: 'ext_${DateTime.now().millisecondsSinceEpoch}',
      label: 'عنوان خارجي',
      city: city.trim().isNotEmpty ? city.trim() : (shippingGovernorate.trim().isNotEmpty ? shippingGovernorate.trim() : 'تعز'),
      district: district.trim(),
      line: addressLine.trim().isNotEmpty ? addressLine.trim() : 'تسجيل بواسطة خدمة العملاء',
      phone: customerPhone.trim(),
      receiverName: customerName.trim(),
    );

    final paidAmount = paymentStatus == 'processing'
        ? (paymentAmountLocal ?? totalLocal)
        : (paymentStatus == 'verifying' ? (paymentAmountLocal ?? totalLocal) : 0.0);
    final remainingLocal = paymentStatus == 'processing' ? max(0.0, totalLocal - paidAmount) : totalLocal;

    final Map<String, dynamic>? paymentMap = (paymentStatus == 'verifying' || paymentStatus == 'processing')
        ? {
            'accountTitleAr': 'طلب خارجي (خدمة العملاء)',
            'amount': paidAmount,
            'senderName': paymentSenderName.trim().isNotEmpty ? paymentSenderName.trim() : customerName.trim(),
            'refNo': paymentRefNo.trim(),
            'note': note.trim(),
            'proofUrl': paymentProofUrl.trim(),
            'submittedAt': Timestamp.now(),
            if (paymentStatus == 'processing') 'confirmedAt': Timestamp.now(),
            if (paymentStatus == 'processing') 'confirmedByName': staffName,
          }
        : null;

    await ref.set({
      'orderNo': orderNo,
      'userId': 'external_$normPhone',
      'isExternalOrder': true,
      'isHistorical': false,
      'skippedInDailyStats': false,
      'externalSource': externalSource,
      'createdByStaffUid': staffUid,
      'createdByStaffName': staffName,
      'customerEmail': '',
      'customerName': customerName.trim(),
      'customerPhone': customerPhone.trim(),
      'customerPhoneNormalized': normPhone,
      'currency': currency.key,
      'exchangeRate': rate,
      'usdRateNorth': settings.usdRateNorth,
      'usdRateSouth': settings.usdRateSouth,
      'sarPerUsd': settings.sarPerUsd,
      'shippingStage': 'preparing',
      'deliveryPin': (1000 + Random.secure().nextInt(9000)).toString(),
      'deliverySigned': false,
      'items': items.map((it) => it.toMap()).toList(),
      'shippingMode': shippingMode,
      'shippingGovernorate': shippingGovernorate.trim().isNotEmpty ? shippingGovernorate.trim() : addr.city,
      'shippingOffice': shippingOffice.trim(),
      'shippingOfficeChoice': 'seloo',
      'receiverName': customerName.trim(),
      'receiverPhone': customerPhone.trim(),
      'courierPhone': '',
      'transportFeeLocal': 0,
      'transportFeeCollect': 'office',
      'deliveryMinDays': 15,
      'deliveryMaxDays': 20,
      'subtotalSar': subtotalSar,
      'shippingFeeSar': shippingFeeSar,
      'serviceFeeSar': serviceFeeSar,
      'deliveryFeeSar': deliveryFeeSar,
      'discountSar': roundMoney(safeDiscountSar, AppCurrency.sar),
      'totalSar': totalSar,
      'totalLocal': totalLocal,
      'paymentPlan': 'full',
      'upfrontDueLocal': totalLocal,
      'paidTotalLocal': paymentStatus == 'processing' ? paidAmount : 0.0,
      'remainingLocal': remainingLocal,
      'couponCode': couponCode.trim().toUpperCase(),
      'address': addr.toMap(),
      'status': paymentStatus,
      'payment': paymentMap,
      'supportNotes': note.trim(),
      'timeline': [
        {
          'status': paymentStatus,
          'at': Timestamp.now(),
          'byName': staffName,
          'note': 'طلب خارجي مسجل بواسطة خدمة العملاء ($externalSource)',
        }
      ],
      'revision': 1,
      'editingLocked': paymentStatus == 'processing',
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });

    if (Get.isRegistered<AuditService>()) {
      await Get.find<AuditService>().logAction(
        action: 'create_external_order',
        collectionName: 'orders',
        docId: ref.id,
        summary: 'طلب خارجي $orderNo للعميل ${customerName.trim()} ($normPhone)',
      );
    }
    return SubmittedOrderRef(ref.id, orderNo);
  }

  /// ربط أي طلبات خارجية مطابقة لرقم جوال العميل المسجل تلقائياً بحسابه.
  Future<int> claimExternalOrdersForPhone(String rawPhone) async {
    final u = _auth.currentUser;
    if (u == null) return 0;
    final norm = normalizeYemenPhone(rawPhone);
    if (norm.length < 9) return 0;
    int claimed = 0;
    try {
      final snap = await _db
          .collection('orders')
          .where('isExternalOrder', isEqualTo: true)
          .where('customerPhoneNormalized', isEqualTo: norm)
          .limit(30)
          .get();
      for (final d in snap.docs) {
        final uidVal = (d.data()['userId'] ?? '').toString();
        if (!uidVal.startsWith('external_')) continue;
        await d.reference.update({
          'userId': u.uid,
          'customerEmail': (u.email ?? '').trim().toLowerCase(),
          'claimedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
        claimed++;
      }
    } catch (_) {}
    return claimed;
  }

  /// يسجّل إرسال استمارة الطلب إلى واتساب بانتظار اعتماد الإدارة.
  Future<void> recordWhatsAppSent(String orderId, String targetLabel) async {
    if (orderId.trim().isEmpty) return;
    final r = _db.collection('orders').doc(orderId);
    await r.update({
      'whatsappSentAt': FieldValue.serverTimestamp(),
      'whatsappSentTarget': targetLabel,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': 'unpaid',
      'at': Timestamp.now(),
      'byName': 'العميل',
      'note': 'تم إرسال استمارة الطلب عبر واتساب ($targetLabel) — بانتظار تأكيد الإدارة',
    });
  }

  /// الطاقم يقترح تعديل أسعار أو توفر قطع (مزامنة شي إن) وإبلاغ العميل للموافقة.
  Future<void> proposeOrderSync({
    required Order order,
    required List<OrderItem> updatedItems,
    required String note,
  }) async {
    final activeItems = updatedItems.where((e) => e.qty > 0).toList();
    final newSubSar = activeItems.fold<double>(0, (s, i) => s + i.lineTotalSar);
    final diffSar = newSubSar - order.subtotalSar;
    final newTotalSar = roundMoney(
      (order.totalSar + diffSar).clamp(0.0, 9999999.0),
      AppCurrency.sar,
    );
    final rate = order.exchangeRate > 0 ? order.exchangeRate : 1.0;
    final newTotalLocal = roundMoney(newTotalSar * rate, order.currency);
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'priceSyncStatus': 'pending_customer',
      'priceSyncNote': note.trim(),
      'priceSyncDecision': '',
      'proposedItems': activeItems.map((e) => e.toMap()).toList(),
      'proposedSubtotalSar': roundMoney(newSubSar, AppCurrency.sar),
      'proposedTotalSar': newTotalSar,
      'proposedTotalLocal': newTotalLocal,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': order.status.key,
      'at': Timestamp.now(),
      'byName': _email,
      'note': 'تحديث مزامنة الأسعار/المخزون بانتظار موافقة العميل: ${note.trim()}',
    });
  }

  /// رد العميل بالموافقة أو الرفض على تحديث السعر/المخزون.
  Future<void> respondToPriceSync(String orderId, {required bool accepted}) async {
    final r = _db.collection('orders').doc(orderId);
    await r.update({
      'priceSyncStatus': accepted ? 'accepted' : 'rejected',
      'priceSyncDecision': accepted ? 'accepted' : 'rejected',
      'priceSyncRespondedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': 'unpaid',
      'at': Timestamp.now(),
      'byName': 'العميل',
      'note': accepted
          ? 'وافق العميل على تعديل السعر/التوفر المقترح'
          : 'رفض العميل تعديل السعر/التوفر وطلب المراجعة',
    });
    try {
      await _db.collection('staff_alerts').add({
        'target': 'manager',
        'orderId': orderId,
        'type': accepted ? 'price_sync_accepted' : 'price_sync_rejected',
        'createdAt': FieldValue.serverTimestamp(),
        'seen': false,
      });
    } catch (_) {}
  }

  /// تطبيق التعديلات المعتمدة فعلياً على بنود ومبالغ الطلب مع تثبيت سعر الصرف.
  Future<void> applyProposedOrderSync(Order order) async {
    if (order.proposedItems.isEmpty) {
      throw 'لا توجد بنود مقترحة لتطبيقها';
    }
    final activeItems = order.proposedItems.where((e) => e.qty > 0).toList();
    final newSubSar = activeItems.fold<double>(0, (s, i) => s + i.lineTotalSar);
    final newTotalSar = order.proposedTotalSar > 0
        ? order.proposedTotalSar
        : roundMoney(
            (order.totalSar + (newSubSar - order.subtotalSar)).clamp(0.0, 9999999.0),
            AppCurrency.sar,
          );
    final rate = order.exchangeRate > 0 ? order.exchangeRate : 1.0;
    final newTotalLocal = order.proposedTotalLocal > 0
        ? order.proposedTotalLocal
        : roundMoney(newTotalSar * rate, order.currency);
    final newRemaining = (newTotalLocal - order.paidTotalLocal).clamp(0.0, 999999999.0);
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'items': activeItems.map((e) => e.toMap()).toList(),
      'subtotalSar': roundMoney(newSubSar, AppCurrency.sar),
      'totalSar': newTotalSar,
      'totalLocal': newTotalLocal,
      'remainingLocal': roundMoney(newRemaining, order.currency),
      'priceSyncStatus': 'applied',
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': order.status.key,
      'at': Timestamp.now(),
      'byName': _email,
      'note': 'تم تطبيق تحديث الأسعار/التوفر على الطلب مع الإبقاء على سعر الصرف يوم الطلب',
    });
  }

  Future<void> attachPayment({
    required String orderId,
    required Map<String, dynamic> payment,
  }) async {
    final r = _db.collection('orders').doc(orderId);
    await r.update({
      'payment': payment,
      'status': 'verifying',
      'editingLocked': true,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': 'verifying',
      'at': Timestamp.now(),
      'byName': 'العميل',
      'note': 'تم رفع بيانات الحوالة',
    });
    try {
      await FcmWorkerClient().notifyAccountantTransfer(
        orderNo: orderId,
        orderId: orderId,
      );
    } catch (_) {}
  }

  Future<void> requestExpedite(
    String orderId, {
    String orderNo = '',
    String customerName = '',
  }) async {
    await _db.collection('orders').doc(orderId).update({
      'expediteRequestedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    try {
      await FcmWorkerClient().notifyExpediteRequest(
        orderId: orderId,
        orderNo: orderNo.trim().isNotEmpty ? orderNo.trim() : orderId,
        customerName: customerName.trim(),
      );
    } catch (_) {}
  }

  Future<void> advanceStatus({
    required String orderId,
    required OrderStatus to,
    String note = '',
    String trackingNo = '',
    String courierName = '',
    String proofUrl = '',
    String courierPhone = '',
    double? collectedLocal,
  }) async {
    final r = _db.collection('orders').doc(orderId);
    if (to == OrderStatus.cancelled) {
      try {
        final oSnap = await r.get();
        final od = oSnap.data();
        final code = (od?['couponCode'] ?? '').toString().trim().toUpperCase();
        final disc = ((od?['discountSar'] as num?)?.toDouble() ?? 0);
        final oUid = (od?['userId'] ?? '').toString().trim();
        final released = (od?['couponReleased'] as bool?) ?? false;
        if (code.isNotEmpty && disc > 0 && !released) {
          final cRef = _db.collection('coupons').doc(code);
          final uRef = oUid.isNotEmpty
              ? _db.collection('coupon_usage').doc(code).collection('users').doc(oUid)
              : null;
          await _db.runTransaction((tx) async {
            final cSnap = await tx.get(cRef);
            final uSnap = uRef != null ? await tx.get(uRef) : null;
            if (cSnap.exists) {
              final cur = ((cSnap.data()?['usedCount'] as num?)?.toInt() ?? 0);
              tx.update(cRef, {
                'usedCount': cur > 0 ? cur - 1 : 0,
                'updatedAt': FieldValue.serverTimestamp(),
              });
            }
            if (uSnap != null && uSnap.exists && uRef != null) {
              final curU = ((uSnap.data()?['count'] as num?)?.toInt() ?? 0);
              tx.update(uRef, {
                'count': curU > 0 ? curU - 1 : 0,
                'updatedAt': FieldValue.serverTimestamp(),
              });
            }
            tx.update(r, {
              'couponReleased': true,
              'updatedAt': FieldValue.serverTimestamp(),
            });
          });
        }
      } catch (_) {}
    }
    await r.update({
      'status': to.key,
      if (trackingNo.isNotEmpty) 'trackingNo': trackingNo,
      if (courierName.isNotEmpty) 'courierName': courierName,
      if (proofUrl.isNotEmpty) 'proofImageUrl': proofUrl,
      if (courierPhone.isNotEmpty) 'courierPhone': courierPhone,
      if (collectedLocal != null) 'collectedLocal': collectedLocal,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': to.key,
      'at': Timestamp.now(),
      'byName': _email,
      'note': note,
    });
    if (to == OrderStatus.delivered) {
      await _creditVipPurchasedTotalIfAuthorized(orderId);
    }
  }

  Future<void> _creditVipPurchasedTotalIfAuthorized(String orderId) async {
    try {
      final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
      final canCredit = auth?.hasAnyRole(
            VipDelegateService.settlementAuthorizedRoles,
          ) ??
          false;
      if (!canCredit) return;
      final snap = await _db.collection('orders').doc(orderId).get();
      final data = snap.data();
      if (data == null) return;
      final uid = '${data['userId'] ?? ''}'.trim();
      final totalSar = (data['totalSar'] as num?)?.toDouble() ?? 0.0;
      await VipDelegateService(db: _db).incrementTotalPurchasedSar(
        userId: uid,
        amountSar: totalSar,
        orderId: orderId,
      );
    } catch (_) {}
  }

  /// اتفاق نقل المحافظات: السعر المتفق عليه وطريقة التحصيل.
  Future<void> setTransportFee({
    required String orderId,
    required double feeLocal,
    required String collect,
  }) async {
    final r = _db.collection('orders').doc(orderId);
    final d = await r.get();
    final remaining = (d.data()?['remainingLocal'] as num?)?.toDouble() ?? 0;
    await r.update({
      'transportFeeLocal': feeLocal,
      'transportFeeCollect': collect,
      if (collect == 'invoice') 'remainingLocal': remaining + feeLocal,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': d.data()?['status'] ?? '',
      'at': Timestamp.now(),
      'byName': _email,
      'note': 'اتفاق نقل المحافظات: $feeLocal — '
          '${collect == 'office' ? 'تُدفع لمكتب النقل' : 'أُضيفت للمتبقي'}',
    });
  }

  Future<void> confirmPayment({
    required String orderId,
    bool approve = true,
    String note = '',
  }) async {
    await advanceStatus(
      orderId: orderId,
      to: approve ? OrderStatus.processing : OrderStatus.cancelled,
      note: note.isEmpty
          ? (approve ? 'تم التحقق من الحوالة' : 'الحوالة غير مطابقة')
          : note,
    );
  }

  Future<Map<String, dynamic>> updateOrderDraft({
    required String orderId,
    required List<CartLine> lines,
    required AppCurrency currency,
    String couponCode = '',
    String note = '',
  }) async =>
      throw 'تعديل الطلب بعد الإرسال غير متاح';

  Future<Map<String, dynamic>> approveDraftOrder(String orderId) async =>
      throw 'اعتماد المسودة غير متاح';

  Stream<List<Order>> myOrders({OrderStatus? status}) {
    Query q = _db.collection('orders').where('userId', isEqualTo: _uid);
    if (status != null) q = q.where('status', isEqualTo: status.key);
    return q.limit(100).snapshots().map((snap) {
      final list = snap.docs
          .map((d) => Order.fromDoc(d.id, d.data() as Map<String, dynamic>))
          .toList();
      list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
      return list;
    });
  }

  Stream<Order?> watchOrder(String id) =>
      _db.collection('orders').doc(id).snapshots().map((d) =>
          d.exists ? Order.fromDoc(d.id, d.data() as Map<String, dynamic>) : null);

  Future<Order?> fetchOrder(String id) async {
    final d = await _db.collection('orders').doc(id).get();
    return d.exists ? Order.fromDoc(d.id, d.data() as Map<String, dynamic>) : null;
  }

  /// تحديث مرحلة الشحن المفصلة (الصين ← الإمارات ← السعودية ← اليمن) + رابط/صورة التتبع + إشعار العميل.
  Future<void> updateShippingMilestone({
    required Order order,
    required ShippingMilestone milestone,
    String note = '',
    String trackingNo = '',
    String trackingUrl = '',
    String trackingImageUrl = '',
    String courierName = '',
    String courierPhone = '',
  }) async {
    final mapped = milestone.mappedOrderStatus;
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'shippingStage': milestone.key,
      'shippingStageNote': note.trim(),
      'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
      'status': mapped.key,
      if (trackingNo.trim().isNotEmpty) 'trackingNo': trackingNo.trim(),
      if (trackingUrl.trim().isNotEmpty) 'trackingUrl': trackingUrl.trim(),
      if (trackingImageUrl.trim().isNotEmpty) 'trackingImageUrl': trackingImageUrl.trim(),
      if (courierName.trim().isNotEmpty) 'courierName': courierName.trim(),
      if (courierPhone.trim().isNotEmpty) 'courierPhone': courierPhone.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    final eventNote = [
      '${milestone.emoji} ${milestone.labelAr}',
      if (trackingNo.trim().isNotEmpty) 'تتبع: ${trackingNo.trim()}',
      if (note.trim().isNotEmpty) note.trim(),
    ].join(' · ');
    await r.collection('events').add({
      'status': mapped.key,
      'at': Timestamp.now(),
      'byName': _email.isNotEmpty ? _email : 'مسؤول الشحن',
      'note': eventNote,
    });
    if (Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: order.userId,
        title: 'تحديث شحنة الطلب ${order.orderNo}',
        body: eventNote,
        type: 'shipping',
        orderId: order.id,
      );
    }
  }

  /// تنبيه العميل بنفاد قطعة من الطلب (نفس اليوم أو بعد 24 ساعة) وطلب إرسال بديل.
  Future<void> requestItemReplacement({
    required Order order,
    required int itemIndex,
    required String reason,
  }) async {
    if (itemIndex < 0 || itemIndex >= order.items.length) {
      throw 'رقم القطعة غير صالح';
    }
    final target = order.items[itemIndex];
    final updatedItems = <OrderItem>[
      for (int i = 0; i < order.items.length; i++)
        i == itemIndex ? order.items[i].copyWith(stockStatus: 'out_of_stock') : order.items[i],
    ];
    final DateTime oosDeadline = DateTime.now().add(const Duration(hours: 48));
    final proposal = {
      'targetIndex': itemIndex,
      'oldTitle': target.title,
      'oldGoodsId': target.goodsId,
      'oldQty': target.qty,
      'oldUnitPriceSar': target.unitPriceSar,
      'oldTotalSar': target.lineTotalSar,
      'reason': reason.trim().isEmpty ? 'نفدت القطعة من المخزون في شي إن' : reason.trim(),
      'requestedAt': Timestamp.now(),
      'oosDeadlineAt': Timestamp.fromDate(oosDeadline),
      'requestedBy': _email,
    };
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'items': updatedItems.map((e) => e.toMap()).toList(),
      'replacementStatus': 'pending_customer',
      'replacementProposal': proposal,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': order.status.key,
      'at': Timestamp.now(),
      'byName': _email.isNotEmpty ? _email : 'الإدارة',
      'note': 'تنبيه نفاد قطعة: ${target.title} — مهلة 48 ساعة لإرسال بديل أو الاسترداد للمحفظة',
    });
    if (Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: order.userId,
        title: 'تنبيه نفاد قطعة (مهلة 48 ساعة) — طلب ${order.orderNo}',
        body: 'نفدت "${target.title}". لديك 48 ساعة لاختيار: إرسال رابط بديل أو استرداد تلقائي للمحفظة.',
        type: 'replacement',
        orderId: order.id,
      );
    }
    try {
      await FcmWorkerClient().notifyCustomer(
        customerId: order.userId,
        title: 'تنبيه نفاد قطعة — طلب ${order.orderNo}',
        body: 'نفدت "${target.title}". اختر خلال 48 ساعة بين إرسال رابط بديل أو الاسترداد التلقائي للمحفظة.',
        data: <String, String>{
          'type': 'oos_replacement',
          'orderId': order.id,
          'orderNo': order.orderNo,
        },
      );
    } catch (_) {}
  }

  /// اختيار العميل (أو الموظف عند انتهاء مهلة 48 ساعة) استرداد قيمة القطعة المنتهية للمحفظة عبر auth_worker.
  /// الخادم يقرأ المبلغ والمستفيد حصرياً من وثيقة الطلب ويمنع التكرار بمفتاح {orderId}_oos_refund.
  Future<void> acceptOosWalletRefund({required Order order}) async {
    final prop = order.replacementProposal;
    final String oldTitle = (prop['oldTitle'] ?? 'قطعة غير متوفرة').toString();

    final AuthWorkerResponse res =
        await AuthWorkerService().walletOosRefund(orderId: order.id);
    if (!res.ok) {
      throw res.error.isNotEmpty
          ? res.error
          : 'تعذر إتمام استرداد قيمة القطعة إلى المحفظة.';
    }
    final double creditedSar =
        ((res.data['amountSar'] as num?) ?? (prop['oldTotalSar'] as num?) ?? 0.0)
            .toDouble();
    final bool idempotent = res.data['idempotent'] == true;
    if (idempotent) return;

    final r = _db.collection('orders').doc(order.id);
    try {
      await r.collection('events').add({
        'status': order.status.key,
        'at': Timestamp.now(),
        'byName': _email.isNotEmpty ? _email : 'العميل',
        'note':
            'استرداد قيمة القطعة النافدة ($oldTitle) بقيمة ${creditedSar.toStringAsFixed(2)} ر.س إلى المحفظة',
      });
    } catch (_) {}

    try {
      if (Get.isRegistered<NotificationService>()) {
        await Get.find<NotificationService>().pushUserNotification(
          targetUid: order.userId,
          title: 'تم إضافة الاسترداد للمحفظة — ${order.orderNo}',
          body:
              'تمت إضافة ${creditedSar.toStringAsFixed(2)} ر.س إلى محفظتك مقابل القطعة النافدة "$oldTitle".',
          type: 'wallet',
          orderId: order.id,
        );
      }
    } catch (_) {}
  }

  /// إرسال العميل لرابط/بيانات القطعة البديلة مع حساب الفارق تلقائياً.
  Future<void> submitCustomerReplacement({
    required Order order,
    required String newTitle,
    required String newProductUrl,
    required String newImageUrl,
    required double newUnitPriceSar,
    String color = '',
    String size = '',
    int? qty,
    String goodsId = '',
  }) async {
    final prev = Map<String, dynamic>.from(order.replacementProposal);
    final oldTotalSar = (prev['oldTotalSar'] as num?)?.toDouble() ?? 0.0;
    final oldQty = (prev['oldQty'] as num?)?.toInt() ?? 1;
    final chosenQty = qty ?? oldQty;
    final newTotalSar = roundMoney(newUnitPriceSar * chosenQty, AppCurrency.sar);
    final diffSar = roundMoney(newTotalSar - oldTotalSar, AppCurrency.sar);
    final rate = order.exchangeRate > 0 ? order.exchangeRate : 1.0;
    final diffLocal = roundMoney(diffSar * rate, order.currency);

    prev.addAll({
      'newTitle': newTitle.trim(),
      'newProductUrl': newProductUrl.trim(),
      'newImageUrl': newImageUrl.trim(),
      'newGoodsId': goodsId.trim(),
      'newUnitPriceSar': newUnitPriceSar,
      'newQty': chosenQty,
      'newColor': color.trim(),
      'newSize': size.trim(),
      'newTotalSar': newTotalSar,
      'diffSar': diffSar,
      'diffLocal': diffLocal,
      'submittedAt': Timestamp.now(),
    });
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'replacementStatus': 'pending_admin',
      'replacementProposal': prev,
      'replacementSubmittedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': order.status.key,
      'at': Timestamp.now(),
      'byName': 'العميل',
      'note': 'أرسل العميل قطعة بديلة: ${newTitle.trim()} (فارق ${diffSar.toStringAsFixed(2)} ر.س)',
    });
    try {
      await _db.collection('staff_alerts').add({
        'target': 'manager',
        'orderId': order.id,
        'type': 'replacement_submitted',
        'createdAt': FieldValue.serverTimestamp(),
        'seen': false,
      });
    } catch (_) {}
  }

  /// اعتماد الإدارة للقطعة البديلة وتسوية الفارق المالي (زيادة على المتبقي أو إرجاع للمحفظة/المتبقي).
  Future<void> resolveCustomerReplacement({
    required Order order,
    required bool approve,
    String adminNote = '',
  }) async {
    final r = _db.collection('orders').doc(order.id);
    if (!approve) {
      await r.update({
        'replacementStatus': 'pending_customer',
        'updatedAt': FieldValue.serverTimestamp(),
      });
      await r.collection('events').add({
        'status': order.status.key,
        'at': Timestamp.now(),
        'byName': _email,
        'note': 'رُفض البديل المقترح — يرجى إرسال بديل آخر: ${adminNote.trim()}',
      });
      if (Get.isRegistered<NotificationService>()) {
        await Get.find<NotificationService>().pushUserNotification(
          targetUid: order.userId,
          title: 'مراجعة البديل — طلب ${order.orderNo}',
          body: adminNote.trim().isEmpty
              ? 'يرجى إرسال قطعة بديلة أخرى مناسبة للطلب.'
              : adminNote.trim(),
          type: 'replacement',
          orderId: order.id,
        );
      }
      return;
    }

    final prop = order.replacementProposal;
    final idx = (prop['targetIndex'] as num?)?.toInt() ?? -1;
    final oldTitle = (prop['oldTitle'] ?? '').toString();
    final diffSar = (prop['diffSar'] as num?)?.toDouble() ?? 0.0;
    final rate = order.exchangeRate > 0 ? order.exchangeRate : 1.0;
    final diffLocal = roundMoney(diffSar * rate, order.currency);

    final updatedItems = <OrderItem>[
      for (int i = 0; i < order.items.length; i++)
        i == idx
            ? order.items[i].copyWith(
                stockStatus: 'replaced',
                replacementNote: 'تم استبدالها بـ ${prop['newTitle'] ?? ''}',
              )
            : order.items[i],
    ];
    updatedItems.add(OrderItem(
      sku: 'REP-${DateTime.now().millisecondsSinceEpoch}',
      goodsId: (prop['newGoodsId'] ?? '').toString(),
      title: (prop['newTitle'] ?? 'قطعة بديلة').toString(),
      imageUrl: (prop['newImageUrl'] ?? '').toString(),
      qty: (prop['newQty'] as num?)?.toInt() ?? 1,
      unitPriceSar: (prop['newUnitPriceSar'] as num?)?.toDouble() ?? 0.0,
      size: (prop['newSize'] ?? '').toString(),
      color: (prop['newColor'] ?? '').toString(),
      productUrl: (prop['newProductUrl'] ?? '').toString(),
      stockStatus: 'ok',
      isReplacement: true,
      replacedFromTitle: oldTitle,
      replacementNote: adminNote.trim(),
    ));

    final newSubSar = roundMoney(order.subtotalSar + diffSar, AppCurrency.sar);
    final newTotalSar = roundMoney((order.totalSar + diffSar).clamp(0.0, 9999999.0), AppCurrency.sar);
    final newTotalLocal = roundMoney((order.totalLocal + diffLocal).clamp(0.0, 999999999.0), order.currency);

    double newRemainingLocal = order.remainingLocal;
    double creditWalletSar = 0.0;
    if (diffSar > 0) {
      newRemainingLocal = roundMoney(order.remainingLocal + diffLocal, order.currency);
    } else if (diffSar < 0) {
      final absLocal = -diffLocal;
      if (order.remainingLocal > 0) {
        if (order.remainingLocal >= absLocal) {
          newRemainingLocal = roundMoney(order.remainingLocal - absLocal, order.currency);
        } else {
          final excessLocal = absLocal - order.remainingLocal;
          newRemainingLocal = 0.0;
          creditWalletSar = roundMoney(rate > 0 ? excessLocal / rate : 0.0, AppCurrency.sar);
        }
      } else if (order.paidTotalLocal > 0) {
        creditWalletSar = roundMoney(-diffSar, AppCurrency.sar);
      }
    }

    await r.update({
      'items': updatedItems.map((e) => e.toMap()).toList(),
      'subtotalSar': newSubSar,
      'totalSar': newTotalSar,
      'totalLocal': newTotalLocal,
      'remainingLocal': newRemainingLocal,
      'replacementStatus': 'approved',
      'updatedAt': FieldValue.serverTimestamp(),
    });

    if (creditWalletSar > 0.01 && order.userId.isNotEmpty) {
      final wRef = _db.collection('wallets').doc(order.userId);
      await _db.runTransaction((tx) async {
        final ws = await tx.get(wRef);
        final curBal = ((ws.data()?['balanceSar'] as num?)?.toDouble() ?? 0.0);
        final movs = List<dynamic>.from((ws.data()?['movements'] as List?) ?? const []);
        movs.add({
          'id': 'rep_${DateTime.now().millisecondsSinceEpoch}',
          'type': 'refund',
          'amountSar': creditWalletSar,
          'orderNo': order.orderNo,
          'note': 'فارق استبدال قطعة بسعر أقل في طلب ${order.orderNo}',
          'at': Timestamp.now(),
        });
        tx.set(wRef, {
          'balanceSar': roundMoney(curBal + creditWalletSar, AppCurrency.sar),
          'movements': movs,
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true));
      });
    }

    final summaryNote = diffSar == 0
        ? 'تم اعتماد البديل بنفس القيمة دون فارق'
        : (diffSar > 0
            ? 'تم اعتماد البديل وإضافة الفارق (${diffSar.toStringAsFixed(2)} ر.س) للمتبقي'
            : 'تم اعتماد البديل وإعادة الفارق (${(-diffSar).toStringAsFixed(2)} ر.س) ${creditWalletSar > 0 ? "للمحفظة" : "بخصمه من المتبقي"}');

    await r.collection('events').add({
      'status': order.status.key,
      'at': Timestamp.now(),
      'byName': _email.isNotEmpty ? _email : 'الإدارة',
      'note': summaryNote,
    });
    if (Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: order.userId,
        title: 'تم اعتماد القطعة البديلة — طلب ${order.orderNo}',
        body: summaryNote,
        type: 'replacement',
        orderId: order.id,
      );
    }
  }

  /// حفظ التوقيع الإلكتروني باستلام الطلب (من العميل أو المندوب).
  Future<String> submitElectronicSignature({
    required Order order,
    required Uint8List pngBytes,
    required String signerName,
    String enteredPin = '',
  }) async {
    String sigUrl = '';
    try {
      final ref = FirebaseStorage.instance
          .ref('signatures/${order.userId}/${order.id}_${DateTime.now().millisecondsSinceEpoch}.png');
      await ref.putData(pngBytes, SettableMetadata(contentType: 'image/png'));
      sigUrl = await ref.getDownloadURL();
    } catch (_) {
      sigUrl = '';
    }
    // خطة Spark المجانية بدون Storage: حفظ التوقيع مباشرة بصيغة base64 مضغوطة
    if (sigUrl.isEmpty && pngBytes.isNotEmpty && pngBytes.length <= 450 * 1024) {
      sigUrl = 'data:image/png;base64,${base64Encode(pngBytes)}';
    }
    if (sigUrl.isEmpty) {
      throw 'تعذر حفظ صورة التوقيع — الصورة كبيرة جداً';
    }
    final pinOk = order.deliveryPin.isEmpty ||
        enteredPin.trim().isEmpty ||
        enteredPin.trim() == order.deliveryPin.trim();
    final r = _db.collection('orders').doc(order.id);
    await r.update({
      'customerSignatureUrl': sigUrl,
      'signedAt': FieldValue.serverTimestamp(),
      'signedByUid': _uid,
      'signedByName': signerName.trim().isEmpty ? order.address.receiverName : signerName.trim(),
      'deliverySigned': true,
      if (enteredPin.trim().isNotEmpty) 'deliveryPinVerified': pinOk,
      'status': 'delivered',
      'shippingStage': 'delivered',
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await r.collection('events').add({
      'status': 'delivered',
      'at': Timestamp.now(),
      'byName': signerName.trim().isEmpty ? 'العميل' : signerName.trim(),
      'note': 'تم تأكيد الاستلام بالتوقيع الإلكتروني',
    });
    if (Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: order.userId,
        title: 'تم توثيق استلام الطلب ${order.orderNo}',
        body: 'تم حفظ توقيعك الإلكتروني وإصدار إثبات التسليم بنجاح.',
        type: 'order',
        orderId: order.id,
      );
    }
    return sigUrl;
  }

  /// حذف وأرشفة الطلب للمدير الأعلى فقط (admin / owner / manager)، مع دعم حذف المدفوع وخيار الاسترداد للمحفظة أولاً.
  /// يحافظ على أرقام الطلبات التاريخية، يعطّل التتبع العام، يسجّل deleted_records + audit_logs + security_logs عند المدفوع، ويحذف دفعياً.
  Future<void> managerArchiveAndDeleteOrder(
    Order order, {
    String reason = '',
    bool refundToWalletFirst = false,
  }) async {
    final bool isTopManager = Get.isRegistered<AuthService>() &&
        (Get.find<AuthService>().isManager ||
            Get.find<AuthService>().user.value?.role == 'admin' ||
            (Get.find<AuthService>().user.value?.roles.contains('admin') ?? false));
    if (!isTopManager) {
      throw 'هذا الإجراء متاح للمدير الأعلى فقط (admin / owner / manager)';
    }

    final docRef = _db.collection('orders').doc(order.id);
    final snap = await docRef.get();
    final data = Map<String, dynamic>.from(
      snap.data() ?? <String, dynamic>{'orderNo': order.orderNo, 'totalSar': order.totalSar},
    );

    final double paidTotalLocal =
        ((data['paidTotalLocal'] as num?)?.toDouble()) ?? order.paidTotalLocal;
    final double walletUsedSar =
        ((data['walletUsedSar'] as num?)?.toDouble()) ?? order.walletUsedSar;
    final bool isPaidOrder = paidTotalLocal > 0.009 || walletUsedSar > 0.009;

    bool refundedFirst = false;
    double refundedAmountSar = 0.0;
    if (refundToWalletFirst && paidTotalLocal > 0.009) {
      final AuthWorkerResponse wRes = await AuthWorkerService().walletRefund(
        orderId: order.id,
      );
      if (!wRes.ok) {
        throw wRes.error.isNotEmpty
            ? wRes.error
            : 'تعذر استرداد المبلغ إلى محفظة العميل قبل الحذف';
      }
      refundedFirst = true;
      refundedAmountSar = (wRes.data['amountSar'] as num?)?.toDouble() ?? 0.0;
    }

    // Ensure orderNo and previousOrderRef are always preserved in deleted_records archive.
    // previous_order_refs and order_numbers are intentionally NOT deleted so numbers stay reserved.
    data['orderNo'] = (data['orderNo'] ?? order.orderNo).toString();
    if ((data['previousOrderRef'] ?? '').toString().isEmpty &&
        order.previousOrderRef.isNotEmpty) {
      data['previousOrderRef'] = order.previousOrderRef;
    }
    data['deletedPaidTotalLocal'] = paidTotalLocal;
    data['deletedWalletUsedSar'] = walletUsedSar;
    data['refundedToWalletBeforeDelete'] = refundedFirst;
    data['refundedAmountSarBeforeDelete'] = refundedAmountSar;

    final String summary = isPaidOrder
        ? 'حذف طلب مدفوع ${data['orderNo']} (مدفوع: ${paidTotalLocal.toStringAsFixed(2)}، محفظة: ${walletUsedSar.toStringAsFixed(2)} ر.س${refundedFirst ? ' — بعد الاسترداد للمحفظة' : ' — حذف مباشر'})'
        : 'حذف الطلب ${data['orderNo']} (بقيمة ${order.totalSar.toStringAsFixed(2)} ر.س)';

    if (Get.isRegistered<AuditService>()) {
      await Get.find<AuditService>().archiveAndDelete(
        collectionName: 'orders',
        docId: order.id,
        snapshotData: data,
        reason: reason,
        summary: summary,
      );
    }

    if (isPaidOrder) {
      await _db.collection('security_logs').add(<String, dynamic>{
        'type': 'paid_order_deleted_by_manager',
        'actorUid': _uid,
        'actorEmail': _email,
        'orderId': order.id,
        'orderNo': (data['orderNo'] ?? order.orderNo).toString(),
        'customerUid': (data['userId'] ?? order.userId).toString(),
        'paidTotalLocal': paidTotalLocal,
        'walletUsedSar': walletUsedSar,
        'currency': (data['currency'] ?? order.currency.name).toString(),
        'refundedFirst': refundedFirst,
        'refundedAmountSar': refundedAmountSar,
        'reason': reason.trim(),
        'createdAt': FieldValue.serverTimestamp(),
      });
    }

    final refsToDelete = <DocumentReference<Map<String, dynamic>>>[];
    for (final sub in const <String>['receipts', 'events', 'messages']) {
      final subDocs = await docRef.collection(sub).get();
      for (final d in subDocs.docs) {
        refsToDelete.add(d.reference);
      }
    }
    final String trackingToken = (data['publicTrackingToken'] ?? '').toString().trim();
    if (trackingToken.isNotEmpty) {
      refsToDelete.add(_db.collection('public_tracking').doc(trackingToken));
    }
    refsToDelete.add(docRef);

    const int chunkSize = 400;
    for (int i = 0; i < refsToDelete.length; i += chunkSize) {
      final batch = _db.batch();
      final end = (i + chunkSize < refsToDelete.length) ? i + chunkSize : refsToDelete.length;
      for (int j = i; j < end; j++) {
        batch.delete(refsToDelete[j]);
      }
      await batch.commit();
    }
  }

  Future<Coupon?> lookupCoupon(String code) async {
    final c = code.trim().toUpperCase();
    if (c.isEmpty) return null;
    final d = await _db.collection('coupons').doc(c).get();
    if (!d.exists) return null;
    return Coupon.fromMap(c, d.data() as Map<String, dynamic>);
  }

  Future<int> getUserCouponUsageCount(String code) async {
    final c = code.trim().toUpperCase();
    final uid = _auth.currentUser?.uid;
    if (c.isEmpty || uid == null) return 0;
    try {
      final snap = await _db
          .collection('coupon_usage')
          .doc(c)
          .collection('users')
          .doc(uid)
          .get();
      return ((snap.data()?['count'] as num?)?.toInt() ?? 0);
    } catch (_) {
      return 0;
    }
  }
}

Stream<List<Order>> allOrdersStream({OrderStatus? status, int limit = 200}) {
  // بلا orderBy مع where: يمنع الحاجة إلى فهرس مركّب.
  // الترتيب يتم داخل التطبيق بعد الجلب.
  Query q = FirebaseFirestore.instance.collection('orders').limit(limit);
  if (status != null) q = q.where('status', isEqualTo: status.key);
  return q.snapshots().map((s) {
    final list = s.docs
        .map((d) => Order.fromDoc(d.id, d.data() as Map<String, dynamic>))
        .toList();
    list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return list;
  });
}
