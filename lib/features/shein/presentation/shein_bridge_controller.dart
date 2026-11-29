import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:get/get.dart';

import '../../../core/config/seloo_config.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../data/shein_image_resolver.dart';
import '../domain/shein_draft.dart';

class SheinBridgeController {
  SheinBridgeController({SelooCartService? cartService}) : _cartService = cartService ?? SelooCartService();
  final SelooCartService _cartService;
  String? _scriptSource;
  String? editingLineId;
  // ignore: unused_field
  InAppWebViewController? _webView;
  Function(int total)? onStartClickCrawl;
  Function()? onCrawlStepFailed;
  Future<Map<String, dynamic>> Function(SheinDraft draft)? onAddToCatalog;

  Future<void> attach(InAppWebViewController controller) async {
    _webView = controller;
    controller.addJavaScriptHandler(
      handlerName: SheinWebConfig.bridgeName,
      callback: (List<dynamic> args) async {
        if (args.isEmpty) return _reply('invalid', 'حمولة مفقودة');
        final BridgeEnvelope? envelope = BridgeEnvelope.tryParse(args.first);
        if (envelope == null) return _reply('invalid', 'شكل الحمولة غير صالح');

        switch (envelope.action) {
          case 'addToCart': return await _handleAddToCart(envelope.payload);
          case 'addBatchToCart': return await _handleAddBatchToCart(envelope.payload);
          case 'addToCatalog': return await _handleAddToCatalog(envelope.payload);
          case 'startClickCrawl': onStartClickCrawl?.call(envelope.payload['total'] ?? 0); return _reply('ok', 'بدأ الزحف');
          case 'crawlStepFailed': onCrawlStepFailed?.call(); return _reply('ok', 'تخطي');
          default: return _reply('invalid', 'إجراء غير معروف');
        }
      },
    );
  }

  Future<void> _resolveImageLater(String goodsId) async {
    try {
      final String? real = await SheinImageResolver.byGoodsId(goodsId);
      if (real == null || real.isEmpty) return;
      final bool patched = await _cartService.patchImage(goodsId, real);
      if (patched) {
        try { await Get.find<CartCounter>().refreshQuote(); } catch (_) {}
      }
    } catch (_) {}
  }

  Future<Map<String, dynamic>> _handleAddToCart(Map<String, dynamic> payload) async {
    final Map<String, dynamic> safePayload = Map<String, dynamic>.from(payload);
    final String goodsIdRaw = (safePayload['goodsId'] ?? '').toString().trim();

    final SheinDraft draft;
    try {
      draft = SheinDraft.fromBridgePayload(safePayload);
    } on DraftValidationException {
      onCrawlStepFailed?.call();
      return _reply('invalid', 'بيانات المنتج غير مكتملة');
    }

    try {
      // 1. إضافة فورية
      final BridgeResult result = await _cartService.addToCart(draft, editingLineId: editingLineId);
      try { await Get.find<CartCounter>().onItemAdded(); } catch (_) {}

      // 2. جلب الصورة في الخلفية
      if (result.isOk && RegExp(r'^\d+$').hasMatch(goodsIdRaw)) {
        unawaited(_resolveImageLater(goodsIdRaw));
      }
      return result.toJson();
    } catch (e) {
      onCrawlStepFailed?.call();
      return _reply('error', 'تعذّرت الإضافة: $e');
    }
  }


  Future<Map<String, dynamic>> _handleAddBatchToCart(Map<String, dynamic> payload) async {
    final Object? rawItems = payload['items'];
    if (rawItems is! List || rawItems.isEmpty) {
      return _reply('invalid', 'قائمة المنتجات فارغة');
    }
    final List<SheinDraft> drafts = <SheinDraft>[];
    final List<String> missingImgGoodsIds = <String>[];
    int skipped = 0;

    for (final Object? entry in rawItems) {
      if (entry is! Map) {
        skipped++;
        continue;
      }
      final Map<String, dynamic> safePayload = Map<String, dynamic>.from(entry);
      try {
        final SheinDraft draft = SheinDraft.fromBridgePayload(safePayload);
        drafts.add(draft);
        if (draft.imageUrl.trim().isEmpty && RegExp(r'^\d+$').hasMatch(draft.goodsId)) {
          missingImgGoodsIds.add(draft.goodsId);
        }
      } catch (_) {
        skipped++;
      }
    }

    if (drafts.isEmpty) {
      return _reply('invalid', 'تعذر التحقق من بيانات المنتجات');
    }

    try {
      final BridgeResult result = await _cartService.addBatchToCart(drafts);
      try { await Get.find<CartCounter>().onItemAdded(); } catch (_) {}
      for (final String gid in missingImgGoodsIds.take(15)) {
        unawaited(_resolveImageLater(gid));
      }
      return <String, dynamic>{
        ...result.toJson(),
        'added': drafts.length,
        'failed': skipped,
      };
    } catch (e) {
      return _reply('error', 'تعذّرت الإضافة المجمعة: $e');
    }
  }

  Future<Map<String, dynamic>> _handleAddToCatalog(Map<String, dynamic> payload) async {
    final Map<String, dynamic> safePayload = Map<String, dynamic>.from(payload);
    final SheinDraft draft;
    try {
      draft = SheinDraft.fromBridgePayload(safePayload);
    } on DraftValidationException {
      return _reply('invalid', 'بيانات المنتج غير مكتملة');
    }
    if (onAddToCatalog == null) {
      return _reply('error', 'وضع النشر للكتالوج غير متاح');
    }
    try {
      return await onAddToCatalog!(draft);
    } catch (e) {
      return _reply('error', 'تعذّر فتح النشر للكتالوج: $e');
    }
  }

  Future<String> loadOverlayScript() async {
    return _scriptSource ??= await rootBundle.loadString(SheinWebConfig.scriptAssetPath);
  }

  Map<String, dynamic> _reply(String status, String message) => <String, dynamic>{'status': status, 'message': message};
}
