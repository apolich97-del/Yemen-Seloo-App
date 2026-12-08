import 'dart:math';

import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import '../../../core/models/app_settings.dart';
import '../../../core/services/refund_policy.dart';
import '../../../core/services/settings_service.dart';

import '../../../core/config/seloo_config.dart';
import '../../shein/domain/shein_draft.dart';
import '../domain/cart_item.dart';

class SelooCartService {
  AppSettings _liveSettings() => Get.isRegistered<SettingsService>()
      ? Get.find<SettingsService>().settings.value
      : const AppSettings();

  final GetStorage _box = GetStorage();

  static const String _cartKey = 'seloo_cart_items';
  static const String _orderSeqKey = 'seloo_order_seq';

  // تحميل وحفظ السلة
  List<CartItem> loadItems() {
    final List<dynamic>? rawList = _box.read<List<dynamic>>(_cartKey);
    if (rawList == null) return <CartItem>[];
    final List<CartItem> items = <CartItem>[];
    for (final dynamic raw in rawList) {
      if (raw is! Map) continue;
      try {
        items.add(CartItem.fromMap(Map<String, dynamic>.from(raw)));
      } catch (_) {
        // سطر تالف في التخزين لا يجب أن يُسقط السلة كلها
      }
    }
    return items;
  }

  /// حفظ الأسطر من خارج الخدمة (تغيير المنطقة مثلاً)
  Future<void> saveItems(List<CartItem> items) => _saveItems(items);

  Future<void> _saveItems(List<CartItem> items) async {
    await _box.write(_cartKey, items.map((CartItem e) => e.toMap()).toList());
  }

  // توليد lineId
  String _generateLineId() {
    return 'ln_${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}_${Random.secure().nextInt(0x7FFFFFFF).toRadixString(36)}';
  }

  // إضافة / تعديل منتج
  static String _cleanImage(String raw) {
    final String u = raw.trim();
    if (u.isEmpty) return '';
    final bool bad = RegExp(r'placeholder|loading|transparent|noimage|no_image|blank|grey|gray|/icon/', caseSensitive: false).hasMatch(u);
    if (bad) return '';
    String full = u;
    if (full.startsWith('//')) full = 'https:$full';
    if (!full.startsWith('http')) {
      final int host = full.indexOf('ltwebstatic.com');
      if (host >= 0) {
        full = 'https://img.ltwebstatic.com${full.substring(host + 'ltwebstatic.com'.length)}';
      } else {
        full = full.startsWith('/') ? 'https://img.ltwebstatic.com$full' : 'https://img.ltwebstatic.com/$full';
      }
    }
    return full;
  }

  /// يحدّث أسعار الأسطر الموجودة بسعر شي إن الحالي.
  /// [prices] مفتاحها goodsId وقيمتها (السعر الفعلي، سعر القائمة).
  /// يعيد عدد الأسطر التي تغيّر سعرها فعلاً.
  Future<int> applyPrices(
    Map<String, ({double price, double retail})> prices,
  ) async {
    if (prices.isEmpty) return 0;
    final List<CartItem> current = loadItems();
    int changed = 0;
    bool dirty = false;
    for (int i = 0; i < current.length; i++) {
      final CartItem item = current[i];
      final ({double price, double retail})? p = prices[item.goodsId];
      if (p == null || p.price <= 0) continue;
      if ((item.sourcePrice - p.price).abs() < 0.01 &&
          (item.retailPriceSar - p.retail).abs() < 0.01) {
        continue;
      }
      current[i] = item.copyWith(
        sourcePrice: p.price,
        retailPriceSar: p.retail,
      );
      changed++;
      dirty = true;
    }
    if (dirty) await saveItems(current);
    return changed;
  }

  Future<BridgeResult> addToCart(
    SheinDraft draft, {
    String? editingLineId,
  }) async {
    try {
      final List<CartItem> currentItems = loadItems();

      if (editingLineId != null) {
        final int index = currentItems.indexWhere((CartItem item) => item.lineId == editingLineId);
        if (index == -1) return BridgeResult.failure('error', 'لم يتم العثور على المنتج المراد تعديله.');

        final CartItem oldItem = currentItems[index];
        currentItems[index] = CartItem(
          lineId: oldItem.lineId,
          goodsId: draft.goodsId,
          title: draft.title.trim().isNotEmpty ? draft.title : oldItem.title,
          imageUrl: oldItem.imageUrl.trim().isNotEmpty ? oldItem.imageUrl : _cleanImage(draft.imageUrl),
          sourceUrl: draft.productUrl.trim().isNotEmpty ? draft.productUrl : oldItem.sourceUrl,
          sourcePrice: draft.sourcePrice > 0 ? draft.sourcePrice : oldItem.sourcePrice,
          retailPriceSar: draft.retailPriceSar > 0
              ? draft.retailPriceSar
              : oldItem.retailPriceSar,
          sourceCurrency: draft.sourceCurrency,
          exchangeRate: oldItem.exchangeRate,
          quantity: oldItem.quantity,
          color: draft.color.trim().isNotEmpty ? draft.color : oldItem.color,
          size: draft.size.trim().isNotEmpty ? draft.size : oldItem.size,
          options: draft.options.isNotEmpty ? draft.options : oldItem.options,
          sourceStore: draft.sourceStore,
          deliveryLocal: 0.0,
          sku: draft.sku.trim().isNotEmpty ? draft.sku : oldItem.sku,
          variantId: draft.variantId.trim().isNotEmpty ? draft.variantId : oldItem.variantId,
        );
      } else {
        // ⭐ البحث عن منتج مطابق (نفس الرقم، اللون، والمقاس) لدمج الكمية
        final int existingIndex = currentItems.indexWhere(
          (CartItem item) =>
              item.goodsId == draft.goodsId &&
              item.color.trim() == draft.color.trim() &&
              item.size.trim() == draft.size.trim(),
        );

        if (existingIndex != -1) {
          final CartItem oldItem = currentItems[existingIndex];
          int newQuantity = oldItem.quantity + draft.quantity;
          if (newQuantity > SelooConfig.maxQuantityPerLine) {
            newQuantity = SelooConfig.maxQuantityPerLine;
          }

          final Map<String, String> nextOpts = Map<String, String>.from(
            draft.options.isNotEmpty ? draft.options : oldItem.options,
          );
          final double nextWebPrice = draft.sourcePrice > 0
              ? draft.sourcePrice
              : oldItem.effectiveWebPrice;
          if (nextWebPrice > 0) {
            nextOpts['_webPriceSar'] = nextWebPrice.toStringAsFixed(2);
          }
          nextOpts['_priceMatchStatus'] = 'none';
          currentItems[existingIndex] = oldItem.copyWith(
            quantity: newQuantity,
            sourcePrice: draft.sourcePrice > 0 ? draft.sourcePrice : oldItem.sourcePrice,
            webPrice: nextWebPrice,
            options: nextOpts,
            imageUrl: oldItem.imageUrl.trim().isEmpty ? _cleanImage(draft.imageUrl) : oldItem.imageUrl,
            sku: oldItem.sku.trim().isEmpty && draft.sku.trim().isNotEmpty ? draft.sku.trim() : oldItem.sku,
          );
        } else {
          final CartItem newItem = CartItem(
            lineId: _generateLineId(),
            goodsId: draft.goodsId,
            title: draft.title,
            imageUrl: _cleanImage(draft.imageUrl),
            sourceUrl: draft.productUrl,
            sourcePrice: draft.sourcePrice,
            retailPriceSar: draft.retailPriceSar,
            sourceCurrency: draft.sourceCurrency,
            exchangeRate: _liveSettings().rateNorth,
            nonRefundable: SelooRefundPolicy.detectNonRefundable(draft.title),
            nonRefundableReason: SelooRefundPolicy.reasonFor(draft.title),
            quantity: draft.quantity,
            color: draft.color,
            size: draft.size,
            options: draft.options,
            sourceStore: draft.sourceStore,
            deliveryLocal: 0.0,
            sku: draft.sku,
            variantId: draft.variantId,
          );
          currentItems.add(newItem);
        }
      }

      await _saveItems(currentItems);
      return const BridgeResult(status: 'ok', message: 'تمت الإضافة بنجاح');
    } catch (e) {
      return BridgeResult.failure('error', 'حدث خطأ أثناء الإضافة: $e');
    }
  }


  Future<BridgeResult> addBatchToCart(List<SheinDraft> drafts) async {
    if (drafts.isEmpty) {
      return BridgeResult.failure('empty', 'لا توجد منتجات للإضافة');
    }
    try {
      final List<CartItem> currentItems = loadItems();
      int addedOrMerged = 0;

      for (final SheinDraft draft in drafts) {
        final int existingIndex = currentItems.indexWhere(
          (CartItem item) =>
              item.goodsId == draft.goodsId &&
              item.color.trim() == draft.color.trim() &&
              item.size.trim() == draft.size.trim(),
        );

        if (existingIndex != -1) {
          final CartItem oldItem = currentItems[existingIndex];
          int newQuantity = oldItem.quantity + draft.quantity;
          if (newQuantity > SelooConfig.maxQuantityPerLine) {
            newQuantity = SelooConfig.maxQuantityPerLine;
          }
          currentItems[existingIndex] = oldItem.copyWith(
            quantity: newQuantity,
            sourcePrice: draft.sourcePrice > 0 ? draft.sourcePrice : oldItem.sourcePrice,
            options: draft.options.isNotEmpty ? draft.options : oldItem.options,
            imageUrl: oldItem.imageUrl.trim().isEmpty ? _cleanImage(draft.imageUrl) : oldItem.imageUrl,
            sku: oldItem.sku.trim().isEmpty && draft.sku.trim().isNotEmpty ? draft.sku.trim() : oldItem.sku,
          );
          addedOrMerged++;
        } else {
          if (currentItems.length >= SelooConfig.maxLinesPerCart) {
            continue;
          }
          final CartItem newItem = CartItem(
            lineId: '${_generateLineId()}_$addedOrMerged',
            goodsId: draft.goodsId,
            title: draft.title,
            imageUrl: _cleanImage(draft.imageUrl),
            sourceUrl: draft.productUrl,
            sourcePrice: draft.sourcePrice,
            webPrice: draft.sourcePrice,
            sourceCurrency: draft.sourceCurrency,
            exchangeRate: _liveSettings().rateNorth,
            nonRefundable: SelooRefundPolicy.detectNonRefundable(draft.title),
            nonRefundableReason: SelooRefundPolicy.reasonFor(draft.title),
            quantity: draft.quantity,
            color: draft.color,
            size: draft.size,
            options: draft.options,
            sourceStore: draft.sourceStore,
            deliveryLocal: 0.0,
            sku: draft.sku,
            variantId: draft.variantId,
          );
          currentItems.add(newItem);
          addedOrMerged++;
        }
      }

      if (addedOrMerged == 0) {
        return BridgeResult.failure('limit', 'تم بلوغ الحد الأقصى للسطور في السلة.');
      }

      await _saveItems(currentItems);
      return BridgeResult(
        status: 'ok',
        message: 'تمت إضافة $addedOrMerged منتجاً بنجاح',
        cartCount: currentItems.length,
      );
    } catch (e) {
      return BridgeResult.failure('error', 'حدث خطأ أثناء الإضافة المجمعة: $e');
    }
  }

  Future<BridgeResult> updateLine(String lineId, int quantity) async {
    try {
      final List<CartItem> currentItems = loadItems();
      final int index = currentItems.indexWhere((CartItem item) => item.lineId == lineId);
      if (index == -1) return BridgeResult.failure('error', 'المنتج غير موجود.');

      if (quantity < 1 || quantity > SelooConfig.maxQuantityPerLine) {
        return BridgeResult.failure('error', 'الكمية يجب أن تكون بين 1 و ${SelooConfig.maxQuantityPerLine}');
      }

      currentItems[index] = currentItems[index].copyWith(quantity: quantity);
      await _saveItems(currentItems);
      return const BridgeResult(status: 'ok', message: 'تم التحديث');
    } catch (e) {
      return BridgeResult.failure('error', 'خطأ في التعديل: $e');
    }
  }

  /// ⭐ يضع الصورة الحقيقية دائماً حتى لو كانت هناك صورة قديمة خاطئة
  Future<bool> patchImage(String goodsId, String imageUrl) async {
    if (goodsId.isEmpty || imageUrl.trim().isEmpty) return false;
    try {
      final List<CartItem> items = loadItems();
      final int index = items.lastIndexWhere((CartItem e) => e.goodsId == goodsId);
      if (index == -1) return false;
      
      if (items[index].imageUrl == imageUrl.trim()) return false;
      
      items[index] = items[index].copyWith(imageUrl: imageUrl.trim());
      await _saveItems(items);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<BridgeResult> removeLine(String lineId) async {
    try {
      final List<CartItem> currentItems = loadItems();
      currentItems.removeWhere((CartItem item) => item.lineId == lineId);
      await _saveItems(currentItems);
      return const BridgeResult(status: 'ok', message: 'تم الحذف');
    } catch (e) {
      return BridgeResult.failure('error', 'خطأ في الحذف: $e');
    }
  }

  Future<BridgeResult> clear() async {
    try {
      await _box.remove(_cartKey);
      await _box.remove('seloo_last_share_url');
      return const BridgeResult(status: 'ok', message: 'تم التفريغ');
    } catch (e) {
      return BridgeResult.failure('error', 'خطأ في التفريغ: $e');
    }
  }

  Future<CartQuote> quote() async {
    final List<CartItem> items = loadItems();
    return calculateQuote(items, 'north');
  }

  Future<CartQuote> quoteFor(String region) async {
    final List<CartItem> items = loadItems();
    return calculateQuote(items, region);
  }

  CartQuote calculateQuote(List<CartItem> items, String region) {
    final s = _liveSettings();
    double exchangeRate = s.rateNorth;
    if (region == 'south') exchangeRate = s.rateSouth;
    if (region == 'saudi' || region == 'sar') exchangeRate = 1.0;
    if (region == 'usd') exchangeRate = 1.0 / (s.sarPerUsd > 0 ? s.sarPerUsd : 3.75);

    double itemsSubtotalSar = 0;
    int totalQuantity = 0;
    final int linesCount = items.length;

    for (final CartItem item in items) {
      itemsSubtotalSar += item.sourcePrice * item.quantity;
      totalQuantity += item.quantity;
    }

    double shippingSar = 0;
    if (itemsSubtotalSar < s.freeShippingThresholdSar) {
      shippingSar = totalQuantity * s.shippingPerPieceSar;
    }

    final double serviceFeeSar = s.serviceFeeSar;
    const double deliveryLocalSar = 0.0;

    final double itemsSubtotalLocal = itemsSubtotalSar * exchangeRate;
    final double shippingLocal = shippingSar * exchangeRate;
    final double serviceFeeLocal = serviceFeeSar * exchangeRate;
    final double deliveryLocal = deliveryLocalSar * exchangeRate;

    final double grandTotalLocal = itemsSubtotalLocal + shippingLocal + serviceFeeLocal + deliveryLocal;

    return CartQuote(
      itemsSubtotalLocal: itemsSubtotalLocal,
      shippingLocal: shippingLocal,
      serviceFeeLocal: serviceFeeLocal,
      discountLocal: 0.0,
      grandTotalLocal: grandTotalLocal,
      exchangeRate: exchangeRate,
      linesCount: linesCount,
      unitsCount: totalQuantity,
      deliveryLocal: deliveryLocal,
    );
  }

  String _buildOrderId(int sequence) {
    final DateTime now = DateTime.now();
    final String yy = (now.year % 100).toString().padLeft(2, '0');
    const List<String> monthCodes = <String>['JA','FE','MR','AP','MY','JN','JL','AU','SE','OC','NV','DE'];
    final String mm = monthCodes[now.month - 1];
    final int week = ((now.day - 1) ~/ 7) + 1;
    final String letter = String.fromCharCode(65 + ((sequence - 1) % 26));
    final String seq = (((sequence - 1) % 1000) + 1).toString().padLeft(3, '0');
    return 'YS$yy$mm$week-$letter$seq';
  }

  int _nextSequence() {
    final int last = _box.read<int>(_orderSeqKey) ?? 0;
    final int next = last + 1;
    _box.write(_orderSeqKey, next);
    return next;
  }

  Future<BridgeResult> submitOrder({
    required String contactPhone,
    required String addressLine,
    required String city,
    required double lat,
    required double lng,
    String region = 'north',
    double commissionPerPiece = 0.0,
    bool commissionApproved = false,
  }) async {
    try {
      final List<CartItem> items = loadItems();
      if (items.isEmpty) return BridgeResult.failure('error', 'السلة فارغة.');

      final CartQuote q = calculateQuote(items, region);
      final int totalPieces = items.fold<int>(0, (int sum, CartItem item) => sum + item.quantity);
      final bool hasCommission = commissionApproved && commissionPerPiece > 0;
      final double commissionTotalSar = hasCommission ? commissionPerPiece * totalPieces : 0.0;
      final double commissionTotalYer = commissionTotalSar * q.exchangeRate;
      final double finalTotalLocal = q.grandTotalLocal + (hasCommission ? commissionTotalYer : 0.0);

      final int seq = _nextSequence();
      final String orderId = _buildOrderId(seq);

      final List<dynamic> orders = _box.read<List<dynamic>>('seloo_orders') ?? <dynamic>[];
      orders.add(<String, dynamic>{
        'orderId': orderId,
        'contactPhone': contactPhone,
        'addressLine': addressLine,
        'city': city,
        'lat': lat,
        'lng': lng,
        'region': region,
        'items': items.map((CartItem item) => item.toMap()).toList(),
        'quote': <String, dynamic>{
          'itemsSubtotalLocal': q.itemsSubtotalLocal,
          'serviceFeeLocal': q.serviceFeeLocal,
          'shippingLocal': q.shippingLocal,
          'discountLocal': q.discountLocal,
          'grandTotalLocal': q.grandTotalLocal,
          'exchangeRate': q.exchangeRate,
          'linesCount': q.linesCount,
          'unitsCount': q.unitsCount,
          'deliveryLocal': q.deliveryLocal,
        },
        'commission': hasCommission ? <String, dynamic>{
                'perPieceSar': commissionPerPiece,
                'totalPieces': totalPieces,
                'totalSar': commissionTotalSar,
                'totalYer': commissionTotalYer,
                'exchangeRate': q.exchangeRate,
                'approved': true,
              } : null,
        'amountDueToAgent': hasCommission ? commissionTotalYer : 0.0,
        'finalTotalLocal': finalTotalLocal,
        'status': 'pending',
        'createdAt': DateTime.now().toUtc().toIso8601String(),
      });

      await _box.write('seloo_orders', orders);
      await clear();

      return BridgeResult(
        status: 'ok',
        message: hasCommission ? 'تم إنشاء الطلب مع العمولة' : 'تم إنشاء الطلب',
        orderId: orderId,
      );
    } catch (e) {
      return BridgeResult.failure('error', 'تعذّر إنشاء الطلب: $e');
    }
  }
}
