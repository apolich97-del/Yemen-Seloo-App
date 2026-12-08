import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

/// يحوّل أي صيغة مشاركة من شي إن إلى رابط سلة صالح على متجر السعودية (`ar.shein.com`).
///
/// الصيغ المدعومة:
/// 1) `sheinlink://applink/share_receiver?data={...}`  (زر المشاركة داخل التطبيق)
/// 2) `intent://...#Intent;...;S.browser_fallback_url=...;end` (تحويلات أندرويد)
/// 3) `https://onelink.shein.com/58/xxxx?shc=...`        (زر النسخ / Copy link)
/// 4) رابط فيه `group_id` أو `groupId` أو `shareId` أو `share_id`.
class SheinLinkResolver {
  SheinLinkResolver._();

  static final RegExp _expandedGroupIdPattern = RegExp(
    r'''(?:group_id|groupId)(?:\\"|["\s:=]|%3D)+([0-9A-Za-z_+=/-]{6,})''',
    caseSensitive: false,
  );
  static final RegExp _groupIdPattern = RegExp(
    r'(?:group_?[Ii]d|share_?[Ii]d)(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_+=/-]){0,16}([0-9A-Za-z_+=/-]{6,})',
    caseSensitive: false,
  );

  static bool _isValidGroupId(String val) {
    final String v = val.trim();
    if (v.length < 6) return false;
    final String lower = v.toLowerCase();
    const Set<String> blocked = <String>{
      'group_id',
      'groupid',
      'share_id',
      'shareid',
      'local_country',
      'undefined',
      'function',
      'object',
      'string',
      'boolean',
      'number',
      'cart_share',
      'share_receiver',
    };
    if (blocked.contains(lower)) return false;
    if (!RegExp(r'^[0-9A-Za-z_+=/-]+$').hasMatch(v)) return false;
    return RegExp(r'\d').hasMatch(v) || v.length >= 20;
  }

  /// يستخرج أنظف رابط HTTP/HTTPS من نص قد يسبقه أو يلحقه كلام (مثل رسالة مشاركة واتساب).
  static String? extractFirstUrl(String text) {
    final String s = text.trim();
    if (s.isEmpty) return null;
    final Iterable<RegExpMatch> matches =
        RegExp(r'https?://[^\s<>"\)\]]+').allMatches(s);
    String? fallback;
    for (final RegExpMatch m in matches) {
      final String cleaned = (m.group(0) ?? '')
          .replaceFirst(RegExp(r'[.,،؛!؟]+$'), '')
          .trim();
      if (cleaned.isEmpty) continue;
      final String lower = cleaned.toLowerCase();
      if (lower.contains('shein') || lower.contains('onelink')) {
        return cleaned;
      }
      fallback ??= cleaned;
    }
    return fallback;
  }
  static final RegExp _shcPattern = RegExp(
    r'''shc(?:\\"|["\s:=]|%3D)+([0-9A-Za-z_]{3,})''',
    caseSensitive: false,
  );
  static final RegExp _httpPattern = RegExp(r'https?://[^\s<>"\)]+');
  static final RegExp _appLinkPattern = RegExp(r'''sheinlink://[^"'\s<>\\]+''');
  static final RegExp _afDpPattern = RegExp(
    r'''af_dp(?:=|%3D|:|["\s:=]+)(?:\\"|["'])?([^"'\s&<>]+)''',
    caseSensitive: false,
  );
  static final RegExp _fallbackUrlPattern = RegExp(
    r'S\.browser_fallback_url=([^;\s#<>"]+)',
    caseSensitive: false,
  );
  static final RegExp _pctSeq = RegExp(r'%([0-9A-Fa-f]{2})');

  static const String chromeAndroidUserAgent =
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

  static const Map<String, String> _saudiRequestHeaders = <String, String>{
    'User-Agent': chromeAndroidUserAgent,
    'Accept':
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.7',
    'Cookie': 'currency=SAR; cookie_currency=SAR; app_currency=SAR; country=SA; cookie_country=SA; localcountry=SA; local_country=SA; countryId=187; language=ar; LocalSite=ar',
  };

  /// يفك الترميز مرتين بأمان حتى داخل نصوص HTML التي قد تحوي `%` غير صالحة (مثل `width: 100%`).
  static List<String> _decodeCandidates(String text) {
    final List<String> candidates = <String>[text];

    String decodeOnce(String s) {
      try {
        return Uri.decodeFull(s);
      } catch (_) {
        return s.replaceAllMapped(_pctSeq, (Match m) {
          final int code = int.tryParse(m.group(1)!, radix: 16) ?? -1;
          if (code >= 0x20 && code <= 0x7E) {
            return String.fromCharCode(code);
          }
          return m.group(0)!;
        });
      }
    }

    final String once = decodeOnce(text);
    if (once != text) candidates.add(once);
    final String twice = decodeOnce(once);
    if (twice != once) candidates.add(twice);
    try {
      final String comp = Uri.decodeComponent(twice);
      if (comp != twice) candidates.add(comp);
    } catch (_) {}
    return candidates;
  }

  static String? _scanGroupIdInCandidate(String cand) {
    final Uri? parsedUri = Uri.tryParse(cand.trim());
    if (parsedUri != null && parsedUri.queryParameters.isNotEmpty) {
      final String? qGid =
          parsedUri.queryParameters['group_id'] ??
          parsedUri.queryParameters['groupId'] ??
          parsedUri.queryParameters['share_id'] ??
          parsedUri.queryParameters['shareId'];
      if (qGid != null && _isValidGroupId(qGid)) return qGid.trim();
    }

    for (final RegExpMatch em in _expandedGroupIdPattern.allMatches(cand)) {
      final String val = em.group(1) ?? '';
      if (_isValidGroupId(val)) return val.trim();
    }

    for (final RegExpMatch m in _groupIdPattern.allMatches(cand)) {
      final String val = m.group(1) ?? '';
      if (_isValidGroupId(val)) return val.trim();
    }

    if (cand.contains('cart_share') || cand.contains('"share_type":"cart"')) {
      final RegExpMatch? shareInfoId = RegExp(
        r'''"id"\s*:\s*"([0-9A-Za-z_+=/-]{8,})"''',
      ).firstMatch(cand);
      if (shareInfoId != null) {
        final String val = shareInfoId.group(1) ?? '';
        if (_isValidGroupId(val)) return val.trim();
      }
    }

    final RegExpMatch? sharePath = RegExp(
      r'/cart/share(?:/landing)?/([0-9A-Za-z_=-]{6,})',
      caseSensitive: false,
    ).firstMatch(cand);
    if (sharePath != null) {
      final String val = sharePath.group(1) ?? '';
      if (_isValidGroupId(val)) return val.trim();
    }
    return null;
  }

  static String? groupIdIn(String text) {
    if (text.trim().isEmpty) return null;
    for (final String cand in _decodeCandidates(text)) {
      final String? directMatch = _scanGroupIdInCandidate(cand);
      if (directMatch != null) return directMatch;

      for (final RegExpMatch dp in _afDpPattern.allMatches(cand)) {
        final String inner = dp.group(1) ?? '';
        for (final String innerCand in _decodeCandidates(inner)) {
          final String? matched = _scanGroupIdInCandidate(innerCand);
          if (matched != null) return matched;
        }
      }

      for (final RegExpMatch sl in _appLinkPattern.allMatches(cand)) {
        final String link = sl.group(0) ?? '';
        for (final String linkCand in _decodeCandidates(link)) {
          final String? matched = _scanGroupIdInCandidate(linkCand);
          if (matched != null) return matched;
        }
      }
    }
    return null;
  }

  static String? shcIn(String text) {
    if (text.trim().isEmpty) return null;
    for (final String cand in _decodeCandidates(text)) {
      final RegExpMatch? m = _shcPattern.firstMatch(cand);
      if (m != null) return m.group(1);
    }
    return null;
  }

  static final RegExp _foreignHostPrefix = RegExp(
    r'^(?:bh|us|ae|kw|om|qa|uk|eur|fr|de|es|it|ru|au|ca|br|mx|jp|kr|tw|sg|my|th|vn|ph|id)\.',
    caseSensitive: false,
  );
  static final RegExp _foreignPathPrefix = RegExp(
    r'^/(?:en|bh|ae|kw|om|qa|us|uk|fr|de|en-us|en-gb)(?=/|$)',
    caseSensitive: false,
  );

  /// يتحقق مما إذا كان الرابط يتبع متجر السعودية الرسمي (`ar.shein.com` أو `m.shein.com/ar/`).
  static bool isSaudiUrl(String rawUrl) {
    final Uri? uri = Uri.tryParse(rawUrl.trim());
    if (uri == null || uri.host.isEmpty) return false;
    final String host = uri.host.toLowerCase();
    final String path = uri.path.toLowerCase();
    if (!host.endsWith('shein.com') || host.contains('onelink.shein.com')) {
      return false;
    }
    if (_foreignHostPrefix.hasMatch(host) || _foreignPathPrefix.hasMatch(path)) {
      return false;
    }
    final String qpCur = (uri.queryParameters['currency'] ?? '').trim().toUpperCase();
    if (qpCur.isNotEmpty && qpCur != 'SAR') return false;
    if (host.contains('ar.shein.com') || host.contains('sa.shein.com')) {
      return true;
    }
    if ((host == 'm.shein.com' || host.endsWith('.m.shein.com') || host == 'www.shein.com') &&
        (path == '/ar' || path.startsWith('/ar/'))) {
      return true;
    }
    return qpCur == 'SAR';
  }

  /// رابط صفحة هبوط السلة المشتركة على متجر السعودية (`ar.shein.com` أو `m.shein.com/ar`) بالريال السعودي.
  static String landingUrl(String groupId, {String? shc, bool mobile = false}) {
    final String originPath = mobile
        ? 'https://m.shein.com/ar/cart/share/landing'
        : 'https://ar.shein.com/cart/share/landing';
    final String base =
        '$originPath?group_id=${Uri.encodeQueryComponent(groupId)}';
    final String withShc = (shc == null || shc.isEmpty)
        ? base
        : '$base&shc=${Uri.encodeQueryComponent(shc)}';
    return '$withShc&currency=SAR&lang=ar&country=SA&local_country=SA&cart_share=1';
  }

  /// رابط صفحة هبوط السلة المشتركة على متجر الجوال السعودي (`https://m.shein.com/ar/cart/share/landing`).
  static String mobileLandingUrl(String groupId, {String? shc}) =>
      landingUrl(groupId, shc: shc, mobile: true);

  /// يطبع أي رابط شي إن نحو متجر السعودية (`ar.shein.com` أو `m.shein.com/ar/`) بالريال السعودي (`SAR`)
  /// دون إعادة التوجيه إلى `/` عند وجود مسار سلة أو منتج.
  static String normalizeToSaudiUrl(String rawUrl, {bool preferMobile = false}) {
    final String trimmed = rawUrl.trim();
    if (trimmed.isEmpty) {
      return preferMobile ? 'https://m.shein.com/ar/' : 'https://ar.shein.com/';
    }

    if (trimmed.toLowerCase().startsWith('intent://') ||
        trimmed.toLowerCase().startsWith('sheinlink://')) {
      final String? parsedDeep = parseIntentOrSheinLink(trimmed);
      if (parsedDeep != null) {
        if (!preferMobile) return parsedDeep;
        final String? gidDeep = groupIdIn(parsedDeep);
        if (gidDeep != null) {
          return mobileLandingUrl(gidDeep, shc: shcIn(parsedDeep));
        }
        return parsedDeep;
      }
    }

    final String? gid = groupIdIn(trimmed);
    final String? shc = shcIn(trimmed);
    if (gid != null) {
      return landingUrl(gid, shc: shc, mobile: preferMobile);
    }

    final Uri? parsed = Uri.tryParse(trimmed);
    if (parsed == null || !parsed.hasScheme) return trimmed;
    final String host = parsed.host.toLowerCase();

    // نترك روابط onelink و sharejump المختصرة تُحل أولاً ثم يُفرض متجر السعودية على وجهتها
    if (host.contains('onelink') ||
        host.startsWith('api-shein.') ||
        host.startsWith('api.')) {
      return trimmed;
    }
    if (!host.endsWith('shein.com')) return trimmed;
    if (host.startsWith('img.') ||
        host.contains('ltwebstatic') ||
        host.startsWith('passport.') ||
        host.startsWith('login.') ||
        host.startsWith('sso.')) {
      return trimmed;
    }

    final Map<String, String> qp = Map<String, String>.from(parsed.queryParameters);
    qp['currency'] = 'SAR';
    qp['lang'] = 'ar';
    qp['country'] = 'SA';

    // الحفاظ على نطاق الجوال السعودي m.shein.com/ar/... دون إرجاعه إلى ar.shein.com أو الصفحة الرئيسية
    final String lowerPath = parsed.path.toLowerCase();
    final bool isAlreadyMobileAr =
        (host == 'm.shein.com' || host.endsWith('.m.shein.com') || host == 'www.shein.com') &&
            (lowerPath == '/ar' || lowerPath.startsWith('/ar/'));
    if (isAlreadyMobileAr) {
      return parsed
          .replace(
            scheme: 'https',
            host: host == 'www.shein.com' ? 'm.shein.com' : parsed.host,
            queryParameters: qp,
          )
          .toString();
    }

    String cleanPath = parsed.path;
    final RegExp countryPrefix = RegExp(
      r'^/(?:ar|en|bh|ae|kw|om|qa|us|uk|fr|de)(?=/|$)',
      caseSensitive: false,
    );
    cleanPath = cleanPath.replaceFirst(countryPrefix, '');
    if (cleanPath.isEmpty) cleanPath = '/';
    if (!cleanPath.startsWith('/')) cleanPath = '/$cleanPath';

    if (preferMobile && host == 'm.shein.com') {
      final String mobilePath = cleanPath == '/' ? '/ar/' : '/ar$cleanPath';
      return parsed
          .replace(
            scheme: 'https',
            host: 'm.shein.com',
            path: mobilePath,
            queryParameters: qp,
          )
          .toString();
    }

    return parsed
        .replace(
          scheme: 'https',
          host: 'ar.shein.com',
          path: cleanPath,
          queryParameters: qp,
        )
        .toString();
  }

  /// يفرض العملة السعودية (`currency=SAR&country=SA&lang=ar`) على نفس المسار الحالي تماماً
  /// دون الرجوع إلى الصفحة الرئيسية `/` أو فقدان `group_id` أو مسار المنتج.
  static String forceCurrencySarOnSamePath(String rawUrl) {
    final String trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return 'https://m.shein.com/ar/';
    final Uri? parsed = Uri.tryParse(trimmed);
    if (parsed == null || !parsed.hasScheme || parsed.host.isEmpty) {
      return trimmed;
    }
    final String host = parsed.host.toLowerCase();
    if (!host.endsWith('shein.com') || host.contains('onelink.shein.com')) {
      return trimmed;
    }
    final Map<String, String> qp = Map<String, String>.from(parsed.queryParameters);
    qp['currency'] = 'SAR';
    qp['country'] = 'SA';
    qp['lang'] = 'ar';

    String targetHost = parsed.host;
    String targetPath = parsed.path.isEmpty ? '/' : parsed.path;
    if (_foreignHostPrefix.hasMatch(host)) {
      targetHost = 'm.shein.com';
      targetPath = targetPath.replaceFirst(_foreignPathPrefix, '');
      if (targetPath.isEmpty || targetPath == '/') {
        targetPath = '/ar/';
      } else if (!targetPath.toLowerCase().startsWith('/ar')) {
        targetPath = targetPath.startsWith('/') ? '/ar$targetPath' : '/ar/$targetPath';
      }
    } else if ((host == 'm.shein.com' || host == 'www.shein.com') &&
        _foreignPathPrefix.hasMatch(targetPath)) {
      targetHost = 'm.shein.com';
      targetPath = targetPath.replaceFirst(_foreignPathPrefix, '');
      if (targetPath.isEmpty || targetPath == '/') {
        targetPath = '/ar/';
      } else if (!targetPath.toLowerCase().startsWith('/ar')) {
        targetPath = targetPath.startsWith('/') ? '/ar$targetPath' : '/ar/$targetPath';
      }
    }

    return parsed
        .replace(
          scheme: 'https',
          host: targetHost,
          path: targetPath,
          queryParameters: qp,
        )
        .toString();
  }

  /// يفك روابط Android `intent://` (بما فيها `S.browser_fallback_url`) وروابط `sheinlink://`
  /// ويعيد رابط ويب صالحاً على متجر السعودية أو null.
  static String? parseIntentOrSheinLink(String raw) {
    final String s = raw.trim();
    if (s.isEmpty) return null;

    // 1) استخراج S.browser_fallback_url من روابط intent://
    final RegExpMatch? fbMatch = _fallbackUrlPattern.firstMatch(s);
    if (fbMatch != null) {
      final List<String> fbCands = _decodeCandidates(fbMatch.group(1)!.trim());
      final String fb = fbCands.last;
      if (fb.startsWith('http://') || fb.startsWith('https://')) {
        return normalizeToSaudiUrl(fb);
      }
      if (fb.toLowerCase().startsWith('sheinlink://')) {
        final String? nested = parseIntentOrSheinLink(fb);
        if (nested != null) return nested;
      }
    }

    // 2) تحليل data={...} في sheinlink:// أو intent://
    final RegExpMatch? dataMatch = RegExp(r'data=([^&\s#;]+)').firstMatch(s);
    if (dataMatch != null) {
      for (final String decoded in _decodeCandidates(dataMatch.group(1)!)) {
        try {
          final Object? obj = jsonDecode(decoded);
          if (obj is Map && (obj['group_id'] != null || obj['groupId'] != null)) {
            final String gid = '${obj['group_id'] ?? obj['groupId']}'.trim();
            final Object? shc = obj['shc'];
            if (gid.isNotEmpty) {
              return landingUrl(gid, shc: shc?.toString());
            }
          }
        } catch (_) {}
      }
    }

    // 3) استخراج group_id / shc مباشرة (بما فيها %253D و af_dp=)
    final String? gid = groupIdIn(s);
    if (gid != null) {
      return landingUrl(gid, shc: shcIn(s));
    }

    // 4) أي رابط https مضمّن داخل intent://
    final RegExpMatch? httpEmbedded = _httpPattern.firstMatch(s);
    if (httpEmbedded != null) {
      final String candidate = httpEmbedded.group(0)!;
      if (candidate.toLowerCase().contains('shein.com')) {
        return normalizeToSaudiUrl(candidate);
      }
    }

    return null;
  }

  static String? _extractFromTarget(String raw, {String? fallbackText}) {
    final String lower = raw.toLowerCase();
    if (lower.startsWith('intent://') || lower.startsWith('sheinlink://')) {
      final String? fromIntent = parseIntentOrSheinLink(raw);
      if (fromIntent != null) return fromIntent;
    }
    final RegExpMatch? deeplink = _appLinkPattern.firstMatch(raw);
    if (deeplink != null) {
      final String dl = deeplink.group(0)!;
      final String? fromDeep = parseIntentOrSheinLink(dl);
      if (fromDeep != null) return fromDeep;
      final String? gid2 = groupIdIn(dl);
      if (gid2 != null) {
        return landingUrl(
          gid2,
          shc: shcIn(dl) ?? (fallbackText != null ? shcIn(fallbackText) : null),
        );
      }
    }
    final String? gid = groupIdIn(raw);
    if (gid != null) {
      return landingUrl(
        gid,
        shc: shcIn(raw) ?? (fallbackText != null ? shcIn(fallbackText) : null),
      );
    }
    final RegExpMatch? fbMatch = _fallbackUrlPattern.firstMatch(raw);
    if (fbMatch != null) {
      final String? fromFb = parseIntentOrSheinLink(fbMatch.group(0)!);
      if (fromFb != null) return fromFb;
    }
    return null;
  }

  /// يحل رابط `onelink.shein.com` أو رابط السلة عبر `http.get` مع مهلة قصوى (18 ثانية)
  /// ويعيد تفاصيل المعرّف والرابط النهائي أو رسالة الخطأ الحقيقية دون تعليق.
  static Future<({String? resolvedUrl, String? groupId, String? shc, String? error})>
      resolveWithDetails(
    String input, {
    Duration timeout = const Duration(seconds: 18),
  }) async {
    final String text = input.trim();
    if (text.isEmpty) {
      return (
        resolvedUrl: null,
        groupId: null,
        shc: null,
        error: 'الرابط فارغ',
      );
    }

    final String? initialShc = shcIn(text);
    final String? direct = _extractFromTarget(text);
    if (direct != null) {
      return (
        resolvedUrl: direct,
        groupId: groupIdIn(direct),
        shc: shcIn(direct) ?? initialShc,
        error: null,
      );
    }

    final String? firstUrl = extractFirstUrl(text);
    if (firstUrl == null) {
      return (
        resolvedUrl: null,
        groupId: null,
        shc: initialShc,
        error: 'الرابط لا يحتوي على عنوان ويب صالح',
      );
    }

    String currentUrl = firstUrl;
    if (!currentUrl.toLowerCase().contains('shein')) {
      return (
        resolvedUrl: null,
        groupId: null,
        shc: initialShc,
        error: 'الرابط ليس تابعاً لشي إن',
      );
    }

    final http.Client client = http.Client();
    final DateTime deadline = DateTime.now().add(timeout);
    String? fallbackSaudiShareUrl;
    String? lastError;

    Duration remaining() {
      final Duration left = deadline.difference(DateTime.now());
      return left.isNegative ? Duration.zero : left;
    }

    try {
      // 1) تتبع التحويلات يدوياً لتفادي فشل http.get عند التحويل إلى intent:// أو sheinlink://
      for (int hop = 0; hop < 6; hop++) {
        final Duration left = remaining();
        if (left.inMilliseconds <= 100) {
          lastError = 'انتهت مهلة قراءة رابط شي إن (${timeout.inSeconds} ثوانٍ)';
          break;
        }
        final Uri? uri = Uri.tryParse(currentUrl);
        if (uri == null) break;

        final http.Request req = http.Request('GET', uri)
          ..followRedirects = false
          ..headers.addAll(_saudiRequestHeaders);

        final http.StreamedResponse streamed =
            await client.send(req).timeout(left);
        final String? loc = streamed.headers['location'];

        if (loc != null && loc.isNotEmpty) {
          await streamed.stream.drain<void>().catchError((_) {});
          final String? fromLoc = _extractFromTarget(loc, fallbackText: text);
          if (fromLoc != null) {
            return (
              resolvedUrl: fromLoc,
              groupId: groupIdIn(fromLoc),
              shc: shcIn(fromLoc) ?? initialShc,
              error: null,
            );
          }
          try {
            final Uri nextUri = uri.resolve(loc);
            final String nextStr = nextUri.toString();
            final String? fromResolved =
                _extractFromTarget(nextStr, fallbackText: text);
            if (fromResolved != null) {
              return (
                resolvedUrl: fromResolved,
                groupId: groupIdIn(fromResolved),
                shc: shcIn(fromResolved) ?? initialShc,
                error: null,
              );
            }
            final String nextHost = nextUri.host.toLowerCase();
            if (nextHost.endsWith('shein.com') && !nextHost.contains('onelink')) {
              final String cand = normalizeToSaudiUrl(nextStr);
              if (cand.contains('/cart/share') || cand.contains('shc=')) {
                fallbackSaudiShareUrl = cand;
              }
            }
            currentUrl = nextStr;
            continue;
          } catch (_) {
            break;
          }
        }

        final http.Response res =
            await http.Response.fromStream(streamed).timeout(remaining());
        final String finalUrl = res.request?.url.toString() ?? currentUrl;
        final String? fromUrl =
            _extractFromTarget(finalUrl, fallbackText: text);
        if (fromUrl != null) {
          return (
            resolvedUrl: fromUrl,
            groupId: groupIdIn(fromUrl),
            shc: shcIn(fromUrl) ?? initialShc,
            error: null,
          );
        }

        final String? fromBody =
            _extractFromTarget(res.body, fallbackText: text);
        if (fromBody != null) {
          return (
            resolvedUrl: fromBody,
            groupId: groupIdIn(fromBody),
            shc: shcIn(fromBody) ?? initialShc,
            error: null,
          );
        }
        final RegExpMatch? hiddenJump = RegExp(
          r'''<input[^>]+id=["']url["'][^>]+value=["']([^"']+)["']''',
          caseSensitive: false,
        ).firstMatch(res.body);
        if (hiddenJump != null) {
          final String jumpUrl = (hiddenJump.group(1) ?? '')
              .replaceAll('&amp;', '&')
              .trim();
          if (jumpUrl.startsWith('http') && jumpUrl != currentUrl) {
            currentUrl = jumpUrl;
            continue;
          }
        }
        final RegExpMatch? metaRefresh = RegExp(
          r'''<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"';\s>]+)''',
          caseSensitive: false,
        ).firstMatch(res.body);
        if (metaRefresh != null) {
          final String nextUrl = (metaRefresh.group(1) ?? '')
              .replaceAll('&amp;', '&')
              .trim();
          if (nextUrl.startsWith('http') && nextUrl != currentUrl) {
            currentUrl = nextUrl;
            continue;
          }
        }
        final RegExpMatch? jsJump = RegExp(
          r'''(?:location\.href|location\.replace)\s*(?:=|\()\s*["'](https?://[^"']+)["']''',
          caseSensitive: false,
        ).firstMatch(res.body);
        if (jsJump != null) {
          final String nextUrl = (jsJump.group(1) ?? '')
              .replaceAll('&amp;', '&')
              .trim();
          if (nextUrl.contains('shein') && nextUrl != currentUrl) {
            currentUrl = nextUrl;
            continue;
          }
        }
        break;
      }

      // 2) محاولة مباشرة عبر http.get بالرابط الأصلي لاستخراج group_id من الـ HTML أو الرابط النهائي
      final Duration left2 = remaining();
      if (left2.inMilliseconds > 300) {
        final http.Response directRes = await client
            .get(Uri.parse(firstUrl), headers: _saudiRequestHeaders)
            .timeout(left2);
        final String? fromDirectUrl = _extractFromTarget(
          directRes.request?.url.toString() ?? '',
          fallbackText: text,
        );
        if (fromDirectUrl != null) {
          return (
            resolvedUrl: fromDirectUrl,
            groupId: groupIdIn(fromDirectUrl),
            shc: shcIn(fromDirectUrl) ?? initialShc,
            error: null,
          );
        }
        final String? fromDirectBody = _extractFromTarget(
          directRes.body,
          fallbackText: text,
        );
        if (fromDirectBody != null) {
          return (
            resolvedUrl: fromDirectBody,
            groupId: groupIdIn(fromDirectBody),
            shc: shcIn(fromDirectBody) ?? initialShc,
            error: null,
          );
        }
      }

      // 3) عند توفّر shc مثل 2_RFzhZK5IMzB وغياب group_id، نستعلم من مسار appjump الرسمي مباشرة
      if (initialShc != null && initialShc.isNotEmpty) {
        final String bareCode =
            initialShc.replaceFirst(RegExp(r'^\d+_'), '').trim();
        final List<String> linkParams = <String>[
          if (bareCode.isNotEmpty) '${bareCode}_b',
          if (bareCode.isNotEmpty && bareCode != initialShc) bareCode,
          initialShc,
        ];
        for (final String lp in linkParams) {
          final Duration left3 = remaining();
          if (left3.inMilliseconds <= 300) break;
          final String appJumpUrl =
              'https://api-shein.shein.com/h5/sharejump/appjump?link=${Uri.encodeQueryComponent(lp)}&localcountry=SA';
          try {
            final http.Response ajRes = await client
                .get(Uri.parse(appJumpUrl), headers: _saudiRequestHeaders)
                .timeout(left3);
            final String? fromAj =
                _extractFromTarget(ajRes.body, fallbackText: text);
            if (fromAj != null) {
              return (
                resolvedUrl: fromAj,
                groupId: groupIdIn(fromAj),
                shc: shcIn(fromAj) ?? initialShc,
                error: null,
              );
            }
          } catch (_) {}
        }
      }
    } on TimeoutException {
      lastError = 'انتهت مهلة الاتصال برابط شي إن (${timeout.inSeconds} ثوانٍ)';
    } catch (e) {
      lastError = 'تعذر قراءة رابط شي إن ($e)';
    } finally {
      client.close();
    }

    if (fallbackSaudiShareUrl != null) {
      return (
        resolvedUrl: fallbackSaudiShareUrl,
        groupId: groupIdIn(fallbackSaudiShareUrl),
        shc: shcIn(fallbackSaudiShareUrl) ?? initialShc,
        error: null,
      );
    }

    return (
      resolvedUrl: null,
      groupId: null,
      shc: initialShc,
      error: lastError ?? 'لم يُعثر على معرّف السلة (group_id) داخل صفحة شي إن',
    );
  }

  /// يعيد رابط سلة صالحاً على متجر السعودية أو null إن تعذّر الحل.
  static Future<String?> resolve(
    String input, {
    Duration timeout = const Duration(seconds: 18),
  }) async {
    final res = await resolveWithDetails(input, timeout: timeout);
    return res.resolvedUrl;
  }
}
