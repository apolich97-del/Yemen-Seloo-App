import 'dart:convert';
import 'dart:typed_data';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

/// ذاكرة تخزين مؤقتة خفيفة لصور Base64 لتجنّب إعادة فك التشفير والتقطيع عند التمرير.
class SelooImageCache {
  SelooImageCache._();
  static const int _maxEntries = 80;
  static final Map<int, Uint8List> _mem = <int, Uint8List>{};

  static Uint8List? decodeBase64(String dataUrl) {
    final key = dataUrl.hashCode;
    final hit = _mem[key];
    if (hit != null) {
      // تحديث ترتيب LRU
      _mem.remove(key);
      _mem[key] = hit;
      return hit;
    }
    try {
      final idx = dataUrl.indexOf(',');
      final payload = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
      final bytes = base64Decode(payload);
      if (_mem.length >= _maxEntries && _mem.isNotEmpty) {
        _mem.remove(_mem.keys.first);
      }
      _mem[key] = bytes;
      return bytes;
    } catch (_) {
      return null;
    }
  }
}

/// عارض صور موحّد مع تخزين مؤقت على القرص والذاكرة (Network + Base64 Data URLs).
class SelooCachedImage extends StatelessWidget {
  final String url;
  final double? width;
  final double? height;
  final BoxFit fit;
  final Widget? placeholder;
  final Widget? errorWidget;

  const SelooCachedImage({
    super.key,
    required this.url,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    this.placeholder,
    this.errorWidget,
  });

  Widget _fallbackError() =>
      errorWidget ??
      const Center(child: Icon(Icons.broken_image_outlined, size: 22));

  @override
  Widget build(BuildContext context) {
    final src = url.trim();
    if (src.isEmpty) return _fallbackError();

    if (src.startsWith('data:')) {
      final bytes = SelooImageCache.decodeBase64(src);
      if (bytes == null) return _fallbackError();
      return Image.memory(
        bytes,
        width: width,
        height: height,
        fit: fit,
        gaplessPlayback: true,
        errorBuilder: (_, __, ___) => _fallbackError(),
      );
    }

    return CachedNetworkImage(
      imageUrl: src,
      width: width,
      height: height,
      fit: fit,
      fadeInDuration: const Duration(milliseconds: 140),
      placeholder: (_, __) =>
          placeholder ??
          Container(
            width: width,
            height: height,
            color: const Color(0x11888888),
            child: const Center(
              child: SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(strokeWidth: 1.8),
              ),
            ),
          ),
      errorWidget: (_, __, ___) => _fallbackError(),
    );
  }
}
