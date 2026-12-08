import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive/hive.dart';
import 'package:image_picker/image_picker.dart';

import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import 'smart_splitter_engine.dart';

/// عنصر مستهدف لمطابقة سعره عبر خادم يمن سيلو (Cloud Function + Gemini 3.5 Flash Lite).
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
        'variant': <String>[color, size].where((e) => e.trim().isNotEmpty).join(' / '),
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

/// النتيجة الشاملة الراجعة من Cloud Function `matchSheinAppPrices`.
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

  double get totalDiffSar =>
      double.parse((webTotalSar - approvedTotalSar).toStringAsFixed(2));
  bool get totalVerified => matchedCount > 0 && pendingCount == 0;

  static const String matchedBadgeText = 'تمت مطابقة أسعار التطبيق';
  static const String pendingBadgeText = 'بانتظار تأكيد السعر';
}

/// خدمة مطابقة أسعار تطبيق SHEIN عبر Cloud Function و Storage الخاص:
/// 1) اختيار 1–5 لقطات شاشة مصغّرة إلى عرض أقصى 1080 بكسل.
/// 2) رفع اللقطات إلى Firebase Storage الخاص بالعميل (`shein_price_matches/{uid}/...`).
/// 3) استدعاء الدالة السحابية `matchSheinAppPrices` (Gemini 3.5 Flash Lite + المطابقة + قواعد السلامة).
/// 4) حفظ `web_price` منفصلاً واعتماد الأسعار المرجعة مع علامة `review_required`.
class CartScreenshotPriceSyncService {
  CartScreenshotPriceSyncService({
    ImagePicker? picker,
    FirebaseFunctions? functions,
    FirebaseStorage? storage,
    FirebaseAuth? auth,
  })  : _picker = picker ?? ImagePicker(),
        _functions = functions,
        _storage = storage,
        _auth = auth;

  static const int minImages = 1;
  static const int maxImages = 5;
  static const double maxImageWidthPx = 1080;
  static const int uploadImageQuality = 85;
  static const String serverCallableName = 'matchSheinAppPrices';

  final ImagePicker _picker;
  final FirebaseFunctions? _functions;
  final FirebaseStorage? _storage;
  final FirebaseAuth? _auth;

  FirebaseFunctions get _fn =>
      _functions ?? FirebaseFunctions.instanceFor(region: 'europe-west1');
  FirebaseStorage get _st => _storage ?? FirebaseStorage.instance;
  FirebaseAuth get _firebaseAuth => _auth ?? FirebaseAuth.instance;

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

  /// اختيار من 1 إلى 5 لقطات شاشة وتصغيرها إلى 1080 بكسل قبل الرفع.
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

  /// تحليل مخرجات الدالة السحابية وتحويلها إلى نتيجة منظمة (قابلة للاختبار كوحدة نقية).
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
      final double approvedPrice = _toDouble(m['approvedPrice']) > 0
          ? _toDouble(m['approvedPrice'])
          : webPrice;
      final int qty = ((m['qty'] as num?)?.toInt() ?? target?.qty ?? 1)
          .clamp(1, 99);
      final String status =
          '${m['status'] ?? 'pending_confirmation'}'.trim() == 'matched'
              ? 'matched'
              : 'pending_confirmation';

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
          reason: '${m['reason'] ?? ''}'.trim(),
          note: '${m['note'] ?? ''}'.trim(),
          isCouponEligible: target?.isCouponEligible ?? true,
        ),
      );
    }

    final int matchedCount = (responseData['matchedCount'] as num?)?.toInt() ??
        parsedItems.where((CartScreenshotMatchedItem e) => e.isMatched).length;
    final int pendingCount = (responseData['pendingCount'] as num?)?.toInt() ??
        parsedItems
            .where((CartScreenshotMatchedItem e) => e.isPendingConfirmation)
            .length;
    final double webTotalSar = _toDouble(responseData['webTotalSar']) > 0
        ? _toDouble(responseData['webTotalSar'])
        : parsedItems.fold<double>(
            0.0,
            (double sum, CartScreenshotMatchedItem it) =>
                sum + it.webPriceSar * it.qty,
          );
    final double approvedTotalSar =
        _toDouble(responseData['approvedTotalSar']) > 0
            ? _toDouble(responseData['approvedTotalSar'])
            : parsedItems.fold<double>(
                0.0,
                (double sum, CartScreenshotMatchedItem it) =>
                    sum + it.approvedPriceSar * it.qty,
              );

    final String auditId = '${responseData['auditId'] ?? ''}'.trim();
    final bool reviewRequired =
        responseData['review_required'] == true || matchedCount > 0;
    final String model =
        '${responseData['model'] ?? 'gemini-3.5-flash-lite'}'.trim();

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
      storagePaths: storagePaths,
      model: model,
    );
  }

  /// رفع لقطات الشاشة (1–5 صور مصغّرة إلى 1080px) إلى Storage الخاص ثم استدعاء الخادم.
  Future<CartScreenshotPriceSyncResult> uploadAndMatchFiles({
    required List<XFile> files,
    required List<ScreenshotSyncTargetItem> targets,
    void Function(String stageText)? onProgress,
    bool applyToStorage = true,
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
        cancelled: true,
      );
    }
    if (targets.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'لا توجد منتجات في السلة لمطابقتها.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    final User? user = _firebaseAuth.currentUser;
    if (user == null) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'يجب تسجيل الدخول أولاً لرفع اللقطات ومطابقة الأسعار.',
        matchedItems: <CartScreenshotMatchedItem>[],
        webTotalSar: 0,
        approvedTotalSar: 0,
        matchedCount: 0,
        pendingCount: 0,
        imageCount: 0,
      );
    }

    final List<XFile> capped = files.take(maxImages).toList();
    final String sessionId =
        'pm_${DateTime.now().millisecondsSinceEpoch}_${user.uid.substring(0, user.uid.length.clamp(0, 6))}';
    final List<String> storagePaths = <String>[];

    onProgress?.call('جارٍ رفع ${capped.length} لقطات شاشة إلى Storage الخاص...');
    for (int i = 0; i < capped.length; i++) {
      final Uint8List bytes = await capped[i].readAsBytes();
      final String path = 'shein_price_matches/${user.uid}/${sessionId}_$i.jpg';
      final Reference ref = _st.ref(path);
      await ref.putData(
        bytes,
        SettableMetadata(
          contentType: 'image/jpeg',
          customMetadata: <String, String>{
            'uid': user.uid,
            'sessionId': sessionId,
            'maxWidth': '1080',
          },
        ),
      );
      storagePaths.add(path);
    }

    onProgress?.call('جارٍ تحليل اللقطات ومطابقة الأسعار على الخادم...');
    final HttpsCallableResult<dynamic> callableRes = await _fn
        .httpsCallable(
          serverCallableName,
          options: HttpsCallableOptions(timeout: const Duration(seconds: 120)),
        )
        .call(<String, dynamic>{
      'storagePaths': storagePaths,
      'items': targets
          .map((ScreenshotSyncTargetItem t) => t.toServerPayload())
          .toList(),
    });

    final Map<String, dynamic> responseData = Map<String, dynamic>.from(
      (callableRes.data as Map?) ?? <String, dynamic>{},
    );

    final CartScreenshotPriceSyncResult result = parseServerResponse(
      responseData: responseData,
      targets: targets,
      imageCount: capped.length,
      storagePaths: storagePaths,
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
      box.write(
        'seloo_last_price_match_summary',
        jsonEncode(<String, dynamic>{
          'auditId': result.auditId,
          'model': result.model,
          'review_required': result.reviewRequired,
          'storagePaths': result.storagePaths,
          'webTotalSar': result.webTotalSar,
          'approvedTotalSar': result.approvedTotalSar,
          'matchedCount': result.matchedCount,
          'pendingCount': result.pendingCount,
          'matchedAt': DateTime.now().toIso8601String(),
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
}
