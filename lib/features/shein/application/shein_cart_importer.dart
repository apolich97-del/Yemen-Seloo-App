import 'package:get/get.dart';

import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_link.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../data/shein_image_resolver.dart';
import '../data/shein_product_scraper.dart';
import '../data/shein_share_api.dart';
import '../domain/shein_draft.dart';

/// نتيجة استيراد السلة المشتركة.
class SheinCartImportResult {
  const SheinCartImportResult({
    required this.success,
    required this.message,
    this.addedCount = 0,
    this.failedCount = 0,
  });

  final bool success;
  final String message;
  final int addedCount;
  final int failedCount;
}

class SheinCartImporter {
  SheinCartImporter({
    SheinShareApi? api,
    SelooCartService? cartService,
  })  : _api = api ?? SheinShareApi(),
        _cartService = cartService ?? SelooCartService();

  final SheinShareApi _api;
  final SelooCartService _cartService;

  Future<Map<String, dynamic>> _enrichProduct(Map<String, dynamic> product) async {
    final Map<String, dynamic> enriched = Map<String, dynamic>.from(product);
    final String gid = '${enriched['goodsId'] ?? ''}'.trim();
    final String curImg = '${enriched['imageUrl'] ?? ''}'.trim();
    final double curPrice = (enriched['sourcePrice'] is num)
        ? (enriched['sourcePrice'] as num).toDouble()
        : double.tryParse('${enriched['sourcePrice'] ?? 0}') ?? 0;
    final String curTitle = '${enriched['title'] ?? ''}'.trim();
    final String curSku = '${enriched['sku'] ?? ''}'.trim();

    // نتحقق دائمًا عند توفّر معرّف المنتج: رابط السلة قد يحمل سعرًا قديمًا
    // أو بعملة أخرى، وهو أكبر مصدر لاختلاف الأسعار بين شي إن والتطبيق.
    if (gid.isNotEmpty) {
      try {
        final SheinScrapedProduct? scraped =
            await SheinProductScraper.fetchByGoodsId(gid)
                .timeout(const Duration(seconds: 7), onTimeout: () => null);
        if (scraped != null) {
          if (curImg.isEmpty && scraped.imageUrl.isNotEmpty) {
            enriched['imageUrl'] = scraped.imageUrl;
          }
          if (scraped.priceSar > 0.05 && curPrice > 0.05) {
            final double diff = (curPrice - scraped.priceSar).abs();
            if (diff > 0.5 && diff / scraped.priceSar > 0.02) {
              // نحفظ السعر الحقيقي ونعلّم الفرق بدل تمريره صامتًا
              enriched['capturedPrice'] = curPrice;
              enriched['sourcePrice'] = scraped.priceSar;
              enriched['sourceCurrency'] = 'SAR';
              enriched['priceMismatch'] = true;
            }
          }
          if (curPrice <= 0.05 && scraped.priceSar > 0.05) {
            enriched['sourcePrice'] = scraped.priceSar;
            enriched['sourceCurrency'] = 'SAR';
          }
          if ((curTitle.isEmpty || curTitle.startsWith('منتج SHEIN')) &&
              scraped.title.isNotEmpty) {
            enriched['title'] = scraped.title;
          }
          if (curSku.isEmpty && scraped.sku.isNotEmpty) {
            enriched['sku'] = scraped.sku;
          }
        } else if (curImg.isEmpty) {
          final String? resolvedImg = await SheinImageResolver.byGoodsId(gid)
              .timeout(const Duration(seconds: 5), onTimeout: () => null);
          if (resolvedImg != null && resolvedImg.isNotEmpty) {
            enriched['imageUrl'] = resolvedImg;
          }
        }
      } catch (_) {}
    }
    return enriched;
  }

  /// الخطوة 1 من المزامنة الذكية: استخراج قائمة بذور القطع (`goodsId`, `sku`, `color`, `size`, `qty`)
  /// عبر الوسيط (`SheinShareApi` أو استخراج HTML/الروابط عند غياب `group_id`)
  /// لتمريرها لاحقاً إلى سياق WebView المفتوح على `m.shein.com/ar/` لمزامنة الأسعار السعودية الحية.
  Future<List<Map<String, dynamic>>> fetchProxySeedItems(
    String sharedLink,
  ) async {
    final String text = sharedLink.trim();
    if (text.isEmpty) return const <Map<String, dynamic>>[];

    List<Map<String, dynamic>> raw = const <Map<String, dynamic>>[];
    try {
      await SelooCartLink.rememberSheinLink(text);
    } catch (_) {}

    try {
      raw = await _api
          .fetchSharedCart(text)
          .timeout(const Duration(seconds: 18));
    } catch (_) {}

    if (raw.isEmpty) {
      try {
        raw = await _api
            .fetchSeedItemsFallback(text)
            .timeout(const Duration(seconds: 18));
      } catch (_) {}
    }

    if (raw.isEmpty) return const <Map<String, dynamic>>[];
    return raw.map((Map<String, dynamic> it) {
      return <String, dynamic>{
        'goodsId': '${it['goodsId'] ?? ''}'.trim(),
        'sku': '${it['sku'] ?? ''}'.trim(),
        'color': '${it['color'] ?? ''}'.trim(),
        'size': '${it['size'] ?? ''}'.trim(),
        'qty': (it['quantity'] as num?)?.toInt() ?? 1,
        'title': '${it['title'] ?? ''}'.trim(),
        'imageUrl': '${it['imageUrl'] ?? ''}'.trim(),
        'sourcePrice': (it['sourcePrice'] as num?)?.toDouble() ?? 0.0,
        'retailPriceSar': (it['retailPriceSar'] as num?)?.toDouble() ?? 0.0,
        'productUrl': '${it['productUrl'] ?? ''}'.trim(),
        'isCouponEligible': it['isCouponEligible'] != false,
      };
    }).where((Map<String, dynamic> m) => '${m['goodsId']}'.isNotEmpty).toList();
  }

  Future<SheinCartImportResult> importSharedCart(
    String sharedLink,
  ) async {
    final String text = sharedLink.trim();

    if (text.isEmpty) {
      return const SheinCartImportResult(
        success: false,
        message: 'الصق رابط السلة المشتركة أولاً.',
      );
    }

    try {
      // نحفظ رابط سلة SHEIN الحقيقي ليُرفق مع كل رابط نشاركه لاحقًا
      await SelooCartLink.rememberSheinLink(text);
      final List<Map<String, dynamic>> products =
          await _api.fetchSharedCart(text);

      if (products.isEmpty) {
        return const SheinCartImportResult(
          success: false,
          message: 'لم يتم العثور على منتجات في السلة المشتركة.',
        );
      }

      // معالجة السلال الكبيرة (حتى 99 قطعة) على دفعات متوازية سريعة (6 في كل دفعة)
      final List<SheinDraft> drafts = <SheinDraft>[];
      int failed = 0;

      const int poolSize = 6;
      for (int i = 0; i < products.length; i += poolSize) {
        final int end = (i + poolSize < products.length) ? i + poolSize : products.length;
        final List<Map<String, dynamic>> chunk = products.sublist(i, end);
        final List<Map<String, dynamic>> enrichedChunk =
            await Future.wait(chunk.map(_enrichProduct));
        for (final Map<String, dynamic> item in enrichedChunk) {
          try {
            drafts.add(SheinDraft.fromBridgePayload(item));
          } catch (_) {
            failed++;
          }
        }
      }

      if (drafts.isEmpty) {
        return SheinCartImportResult(
          success: false,
          message: 'لم نتمكن من إضافة المنتجات. '
              'تحقق من بيانات المنتجات وحاول مجددًا.',
          failedCount: failed,
        );
      }

      final BridgeResult batchRes = await _cartService.addBatchToCart(drafts);
      if (!batchRes.isOk) {
        return SheinCartImportResult(
          success: false,
          message: batchRes.message,
          failedCount: drafts.length + failed,
        );
      }

      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
      }

      final int added = drafts.length;
      String message = 'تم استيراد $added منتج إلى سلة يمن سيلو.';
      if (failed > 0) {
        message += ' تعذرت إضافة $failed منتج.';
      }

      return SheinCartImportResult(
        success: true,
        message: message,
        addedCount: added,
        failedCount: failed,
      );
    } catch (e) {
      return SheinCartImportResult(
        success: false,
        message: 'فشل استيراد السلة: $e',
      );
    }
  }
}
