import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// يحوّل أي صيغة مشاركة من شي إن إلى رابط سلة صالح على متجر السعودية (`ar.shein.com`).
///
/// الصيغ المدعومة:
/// 1) `sheinlink://applink/share_receiver?data={...}`  (زر المشاركة داخل التطبيق)
/// 2) `intent://...#Intent;...;S.browser_fallback_url=...;end` (تحويلات أندرويد)
/// 3) `https://onelink.shein.com/58/xxxx?shc=...`        (زر النسخ / Copy link)
/// 4) رابط فيه `group_id` أو `groupId` أو `shareId` أو `share_id`.
class SheinLinkResolver {
  SheinLinkResolver._();

  static final RegExp _groupIdPattern = RegExp(
    r'(?:group_?[Ii]d|share_?[Ii]d)(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_]){0,16}(\d{6,})',
    caseSensitive: false,
  );
  static final RegExp _shcPattern = RegExp(
    r'shc(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_]){0,16}([0-9A-Za-z_]{4,})',
    caseSensitive: false,
  );
  static final RegExp _httpPattern = RegExp(r'https?://[^\s<>"\)]+');
  static final RegExp _appLinkPattern = RegExp(r'''sheinlink://[^"'\s<]+''');
  static final RegExp _fallbackUrlPattern = RegExp(
    r'S\.browser_fallback_url=([^;\s#<>"]+)',
    caseSensitive: false,
  );

  static const String chromeAndroidUserAgent =
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

  static String? groupIdIn(String text) {
    if (text.trim().isEmpty) return null;
    final List<String> candidates = <String>[text];
    try {
      candidates.add(Uri.decodeFull(text));
    } catch (_) {}
    try {
      candidates.add(Uri.decodeComponent(candidates.last));
    } catch (_) {}
    for (final String cand in candidates) {
      final RegExpMatch? m = _groupIdPattern.firstMatch(cand);
      if (m != null) return m.group(1);
      final RegExpMatch? sharePath = RegExp(
        r'/cart/share(?:/landing)?/(\d{6,})',
        caseSensitive: false,
      ).firstMatch(cand);
      if (sharePath != null) return sharePath.group(1);
    }
    return null;
  }

  static String? shcIn(String text) {
    if (text.trim().isEmpty) return null;
    final RegExpMatch? direct = _shcPattern.firstMatch(text);
    if (direct != null) return direct.group(1);
    try {
      return _shcPattern.firstMatch(Uri.decodeFull(text))?.group(1);
    } catch (_) {
      return null;
    }
  }

  /// رابط صفحة هبوط السلة المشتركة على متجر السعودية (`ar.shein.com`) بالريال السعودي.
  static String landingUrl(String groupId, {String? shc}) {
    final String base =
        'https://ar.shein.com/cart/share/landing'
        '?group_id=${Uri.encodeQueryComponent(groupId)}&currency=SAR&lang=ar&country=SA';
    return (shc == null || shc.isEmpty)
        ? base
        : '$base&shc=${Uri.encodeQueryComponent(shc)}';
  }

  /// يطبع أي رابط شي إن نحو متجر السعودية (`https://ar.shein.com`) بالريال السعودي (`SAR`).
  static String normalizeToSaudiUrl(String rawUrl) {
    final String trimmed = rawUrl.trim();
    if (trimmed.isEmpty) return 'https://ar.shein.com/';

    if (trimmed.toLowerCase().startsWith('intent://') ||
        trimmed.toLowerCase().startsWith('sheinlink://')) {
      final String? parsedDeep = parseIntentOrSheinLink(trimmed);
      if (parsedDeep != null) return parsedDeep;
    }

    final String? gid = groupIdIn(trimmed);
    final String? shc = shcIn(trimmed);
    if (gid != null) {
      return landingUrl(gid, shc: shc);
    }

    final Uri? parsed = Uri.tryParse(trimmed);
    if (parsed == null || !parsed.hasScheme) return trimmed;
    final String host = parsed.host.toLowerCase();

    // نترك روابط onelink المختصرة تُحل أولاً ثم يُفرض ar.shein.com على وجهتها
    if (host.contains('onelink.shein.com')) {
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

    String cleanPath = parsed.path;
    final RegExp countryPrefix = RegExp(
      r'^/(?:ar|en|bh|ae|kw|om|qa|us|uk|fr|de)(?=/|$)',
      caseSensitive: false,
    );
    cleanPath = cleanPath.replaceFirst(countryPrefix, '');
    if (cleanPath.isEmpty) cleanPath = '/';
    if (!cleanPath.startsWith('/')) cleanPath = '/$cleanPath';

    final Map<String, String> qp = Map<String, String>.from(parsed.queryParameters);
    qp['currency'] = 'SAR';
    qp['lang'] = 'ar';
    if (qp['country'] != null && qp['country']!.toUpperCase() != 'SA') {
      qp['country'] = 'SA';
    } else {
      qp.putIfAbsent('country', () => 'SA');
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

  /// يفك روابط Android `intent://` (بما فيها `S.browser_fallback_url`) وروابط `sheinlink://`
  /// ويعيد رابط ويب صالحاً على متجر السعودية أو null.
  static String? parseIntentOrSheinLink(String raw) {
    final String s = raw.trim();
    if (s.isEmpty) return null;

    // 1) استخراج S.browser_fallback_url من روابط intent://
    final RegExpMatch? fbMatch = _fallbackUrlPattern.firstMatch(s);
    if (fbMatch != null) {
      String fb = fbMatch.group(1)!.trim();
      for (int i = 0; i < 2; i++) {
        try {
          final String dec = Uri.decodeComponent(fb);
          if (dec == fb) break;
          fb = dec;
        } catch (_) {
          break;
        }
      }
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
      try {
        final String decoded = Uri.decodeComponent(dataMatch.group(1)!);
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

    // 3) استخراج group_id / shc مباشرة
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
    if (raw.toLowerCase().startsWith('intent://')) {
      final String? fromIntent = parseIntentOrSheinLink(raw);
      if (fromIntent != null) return fromIntent;
    }
    final String? gid = groupIdIn(raw);
    if (gid != null) {
      return landingUrl(
        gid,
        shc: shcIn(raw) ?? (fallbackText != null ? shcIn(fallbackText) : null),
      );
    }
    final RegExpMatch? deeplink = _appLinkPattern.firstMatch(raw);
    if (deeplink != null) {
      final String dl = deeplink.group(0)!;
      final String? gid2 = groupIdIn(dl);
      if (gid2 != null) {
        return landingUrl(
          gid2,
          shc: shcIn(dl) ?? (fallbackText != null ? shcIn(fallbackText) : null),
        );
      }
    }
    final RegExpMatch? fbMatch = _fallbackUrlPattern.firstMatch(raw);
    if (fbMatch != null) {
      final String? fromFb = parseIntentOrSheinLink(fbMatch.group(0)!);
      if (fromFb != null) return fromFb;
    }
    return null;
  }

  /// يعيد رابط سلة صالحاً على متجر السعودية أو null إن تعذّر الحل.
  static Future<String?> resolve(
    String input, {
    Duration timeout = const Duration(seconds: 20),
  }) async {
    final String text = input.trim();
    if (text.isEmpty) return null;

    final String? direct = _extractFromTarget(text);
    if (direct != null) return direct;

    final RegExpMatch? linkMatch = _httpPattern.firstMatch(text);
    if (linkMatch == null) return null;
    String currentUrl = linkMatch.group(0)!;
    if (!currentUrl.toLowerCase().contains('shein')) return null;

    final HttpClient client = HttpClient()
      ..connectionTimeout = timeout
      ..userAgent = chromeAndroidUserAgent;

    String? fallbackSaudiShareUrl;
    try {
      for (int hop = 0; hop < 6; hop++) {
        final Uri? uri = Uri.tryParse(currentUrl);
        if (uri == null) break;
        final HttpClientRequest req = await client.getUrl(uri);
        req.followRedirects = false;
        req.headers.set(
          HttpHeaders.acceptLanguageHeader,
          'ar-SA,ar;q=0.9,en-US;q=0.7',
        );
        req.headers.set(
          HttpHeaders.acceptHeader,
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        );
        req.headers.set(
          HttpHeaders.cookieHeader,
          'site_uid=andsa; language=ar; currency=SAR; cookie_currency=SAR; country=SA; cookie_country=SA; countryId=187; LocalSite=ar',
        );
        final HttpClientResponse res = await req.close().timeout(timeout);

        final String? loc = res.headers.value(HttpHeaders.locationHeader);
        if (loc != null && loc.isNotEmpty) {
          final String? fromLoc = _extractFromTarget(loc, fallbackText: text);
          if (fromLoc != null) return fromLoc;
          final Uri nextUri = uri.resolve(loc);
          final String? fromResolved =
              _extractFromTarget(nextUri.toString(), fallbackText: text);
          if (fromResolved != null) return fromResolved;
          final String nextHost = nextUri.host.toLowerCase();
          if (nextHost.endsWith('shein.com') && !nextHost.contains('onelink')) {
            final String cand = normalizeToSaudiUrl(nextUri.toString());
            if (cand.contains('/cart/share') || cand.contains('shc=')) {
              fallbackSaudiShareUrl = cand;
            }
          }
          await res.drain<void>().catchError((_) {});
          currentUrl = nextUri.toString();
          continue;
        }

        final String body =
            await res.transform(utf8.decoder).join().timeout(timeout);
        final String? fromBody = _extractFromTarget(body, fallbackText: text);
        if (fromBody != null) return fromBody;
        break;
      }
    } catch (_) {
      try {
        final HttpClientRequest req =
            await client.getUrl(Uri.parse(linkMatch.group(0)!));
        req.headers.set(
          HttpHeaders.acceptLanguageHeader,
          'ar-SA,ar;q=0.9,en-US;q=0.7',
        );
        req.headers.set(
          HttpHeaders.cookieHeader,
          'site_uid=andsa; language=ar; currency=SAR; cookie_currency=SAR; country=SA; cookie_country=SA; countryId=187; LocalSite=ar',
        );
        final HttpClientResponse res = await req.close().timeout(timeout);
        final String body =
            await res.transform(utf8.decoder).join().timeout(timeout);
        final String? fromBody = _extractFromTarget(body, fallbackText: text);
        if (fromBody != null) return fromBody;
      } catch (_) {}
    } finally {
      client.close(force: true);
    }

    return fallbackSaudiShareUrl;
  }
}
