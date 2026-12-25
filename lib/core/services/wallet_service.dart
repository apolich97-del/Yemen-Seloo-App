import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';

/// حركة في محفظة العميل (القديمة المضمنة في وثيقة المحفظة).
class WalletMovement {
  WalletMovement(this.raw);
  final Map<String, dynamic> raw;

  String get id => (raw['id'] ?? '') as String;
  String get type => (raw['type'] ?? 'credit') as String; // credit | debit
  double get amountSar => ((raw['amountSar'] as num?) ?? 0).toDouble();
  double get amountLocal => ((raw['amountLocal'] as num?) ?? 0).toDouble();
  String get note => (raw['note'] ?? '') as String;
  DateTime? get at => (raw['at'] as Timestamp?)?.toDate();
}

/// سجل معاملة محفظة مؤمّن في مجموعة `wallet_transactions/{txId}`.
class WalletTransaction {
  const WalletTransaction({
    required this.id,
    required this.userId,
    required this.type,
    required this.amountSar,
    required this.amountLocal,
    required this.balanceBeforeSar,
    required this.balanceAfterSar,
    this.orderId = '',
    this.orderNo = '',
    this.note = '',
    this.byName = '',
    this.createdAt,
  });

  final String id;
  final String userId;
  /// credit | debit | refund
  final String type;
  final double amountSar;
  final double amountLocal;
  final double balanceBeforeSar;
  final double balanceAfterSar;
  final String orderId;
  final String orderNo;
  final String note;
  final String byName;
  final DateTime? createdAt;

  factory WalletTransaction.fromDoc(String id, Map<String, dynamic> m) {
    final dynamic rawAt = m['createdAt'];
    DateTime? parsed;
    if (rawAt is Timestamp) parsed = rawAt.toDate();
    if (rawAt is DateTime) parsed = rawAt;
    return WalletTransaction(
      id: id,
      userId: (m['userId'] ?? '').toString(),
      type: (m['type'] ?? 'credit').toString(),
      amountSar: ((m['amountSar'] as num?) ?? 0).toDouble(),
      amountLocal: ((m['amountLocal'] as num?) ?? 0).toDouble(),
      balanceBeforeSar: ((m['balanceBeforeSar'] as num?) ?? 0).toDouble(),
      balanceAfterSar: ((m['balanceAfterSar'] as num?) ?? 0).toDouble(),
      orderId: (m['orderId'] ?? '').toString(),
      orderNo: (m['orderNo'] ?? '').toString(),
      note: (m['note'] ?? '').toString(),
      byName: (m['byName'] ?? '').toString(),
      createdAt: parsed,
    );
  }
}

/// محفظة العميل: رصيد بالريال + حركات + طلبات سحب نقدي.
class WalletService extends GetxService {
  final _db = FirebaseFirestore.instance;
  String get _uid => FirebaseAuth.instance.currentUser?.uid ?? '';

  DocumentReference<Map<String, dynamic>> _doc(String uid) =>
      _db.collection('wallets').doc(uid);

  Stream<Map<String, dynamic>?> watch([String? uid]) => _doc(uid ?? _uid)
      .snapshots()
      .map((d) => d.data());

  Stream<List<WalletTransaction>> watchTransactions([String? uid, int limit = 40]) {
    final target = (uid ?? _uid).trim();
    if (target.isEmpty) {
      return Stream<List<WalletTransaction>>.value(const <WalletTransaction>[]);
    }
    return _db
        .collection('wallet_transactions')
        .where('userId', isEqualTo: target)
        .orderBy('createdAt', descending: true)
        .limit(limit)
        .snapshots()
        .map(
          (snap) => snap.docs
              .map((d) => WalletTransaction.fromDoc(d.id, d.data()))
              .toList(),
        );
  }

  Future<double> balanceSar([String? uid]) async {
    final d = await _doc(uid ?? _uid).get();
    return ((d.data()?['balanceSar'] as num?) ?? 0).toDouble();
  }

  List<WalletMovement> movementsOf(Map<String, dynamic>? data) {
    final list = ((data?['movements'] as List?) ?? const []);
    final out = list
        .map((e) => WalletMovement(Map<String, dynamic>.from(e as Map)))
        .toList();
    out.sort((a, b) => (b.at ?? DateTime(2000)).compareTo(a.at ?? DateTime(2000)));
    return out;
  }

  /// إضافة رصيد (استرداد أو تعويض) ذرياً داخل Transaction + سجل wallet_transactions.
  Future<void> credit({
    required String uid,
    required double amountSar,
    required double amountLocal,
    String note = 'إضافة رصيد',
    String byName = '',
    String orderId = '',
    String orderNo = '',
    String type = 'credit',
  }) async {
    final String targetUid = uid.trim();
    final double cleanSar = double.parse(amountSar.toStringAsFixed(2));
    if (targetUid.isEmpty || cleanSar <= 0) return;
    final ref = _doc(targetUid);
    final txRef = _db.collection('wallet_transactions').doc();

    await _db.runTransaction((tx) async {
      final snap = await tx.get(ref);
      final data = snap.data() ?? <String, dynamic>{};
      final cur = ((data['balanceSar'] as num?) ?? 0).toDouble();
      final nextBalance = double.parse((cur + cleanSar).toStringAsFixed(2));
      tx.set(ref, {
        'userId': targetUid,
        'balanceSar': nextBalance,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      tx.set(txRef, {
        'userId': targetUid,
        'type': type,
        'amountSar': cleanSar,
        'amountLocal': amountLocal,
        'balanceBeforeSar': cur,
        'balanceAfterSar': nextBalance,
        'orderId': orderId,
        'orderNo': orderNo,
        'note': note,
        'byName': byName,
        'actorUid': _uid,
        'createdAt': FieldValue.serverTimestamp(),
      });
    });
  }

  /// خصم من الرصيد ذرياً عبر Transaction (يمنع الرصيد السالب + يسجل wallet_transactions).
  Future<double> debit({
    required double amountSar,
    required double amountLocal,
    required String note,
    String orderId = '',
    String orderNo = '',
  }) async {
    final double reqSar = double.parse(amountSar.toStringAsFixed(2));
    if (reqSar <= 0 || _uid.isEmpty) return 0;
    final ref = _doc(_uid);
    final txRef = _db.collection('wallet_transactions').doc();

    return _db.runTransaction<double>((tx) async {
      final snap = await tx.get(ref);
      final data = snap.data() ?? <String, dynamic>{};
      final cur = ((data['balanceSar'] as num?) ?? 0).toDouble();
      final used = reqSar > cur ? cur : reqSar;
      if (used <= 0) return 0;
      final double after = double.parse((cur - used).toStringAsFixed(2));
      if (after < -0.001) {
        throw 'رصيد المحفظة غير كافٍ لإتمام الخصم';
      }
      final double cleanAfter = after < 0 ? 0.0 : after;
      tx.set(ref, {
        'userId': _uid,
        'balanceSar': cleanAfter,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      tx.set(txRef, {
        'userId': _uid,
        'type': 'debit',
        'amountSar': double.parse(used.toStringAsFixed(2)),
        'amountLocal': amountLocal,
        'balanceBeforeSar': cur,
        'balanceAfterSar': cleanAfter,
        'orderId': orderId,
        'orderNo': orderNo,
        'note': note,
        'byName': 'العميل',
        'createdAt': FieldValue.serverTimestamp(),
      });
      return used;
    });
  }

  /// طلب سحب نقدي.
  Future<void> requestWithdrawal({
    required double amountSar,
    required double amountLocal,
    required String method, // bank | wallet
    required String accountName,
    required String accountNumber,
    required String holderName,
  }) async {
    await _db.collection('wallet_requests').add({
      'userId': _uid,
      'amountSar': amountSar,
      'amountLocal': amountLocal,
      'method': method,
      'accountName': accountName,
      'accountNumber': accountNumber,
      'holderName': holderName,
      'status': 'pending',
      'createdAt': FieldValue.serverTimestamp(),
    });
  }

  Stream<QuerySnapshot<Map<String, dynamic>>> requests({bool mine = false}) {
    var q = _db.collection('wallet_requests').orderBy('createdAt', descending: true);
    if (mine) q = q.where('userId', isEqualTo: _uid) as Query<Map<String, dynamic>>;
    return q.snapshots();
  }

  /// إتمام السحب: قراءة الطلب، التحقق من pending، خصم محفظة العميل d['userId'] ومنع الرصيد السالب، وتسجيل الحركة ذرياً.
  Future<void> completeRequest(String id, {String transferRefNo = ''}) async {
    final reqRef = _db.collection('wallet_requests').doc(id);
    final txRef = _db.collection('wallet_transactions').doc();
    final actorUid = _uid;

    await _db.runTransaction((tx) async {
      final reqSnap = await tx.get(reqRef);
      final d = reqSnap.data();
      if (d == null) {
        throw 'طلب السحب غير موجود';
      }
      if ((d['status'] ?? '').toString() != 'pending') {
        throw 'تمت معالجة طلب السحب هذا مسبقاً';
      }
      final targetUid = (d['userId'] ?? '').toString().trim();
      if (targetUid.isEmpty) {
        throw 'معرّف العميل مفقود في طلب السحب';
      }
      final reqSar = double.parse(
        (((d['amountSar'] as num?) ?? 0).toDouble()).toStringAsFixed(2),
      );
      final reqLocal = ((d['amountLocal'] as num?) ?? 0).toDouble();
      if (reqSar <= 0) {
        throw 'مبلغ طلب السحب غير صالح';
      }

      final walletRef = _doc(targetUid);
      final walletSnap = await tx.get(walletRef);
      final walletData = walletSnap.data() ?? <String, dynamic>{};
      final cur = ((walletData['balanceSar'] as num?) ?? 0).toDouble();
      final after = double.parse((cur - reqSar).toStringAsFixed(2));
      if (after < -0.001) {
        throw 'رصيد محفظة العميل غير كافٍ لإتمام السحب';
      }
      final cleanAfter = after < 0 ? 0.0 : after;

      tx.set(walletRef, {
        'userId': targetUid,
        'balanceSar': cleanAfter,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));

      tx.set(txRef, {
        'userId': targetUid,
        'type': 'debit',
        'amountSar': reqSar,
        'amountLocal': reqLocal,
        'balanceBeforeSar': cur,
        'balanceAfterSar': cleanAfter,
        'orderId': '',
        'orderNo': '',
        'requestId': id,
        'note': 'سحب نقدي — ${(d['accountName'] ?? '').toString()}',
        'byName': 'المحاسبة',
        'actorUid': actorUid,
        'createdAt': FieldValue.serverTimestamp(),
      });

      tx.update(reqRef, {
        'status': 'done',
        'transferRefNo': transferRefNo.trim(),
        'processedByUid': actorUid,
        'doneAt': FieldValue.serverTimestamp(),
      });
    });
  }

  Future<void> rejectRequest(String id, {String reason = ''}) =>
      _db.collection('wallet_requests').doc(id).update({
        'status': 'rejected',
        'reason': reason,
        'doneAt': FieldValue.serverTimestamp(),
      });
}
