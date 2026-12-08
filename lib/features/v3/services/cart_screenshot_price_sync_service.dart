import 'dart:convert';
import 'dart:typed_data';

import 'package:firebase_ai/firebase_ai.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive/hive.dart';
import 'package:image_picker/image_picker.dart';

import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import 'smart_splitter_engine.dart';

/// عنصر مستهدف لمطابقة سعره من لقطة شاشة تطبيق شي إن.
class ScreenshotSyncTargetItem {
  const ScreenshotSyncTargetItem({
    required this.lineId,
    required this.goodsId,
    required this.sku,
    required this.title,
    required this.currentPriceSar,
    required this.qty,
    this.color = '',
    this.size = '',
    this.isCouponEligible = true,
  });

  final String lineId;
  final String goodsId;
  final String sku;
  final String title;
  final double currentPriceSar;
  final int qty;
  final String color;
  final String size;
  final bool isCouponEligible;

  factory ScreenshotSyncTargetItem.fromCartItem(CartItem item) {
    return ScreenshotSyncTargetItem(
      lineId: item.lineId,
      goodsId: item.goodsId,
      sku: item.sku,
      title: item.title,
      currentPriceSar: item.sourcePrice,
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
      currentPriceSar: item.unitPriceSar,
      qty: item.qty.clamp(1, 99),
      size: item.size,
      isCouponEligible: item.isCouponEligible,
    );
  }

  Map<String, dynamic> toPromptMap(int index) => <String, dynamic>{
        'index': index,
        'lineId': lineId,
        'goodsId': goodsId,
        'sku': sku,
        'title': title,
        'color': color,
        'size': size,
        'qty': qty,
        'currentWebPriceSar': double.parse(currentPriceSar.toStringAsFixed(2)),
      };
}

/// نتيجة مطابقة قطعة واحدة من لقطة شاشة تطبيق شي إن.
class CartScreenshotMatchedItem {
  const CartScreenshotMatchedItem({
    required this.lineId,
    required this.goodsId,
    required this.sku,
    required this.title,
    required this.unitPriceSar,
    required this.qty,
    required this.isCouponEligible,
    this.matchedNote = '',
  });

  final String lineId;
  final String goodsId;
  final String sku;
  final String title;
  final double unitPriceSar;
  final int qty;
  final bool isCouponEligible;
  final String matchedNote;
}

/// النتيجة الشاملة لمطابقة لقطات شاشة تطبيق شي إن والتحقق من الإجمالي.
class CartScreenshotPriceSyncResult {
  const CartScreenshotPriceSyncResult({
    required this.success,
    required this.message,
    required this.matchedItems,
    required this.extractedBagTotalSar,
    required this.computedItemsTotalSar,
    required this.totalDiffSar,
    required this.totalVerified,
    required this.updatedCount,
    required this.excludedCount,
    required this.imageCount,
    this.cancelled = false,
  });

  final bool success;
  final String message;
  final List<CartScreenshotMatchedItem> matchedItems;
  final double extractedBagTotalSar;
  final double computedItemsTotalSar;
  final double totalDiffSar;
  final bool totalVerified;
  final int updatedCount;
  final int excludedCount;
  final int imageCount;
  final bool cancelled;

  static const String matchedBadgeText = 'تمت مطابقة أسعار تطبيق شي إن ✅';
}

/// خدمة مستقلة لمطابقة أسعار سلة تطبيق شي إن الحقيقي من لقطة أو لقطات الشاشة (حتى 5 صور)
/// باستخدام Gemini 2.5 Flash عبر Firebase AI Logic (مجاني على خطة Spark)،
/// مع التحقق من الإجمالي أسفل السلة (فارق <= 0.50 ر.س) وتصنيف «عناصر أخرى».
class CartScreenshotPriceSyncService {
  CartScreenshotPriceSyncService({ImagePicker? picker})
      : _picker = picker ?? ImagePicker();

  static const int maxImages = 5;
  static const double maxAllowedTotalDiffSar = 0.50;

  final ImagePicker _picker;

  static String _stripJsonFences(String rawText) {
    var cleaned = rawText.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned
          .replaceFirst(RegExp(r'^```(?:json)?\s*'), '')
          .replaceFirst(RegExp(r'\s*```$'), '')
          .trim();
    }
    return cleaned;
  }

  static String _normTitle(String raw) {
    return raw
        .toLowerCase()
        .replaceAll(RegExp(r'[^\p{L}\p{N}\s]+', unicode: true), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  static double _toDouble(dynamic raw) {
    if (raw is num) {
      final double v = raw.toDouble();
      return v.isFinite && v > 0 ? v : 0.0;
    }
    final String cleaned = '${raw ?? ''}'
        .replaceAll(RegExp(r'[^0-9.,]'), '')
        .replaceAll(',', '')
        .trim();
    final double parsed = double.tryParse(cleaned) ?? 0.0;
    return parsed.isFinite && parsed > 0 ? parsed : 0.0;
  }

  static bool _isTruthyEligible(dynamic raw) {
    if (raw is bool) return raw;
    if (raw is num) return raw != 0;
    final String s = '${raw ?? ''}'.trim().toLowerCase();
    if (s == 'false' || s == '0' || s == 'no') return false;
    return true;
  }

  static ScreenshotSyncTargetItem? _findBestTarget(
    Map<String, dynamic> entry,
    List<ScreenshotSyncTargetItem> targets,
    Set<int> usedIndices,
  ) {
    final String lineId = '${entry['lineId'] ?? ''}'.trim();
    final String sku = '${entry['sku'] ?? ''}'.trim();
    final String goodsId =
        '${entry['goodsId'] ?? ''}'.replaceAll(RegExp(r'\D'), '').trim();
    final String titleNorm = _normTitle('${entry['title'] ?? ''}');
    final int? idxHint = (entry['index'] as num?)?.toInt();

    if (lineId.isNotEmpty) {
      for (int i = 0; i < targets.length; i++) {
        if (!usedIndices.contains(i) && targets[i].lineId == lineId) {
          usedIndices.add(i);
          return targets[i];
        }
      }
    }

    if (sku.isNotEmpty && !sku.startsWith('SH-') && !sku.startsWith('YS-')) {
      for (int i = 0; i < targets.length; i++) {
        if (!usedIndices.contains(i) &&
            targets[i].sku.trim().toLowerCase() == sku.toLowerCase()) {
          usedIndices.add(i);
          return targets[i];
        }
      }
    }

    if (goodsId.length >= 5) {
      for (int i = 0; i < targets.length; i++) {
        if (!usedIndices.contains(i) && targets[i].goodsId.trim() == goodsId) {
          usedIndices.add(i);
          return targets[i];
        }
      }
    }

    if (titleNorm.length >= 4) {
      int bestIdx = -1;
      int bestScore = 0;
      final List<String> tokens =
          titleNorm.split(' ').where((t) => t.length >= 2).toList();
      for (int i = 0; i < targets.length; i++) {
        if (usedIndices.contains(i)) continue;
        final String candNorm = _normTitle(targets[i].title);
        if (candNorm == titleNorm) {
          usedIndices.add(i);
          return targets[i];
        }
        int overlap = 0;
        for (final String tok in tokens) {
          if (candNorm.contains(tok)) overlap++;
        }
        if (overlap > bestScore) {
          bestScore = overlap;
          bestIdx = i;
        }
      }
      if (bestIdx != -1 && bestScore >= 2) {
        usedIndices.add(bestIdx);
        return targets[bestIdx];
      }
    }

    if (idxHint != null &&
        idxHint >= 0 &&
        idxHint < targets.length &&
        !usedIndices.contains(idxHint)) {
      usedIndices.add(idxHint);
      return targets[idxHint];
    }

    return null;
  }

  /// يحلل استجابة Gemini 2.5 Flash، يطابق الأسعار النهائية (متجاهلاً الأسعار المشطوبة)،
  /// ويفحص تطابق المجموع الجديد مع الإجمالي السفلي في الصورة بفارق <= 0.50 ر.س.
  static CartScreenshotPriceSyncResult parseAndVerifyResponse({
    required String rawJson,
    required List<ScreenshotSyncTargetItem> targets,
    int imageCount = 1,
  }) {
    if (targets.isEmpty) {
      return CartScreenshotPriceSyncResult(
        success: false,
        message: 'لا توجد قطع في السلة لمطابقتها.',
        matchedItems: const <CartScreenshotMatchedItem>[],
        extractedBagTotalSar: 0,
        computedItemsTotalSar: 0,
        totalDiffSar: 0,
        totalVerified: false,
        updatedCount: 0,
        excludedCount: 0,
        imageCount: imageCount,
      );
    }

    final String cleaned = _stripJsonFences(rawJson);
    if (cleaned.isEmpty) {
      return CartScreenshotPriceSyncResult(
        success: false,
        message: 'لم يُعد الذكاء الاصطناعي بيانات قابلة للقراءة من الصورة.',
        matchedItems: const <CartScreenshotMatchedItem>[],
        extractedBagTotalSar: 0,
        computedItemsTotalSar: 0,
        totalDiffSar: 0,
        totalVerified: false,
        updatedCount: 0,
        excludedCount: 0,
        imageCount: imageCount,
      );
    }

    final dynamic decoded = jsonDecode(cleaned);
    double extractedBagTotal = 0.0;
    List<dynamic> rawList = const <dynamic>[];
    if (decoded is Map) {
      final Map<String, dynamic> map = Map<String, dynamic>.from(decoded);
      extractedBagTotal = _toDouble(
        map['bagTotalSar'] ??
            map['cartTotalSar'] ??
            map['estimatedTotalSar'] ??
            map['totalSar'],
      );
      if (map['items'] is List) {
        rawList = map['items'] as List<dynamic>;
      }
    } else if (decoded is List) {
      rawList = decoded;
    }

    final Set<int> usedIndices = <int>{};
    final List<CartScreenshotMatchedItem> matched = <CartScreenshotMatchedItem>[];
    final Map<String, CartScreenshotMatchedItem> matchedByLine =
        <String, CartScreenshotMatchedItem>{};

    for (final dynamic rawEntry in rawList) {
      if (rawEntry is! Map) continue;
      final Map<String, dynamic> entry = Map<String, dynamic>.from(rawEntry);
      final ScreenshotSyncTargetItem? target =
          _findBestTarget(entry, targets, usedIndices);
      if (target == null) continue;

      final double rawUnit = _toDouble(
        entry['unitPriceSar'] ??
            entry['finalPriceSar'] ??
            entry['priceSar'] ??
            entry['actualPriceSar'],
      );
      final double rawLine = _toDouble(entry['lineTotalSar']);
      final int qty =
          ((entry['qty'] as num?)?.toInt() ?? target.qty).clamp(1, 99);

      double resolvedUnit = rawUnit;
      if (resolvedUnit <= 0 && rawLine > 0) {
        resolvedUnit = rawLine / qty;
      }
      if (resolvedUnit <= 0) continue;

      final String sectionLabel =
          '${entry['section'] ?? entry['category'] ?? ''}'.toLowerCase();
      final bool underOtherSection = sectionLabel.contains('عناصر أخرى') ||
          sectionLabel.contains('other items') ||
          sectionLabel.contains('غير مؤهل') ||
          entry['isOtherItems'] == true ||
          entry['otherItems'] == true;
      final bool eligible =
          !underOtherSection && _isTruthyEligible(entry['isCouponEligible']);

      final CartScreenshotMatchedItem matchedItem = CartScreenshotMatchedItem(
        lineId: target.lineId,
        goodsId: target.goodsId,
        sku: target.sku,
        title: target.title,
        unitPriceSar: double.parse(resolvedUnit.toStringAsFixed(2)),
        qty: qty,
        isCouponEligible: eligible,
        matchedNote: '${entry['note'] ?? entry['notes'] ?? ''}'.trim(),
      );
      matched.add(matchedItem);
      matchedByLine[target.lineId] = matchedItem;
    }

    double computedTotal = 0.0;
    int excludedCount = 0;
    for (final ScreenshotSyncTargetItem t in targets) {
      final CartScreenshotMatchedItem? m = matchedByLine[t.lineId];
      final double unit = m != null ? m.unitPriceSar : t.currentPriceSar;
      final int qty = m != null ? m.qty : t.qty;
      final bool eligible = m != null ? m.isCouponEligible : t.isCouponEligible;
      if (!eligible) excludedCount++;
      computedTotal += unit * qty;
    }

    final double roundedComputed = double.parse(computedTotal.toStringAsFixed(2));
    final double roundedBagTotal =
        double.parse(extractedBagTotal.toStringAsFixed(2));
    final double diff = roundedBagTotal > 0
        ? double.parse((roundedComputed - roundedBagTotal).abs().toStringAsFixed(2))
        : 0.0;
    final bool verified = matched.isNotEmpty &&
        roundedBagTotal > 0 &&
        diff <= maxAllowedTotalDiffSar;

    final String msg;
    if (matched.isEmpty) {
      msg = 'لم تتم مطابقة أي قطعة من لقطات الشاشة — تأكد من وضوح الأسعار والأسماء';
    } else if (verified) {
      msg = '${CartScreenshotPriceSyncResult.matchedBadgeText} · '
          'طوبقت ${matched.length} قطعة بإجمالي '
          '${roundedComputed.toStringAsFixed(2)} ر.س '
          '(إجمالي التطبيق ${roundedBagTotal.toStringAsFixed(2)} ر.س، فرق ${diff.toStringAsFixed(2)} ر.س)';
    } else if (roundedBagTotal <= 0) {
      msg = 'طوبقت ${matched.length} قطعة (${roundedComputed.toStringAsFixed(2)} ر.س) '
          'لكن لم يظهر الإجمالي النهائي أسفل السلة في اللقطات';
    } else {
      msg = 'مجموع القطع (${roundedComputed.toStringAsFixed(2)} ر.س) '
          'يختلف عن إجمالي السلة بالصورة (${roundedBagTotal.toStringAsFixed(2)} ر.س) '
          'بفارق ${diff.toStringAsFixed(2)} ر.س (> 0.50 ر.س)';
    }

    return CartScreenshotPriceSyncResult(
      success: matched.isNotEmpty,
      message: msg,
      matchedItems: matched,
      extractedBagTotalSar: roundedBagTotal,
      computedItemsTotalSar: roundedComputed,
      totalDiffSar: diff,
      totalVerified: verified,
      updatedCount: matched.length,
      excludedCount: excludedCount,
      imageCount: imageCount,
    );
  }

  static String _mimeTypeFor(String path, Uint8List bytes) {
    final String lower = path.toLowerCase();
    if (lower.endsWith('.png') ||
        (bytes.length >= 4 &&
            bytes[0] == 0x89 &&
            bytes[1] == 0x50 &&
            bytes[2] == 0x4E &&
            bytes[3] == 0x47)) {
      return 'image/png';
    }
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  }

  /// يحلل حتى 5 لقطات شاشة من تطبيق شي إن الحقيقي عبر Gemini 2.5 Flash.
  Future<CartScreenshotPriceSyncResult> analyzeScreenshots({
    required List<({String path, Uint8List bytes})> images,
    required List<ScreenshotSyncTargetItem> targets,
  }) async {
    if (targets.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'السلة فارغة — استورد القطع أولاً ثم طابق بلقطة الشاشة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        extractedBagTotalSar: 0,
        computedItemsTotalSar: 0,
        totalDiffSar: 0,
        totalVerified: false,
        updatedCount: 0,
        excludedCount: 0,
        imageCount: 0,
      );
    }

    final List<({String path, Uint8List bytes})> capped =
        images.take(maxImages).toList();
    if (capped.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'لم تُختر أي لقطة شاشة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        extractedBagTotalSar: 0,
        computedItemsTotalSar: 0,
        totalDiffSar: 0,
        totalVerified: false,
        updatedCount: 0,
        excludedCount: 0,
        imageCount: 0,
        cancelled: true,
      );
    }

    final GenerativeModel model = FirebaseAI.googleAI().generativeModel(
      model: 'gemini-2.5-flash',
      generationConfig: GenerationConfig(responseMimeType: 'application/json'),
    );

    final List<Map<String, dynamic>> targetJson = <Map<String, dynamic>>[
      for (int i = 0; i < targets.length; i++) targets[i].toPromptMap(i),
    ];

    final String prompt = '''
أنت مدقق تسعير دقيق لسلة تطبيق شي إن السعودي (SHEIN App · SAR).
لديك ${capped.length} لقطة شاشة من سلة تطبيق شي إن الحقيقي (قد تكون طويلة أو مقسمة) مع قائمة القطع المستوردة بالأسفل.

المطلوب بدقة متناهية:
1. طابق كل قطعة من القائمة الظاهرة في لقطات الشاشة (باستخدام العنوان/الوصف/اللون/المقاس/الكمية).
2. استخرج **السعر الفعلي النهائي للوحدة الواحدة بالريال السعودي** (`unitPriceSar`) الظاهر باللون الرئيسي/العريض بعد خصومات التطبيق (مثل -19%، -23%، سعر العرض في السلة).
   - **تجاهل تماماً** الأسعار المشطوبة (`strikethrough` / السعر الأصلي قبل الخصم).
   - إذا كان السعر المعروض هو إجمالي الكمية لأكثر من قطعة (`qty > 1`)، اقسمه على `qty` لإرجاع سعر الوحدة الواحدة.
3. إذا كانت القطعة واقعة تحت قسم **«عناصر أخرى»** أو «Other Items» أو مكتوب عليها غير مؤهلة للكوبون، اجعل `"isCouponEligible": false`، وإلا `true`.
4. استخرج **الإجمالي النهائي أسفل سلة تطبيق شي إن** (`bagTotalSar`) بالريال السعودي (مثل المجموع المقدر/إجمالي السلة النهائي). إذا لم يظهر الإجمالي في أي لقطة اجعله `0`.

قائمة القطع المستوردة:
${jsonEncode(targetJson)}

أعد JSON فقط بهذا الشكل الدقيق دون أي نص إضافي:
{
  "bagTotalSar": 0.0,
  "items": [
    {
      "index": 0,
      "lineId": "...",
      "goodsId": "...",
      "sku": "...",
      "title": "...",
      "unitPriceSar": 0.0,
      "qty": 1,
      "isCouponEligible": true,
      "section": ""
    }
  ]
}
''';

    final List<Part> parts = <Part>[
      TextPart(prompt),
      for (final img in capped)
        InlineDataPart(_mimeTypeFor(img.path, img.bytes), img.bytes),
    ];

    final GenerateContentResponse response =
        await model.generateContent(<Content>[Content.multi(parts)]);
    return parseAndVerifyResponse(
      rawJson: response.text ?? '{}',
      targets: targets,
      imageCount: capped.length,
    );
  }

  /// يلتقط حتى 5 لقطات شاشة عبر `pickMultiImage` ويحللها، ويطبّق التحديث فوراً عند تحقق شرط <= 0.50 ر.س
  /// (أو عندما يكون `applyEvenIfUnverified = true`).
  Future<CartScreenshotPriceSyncResult> pickAndSyncFromScreenshots({
    List<ScreenshotSyncTargetItem>? targets,
    bool autoApplyWhenVerified = true,
    bool applyEvenIfUnverified = false,
  }) async {
    final List<XFile> picked = await _picker.pickMultiImage(
      imageQuality: 90,
      limit: maxImages,
    );
    if (picked.isEmpty) {
      return const CartScreenshotPriceSyncResult(
        success: false,
        message: 'تم إلغاء اختيار لقطات الشاشة.',
        matchedItems: <CartScreenshotMatchedItem>[],
        extractedBagTotalSar: 0,
        computedItemsTotalSar: 0,
        totalDiffSar: 0,
        totalVerified: false,
        updatedCount: 0,
        excludedCount: 0,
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

    final List<({String path, Uint8List bytes})> loaded =
        <({String path, Uint8List bytes})>[];
    for (final XFile xf in picked.take(maxImages)) {
      final Uint8List bytes = await xf.readAsBytes();
      loaded.add((path: xf.path, bytes: bytes));
    }

    final CartScreenshotPriceSyncResult result = await analyzeScreenshots(
      images: loaded,
      targets: effectiveTargets,
    );

    if (result.matchedItems.isNotEmpty &&
        ((autoApplyWhenVerified && result.totalVerified) ||
            applyEvenIfUnverified)) {
      await applyMatchedPricesToStorage(result);
    }

    return result;
  }

  /// يطبّق الأسعار المطابقة من لقطة الشاشة على سلة يمن سيلو، سلة المقسم (Hive)، وعداد السلة فوراً.
  Future<int> applyMatchedPricesToStorage(
    CartScreenshotPriceSyncResult result,
  ) async {
    if (result.matchedItems.isEmpty) return 0;

    final Map<String, CartScreenshotMatchedItem> byLine =
        <String, CartScreenshotMatchedItem>{};
    final Map<String, CartScreenshotMatchedItem> bySku =
        <String, CartScreenshotMatchedItem>{};
    final Map<String, CartScreenshotMatchedItem> byGid =
        <String, CartScreenshotMatchedItem>{};
    for (final CartScreenshotMatchedItem m in result.matchedItems) {
      if (m.lineId.isNotEmpty) byLine[m.lineId] = m;
      if (m.sku.isNotEmpty) bySku[m.sku.trim().toLowerCase()] = m;
      if (m.goodsId.isNotEmpty) byGid[m.goodsId.trim()] = m;
    }

    int updated = 0;
    final SelooCartService cartService = SelooCartService();
    final List<CartItem> stored = cartService.loadItems();
    for (int i = 0; i < stored.length; i++) {
      final CartItem item = stored[i];
      final CartScreenshotMatchedItem? hit = byLine[item.lineId] ??
          bySku[item.sku.trim().toLowerCase()] ??
          byGid[item.goodsId.trim()];
      if (hit == null || hit.unitPriceSar <= 0) continue;

      final double prevWebPrice = item.sourcePrice;
      final Map<String, String> opts = Map<String, String>.from(item.options)
        ..['_priceSource'] = 'app_screenshot_matched'
        ..['_isCouponEligible'] = hit.isCouponEligible ? 'true' : 'false'
        ..['_appMatchedAt'] = DateTime.now().toIso8601String();
      if (prevWebPrice > 0 && (prevWebPrice - hit.unitPriceSar).abs() >= 0.01) {
        opts['_webPriceBeforeMatchSar'] = prevWebPrice.toStringAsFixed(2);
      }

      stored[i] = item.copyWith(
        sourcePrice: hit.unitPriceSar,
        quantity: hit.qty > 0 ? hit.qty : item.quantity,
        options: opts,
      );
      updated++;
    }

    if (updated > 0) {
      await cartService.saveItems(stored);
    }

    try {
      final Box<dynamic> box = await Hive.openBox<dynamic>('ys_v3_config');
      final dynamic rawLive = box.get('last_live_cart');
      if (rawLive is Map && rawLive['items'] is List) {
        final Map<String, dynamic> liveMap = Map<String, dynamic>.from(rawLive);
        final List<Map<String, dynamic>> liveItems = <Map<String, dynamic>>[];
        double eligibleTotal = 0.0;
        double excludedTotal = 0.0;
        int eligibleCount = 0;
        int excludedCount = 0;
        for (final dynamic rawIt in (liveMap['items'] as List)) {
          if (rawIt is! Map) continue;
          final Map<String, dynamic> itMap = Map<String, dynamic>.from(rawIt);
          final String itSku = '${itMap['sku'] ?? ''}'.trim().toLowerCase();
          final String itGid =
              '${itMap['goodsId'] ?? ''}'.replaceAll(RegExp(r'\D'), '').trim();
          final CartScreenshotMatchedItem? hit =
              bySku[itSku] ?? byGid[itGid];
          if (hit != null && hit.unitPriceSar > 0) {
            itMap['cartPriceSar'] = hit.unitPriceSar;
            itMap['qty'] = hit.qty;
            itMap['isCouponEligible'] = hit.isCouponEligible;
            itMap['priceSource'] = 'app_screenshot_matched';
          }
          final double p = _toDouble(itMap['cartPriceSar']);
          final int q = ((itMap['qty'] as num?)?.toInt() ?? 1).clamp(1, 99);
          if (itMap['isCouponEligible'] == false) {
            excludedTotal += p * q;
            excludedCount++;
          } else {
            eligibleTotal += p * q;
            eligibleCount++;
          }
          liveItems.add(itMap);
        }
        liveMap['items'] = liveItems;
        liveMap['eligibleCount'] = eligibleCount;
        liveMap['excludedCount'] = excludedCount;
        liveMap['totalEligibleSar'] =
            double.parse(eligibleTotal.toStringAsFixed(2));
        liveMap['totalExcludedSar'] =
            double.parse(excludedTotal.toStringAsFixed(2));
        liveMap['priceSource'] = 'app_screenshot_matched';
        await box.put('last_live_cart', liveMap);
      }
      GetStorage().write('seloo_last_price_source', 'app_screenshot_matched');
      if (result.computedItemsTotalSar > 0) {
        GetStorage()
            .write('seloo_last_live_total_sar', result.computedItemsTotalSar);
      }
      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
        await Get.find<CartCounter>().refreshQuote();
      }
    } catch (_) {}

    return updated;
  }
}
