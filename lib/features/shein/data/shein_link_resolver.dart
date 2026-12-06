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

  static final RegExp _strictGroupIdPattern = RegExp(
    r'''group_id(?:=|%3D|:|["']?\s*:\s*["']?)(\d+)''',
    caseSensitive: false,
  );
  static final RegExp _groupIdPattern = RegExp(
    r'(?:group_?[Ii]d|share_?[Ii]d)(?:%[0-9A-Fa-f]{2}|[^0-9A-Za-z_]){0,16}(\d{6,})',
    caseSensitive: false,
  );
  static final RegExp _shcPattern = RegExp(
    r'''shc["']?(?:=|%3D|:|\s*:\s*)["']?([0-9A-Za-z_]{3,})''',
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

  static const Map<String, String> _saudiRequestHeaders = <String, String>{
    'User-Agent': chromeAndroidUserAgent,
    'Accept':
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ar-SA,ar;q=0.9,en-US;q=0.7',
    'Cookie':
        'site_uid=andsa; language=ar; currency=SAR; cookie_currency=SAR; country=SA; cookie_country=SA; countryId=187; LocalSite=ar',
  };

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
      final RegExpMatch? strict = _strictGroupIdPattern.firstMatch(cand);
      if (strict != null && (strict.group(1)?.length ?? 0) >= 5) {
        return strict.group(1);
      }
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
        '?group_id=${Uri.encodeQueryComponent(groupId)}';
    final String withShc = (shc == null || shc.isEmpty)
        ? base
        : '$base&shc=${Uri.encodeQueryComponent(shc)}';
    return '$withShc&currency=SAR&lang=ar&country=SA';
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
    qp['country'] = 'SA';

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

  /// يحل رابط `onelink.shein.com` أو رابط السلة عبر `http.get` مع مهلة قصوى (12 ثانية)
  /// ويعيد تفاصيل المعرّف والرابط النهائي أو رسالة الخطأ الحقيقية دون تعليق.
  static Future<({String? resolvedUrl, String? groupId, String? shc, String? error})>
      resolveWithDetails(
    String input, {
    Duration timeout = const Duration(seconds: 12),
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

    final RegExpMatch? linkMatch = _httpPattern.firstMatch(text);
    if (linkMatch == null) {
      return (
        resolvedUrl: null,
        groupId: null,
        shc: initialShc,
        error: 'الرابط لا يحتوي على عنوان ويب صالح',
      );
    }

    String currentUrl = linkMatch.group(0)!;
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
        break;
      }

      // 2) محاولة مباشرة عبر http.get بالرابط الأصلي لاستخراج group_id من الـ HTML أو الرابط النهائي
      final Duration left2 = remaining();
      if (left2.inMilliseconds > 300) {
        final http.Response directRes = await client
            .get(Uri.parse(linkMatch.group(0)!), headers: _saudiRequestHeaders)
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
    Duration timeout = const Duration(seconds: 12),
  }) async {
    final res = await resolveWithDetails(input, timeout: timeout);
    return res.resolvedUrl;
  }
}
