import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../../v3/services/fcm_worker_client.dart';

/// نموذج طلب التواصل مع خدمة العملاء (`support_requests`).
class SupportRequest {
  final String id;
  final String customerId;
  final String name;
  final String phone;
  final String message;
  final String status; // pending | in_progress | resolved
  final String orderId;
  final String orderNo;
  final DateTime createdAt;
  final DateTime updatedAt;

  const SupportRequest({
    required this.id,
    required this.customerId,
    required this.name,
    required this.phone,
    required this.message,
    this.status = 'pending',
    this.orderId = '',
    this.orderNo = '',
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isPending => status == 'pending';
  bool get isInProgress => status == 'in_progress';
  bool get isResolved => status == 'resolved';

  String get statusLabelAr {
    switch (status) {
      case 'in_progress':
        return 'قيد المتابعة';
      case 'resolved':
        return 'تم الحل';
      default:
        return 'بانتظار الرد';
    }
  }

  static DateTime _parseDate(dynamic raw) {
    if (raw == null) return DateTime.now();
    if (raw is Timestamp) return raw.toDate();
    if (raw is DateTime) return raw;
    if (raw is String) return DateTime.tryParse(raw) ?? DateTime.now();
    if (raw is num) return DateTime.fromMillisecondsSinceEpoch(raw.toInt());
    return DateTime.now();
  }

  factory SupportRequest.fromMap(String id, Map<String, dynamic> map) {
    return SupportRequest(
      id: id,
      customerId: '${map['customerId'] ?? ''}'.trim(),
      name: '${map['name'] ?? ''}'.trim(),
      phone: '${map['phone'] ?? ''}'.trim(),
      message: '${map['message'] ?? ''}'.trim(),
      status: '${map['status'] ?? 'pending'}'.trim(),
      orderId: '${map['orderId'] ?? ''}'.trim(),
      orderNo: '${map['orderNo'] ?? ''}'.trim(),
      createdAt: _parseDate(map['createdAt']),
      updatedAt: _parseDate(map['updatedAt']),
    );
  }

  Map<String, dynamic> toCreateMap() => <String, dynamic>{
        'customerId': customerId,
        'name': name,
        'phone': phone,
        'message': message,
        'status': 'pending',
        if (orderId.trim().isNotEmpty) 'orderId': orderId.trim(),
        if (orderNo.trim().isNotEmpty) 'orderNo': orderNo.trim(),
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      };
}

/// خدمة طلبات التواصل مع الدعم (بديل الدردشة الحية — لا تُكشف توكنات الموظفين للعميل).
class SupportRequestsService {
  static const String defaultSupportWhatsApp = '967770518757';
  static const String collectionName = 'support_requests';

  final FirebaseFirestore? _db;
  final FirebaseAuth? _auth;
  final FcmWorkerClient? _fcmClient;

  SupportRequestsService({
    FirebaseFirestore? db,
    FirebaseAuth? auth,
    FcmWorkerClient? fcmClient,
  })  : _db = db,
        _auth = auth,
        _fcmClient = fcmClient;

  FirebaseFirestore get _firestore => _db ?? FirebaseFirestore.instance;
  FirebaseAuth get _firebaseAuth => _auth ?? FirebaseAuth.instance;
  FcmWorkerClient get _fcm => _fcmClient ?? FcmWorkerClient();

  /// توحيد رقم الهاتف اليمني لصيغة `wa.me` الدولية (`967...`).
  static String normalizeYemenPhoneDigits(String rawPhone) {
    String digits = rawPhone.replaceAll(RegExp(r'[^\d]'), '');
    if (digits.isEmpty) return '';
    if (digits.startsWith('00')) {
      digits = digits.substring(2);
    }
    if (digits.startsWith('967')) {
      return digits;
    }
    if (digits.startsWith('0') && digits.length >= 9) {
      return '967${digits.substring(1)}';
    }
    if (digits.length == 9 && digits.startsWith('7')) {
      return '967$digits';
    }
    return digits;
  }

  static String buildWhatsappUrl(String rawPhone, {String message = ''}) {
    final digits = normalizeYemenPhoneDigits(rawPhone);
    if (digits.isEmpty) return '';
    final cleanMsg = message.trim();
    if (cleanMsg.isEmpty) {
      return 'https://wa.me/$digits';
    }
    return 'https://wa.me/$digits?text=${Uri.encodeComponent(cleanMsg)}';
  }

  static String buildStaffReplyMessage(SupportRequest req) {
    final greetingName = req.name.isEmpty ? 'عزيزنا العميل' : req.name;
    return 'مرحباً $greetingName، نحن فريق خدمة العملاء في منصة يمن سيلو. بخصوص طلب التواصل: "${req.message}" — كيف يمكننا مساعدتك؟';
  }

  static String buildGuestWhatsappMessage({
    required String name,
    required String phone,
    required String message,
  }) {
    final buffer = StringBuffer('مرحباً خدمة عملاء يمن سيلو 👋\n');
    if (name.trim().isNotEmpty) buffer.writeln('الاسم: ${name.trim()}');
    if (phone.trim().isNotEmpty) buffer.writeln('الهاتف: ${phone.trim()}');
    buffer.write('الرسالة: ${message.trim()}');
    return buffer.toString();
  }

  Future<SupportRequest> createRequest({
    required String name,
    required String phone,
    required String message,
    String orderId = '',
    String orderNo = '',
  }) async {
    final user = _firebaseAuth.currentUser;
    if (user == null) {
      throw StateError('يجب تسجيل الدخول لإرسال طلب التواصل أو استخدم واتساب المباشر.');
    }
    final cleanName = name.trim();
    final cleanPhone = phone.trim();
    final cleanMsg = message.trim();
    if (cleanName.isEmpty || cleanPhone.isEmpty || cleanMsg.isEmpty) {
      throw ArgumentError('يرجى تعبئة الاسم ورقم الهاتف ووصف الاستفسار.');
    }

    final ref = _firestore.collection(collectionName).doc();
    final now = DateTime.now();
    final req = SupportRequest(
      id: ref.id,
      customerId: user.uid,
      name: cleanName,
      phone: cleanPhone,
      message: cleanMsg,
      status: 'pending',
      orderId: orderId.trim(),
      orderNo: orderNo.trim(),
      createdAt: now,
      updatedAt: now,
    );

    await ref.set(req.toCreateMap());

    // إشعار فريق الدعم والمدير عبر الخادم (fcm_worker) — لا يقرأ العميل توكنات الموظفين.
    final waUrl = buildWhatsappUrl(
      cleanPhone,
      message: buildStaffReplyMessage(req),
    );
    try {
      await _fcm.notifySupportTeam(
        requestId: req.id,
        customerName: cleanName,
        whatsappUrl: waUrl,
      );
    } catch (_) {}

    return req;
  }

  Stream<List<SupportRequest>> watchOpenRequests({int limit = 50}) {
    return _firestore
        .collection(collectionName)
        .where('status', whereIn: <String>['pending', 'in_progress'])
        .orderBy('createdAt', descending: true)
        .limit(limit)
        .snapshots()
        .map(
          (snap) => snap.docs
              .map((d) => SupportRequest.fromMap(d.id, d.data()))
              .toList(),
        );
  }

  Stream<List<SupportRequest>> watchResolvedRequests({int limit = 50}) {
    return _firestore
        .collection(collectionName)
        .where('status', isEqualTo: 'resolved')
        .orderBy('createdAt', descending: true)
        .limit(limit)
        .snapshots()
        .map(
          (snap) => snap.docs
              .map((d) => SupportRequest.fromMap(d.id, d.data()))
              .toList(),
        );
  }

  Future<void> _ensureClaimedByMe(String requestId) async {
    final user = _firebaseAuth.currentUser;
    if (user == null) return;
    final ref = _firestore.collection(collectionName).doc(requestId);
    await _firestore.runTransaction<void>((tx) async {
      final snap = await tx.get(ref);
      if (!snap.exists || snap.data() == null) return;
      final data = snap.data()!;
      final cur = '${data['claimedByUid'] ?? ''}'.trim();
      if (cur == user.uid) return;
      if (cur.isNotEmpty) {
        throw StateError('تم استلام التذكرة من موظف آخر');
      }
      final prevCount =
          ((data['claimCount'] as num?)?.toInt() ?? 0).clamp(0, 1000000);
      final rawDisplayName = (user.displayName ?? '').trim();
      final patch = <String, dynamic>{
        'claimedByUid': user.uid,
        'claimedByName': rawDisplayName.isNotEmpty ? rawDisplayName : 'موظف',
        'claimedAt': FieldValue.serverTimestamp(),
        'claimCount': prevCount + 1,
        'status': 'in_progress',
        'updatedAt': FieldValue.serverTimestamp(),
      };
      if (data['firstClaimedAt'] == null) {
        patch['firstClaimedAt'] = FieldValue.serverTimestamp();
      }
      tx.update(ref, patch);
    });
  }

  Future<void> markInProgress(String requestId) async {
    await _ensureClaimedByMe(requestId);
  }

  Future<void> markResolved(String requestId) async {
    await _ensureClaimedByMe(requestId);
    await _firestore.collection(collectionName).doc(requestId).update(
      <String, dynamic>{
        'status': 'resolved',
        'resolvedAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      },
    );
  }

  Future<void> deleteRequest(String requestId) async {
    await _firestore.collection(collectionName).doc(requestId).delete();
  }

  Future<int> deleteOldResolved({int olderThanDays = 30}) async {
    final cutoff = DateTime.now().subtract(Duration(days: olderThanDays));
    final snap = await _firestore
        .collection(collectionName)
        .where('status', isEqualTo: 'resolved')
        .orderBy('createdAt', descending: true)
        .limit(50)
        .get();
    final batch = _firestore.batch();
    int count = 0;
    for (final doc in snap.docs) {
      final req = SupportRequest.fromMap(doc.id, doc.data());
      if (req.createdAt.isBefore(cutoff)) {
        batch.delete(doc.reference);
        count++;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
    return count;
  }
}
