import 'dart:convert';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_ai/firebase_ai.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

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

  /// تحليل لقطة شاشة كوبون شي إن عبر Firebase AI Logic (Gemini 2.5 Flash)
  Future<List<ParsedCouponDraft>> parseWithGeminiVision(
    Uint8List imageBytes,
  ) async {
    final model = FirebaseAI.googleAI().generativeModel(
      model: 'gemini-2.5-flash',
      generationConfig: GenerationConfig(responseMimeType: 'application/json'),
    );

    const prompt = '''
أنت مساعد استخراج بيانات كوبونات متجر شي إن (SHEIN).
استخرج من الصورة جميع الكوبونات الظاهرة وأعد النتيجة كمصفوفة JSON فقط بهذا الشكل الدقيق:
[
  {
    "code": "كود الكوبون إن ظهر وإلا اكتب AUTO",
    "discountType": "percent أو fixed",
    "value": رقم_الخصم_فقط,
    "minSpendSar": الحد_الأدنى_للإنفاق_بالريال_أو_0,
    "maxDiscountSar": الحد_الأقصى_للخصم_بالريال_أو_null,
    "notes": "ملاحظات مختصرة عن الشروط أو الفئة"
  }
]
''';

    final response = await model.generateContent([
      Content.multi([
        const TextPart(prompt),
        InlineDataPart('image/jpeg', imageBytes),
      ]),
    ]);

    return parseJsonResponse(response.text ?? '[]');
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
