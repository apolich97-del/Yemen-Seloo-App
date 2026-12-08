import 'dart:async';
import 'dart:collection';
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/services/refund_policy.dart';
import '../../cart/application/cart_counter.dart';
import '../../catalog/data/catalog_models.dart';
import '../../catalog/presentation/catalog_studio_tab.dart';
import '../../home/presentation/main_tab_controller.dart';
import '../application/saudi_shared_cart_webview_helper.dart';
import '../application/shein_cart_importer.dart';
import '../data/shein_link_resolver.dart';
import 'saudi_shared_cart_banner.dart';
import 'app_price_match_screen.dart';
import '../data/shein_product_scraper.dart';
import '../domain/shein_draft.dart';
import 'shein_bridge_controller.dart';
import '../../v3/services/public_tracking_service.dart';

class SheinWebScreen extends StatefulWidget {
  const SheinWebScreen({super.key});

  @override
  State<SheinWebScreen> createState() => _SheinWebScreenState();
}

class _SheinWebScreenState extends State<SheinWebScreen> {
  // ignore: unused_field
  final CartCounter _cartCounter = Get.find<CartCounter>();
  final SheinBridgeController _bridgeController = SheinBridgeController();

  InAppWebViewController? _webViewController;
  String? _shareCartUrl;
  String? _editUrl;
  String? _editingLineId;
  double _progress = 0;
  bool _isLoading = true;
  bool _resolvingLink = false;
  bool _isCurrentPageSaudi = true;
  String _currentShortUrl = '';
  String _detectedCountry = '';
  String _detectedCurrency = '';
  String? _rawIncomingUrl;
  String? _resolvedGroupId;
  String? _resolvedShc;
  String? _resolveError;
  bool _proxyFallbackBusy = false;
  Timer? _oneLinkCutoffTimer;
  String? _lastRedirectedSaudiUrl;
  bool _cookiesReady = false;
  String? _pendingUrlToLoad;
  List<Map<String, dynamic>>? _pendingSeedItemsToSync;
  String? _liveExtractedForUrl;
  bool _openingMandatoryPriceMatch = false;
  final Set<String> _autoTransferredShareUrls = <String>{};
  final Set<String> _autoExtractedBagUrls = <String>{};
  final Set<String> _silentSarFixedPaths = <String>{};
  int _silentSarFixCount = 0;
  bool _autoCountrySwitchTried = false;
  bool _marketerMode = false;
  bool _autoSaudiLiveCart = false;
  bool _transferringSharedCart = false;

  // ⭐ متغيرات التحكم في الزحف
  bool _isCrawling = false;
  int _currentCrawlIndex = 0;
  int _totalCrawlItems = 0;
  int _addedCount = 0;

  // ⭐ طابور تجهيز قسم التقسيم داخل متصفح شي إن (الطريقة الثانية)
  List<Map<String, dynamic>> _queueItems = <Map<String, dynamic>>[];
  int _queueIndex = 0;
  String _queueLabel = '';
  String _queueCouponCode = '';
  String _queueCouponLabel = '';
  String _queueCouponChannel = '';

  Future<void> _tryApplyQueueCoupon([String? overrideCode]) async {
    final code = (overrideCode ?? _queueCouponCode).trim();
    if (code.isEmpty) return;
    await Clipboard.setData(ClipboardData(text: code));
    try {
      final safeCode = jsonEncode(code);
      final res = await _webViewController?.evaluateJavascript(source: '''
        (function(){
          var code = $safeCode;
          if (typeof window.ysInjectCouponCode === 'function') {
            var r0 = window.ysInjectCouponCode(code);
            if (r0 && r0 !== 'COPIED_ONLY') return r0;
          }
          if (typeof window.__selooApplyCoupon === 'function') {
            var r = window.__selooApplyCoupon(code);
            if (r && r !== 'COPIED_ONLY') return r;
          }
          var inputs = Array.from(document.querySelectorAll('input[type="text"], input:not([type])'));
          var target = inputs.find(function(el){
            var s = ((el.placeholder||'') + ' ' + (el.name||'') + ' ' + (el.id||'') + ' ' + (el.className||'')).toLowerCase();
            return s.indexOf('coupon') !== -1 || s.indexOf('promo') !== -1 || s.indexOf('voucher') !== -1 ||
                   s.indexOf('كوبون') !== -1 || s.indexOf('خصم') !== -1 || s.indexOf('قسيم') !== -1 || s.indexOf('رمز') !== -1;
          });
          if (!target) return 'COPIED_ONLY';
          var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(target, code);
          target.dispatchEvent(new Event('input', { bubbles: true }));
          target.dispatchEvent(new Event('change', { bubbles: true }));
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.focus();
          return 'FILLED';
        })();
      ''');
      final resStr = '$res';
      if (resStr.contains('APPLIED_AND_CLICKED')) {
        Get.snackbar(
          'تم حقن وتطبيق الكوبون ✓',
          'أُدخل الكود $code وتم الضغط على تطبيق في صفحة شي إن تلقائياً',
        );
        return;
      }
      if (resStr.contains('FILLED')) {
        Get.snackbar(
          'تم تعبئة الكوبون ✓',
          'وُضع الكود $code في خانة الكوبون بالصفحة (اضغط تطبيق في شي إن)',
        );
        return;
      }
    } catch (_) {}
    Get.snackbar(
      'تم نسخ الكوبون: $code ✓',
      _queueCouponChannel == 'app'
          ? 'ملاحظة: هذا كوبون تطبيق شي إن — الصقه في سلة التطبيق أو صفحة الدفع'
          : 'افتح السلة / صفحة الدفع والصق الكود مباشرة',
    );
  }

  Future<void> _openQuickCouponInjectDialog() async {
    final ctrl = TextEditingController(text: _queueCouponCode);
    await showDialog<void>(
      context: context,
      builder: (dctx) => AlertDialog(
        title: const Text(
          '🎟️ حقن كوبون خصم في سلة شي إن',
          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900),
        ),
        content: TextField(
          controller: ctrl,
          textCapitalization: TextCapitalization.characters,
          decoration: const InputDecoration(
            labelText: 'كود الكوبون',
            hintText: 'مثال: YEMEN25 أو VIP20',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dctx).pop(),
            child: const Text('إلغاء'),
          ),
          ElevatedButton.icon(
            icon: const Icon(Icons.bolt, size: 17),
            label: const Text('حقن وتطبيق الآن'),
            onPressed: () async {
              final c = ctrl.text.trim();
              if (c.isEmpty) return;
              Navigator.of(dctx).pop();
              await _tryApplyQueueCoupon(c);
            },
          ),
        ],
      ),
    );
  }

  Future<void> _inspectCartCouponExclusions() async {
    try {
      final raw = await _webViewController?.evaluateJavascript(
        source: 'window.__selooInspectCouponCart ? window.__selooInspectCouponCart() : "{}";',
      );
      final str = raw is String ? raw : jsonEncode(raw ?? {});
      final decoded = jsonDecode(str);
      final map = decoded is Map ? Map<String, dynamic>.from(decoded) : <String, dynamic>{};
      final shortfall = (map['shortfallText'] ?? '').toString().trim();
      final promoLines = ((map['promoLines'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList();
      final excluded = ((map['excludedTitles'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList();
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        builder: (sctx) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '🧪 فحص شروط وتطبيق الكوبون على السلة الحالية',
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900),
                  ),
                  const SizedBox(height: 8),
                  if (shortfall.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFF59E0B)),
                      ),
                      child: Text(
                        '⚠️ تنبيه شي إن المرصود: $shortfall\nالسبب غالباً وجود قطع Marketplace أو ترويجية/صفقة لا تُحسب ضمن الحد الأدنى.',
                        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                      ),
                    )
                  else
                    const Text(
                      'افتح صفحة السلة أو الدفع في شي إن ثم اضغط فحص لقراءة العجز أو القطع المستثناة إن وجدت.',
                      style: TextStyle(fontSize: 11.5),
                    ),
                  if (excluded.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Text(
                      '🚫 قطع مرشحة للاستثناء (${excluded.length}):',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 4),
                    ...excluded.map((t) => Padding(
                          padding: const EdgeInsets.only(bottom: 3),
                          child: Text('• $t', style: const TextStyle(fontSize: 11)),
                        )),
                  ],
                  if (promoLines.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    const Text(
                      '📋 نصوص العروض والكوبون المرصودة:',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 4),
                    ...promoLines.map((l) => Padding(
                          padding: const EdgeInsets.only(bottom: 3),
                          child: Text('• $l', style: const TextStyle(fontSize: 10.5)),
                        )),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    } catch (_) {
      Get.snackbar('تنبيه', 'افتح صفحة السلة في شي إن أولاً ثم أعد المحاولة');
    }
  }

  /// يحوّل أي رابط وارد (نص مشاركة كامل أو sheinlink:// أو onelink) إلى رابط نظيف صالح
  static String? _shareUrlFrom(Object? raw) {
    final String s = (raw ?? '').toString().trim();
    if (s.isEmpty) return null;

    final String lower = s.toLowerCase();
    if (lower.contains('intent://') || lower.contains('sheinlink://')) {
      final RegExpMatch? deepMatch =
          RegExp(r'(?:intent|sheinlink)://[^\s<>"]+', caseSensitive: false)
              .firstMatch(s);
      final String deepCand = deepMatch?.group(0) ?? s;
      final String? parsedDeep =
          SaudiSharedCartWebViewHelper.parseIntentOrSheinLink(deepCand);
      if (parsedDeep != null) return parsedDeep;
    }

    final String? httpUrl = SheinLinkResolver.extractFirstUrl(s);
    if (httpUrl != null) return httpUrl;

    if (lower.contains('sheinlink') ||
        lower.contains('group_id') ||
        lower.contains('groupid')) {
      final RegExpMatch? dataMatch = RegExp(r'data=([^&\s]+)').firstMatch(s);
      if (dataMatch != null) {
        try {
          final String decoded = Uri.decodeComponent(dataMatch.group(1)!);
          final Object? obj = jsonDecode(decoded);
          if (obj is Map && (obj['group_id'] != null || obj['groupId'] != null)) {
            final String gidVal = '${obj['group_id'] ?? obj['groupId']}'.trim();
            final Object? shc = obj['shc'];
            if (gidVal.isNotEmpty) {
              return SheinLinkResolver.mobileLandingUrl(
                gidVal,
                shc: shc?.toString(),
              );
            }
          }
        } catch (_) {}
      }

      final String? gid = SheinLinkResolver.groupIdIn(s);
      if (gid != null) {
        return SheinLinkResolver.mobileLandingUrl(gid, shc: SheinLinkResolver.shcIn(s));
      }
    }

    return null;
  }

  static bool _isJumpHostUrl(String urlStr) {
    final String lower = urlStr.toLowerCase();
    return lower.contains('onelink.shein.com') ||
        lower.contains('shein.onelink.me') ||
        lower.contains('api-shein.shein.com/h5/sharejump');
  }


  /// خطّاف يُحقن قبل تحميل الصفحة: يسجّل استجابات السلة من SHEIN نفسها،
  /// لأن بيانات السلة لا تكون دائماً في الصفحة ولا في بطاقات ثابتة.
  /// روابط استجابات قد تحمل بيانات السلة
  final List<String> _netUrls = <String>[];

  /// صفحة 404 من SHEIN: نجرّب مسار البحث بالمعرّف مرة واحدة فقط
  bool _recovered404 = false;
  static final RegExp _netUrlRe = RegExp(
    r'cart|share|group|order|bff-api|goods|product',
    caseSensitive: false,
  );

  static const String _apiHook = r"""
(function () {
  if (window.__selooHooked) return;
  window.__selooHooked = true;
  window.__selooApi = [];
  window.__selooApiEntries = [];
  function keep(u, t) {
    try {
      if (!t || typeof t !== 'string') return;
      if (t.length > 5000000) return;
      var uu = String(u || '');
      var isShareLanding = /cart\/share\/landing|order\/cart\/share/i.test(uu);
      var looksCart = /cart|share|group|order|bff-api|product|goods/i.test(uu);
      var hasGoods = t.indexOf('goods_id') !== -1 || t.indexOf('goodsId') !== -1 || t.indexOf('goods_sn') !== -1 || t.indexOf('goodsSn') !== -1;
      if (!isShareLanding && (!looksCart || !hasGoods)) return;
      window.__selooApi.push(t);
      if (window.__selooApi.length > 24) window.__selooApi.shift();
      window.__selooApiEntries.push({ url: uu, text: t });
      if (window.__selooApiEntries.length > 24) window.__selooApiEntries.shift();
      try {
        window.__selooUrls = window.__selooUrls || [];
        var uu = String(u);
        if (uu && window.__selooUrls.indexOf(uu) === -1) {
          window.__selooUrls.push(uu);
          if (window.__selooUrls.length > 12) window.__selooUrls.shift();
        }
      } catch (e) {}
    } catch (e) {}
  }
  var of = window.fetch;
  if (of) {
    window.fetch = function () {
      var a = arguments[0];
      var u = (a && a.url) ? a.url : String(a || '');
      return of.apply(this, arguments).then(function (r) {
        try {
          if (r && r.clone) { r.clone().text().then(function (t) { keep(u, t); }).catch(function () {}); }
        } catch (e) {}
        return r;
      });
    };
  }
  var oo = XMLHttpRequest.prototype.open;
  var os = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) {
    this.__selooUrl = u;
    return oo.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    var x = this;
    try {
      x.addEventListener('load', function () { keep(x.__selooUrl || '', x.responseText); });
    } catch (e) {}
    return os.apply(this, arguments);
  };
})();
""";

  /// يكشف صفحة "لا يمكننا العثور على الصفحة" أو Whitelabel Error Page وينتقل للرابط الصحيح.
  Future<void> _recoverFrom404(
    InAppWebViewController controller,
    WebUri? url,
  ) async {
    if (_recovered404) return;
    try {
      final Object? isMissing = await controller.evaluateJavascript(source: '''
(function () {
  try {
    var t = (document.body && document.body.innerText) || '';
    return t.indexOf('لا يمكننا العثور على الصفحة') > -1 ||
           t.indexOf('Whitelabel Error Page') > -1 ||
           t.indexOf('No explicit mapping') > -1 ||
           /Oops/i.test(t) ||
           /status=404/i.test(t);
  } catch (e) { return false; }
})();
''');
      if (isMissing != true) return;

      final String source = '${url ?? ''} ${_shareCartUrl ?? ''} ${_editUrl ?? ''} $_initialUrl';
      final String? gid = SheinLinkResolver.groupIdIn(source);
      if (gid != null) {
        _recovered404 = true;
        await controller.loadUrl(
          urlRequest: URLRequest(
            url: WebUri(SheinLinkResolver.mobileLandingUrl(gid, shc: SheinLinkResolver.shcIn(source))),
          ),
        );
        return;
      }

      if (source.contains('onelink.shein.com')) {
        final String? resolved = await SheinLinkResolver.resolve(source, timeout: const Duration(seconds: 18));
        if (resolved != null) {
          _recovered404 = true;
          await controller.loadUrl(urlRequest: URLRequest(url: WebUri(resolved)));
          return;
        }
      }

      final RegExpMatch? m = RegExp(
        r'-p-(\d{6,})|goods_id=(\d{6,})|pdsearch/(\d{6,})',
      ).firstMatch(source);
      final String id = m?.group(1) ?? m?.group(2) ?? m?.group(3) ?? '';
      if (id.isEmpty) return;

      _recovered404 = true;
      await controller.loadUrl(
        urlRequest: URLRequest(
          url: WebUri('https://m.shein.com/ar/pdsearch/$id/'),
        ),
      );
    } catch (_) {}
  }

  @override
  void dispose() {
    _oneLinkCutoffTimer?.cancel();
    super.dispose();
  }

  String _formatShortUrl(String rawUrl) {
    final String trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return '';
    final Uri? uri = Uri.tryParse(trimmed);
    if (uri == null || uri.host.isEmpty) {
      return trimmed.length > 42 ? '${trimmed.substring(0, 42)}…' : trimmed;
    }
    final String path = (uri.path.isEmpty || uri.path == '/') ? '/' : uri.path;
    final String combined = '${uri.host}$path';
    return combined.length > 42 ? '${combined.substring(0, 42)}…' : combined;
  }

  String get _detectedRegionLabel {
    final List<String> parts = <String>[
      if (_detectedCountry.trim().isNotEmpty) _detectedCountry.trim(),
      if (_detectedCurrency.trim().isNotEmpty) _detectedCurrency.trim(),
    ];
    return parts.join(' · ');
  }

  void _cancelOneLinkCutoff() {
    _oneLinkCutoffTimer?.cancel();
    _oneLinkCutoffTimer = null;
  }

  static bool _isOfficialSaudiUrl(String urlStr) {
    return SaudiSharedCartWebViewHelper.isSaudiStoreUrl(urlStr);
  }

  static bool _isCartOrShareUrl(String urlStr) {
    final String lower = urlStr.toLowerCase();
    return lower.contains('/cart') ||
        lower.contains('group_id=') ||
        lower.contains('shc=');
  }

  static bool _isProductOrSearchUrl(String urlStr) {
    final String lower = urlStr.toLowerCase();
    return lower.contains('-p-') ||
        lower.contains('pdsearch/') ||
        lower.contains('product-item') ||
        lower.contains('/search') ||
        lower.contains('/category');
  }

  void _armOneLinkCutoffTimer(InAppWebViewController controller) {
    _cancelOneLinkCutoff();
    _oneLinkCutoffTimer = Timer(const Duration(seconds: 15), () async {
      if (!mounted) return;
      String cur = '';
      try {
        cur = (await controller.getUrl())?.toString() ?? '';
      } catch (_) {}
      final bool stillOnOneLink = cur.isEmpty || _isJumpHostUrl(cur);
      if (!stillOnOneLink) {
        if (mounted && _resolvingLink) {
          setState(() => _resolvingLink = false);
        }
        return;
      }
      if (mounted) {
        setState(() {
          _resolvingLink = false;
          _isLoading = false;
        });
      }
      final String raw = (_rawIncomingUrl ?? _shareCartUrl ?? '').trim();
      if (raw.isNotEmpty && !_proxyFallbackBusy) {
        await _syncViaProxyAndWebView(raw, silentIfEmpty: false);
      } else if (mounted) {
        setState(() {
          _resolveError =
              'تعذر تحويل رابط شي إن خلال 15 ثانية — يمكنك الاستيراد عبر الوسيط';
        });
      }
    });
  }

  void _updateRegionFromUrlFallback(String urlStr) {
    final Uri? uri = Uri.tryParse(urlStr);
    final String host = uri?.host.toLowerCase() ?? '';
    final String path = uri?.path.toLowerCase() ?? '';
    final String lower = urlStr.toLowerCase();
    if (host.isEmpty || host.contains('onelink.shein.com')) return;

    final String qpCur =
        (uri?.queryParameters['currency'] ?? '').trim().toUpperCase();
    String country = _detectedCountry;
    String currency = qpCur.isNotEmpty ? qpCur : _detectedCurrency;
    bool saudi = _isCurrentPageSaudi;

    if (host.startsWith('bh.') || lower.contains('/bh/')) {
      saudi = false;
      country = 'Bahrain';
      currency = 'BHD';
    } else if (host.startsWith('us.') || lower.contains('/en-us/')) {
      saudi = false;
      country = 'United States';
      currency = 'USD';
    } else if (host.startsWith('ae.') || lower.contains('/ae/')) {
      saudi = false;
      country = 'UAE';
      currency = 'AED';
    } else if (host.startsWith('kw.') || lower.contains('/kw/')) {
      saudi = false;
      country = 'Kuwait';
      currency = 'KWD';
    } else if (host.startsWith('om.') || lower.contains('/om/')) {
      saudi = false;
      country = 'Oman';
      currency = 'OMR';
    } else if (host.startsWith('qa.') || lower.contains('/qa/')) {
      saudi = false;
      country = 'Qatar';
      currency = 'QAR';
    } else if (qpCur.isNotEmpty && qpCur != 'SAR') {
      saudi = false;
      currency = qpCur;
    } else if (host.contains('ar.shein.com') ||
        host.contains('sa.shein.com') ||
        ((host == 'm.shein.com' ||
                host.endsWith('.m.shein.com') ||
                host == 'www.shein.com') &&
            (path == '/ar' || path.startsWith('/ar/')))) {
      if (currency.isEmpty || currency == 'SAR') {
        saudi = true;
        if (country.isEmpty) country = 'السعودية';
        if (currency.isEmpty) currency = 'SAR';
      }
    } else if (host.endsWith('shein.com')) {
      saudi = currency == 'SAR' ||
          (currency.isEmpty && (country == 'السعودية' || country == 'SA'));
    }

    if (mounted) {
      setState(() {
        _currentShortUrl = _formatShortUrl(urlStr);
        _isCurrentPageSaudi = saudi;
        _detectedCountry = country;
        _detectedCurrency = currency;
      });
    }
  }

  Future<void> _detectStoreRegionInPage(InAppWebViewController controller) async {
    try {
      final Object? raw = await controller.evaluateJavascript(
        source:
            'typeof window.ysDetectStoreRegion === "function" ? window.ysDetectStoreRegion() : null;',
      );
      if (!mounted || raw == null) return;
      final dynamic decoded = raw is String ? jsonDecode(raw) : raw;
      if (decoded is! Map) return;
      final Map<String, dynamic> m = Map<String, dynamic>.from(decoded);
      final String url = '${m['url'] ?? ''}'.trim();
      final String host = '${m['host'] ?? ''}'.trim().toLowerCase();
      if (host.contains('onelink.shein.com')) return;
      final String country = '${m['detectedCountry'] ?? ''}'.trim();
      final String currency = '${m['detectedCurrency'] ?? ''}'.trim().toUpperCase();
      final bool isBahrainOrForeignCountry = country.isNotEmpty &&
          !SaudiSharedCartWebViewHelper.isSaudiCountryLabel(country);
      final bool foreignCurrency =
          currency.isNotEmpty && currency != 'SAR';
      final bool isMobileArSar = url.toLowerCase().contains('m.shein.com/ar') &&
          (currency.isEmpty || currency == 'SAR') &&
          !isBahrainOrForeignCountry;
      final bool isSaudi = (m['isSaudi'] == true || isMobileArSar) &&
          !isBahrainOrForeignCountry &&
          !foreignCurrency;
      if (!mounted) return;
      setState(() {
        if (url.isNotEmpty) _currentShortUrl = _formatShortUrl(url);
        _isCurrentPageSaudi = isSaudi;
        _detectedCountry = country;
        _detectedCurrency = currency;
      });

      final bool onCartOrShare = _isCartOrShareUrl(url) ||
          _autoSaudiLiveCart ||
          _shareCartUrl != null;

      // تبديل صامت لمرة واحدة على نفس المسار فقط إذا اكتُشفت البحرين / BHD فعلياً (بدون طرد المستخدم للرئيسية)
      if ((isBahrainOrForeignCountry || foreignCurrency) &&
          url.isNotEmpty &&
          _silentSarFixCount < 1) {
        final String pathKey = Uri.tryParse(url)?.path ?? url;
        if (_silentSarFixedPaths.add(pathKey)) {
          _silentSarFixCount++;
          await SaudiSharedCartWebViewHelper.forceSaudiCurrencyOnCurrentPath(
            controller,
            url,
          );
          return;
        }
      }

      // في صفحات السلة المشتركة فقط: إن بقيت البحرين بعد الكوكيز نساعد باختيار السعودية من المحدد تلقائياً مرة واحدة
      if (isBahrainOrForeignCountry && onCartOrShare && !_autoCountrySwitchTried) {
        _autoCountrySwitchTried = true;
        await SaudiSharedCartWebViewHelper.enforceSaudiSessionCookies(force: true);
        try {
          await controller.evaluateJavascript(
            source:
                'if (typeof window.ysForceSaudiCurrencyCookies === "function") { window.ysForceSaudiCurrencyCookies(); } if (typeof window.ysOpenCountrySettings === "function") { window.ysOpenCountrySettings(); }',
          );
        } catch (_) {}
        Future<void>.delayed(const Duration(milliseconds: 2200), () async {
          if (mounted) await _detectStoreRegionInPage(controller);
        });
      }
    } catch (_) {}
  }

  Future<void> _openCountrySettingsInPage() async {
    final InAppWebViewController? c = _webViewController;
    if (c == null) return;
    await SaudiSharedCartWebViewHelper.enforceSaudiSessionCookies(force: true);
    try {
      final String curUrl = (await c.getUrl())?.toString() ?? '';
      if (curUrl.isNotEmpty && !_isJumpHostUrl(curUrl)) {
        final String samePathSaudi =
            SheinLinkResolver.forceCurrencySarOnSamePath(curUrl);
        if (samePathSaudi.isNotEmpty &&
            samePathSaudi != curUrl &&
            (!_isOfficialSaudiUrl(curUrl) ||
                (_detectedCurrency.trim().isNotEmpty &&
                    _detectedCurrency.trim().toUpperCase() != 'SAR'))) {
          await SaudiSharedCartWebViewHelper.forceSaudiCurrencyOnCurrentPath(
            c,
            curUrl,
          );
          return;
        }
      }
    } catch (_) {}
    try {
      final Object? raw = await c.evaluateJavascript(
        source:
            'typeof window.ysOpenCountrySettings === "function" ? window.ysOpenCountrySettings() : "FALLBACK";',
      );
      Future<void>.delayed(const Duration(milliseconds: 2200), () async {
        if (mounted) await _detectStoreRegionInPage(c);
      });
      final String res = '${raw ?? ''}'.trim();
      if (res == 'FALLBACK' || res.isEmpty) {
        Get.snackbar(
          'ضبط دولة المتجر على السعودية',
          'افتح قائمة شي إن (☰) أو أسفل الصفحة واختر البلد: السعودية والعملة: SAR',
          duration: const Duration(seconds: 4),
        );
      } else if (res == 'SCROLLED_FOOTER') {
        Get.snackbar(
          'اختر الدولة والعملة أسفل الصفحة',
          'اضغط على خيار البلد/العملة واختر السعودية (SAR)',
          duration: const Duration(seconds: 4),
        );
      }
    } catch (_) {
      Get.snackbar(
        'ضبط دولة المتجر على السعودية',
        'اختر السعودية والعملة SAR من إعدادات موقع شي إن داخل الصفحة',
        duration: const Duration(seconds: 4),
      );
    }
  }

  @override
  void initState() {
    super.initState();
    final dynamic args = Get.arguments;
    if (args is Map) {
      _shareCartUrl = _shareUrlFrom(args['shareCartUrl']);
      _autoSaudiLiveCart = args['autoSaudiLiveCart'] == true ||
          SaudiSharedCartWebViewHelper.isSheinSharedCartLink('${args['shareCartUrl'] ?? ''}');
      _editUrl = _shareUrlFrom(args['editUrl']);
      _editingLineId = args['editLineId'] as String?;
      if (args['marketerMode'] == true && _canPublishToCatalog) {
        _marketerMode = true;
      }
      if (args['queueItems'] is List) {
        _queueItems = (args['queueItems'] as List)
            .whereType<Map>()
            .map((m) => Map<String, dynamic>.from(m))
            .toList();
        _queueLabel = (args['queueLabel'] ?? '').toString();
        _queueCouponCode = (args['couponCode'] ?? '').toString().trim();
        _queueCouponLabel = (args['couponLabel'] ?? '').toString().trim();
        _queueCouponChannel = (args['couponChannel'] ?? '').toString().trim();
        if (_queueItems.isNotEmpty && _editUrl == null && _shareCartUrl == null) {
          final firstGid = (_queueItems.first['goodsId'] ?? '').toString().trim();
          final firstUrl = (_queueItems.first['productUrl'] ?? '').toString().trim();
          _editUrl = firstGid.isNotEmpty
              ? 'https://m.shein.com/ar/pdsearch/$firstGid/'
              : (firstUrl.isNotEmpty ? firstUrl : null);
        }
      }

      // أي حقل آخر قد يحمل رابط sheinlink أو نص مشاركة
      if (_shareCartUrl == null) {
        for (final Object? v in args.values) {
          if (v == null || v is bool || v is num || v is List) continue;
          final String raw = v.toString().trim();
          if (raw.isEmpty) continue;
          final String? cand = _shareUrlFrom(raw);
          if (cand != null) {
            _shareCartUrl = cand;
            break;
          }
        }
      }

      final String rawArgUrl = '${args['shareCartUrl'] ?? ''}'.trim();
      _rawIncomingUrl = _shareCartUrl ??
          SheinLinkResolver.extractFirstUrl(rawArgUrl) ??
          (rawArgUrl.isNotEmpty ? rawArgUrl : null);
    } else {
      _rawIncomingUrl = _shareCartUrl;
    }
    if (_shareCartUrl != null && _shareCartUrl!.isNotEmpty) {
      if (_needsResolution(_shareCartUrl)) {
        _resolvedShc = SheinLinkResolver.shcIn(_shareCartUrl!);
        _currentShortUrl = _formatShortUrl(SaudiSharedCartWebViewHelper.saudiOrigin);
        _resolveIncoming(_shareCartUrl!);
      } else {
        _shareCartUrl =
            SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(_shareCartUrl!);
        _resolvedGroupId = SheinLinkResolver.groupIdIn(_shareCartUrl!);
        _resolvedShc = SheinLinkResolver.shcIn(_shareCartUrl!);
        _currentShortUrl = _formatShortUrl(_shareCartUrl!);
        try {
          GetStorage().write('seloo_last_share_url', _shareCartUrl);
        } catch (_) {}
      }
    } else {
      _currentShortUrl = _formatShortUrl(_initialUrl);
    }
    _prepareCookiesBeforeLoad();
  }

  Future<void> _prepareCookiesBeforeLoad() async {
    try {
      await SaudiSharedCartWebViewHelper.enforceSaudiSessionCookies()
          .timeout(const Duration(milliseconds: 1200), onTimeout: () {});
    } catch (_) {}
    if (mounted) {
      setState(() => _cookiesReady = true);
    }
  }

  /// رابط onelink / sharejump أو أي رابط سلة بلا معرّف يحتاج قراءة ثم مزامنة ذكية
  static bool _needsResolution(String? url) {
    if (url == null || url.isEmpty) return false;
    if (_isJumpHostUrl(url)) return true;
    final String lower = url.toLowerCase();
    return SheinLinkResolver.groupIdIn(url) == null &&
        !lower.contains('-p-') &&
        !lower.contains('pdsearch/') &&
        (lower.contains('cart') || lower.contains('shc='));
  }

  Future<void> _resolveIncoming(String raw) async {
    _resolvingLink = true;
    _resolveError = null;
    _liveExtractedForUrl = null;
    bool handedOffToWebView = false;
    try {
      final res = await SheinLinkResolver.resolveWithDetails(
        raw,
        timeout: const Duration(seconds: 12),
      ).timeout(
        const Duration(seconds: 12),
        onTimeout: () => (
          resolvedUrl: null,
          groupId: null,
          shc: SheinLinkResolver.shcIn(raw),
          error:
              'انتهت مهلة قراءة رابط شي إن — جارٍ فتحه داخل المتصفح لاستخراجه',
        ),
      );
      if (!mounted) return;
      final String? gid =
          res.groupId ?? (res.resolvedUrl != null ? SheinLinkResolver.groupIdIn(res.resolvedUrl!) : null);
      final String? shc = res.shc ??
          (res.resolvedUrl != null ? SheinLinkResolver.shcIn(res.resolvedUrl!) : null) ??
          _resolvedShc;
      if (gid != null ||
          (res.resolvedUrl != null && !_needsResolution(res.resolvedUrl))) {
        final String saudiResolved = gid != null
            ? SheinLinkResolver.mobileLandingUrl(gid, shc: shc)
            : SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(res.resolvedUrl!);
        setState(() {
          _shareCartUrl = saudiResolved;
          _resolvedGroupId = gid ?? SheinLinkResolver.groupIdIn(saudiResolved);
          _resolvedShc = shc ?? SheinLinkResolver.shcIn(saudiResolved);
          _currentShortUrl = _formatShortUrl(saudiResolved);
          _resolveError = null;
        });
        try {
          GetStorage().write('seloo_last_share_url', saudiResolved);
        } catch (_) {}
        if (_webViewController != null) {
          await _webViewController!.loadUrl(
            urlRequest: URLRequest(
              url: WebUri(saudiResolved),
              headers: SaudiSharedCartWebViewHelper.saudiHeaders,
            ),
          );
        } else {
          _pendingUrlToLoad = saudiResolved;
        }
      } else {
        // عند تعذر HTTP (مثل Cloudflare أو JS redirect): نفتح الرابط مباشرة داخل Chromium InAppWebView لالتقاط sheinlink:// و group_id
        final String? rawHttp = SheinLinkResolver.extractFirstUrl(raw);
        if (rawHttp != null && rawHttp.toLowerCase().contains('shein')) {
          handedOffToWebView = true;
          if (_webViewController != null) {
            _armOneLinkCutoffTimer(_webViewController!);
            await _webViewController!.loadUrl(
              urlRequest: URLRequest(
                url: WebUri(rawHttp),
                headers: SaudiSharedCartWebViewHelper.saudiHeaders,
              ),
            );
          } else {
            _pendingUrlToLoad = rawHttp;
          }
        } else {
          final bool synced =
              await _syncViaProxyAndWebView(raw, silentIfEmpty: true);
          if (!synced && mounted) {
            setState(() {
              _resolveError = res.error ??
                  'لم يُعثر على معرّف السلة (group_id) داخل رابط شي إن — يمكنك الاستيراد البديل عبر الوسيط';
            });
          }
        }
      }
    } catch (e) {
      if (!mounted) return;
      final String? rawHttp = SheinLinkResolver.extractFirstUrl(raw);
      if (rawHttp != null && rawHttp.toLowerCase().contains('shein')) {
        handedOffToWebView = true;
        if (_webViewController != null) {
          _armOneLinkCutoffTimer(_webViewController!);
          await _webViewController!.loadUrl(
            urlRequest: URLRequest(
              url: WebUri(rawHttp),
              headers: SaudiSharedCartWebViewHelper.saudiHeaders,
            ),
          );
        } else {
          _pendingUrlToLoad = rawHttp;
        }
      } else {
        final bool synced =
            await _syncViaProxyAndWebView(raw, silentIfEmpty: true);
        if (!synced && mounted) {
          setState(() {
            _resolveError =
                'تعذر قراءة رابط شي إن ($e) — يمكنك الاستيراد البديل عبر الوسيط';
          });
        }
      }
    } finally {
      if (mounted && !handedOffToWebView) {
        setState(() => _resolvingLink = false);
      }
    }
  }

  /// الخطوة 1+2 الذكية:
  /// استخراج قائمة القطع (`goodsId`, `sku`, `color`, `size`, `qty`) عبر الوسيط،
  /// ثم تمريرها إلى سياق WebView المفتوح على `m.shein.com/ar/` لمزامنة الأسعار الحية وحالة الكوبون مباشرة.
  Future<bool> _syncViaProxyAndWebView(
    String raw, {
    bool silentIfEmpty = false,
  }) async {
    if (raw.trim().isEmpty || _proxyFallbackBusy) return false;
    if (mounted) {
      setState(() {
        _proxyFallbackBusy = true;
        if (!silentIfEmpty) _resolveError = null;
      });
    }
    try {
      final List<Map<String, dynamic>> seedItems = await SheinCartImporter()
          .fetchProxySeedItems(raw)
          .timeout(const Duration(seconds: 18), onTimeout: () => const <Map<String, dynamic>>[]);
      if (!mounted) return false;
      if (seedItems.isEmpty) {
        if (!silentIfEmpty) {
          setState(() {
            _resolveError =
                'لم يتم العثور على قطع قابلة للاستيراد من الرابط — جرّب فتحه بالمتصفح';
          });
        }
        return false;
      }

      final InAppWebViewController? c = _webViewController;
      if (c != null) {
        String curUrl = '';
        try {
          curUrl = (await c.getUrl())?.toString() ?? '';
        } catch (_) {}
        final bool onSaudiOrigin = _isOfficialSaudiUrl(curUrl);
        if (!onSaudiOrigin) {
          _pendingSeedItemsToSync = seedItems;
          await c.loadUrl(
            urlRequest: URLRequest(
              url: WebUri(SaudiSharedCartWebViewHelper.saudiCartUrl),
              headers: SaudiSharedCartWebViewHelper.saudiHeaders,
            ),
          );
          return true;
        }
        final String jsRes =
            await SaudiSharedCartWebViewHelper.syncProxyItemsInOpenWebView(
          c,
          seedItems,
        );
        if (jsRes.contains('"status":"ok"')) {
          if (mounted) setState(() => _resolveError = null);
          return true;
        }
      }

      // احتياط: استيراد عبر الوسيط مباشرة إذا لم يجهز المتصفح بعد
      final SheinCartImportResult res = await SheinCartImporter()
          .importSharedCart(raw)
          .timeout(
            const Duration(seconds: 18),
            onTimeout: () => const SheinCartImportResult(
              success: false,
              message: 'انتهت مهلة الاستيراد عبر الوسيط (18 ثانية)',
            ),
          );
      if (!mounted) return false;
      if (res.success) {
        await _cartCounter.onItemAdded();
        await _cartCounter.refreshQuote();
        if (mounted) setState(() => _resolveError = null);
        Get.snackbar(
          'تمت المزامنة والاستيراد ✓',
          res.message,
          duration: const Duration(seconds: 4),
        );
        return true;
      }
      if (!silentIfEmpty) {
        setState(() => _resolveError = res.message);
      }
      return false;
    } catch (e) {
      if (mounted && !silentIfEmpty) {
        setState(() => _resolveError = 'فشلت المزامنة عبر الوسيط: $e');
      }
      return false;
    } finally {
      if (mounted) {
        setState(() => _proxyFallbackBusy = false);
      }
    }
  }

  Future<void> _openRawInWebView() async {
    final String raw = (_rawIncomingUrl ?? _shareCartUrl ?? '').trim();
    if (raw.isEmpty) return;
    final InAppWebViewController? c = _webViewController;
    if (c == null) return;
    if (mounted) {
      setState(() {
        _resolveError = null;
      });
    }
    if (_isJumpHostUrl(raw)) {
      _armOneLinkCutoffTimer(c);
    }
    await c.loadUrl(
      urlRequest: URLRequest(
        url: WebUri(raw),
        headers: SaudiSharedCartWebViewHelper.saudiHeaders,
      ),
    );
  }

  Future<void> _runProxyFallbackImport() async {
    final String raw = (_rawIncomingUrl ?? _shareCartUrl ?? '').trim();
    if (raw.isEmpty || _proxyFallbackBusy) return;
    final bool ok = await _syncViaProxyAndWebView(raw, silentIfEmpty: false);
    if (!mounted) return;
    if (!ok && (_resolveError ?? '').isNotEmpty) {
      Get.snackbar('تعذر الاستيراد عبر الوسيط', _resolveError!);
    }
  }

  Future<bool> _handleDeepLinkCapture(
    InAppWebViewController controller,
    String target,
  ) async {
    if (target.isEmpty) return false;
    final String lower = target.toLowerCase();
    if (!lower.startsWith('sheinlink://') && !lower.startsWith('intent://')) {
      return false;
    }

    final String? gid = SheinLinkResolver.groupIdIn(target);
    final String? shc = SheinLinkResolver.shcIn(target) ?? _resolvedShc;
    String? saudiTarget;
    if (gid != null) {
      saudiTarget = SheinLinkResolver.mobileLandingUrl(gid, shc: shc);
    } else {
      final String? parsed =
          SaudiSharedCartWebViewHelper.parseIntentOrSheinLink(target) ??
              _shareUrlFrom(target);
      if (parsed != null) {
        saudiTarget =
            SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(parsed);
      }
    }
    if (saudiTarget != null && saudiTarget != _lastRedirectedSaudiUrl) {
      final String resolvedSaudi = saudiTarget;
      _lastRedirectedSaudiUrl = resolvedSaudi;
      _cancelOneLinkCutoff();
      if (mounted) {
        setState(() {
          _resolvingLink = false;
          _resolvedGroupId = gid ?? SheinLinkResolver.groupIdIn(resolvedSaudi);
          _resolvedShc = shc ?? SheinLinkResolver.shcIn(resolvedSaudi);
          _shareCartUrl = resolvedSaudi;
          _currentShortUrl = _formatShortUrl(resolvedSaudi);
          _resolveError = null;
        });
      }
      try {
        GetStorage().write('seloo_last_share_url', resolvedSaudi);
      } catch (_) {}
      await controller.loadUrl(
        urlRequest: URLRequest(
          url: WebUri(resolvedSaudi),
          headers: SaudiSharedCartWebViewHelper.saudiHeaders,
        ),
      );
    }
    return true;
  }

  Future<void> _scanOneLinkDomForRedirect(InAppWebViewController controller) async {
    try {
      final Object? rawResult = await controller.evaluateJavascript(
        source: '''(function(){
          try {
            var href = window.location ? window.location.href : '';
            var html = document.documentElement ? document.documentElement.innerHTML : '';
            return href + '\n' + html.slice(0, 250000);
          } catch (e) { return ''; }
        })();''',
      );
      final String hay = '${rawResult ?? ''}';
      if (hay.isEmpty) return;
      final String? gid = SheinLinkResolver.groupIdIn(hay);
      final String? shc = SheinLinkResolver.shcIn(hay) ?? _resolvedShc;
      String? saudiTarget;
      if (gid != null) {
        saudiTarget = SheinLinkResolver.mobileLandingUrl(gid, shc: shc);
      } else {
        final String? parsed = SheinLinkResolver.parseIntentOrSheinLink(hay);
        if (parsed != null) {
          saudiTarget = SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(parsed);
        }
      }
      if (saudiTarget != null && saudiTarget != _lastRedirectedSaudiUrl) {
        final String resolvedSaudi = saudiTarget;
        _lastRedirectedSaudiUrl = resolvedSaudi;
        _cancelOneLinkCutoff();
        if (mounted) {
          setState(() {
            _resolvingLink = false;
            _resolvedGroupId = gid ?? SheinLinkResolver.groupIdIn(resolvedSaudi);
            _resolvedShc = shc ?? SheinLinkResolver.shcIn(resolvedSaudi);
            _shareCartUrl = resolvedSaudi;
            _currentShortUrl = _formatShortUrl(resolvedSaudi);
            _resolveError = null;
          });
        }
        await controller.loadUrl(
          urlRequest: URLRequest(
            url: WebUri(resolvedSaudi),
            headers: SaudiSharedCartWebViewHelper.saudiHeaders,
          ),
        );
      }
    } catch (_) {}
  }

  String get _initialUrl {
    if (_editUrl != null) {
      return SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(_editUrl!);
    }
    if (_shareCartUrl != null && _shareCartUrl!.isNotEmpty) {
      if (_needsResolution(_shareCartUrl)) {
        return SaudiSharedCartWebViewHelper.saudiOrigin;
      }
      return SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(_shareCartUrl!);
    }
    return _autoSaudiLiveCart
        ? SaudiSharedCartWebViewHelper.saudiCartUrl
        : SaudiSharedCartWebViewHelper.saudiOrigin;
  }

  InAppWebViewSettings _buildSettings() {
    return InAppWebViewSettings(
      javaScriptEnabled: true,
      domStorageEnabled: true,
      cacheEnabled: true,
      useHybridComposition: true,
      userAgent: SheinLinkResolver.chromeAndroidUserAgent,
    );
  }

  Future<void> _nextCrawlStep() async {
    if (_currentCrawlIndex >= _totalCrawlItems) {
      // انتهى الزحف
      await _cartCounter.onItemAdded();
      if (!mounted) return;
      setState(() => _isCrawling = false);
      Get.snackbar('✅ اكتمل الاستيراد', 'تمت إضافة $_addedCount منتج', backgroundColor: Colors.green, colorText: Colors.white);
      if (Get.currentRoute == '/shein') {
        Get.back();
      }
      try { Get.find<MainTabController>().goToCart(); } catch (_) {}
      return;
    }

    _currentCrawlIndex++;
    // نعود للخلف (لصفحة السلة) ثم ننقر على المنتج التالي
    _webViewController?.goBack();
    Future.delayed(const Duration(seconds: 2), () {
      if (!mounted) return;
      _webViewController?.evaluateJavascript(source: 'window.__selooClickNext($_currentCrawlIndex);');
    });
  }

  bool get _canPublishToCatalog {
    try {
      if (!Get.isRegistered<AuthService>()) return false;
      final auth = Get.find<AuthService>();
      return auth.isMainManager ||
          auth.role == 'marketer' ||
          auth.role == 'manager';
    } catch (_) {
      return false;
    }
  }

  Future<void> _syncMarketerModeJs([InAppWebViewController? target]) async {
    final c = target ?? _webViewController;
    if (c == null) return;
    try {
      await c.evaluateJavascript(
        source: 'window.__selooSetMarketerMode ? window.__selooSetMarketerMode($_marketerMode) : (window.__selooMarketerMode = $_marketerMode);',
      );
    } catch (_) {}
  }

  Future<void> _toggleMarketerMode() async {
    if (!_canPublishToCatalog) return;
    setState(() => _marketerMode = !_marketerMode);
    await _syncMarketerModeJs();
    Get.snackbar(
      _marketerMode ? 'وضع المسوّق مفعّل' : 'وضع التسوّق العادي',
      _marketerMode
          ? 'زر الصفحة يضيف المنتجات مباشرة إلى كتالوج يمن سيلو.'
          : 'زر الصفحة يضيف المنتجات إلى سلة الطلبات.',
      duration: const Duration(seconds: 3),
    );
  }

  Future<Map<String, dynamic>> _publishDraftToCatalog(SheinDraft draft) async {
    List<String> colors = <String>[];
    List<String> sizes = <String>[];
    try {
      final rawC = draft.options['_colors'];
      if (rawC != null && rawC.isNotEmpty) {
        final dec = jsonDecode(rawC);
        if (dec is List) {
          colors = dec.map((e) => '$e'.trim()).where((e) => e.isNotEmpty).toList();
        }
      }
      final rawS = draft.options['_sizes'];
      if (rawS != null && rawS.isNotEmpty) {
        final dec = jsonDecode(rawS);
        if (dec is List) {
          sizes = dec.map((e) => '$e'.trim()).where((e) => e.isNotEmpty).toList();
        }
      }
    } catch (_) {}
    if (colors.isEmpty && draft.color.isNotEmpty) colors.add(draft.color);
    if (sizes.isEmpty && draft.size.isNotEmpty) sizes.add(draft.size);

    final catalogDraft = CatalogItem(
      id: '',
      title: draft.title,
      goodsId: draft.goodsId,
      sourceUrl: draft.productUrl,
      imageUrl: draft.imageUrl,
      category: 'نساء',
      colors: colors,
      sizes: sizes,
      basePriceSar: draft.sourcePrice > 0.05 ? draft.sourcePrice : 0,
      marginSar: 0,
      region: 'south',
      badge: 'new',
      active: true,
      nonRefundable: SelooRefundPolicy.detectNonRefundable(draft.title, ''),
    );

    try {
      await FirebaseFirestore.instance
          .collection('shein_cache')
          .doc(draft.goodsId)
          .set(<String, dynamic>{
        'goodsId': draft.goodsId,
        'title': catalogDraft.title,
        'imageUrl': catalogDraft.imageUrl,
        'priceSar': catalogDraft.basePriceSar,
        'sourceUrl': catalogDraft.sourceUrl,
        'colors': catalogDraft.colors,
        'sizes': catalogDraft.sizes,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (_) {}

    await openQuickCatalogPublish(prefill: catalogDraft);
    return <String, dynamic>{'status': 'ok', 'message': 'تم فتح نافذة الكتالوج'};
  }

  Future<void> _quickPublishCurrentProduct() async {
    final c = _webViewController;
    if (c == null) return;
    Map<String, dynamic>? rawMap;
    try {
      final Object? res = await c.evaluateJavascript(
        source:
            'window.__selooReadCurrentProduct ? window.__selooReadCurrentProduct() : null',
      );
      if (res is Map) {
        rawMap = Map<String, dynamic>.from(res);
      }
    } catch (_) {}

    final String currentUrl = (await c.getUrl())?.toString() ?? '';
    String goodsId = '${rawMap?['goodsId'] ?? ''}'.trim();
    if (goodsId.isEmpty) {
      goodsId = CatalogItem.extractGoodsId(currentUrl);
    }

    String title = '${rawMap?['title'] ?? ''}'.trim();
    String imageUrl = '${rawMap?['imageUrl'] ?? ''}'.trim();
    double priceSar =
        double.tryParse('${rawMap?['sourcePrice'] ?? ''}') ?? 0.0;
    String sourceUrl =
        '${rawMap?['productUrl'] ?? currentUrl}'.trim();
    List<String> colors = ((rawMap?['colors'] as List?) ?? const [])
        .map((e) => '$e'.trim())
        .where((e) => e.isNotEmpty)
        .toList();
    List<String> sizes = ((rawMap?['sizes'] as List?) ?? const [])
        .map((e) => '$e'.trim())
        .where((e) => e.isNotEmpty)
        .toList();

    final String singleColor = '${rawMap?['color'] ?? ''}'.trim();
    final String singleSize = '${rawMap?['size'] ?? ''}'.trim();
    if (colors.isEmpty && singleColor.isNotEmpty) colors.add(singleColor);
    if (sizes.isEmpty && singleSize.isNotEmpty) sizes.add(singleSize);

    if (goodsId.isEmpty || (priceSar <= 0.05 && title.isEmpty)) {
      if (currentUrl.isNotEmpty) {
        final scraped = await SheinProductScraper.fetchFromInput(currentUrl);
        if (scraped != null) {
          if (goodsId.isEmpty) goodsId = scraped.goodsId;
          if (title.isEmpty) title = scraped.title;
          if (imageUrl.isEmpty) imageUrl = scraped.imageUrl;
          if (priceSar <= 0.05) priceSar = scraped.priceSar;
          if (sourceUrl.isEmpty) sourceUrl = scraped.productUrl;
          if (colors.isEmpty) colors = scraped.colors;
          if (sizes.isEmpty) sizes = scraped.sizes;
        }
      }
    }

    if (goodsId.isEmpty) {
      Get.snackbar(
        'افتح صفحة منتج أولاً',
        'ادخل إلى صفحة المنتج داخل شي إن ثم اضغط نشر للكتالوج',
      );
      return;
    }

    final draft = CatalogItem(
      id: '',
      title: title,
      goodsId: goodsId,
      sourceUrl: sourceUrl.isEmpty
          ? 'https://m.shein.com/ar/-p-$goodsId.html'
          : sourceUrl,
      imageUrl: imageUrl,
      category: 'نساء',
      colors: colors,
      sizes: sizes,
      basePriceSar: priceSar > 0.05 ? priceSar : 0,
      marginSar: 0,
      region: 'south',
      badge: 'new',
      active: true,
      nonRefundable: SelooRefundPolicy.detectNonRefundable(title, ''),
    );

    // تخزين مؤقت خفيف لبيانات المنتج المستخرجة لتسريع إعادة القراءة مستقبلاً
    try {
      await FirebaseFirestore.instance
          .collection('shein_cache')
          .doc(goodsId)
          .set(<String, dynamic>{
        'goodsId': goodsId,
        'title': draft.title,
        'imageUrl': draft.imageUrl,
        'priceSar': draft.basePriceSar,
        'sourceUrl': draft.sourceUrl,
        'colors': draft.colors,
        'sizes': draft.sizes,
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
    } catch (_) {}

    await openQuickCatalogPublish(prefill: draft);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: _isCrawling
            ? const Color(0xFF10B981)
            : (_marketerMode ? const Color(0xFF059669) : const Color(0xFF7C3AED)),
        title: Text(
          _isCrawling
              ? 'جاري الاستيراد ($_currentCrawlIndex/$_totalCrawlItems)'
              : (_marketerMode ? 'تصفح المسوّق · SHEIN' : 'تصفح SHEIN'),
          style: const TextStyle(fontSize: 15),
        ),
        actions: <Widget>[
          if (_canPublishToCatalog && !_isCrawling) ...[
            TextButton.icon(
              onPressed: _toggleMarketerMode,
              style: TextButton.styleFrom(
                backgroundColor: _marketerMode
                    ? Colors.white.withOpacity(0.22)
                    : Colors.transparent,
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
              icon: Icon(
                _marketerMode
                    ? Icons.campaign_rounded
                    : Icons.campaign_outlined,
                color: Colors.white,
                size: 17,
              ),
              label: Text(
                _marketerMode ? 'وضع المسوّق ✓' : 'وضع المسوّق',
                style: const TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.w800),
              ),
            ),
            IconButton(
              tooltip: 'نشر المنتج الحالي للكتالوج',
              onPressed: _quickPublishCurrentProduct,
              icon: const Icon(Icons.publish_outlined, color: Colors.white, size: 20),
            ),
          ],
          if (!_isCrawling) ...[
            IconButton(
              tooltip: 'سحب السلة الحية V3.1 للمقسّم',
              icon: const Icon(Icons.shopping_bag_outlined, color: Colors.white, size: 20),
              onPressed: () async {
                final String curUp = _detectedCurrency.trim().toUpperCase();
                if (!_isCurrentPageSaudi || (curUp.isNotEmpty && curUp != 'SAR')) {
                  await _openCountrySettingsInPage();
                  return;
                }
                await _webViewController?.evaluateJavascript(
                  source: 'window.ysExtractLiveCart ? window.ysExtractLiveCart() : null;',
                );
              },
            ),
            IconButton(
              tooltip: 'حقن كوبون خصم في السلة',
              icon: const Icon(Icons.local_offer_outlined, color: Colors.white, size: 20),
              onPressed: _openQuickCouponInjectDialog,
            ),
          ],
          IconButton(
            tooltip: 'تحديث الصفحة',
            icon: const Icon(Icons.refresh),
            onPressed: () async {
              setState(() => _isLoading = true);
              await _webViewController?.reload();
            },
          ),
        ],
        leading: IconButton(
          tooltip: 'رجوع',
          icon: const Icon(Icons.arrow_back),
          onPressed: () async {
            if (_isCrawling) {
              setState(() => _isCrawling = false);
              return;
            }
            // داخل متصفح شي إن: رجوع خطوة، وإن لم يوجد تاريخ نعود للتطبيق
            bool wentBack = false;
            try {
              final InAppWebViewController? c = _webViewController;
              if (c != null && await c.canGoBack()) {
                await c.goBack();
                wentBack = true;
              }
            } catch (_) {}
            if (!wentBack) Get.back();
          },
        ),
      ),
      body: Column(
        children: <Widget>[
          if (_resolvingLink || (_isLoading && _progress < 1))
            LinearProgressIndicator(
              value: _resolvingLink ? null : _progress,
              color: const Color(0xFF7C3AED),
              minHeight: 3,
            ),
          if (_autoSaudiLiveCart ||
              _shareCartUrl != null ||
              _resolvingLink ||
              _resolveError != null ||
              (_isCartOrShareUrl(_currentShortUrl) && !_isCurrentPageSaudi))
            SaudiSharedCartWebViewBanner(
              isSaudiStore: _isCurrentPageSaudi,
              isResolving: _resolvingLink,
              currentShortUrl: _currentShortUrl,
              detectedRegionLabel: _detectedRegionLabel,
              errorMessage: _resolveError,
              isProxyBusy: _proxyFallbackBusy,
              onOpenCountrySettings: _openCountrySettingsInPage,
              onOpenRawInBrowser:
                  ((_rawIncomingUrl ?? _shareCartUrl ?? '').trim()).isNotEmpty
                      ? _openRawInWebView
                      : null,
              onProxyFallbackImport:
                  ((_rawIncomingUrl ?? _shareCartUrl ?? '').trim()).isNotEmpty
                      ? _runProxyFallbackImport
                      : null,
              onDismissError: () => setState(() => _resolveError = null),
            ),
          if (_queueItems.isNotEmpty)
            Container(
              color: const Color(0xFF7C3AED).withOpacity(0.1),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              '${_queueLabel.isNotEmpty ? _queueLabel : "طابور القسم"} · قطعة ${_queueIndex + 1} من ${_queueItems.length}',
                              style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900, color: Color(0xFF5B21B6)),
                            ),
                            Text(
                              '${_queueItems[_queueIndex]['title'] ?? ''} · ×${_queueItems[_queueIndex]['qty'] ?? 1}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11),
                            ),
                          ],
                        ),
                      ),
                  IconButton(
                    tooltip: 'السابق',
                    icon: const Icon(Icons.chevron_right),
                    onPressed: _queueIndex > 0
                        ? () {
                            setState(() => _queueIndex--);
                            final it = _queueItems[_queueIndex];
                            final gid = (it['goodsId'] ?? '').toString().trim();
                            final url = gid.isNotEmpty
                                ? 'https://m.shein.com/ar/pdsearch/$gid/'
                                : (it['productUrl'] ?? '').toString();
                            if (url.isNotEmpty) {
                              _webViewController?.loadUrl(urlRequest: URLRequest(url: WebUri(url)));
                            }
                          }
                        : null,
                  ),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF059669),
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      visualDensity: VisualDensity.compact,
                    ),
                    onPressed: () {
                      if (_queueIndex + 1 < _queueItems.length) {
                        setState(() => _queueIndex++);
                        final it = _queueItems[_queueIndex];
                        final gid = (it['goodsId'] ?? '').toString().trim();
                        final url = gid.isNotEmpty
                            ? 'https://m.shein.com/ar/pdsearch/$gid/'
                            : (it['productUrl'] ?? '').toString();
                        if (url.isNotEmpty) {
                          _webViewController?.loadUrl(urlRequest: URLRequest(url: WebUri(url)));
                        }
                      } else {
                        _webViewController?.loadUrl(
                          urlRequest: URLRequest(url: WebUri('https://m.shein.com/ar/cart')),
                        );
                        Get.snackbar('اكتمل الطابور ✓', 'افتح السلة الآن لتطبيق الكوبون');
                      }
                    },
                    child: Text(
                      _queueIndex + 1 < _queueItems.length ? 'التالي ◀' : 'السلة 🛒',
                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                  ),
                    ],
                  ),
                  if (_queueCouponCode.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                      decoration: BoxDecoration(
                        color: Colors.white.withOpacity(0.85),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFF7C3AED).withOpacity(0.28)),
                      ),
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: Text(
                              '🎟️ كوبون القسم: $_queueCouponCode'
                              '${_queueCouponLabel.isNotEmpty ? " ($_queueCouponLabel)" : ""}'
                              '${_queueCouponChannel == "web" ? " 🌐 ويب" : (_queueCouponChannel == "app" ? " 📱 تطبيق" : "")}',
                              style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                  color: Color(0xFF4C1D95)),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          TextButton.icon(
                            style: TextButton.styleFrom(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            onPressed: _inspectCartCouponExclusions,
                            icon: const Icon(Icons.fact_check_outlined, size: 14),
                            label: const Text('فحص الكوبون',
                                style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800)),
                          ),
                          TextButton.icon(
                            style: TextButton.styleFrom(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              minimumSize: Size.zero,
                              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            ),
                            onPressed: _tryApplyQueueCoupon,
                            icon: const Icon(Icons.content_paste_go, size: 14),
                            label: const Text('نسخ / تطبيق',
                                style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900)),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          Expanded(
            child: !_cookiesReady
                ? const Center(child: CircularProgressIndicator())
                : InAppWebView(
              initialUrlRequest: URLRequest(url: WebUri(_initialUrl), headers: SaudiSharedCartWebViewHelper.saudiHeaders),
              initialSettings: _buildSettings(),
              initialUserScripts: UnmodifiableListView<UserScript>(<UserScript>[
                UserScript(
                  source: _apiHook,
                  injectionTime: UserScriptInjectionTime.AT_DOCUMENT_START,
                ),
              ]),
              onWebViewCreated: (controller) async {
                _webViewController = controller;
                _bridgeController.editingLineId = _editingLineId;
                await _bridgeController.attach(controller);
                if (_pendingUrlToLoad != null && _pendingUrlToLoad!.isNotEmpty) {
                  final String pending = _pendingUrlToLoad!;
                  _pendingUrlToLoad = null;
                  if (_isJumpHostUrl(pending)) {
                    _armOneLinkCutoffTimer(controller);
                  }
                  await controller.loadUrl(
                    urlRequest: URLRequest(
                      url: WebUri(pending),
                      headers: SaudiSharedCartWebViewHelper.saudiHeaders,
                    ),
                  );
                } else if (_shareCartUrl != null &&
                    !_needsResolution(_shareCartUrl) &&
                    !_resolvingLink) {
                  final String target =
                      SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(_shareCartUrl!);
                  final WebUri? cur = await controller.getUrl();
                  final String curStr = cur?.toString() ?? '';
                  if (curStr.isNotEmpty &&
                      curStr != target &&
                      target.contains('group_id=') &&
                      !curStr.contains('group_id=')) {
                    await controller.loadUrl(
                      urlRequest: URLRequest(
                        url: WebUri(target),
                        headers: SaudiSharedCartWebViewHelper.saudiHeaders,
                      ),
                    );
                  }
                }
                controller.addJavaScriptHandler(
                  handlerName: 'YemenSelooBridge',
                  callback: (List<dynamic> args) async {
                    if (args.isEmpty) return <String, dynamic>{'status': 'empty'};
                    final raw = args.first;
                    if (raw is Map && raw['action'] == 'LIVE_CART_EXTRACTED') {
                      final payload = raw['payload'] is Map
                          ? Map<String, dynamic>.from(raw['payload'] as Map)
                          : <String, dynamic>{};
                      final String payloadCur =
                          '${payload['detectedCurrency'] ?? ''}'.trim().toUpperCase();
                      final String payloadCountry =
                          '${payload['detectedCountry'] ?? ''}'.trim();
                      final String payloadUrl = '${payload['url'] ?? ''}'.trim();
                      final bool explicitForeignCur =
                          payloadCur.isNotEmpty && payloadCur != 'SAR';
                      final bool explicitForeignCountry = payloadCountry.isNotEmpty &&
                          !SaudiSharedCartWebViewHelper.isSaudiCountryLabel(payloadCountry);
                      final bool payloadSaudi = payload['saudiStore'] == true &&
                          !explicitForeignCur &&
                          !explicitForeignCountry;
                      if (!payloadSaudi) {
                        if (mounted) {
                          setState(() {
                            _isCurrentPageSaudi = false;
                            if (payloadCountry.isNotEmpty) _detectedCountry = payloadCountry;
                            if (payloadCur.isNotEmpty) _detectedCurrency = payloadCur;
                          });
                        }
                        final String regionDesc = payloadCountry.isNotEmpty
                            ? payloadCountry
                            : (payloadCur.isNotEmpty ? payloadCur : 'دولة أخرى');
                        Get.snackbar(
                          'المتجر ليس على السعودية ($regionDesc)',
                          'اضغط "ضبط السعودية" واختر المملكة العربية السعودية (SAR) قبل استيراد السلة',
                          duration: const Duration(seconds: 4),
                        );
                        await _openCountrySettingsInPage();
                        return <String, dynamic>{'status': 'blocked_non_saudi'};
                      }
                      final imported =
                          await SaudiSharedCartWebViewHelper.importLiveCartPayloadToAppCart(payload);
                      final count = ((payload['items'] as List?) ?? const []).length;
                      if (count == 0 || imported.importedCount == 0) {
                        Get.snackbar(
                          'لم تُرصد قطع بعد',
                          'انتظر اكتمال تحميل السلة أو افتح صفحة السلة ثم اضغط استيراد مرة أخرى',
                          duration: const Duration(seconds: 3),
                        );
                      } else {
                        _liveExtractedForUrl = payloadUrl.isNotEmpty ? payloadUrl : _currentShortUrl;
                        Get.snackbar(
                          'تم استيراد السلة ✓',
                          'تم سحب ${imported.importedCount} قطعة بسعر الويب (${imported.totalSar.toStringAsFixed(2)} ر.س) — أكمل مطابقة لقطات تطبيق شي إن الآن',
                          duration: const Duration(seconds: 3),
                        );
                        if (!_openingMandatoryPriceMatch && mounted) {
                          _openingMandatoryPriceMatch = true;
                          Future<void>.microtask(() async {
                            try {
                              await Get.to(() => const AppPriceMatchScreen(mandatoryPostImport: true));
                            } finally {
                              _openingMandatoryPriceMatch = false;
                            }
                          });
                        }
                      }
                      return <String, dynamic>{
                        'status': 'ok',
                        'count': count,
                        'imported': imported.importedCount,
                      };
                    }
                    if (raw is Map && raw['action'] == 'SHARED_CART_TRANSFER_TRIGGERED') {
                      Get.snackbar(
                        'جارٍ نقل القطع للسلة السعودية…',
                        'سيتم سحب الأسعار الحية بالريال السعودي تلقائياً خلال لحظات',
                      );
                      return <String, dynamic>{'status': 'ok'};
                    }
                    return <String, dynamic>{'status': 'ok'};
                  },
                );

                // ⭐ ربط أوامر الزحف
                _bridgeController.onStartClickCrawl = (total) {
                  setState(() {
                    _isCrawling = true;
                    _totalCrawlItems = total;
                    _currentCrawlIndex = 0;
                  });
                };
                _bridgeController.onCrawlStepFailed = () {
                  _nextCrawlStep();
                };
                _bridgeController.onAddToCatalog = _publishDraftToCatalog;
              },
              shouldInterceptRequest: (controller, request) async {
                try {
                  final String u = request.url.toString();
                  final String lowerU = u.toLowerCase();
                  if (lowerU.startsWith('sheinlink://') ||
                      lowerU.startsWith('intent://')) {
                    Future<void>.microtask(() {
                      if (mounted) _handleDeepLinkCapture(controller, u);
                    });
                    return null;
                  }
                  if (u.startsWith('http') &&
                      _netUrlRe.hasMatch(u) &&
                      !_netUrls.contains(u)) {
                    _netUrls.add(u);
                    if (_netUrls.length > 12) _netUrls.removeAt(0);
                  }
                } catch (_) {}
                return null;
              },
              onLoadStart: (c, u) {
                if (!mounted) return;
                final String urlStr = u?.toString() ?? '';
                setState(() {
                  _isLoading = true;
                  _progress = 0;
                  if (urlStr.isNotEmpty) {
                    _currentShortUrl = _formatShortUrl(urlStr);
                  }
                });
                if (_isJumpHostUrl(urlStr)) {
                  _armOneLinkCutoffTimer(c);
                } else if (urlStr.isNotEmpty) {
                  _cancelOneLinkCutoff();
                  _updateRegionFromUrlFallback(urlStr);
                }
              },
              onLoadStop: (controller, url) async {
                if (!mounted) return;
                final String currentUrlStr = url?.toString() ?? '';
                final String host = url?.host.toLowerCase() ?? '';
                setState(() {
                  _isLoading = false;
                  _progress = 1;
                  if (currentUrlStr.isNotEmpty) {
                    _currentShortUrl = _formatShortUrl(currentUrlStr);
                  }
                });
                if (!_isJumpHostUrl(currentUrlStr)) {
                  _cancelOneLinkCutoff();
                  if (_resolvingLink) {
                    setState(() => _resolvingLink = false);
                  }
                  if (currentUrlStr.isNotEmpty) {
                    _updateRegionFromUrlFallback(currentUrlStr);
                  }
                }
                // نمرّر روابط واجهات السلة التي رصدناها إلى الصفحة
                if (_netUrls.isNotEmpty) {
                  final String list = _netUrls
                      .map((String e) => '"${e.replaceAll('"', '')}"')
                      .join(',');
                  await controller.evaluateJavascript(
                    source: 'window.__selooUrls = [$list];',
                  );
                }
                final bool showNativeBarNow = _autoSaudiLiveCart ||
                    _shareCartUrl != null ||
                    (!_isCurrentPageSaudi && !_isProductOrSearchUrl(currentUrlStr)) ||
                    _isCartOrShareUrl(currentUrlStr);
                await controller.evaluateJavascript(
                  source: 'window.__ysNativeBottomBarActive = $showNativeBarNow;',
                );
                final script = await _bridgeController.loadOverlayScript();
                await controller.evaluateJavascript(source: script);
                try {
                  final bridgeCfg = await PublicTrackingService().getSheinBridgeConfigCached();
                  await controller.evaluateJavascript(
                    source: 'window.__YS_BRIDGE_CONFIG__ = ${jsonEncode(bridgeCfg)};',
                  );
                  final liveCartJs = await rootBundle.loadString('assets/js/shein_live_cart_bridge.js');
                  await controller.evaluateJavascript(source: liveCartJs);

                  if (_isJumpHostUrl(currentUrlStr)) {
                    _armOneLinkCutoffTimer(controller);
                    await _scanOneLinkDomForRedirect(controller);
                    Future<void>.delayed(const Duration(milliseconds: 1200), () async {
                      if (!mounted || _resolvedGroupId != null) return;
                      await _scanOneLinkDomForRedirect(controller);
                    });
                  } else {
                    await _detectStoreRegionInPage(controller);
                    Future<void>.delayed(const Duration(milliseconds: 1200), () async {
                      if (!mounted) return;
                      await _detectStoreRegionInPage(controller);
                    });
                  }

                  final bool isSaudiHostOrMobileAr =
                      host.contains('ar.shein.com') ||
                      host.contains('sa.shein.com') ||
                      ((host.contains('m.shein.com') || host.contains('www.shein.com')) &&
                          currentUrlStr.toLowerCase().contains('/ar'));

                  if (_pendingSeedItemsToSync != null &&
                      _pendingSeedItemsToSync!.isNotEmpty &&
                      isSaudiHostOrMobileAr) {
                    final List<Map<String, dynamic>> seeds = _pendingSeedItemsToSync!;
                    _pendingSeedItemsToSync = null;
                    Future<void>.delayed(const Duration(milliseconds: 600), () async {
                      if (!mounted) return;
                      await SaudiSharedCartWebViewHelper.syncProxyItemsInOpenWebView(
                        controller,
                        seeds,
                      );
                    });
                  }

                  final String lowerCurUrl = currentUrlStr.toLowerCase();
                  final bool isShareLandingUrl =
                      lowerCurUrl.contains('/cart/share') ||
                      lowerCurUrl.contains('group_id=');
                  final bool isBagCartUrl = !isShareLandingUrl &&
                      RegExp(r'/cart(?:$|[/?#])').hasMatch(lowerCurUrl);

                  if (isSaudiHostOrMobileAr && isShareLandingUrl) {
                    final String gidArg = jsonEncode(
                      _resolvedGroupId ?? SheinLinkResolver.groupIdIn(currentUrlStr) ?? '',
                    );
                    final String shcArg = jsonEncode(
                      _resolvedShc ?? SheinLinkResolver.shcIn(currentUrlStr) ?? '',
                    );
                    for (final int delayMs in const <int>[700, 2000]) {
                      Future<void>.delayed(Duration(milliseconds: delayMs), () async {
                        if (!mounted) return;
                        try {
                          await _webViewController?.evaluateJavascript(
                            source: 'if (typeof window.ysFetchSharedCartLanding === "function") { window.ysFetchSharedCartLanding($gidArg, $shcArg, false); }',
                          );
                        } catch (_) {}
                      });
                    }
                    if (_autoSaudiLiveCart) {
                      for (final int transferDelayMs in const <int>[1200, 2900, 4800]) {
                        Future<void>.delayed(Duration(milliseconds: transferDelayMs), () async {
                          if (!mounted) return;
                          await _detectStoreRegionInPage(controller);
                          if (!_isCurrentPageSaudi) return;
                          final String shareKey = _resolvedGroupId ?? currentUrlStr;
                          if (_autoTransferredShareUrls.contains(shareKey)) return;
                          final String tRes =
                              await SaudiSharedCartWebViewHelper.triggerTransferAndExtract(controller);
                          if (tRes == 'CLICKED_ADD_ALL' || tRes == 'OPENED_CART_LINK') {
                            _autoTransferredShareUrls.add(shareKey);
                          }
                        });
                      }
                    }
                    final String? activeGid =
                        _resolvedGroupId ?? SheinLinkResolver.groupIdIn(currentUrlStr);
                    Future<void>.delayed(const Duration(milliseconds: 14000), () async {
                      if (!mounted) return;
                      if (_autoExtractedBagUrls.isNotEmpty || _autoTransferredShareUrls.isNotEmpty) {
                        return;
                      }
                      final String extractedUrl = _liveExtractedForUrl ?? '';
                      if (extractedUrl.isNotEmpty &&
                          (extractedUrl == currentUrlStr ||
                              (activeGid != null &&
                                  activeGid.isNotEmpty &&
                                  extractedUrl.contains(activeGid)))) {
                        return;
                      }
                      final String rawSrc = (_rawIncomingUrl ?? currentUrlStr).trim();
                      if (rawSrc.isNotEmpty && !_proxyFallbackBusy) {
                        await _syncViaProxyAndWebView(rawSrc, silentIfEmpty: true);
                      }
                    });
                  } else if (isSaudiHostOrMobileAr &&
                      isBagCartUrl &&
                      (_autoSaudiLiveCart ||
                          _autoTransferredShareUrls.isNotEmpty ||
                          _shareCartUrl != null)) {
                    for (final int bagDelayMs in const <int>[1500, 3200]) {
                      Future<void>.delayed(Duration(milliseconds: bagDelayMs), () async {
                        if (!mounted) return;
                        await _detectStoreRegionInPage(controller);
                        if (!_isCurrentPageSaudi) return;
                        final String bagCur = _detectedCurrency.trim().toUpperCase();
                        if (bagCur.isNotEmpty && bagCur != 'SAR') return;
                        if (_autoExtractedBagUrls.contains(currentUrlStr)) return;
                        final Object? extractRaw = await controller.evaluateJavascript(
                          source:
                              'typeof window.ysExtractLiveCart === "function" ? window.ysExtractLiveCart() : null;',
                        );
                        final String extractStr = '${extractRaw ?? ''}';
                        if (extractStr.contains('"items":[') &&
                            !extractStr.contains('"items":[]')) {
                          _autoExtractedBagUrls.add(currentUrlStr);
                        }
                      });
                    }
                  }
                } catch (_) {}
                await _syncMarketerModeJs(controller);

                // شي إن تعرض 404 لرابط منتج بلا slug — ننتقل للبحث بالمعرّف
                await _recoverFrom404(controller, url);

                // ⭐ إذا كنا في صفحة منتج أثناء الزحف، نضيفه
                if (_isCrawling && url.toString().contains('-p-')) {
                  await controller.evaluateJavascript(source: 'setTimeout(function() { if(window.__selooAddCurrentProduct) window.__selooAddCurrentProduct(); }, 1500);');

                  // ⭐ نعتمد على الـ Bridge لإخبارنا بالنجاح، لكن للتبسيط ننتقل بعد 3 ثوانٍ
                  Future.delayed(const Duration(seconds: 3), () {
                    if (mounted && _isCrawling) {
                      _addedCount++;
                      _nextCrawlStep();
                    }
                  });
                }
              },
              onUpdateVisitedHistory: (controller, url, isReload) {
                if (!mounted) return;
                final String urlStr = url?.toString() ?? '';
                if (urlStr.isNotEmpty) {
                  setState(() => _currentShortUrl = _formatShortUrl(urlStr));
                  if (!_isJumpHostUrl(urlStr)) {
                    _cancelOneLinkCutoff();
                    if (_resolvingLink) {
                      setState(() => _resolvingLink = false);
                    }
                    _updateRegionFromUrlFallback(urlStr);
                    Future<void>.delayed(const Duration(milliseconds: 500), () async {
                      if (!mounted) return;
                      await _detectStoreRegionInPage(controller);
                    });
                  }
                }
              },
              // اعتراض intent:// و sheinlink:// فقط دون حلقات إعادة تحميل على صفحات الويب العادية
              shouldOverrideUrlLoading: (controller, action) async {
                final String target = action.request.url?.toString() ?? '';
                if (target.isEmpty) return NavigationActionPolicy.ALLOW;
                final String lowerTarget = target.toLowerCase();
                if (await _handleDeepLinkCapture(controller, target)) {
                  return NavigationActionPolicy.CANCEL;
                }
                final bool webUrl =
                    lowerTarget.startsWith('http://') || lowerTarget.startsWith('https://');
                if (webUrl) {
                  if (_isJumpHostUrl(target)) {
                    _armOneLinkCutoffTimer(controller);
                    return NavigationActionPolicy.ALLOW;
                  }
                  if ((lowerTarget.contains('/cart/share') ||
                          lowerTarget.contains('group_id=')) &&
                      !_isOfficialSaudiUrl(target)) {
                    final String saudiTarget =
                        SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(target);
                    if (saudiTarget != _lastRedirectedSaudiUrl &&
                        saudiTarget != target) {
                      _lastRedirectedSaudiUrl = saudiTarget;
                      _cancelOneLinkCutoff();
                      if (mounted) {
                        setState(() {
                          _resolvingLink = false;
                          _resolvedGroupId =
                              SheinLinkResolver.groupIdIn(saudiTarget) ?? _resolvedGroupId;
                          _resolvedShc =
                              SheinLinkResolver.shcIn(saudiTarget) ?? _resolvedShc;
                          _shareCartUrl = saudiTarget;
                          _currentShortUrl = _formatShortUrl(saudiTarget);
                          _resolveError = null;
                        });
                      }
                      await controller.loadUrl(
                        urlRequest: URLRequest(
                          url: WebUri(saudiTarget),
                          headers: SaudiSharedCartWebViewHelper.saudiHeaders,
                        ),
                      );
                      return NavigationActionPolicy.CANCEL;
                    }
                  }
                  return NavigationActionPolicy.ALLOW;
                }
                final String? fixed = _shareUrlFrom(target);
                if (fixed != null) {
                  await controller.loadUrl(
                    urlRequest: URLRequest(
                      url: WebUri(SaudiSharedCartWebViewHelper.normalizeToMobileSaudiStoreUrl(fixed)),
                      headers: SaudiSharedCartWebViewHelper.saudiHeaders,
                    ),
                  );
                }
                return NavigationActionPolicy.CANCEL;
              },
              onProgressChanged: (c, p) {
                if (!mounted) return;
                setState(() => _progress = p / 100);
              },
            ),
          ),
        ],
      ),
      bottomNavigationBar: (_autoSaudiLiveCart ||
              _shareCartUrl != null ||
              _isCartOrShareUrl(_currentShortUrl) ||
              (!_isCurrentPageSaudi && !_isProductOrSearchUrl(_currentShortUrl)))
          ? SaudiSharedCartBottomBar(
              isSaudiStore: _isCurrentPageSaudi,
              isBusy: _transferringSharedCart,
              onOpenCountrySettings: _openCountrySettingsInPage,
              onTransferAndExtract: () async {
                final c = _webViewController;
                if (c == null) return;
                final String curUp = _detectedCurrency.trim().toUpperCase();
                if (!_isCurrentPageSaudi || (curUp.isNotEmpty && curUp != 'SAR')) {
                  await _openCountrySettingsInPage();
                  return;
                }
                setState(() => _transferringSharedCart = true);
                final String tRes =
                    await SaudiSharedCartWebViewHelper.triggerTransferAndExtract(c);
                if (tRes == 'NO_ADD_ALL_BUTTON' && mounted) {
                  await c.evaluateJavascript(
                    source: 'if (typeof window.ysExtractLiveCart === "function") { window.ysExtractLiveCart(); }',
                  );
                }
                if (mounted) setState(() => _transferringSharedCart = false);
              },
              onOpenSaudiCart: () async {
                await _webViewController?.loadUrl(
                  urlRequest: URLRequest(
                    url: WebUri(SaudiSharedCartWebViewHelper.saudiCartUrl),
                    headers: SaudiSharedCartWebViewHelper.saudiHeaders,
                  ),
                );
              },
            )
          : null,
    );
  }
}
