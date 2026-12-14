import 'dart:convert';
import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive/hive.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';

import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import 'smart_splitter_engine.dart';
import 'public_tracking_service.dart';

const String kDefaultPriceMatchWorkerUrl =
    'https://yemen-seloo-price-match.yemen-seloo.workers.dev';

/// عنصر مستهدف لمطابقة سعره مع تطبيق SHEIN على الخادم.
class ScreenshotSyncTargetItem {
  const ScreenshotSyncTargetItem({
    required this.lineId,
    required this.goodsId,
    required this.sku,
    required this.title,
    required this.webPriceSar,
    required this.qty,
    this.color = '',
    this.size = '',
    this.isCouponEligible = true,
  });

  final String lineId;
  final String goodsId;
  final String sku;
  final String title;
  final double webPriceSar;
  final int qty;
  final String color;
  final String size;
  final bool isCouponEligible;

  double get currentPriceSar => webPriceSar;

  factory ScreenshotSyncTargetItem.fromCartItem(CartItem item) {
    return ScreenshotSyncTargetItem(
      lineId: item.lineId,
      goodsId: item.goodsId,
      sku: item.sku,
      title: item.title,
      webPriceSar: item.effectiveWebPrice,
      qty: item.quantity.clamp(1, 99),
      color: item.color,
      size: item.size,
      isCouponEligible: item.options['_isCouponEligible'] != 'false',
    );
  }

  factory ScreenshotSyncTargetItem.fromSplittable(
    SplittableCartItem item, {
    required int index,
  }) {
    return ScreenshotSyncTargetItem(
      lineId: 'split_${index}_${item.sku}',
      goodsId: RegExp(r'\d{6,}').firstMatch(item.sku)?.group(0) ?? '',
      sku: item.sku,
      title: item.title,
      webPriceSar: item.unitPriceSar,
      qty: item.qty.clamp(1, 99),
      size: item.size,
      isCouponEligible: item.isCouponEligible,
    );
  }

  Map<String, dynamic> toServerPayload() => <String, dynamic>{
        'lineId': lineId,
        'goodsId': goodsId,
        'sku': sku,
        'title': title,
        'variant':
            <String>[color, size].where((e) => e.trim().isNotEmpty).join(' / '),
        'qty': qty,
        'webPrice': double.parse(webPriceSar.toStringAsFixed(2)),
      };
}

/// نتيجة تقييم عنصر واحد من الخادم بعد المطابقة وقواعد السلامة.
class CartScreenshotMatchedItem {
  const CartScreenshotMatchedItem({
    required this.lineId,
    required this.goodsId,
    required this.sku,
    required this.title,
    required this.webPriceSar,
    required this.approvedPriceSar,
    required this.qty,
    required this.status,
    required this.decision,
    this.matchedTitle = '',
    this.matchedVariant = '',
    this.extractedFinalPrice = 0,
    this.extractedStruckPrice = 0,
    this.similarityScore = 0,
    this.secondBestScore = 0,
    this.candidateMargin = 0,
    this.reason = '',
    this.note = '',
    this.isCouponEligible = true,
  });

  final String lineId;
  final String goodsId;
  final String sku;
  final String title;
  final double webPriceSar;
  final double approvedPriceSar;
  final int qty;

  /// `matched` أو `pending_confirmation`
  final String status;
  final String decision;
  final String matchedTitle;
  final String matchedVariant;
  final double extractedFinalPrice;
  final double extractedStruckPrice;
  final double similarityScore;
  final double secondBestScore;
  final double candidateMargin;
  final String reason;
  final String note;
  final bool isCouponEligible;

  bool get isMatched => status == 'matched';
  bool get isPendingConfirmation => status != 'matched';
  double get unitPriceSar => approvedPriceSar;
}

/// النتيجة الشاملة الراجعة من الخادم المجاني (`priceMatchWorkerUrl`).
class CartScreenshotPriceSyncResult {
  const CartScreenshotPriceSyncResult({
    required this.success,
    required this.message,
    required this.matchedItems,
    required this.webTotalSar,
    required this.approvedTotalSar,
    required this.matchedCount,
    required this.pendingCount,
    required this.imageCount,
    this.auditId = '',
    this.reviewRequired = false,
    this.storagePaths = const <String>[],
    this.model = 'gemini-3.5-flash-lite',
    this.cancelled = false,
    this.pricingStage = 'initial_shared',
    this.rejectionReasons = const <String>[],
  });

  final bool success;
  final String message;
  final List<CartScreenshotMatchedItem> matchedItems;
  final double webTotalSar;
  final double approvedTotalSar;
  final int matchedCount;
  final int pendingCount;
  final int imageCount;
  final String auditId;
  final bool reviewRequired;
  final List<String> storagePaths;
  final String model;
  final bool cancelled;
  final String pricingStage;
  final List<String> rejectionReasons;

  bool get isInitialShared => pricingStage == 'initial_shared';
  bool get isFinalApproved => pricingStage == 'final_approved';
  bool get needsReview => pricingStage == 'needs_review';

  double get totalDiffSar =>
      double.parse((webTotalSar - approvedTotalSar).toStringAsFixed(2));
  bool get totalVerified => matchedCount > 0 && pendingCount == 0;

  static const String matchedBadgeText = 'تمت مطابقة أسعار التطبيق';
  static const String pendingBadgeText = 'بانتظار تأكيد السعر';
}

/// خدمة مطابقة أسعار تطبيق SHEIN عبر الخادم المجاني (Cloudflare Worker + Firebase Spark):
/// 1) اختيار 1–5 لقطات شاشة مصغّرة إلى عرض أقصى 1080 بكسل.
/// 2) إرسال اللقطات المصغّرة إلى خادم المطابقة مع توكن المصادقة (Firebase Auth ID Token).
/// 3) الخادم يستدعي `gemini-3.5-flash-lite` بمفتاح سري، ويطبّق المطابقة وقواعد السلامة،
///    ويحفظ اللقطات وسجل التدقيق في Firestore (`price_match_audits/{auditId}`).
/// 4) حفظ `web_price` منفصلاً واعتماد الأسعار المرجعة مع علامة `review_required`.
class CartScreenshotPriceSyncService {
  CartScreenshotPriceSyncService({
    ImagePicker? picker,
    FirebaseAuth? auth,
    PublicTrackingService? configService,
    http.Client? httpClient,
    Future<String?> Function()? idTokenProvider,
    String? workerUrlOverride,
  })  : _picker = picker ?? ImagePicker(),
        _auth = auth,
        _configService = configService,
        _httpClient = httpClient ?? http.Client(),
        _idTokenProvider = idTokenProvider,
        _workerUrlOverride = workerUrlOverride;

  static const int minImages = 1;
  static const int maxImages = 5;
  static const double maxImageWidthPx = 1080;
  static const int uploadImageQuality = 75;
  static const String defaultPriceMatchWorkerUrl = '';

  final ImagePicker _picker;
  final FirebaseAuth? _auth;
  final PublicTrackingService? _configService;
  final http.Client _httpClient;
  final Future<String?> Function()? _idTokenProvider;
  final String? _workerUrlOverride;

  FirebaseAuth get _firebaseAuth => _auth ?? FirebaseAuth.instance;
  PublicTrackingService get _cfg => _configService ?? PublicTrackingService();

  /// يتحقق مما إذا كانت السلة تحتوي منتجات SHEIN لم تُنفَّذ لها خطوة مطابقة اللقطات بعد.
  static bool hasUnmatchedSheinItems(List<CartItem> items) {
    return items.any((CartItem item) => item.needsAppPriceMatch);
  }

  static bool isCartReadyForCheckout(List<CartItem> items) {
    if (items.isEmpty) return false;
    return !hasUnmatchedSheinItems(items);
  }

  static double _toDouble(dynamic raw) {
    if (raw is num) {
      final double v = raw.toDouble();
      return v.isFinite && v >= 0 ? v : 0.0;
    }
    final String cleaned = '${raw ?? ''}'
        .replaceAll(RegExp(r'[^0-9.,]'), '')
        .replaceAll(',', '')
        .trim();
    final double parsed = double.tryParse(cleaned) ?? 0.0;
    return parsed.isFinite && parsed >= 0 ? parsed : 0.0;
  }

  static String _inferMimeType(String pathOrName, Uint8List bytes) {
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
    final String low = pathOrName.toLowerCase();
    if (low.endsWith('.png')) return 'image/png';
    if (low.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  /// اختيار من 1 إلى 5 لقطات شاشة وتصغيرها إلى 1080 بكسل قبل الإرسال.
  Future<List<XFile>> pickResizedScreenshots({int maxCount = maxImages}) async {
    final int cap = maxCount.clamp(minImages, maxImages);
    final List<XFile> picked = await _picker.pickMultiImage(
      maxWidth: maxImageWidthPx,
      imageQuality: uploadImageQuality,
      limit: cap,
    );
    if (picked.length > cap) {
      return picked.sublist(0, cap);
    }
    return picked;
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

  /// تحليل مخرجات الخادم وتحويلها إلى نتيجة منظمة (قابلة للاختبار كوحدة نقية).
  static CartScreenshotPriceSyncResult parseServerResponse({
    required Map<String, dynamic> responseData,
    required List<ScreenshotSyncTargetItem> targets,
    int imageCount = 0,
    List<String> storagePaths = const <String>[],
  }) {
    final Map<String, ScreenshotSyncTargetItem> targetByLine =
        <String, ScreenshotSyncTargetItem>{
      for (final t in targets) t.lineId: t,
    };

    final List<dynamic> rawResults =
        (responseData['results'] as List?) ?? const <dynamic>[];
    final List<CartScreenshotMatchedItem> parsedItems =
        <CartScreenshotMatchedItem>[];

    for (final dynamic entry in rawResults) {
      if (entry is! Map) continue;
      final Map<String, dynamic> m = Map<String, dynamic>.from(entry);
      final String lineId = '${m['lineId'] ?? ''}'.trim();
      final ScreenshotSyncTargetItem? target = targetByLine[lineId];
      final double webPrice = _toDouble(m['web_price'] ?? m['webPrice']) > 0
          ? _toDouble(m['web_price'] ?? m['webPrice'])
          : (target?.webPriceSar ?? 0.0);
      final double extractedFinal = _toDouble(m['extractedFinalPrice']);
      final String rawDecision = '${m['decision'] ?? ''}'.trim();
      final bool isLegacyPctBlock = extractedFinal > 0 &&
          (rawDecision == 'manual_confirmation_required' ||
              rawDecision == 'rejected_low_ratio' ||
              rawDecision == 'rejected_high_ratio');
      final double approvedPrice = isLegacyPctBlock
          ? extractedFinal
          : (_toDouble(m['approvedPrice']) > 0
              ? _toDouble(m['approvedPrice'])
              : webPrice);
      final int qty = ((m['qty'] as num?)?.toInt() ?? target?.qty ?? 1)
          .clamp(1, 99);
      final String status = (isLegacyPctBlock ||
              '${m['status'] ?? 'pending_confirmation'}'.trim() == 'matched')
          ? 'matched'
          : 'pending_confirmation';
      String note = '${m['note'] ?? ''}'.trim();
      String reason = isLegacyPctBlock ? '' : '${m['reason'] ?? ''}'.trim();
      if (status == 'matched' &&
          note.isEmpty &&
          webPrice > 0 &&
          (approvedPrice - webPrice).abs() >= 0.01) {
        final double diffPct = ((approvedPrice - webPrice) / webPrice) * 100.0;
        final String sign = diffPct >= 0 ? '+' : '';
        note =
            'فرق السعر عن الويب: $sign${diffPct.toStringAsFixed(1)}% (${approvedPrice.toStringAsFixed(2)} مقابل ${webPrice.toStringAsFixed(2)} ر.س)';
      }

      parsedItems.add(
        CartScreenshotMatchedItem(
          lineId: lineId,
          goodsId: '${m['goodsId'] ?? target?.goodsId ?? ''}'.trim(),
          sku: target?.sku ?? '',
          title: '${m['webTitle'] ?? target?.title ?? ''}'.trim(),
          webPriceSar: double.parse(webPrice.toStringAsFixed(2)),
          approvedPriceSar: double.parse(approvedPrice.toStringAsFixed(2)),
          qty: qty,
          status: status,
          decision: '${m['decision'] ?? ''}'.trim(),
          matchedTitle: '${m['matchedTitle'] ?? ''}'.trim(),
          matchedVariant: '${m['matchedVariant'] ?? ''}'.trim(),
          extractedFinalPrice: _toDouble(m['extractedFinalPrice']),
          extractedStruckPrice: _toDouble(m['extractedStruckPrice']),
          similarityScore: _toDouble(m['similarityScore']),
          secondBestScore: _toDouble(m['secondBestScore']),
          candidateMargin: _toDouble(m['candidateMargin']),
          reason: reason,
          note: note,
          isCouponEligible: m['is_coupon_eligible'] is bool
              ? m['is_coupon_eligible'] as bool
              : (target?.isCouponEligible ?? true),
        ),
      );
    }

    final int matchedCount =
        parsedItems.where((CartScreenshotMatchedItem e) => e.isMatched).length;
    final int pendingCount = parsedItems
        .where((CartScreenshotMatchedItem e) => e.isPendingConfirmation)
        .length;
    final double webTotalSar = _toDouble(responseData['webTotalSar']) > 0
        ? _toDouble(responseData['webTotalSar'])
        : parsedItems.fold<double>(
            0.0,
            (double sum, CartScreenshotMatchedItem it) =>
                sum + it.webPriceSar * it.qty,
          );
    final double computedApprovedTotal = parsedItems.fold<double>(
      0.0,
      (double sum, CartScreenshotMatchedItem it) =>
          sum + it.approvedPriceSar * it.qty,
    );
    final double approvedTotalSar = computedApprovedTotal > 0
        ? computedApprovedTotal
        : _toDouble(responseData['approvedTotalSar']);

    final String auditId = '${responseData['auditId'] ?? ''}'.trim();
    final bool reviewRequired =
        responseData['review_required'] == true || matchedCount > 0;
    final String model =
        '${responseData['model'] ?? 'gemini-3.5-flash-lite'}'.trim();
    final String rawPricingStage =
        '${responseData['pricingStage'] ?? responseData['stage'] ?? 'initial_shared'}'
            .trim()
            .toLowerCase();
    final String pricingStage =
        (rawPricingStage == 'final_approved' ||
                rawPricingStage == 'needs_review' ||
                rawPricingStage == 'initial_shared')
            ? rawPricingStage
            : 'initial_shared';
    final List<String> rejectionReasons =
        ((responseData['rejectionReasons'] as List?) ?? const <dynamic>[])
            .map((dynamic e) => '$e'.trim())
            .where((String s) => s.isNotEmpty)
            .toList();
    final List<String> resolvedStoragePaths = storagePaths.isNotEmpty
        ? storagePaths
        : ((responseData['storagePaths'] as List?) ?? const <dynamic>[])
            .map((dynamic e) => '$e')
            .toList();

    final String msg = pendingCount == 0 && matchedCount > 0
        ? 'تمت مطابقة أسعار التطبيق لـ $matchedCount قطعة بنجاح (${approvedTotalSar.toStringAsFixed(2)} ر.س بدلاً من ${webTotalSar.toStringAsFixed(2)} ر.س).'
        : 'تمت مطابقة $matchedCount قطعة، وبقي $pendingCount قطعة بانتظار تأكيد السعر بضغطة.';

    return CartScreenshotPriceSyncResult(
      success: parsedItems.isNotEmpty,
      message: msg,
      matchedItems: parsedItems,
      webTotalSar: double.parse(webTotalSar.toStringAsFixed(2)),
      approvedTotalSar: double.parse(approvedTotalSar.toStringAsFixed(2)),
      matchedCount: matchedCount,
      pendingCount: pendingCount,
      imageCount: imageCount,
      auditId: auditId,
      reviewRequired: reviewRequired,
      storagePaths: resolvedStoragePaths,
      model: model,
      pricingStage: pricingStage,
      rejectionReasons: rejectionReasons,
    );
  }

  /// إرسال 1–5 لقطات مصغّرة (1080px) إلى الخادم المجاني للمطابقة والتدقيق.
  Future<CartScreenshotPriceSyncResult> uploadAndMatchFiles({
    required List<XFile> files,
    required List<ScreenshotSyncTargetItem> targets,
    void Function(String stageText)? onProgress,
    bool applyToStorage = true,
    String stage = 'initial_shared',
    String source = 'screenshot',
    String? deviceId,
    bool allowGuest = false,
  }) async {
    if (files.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'اختر من 1 إلى 5 لقطات شاشة لسلة تطبيق SHEIN.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    if (targets.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'السلة فارغة — استورد منتجات SHEIN أولاً.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    String? idToken;
    if (_idTokenProvider != null) {
      idToken = await _idTokenProvider.call();
    } else {
      final User? user = _firebaseAuth.currentUser;
      idToken = await user?.getIdToken();
    }
    final String cleanDeviceId = (deviceId ?? '').trim();
    final bool hasToken = idToken != null && idToken.trim().isNotEmpty;
    if (!hasToken && (!allowGuest || cleanDeviceId.isEmpty)) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'يجب تسجيل الدخول أولاً لحفظ اللقطات وإتمام المطابقة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    final String workerUrl = await _resolveWorkerUrl();
    if (workerUrl.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message:
            'خادم مطابقة الأسعار المجاني غير مفعّل بعد — أضف رابط Worker في إعدادات السحابة الحرة (priceMatchWorkerUrl).',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    final List<XFile> capped =
        files.length > maxImages ? files.sublist(0, maxImages) : files;
    final List<Map<String, String>> encodedImages = <Map<String, String>>[];

    for (int i = 0; i < capped.length; i++) {
      onProgress?.call('جارٍ تجهيز اللقطة ${i + 1} من ${capped.length}...');
      final XFile file = capped[i];
      final Uint8List bytes = await file.readAsBytes();
      if (bytes.isEmpty) continue;
      encodedImages.add(<String, String>{
        'mimeType': _inferMimeType(file.path.isNotEmpty ? file.path : file.name, bytes),
        'dataBase64': base64Encode(bytes),
      });
    }

    if (encodedImages.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'تعذّر قراءة الصور المختارة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    onProgress?.call('جارٍ تحليل اللقطات ومطابقة الأسعار على الخادم...');
    final Map<String, String> headers = <String, String>{
      'Content-Type': 'application/json',
      if (hasToken) 'Authorization': 'Bearer ${idToken.trim()}',
      if (cleanDeviceId.isNotEmpty) 'X-Device-Id': cleanDeviceId,
    };
    final http.Response res = await _httpClient
        .post(
          Uri.parse(workerUrl),
          headers: headers,
          body: jsonEncode(<String, dynamic>{
            'source': source.trim().isEmpty ? 'screenshot' : source.trim(),
            'stage': stage.trim().isEmpty ? 'initial_shared' : stage.trim(),
            if (cleanDeviceId.isNotEmpty) 'deviceId': cleanDeviceId,
            'images': encodedImages,
            'items': targets
                .map((ScreenshotSyncTargetItem t) => t.toServerPayload())
                .toList(),
          }),
        )
        .timeout(const Duration(seconds: 90));

    Map<String, dynamic> responseData = <String, dynamic>{};
    try {
      final dynamic decoded = jsonDecode(res.body);
      if (decoded is Map) {
        responseData = Map<String, dynamic>.from(decoded);
      }
    } catch (_) {}

    if (res.statusCode < 200 || res.statusCode >= 300) {
      final String errMsg = (responseData['error'] ??
              'فشل الخادم في مطابقة الأسعار (رمز ${res.statusCode}).')
          .toString()
          .trim();
      return CartScreenshotPriceSyncResult(
        success: false,
        message: errMsg,
        matchedItems: const <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: capped.length,
      );
    }

    final CartScreenshotPriceSyncResult result = parseServerResponse(
      responseData: responseData,
      targets: targets,
      imageCount: capped.length,
    );

    if (applyToStorage && result.matchedItems.isNotEmpty) {
      await applyMatchedPricesToStorage(result);
    }

    return result;
  }

  /// التقط حتى 5 لقطات مصغّرة إلى 1080px وابدأ المطابقة عبر الخادم مباشرة.
  Future<CartScreenshotPriceSyncResult> pickAndSyncFromScreenshots({
    List<ScreenshotSyncTargetItem>? targets,
    bool autoApplyWhenVerified = true,
    void Function(String stageText)? onProgress,
    String stage = 'initial_shared',
  }) async {
    final List<XFile> picked = await pickResizedScreenshots();
    if (picked.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'تم إلغاء اختيار لقطات الشاشة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
        cancelled: true,
      );
    }

    final List<ScreenshotSyncTargetItem> effectiveTargets =
        targets != null && targets.isNotEmpty
            ? targets
            : SelooCartService()
                .loadItems()
                .map(ScreenshotSyncTargetItem.fromCartItem)
                .toList();

    return uploadAndMatchFiles(
      files: picked,
      targets: effectiveTargets,
      onProgress: onProgress,
      applyToStorage: autoApplyWhenVerified,
      stage: stage,
    );
  }

  /// يحفظ الأسعار المعتمدة من الخادم في السلة مع إبقاء `web_price` في حقل منفصل.
  Future<int> applyMatchedPricesToStorage(
    CartScreenshotPriceSyncResult result,
  ) async {
    if (result.matchedItems.isEmpty) return 0;

    final Map<String, CartScreenshotMatchedItem> byLine =
        <String, CartScreenshotMatchedItem>{
      for (final m in result.matchedItems)
        if (m.lineId.isNotEmpty) m.lineId: m,
    };

    int updated = 0;
    final SelooCartService cartService = SelooCartService();
    final List<CartItem> stored = cartService.loadItems();

    for (int i = 0; i < stored.length; i++) {
      final CartItem item = stored[i];
      final CartScreenshotMatchedItem? hit = byLine[item.lineId];
      if (hit == null) continue;

      final double preservedWebPrice =
          hit.webPriceSar > 0 ? hit.webPriceSar : item.effectiveWebPrice;
      final Map<String, String> opts = Map<String, String>.from(item.options)
        ..['_webPriceSar'] = preservedWebPrice.toStringAsFixed(2)
        ..['_priceMatchStatus'] = hit.status
        ..['_priceMatchDecision'] = hit.decision
        ..['_priceMatchScore'] = hit.similarityScore.toStringAsFixed(4)
        ..['_priceMatchReason'] = hit.reason
        ..['_priceMatchNote'] = hit.note
        ..['_priceSource'] = hit.isMatched
            ? 'app_screenshot_matched'
            : 'web_pending_confirmation'
        ..['_isCouponEligible'] = hit.isCouponEligible ? 'true' : 'false'
        ..['_appMatchedAt'] = DateTime.now().toIso8601String();
      if (hit.extractedFinalPrice > 0) {
        opts['_candidateAppPriceSar'] =
            hit.extractedFinalPrice.toStringAsFixed(2);
      }

      stored[i] = item.copyWith(
        sourcePrice: hit.isMatched ? hit.approvedPriceSar : preservedWebPrice,
        webPrice: preservedWebPrice,
        options: opts,
      );
      updated++;
    }

    if (updated > 0) {
      await cartService.saveItems(stored);
    }

    try {
      final box = GetStorage();
      box.write('seloo_app_price_match_completed', true);
      if (result.auditId.isNotEmpty) {
        box.write('seloo_last_price_match_audit_id', result.auditId);
      }
      box.write('seloo_last_price_match_review_required', result.reviewRequired);
      final String nowIso = DateTime.now().toIso8601String();
      box.write(
        'seloo_last_price_match_summary',
        jsonEncode(<String, dynamic>{
          'auditId': result.auditId,
          'quoteRef': result.auditId.isNotEmpty
              ? result.auditId
              : 'YS-${DateTime.now().millisecondsSinceEpoch % 100000}',
          'model': result.model,
          'pricingStage': result.pricingStage,
          'status': 'priced',
          'rejectionReasons': result.rejectionReasons,
          'review_required': result.reviewRequired,
          'storagePaths': result.storagePaths,
          'webTotalSar': result.webTotalSar,
          'approvedTotalSar': result.approvedTotalSar,
          'matchedCount': result.matchedCount,
          'pendingCount': result.pendingCount,
          'matchedAt': nowIso,
        }),
      );
      box.write('seloo_last_price_source', 'app_screenshot_matched');
      if (result.approvedTotalSar > 0) {
        box.write('seloo_last_live_total_sar', result.approvedTotalSar);
      }

      final Box<dynamic> hiveBox = await Hive.openBox<dynamic>('ys_v3_config');
      final dynamic rawLive = hiveBox.get('last_live_cart');
      if (rawLive is Map && rawLive['items'] is List) {
        final Map<String, dynamic> liveMap = Map<String, dynamic>.from(rawLive);
        final Map<String, CartScreenshotMatchedItem> byGid =
            <String, CartScreenshotMatchedItem>{
          for (final m in result.matchedItems)
            if (m.goodsId.isNotEmpty) m.goodsId: m,
        };
        final List<Map<String, dynamic>> liveItems = <Map<String, dynamic>>[];
        for (final dynamic rawIt in (liveMap['items'] as List)) {
          if (rawIt is! Map) continue;
          final Map<String, dynamic> itMap = Map<String, dynamic>.from(rawIt);
          final String gid =
              '${itMap['goodsId'] ?? ''}'.replaceAll(RegExp(r'\D'), '').trim();
          final CartScreenshotMatchedItem? hit = byGid[gid];
          if (hit != null && hit.isMatched && hit.approvedPriceSar > 0) {
            itMap['web_price'] = hit.webPriceSar;
            itMap['cartPriceSar'] = hit.approvedPriceSar;
            itMap['priceSource'] = 'app_screenshot_matched';
          }
          liveItems.add(itMap);
        }
        liveMap['items'] = liveItems;
        liveMap['priceSource'] = 'app_screenshot_matched';
        await hiveBox.put('last_live_cart', liveMap);
      }

      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
        await Get.find<CartCounter>().refreshQuote();
      }
    } catch (_) {}

    return updated;
  }

  /// تأكيد سعر عنصر «بانتظار تأكيد السعر» بضغطة واحدة دون إيقاف الطلب.
  Future<bool> confirmPendingItemPrice({
    required String lineId,
    double? confirmedPriceSar,
  }) async {
    final SelooCartService cartService = SelooCartService();
    final List<CartItem> items = cartService.loadItems();
    final int idx = items.indexWhere((CartItem e) => e.lineId == lineId);
    if (idx == -1) return false;

    final CartItem cur = items[idx];
    final double webPrice = cur.effectiveWebPrice;
    final double finalPrice = (confirmedPriceSar != null && confirmedPriceSar > 0)
        ? confirmedPriceSar
        : cur.sourcePrice;
    final Map<String, String> opts = Map<String, String>.from(cur.options)
      ..['_webPriceSar'] = webPrice.toStringAsFixed(2)
      ..['_priceMatchStatus'] = 'confirmed_manually'
      ..['_priceSource'] = 'app_screenshot_matched'
      ..['_priceMatchNote'] = 'تم تأكيد السعر يدوياً من العميل بضغطة';

    items[idx] = cur.copyWith(
      sourcePrice: finalPrice,
      webPrice: webPrice,
      options: opts,
    );
    await cartService.saveItems(items);
    if (Get.isRegistered<CartCounter>()) {
      await Get.find<CartCounter>().onItemAdded();
      await Get.find<CartCounter>().refreshQuote();
    }
    return true;
  }

  /// تأكيد جميع العناصر المعلقة بضغطة واحدة.
  Future<int> confirmAllPendingItems() async {
    final SelooCartService cartService = SelooCartService();
    final List<CartItem> items = cartService.loadItems();
    int confirmed = 0;
    for (int i = 0; i < items.length; i++) {
      final CartItem cur = items[i];
      if (!cur.isAwaitingPriceConfirmation) continue;
      final double webPrice = cur.effectiveWebPrice;
      final Map<String, String> opts = Map<String, String>.from(cur.options)
        ..['_webPriceSar'] = webPrice.toStringAsFixed(2)
        ..['_priceMatchStatus'] = 'confirmed_manually'
        ..['_priceSource'] = 'app_screenshot_matched'
        ..['_priceMatchNote'] = 'تم تأكيد السعر يدوياً من العميل بضغطة';
      items[i] = cur.copyWith(webPrice: webPrice, options: opts);
      confirmed++;
    }
    if (confirmed > 0) {
      await cartService.saveItems(items);
      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
        await Get.find<CartCounter>().refreshQuote();
      }
    }
    return confirmed;
  }

  /// قراءة آخر ملخص مطابقة وحساب صلاحية الـ 24 ساعة.
  static Map<String, dynamic> readLastQuoteSummary() {
    try {
      final dynamic raw = GetStorage().read('seloo_last_price_match_summary');
      if (raw is String && raw.trim().isNotEmpty) {
        final dynamic decoded = jsonDecode(raw);
        if (decoded is Map) return Map<String, dynamic>.from(decoded);
      } else if (raw is Map) {
        return Map<String, dynamic>.from(raw);
      }
    } catch (_) {}
    return <String, dynamic>{};
  }

  static DateTime? readLastMatchedAt() {
    final Map<String, dynamic> summary = readLastQuoteSummary();
    final String raw = '${summary['matchedAt'] ?? ''}'.trim();
    if (raw.isEmpty) return null;
    return DateTime.tryParse(raw);
  }

  static String readLastQuoteRef() {
    final Map<String, dynamic> summary = readLastQuoteSummary();
    final String q =
        '${summary['quoteRef'] ?? summary['auditId'] ?? ''}'.trim();
    return q.isNotEmpty ? q : 'YS-QUOTE';
  }

  static bool isLastMatchExpired({DateTime? now}) {
    final Map<String, dynamic> summary = readLastQuoteSummary();
    if ('${summary['status'] ?? ''}'.trim() == 'expired') return true;
    final DateTime? at = readLastMatchedAt();
    if (at == null) return false;
    final DateTime current = now ?? DateTime.now();
    return current.difference(at) >= const Duration(hours: 24);
  }

  static Future<void> markLastMatchExpired() async {
    try {
      final Map<String, dynamic> summary = readLastQuoteSummary();
      if (summary.isEmpty) return;
      if ('${summary['status'] ?? ''}'.trim() == 'expired') return;
      summary['status'] = 'expired';
      await GetStorage().write(
        'seloo_last_price_match_summary',
        jsonEncode(summary),
      );
    } catch (_) {}
  }
}
