import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// يحوّل أي صيغة مشاركة من شي إن إلى رابط سلة صالح على متجر السعودية (`ar.shein.com`).
///
/// الصيغ المدعومة:
/// 1) `sheinlink://applink/share_receiver?data={...}`  (زر المشاركة داخل التطبيق)
/// 2) `https://onelink.shein.com/58/xxxx?shc=...`        (زر النسخ / Copy link)
/// 3) رابط فيه `group_id` أو `groupId` أو `shareId` أو `share_id`.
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

  static const String _userAgent =
      'Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

  static String? groupIdIn(String text) {
    if (text.trim().isEmpty) return null;
    final candidates = <String>[text];
    try {
      candidates.add(Uri.decodeFull(text));
    } catch (_) {}
    try {
      candidates.add(Uri.decodeComponent(candidates.last));
    } catch (_) {}
    for (final cand in candidates) {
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
        '?group_id=${Uri.encodeQueryComponent(groupId)}&currency=SAR&lang=ar';
    return (shc == null || shc.isEmpty)
        ? base
        : '$base&shc=${Uri.encodeQueryComponent(shc)}';
  }

  static String? _extractFromTarget(String raw, {String? fallbackText}) {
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
      ..userAgent = _userAgent;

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
          'site_uid=ar; language=ar; currency=SAR; cookie_currency=SAR; country=SA; countryId=187',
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
        final HttpClientResponse res = await req.close().timeout(timeout);
        final String body =
            await res.transform(utf8.decoder).join().timeout(timeout);
        final String? fromBody = _extractFromTarget(body, fallbackText: text);
        if (fromBody != null) return fromBody;
      } catch (_) {}
    } finally {
      client.close(force: true);
    }

    return null;
  }
}
