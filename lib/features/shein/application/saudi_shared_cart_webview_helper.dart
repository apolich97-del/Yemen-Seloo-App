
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
/// عبر متصفح شي إن داخل التطبيق مع اعتماد نطاقي السعودية (`ar.shein.com` و `m.shein.com/ar/`)
/// وضبط كوكيز `currency=SAR` و `country=SA` مرة واحدة قبل التحميل، ثم تشغيل الجسر الحي `ysExtractLiveCart()`.
class SaudiSharedCartWebViewHelper {
  SaudiSharedCartWebViewHelper._();

  static const String saudiOrigin = 'https://m.shein.com/ar/';
  static const String saudiCartUrl = 'https://m.shein.com/ar/cart';
  static const String saudiDesktopOrigin = 'https://ar.shein.com';
  static const Map<String, String> saudiHeaders = <String, String>{
    'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.7',
  };

  static bool _cookiesInitializedOnce = false;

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
    if (lower.contains('onelink.shein.com') ||
        lower.contains('shein.onelink.me') ||
        lower.contains('sharejump/appjump')) return true;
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

  /// يفك روابط `intent://` (بما فيها `S.browser_fallback_url`) و `sheinlink://` ويحولها لمتجر السعودية.
  static String? parseIntentOrSheinLink(String rawUrl) {
    return SheinLinkResolver.parseIntentOrSheinLink(rawUrl);
  }

  /// يتحقق من أن الرابط يتبع متجر السعودية الرسمي (`ar.shein.com` أو `m.shein.com/ar/`).
  static bool isSaudiStoreUrl(String rawUrl) {
    return SheinLinkResolver.isSaudiUrl(rawUrl);
  }

  /// يطبع الرابط نحو متجر السعودية مع الحفاظ على المسار (`ar.shein.com` أو `m.shein.com/ar/`) دون الرجوع للرئيسية.
  static String normalizeToSaudiStoreUrl(String rawUrl) {
    return SheinLinkResolver.normalizeToSaudiUrl(rawUrl);
  }

  /// يطبع الرابط نحو متجر الجوال السعودي (`m.shein.com/ar/`) مع الحفاظ على `group_id` و `shc` والمسار الحالي.
  static String normalizeToMobileSaudiStoreUrl(String rawUrl) {
    return SheinLinkResolver.normalizeToSaudiUrl(rawUrl, preferMobile: true);
  }

  /// يضبط كوكيز `currency=SAR` و `country=SA` مرة واحدة قبل التحميل عبر `CookieManager`
  /// (دون حقن `site_uid=andsa` حتى لا تحدث حلقة شاشة بيضاء).
  static Future<void> enforceSaudiSessionCookies({bool force = false}) async {
    if (_cookiesInitializedOnce && !force) return;
    _cookiesInitializedOnce = true;
    try {
      final CookieManager cm = CookieManager.instance();
      const Map<String, String> saudiCookies = <String, String>{
        'currency': 'SAR',
        'cookie_currency': 'SAR',
        'app_currency': 'SAR',
        'country': 'SA',
        'cookie_country': 'SA',
        'localcountry': 'SA',
        'local_country': 'SA',
        'countryId': '187',
        'language': 'ar',
        'LocalSite': 'ar',
      };
      final List<({WebUri url, String domain})> targets =
          <({WebUri url, String domain})>[
        (url: WebUri('https://m.shein.com'), domain: '.shein.com'),
        (url: WebUri('https://m.shein.com'), domain: '.m.shein.com'),
        (url: WebUri('https://ar.shein.com'), domain: '.shein.com'),
        (url: WebUri('https://ar.shein.com'), domain: '.ar.shein.com'),
        (url: WebUri('https://www.shein.com'), domain: '.shein.com'),
      ];
      for (final target in targets) {
        for (final MapEntry<String, String> entry in saudiCookies.entries) {
          await cm.setCookie(
            url: target.url,
            domain: target.domain,
            path: '/',
            name: entry.key,
            value: entry.value,
            isSecure: true,
          );
        }
      }
    } catch (_) {}
  }

  /// إذا فتح شي إن فعلياً بعملة غير `SAR` (مثل BHD أو USD)، يحدّث الكوكيز والرابط بصمت
  /// على نفس المسار الحالي تماماً دون الرجوع للصفحة الرئيسية `/`.
  static Future<void> forceSaudiCurrencyOnCurrentPath(
    InAppWebViewController controller,
    String currentUrl,
  ) async {
    await enforceSaudiSessionCookies(force: true);
    try {
      await controller.evaluateJavascript(
        source:
            'if (typeof window.ysForceSaudiCurrencyCookies === "function") { window.ysForceSaudiCurrencyCookies(); }',
      );
    } catch (_) {}
    final String samePathSaudi =
        SheinLinkResolver.forceCurrencySarOnSamePath(currentUrl);
    if (samePathSaudi.isNotEmpty && samePathSaudi != currentUrl) {
      await controller.loadUrl(
        urlRequest: URLRequest(
          url: WebUri(samePathSaudi),
          headers: saudiHeaders,
        ),
      );
    }
  }

  /// يمرّر قائمة القطع المستخرجة من الوسيط (`goodsId`, `sku`, `color`, `size`, `qty`)
  /// إلى سياق WebView المفتوح على `m.shein.com/ar/` لمزامنة الأسعار السعودية الحية وحالة الكوبون.
  static Future<String> syncProxyItemsInOpenWebView(
    InAppWebViewController controller,
    List<Map<String, dynamic>> items,
  ) async {
    if (items.isEmpty) return 'EMPTY';
    try {
      final CallAsyncJavaScriptResult? asyncRes =
          await controller.callAsyncJavaScript(
        functionBody: '''
          if (typeof window.ysSyncProxyItemsInBrowser === 'function') {
            return await window.ysSyncProxyItemsInBrowser(items);
          }
          return 'BRIDGE_NOT_READY';
        ''',
        arguments: <String, dynamic>{'items': items},
      );
      if (asyncRes?.error != null && '${asyncRes?.error}'.isNotEmpty) {
        return 'ERROR:${asyncRes?.error}';
      }
      final String val = '${asyncRes?.value ?? ''}'.trim();
      return val.isEmpty ? 'EMPTY' : val;
    } catch (_) {
      return 'ERROR';
    }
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
  static bool isSaudiCountryLabel(String raw) {
    final String s = raw.trim().toLowerCase();
    if (s.isEmpty) return true;
    return s == 'sa' ||
        s == 'ksa' ||
        s.contains('السعودية') ||
        s.contains('saudi');
  }

  static Future<({int importedCount, double totalSar})>
      importLiveCartPayloadToAppCart(
    Map<String, dynamic> payload,
  ) async {
    final String detectedCur =
        '${payload['detectedCurrency'] ?? ''}'.trim().toUpperCase();
    final String detectedCountry = '${payload['detectedCountry'] ?? ''}'.trim();
    if (payload['saudiStore'] == false ||
        (detectedCur.isNotEmpty && detectedCur != 'SAR') ||
        !isSaudiCountryLabel(detectedCountry)) {
      return (importedCount: 0, totalSar: 0.0);
    }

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
    final Set<String> seenDraftKeys = <String>{};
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
          : 'https://m.shein.com/ar/pdsearch/$goodsId/';
      final String imageUrl = '${m['imageUrl'] ?? ''}'.trim();
      final String color = '${m['color'] ?? ''}'.trim();
      final String size = '${m['size'] ?? ''}'.trim();
      final bool isCouponEligible = m['isCouponEligible'] != false;
      final double retailPrice =
          (m['retailPriceSar'] as num?)?.toDouble() ?? 0.0;

      final String variantSig = (sku.isNotEmpty && sku != goodsId && !sku.startsWith('YS-'))
          ? sku
          : '${color.toLowerCase()}|${size.toLowerCase()}';
      final String draftKey = '$goodsId|$variantSig';
      if (!seenDraftKeys.add(draftKey)) continue;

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
      int existingIndex = currentItems.indexWhere(
        (CartItem item) =>
            item.goodsId == draft.goodsId &&
            (draft.color.isEmpty ||
                item.color.trim() == draft.color.trim() ||
                item.color.trim().isEmpty) &&
            (draft.size.isEmpty ||
                item.size.trim() == draft.size.trim() ||
                item.size.trim().isEmpty),
      );
      if (existingIndex == -1 &&
          draft.sku.isNotEmpty &&
          !draft.sku.startsWith('SH-') &&
          !draft.sku.startsWith('YS-')) {
        existingIndex = currentItems.indexWhere(
          (CartItem item) =>
              item.goodsId == draft.goodsId &&
              item.sku.trim() == draft.sku.trim(),
        );
      }
      if (existingIndex == -1 &&
          drafts.where((SheinDraft d) => d.goodsId == draft.goodsId).length == 1 &&
          currentItems.where((CartItem c) => c.goodsId == draft.goodsId).length == 1) {
        existingIndex = currentItems.indexWhere(
          (CartItem item) => item.goodsId == draft.goodsId,
        );
      }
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
