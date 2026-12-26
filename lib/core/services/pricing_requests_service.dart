import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';

import '../../features/cart/domain/cart_item.dart';
import '../../features/v3/services/fcm_worker_client.dart';
import 'notification_service.dart';

class PricingRequest {
  const PricingRequest({
    required this.id,
    required this.customerId,
    required this.customerName,
    required this.customerPhone,
    required this.shareUrl,
    required this.items,
    required this.webTotalSar,
    required this.approvedTotalSar,
    required this.status,
    this.customerFcmToken = '',
    this.claimedByUid = '',
    this.claimedByName = '',
    this.pricedByUid = '',
    this.pricedByName = '',
    this.note = '',
    this.quoteRef = '',
    this.orderId = '',
    this.createdAt,
    this.pricedAt,
    this.expiresAt,
  });

  final String id;
  final String customerId;
  final String customerName;
  final String customerPhone;
  final String shareUrl;
  final List<Map<String, dynamic>> items;
  final double webTotalSar;
  final double approvedTotalSar;
  /// pending_review | in_review | priced_waiting_customer | confirmed | expired | cancelled
  final String status;
  final String customerFcmToken;
  final String claimedByUid;
  final String claimedByName;
  final String pricedByUid;
  final String pricedByName;
  final String note;
  final String quoteRef;
  final String orderId;
  final DateTime? createdAt;
  final DateTime? pricedAt;
  final DateTime? expiresAt;

  bool get isClaimed => claimedByUid.trim().isNotEmpty;
  bool get isExpired {
    if (status == 'expired') return true;
    if (expiresAt == null) return false;
    return DateTime.now().isAfter(expiresAt!);
  }

  static DateTime? _ts(dynamic raw) {
    if (raw is Timestamp) return raw.toDate();
    if (raw is DateTime) return raw;
    if (raw is String) return DateTime.tryParse(raw);
    return null;
  }

  factory PricingRequest.fromDoc(String id, Map<String, dynamic> data) {
    final List<Map<String, dynamic>> parsedItems = ((data['items'] as List?) ??
            const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((Map<dynamic, dynamic> e) => Map<String, dynamic>.from(e))
        .toList();

    return PricingRequest(
      id: id,
      customerId: '${data['customerId'] ?? ''}'.trim(),
      customerName: '${data['customerName'] ?? ''}'.trim(),
      customerPhone: '${data['customerPhone'] ?? ''}'.trim(),
      shareUrl: '${data['shareUrl'] ?? ''}'.trim(),
      items: parsedItems,
      webTotalSar: ((data['webTotalSar'] as num?) ?? 0).toDouble(),
      approvedTotalSar: ((data['approvedTotalSar'] as num?) ?? 0).toDouble(),
      status: '${data['status'] ?? 'pending_review'}'.trim(),
      customerFcmToken: '${data['customerFcmToken'] ?? ''}'.trim(),
      claimedByUid: '${data['claimedByUid'] ?? ''}'.trim(),
      claimedByName: '${data['claimedByName'] ?? ''}'.trim(),
      pricedByUid: '${data['pricedByUid'] ?? ''}'.trim(),
      pricedByName: '${data['pricedByName'] ?? ''}'.trim(),
      note: '${data['note'] ?? ''}'.trim(),
      quoteRef: '${data['quoteRef'] ?? ''}'.trim(),
      orderId: '${data['orderId'] ?? ''}'.trim(),
      createdAt: _ts(data['createdAt']),
      pricedAt: _ts(data['pricedAt']),
      expiresAt: _ts(data['expiresAt']),
    );
  }
}

/// خدمة غرفة عمليات تسعير العملاء (`pricing_requests`).
class PricingRequestsService {
  PricingRequestsService({
    FirebaseFirestore? db,
    FirebaseAuth? auth,
    FcmWorkerClient? fcmClient,
  })  : _db = db,
        _auth = auth,
        _fcmClient = fcmClient;

  final FirebaseFirestore? _db;
  final FirebaseAuth? _auth;
  final FcmWorkerClient? _fcmClient;

  FirebaseFirestore get _firestore => _db ?? FirebaseFirestore.instance;
  FirebaseAuth get _firebaseAuth => _auth ?? FirebaseAuth.instance;
  FcmWorkerClient get _fcm => _fcmClient ?? FcmWorkerClient();

  CollectionReference<Map<String, dynamic>> get _col =>
      _firestore.collection('pricing_requests');

  Future<String> createRequest({
    required List<CartItem> items,
    required String shareUrl,
    String customerName = '',
    String customerPhone = '',
    String note = '',
  }) async {
    final User? u = _firebaseAuth.currentUser;
    if (u == null) throw 'يجب تسجيل الدخول لإرسال طلب التسعير';

    String fcmToken = '';
    String resolvedName = customerName.trim();
    String resolvedPhone = customerPhone.trim();
    try {
      final DocumentSnapshot<Map<String, dynamic>> userSnap =
          await _firestore.collection('users').doc(u.uid).get();
      final Map<String, dynamic>? ud = userSnap.data();
      if (ud != null) {
        fcmToken = '${ud['fcmToken'] ?? ''}'.trim();
        if (resolvedName.isEmpty) {
          resolvedName = '${ud['firstName'] ?? ''} ${ud['lastName'] ?? ''}'.trim();
        }
        if (resolvedPhone.isEmpty) {
          resolvedPhone = '${ud['phone'] ?? ''}'.trim();
        }
      }
    } catch (_) {}

    final double webTotal = items.fold<double>(
      0.0,
      (double sum, CartItem it) => sum + it.effectiveWebPrice * it.quantity,
    );

    final DocumentReference<Map<String, dynamic>> ref = _col.doc();
    final String quoteRef =
        'PR-${DateTime.now().millisecondsSinceEpoch % 100000}';
    await ref.set(<String, dynamic>{
      'customerId': u.uid,
      'customerName':
          resolvedName.isNotEmpty ? resolvedName : (u.displayName ?? 'عميل'),
      'customerPhone': resolvedPhone,
      'customerFcmToken': fcmToken,
      'shareUrl': shareUrl.trim(),
      'items': items
          .map((CartItem e) => <String, dynamic>{
                'lineId': e.lineId,
                'goodsId': e.goodsId,
                'title': e.title,
                'imageUrl': e.imageUrl,
                'color': e.color,
                'size': e.size,
                'qty': e.quantity,
                'webPriceSar': e.effectiveWebPrice,
              })
          .toList(),
      'webTotalSar': double.parse(webTotal.toStringAsFixed(2)),
      'approvedTotalSar': 0.0,
      'status': 'pending_review',
      'quoteRef': quoteRef,
      'note': note.trim(),
      'claimedByUid': '',
      'claimedByName': '',
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    return ref.id;
  }

  Stream<List<PricingRequest>> watchOpenQueue({int limit = 50}) {
    return _col
        .where('status', whereIn: const <String>[
          'pending_review',
          'in_review',
          'priced_waiting_customer',
        ])
        .orderBy('createdAt', descending: true)
        .limit(limit)
        .snapshots()
        .map(
          (QuerySnapshot<Map<String, dynamic>> snap) => snap.docs
              .map((QueryDocumentSnapshot<Map<String, dynamic>> d) =>
                  PricingRequest.fromDoc(d.id, d.data()))
              .toList(),
        );
  }

  Stream<List<PricingRequest>> watchCustomerRequests(String uid) {
    return _col
        .where('customerId', isEqualTo: uid)
        .orderBy('createdAt', descending: true)
        .limit(15)
        .snapshots()
        .map(
          (QuerySnapshot<Map<String, dynamic>> snap) => snap.docs
              .map((QueryDocumentSnapshot<Map<String, dynamic>> d) =>
                  PricingRequest.fromDoc(d.id, d.data()))
              .toList(),
        );
  }

  /// آلية القفل (Claim Lock) لمنع تضارب الموظفين.
  Future<bool> claimRequest({
    required String requestId,
    required String staffUid,
    required String staffName,
  }) async {
    final DocumentReference<Map<String, dynamic>> ref = _col.doc(requestId);
    return _firestore.runTransaction<bool>((Transaction tx) async {
      final DocumentSnapshot<Map<String, dynamic>> snap = await tx.get(ref);
      if (!snap.exists || snap.data() == null) return false;
      final Map<String, dynamic> data = snap.data()!;
      final String curClaimUid = '${data['claimedByUid'] ?? ''}'.trim();
      final String status = '${data['status'] ?? ''}'.trim();
      if (status != 'pending_review' && status != 'in_review') return false;
      if (curClaimUid == staffUid) {
        return true;
      }
      if (curClaimUid.isNotEmpty) {
        return false;
      }
      final int prevCount =
          ((data['claimCount'] as num?)?.toInt() ?? 0).clamp(0, 1000000);
      final bool hasFirstClaim = data['firstClaimedAt'] != null;
      tx.update(ref, <String, dynamic>{
        'status': 'in_review',
        'claimedByUid': staffUid,
        'claimedByName': staffName.trim().isNotEmpty ? staffName.trim() : 'موظف',
        'claimedAt': FieldValue.serverTimestamp(),
        if (!hasFirstClaim) 'firstClaimedAt': FieldValue.serverTimestamp(),
        'claimCount': prevCount + 1,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      return true;
    });
  }

  Future<void> releaseClaim(String requestId) async {
    final DocumentReference<Map<String, dynamic>> ref = _col.doc(requestId);
    await _firestore.runTransaction<void>((Transaction tx) async {
      final DocumentSnapshot<Map<String, dynamic>> snap = await tx.get(ref);
      if (!snap.exists || snap.data() == null) return;
      final Map<String, dynamic> data = snap.data()!;
      final int prevUnclaim =
          ((data['unclaimCount'] as num?)?.toInt() ?? 0).clamp(0, 1000000);
      tx.update(ref, <String, dynamic>{
        'status': 'pending_review',
        'claimedByUid': '',
        'claimedByName': '',
        'claimedAt': null,
        'unclaimCount': prevUnclaim + 1,
        'lastUnclaimedAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    });
  }

  /// إرسال التسعيرة النهائية للعميل (`priced_waiting_customer`) + إشعار FCM عبر FcmWorkerClient.
  Future<bool> submitFinalPricing({
    required PricingRequest req,
    required double approvedTotalSar,
    required String staffUid,
    required String staffName,
    String note = '',
  }) async {
    final double cleanTotal = double.parse(approvedTotalSar.toStringAsFixed(2));
    if (cleanTotal <= 0) throw 'أدخل إجمالي تسعيرة صحيح أكبر من صفر';

    final DateTime now = DateTime.now();
    final DateTime expiresAt = now.add(const Duration(hours: 24));

    await _col.doc(req.id).update(<String, dynamic>{
      'status': 'priced_waiting_customer',
      'approvedTotalSar': cleanTotal,
      'pricedByUid': staffUid,
      'pricedByName': staffName.trim().isNotEmpty ? staffName.trim() : 'خدمة العملاء',
      'note': note.trim(),
      'pricedAt': FieldValue.serverTimestamp(),
      'expiresAt': Timestamp.fromDate(expiresAt),
      'updatedAt': FieldValue.serverTimestamp(),
    });

    if (Get.isRegistered<NotificationService>() && req.customerId.isNotEmpty) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: req.customerId,
        title: 'تم تسعير سلتك — ${req.quoteRef}',
        body:
            'السعر المعتمد من تطبيق SHEIN: ${cleanTotal.toStringAsFixed(2)} ر.س (صالح 24 ساعة).',
        type: 'pricing_request',
      );
    }

    String targetToken = req.customerFcmToken.trim();
    if (targetToken.isEmpty && req.customerId.isNotEmpty) {
      try {
        final DocumentSnapshot<Map<String, dynamic>> uSnap =
            await _firestore.collection('users').doc(req.customerId).get();
        targetToken = '${uSnap.data()?['fcmToken'] ?? ''}'.trim();
      } catch (_) {}
    }

    if (targetToken.isNotEmpty) {
      try {
        return await _fcm.sendPush(
          fcmToken: targetToken,
          title: 'تم تسعير سلتك في يمن سيلو',
          body:
              'السعر النهائي: ${cleanTotal.toStringAsFixed(2)} ر.س — افتح التطبيق للتأكيد خلال 24 ساعة.',
          data: <String, String>{
            'type': 'pricing_request',
            'requestId': req.id,
            'quoteRef': req.quoteRef,
          },
        );
      } catch (_) {}
    }
    return false;
  }

  Future<void> markConfirmed({
    required String requestId,
    String orderId = '',
  }) async {
    await _col.doc(requestId).update(<String, dynamic>{
      'status': 'confirmed',
      if (orderId.trim().isNotEmpty) 'orderId': orderId.trim(),
      'confirmedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// تأكيد الطلب هاتفياً من خدمة العملاء وإنشاء مسودة طلب غير مدفوع (`unpaid`) للعميل.
  Future<String> confirmByPhoneAndCreateOrder({
    required PricingRequest req,
    required String staffUid,
    required String staffName,
  }) async {
    if (req.approvedTotalSar <= 0) {
      throw 'يجب اعتماد إجمالي التسعيرة أولاً قبل إنشاء الطلب';
    }
    String currencyKey = 'south';
    double rate = 413.0;
    String city = '';
    String district = '';
    String addressLine = '';
    String customerEmail = '';
    try {
      final DocumentSnapshot<Map<String, dynamic>> uSnap =
          await _firestore.collection('users').doc(req.customerId).get();
      final Map<String, dynamic>? ud = uSnap.data();
      if (ud != null) {
        currencyKey = '${ud['preferredCurrency'] ?? 'south'}'.trim();
        if (currencyKey.isEmpty) currencyKey = 'south';
        city = '${ud['city'] ?? ''}'.trim();
        district = '${ud['district'] ?? ''}'.trim();
        addressLine = '${ud['addressLine'] ?? ''}'.trim();
        customerEmail = '${ud['email'] ?? ''}'.trim();
      }
      final DocumentSnapshot<Map<String, dynamic>> cfgSnap =
          await _firestore.collection('app_config').doc('settings').get();
      final Map<String, dynamic>? cfg = cfgSnap.data();
      if (cfg != null) {
        final double north =
            (cfg['sarToNorth'] as num?)?.toDouble() ?? 140.0;
        final double south =
            (cfg['sarToSouth'] as num?)?.toDouble() ?? 413.0;
        final double sarUsd =
            (cfg['sarPerUsd'] as num?)?.toDouble() ?? 3.75;
        rate = currencyKey == 'north'
            ? north
            : (currencyKey == 'usd' ? (1.0 / sarUsd) : south);
      }
    } catch (_) {}

    final double approvedTotal =
        double.parse(req.approvedTotalSar.toStringAsFixed(2));
    final double webTotal = req.webTotalSar > 0 ? req.webTotalSar : approvedTotal;
    final double ratio = webTotal > 0 ? (approvedTotal / webTotal) : 1.0;

    final List<Map<String, dynamic>> orderItems = req.items.map((Map<String, dynamic> it) {
      final int qty = ((it['qty'] as num?)?.toInt() ?? 1).clamp(1, 99);
      final double wp = ((it['webPriceSar'] as num?)?.toDouble() ?? 0.0);
      final double up = wp > 0
          ? double.parse((wp * ratio).toStringAsFixed(2))
          : double.parse(
              (approvedTotal / (req.items.isEmpty ? 1 : req.items.length * qty))
                  .toStringAsFixed(2),
            );
      return <String, dynamic>{
        'goodsId': '${it['goodsId'] ?? ''}',
        'sku': '',
        'variantKey': '',
        'title': '${it['title'] ?? 'منتج شي إن'}',
        'imageUrl': '${it['imageUrl'] ?? ''}',
        'color': '${it['color'] ?? ''}',
        'size': '${it['size'] ?? ''}',
        'qty': qty,
        'unitPriceSar': up,
        'web_price': wp,
        'priceMatchStatus': 'matched',
        'productUrl': '${it['goodsId'] ?? ''}'.trim().isNotEmpty
            ? 'https://m.shein.com/ar/pdsearch/${'${it['goodsId']}'.trim()}/'
            : '',
      };
    }).toList();

    final double totalLocal =
        double.parse((approvedTotal * rate).toStringAsFixed(currencyKey == 'usd' ? 2 : 0));
    final String orderNo =
        'YS-${DateTime.now().millisecondsSinceEpoch % 1000000}';
    final DocumentReference<Map<String, dynamic>> orderRef =
        _firestore.collection('orders').doc();

    final WriteBatch batch = _firestore.batch();
    batch.set(orderRef, <String, dynamic>{
      'orderNo': orderNo,
      'userId': req.customerId,
      'customerEmail': customerEmail,
      'customerName': req.customerName,
      'customerPhone': req.customerPhone,
      'currency': currencyKey,
      'exchangeRate': rate,
      'shippingStage': 'preparing',
      'deliverySigned': false,
      'items': orderItems,
      'shippingMode': 'home',
      'subtotalSar': approvedTotal,
      'eligibleSubtotalSar': approvedTotal,
      'shippingFeeSar': 0.0,
      'serviceFeeSar': 0.0,
      'deliveryFeeSar': 0.0,
      'discountSar': 0.0,
      'totalSar': approvedTotal,
      'totalLocal': totalLocal,
      'walletUsedSar': 0.0,
      'walletUsedLocal': 0.0,
      'paymentPlan': 'full',
      'upfrontDueLocal': totalLocal,
      'paidTotalLocal': 0.0,
      'remainingLocal': totalLocal,
      'address': <String, dynamic>{
        'receiverName': req.customerName,
        'phone': req.customerPhone,
        'city': city,
        'district': district,
        'street': addressLine,
      },
      'status': 'unpaid',
      'pricingRequestId': req.id,
      'quoteRef': req.quoteRef,
      'confirmedByPhoneBy': staffUid,
      'confirmedByPhoneName': staffName,
      'timeline': <Map<String, dynamic>>[
        <String, dynamic>{
          'status': 'unpaid',
          'at': Timestamp.now(),
          'byName': staffName,
          'note': 'تم إنشاء الطلب بعد تأكيد التسعيرة هاتفياً (${req.quoteRef})',
        },
      ],
      'review_required': false,
      'revision': 1,
      'editingLocked': false,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    batch.update(_col.doc(req.id), <String, dynamic>{
      'status': 'confirmed',
      'orderId': orderRef.id,
      'orderNo': orderNo,
      'confirmedByUid': staffUid,
      'confirmedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return orderRef.id;
  }
}
