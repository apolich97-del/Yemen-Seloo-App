
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'shein_link_resolver.dart';

/// استثناء برسالة واضحة تُعرض للمستخدم مباشرة.
class SheinShareException implements Exception {
  const SheinShareException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// يستدعي endpoint سلة شي إن المشتركة من جهاز العميل.
/// يزور صفحة الهبوط أولاً لمحاولة الحصول على كوكيز الجلسة،
/// ثم ينفذ طلب POST مع ترويسات المتصفح وثلاث محاولات تلقائية.
class SheinShareApi {
  static const String _api =
      'https://m.shein.com/ar/bff-api/order/cart/share/landing'
      '?_ver=1.1.8&_lang=ar';

  static const String _ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
      'AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/131.0.0.0 Safari/537.36';

  static const Duration _timeout = Duration(seconds: 25);
  static const int _attempts = 3;
  static const Duration _retryDelay = Duration(seconds: 3);
  static const int _maxTitleLength = 300;

  Future<List<Map<String, dynamic>>> fetchSharedCart(
    String input,
  ) async {
    final String text = input.trim();

    if (text.isEmpty) {
      throw const SheinShareException(
        'الصق رابط السلة المشتركة أولاً.',
      );
    }

    // نحوّل أولاً بمنطق يفهم الترميز المزدوج (%22group_id%22...)
    String? groupId =
        SheinLinkResolver.groupIdIn(text) ?? _extractGroupId(text);
    String? shc = SheinLinkResolver.shcIn(text);

    // صيغة "نسخ الرابط" من شي إن تكون رابط onelink قصيراً بلا معرّف،
    // فنفتحه ونقرأ معرّف السلة من داخله (مهلة 18 ثانية).
    if (groupId == null) {
      final String? resolved = await SheinLinkResolver.resolve(
        text,
        timeout: const Duration(seconds: 18),
      );
      if (resolved != null) {
        groupId = SheinLinkResolver.groupIdIn(resolved) ?? _extractGroupId(resolved);
        shc ??= SheinLinkResolver.shcIn(resolved);
      }
    }

    if (groupId == null) {
      throw const SheinShareException(
        'لم أجد معرّف السلة في النص — تأكد من نسخ رابط المشاركة كاملاً',
      );
    }

    // بناء رابط صفحة الهبوط من معرّف السلة على النطاق السعودي المتطابق مع واجهة الجوال.
    final String landingUrl = SheinLinkResolver.mobileLandingUrl(groupId, shc: shc);

    Object lastError =
        const SheinShareException('فشل غير متوقع');

    for (int attempt = 1; attempt <= _attempts; attempt++) {
      try {
        return await _tryFetch(landingUrl, groupId, shc: shc);
      } catch (e) {
        lastError = e is SheinShareException
            ? e
            : const SheinShareException(
                'تعذر الاتصال بشي إن — تحقق من الإنترنت وأعد المحاولة',
              );

        if (attempt < _attempts) {
          await Future<void>.delayed(_retryDelay);
        }
      }
    }

    throw lastError;
  }

  /// زيارة صفحة الهبوط ثم طلب بيانات السلة المشتركة.
  Future<List<Map<String, dynamic>>> _tryFetch(
    String landingUrl,
    String groupId, {
    String? shc,
  }) async {
    // الخطوة الأولى: محاولة الحصول على كوكيز الجلسة مع فرض العملة والدولة السعودية.
    String cookieHeader = 'currency=SAR; cookie_currency=SAR; app_currency=SAR; country=SA; cookie_country=SA; localcountry=SA; local_country=SA; countryId=187; language=ar; LocalSite=ar';

    try {
      final http.Response landing = await http
          .get(
            Uri.parse(landingUrl),
            headers: const <String, String>{
              'User-Agent': _ua,
              'Accept':
                  'text/html,application/xhtml+xml,'
                  'application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'ar-SA,ar;q=0.9,en;q=0.5',
              'Cookie': 'currency=SAR; cookie_currency=SAR; app_currency=SAR; country=SA; cookie_country=SA; localcountry=SA; local_country=SA; countryId=187; language=ar; LocalSite=ar',
            },
          )
          .timeout(_timeout);

      final String? setCookie = landing.headers['set-cookie'];

      if (setCookie != null && setCookie.isNotEmpty) {
        final List<String> pairs = <String>[
          'currency=SAR',
          'cookie_currency=SAR',
          'app_currency=SAR',
          'country=SA',
          'cookie_country=SA',
          'localcountry=SA',
          'local_country=SA',
          'countryId=187',
          'language=ar',
          'LocalSite=ar',
        ];

        const Set<String> cookieAttrs = <String>{
          'expires', 'max-age', 'path', 'domain', 'samesite', 'secure', 'httponly', 'priority',
        };
        for (final String raw in setCookie.split(RegExp(r',(?=\s*[A-Za-z0-9_.-]+=)'))) {
          final String pair = raw.split(';').first.trim();
          final int eq = pair.indexOf('=');
          if (eq <= 0) continue;
          final String name = pair.substring(0, eq).trim().toLowerCase();
          if (cookieAttrs.contains(name) || name == 'currency' || name == 'country') {
            continue;
          }
          pairs.add(pair);
        }

        cookieHeader = pairs.join('; ');
      }
    } catch (_) {
      // نواصل المحاولة حتى لو تعذر الحصول على الكوكيز.
    }

    // الخطوة الثانية: طلب بيانات السلة.
    final String origin = Uri.parse(landingUrl).origin;
    final http.Response response;

    try {
      response = await http
          .post(
            Uri.parse(_api),
            headers: <String, String>{
              'Content-Type': 'application/json',
              'AppCurrency': 'SAR',
              'AppLanguage': 'ar',
              'User-Agent': _ua,
              'Accept': 'application/json, text/plain, */*',
              'Accept-Language': 'ar,ar-SA;q=0.9,en;q=0.5',
              'Origin': origin,
              'Referer': landingUrl,
              if (cookieHeader.isNotEmpty)
                'Cookie': cookieHeader,
            },
            body: jsonEncode(<String, dynamic>{
              'groupId': groupId,
              if (shc != null && shc.isNotEmpty) 'shc': shc,
              'localCountry': 'SA',
              'userLocalSizeCountry': '',
            }),
          )
          .timeout(_timeout);
    } catch (_) {
      throw const SheinShareException(
        'تعذر الاتصال بشي إن — تحقق من الإنترنت وأعد المحاولة',
      );
    }

    if (response.statusCode != 200) {
      throw SheinShareException(
        'شي إن رفضت الطلب (رمز ${response.statusCode}) — '
        'أعد المحاولة بعد قليل',
      );
    }

    // قراءة استجابة JSON والتحقق من بنيتها.
    final Map<String, dynamic> data;

    try {
      final Object? decoded = jsonDecode(response.body);

      if (decoded is! Map) {
        throw const FormatException('Invalid response');
      }

      data = Map<String, dynamic>.from(decoded);
    } catch (_) {
      throw const SheinShareException(
        'تعذر الحصول على السلة من شي إن — أعد المحاولة بعد قليل',
      );
    }

    if ('${data['code']}' != '0' || data['info'] is! Map) {
      throw const SheinShareException(
        'السلة غير متاحة أو منتهية الصلاحية',
      );
    }

    final Map<String, dynamic> info =
        Map<String, dynamic>.from(data['info'] as Map);

    final List<Map<String, dynamic>> products =
        <Map<String, dynamic>>[];
    final Set<String> seenKeys = <String>{};

    void collectFromNode(Object? node) {
      if (node is! Map) return;
      const List<String> eligibleKeys = <String>[
        'normalProducts',
        'goodsList',
        'productList',
        'shareGoods',
        'groupGoods',
        'cartList',
        'validProducts',
        'cartShareList',
        'shareList',
        'items',
      ];
      const List<String> excludedKeys = <String>[
        'otherProducts',
        'otherGoods',
        'otherItems',
        'ineligibleProducts',
        'invalidProducts',
        'unCouponProducts',
        'noCouponGoods',
      ];
      for (final String k in eligibleKeys) {
        final Object? candidate = node[k];
        if (candidate is List) {
          for (final Object? raw in candidate) {
            if (raw == null) continue;
            final Map<String, dynamic>? payload = _mapPayload(raw, sectionEligible: true);
            if (payload == null) continue;
            final String key =
                '${payload['goodsId']}_${payload['color']}_${payload['size']}_${payload['sku']}';
            if (seenKeys.add(key)) {
              products.add(payload);
            }
          }
        }
      }
      for (final String k in excludedKeys) {
        final Object? candidate = node[k];
        if (candidate is List) {
          for (final Object? raw in candidate) {
            if (raw == null) continue;
            final Map<String, dynamic>? payload = _mapPayload(raw, sectionEligible: false);
            if (payload == null) continue;
            final String key =
                '${payload['goodsId']}_${payload['color']}_${payload['size']}_${payload['sku']}';
            if (seenKeys.add(key)) {
              products.add(payload);
            }
          }
        }
      }
    }

    collectFromNode(info);
    collectFromNode(info['shareInfo']);
    collectFromNode(info['cartInfo']);
    collectFromNode(info['data']);

    // دعم ترقيم الصفحات (Pagination) للسلال الكبيرة حتى 99 قطعة
    final int totalCount = int.tryParse(
          '${info['totalCount'] ?? info['totalNum'] ?? info['total'] ?? 0}',
        ) ??
        0;
    final bool hasMore = info['hasMore'] == true ||
        (totalCount > products.length && products.length >= 20);
    if (hasMore && products.length < 120) {
      for (int page = 2; page <= 5 && products.length < 120; page++) {
        try {
          final http.Response pageRes = await http
              .post(
                Uri.parse(_api),
                headers: <String, String>{
                  'Content-Type': 'application/json',
                  'AppCurrency': 'SAR',
                  'AppLanguage': 'ar',
                  'User-Agent': _ua,
                  'Accept': 'application/json, text/plain, */*',
                  'Accept-Language': 'ar,ar-SA;q=0.9,en;q=0.5',
                  'Origin': origin,
                  'Referer': landingUrl,
                  if (cookieHeader.isNotEmpty) 'Cookie': cookieHeader,
                },
                body: jsonEncode(<String, dynamic>{
                  'groupId': groupId,
                  'localCountry': 'SA',
                  'userLocalSizeCountry': '',
                  'page': page,
                  'pageSize': 50,
                }),
              )
              .timeout(_timeout);
          if (pageRes.statusCode != 200) break;
          final Object? dec = jsonDecode(pageRes.body);
          if (dec is! Map || '${dec['code']}' != '0' || dec['info'] is! Map) {
            break;
          }
          final int beforeCount = products.length;
          final Map<String, dynamic> pInfo =
              Map<String, dynamic>.from(dec['info'] as Map);
          collectFromNode(pInfo);
          collectFromNode(pInfo['shareInfo']);
          if (products.length == beforeCount) break;
        } catch (_) {
          break;
        }
      }
    }

    if (products.isEmpty) {
      final int outOfStock = _listLength(info['outStock']) +
          _listLength(info['unavailable']);

      throw SheinShareException(
        outOfStock > 0
            ? 'كل منتجات السلة غير متوفرة حالياً'
            : 'لم يتم العثور على منتجات في السلة المشتركة.',
      );
    }

    return products;
  }

  static int _listLength(Object? value) {
    return value is List ? value.length : 0;
  }

  /// استخراج group_id من الرابط أو النص أو بعض صيغ الترميز.
  static String? _extractGroupId(String text) {
    final String? viaResolver = SheinLinkResolver.groupIdIn(text);
    if (viaResolver != null) return viaResolver;

    final String trimmed = text.trim();
    if (RegExp(r'^[0-9A-Za-z_+=/-]{6,}$').hasMatch(trimmed) &&
        RegExp(r'\d').hasMatch(trimmed) &&
        !trimmed.startsWith('http')) {
      return trimmed;
    }

    return null;
  }

  /// استخراج بذور القطع (`goodsId`, `sku`, `quantity`, `title`, `imageUrl`) من رابط أو نص/HTML
  /// عندما يتعذر استخراج `group_id` من رابط المشاركة.
  Future<List<Map<String, dynamic>>> fetchSeedItemsFallback(String input) async {
    final String text = input.trim();
    if (text.isEmpty) return const <Map<String, dynamic>>[];

    final List<Map<String, dynamic>> found = <Map<String, dynamic>>[];
    final Set<String> seen = <String>{};

    void scanText(String body) {
      if (body.isEmpty) return;
      final RegExp idRx = RegExp(
        r'(?:-p-|pdsearch/|goods_id=|"goods_id"\s*:\s*"?|"goodsId"\s*:\s*"?)(\d{5,12})',
        caseSensitive: false,
      );
      for (final RegExpMatch m in idRx.allMatches(body)) {
        final String gid = (m.group(1) ?? '').trim();
        if (gid.isEmpty || !seen.add(gid)) continue;
        final int start = (m.start - 150).clamp(0, body.length);
        final int end = (m.end + 600).clamp(0, body.length);
        final String slice = body.substring(start, end);
        final String sku = RegExp(
              r'"(?:goods_sn|sku_code|skuCode|product_sn)"\s*:\s*"([A-Za-z0-9_-]{5,})"',
            ).firstMatch(slice)?.group(1)?.trim() ??
            '';
        final String title = RegExp(
              r'"(?:goods_name|goodsName|goodsTitle|title)"\s*:\s*"([^"]{2,180})"',
            ).firstMatch(slice)?.group(1)?.trim() ??
            '';
        final String qtyStr = RegExp(
              r'"(?:goods_num|quantity|qty)"\s*:\s*"?(\d{1,2})"?',
            ).firstMatch(slice)?.group(1) ??
            '1';
        final int qty = (int.tryParse(qtyStr) ?? 1).clamp(1, 99);
        found.add(<String, dynamic>{
          'goodsId': gid,
          'productUrl': 'https://m.shein.com/ar/pdsearch/$gid/',
          'title': title.isNotEmpty ? title : 'منتج SHEIN #$gid',
          'imageUrl': '',
          'sourcePrice': 0.01,
          'retailPriceSar': 0.0,
          'sourceCurrency': 'SAR',
          'quantity': qty,
          'color': '',
          'size': '',
          'sku': sku,
          'variantId': '',
          'source': 'seed-fallback',
          'isCouponEligible': true,
        });
        if (found.length >= 99) break;
      }
    }

    scanText(text);
    if (found.isNotEmpty) return found;

    final RegExpMatch? httpMatch = RegExp(r'https?://[^\s<>"\)]+').firstMatch(text);
    if (httpMatch != null) {
      try {
        final http.Response res = await http
            .get(
              Uri.parse(httpMatch.group(0)!),
              headers: const <String, String>{
                'User-Agent': _ua,
                'Accept': 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
                'Accept-Language': 'ar-SA,ar;q=0.9,en;q=0.5',
                'Cookie': 'currency=SAR; country=SA; language=ar',
              },
            )
            .timeout(const Duration(seconds: 18));
        scanText(res.request?.url.toString() ?? '');
        scanText(res.body);
      } catch (_) {}
    }
    return found;
  }

  /// تحويل منتج شي إن إلى البنية التي يتوقعها التطبيق.
  static Map<String, dynamic>? _mapPayload(Object raw, {bool sectionEligible = true}) {
    if (raw is! Map) return null;

    final Map<String, dynamic> it =
        Map<String, dynamic>.from(raw);

    final String goodsId =
        '${it['goods_id'] ?? it['goodsId'] ?? ''}'.trim();

    if (goodsId.isEmpty ||
        !RegExp(r'^\d+$').hasMatch(goodsId)) {
      return null;
    }

    // ⭐ السعر: نجرّب كل حقول السعر المعروفة قبل أي قيمة احتياطية،
    // لأن شي إن ترسل salePrice أحياناً ككائن {amount: ...}.
    final double price = _bestPrice(it) ?? 0.01;

    if (price <= 0) return null;

    final double? retail = _retailPrice(it);

    // ⭐ الكمية الحقيقية من السلة المشتركة (كانت تُثبَّت على 1 فتفشل الزيادة)
    final int quantity = _quantityOf(it);

    String title =
        '${it['goods_name'] ?? it['goodsName'] ?? ''}'.trim();

    if (title.isEmpty) {
      title = 'منتج SHEIN #$goodsId';
    }

    if (title.length > _maxTitleLength) {
      title = '${title.substring(0, _maxTitleLength - 1)}…';
    }

    final String imageUrl = _cleanImage(it);

    final String attributes =
        '${it['goodsAttr'] ?? ''}';

    // شي إن ترسل السمات بصيغة "اللون / المقاس" وأحياناً
    // "اللون / المقاس / اسم الطقم أو الخيار". الملصق الأول هو اللون،
    // وأول جزء يشبه مقاساً هو المقاس، والباقي يُحفظ كتفاصيل لا تُهمل.
    final List<String> parts = attributes
        .split('/')
        .map((String e) => e.trim())
        .where((String e) => e.isNotEmpty)
        .toList();

    String color = parts.isNotEmpty ? parts[0] : '';
    String size = '';
    final List<String> extra = <String>[];

    for (int i = 1; i < parts.length; i++) {
      if (size.isEmpty && _looksLikeSize(parts[i])) {
        size = parts[i];
      } else {
        extra.add(parts[i]);
      }
    }

    // احتياط: لا جزء يشبه المقاس → نأخذ الثاني كما هو.
    if (size.isEmpty && parts.length > 1) {
      size = parts[1];
      extra.remove(parts[1]);
    }

    color = color.replaceFirst(RegExp(r'^(?:اللون|لون)\s*[:：]\s*'), '').trim();

    // رابط منتج فعلي، وليس نص Markdown.
    final String productUrl =
        'https://m.shein.com/ar/-p-$goodsId.html';
    final bool itemEligible = sectionEligible &&
        it['isCouponEligible'] != false &&
        it['canUseCoupon'] != false &&
        it['can_use_coupon'] != false &&
        it['can_use_coupon'] != 0 &&
        it['useCouponFlag'] != 0 &&
        it['use_coupon_flag'] != 0 &&
        it['couponDisabled'] != true &&
        it['isOther'] != true;

    return <String, dynamic>{
      'goodsId': goodsId,
      'productUrl': productUrl,
      'title': title,
      'imageUrl': imageUrl,
      'sourcePrice': price,
      'retailPriceSar':
          (retail != null && retail > price + 0.01) ? retail : 0.0,
      'sourceCurrency': 'SAR',
      'quantity': quantity,
      'color': color,
      'size': size,
      'options': <String, String>{
        if (extra.isNotEmpty) 'تفاصيل': extra.join(' · '),
        '_isCouponEligible': itemEligible ? 'true' : 'false',
      },
      'isCouponEligible': itemEligible,
      'rawAttr': attributes,
      'sourceStore': 'SHEIN',
      'sku': '${it['goods_sn'] ?? it['sku_code'] ?? it['skuCode'] ?? it['itemSku'] ?? ''}'.trim(),
      'variantId': '',
      'source': 'shared-cart',
    };
  }

  /// هل النص مقاس فعلاً؟ (M · 5Y · 38 · مقاس واحد · 104-110 cm)
  static bool _looksLikeSize(String v) {
    final String t = v.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (t.isEmpty || t.length > 40) return false;
    if (RegExp(r'^(?:XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL)$', caseSensitive: false).hasMatch(t)) return true;
    if (RegExp(r'^\d{1,2}Y(?:\s*[-–]\s*\d{1,2}Y)?(?:\s*\([^)]*\))?$').hasMatch(t)) return true;
    if (RegExp(r'^\d{2}(?:[.-]\d{2})?$').hasMatch(t)) return true;
    if (RegExp(r'^\d{2,3}\s?(?:سم|cm)$', caseSensitive: false).hasMatch(t)) return true;
    if (RegExp(r'^مقاس(?:\s+(?:واحد|موحد|افتراضي))?$').hasMatch(t)) return true;
    if (RegExp(r'^\d{2,3}\s*[-–]\s*\d{2,3}\s*(?:سم|cm)$', caseSensitive: false).hasMatch(t)) return true;
    return false;
  }

  /// قراءة السعر سواء جاء رقماً أو نصاً أو داخل كائن amount.
  static String _normDigits(String s) {
    const String ar = '٠١٢٣٤٥٦٧٨٩';
    const String fa = '۰۱۲۳۴۵۶۷۸۹';
    final StringBuffer b = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      final String ch = s[i];
      final int iAr = ar.indexOf(ch);
      final int iFa = fa.indexOf(ch);
      if (iAr >= 0) {
        b.write(iAr);
      } else if (iFa >= 0) {
        b.write(iFa);
      } else {
        b.write(ch);
      }
    }
    return b.toString();
  }

  static double? _priceAmount(Object? value) {
    if (value == null) return null;

    if (value is Map) {
      return _priceAmount(
        value['amount'] ??
            value['srAmount'] ??
            value['sarAmount'] ??
            value['price'] ??
            value['value'] ??
            value['salePrice'] ??
            value['amountWithSymbol'],
      );
    }

    if (value is num) return value.toDouble();

    final String cleaned = _normDigits('$value')
        .replaceAll(',', '')
        .replaceAll(RegExp(r'[^0-9.]'), '');
    return double.tryParse(cleaned);
  }

  /// قراءة قيمة متداخلة: priceData.unitPrice.price.amount
  static Object? _nested(Map<String, dynamic> it, List<String> path) {
    Object? cur = it;
    for (final String key in path) {
      if (cur is Map && cur.containsKey(key)) {
        cur = cur[key];
      } else {
        return null;
      }
    }
    return cur;
  }

  /// السعر الفعلي الذي يدفعه العميل (بعد الخصم).
  ///
  /// مهم: `price` و`retailPrice` هما السعر قبل الخصم في أغلب ردود شي إن،
  /// والسعر الحقيقي في `salePrice` أو `priceData.unitPrice.price.amount`.
  /// كان التطبيق يقع على `price` فيظهر 28.00 بدل 22.40.
  static double? _bestPrice(Map<String, dynamic> it) {
    final List<double?> effective = <double?>[
      _priceAmount(it['salePrice']),
      _priceAmount(it['sku_sale_price']),
      _priceAmount(it['skuSalePrice']),
      _priceAmount(it['skuPrice']),
      _priceAmount(it['srPrice']),
      _priceAmount(it['sarPrice']),
      _priceAmount(_nested(it, <String>['priceData', 'unitPrice', 'price'])),
      _priceAmount(_nested(it, <String>['showUnitPriceInfo', 'price'])),
      _priceAmount(it['unitPrice']),
      _priceAmount(it['nowPrice']),
      _priceAmount(it['finalPrice']),
      _priceAmount(it['currentPrice']),
      _priceAmount(it['activityPrice']),
    ];
    final Object? skuInfo = it['skuInfo'];
    if (skuInfo is Map) {
      final double? v = _priceAmount(skuInfo['salePrice'] ?? skuInfo['retailPrice'] ?? skuInfo['price']);
      if (v != null && v > 0) return v;
    }

    for (final double? v in effective) {
      if (v != null && v > 0) return v;
    }

    // احتياطي: أي مفتاح يصرّح بأنه سعر بيع/حالي.
    for (final MapEntry<String, dynamic> e in it.entries) {
      final String k = e.key.toLowerCase();
      if (!RegExp(r'(sale|now|final|current|activity|discount)').hasMatch(k)) {
        continue;
      }
      final double? v = _priceAmount(e.value);
      if (v != null && v > 0 && v < 1000000) return v;
    }

    // آخر خيار: السعر العام (قد يكون قبل الخصم).
    for (final String key in <String>[
      'price',
      'goodsPrice',
      'retailPrice',
      'originalPrice',
      'marketPrice',
    ]) {
      final double? v = _priceAmount(it[key]);
      if (v != null && v > 0) return v;
    }

    return null;
  }

  /// سعر القائمة قبل الخصم — للعرض المشطوب فقط، لا يدخل في الحساب.
  static double? _retailPrice(Map<String, dynamic> it) {
    final List<double?> list = <double?>[
      _priceAmount(it['retailPrice']),
      _priceAmount(_nested(it, <String>['priceData', 'originalPrice', 'price'])),
      _priceAmount(it['originalPrice']),
      _priceAmount(it['marketPrice']),
      _priceAmount(it['price']),
    ];
    for (final double? v in list) {
      if (v != null && v > 0) return v;
    }
    return null;
  }

  /// الكمية المطلوبة لهذا المنتج داخل السلة المشتركة.
  static int _quantityOf(Map<String, dynamic> it) {
    const List<String> keys = <String>[
      'goods_num', 'goodsNum', 'num', 'quantity', 'qty', 'goods_count',
    ];

    for (final String key in keys) {
      final Object? raw = it[key];
      final int? n = raw is int
          ? raw
          : int.tryParse('$raw'.replaceAll(RegExp(r'[^0-9]'), ''));
      if (n != null && n > 0) {
        return n > 99 ? 99 : n;
      }
    }
    return 1;
  }

  /// هل النص يبدو رابط صورة؟ (للحقول غير المعروفة في استجابة شي إن)
  static bool _looksLikeImage(String value) {
    if (value.length < 20) return false;
    final String v = value.toLowerCase();
    if (v.startsWith('data:')) return false;
    if (v.contains('ltwebstatic')) return true;
    return v.endsWith('.jpg') ||
        v.endsWith('.jpeg') ||
        v.endsWith('.png') ||
        v.endsWith('.webp');
  }

  /// البحث عن الصورة في عدة حقول محتملة وتوحيد الرابط.
  static String _cleanImage(Map<String, dynamic> it) {
    final List<String> candidates = <String>[
      '${it['goods_img'] ?? ''}',
      '${it['goodsImg'] ?? ''}',
      '${it['sku_img'] ?? ''}',
      '${it['skuImg'] ?? ''}',
      '${it['product_img'] ?? ''}',
      '${it['main_image'] ?? ''}',
      '${it['detail_image'] ?? ''}',
    ];

    final Object? images = it['goods_imgs'];

    if (images is List && images.isNotEmpty) {
      final Object? first = images.first;

      if (first is String) {
        candidates.add(first);
      } else if (first is Map) {
        candidates.add(
          '${first['goods_img'] ?? first['goodsImg'] ?? first['url'] ?? ''}',
        );
      }
    }

    // ⭐ احتياطي: أي حقل نصي في المنتج يبدو صورة (أسماء الحقول تتغيّر).
    for (final Object? value in it.values) {
      if (value is String && _looksLikeImage(value)) {
        candidates.add(value);
      } else if (value is List) {
        for (final Object? inner in value) {
          if (inner is String && _looksLikeImage(inner)) candidates.add(inner);
        }
      }
    }

    for (final String candidate in candidates) {
      String url = candidate.trim();

      if (url.isEmpty || url.startsWith('data:')) {
        continue;
      }

      if (url.startsWith('//')) {
        url = 'https:$url';
      }

      if (url.startsWith('http://')) {
        url = url.replaceFirst('http://', 'https://');
      }

      if (url.startsWith('https://')) {
        return url;
      }

      if (url.startsWith('img.ltwebstatic.com/')) {
        return 'https://$url';
      }

      // المسارات النسبية فقط؛ لا نضيف نطاق الصور إلى رابط كامل.
      url = url.replaceFirst(RegExp(r'^/+'), '');

      if (url.isNotEmpty) {
        return 'https://img.ltwebstatic.com/$url';
      }
    }

    return '';
  }
}
