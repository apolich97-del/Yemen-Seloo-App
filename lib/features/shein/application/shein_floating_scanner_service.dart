import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:get_storage/get_storage.dart';

/// إعدادات الفقاعة العائمة للماسح الذكي (محفوظة في GetStorage).
class ScannerBubbleSettings {
  const ScannerBubbleSettings({
    this.bubbleSizeDp = 56,
    this.bubbleOpacity = 0.85,
    this.edgeSnap = true,
    this.autoHide = true,
    this.waitTimeSec = 2,
  });

  final int bubbleSizeDp;
  final double bubbleOpacity;
  final bool edgeSnap;
  final bool autoHide;
  final int waitTimeSec;

  static const String storageKey = 'seloo_floating_scanner_settings_v1';

  ScannerBubbleSettings clamped() => ScannerBubbleSettings(
        bubbleSizeDp: bubbleSizeDp.clamp(40, 80),
        bubbleOpacity: bubbleOpacity.clamp(0.20, 0.90),
        edgeSnap: edgeSnap,
        autoHide: autoHide,
        waitTimeSec: waitTimeSec.clamp(1, 5),
      );

  ScannerBubbleSettings copyWith({
    int? bubbleSizeDp,
    double? bubbleOpacity,
    bool? edgeSnap,
    bool? autoHide,
    int? waitTimeSec,
  }) =>
      ScannerBubbleSettings(
        bubbleSizeDp: bubbleSizeDp ?? this.bubbleSizeDp,
        bubbleOpacity: bubbleOpacity ?? this.bubbleOpacity,
        edgeSnap: edgeSnap ?? this.edgeSnap,
        autoHide: autoHide ?? this.autoHide,
        waitTimeSec: waitTimeSec ?? this.waitTimeSec,
      ).clamped();

  Map<String, dynamic> toMap() => <String, dynamic>{
        'bubbleSizeDp': bubbleSizeDp.clamp(40, 80),
        'bubbleOpacity': double.parse(bubbleOpacity.clamp(0.20, 0.90).toStringAsFixed(2)),
        'edgeSnap': edgeSnap,
        'autoHide': autoHide,
        'waitTimeSec': waitTimeSec.clamp(1, 5),
      };

  factory ScannerBubbleSettings.fromMap(Map<dynamic, dynamic>? map) {
    if (map == null) return const ScannerBubbleSettings();
    final int size =
        (map['bubbleSizeDp'] as num?)?.toInt() ?? 56;
    final double opacity =
        (map['bubbleOpacity'] as num?)?.toDouble() ?? 0.85;
    final bool snap = map['edgeSnap'] is bool ? map['edgeSnap'] as bool : true;
    final bool hide = map['autoHide'] is bool ? map['autoHide'] as bool : true;
    final int wait = (map['waitTimeSec'] as num?)?.toInt() ?? 2;
    return ScannerBubbleSettings(
      bubbleSizeDp: size,
      bubbleOpacity: opacity,
      edgeSnap: snap,
      autoHide: hide,
      waitTimeSec: wait,
    ).clamped();
  }

  static ScannerBubbleSettings load() {
    try {
      final dynamic raw = GetStorage().read(storageKey);
      if (raw is Map) {
        return ScannerBubbleSettings.fromMap(raw);
      }
    } catch (_) {}
    return const ScannerBubbleSettings();
  }

  Future<void> save() async {
    try {
      await GetStorage().write(storageKey, toMap());
    } catch (_) {}
  }
}

enum SheinScannerEventType {
  scanProgress,
  scanComplete,
  scanCancelled,
  scanError,
}

class SheinScannerEvent {
  const SheinScannerEvent({
    required this.type,
    this.count = 0,
    this.images = const <Uint8List>[],
    this.message = '',
  });

  final SheinScannerEventType type;
  final int count;
  final List<Uint8List> images;
  final String message;
}

/// جسر Flutter مع `MainActivity` و `SheinFloatingScannerService` (أندرويد فقط).
class SheinFloatingScannerService {
  SheinFloatingScannerService._();

  static final SheinFloatingScannerService instance =
      SheinFloatingScannerService._();

  static const MethodChannel _channel = MethodChannel('shein_scanner');
  static const EventChannel _eventChannel =
      EventChannel('shein_scanner/events');

  Stream<SheinScannerEvent>? _eventsStream;

  bool get isSupportedAndroid =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  Stream<SheinScannerEvent> get events {
    _eventsStream ??= _eventChannel.receiveBroadcastStream().map((dynamic raw) {
      if (raw is! Map) {
        return const SheinScannerEvent(
          type: SheinScannerEventType.scanError,
          message: 'استجابة غير متوقعة من الماسح.',
        );
      }
      final Map<dynamic, dynamic> map = raw;
      final String type = '${map['type'] ?? ''}'.trim();
      switch (type) {
        case 'scanProgress':
          return SheinScannerEvent(
            type: SheinScannerEventType.scanProgress,
            count: (map['count'] as num?)?.toInt() ?? 0,
          );
        case 'scanComplete':
          final List<dynamic> rawImgs =
              (map['images'] as List?) ?? const <dynamic>[];
          final List<Uint8List> decoded = <Uint8List>[];
          for (final dynamic item in rawImgs) {
            final String b64 = '$item'.trim();
            if (b64.isEmpty) continue;
            try {
              final Uint8List bytes = base64Decode(b64);
              if (bytes.isNotEmpty) decoded.add(bytes);
            } catch (_) {}
          }
          return SheinScannerEvent(
            type: SheinScannerEventType.scanComplete,
            count: decoded.length,
            images: decoded,
          );
        case 'scanCancelled':
          return const SheinScannerEvent(
            type: SheinScannerEventType.scanCancelled,
            message: 'تم إلغاء المسح — يمكنك استخدام الرفع اليدوي في أي وقت.',
          );
        default:
          return SheinScannerEvent(
            type: SheinScannerEventType.scanError,
            message: '${map['message'] ?? 'تعذر إكمال المسح الذكي.'}'.trim(),
          );
      }
    }).asBroadcastStream();
    return _eventsStream!;
  }

  Future<bool> hasOverlayPermission() async {
    if (!isSupportedAndroid) return false;
    try {
      return await _channel.invokeMethod<bool>('hasOverlayPermission') ?? false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> requestOverlayPermission() async {
    if (!isSupportedAndroid) return false;
    try {
      return await _channel.invokeMethod<bool>('requestOverlayPermission') ??
          false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> startScan({
    required String link,
    ScannerBubbleSettings? settings,
  }) async {
    if (!isSupportedAndroid) return false;
    final ScannerBubbleSettings resolved =
        (settings ?? ScannerBubbleSettings.load()).clamped();
    final bool? ok = await _channel.invokeMethod<bool>(
      'startScan',
      <String, dynamic>{
        'link': link.trim(),
        'settings': resolved.toMap(),
      },
    );
    return ok ?? false;
  }

  Future<void> cancelScan() async {
    if (!isSupportedAndroid) return;
    try {
      await _channel.invokeMethod<bool>('cancelScan');
    } catch (_) {}
  }

  Future<void> clearCaptures() async {
    if (!isSupportedAndroid) return;
    try {
      await _channel.invokeMethod<bool>('clearCaptures');
    } catch (_) {}
  }
}
