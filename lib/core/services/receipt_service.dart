import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:get/get.dart';

import '../models/order.dart';
import '../models/receipt.dart';

/// نظام «إيصال»: كل تحديث للأرصدة يمر عبر معاملة ذرّية.
class ReceiptService extends GetxService {
  final _db = FirebaseFirestore.instance;

  /// عدّاد ذري لرقم الإيصال RCP-0001.
  Future<String> _nextNo(Transaction tx) async {
    final ref = _db.collection('counters').doc('receipts');
    final snap = await tx.get(ref);
    final n = ((snap.data()?['value'] as num?)?.toInt() ?? 0) + 1;
    tx.set(ref, {'value': n}, SetOptions(merge: true));
    return 'RCP-${n.toString().padLeft(4, '0')}';
  }

  /// إيصالات طلب معيّن (للعميل والطاقم).
  Stream<List<Receipt>> forOrder(String orderId) => _db
      .collection('orders')
      .doc(orderId)
      .collection('receipts')
      .orderBy('createdAt', descending: true)
      .limit(50)
      .snapshots()
      .map((s) => s.docs
          .map((d) => Receipt.fromDoc(d.id, d.data()))
          .toList());

  /// كل إيصالات عميل معيّن — يدعم collectionGroup مع احتياطي من الطلبات عند عدم توفر الفهرس.
  Stream<List<Receipt>> byCustomer(String uid) => _resilientReceiptsStream(
        primary: _db
            .collectionGroup('receipts')
            .where('customerId', isEqualTo: uid)
            .limit(100)
            .snapshots(),
        fallbackOrders: _db
            .collection('orders')
            .where('userId', isEqualTo: uid)
            .limit(40)
            .snapshots(),
      );

  /// آخر الإيصالات بانتظار المراجعة (لوحة المحاسبة).
  Stream<List<Receipt>> pending() => _resilientReceiptsStream(
        primary: _db
            .collectionGroup('receipts')
            .where('status', isEqualTo: 'pending')
            .limit(100)
            .snapshots(),
        fallbackOrders: _db.collection('orders').limit(50).snapshots(),
        statusFilter: 'pending',
      );

  /// آخر الإيصالات المعتمدة.
  Stream<List<Receipt>> approved() => _resilientReceiptsStream(
        primary: _db
            .collectionGroup('receipts')
            .where('status', isEqualTo: 'approved')
            .limit(100)
            .snapshots(),
        fallbackOrders: _db.collection('orders').limit(50).snapshots(),
        statusFilter: 'approved',
      );

  Stream<List<Receipt>> _resilientReceiptsStream({
    required Stream<QuerySnapshot<Map<String, dynamic>>> primary,
    required Stream<QuerySnapshot<Map<String, dynamic>>> fallbackOrders,
    String? statusFilter,
  }) {
    late StreamController<List<Receipt>> controller;
    StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? primarySub;
    StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? fallbackSub;
    var switchedToFallback = false;

    void startFallback() {
      if (switchedToFallback || controller.isClosed) return;
      switchedToFallback = true;
      fallbackSub = fallbackOrders.listen(
        (ordersSnap) async {
          try {
            final results = await Future.wait(
              ordersSnap.docs.take(30).map((orderDoc) async {
                try {
                  Query<Map<String, dynamic>> q =
                      orderDoc.reference.collection('receipts');
                  if (statusFilter != null) {
                    q = q.where('status', isEqualTo: statusFilter);
                  }
                  final snap = await q.limit(20).get();
                  return snap.docs
                      .map((d) => Receipt.fromDoc(d.id, d.data()))
                      .toList();
                } catch (_) {
                  return const <Receipt>[];
                }
              }),
            );
            final merged = results.expand((e) => e).toList()
              ..sort((a, b) => (b.createdAt ?? DateTime(2000))
                  .compareTo(a.createdAt ?? DateTime(2000)));
            if (!controller.isClosed) controller.add(merged);
          } catch (_) {
            if (!controller.isClosed) controller.add(const <Receipt>[]);
          }
        },
        onError: (_) {
          if (!controller.isClosed) controller.add(const <Receipt>[]);
        },
      );
    }

    controller = StreamController<List<Receipt>>(
      onListen: () {
        var startedFallback = false;
        primarySub = primary.listen(
          (snap) {
            final list = snap.docs
                .map((d) => Receipt.fromDoc(d.id, d.data()))
                .toList()
              ..sort((a, b) => (b.createdAt ?? DateTime(2000))
                  .compareTo(a.createdAt ?? DateTime(2000)));
            if (!controller.isClosed) controller.add(list);
            // Spark Plan: do NOT trigger fallback on legitimately empty results; only on onError.
          },
          onError: (_) {
            if (!startedFallback) {
              startedFallback = true;
              startFallback();
            }
          },
        );
      },
      onCancel: () async {
        await primarySub?.cancel();
        await fallbackSub?.cancel();
      },
    );
    return controller.stream;
  }

  /// إنشاء إيصال (مصدره العميل أو الإدارة).
  Future<String> create({
    required Order order,
    required double amountLocal,
    required String refNo,
    required String senderName,
    required String note,
    required String proofUrl,
    required String source,
    Map<String, dynamic>? verification,
  }) async {
    final receiptRef =
        _db.collection('orders').doc(order.id).collection('receipts').doc();
    late String no;
    final payload = <String, dynamic>{
      'orderId': order.id,
      'orderNo': order.orderNo,
      'customerId': order.userId,
      'status': source == 'admin' ? 'approved' : 'pending',
      'source': source,
      'amountLocal': amountLocal,
      'amountSar': amountLocal / (order.exchangeRate == 0 ? 1 : order.exchangeRate),
      'currency': order.currency.name,
      'refNo': refNo,
      'senderName': senderName,
      'note': note,
      'proofUrl': proofUrl,
      'verification': verification ?? <String, dynamic>{},
      'createdAt': FieldValue.serverTimestamp(),
    };
    try {
      await _db.runTransaction((tx) async {
        no = await _nextNo(tx);
        tx.set(receiptRef, <String, dynamic>{'receiptNo': no, ...payload});
      });
    } catch (_) {
      final ms = DateTime.now().millisecondsSinceEpoch;
      no = 'RCP-${(ms % 9000 + 1000)}';
      await receiptRef.set(<String, dynamic>{'receiptNo': no, ...payload});
    }
    return no;
  }

  /// يجد إيصالاً برقمه داخل طلب.
  Future<Receipt?> byReceiptNo(String orderId, String receiptNo) async {
    final snap = await _db
        .collection('orders')
        .doc(orderId)
        .collection('receipts')
        .where('receiptNo', isEqualTo: receiptNo)
        .limit(1)
        .get();
    if (snap.docs.isEmpty) return null;
    final d = snap.docs.first;
    return Receipt.fromDoc(d.id, d.data());
  }

  /// اعتماد إيصال: يتحقق صارماً من pending ويخصم ذرياً ويحدّث العميل مرة واحدة (مع تخطّي external_).
  Future<void> approve({
    required Order order,
    required Receipt receipt,
    String reviewer = '',
    bool markPaidNow = false,
  }) async {
    final orderRef = _db.collection('orders').doc(order.id);
    final receiptRef = orderRef.collection('receipts').doc(receipt.id);

    await _db.runTransaction((tx) async {
      final orderSnap = await tx.get(orderRef);
      final receiptSnap = await tx.get(receiptRef);
      if (!orderSnap.exists) throw 'الطلب غير موجود';
      if (!receiptSnap.exists) throw 'الإيصال غير موجود';
      final recData = receiptSnap.data() ?? <String, dynamic>{};
      if ((recData['status'] ?? '').toString() != 'pending') {
        throw 'تمت مراجعة هذا الإيصال مسبقاً';
      }

      final data = orderSnap.data() ?? <String, dynamic>{};
      final orderUserId = (data['userId'] ?? order.userId).toString().trim();
      final bool isExternalCustomer =
          orderUserId.isEmpty || orderUserId.startsWith('external_');
      DocumentReference<Map<String, dynamic>>? userRef;
      DocumentSnapshot<Map<String, dynamic>>? userSnap;
      if (!isExternalCustomer) {
        userRef = _db.collection('users').doc(orderUserId);
        userSnap = await tx.get(userRef);
      }

      final total = (data['totalLocal'] as num?)?.toDouble() ?? order.totalLocal;
      final totalSar = (data['totalSar'] as num?)?.toDouble() ?? order.totalSar;
      final paid = (data['paidTotalLocal'] as num?)?.toDouble() ?? 0;
      final upfrontDue =
          (data['upfrontDueLocal'] as num?)?.toDouble() ?? order.upfrontDueLocal;
      final amountLocal =
          (recData['amountLocal'] as num?)?.toDouble() ?? receipt.amountLocal;
      final paidNow = paid + (markPaidNow ? upfrontDue : 0) + amountLocal;
      final remainingRaw = total - paidNow;
      final remainingAfter = remainingRaw < 0 ? 0.0 : remainingRaw;
      final payment = Map<String, dynamic>.from(
          (data['payment'] as Map<String, dynamic>?) ?? <String, dynamic>{});
      if (remainingRaw < 0) {
        payment['creditLocal'] =
            (((payment['creditLocal'] as num?)?.toDouble() ?? 0) - remainingRaw);
      }

      final currentStatus = (data['status'] ?? '').toString();
      final meetsUpfrontOrFull =
          remainingAfter <= 0.5 || upfrontDue <= 0 || paidNow >= upfrontDue - 0.5;
      final bool alreadyCounted = data['totalPurchasedCounted'] == true;
      final bool shouldCreditUserStats =
          !isExternalCustomer &&
          userRef != null &&
          userSnap != null &&
          userSnap.exists &&
          remainingAfter <= 0.5 &&
          totalSar > 0 &&
          !alreadyCounted;

      tx.update(orderRef, {
        'paidTotalLocal': paidNow,
        'remainingLocal': remainingAfter,
        'payment': payment,
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying'))
          'status': 'processing',
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying') &&
            data['confirmedAt'] == null)
          'confirmedAt': FieldValue.serverTimestamp(),
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying') &&
            data['confirmedAt'] == null)
          'canCancelUntil': Timestamp.fromDate(
            DateTime.now().toUtc().add(const Duration(hours: 24)),
          ),
        if (shouldCreditUserStats) 'totalPurchasedCounted': true,
        'updatedAt': FieldValue.serverTimestamp(),
      });

      tx.update(receiptRef, {
        'status': 'approved',
        'remainingAfterLocal': remainingAfter,
        'reviewedAt': FieldValue.serverTimestamp(),
        'reviewedBy': reviewer,
      });

      if (shouldCreditUserStats) {
        tx.update(userRef, {
          'hasPaidOrder': true,
          'totalPurchasedSar': FieldValue.increment(totalSar),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
    });
  }

  /// إصدار إيصال مباشر من الإدارة/المحاسبة + خصمه من الطلب + تحديث العميل ذرياً في معاملة واحدة.
  Future<String> createApprovedAndApply({
    required Order order,
    required double amountLocal,
    required String refNo,
    required String senderName,
    required String note,
    String proofUrl = '',
    String reviewer = '',
  }) async {
    if (amountLocal <= 0) throw 'أدخل مبلغاً أكبر من صفر';
    final orderRef = _db.collection('orders').doc(order.id);
    final receiptRef = orderRef.collection('receipts').doc();
    final counterRef = _db.collection('counters').doc('receipts');
    late String receiptNo;

    await _db.runTransaction((tx) async {
      final counterSnap = await tx.get(counterRef);
      final orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) throw 'الطلب غير موجود';

      final data = orderSnap.data() ?? <String, dynamic>{};
      final orderUserId = (data['userId'] ?? order.userId).toString().trim();
      final bool isExternalCustomer =
          orderUserId.isEmpty || orderUserId.startsWith('external_');
      DocumentReference<Map<String, dynamic>>? userRef;
      DocumentSnapshot<Map<String, dynamic>>? userSnap;
      if (!isExternalCustomer) {
        userRef = _db.collection('users').doc(orderUserId);
        userSnap = await tx.get(userRef);
      }

      final nextNo = ((counterSnap.data()?['value'] as num?)?.toInt() ?? 0) + 1;
      receiptNo = 'RCP-${nextNo.toString().padLeft(4, '0')}';

      final rate = ((data['exchangeRate'] as num?)?.toDouble() ?? order.exchangeRate);
      final safeRate = rate == 0 ? 1.0 : rate;
      final total = (data['totalLocal'] as num?)?.toDouble() ?? order.totalLocal;
      final totalSar = (data['totalSar'] as num?)?.toDouble() ?? order.totalSar;
      final paid = (data['paidTotalLocal'] as num?)?.toDouble() ?? 0;
      final upfrontDue =
          (data['upfrontDueLocal'] as num?)?.toDouble() ?? order.upfrontDueLocal;
      final paidNow = paid + amountLocal;
      final remainingRaw = total - paidNow;
      final remainingAfter = remainingRaw < 0 ? 0.0 : remainingRaw;

      final payment = Map<String, dynamic>.from(
          (data['payment'] as Map<String, dynamic>?) ?? <String, dynamic>{});
      if (remainingRaw < 0) {
        payment['creditLocal'] =
            (((payment['creditLocal'] as num?)?.toDouble() ?? 0) - remainingRaw);
      }

      final currentStatus = (data['status'] ?? '').toString();
      final meetsUpfrontOrFull =
          remainingAfter <= 0.5 || upfrontDue <= 0 || paidNow >= upfrontDue - 0.5;
      final bool alreadyCounted = data['totalPurchasedCounted'] == true;
      final bool shouldCreditUserStats =
          !isExternalCustomer &&
          userRef != null &&
          userSnap != null &&
          userSnap.exists &&
          remainingAfter <= 0.5 &&
          totalSar > 0 &&
          !alreadyCounted;

      final currencyKey = (data['currency'] ?? order.currency.name).toString();

      tx.set(counterRef, {'value': nextNo}, SetOptions(merge: true));
      tx.set(receiptRef, <String, dynamic>{
        'receiptNo': receiptNo,
        'orderId': order.id,
        'orderNo': (data['orderNo'] ?? order.orderNo).toString(),
        'customerId': orderUserId,
        'status': 'approved',
        'source': 'admin',
        'currency': currencyKey,
        'amountLocal': amountLocal,
        'amountSar': amountLocal / safeRate,
        'refNo': refNo.trim().isEmpty ? receiptNo : refNo.trim(),
        'senderName': senderName.trim(),
        'note': note.trim(),
        'proofUrl': proofUrl,
        'remainingAfterLocal': remainingAfter,
        'reviewedBy': reviewer,
        'reviewedAt': FieldValue.serverTimestamp(),
        'verification': <String, dynamic>{},
        'createdAt': FieldValue.serverTimestamp(),
      });
      tx.update(orderRef, {
        'paidTotalLocal': paidNow,
        'remainingLocal': remainingAfter,
        'payment': payment,
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying'))
          'status': 'processing',
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying') &&
            data['confirmedAt'] == null)
          'confirmedAt': FieldValue.serverTimestamp(),
        if (meetsUpfrontOrFull &&
            (currentStatus == 'unpaid' || currentStatus == 'verifying') &&
            data['confirmedAt'] == null)
          'canCancelUntil': Timestamp.fromDate(
            DateTime.now().toUtc().add(const Duration(hours: 24)),
          ),
        if (shouldCreditUserStats) 'totalPurchasedCounted': true,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      if (shouldCreditUserStats) {
        tx.update(userRef, {
          'hasPaidOrder': true,
          'totalPurchasedSar': FieldValue.increment(totalSar),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
    });

    return receiptNo;
  }

  /// رفض إيصال دون تعديل الأرصدة.
  Future<void> reject({
    required Order order,
    required Receipt receipt,
    required String reason,
    String reviewer = '',
  }) =>
      _db
          .collection('orders')
          .doc(order.id)
          .collection('receipts')
          .doc(receipt.id)
          .update({
        'status': 'rejected',
        'rejectReason': reason,
        'reviewedAt': FieldValue.serverTimestamp(),
        'reviewedBy': reviewer,
      });
}
