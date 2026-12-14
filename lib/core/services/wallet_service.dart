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

  /// إضافة رصيد (استرداد أو تعويض) داخل WriteBatch ذري + سجل wallet_transactions.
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
    final double cleanSar = double.parse(amountSar.toStringAsFixed(2));
    if (cleanSar <= 0) return;
    final ref = _doc(uid);
    final snap = await ref.get();
    final data = snap.data() ?? <String, dynamic>{};
    final cur = ((data['balanceSar'] as num?) ?? 0).toDouble();
    final nextBalance = double.parse((cur + cleanSar).toStringAsFixed(2));
    final txRef = _db.collection('wallet_transactions').doc();

    final batch = _db.batch();
    batch.set(ref, {
      'userId': uid,
      'balanceSar': nextBalance,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
    batch.set(txRef, {
      'userId': uid,
      'type': type,
      'amountSar': cleanSar,
      'amountLocal': amountLocal,
      'balanceBeforeSar': cur,
      'balanceAfterSar': nextBalance,
      'orderId': orderId,
      'orderNo': orderNo,
      'note': note,
      'byName': byName,
      'createdAt': FieldValue.serverTimestamp(),
    });
    await batch.commit();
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

  /// إتمام السحب: خصم الرصيد وتسجيل رقم الحوالة.
  Future<void> completeRequest(String id, {String transferRefNo = ''}) async {
    final ref = _db.collection('wallet_requests').doc(id);
    final snap = await ref.get();
    final d = snap.data();
    if (d == null || d['status'] != 'pending') return;
    await debit(
      amountSar: ((d['amountSar'] as num?) ?? 0).toDouble(),
      amountLocal: ((d['amountLocal'] as num?) ?? 0).toDouble(),
      note: 'سحب نقدي — ${d['accountName']}',
    );
    await ref.update({
      'status': 'done',
      'transferRefNo': transferRefNo,
      'doneAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> rejectRequest(String id, {String reason = ''}) =>
      _db.collection('wallet_requests').doc(id).update({
        'status': 'rejected',
        'reason': reason,
        'doneAt': FieldValue.serverTimestamp(),
      });
}
