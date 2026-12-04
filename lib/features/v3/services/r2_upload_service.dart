import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';

import 'public_tracking_service.dart';

class R2UploadResult {
  const R2UploadResult({
    required this.url,
    required this.byteLength,
    required this.contentType,
  });

  final String url;
  final int byteLength;
  final String contentType;
}

class R2UploadService {
  static const int maxBytes = 150 * 1024; // 150 KB حد أقصى صارم

  final FirebaseFirestore _db;
  final FirebaseAuth _auth;
  final PublicTrackingService _configService;
  final ImagePicker _picker;

  R2UploadService({
    FirebaseFirestore? firestore,
    FirebaseAuth? auth,
    PublicTrackingService? configService,
    ImagePicker? picker,
  })  : _db = firestore ?? FirebaseFirestore.instance,
        _auth = auth ?? FirebaseAuth.instance,
        _configService = configService ?? PublicTrackingService(),
        _picker = picker ?? ImagePicker();

  Future<String> resolveWorkerBaseUrl() async {
    final cfg = await _configService.getSheinBridgeConfigCached();
    final raw = (cfg['r2WorkerUrl'] ?? '').toString().trim();
    if (raw.isEmpty) return '';
    return raw.endsWith('/') ? raw.substring(0, raw.length - 1) : raw;
  }

  /// التقاط صورة بالكاميرا فقط (إثبات ميداني فوري بدون رفع صور قديمة من المعرض)
  /// وضغطها محلياً تحت 150KB ثم رفعها إلى Cloudflare R2.
  Future<R2UploadResult> captureAndUploadProof({
    required String folder,
    required String docId,
    int quality = 52,
  }) async {
    final workerUrl = await resolveWorkerBaseUrl();
    if (workerUrl.isEmpty) {
      throw StateError(
        'لم يتم ضبط رابط خادم الصور Cloudflare R2 في إعدادات V3.1 (app_config/shein_bridge.r2WorkerUrl)',
      );
    }

    final user = _auth.currentUser;
    if (user == null) {
      throw StateError('يجب تسجيل الدخول أولاً قبل رفع صورة الإثبات');
    }
    final idToken = await user.getIdToken();
    if (idToken == null || idToken.isEmpty) {
      throw StateError('تعذّر التحقق من رمز المصادقة (Firebase ID Token)');
    }

    final XFile? photo = await _picker.pickImage(
      source: ImageSource.camera,
      maxWidth: 1080,
      maxHeight: 1440,
      imageQuality: quality.clamp(25, 75),
    );
    if (photo == null) {
      throw StateError('تم إلغاء التقاط الصورة');
    }

    final Uint8List bytes = await photo.readAsBytes();
    if (bytes.isEmpty) {
      throw StateError('الصورة الملتقطة فارغة');
    }
    if (bytes.lengthInBytes > maxBytes) {
      throw StateError(
        'حجم الصورة (${(bytes.lengthInBytes / 1024).toStringAsFixed(0)} KB) يتجاوز الحد الأقصى 150 KB — قرّب الكاميرا أو أعد المحاولة',
      );
    }

    final lowerName = photo.name.toLowerCase();
    final contentType = lowerName.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    final cleanFolder = folder.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '');
    final cleanId = docId.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '');
    final uri = Uri.parse('$workerUrl/$cleanFolder/$cleanId');

    final res = await http.put(
      uri,
      headers: <String, String>{
        'Authorization': 'Bearer $idToken',
        'Content-Type': contentType,
      },
      body: bytes,
    );

    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw StateError('فشل الرفع إلى Cloudflare R2 (${res.statusCode}): ${res.body}');
    }

    final decoded = jsonDecode(res.body);
    final url = (decoded is Map ? (decoded['url'] ?? '') : '').toString().trim();
    if (url.isEmpty) {
      throw StateError('استجابة خادم R2 لم تتضمن رابط الصورة');
    }

    return R2UploadResult(
      url: url,
      byteLength: bytes.lengthInBytes,
      contentType: contentType,
    );
  }

  /// إثبات تسليم طلب العميل (كاميرا فقط -> R2 -> تحديث proofImageUrl بدون Base64).
  Future<R2UploadResult> captureAndAttachOrderDeliveryProof(String orderId) async {
    final result = await captureAndUploadProof(folder: 'proof', docId: orderId);
    await _db.collection('orders').doc(orderId).update(<String, dynamic>{
      'proofImageUrl': result.url,
      'hasDeliveryProof': true,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    return result;
  }
}
