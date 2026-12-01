import 'dart:convert';
import 'dart:io' show HttpClient, HttpClientRequest, HttpClientResponse, HttpHeaders, gzip;

import 'package:get_storage/get_storage.dart';
import 'package:http/http.dart' as http;

import '../../shein/domain/shein_draft.dart';
import '../domain/cart_item.dart';

class SelooCartLink {
  SelooCartLink._();

  static const String scheme = 'yemenseloo';
  static const String webBase = 'https://seloo-cart.vercel.app/';

  // دالة مساعدة لتنظيف الصور قبل وضعها في الرابط
  static String _cleanImageForLink(String raw) {
    if (raw.isEmpty) return '';
    // استبعاد شعار SHEIN والصور التالفة لتجنب إرسالها
    if (raw.contains('shein.com/images') || raw.contains('logo') || raw.length < 20) {
      return ''; 
    }
    return raw;
  }

  /// نسخة الحمولة. النسخة 2 تضيف العملة ورابط سلة SHEIN وبيانات كل قطعة،
  /// والنسخة 1 تبقى مقروءة للروابط القديمة.
  static const int payloadVersion = 2;

  /// العملة الغالبة على قطع السلة، لأن خلط العملات هو أول أسباب اختلاف الأسعار.
  static String _dominantCurrency(List<CartItem> items) {
    final Map<String, int> tally = <String, int>{};
    for (final CartItem e in items) {
      final String c = e.sourceCurrency.trim().toLowerCase();
      if (c.isEmpty) continue;
      tally[c] = (tally[c] ?? 0) + 1;
    }
    if (tally.isEmpty) return 'sar';
    String best = 'sar';
    int bestCount = -1;
    tally.forEach((String k, int v) {
      if (v > bestCount) {
        best = k;
        bestCount = v;
      }
    });
    return best;
  }

  static const String _sheinLinkKey = 'seloo_cart_shein_link';

  /// آخر رابط سلة SHEIN حقيقي استُوردت منه السلة، ليُرفق مع كل رابط نشاركه.
  static String lastSheinLink() {
    try {
      final String v = (GetStorage().read<String>(_sheinLinkKey) ?? '').trim();
      return v.startsWith('http') ? v : '';
    } catch (_) {
      return '';
    }
  }

  static Future<void> rememberSheinLink(String url) async {
    final String v = url.trim();
    if (!v.startsWith('http')) return;
    try {
      await GetStorage().write(_sheinLinkKey, v);
    } catch (_) {}
  }

  /// بيانات وصفية موحدة للروابط المبنية من صفوف، مع رابط SHEIN إن وُجد.
  static Map<String, Object?> defaultMeta({String currency = 'sar'}) {
    final String sl = lastSheinLink();
    return <String, Object?>{
      'v': payloadVersion,
      'cur': currency,
      'ts': DateTime.now().toUtc().toIso8601String(),
      if (sl.isNotEmpty) 'sl': sl,
    };
  }

  static String encodePayload(List<CartItem> items, {String sheinCartUrl = ''}) {
    final List<List<Object?>> list = items.map((CartItem e) {
      String title = e.title.trim();
      // ⭐ تقصير اسم المنتج إلى 15 حرفاً لتقليل حجم الرابط
      // نُبقي وصفاً كاملاً: كانت 13 حرفاً فتُقطع أسماء المنتجات عند الاستيراد
      if (title.length > 90) title = '${title.substring(0, 88)}..';

      return <Object?>[
        e.goodsId,
        title,
        _cleanImageForLink(e.imageUrl), // تنظيف الصورة
        e.sourcePrice,
        e.color,
        e.size,
        e.quantity,
        e.sku, // 7: رمز القطعة، يمنع الخلط بين المقاسات
        e.sourceUrl, // 8: رابط المنتج الحقيقي بدل رابط بحث
        e.sourceCurrency, // 9: عملة السعر الملتقط
      ];
    }).toList();

    final Map<String, Object?> meta = <String, Object?>{
      'v': payloadVersion,
      'cur': _dominantCurrency(items),
      'ts': DateTime.now().toUtc().toIso8601String(),
      if (sheinCartUrl.trim().isNotEmpty) 'sl': sheinCartUrl.trim(),
    };
    final String json = jsonEncode(<String, Object?>{...meta, 'it': list});
    final List<int> packed = gzip.encode(utf8.encode(json));
    final String body = base64Url.encode(packed).replaceAll('=', '');
    return 'z$body';
  }

  /// ═══ روابط سلة مختصرة ═══
  ///
  /// الافتراضي: tinyurl (بلا إعداد ولا تكلفة).
  /// عند توفّر نطاق خاص، ابنِ بـ:
  ///   flutter build apk --dart-define=SELOO_SHORT_BASE=https://seloo.link
  /// فيصبح الرابط https://seloo.link/s/AbC123 تلقائياً،
  /// وإن تعطّل النطاق يرجع إلى tinyurl ثم إلى الرابط الطويل، بلا أي توقف.
  static const String shortBase =
      String.fromEnvironment('SELOO_SHORT_BASE', defaultValue: '');

  /// يبقى قصيراً مهما زاد عدد المنتجات. لا يرمي استثناءً أبداً.
  static Future<String> shortWebLink(List<CartItem> items,
      {String sheinCartUrl = ''}) async {
    final String long = webLink(items, sheinCartUrl: sheinCartUrl);
    if (long.length <= 90) return long;

    if (shortBase.isNotEmpty) {
      final String? custom = await _shortViaServer(long);
      if (custom != null) return custom;
    }

    final String? tiny = await _shortViaTinyUrl(long);
    if (tiny != null) return tiny;

    final String? isgd = await _shortViaIsGd(long);
    if (isgd != null) return isgd;

    return long;
  }

  static Future<String?> _shortViaServer(String long) async {
    try {
      final Uri base =
          Uri.parse(shortBase.endsWith('/') ? shortBase : '$shortBase/');
      final http.Response r = await http
          .post(
            base.resolve('api/short'),
            headers: <String, String>{'Content-Type': 'application/json'},
            body: jsonEncode(<String, String>{'d': _payloadOf(long)}),
          )
          .timeout(const Duration(seconds: 10));
      if (r.statusCode != 200) return null;
      final Object? body = jsonDecode(r.body);
      if (body is! Map) return null;
      final String code = '${body['code'] ?? ''}'.trim();
      if (code.isEmpty || code.length > 24) return null;
      return base.resolve('s/$code').toString();
    } catch (_) {
      return null;
    }
  }

  static Future<String?> _shortViaTinyUrl(String long) async {
    try {
      final Uri api = Uri.parse(
        'https://tinyurl.com/api-create.php?url=${Uri.encodeComponent(long)}',
      );
      final http.Response r =
          await http.get(api).timeout(const Duration(seconds: 8));
      final String body = r.body.trim();
      if (r.statusCode == 200 && body.startsWith('http') && body.length <= 80) {
        return body;
      }
    } catch (_) {}
    return null;
  }

  /// مزوّد ثانٍ مجاني بلا مفتاح، إن حجب أحد المزوّدين أو تغيّر ردّه.
  static Future<String?> _shortViaIsGd(String long) async {
    try {
      final Uri api = Uri.parse(
        'https://is.gd/create.php?format=simple&url=${Uri.encodeComponent(long)}',
      );
      final http.Response r =
          await http.get(api).timeout(const Duration(seconds: 8));
      final String body = r.body.trim();
      if (r.statusCode == 200 && body.startsWith('http') && body.length <= 80) {
        return body;
      }
    } catch (_) {}
    return null;
  }

  /// ما بعد `#d=` في رابط الصفحة
  static String _payloadOf(String long) {
    final int i = long.indexOf('#d=');
    return i == -1 ? '' : long.substring(i + 3);
  }

  static String webLink(List<CartItem> items, {String sheinCartUrl = ''}) =>
      '$webBase#d=${encodePayload(items, sheinCartUrl: sheinCartUrl)}';

  static String appLink(List<CartItem> items, {String sheinCartUrl = ''}) =>
      '$scheme://cart?d=${encodePayload(items, sheinCartUrl: sheinCartUrl)}';

  static String _unwrapWrapperUrl(String raw) {
    String out = raw.trim();
    for (int i = 0; i < 3; i++) {
      final Uri? uri = Uri.tryParse(out);
      if (uri == null) break;
      final String? wrapped = uri.queryParameters['u'] ??
          uri.queryParameters['url'] ??
          uri.queryParameters['target'] ??
          uri.queryParameters['q'];
      if (wrapped != null && wrapped.trim().startsWith('http')) {
        out = wrapped.trim();
        continue;
      }
      break;
    }
    return out;
  }

  /// يفك حمولة الرابط إلى خريطة، أو null إن كانت غير صالحة.
  static Map<String, Object?>? _decodePayload(String raw) {
    final String text = _unwrapWrapperUrl(raw);
    if (text.isEmpty) return null;

    String? payload;
    final RegExpMatch? dataMatch = RegExp(r'd=([^&#\s]+)').firstMatch(text);
    if (dataMatch != null) {
      payload = dataMatch.group(1);
    } else if (RegExp(r'^z[A-Za-z0-9_-]{12,}$').hasMatch(text)) {
      payload = text;
    }
    if (payload == null) return null;

    try {
      String data = Uri.decodeComponent(payload);
      bool compressed = false;
      if (data.startsWith('z')) {
        compressed = true;
        data = data.substring(1);
      }

      String b64 = data.replaceAll('-', '+').replaceAll('_', '/');
      while (b64.length % 4 != 0) {
        b64 += '=';
      }

      final List<int> bytes = base64Decode(b64);
      final List<int> rawBytes = compressed ? gzip.decode(bytes) : bytes;
      final Object? parsed = jsonDecode(utf8.decode(rawBytes));
      if (parsed is! Map || parsed['it'] is! List) return null;
      return Map<String, Object?>.from(parsed);
    } catch (_) {
      return null;
    }
  }

  /// رابط سلة SHEIN الحقيقي المضمّن في الرابط، أو نص فارغ.
  /// يظهر بجانب رابط العرض كي يصل العميل إلى سلته الأصلية.
  static String sheinCartUrlOf(String raw) {
    final Map<String, Object?>? envelope = _decodePayload(raw);
    final String sl = '${envelope?['sl'] ?? ''}'.trim();
    return sl.startsWith('http') ? sl : '';
  }

  static List<SheinDraft> draftsFromLink(String raw) {
    final Map<String, Object?>? envelope = _decodePayload(raw);
    if (envelope == null) return <SheinDraft>[];

    final String topCurrency = '${envelope['cur'] ?? 'sar'}'.trim().toUpperCase();
    final List<SheinDraft> drafts = <SheinDraft>[];

    for (final Object? rawItem in envelope['it'] as List) {
      String goodsId = '';
      String title = '';
      String imageUrl = '';
      double price = 0;
      String color = '';
      String size = '';
      int quantity = 1;
      String sku = '';
      String productUrl = '';
      String currency = '';

      if (rawItem is List && rawItem.length >= 7) {
        goodsId = '${rawItem[0] ?? ''}'.trim();
        title = '${rawItem[1] ?? ''}'.trim();
        imageUrl = '${rawItem[2] ?? ''}'.trim();
        price = double.tryParse('${rawItem[3] ?? 0}') ?? 0;
        color = '${rawItem[4] ?? ''}'.trim();
        size = '${rawItem[5] ?? ''}'.trim();
        quantity = int.tryParse('${rawItem[6] ?? 1}') ?? 1;
        if (rawItem.length > 7) sku = '${rawItem[7] ?? ''}'.trim();
        if (rawItem.length > 8) productUrl = '${rawItem[8] ?? ''}'.trim();
        if (rawItem.length > 9) currency = '${rawItem[9] ?? ''}'.trim();
      } else if (rawItem is Map) {
        goodsId = '${rawItem['i'] ?? ''}'.trim();
        title = '${rawItem['t'] ?? ''}'.trim();
        imageUrl = '${rawItem['u'] ?? ''}'.trim();
        price = double.tryParse('${rawItem['p'] ?? 0}') ?? 0;
        color = '${rawItem['c'] ?? ''}'.trim();
        size = '${rawItem['s'] ?? ''}'.trim();
        quantity = int.tryParse('${rawItem['q'] ?? 1}') ?? 1;
        sku = '${rawItem['sku'] ?? ''}'.trim();
        productUrl = '${rawItem['url'] ?? ''}'.trim();
        currency = '${rawItem['cur'] ?? ''}'.trim();
      } else {
        continue;
      }

      if (goodsId.isEmpty || title.isEmpty || price < 0) continue;

      final String resolvedUrl = productUrl.startsWith('http')
          ? productUrl
          : 'https://m.shein.com/ar/pdsearch/$goodsId/';
      final String resolvedCurrency =
          currency.isNotEmpty ? currency.toUpperCase() : topCurrency;

      drafts.add(
        SheinDraft(
          goodsId: goodsId,
          productUrl: resolvedUrl,
          title: title,
          imageUrl: imageUrl,
          sourcePrice: price,
          sourceCurrency: resolvedCurrency.isEmpty ? 'SAR' : resolvedCurrency,
          quantity: quantity,
          color: color,
          size: size,
          options: const <String, String>{},
          sourceStore: 'SHEIN',
          sku: sku,
          variantId: '',
          source: 'shared-cart-link',
          clientTs: DateTime.now().toUtc(),
        ),
      );
    }
    return drafts;
  }

  static String encodeRows(List<List<Object?>> rows,
      {Map<String, Object?> meta = const <String, Object?>{}}) {
    final String json = jsonEncode(<String, Object?>{...meta, 'it': rows});
    final List<int> packed = gzip.encode(utf8.encode(json));
    final String body = base64Url.encode(packed).replaceAll('=', '');
    return 'z$body';
  }

  static String webLinkFromRows(List<List<Object?>> rows,
          {Map<String, Object?> meta = const <String, Object?>{}}) =>
      '$webBase#d=${encodeRows(rows, meta: meta)}';

  static Future<String> shortWebLinkFromRows(List<List<Object?>> rows,
      {Map<String, Object?> meta = const <String, Object?>{}}) async {
    final String long = webLinkFromRows(rows, meta: meta);
    if (long.length <= 90) return long;
    if (shortBase.isNotEmpty) {
      final String? custom = await _shortViaServer(long);
      if (custom != null) return custom;
    }
    final String? tiny = await _shortViaTinyUrl(long);
    if (tiny != null) return tiny;
    final String? isgd = await _shortViaIsGd(long);
    if (isgd != null) return isgd;
    return long;
  }

  /// يتبع إعادة التوجيه لروابط tinyurl / is.gd / seloo للوصول لرابط `#d=z...`
  /// مع فك تغليف روابط الوسيط مثل redirect.viglink.com?u=... قبل ضياع `#d=`.
  static Future<String> resolveUrl(String raw) async {
    final String s = _unwrapWrapperUrl(raw);
    if (s.isEmpty || s.contains('d=') || s.contains('cart=')) return s;
    final RegExpMatch? m = RegExp(r'https?://[^\s]+').firstMatch(s);
    if (m == null) return s;
    String current = _unwrapWrapperUrl(m.group(0)!);
    if (current.contains('d=') || current.contains('cart=')) {
      return current;
    }
    final String lower = current.toLowerCase();
    if (!(lower.contains('tinyurl.com') ||
        lower.contains('is.gd') ||
        lower.contains('seloo') ||
        lower.contains('bit.ly') ||
        lower.contains('shorturl'))) {
      return s;
    }
    HttpClient? client;
    try {
      client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
      for (int hop = 0; hop < 6; hop++) {
        final Uri uri = Uri.parse(current);
        final HttpClientRequest req = await client.getUrl(uri);
        req.followRedirects = false;
        final HttpClientResponse res =
            await req.close().timeout(const Duration(seconds: 8));
        await res.drain<void>().catchError((_) {});
        if (res.statusCode >= 300 && res.statusCode < 400) {
          final String? loc = res.headers.value(HttpHeaders.locationHeader);
          if (loc == null || loc.isEmpty) break;
          current = _unwrapWrapperUrl(uri.resolve(loc).toString());
          if (current.contains('d=') || current.contains('cart=')) {
            return current;
          }
          continue;
        }
        break;
      }
    } catch (_) {
    } finally {
      client?.close(force: true);
    }
    return current;
  }
}