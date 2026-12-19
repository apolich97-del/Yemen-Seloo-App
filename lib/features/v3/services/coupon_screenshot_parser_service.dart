import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:http/http.dart' as http;

import 'cart_screenshot_price_sync_service.dart';
import 'public_tracking_service.dart';

class ParsedCouponDraft {
  final String code;
  final String discountType; // 'percent' | 'fixed'
  final double value;
  final double minSpendSar;
  final double? maxDiscountSar;
  final String notes;

  ParsedCouponDraft({
    required this.code,
    required this.discountType,
    required this.value,
    required this.minSpendSar,
    this.maxDiscountSar,
    this.notes = '',
  });

  factory ParsedCouponDraft.fromJson(Map<String, dynamic> json) =>
      ParsedCouponDraft(
        code: (json['code'] ?? 'AUTO').toString().trim().toUpperCase(),
        discountType: (json['discountType'] == 'fixed') ? 'fixed' : 'percent',
        value: (json['value'] as num?)?.toDouble() ?? 0.0,
        minSpendSar: (json['minSpendSar'] as num?)?.toDouble() ?? 0.0,
        maxDiscountSar: (json['maxDiscountSar'] as num?)?.toDouble(),
        notes: (json['notes'] ?? '').toString(),
      );
}

class CouponScreenshotParserService {
  CouponScreenshotParserService({
    http.Client? httpClient,
    FirebaseAuth? firebaseAuth,
    PublicTrackingService? configService,
    String? workerUrlOverride,
    Future<String?> Function()? idTokenProvider,
  })  : _httpClient = httpClient ?? http.Client(),
        _firebaseAuth = firebaseAuth,
        _configService = configService,
        _workerUrlOverride = workerUrlOverride,
        _idTokenProvider = idTokenProvider;

  final http.Client _httpClient;
  final FirebaseAuth? _firebaseAuth;
  final PublicTrackingService? _configService;
  final String? _workerUrlOverride;
  final Future<String?> Function()? _idTokenProvider;

  FirebaseAuth get _auth => _firebaseAuth ?? FirebaseAuth.instance;
  PublicTrackingService get _cfg => _configService ?? PublicTrackingService();

  static List<ParsedCouponDraft> parseJsonResponse(String rawText) {
    var cleaned = rawText.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned
          .replaceFirst(RegExp(r'^```(?:json)?\s*'), '')
          .replaceFirst(RegExp(r'\s*```$'), '')
          .trim();
    }
    if (cleaned.isEmpty) return const <ParsedCouponDraft>[];

    final decoded = jsonDecode(cleaned);
    final List<dynamic> list = decoded is List
        ? decoded
        : (decoded is Map && decoded['coupons'] is List
            ? decoded['coupons'] as List<dynamic>
            : <dynamic>[decoded]);

    return list
        .whereType<Map>()
        .map((e) => ParsedCouponDraft.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  static ParsedCouponDraft parseOfflineText(String text) {
    final pctMatch = RegExp(r'(\d{1,2})\s*%').firstMatch(text);
    final numMatches =
        RegExp(r'(\d{2,4}(?:\.\d{1,2})?)').allMatches(text).toList();

    return ParsedCouponDraft(
      code: 'AUTO',
      discountType: pctMatch != null ? 'percent' : 'fixed',
      value: pctMatch != null ? double.parse(pctMatch.group(1)!) : 0.0,
      minSpendSar: numMatches.length > 1
          ? (double.tryParse(numMatches[1].group(1)!) ?? 0)
          : 0,
      notes: 'مستخرج محلياً (يرجى المراجعة السريعة)',
    );
  }

  static String _inferMimeType(Uint8List bytes) {
    if (bytes.length >= 8 &&
        bytes[0] == 0x89 &&
        bytes[1] == 0x50 &&
        bytes[2] == 0x4E &&
        bytes[3] == 0x47) {
      return 'image/png';
    }
    if (bytes.length >= 12 &&
        bytes[0] == 0x52 &&
        bytes[1] == 0x49 &&
        bytes[2] == 0x46 &&
        bytes[3] == 0x46 &&
        bytes[8] == 0x57 &&
        bytes[9] == 0x45 &&
        bytes[10] == 0x42 &&
        bytes[11] == 0x50) {
      return 'image/webp';
    }
    return 'image/jpeg';
  }

  Future<String> _resolveWorkerUrl() async {
    final String overrideUrl = (_workerUrlOverride ?? '').trim();
    if (overrideUrl.isNotEmpty) return overrideUrl;

    try {
      final Map<String, dynamic> cached =
          await _cfg.getSheinBridgeConfigCached();
      final String cachedUrl =
          (cached['priceMatchWorkerUrl'] ?? '').toString().trim();
      if (cachedUrl.isNotEmpty) return cachedUrl;

      final Map<String, dynamic> fresh =
          await _cfg.getSheinBridgeConfigCached(forceRefresh: true);
      final String freshUrl =
          (fresh['priceMatchWorkerUrl'] ?? '').toString().trim();
      if (freshUrl.isNotEmpty) return freshUrl;
    } catch (_) {}

    return kDefaultPriceMatchWorkerUrl;
  }

  /// تحليل لقطة شاشة كوبون شي إن عبر عامل Cloudflare (gemini-3.5-flash-lite).
  Future<List<ParsedCouponDraft>> parseWithGeminiVision(
    Uint8List imageBytes,
  ) async {
    if (imageBytes.isEmpty) {
      throw StateError('بيانات صورة الكوبون فارغة.');
    }

    final String? idToken = _idTokenProvider != null
        ? await _idTokenProvider.call()
        : await _auth.currentUser?.getIdToken();
    if (idToken == null || idToken.trim().isEmpty) {
      throw StateError('يجب تسجيل الدخول أولاً لتحليل لقطة الكوبون.');
    }

    final String workerUrl = await _resolveWorkerUrl();
    if (workerUrl.isEmpty) {
      throw StateError('عنوان عامل Cloudflare غير مضبوط.');
    }

    final http.Response response = await _httpClient
        .post(
          Uri.parse(workerUrl),
          headers: <String, String>{
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ${idToken.trim()}',
          },
          body: jsonEncode(<String, dynamic>{
            'mode': 'coupon_ocr',
            'images': <Map<String, String>>[
              <String, String>{
                'mimeType': _inferMimeType(imageBytes),
                'dataBase64': base64Encode(imageBytes),
              },
            ],
          }),
        )
        .timeout(const Duration(seconds: 45));

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError(
        'تعذّر تحليل لقطة الكوبون عبر عامل Cloudflare (${response.statusCode})',
      );
    }

    final String decodedBody = utf8.decode(response.bodyBytes);
    final dynamic payload = jsonDecode(decodedBody);
    if (payload is Map && payload['coupons'] is List) {
      return parseJsonResponse(jsonEncode(payload['coupons']));
    }
    return parseJsonResponse(decodedBody);
  }

  /// بديل محلي مجاني أوفلاين (ML Kit OCR) لاستخراج الأرقام والنسب المبدئية
  Future<ParsedCouponDraft> parseOfflineFallback(String imagePath) async {
    final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final recognized =
          await recognizer.processImage(InputImage.fromFilePath(imagePath));
      return parseOfflineText(recognized.text);
    } finally {
      await recognizer.close();
    }
  }

  /// حفظ الكوبون المعتمد في غرفة العمليات (للمدير والمقسم فقط)
  Future<void> saveVirtualCoupon({
    required String sheinAccountName,
    required ParsedCouponDraft draft,
    required String createdByUid,
  }) async {
    final normalizedRate =
        draft.discountType == 'percent' ? (draft.value / 100.0) : 0.0;
    final cleanCode = draft.code.trim().isEmpty
        ? 'AUTO_${DateTime.now().millisecondsSinceEpoch % 10000}'
        : draft.code.trim().toUpperCase();

    await FirebaseFirestore.instance.collection('virtual_coupons').add({
      'sheinAccountName': sheinAccountName,
      'accountAlias': sheinAccountName,
      'code': cleanCode,
      'discountType': draft.discountType,
      'value': draft.value,
      'discountRate': normalizedRate,
      'minSpendSar': draft.minSpendSar,
      'maxDiscountSar': draft.maxDiscountSar,
      'maxDiscountCapSar': draft.maxDiscountSar ?? 0.0,
      'priority': 1,
      'channel': 'ai_ocr',
      'notes': draft.notes,
      'isActive': true,
      'createdBy': createdByUid,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }
}
