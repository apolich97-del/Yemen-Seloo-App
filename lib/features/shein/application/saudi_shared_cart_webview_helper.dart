import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive/hive.dart';

import '../../../core/config/seloo_config.dart';
import '../../../core/models/app_settings.dart';
import '../../../core/services/refund_policy.dart';
import '../../../core/services/settings_service.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import '../data/shein_link_resolver.dart';
import '../domain/shein_draft.dart';

/// وحدة مستقلة لإدارة استيراد روابط السلة المشتركة (`onelink.shein.com` / `shc=`)
/// عبر متصفح شي إن داخل التطبيق بعد فرض إعدادات متجر السعودية (ar.shein.com · ar-SA · SAR)
/// وتشغيل `ysExtractLiveCart()` من `shein_live_cart_bridge.js`.
class SaudiSharedCartWebViewHelper {
  SaudiSharedCartWebViewHelper._();

  static const String saudiOrigin = 'https://ar.shein.com';
  static const String saudiCartUrl = 'https://ar.shein.com/cart';
  static const Map<String, String> saudiHeaders = <String, String>{
    'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.7',
  };

  /// يكشف إن كان النص أو الرابط سلة شي إن مشتركة (`onelink.shein.com` أو `shc=` أو `group_id`).
  static bool isSheinSharedCartLink(String raw) {
    final String text = raw.trim();
    if (text.isEmpty) return false;
    final String lower = text.toLowerCase();
    if (lower.contains('seloo-cart.vercel.app') ||
        lower.startsWith('yemenseloo://') ||
        text.contains('?d=') ||
        text.contains('#d=') ||
        text.contains('?cart=') ||
        text.contains('#cart=')) {
      return false;
    }
    if (lower.contains('onelink.shein.com')) return true;
    if (RegExp(r'(?:[?&#]|%3f|%26)shc(?:=|%3d)', caseSensitive: false)
        .hasMatch(text)) {
      return true;
    }
    if (lower.startsWith('sheinlink://') &&
        (lower.contains('group_id') || lower.contains('shc'))) {
      return true;
    }
    if (lower.contains('shein.com') &&
        (lower.contains('/cart/share') ||
            lower.contains('group_id') ||
            lower.contains('share_id') ||
            lower.contains('shc='))) {
      return true;
    }
    return false;
  }

  /// يفرض نطاق متجر السعودية `https://ar.shein.com` ومعاملات العملة السعودية واللغة العربية.
  static String normalizeToSaudiStoreUrl(String rawUrl) {
    final String trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return '$saudiOrigin/';
    final String? gid = SheinLinkResolver.groupIdIn(trimmed);
    final String? shc = SheinLinkResolver.shcIn(trimmed);
    if (gid != null) {
      return SheinLinkResolver.landingUrl(gid, shc: shc);
    }
    final Uri? parsed = Uri.tryParse(trimmed);
    if (parsed == null || !parsed.hasScheme) return trimmed;
    final String host = parsed.host.toLowerCase();
    // نترك روابط onelink المختصرة تُحل أولاً ثم يُفرض ar.shein.com على وجهتها
    if (host.contains('onelink.shein.com')) {
      return trimmed;
    }
    if (!host.endsWith('shein.com')) return trimmed;

    String cleanPath = parsed.path;
    if (cleanPath == '/ar' || cleanPath == '/ar/') {
      cleanPath = '/';
    } else if (cleanPath.startsWith('/ar/')) {
      cleanPath = cleanPath.substring(3);
    }
    if (cleanPath.isEmpty) cleanPath = '/';

    final Map<String, String> qp = Map<String, String>.from(parsed.queryParameters);
    qp.putIfAbsent('currency', () => 'SAR');
    qp.putIfAbsent('lang', () => 'ar');

    return parsed
        .replace(
          scheme: 'https',
          host: 'ar.shein.com',
          path: cleanPath,
          queryParameters: qp,
        )
        .toString();
  }

  /// يضبط كوكيز متجر السعودية (SAR / ar / SA) داخل WebView قبل تحميل أي صفحة شي إن.
  static Future<void> enforceSaudiSessionCookies() async {
    try {
      final CookieManager cm = CookieManager.instance();
      const Map<String, String> saudiCookies = <String, String>{
        'site_uid': 'ar',
        'language': 'ar',
        'currency': 'SAR',
        'cookie_currency': 'SAR',
        'country': 'SA',
        'cookie_country': 'SA',
        'countryId': '187',
        'LocalSite': 'ar',
      };
      final List<WebUri> domains = <WebUri>[
        WebUri('https://ar.shein.com'),
        WebUri('https://m.shein.com'),
        WebUri('https://www.shein.com'),
      ];
      for (final WebUri origin in domains) {
        for (final MapEntry<String, String> entry in saudiCookies.entries) {
          await cm.setCookie(
            url: origin,
            domain: '.shein.com',
            path: '/',
            name: entry.key,
            value: entry.value,
            isSecure: true,
          );
        }
      }
    } catch (_) {}
  }

  /// يحفّز نقل القطع من صفحة السلة المشتركة إلى سلة السعودية وتشغيل `ysExtractLiveCart()`.
  static Future<String> triggerTransferAndExtract(
    InAppWebViewController controller,
  ) async {
    try {
      final Object? raw = await controller.evaluateJavascript(
        source: '''(function(){
          if (typeof window.ysTransferSharedCartAndExtract === 'function') {
            return window.ysTransferSharedCartAndExtract();
          }
          if (typeof window.ysExtractLiveCart === 'function') {
            window.ysExtractLiveCart();
            return 'EXTRACTED_DIRECT';
          }
          return 'BRIDGE_NOT_READY';
        })();''',
      );
      return '${raw ?? ''}'.trim();
    } catch (_) {
      return 'ERROR';
    }
  }

  /// يستورد الحمولة الحية الصادرة من `ysExtractLiveCart()` مباشرة إلى سلة يمن سيلو (تحديث أو إضافة بدون تكرار)
  /// مع حفظ نسخة V3.1 في Hive وتوسيم القطع كمؤكدة بالسعر الحي (`app_live`) وحالة الكوبون.
  static Future<({int importedCount, double totalSar})>
      importLiveCartPayloadToAppCart(
    Map<String, dynamic> payload,
  ) async {
    try {
      final box = await Hive.openBox<dynamic>('ys_v3_config');
      await box.put('last_live_cart', payload);
    } catch (_) {}

    final List<dynamic> rawItems =
        (payload['items'] as List?) ?? const <dynamic>[];
    if (rawItems.isEmpty) {
      return (importedCount: 0, totalSar: 0.0);
    }

    final List<SheinDraft> drafts = <SheinDraft>[];
    double totalSar = 0.0;
    final String pageUrl = '${payload['url'] ?? saudiCartUrl}'.trim();

    for (int i = 0; i < rawItems.length; i++) {
      final dynamic raw = rawItems[i];
      if (raw is! Map) continue;
      final Map<String, dynamic> m = Map<String, dynamic>.from(raw);
      final String title = '${m['title'] ?? ''}'.trim();
      final double price = (m['cartPriceSar'] as num?)?.toDouble() ??
          double.tryParse('${m['cartPriceSar'] ?? 0}') ??
          0.0;
      if (title.isEmpty || price <= 0) continue;

      final int qty =
          ((m['qty'] as num?)?.toInt() ?? int.tryParse('${m['qty'] ?? 1}') ?? 1)
              .clamp(1, 99);
      String goodsId =
          '${m['goodsId'] ?? ''}'.replaceAll(RegExp(r'\D'), '').trim();
      final String sku = '${m['sku'] ?? ''}'.trim();
      if (goodsId.isEmpty) {
        goodsId = sku.replaceAll(RegExp(r'\D'), '').trim();
      }
      if (goodsId.length < 5) {
        goodsId = '${990000000 + ((title.hashCode.abs() % 89999999) + i)}';
      }

      final String productUrlRaw = '${m['productUrl'] ?? ''}'.trim();
      final String productUrl = productUrlRaw.startsWith('http')
          ? normalizeToSaudiStoreUrl(productUrlRaw)
          : '$saudiOrigin/pdsearch/$goodsId/';
      final String imageUrl = '${m['imageUrl'] ?? ''}'.trim();
      final String color = '${m['color'] ?? ''}'.trim();
      final String size = '${m['size'] ?? ''}'.trim();
      final bool isCouponEligible = m['isCouponEligible'] != false;
      final double retailPrice =
          (m['retailPriceSar'] as num?)?.toDouble() ?? 0.0;

      totalSar += price * qty;
      drafts.add(
        SheinDraft(
          goodsId: goodsId,
          productUrl: productUrl,
          title: title.length > 280 ? title.substring(0, 280) : title,
          imageUrl: imageUrl,
          sourcePrice: price,
          retailPriceSar: retailPrice > price ? retailPrice : 0.0,
          sourceCurrency: 'SAR',
          quantity: qty,
          color: color,
          size: size,
          options: <String, String>{
            '_priceSource': 'app_live',
            '_isCouponEligible': isCouponEligible ? 'true' : 'false',
            if (pageUrl.isNotEmpty) '_saudiSourceUrl': saudiOrigin,
          },
          sourceStore: 'SHEIN',
          sku: sku.isNotEmpty ? sku : 'SH-$goodsId',
          variantId: '',
          source: 'saudi-live-cart',
          clientTs: DateTime.now().toUtc(),
        ),
      );
    }

    if (drafts.isEmpty) {
      return (importedCount: 0, totalSar: 0.0);
    }

    final SelooCartService service = SelooCartService();
    final List<CartItem> currentItems = service.loadItems();
    final double defaultRate = Get.isRegistered<SettingsService>()
        ? Get.find<SettingsService>().settings.value.rateNorth
        : const AppSettings().rateNorth;

    int upserted = 0;
    for (int idx = 0; idx < drafts.length; idx++) {
      final SheinDraft draft = drafts[idx];
      final int existingIndex = currentItems.indexWhere(
        (CartItem item) =>
            item.goodsId == draft.goodsId &&
            (draft.color.isEmpty ||
                item.color.trim() == draft.color.trim() ||
                item.color.trim().isEmpty) &&
            (draft.size.isEmpty ||
                item.size.trim() == draft.size.trim() ||
                item.size.trim().isEmpty),
      );
      if (existingIndex != -1) {
        final CartItem old = currentItems[existingIndex];
        final Map<String, String> mergedOpts =
            Map<String, String>.from(old.options)..addAll(draft.options);
        currentItems[existingIndex] = old.copyWith(
          title: draft.title.isNotEmpty ? draft.title : old.title,
          imageUrl: old.imageUrl.trim().isEmpty && draft.imageUrl.isNotEmpty
              ? draft.imageUrl
              : old.imageUrl,
          sourceUrl: draft.productUrl.isNotEmpty ? draft.productUrl : old.sourceUrl,
          sourcePrice: draft.sourcePrice,
          retailPriceSar: draft.retailPriceSar > draft.sourcePrice
              ? draft.retailPriceSar
              : old.retailPriceSar,
          quantity: draft.quantity,
          color: draft.color.isNotEmpty ? draft.color : old.color,
          size: draft.size.isNotEmpty ? draft.size : old.size,
          options: mergedOpts,
          sku: draft.sku.isNotEmpty ? draft.sku : old.sku,
        );
        upserted++;
      } else if (currentItems.length < SelooConfig.maxLinesPerCart) {
        final String lineId =
            'ln_live_${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}_$idx';
        currentItems.add(
          CartItem(
            lineId: lineId,
            goodsId: draft.goodsId,
            title: draft.title,
            imageUrl: draft.imageUrl,
            sourceUrl: draft.productUrl,
            sourcePrice: draft.sourcePrice,
            retailPriceSar: draft.retailPriceSar,
            sourceCurrency: 'SAR',
            exchangeRate: defaultRate,
            nonRefundable: SelooRefundPolicy.detectNonRefundable(draft.title),
            nonRefundableReason: SelooRefundPolicy.reasonFor(draft.title),
            quantity: draft.quantity,
            color: draft.color,
            size: draft.size,
            options: draft.options,
            sourceStore: 'SHEIN',
            deliveryLocal: 0.0,
            sku: draft.sku,
            variantId: '',
          ),
        );
        upserted++;
      }
    }

    await service.saveItems(currentItems);
    try {
      GetStorage().write('seloo_last_price_source', 'app_live');
      GetStorage().write(
        'seloo_last_live_total_sar',
        double.parse(totalSar.toStringAsFixed(2)),
      );
      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
        await Get.find<CartCounter>().refreshQuote();
      }
    } catch (_) {}

    return (
      importedCount: upserted,
      totalSar: double.parse(totalSar.toStringAsFixed(2)),
    );
  }
}
