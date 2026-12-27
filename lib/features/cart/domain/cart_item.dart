import 'dart:convert';
import '../../../core/services/refund_policy.dart';

/// عنصر سلة واحد — يخزّن بيانات المنتج القادمة من SHEIN أو الكتالوج.
class CartItem {
  CartItem({
    required this.lineId,
    required this.goodsId,
    required this.title,
    required this.imageUrl,
    required this.sourceUrl,
    required this.sourcePrice,
    required this.sourceCurrency,
    required this.exchangeRate,
    required this.quantity,
    this.color = '',
    this.size = '',
    this.options = const <String, String>{},
    this.sourceStore = 'SHEIN',
    this.deliveryLocal = 0.0,
    this.sku = '',
    this.variantId = '',
    this.nonRefundable = false,
    this.nonRefundableReason = '',
    this.retailPriceSar = 0,
    this.marketerUid = '',
    this.catalogId = '',
    double? webPrice,
  }) : webPrice = (webPrice != null && webPrice > 0) ? webPrice : sourcePrice;

  final String lineId;
  final String goodsId;
  final String title;
  final String imageUrl;
  final String sourceUrl;
  final double sourcePrice;
  final String sourceCurrency;
  final double exchangeRate;
  final int quantity;
  final String color;
  final String size;
  final Map<String, String> options;
  final String sourceStore;
  final double deliveryLocal;
  final String sku;
  final String variantId;
  final bool nonRefundable;
  final String nonRefundableReason;
  final String marketerUid;
  final String catalogId;

  bool get isNonRefundable =>
      nonRefundable || SelooRefundPolicy.detectNonRefundable(title);

  String get effectiveNonRefundableReason =>
      SelooRefundPolicy.reasonFor(title, '', nonRefundableReason);

  /// سعر القائمة قبل الخصم (لعرضه مشطوباً). صفر = لا خصم معروف.
  final double retailPriceSar;

  /// سعر الويب المستورد قبل مطابقة تطبيق شي إن (يُحفظ منفصلاً للمقارنة والتدقيق).
  final double webPrice;

  double get effectiveWebPrice {
    if (webPrice > 0) return webPrice;
    final double? optWeb = double.tryParse(
      options['_webPriceSar'] ?? options['_webPriceBeforeMatchSar'] ?? '',
    );
    if (optWeb != null && optWeb > 0) return optWeb;
    return sourcePrice;
  }

  String get priceMatchStatus {
    final String raw = (options['_priceMatchStatus'] ?? '').trim();
    if (raw.isNotEmpty) return raw;
    if ((options['_priceSource'] ?? '').trim() == 'app_screenshot_matched') {
      return 'matched';
    }
    return 'none';
  }

  bool get isPriceMatched =>
      priceMatchStatus == 'matched' || priceMatchStatus == 'confirmed_manually';

  bool get isAwaitingPriceConfirmation =>
      priceMatchStatus == 'pending_confirmation';

  bool get needsAppPriceMatch =>
      sourceStore.toUpperCase() == 'SHEIN' && priceMatchStatus == 'none';

  double get priceMatchScore =>
      double.tryParse((options['_priceMatchScore'] ?? '').trim()) ?? 0.0;

  String get priceMatchDecision => (options['_priceMatchDecision'] ?? '').trim();
  String get priceMatchReason => (options['_priceMatchReason'] ?? '').trim();
  String get priceMatchNote => (options['_priceMatchNote'] ?? '').trim();
  bool get isLimitedStock => options['_isLimitedStock'] == 'true';
  String get stockHint => (options['_stockHint'] ?? '').trim();

  bool get hasDiscount => retailPriceSar > sourcePrice + 0.01;

  double get unitPriceLocal => sourcePrice * exchangeRate;
  double get lineTotalLocal => unitPriceLocal * quantity;

  CartItem copyWith({
    String? lineId,
    String? goodsId,
    String? title,
    String? imageUrl,
    String? sourceUrl,
    double? sourcePrice,
    String? sourceCurrency,
    double? exchangeRate,
    int? quantity,
    String? color,
    String? size,
    Map<String, String>? options,
    String? sourceStore,
    double? deliveryLocal,
    String? sku,
    String? variantId,
    bool? nonRefundable,
    String? nonRefundableReason,
    double? retailPriceSar,
    String? marketerUid,
    String? catalogId,
    double? webPrice,
  }) {
    return CartItem(
      lineId: lineId ?? this.lineId,
      goodsId: goodsId ?? this.goodsId,
      title: title ?? this.title,
      imageUrl: imageUrl ?? this.imageUrl,
      sourceUrl: sourceUrl ?? this.sourceUrl,
      sourcePrice: sourcePrice ?? this.sourcePrice,
      sourceCurrency: sourceCurrency ?? this.sourceCurrency,
      exchangeRate: exchangeRate ?? this.exchangeRate,
      quantity: quantity ?? this.quantity,
      color: color ?? this.color,
      size: size ?? this.size,
      options: options ?? this.options,
      sourceStore: sourceStore ?? this.sourceStore,
      deliveryLocal: deliveryLocal ?? this.deliveryLocal,
      sku: sku ?? this.sku,
      variantId: variantId ?? this.variantId,
      nonRefundable: nonRefundable ?? this.nonRefundable,
      nonRefundableReason: nonRefundableReason ?? this.nonRefundableReason,
      retailPriceSar: retailPriceSar ?? this.retailPriceSar,
      marketerUid: marketerUid ?? this.marketerUid,
      catalogId: catalogId ?? this.catalogId,
      webPrice: webPrice ?? this.webPrice,
    );
  }

  Map<String, dynamic> toMap() {
    return <String, dynamic>{
      'lineId': lineId,
      'goodsId': goodsId,
      'title': title,
      'imageUrl': imageUrl,
      'sourceUrl': sourceUrl,
      'sourcePrice': sourcePrice,
      'sourceCurrency': sourceCurrency,
      'exchangeRate': exchangeRate,
      'quantity': quantity,
      'color': color,
      'size': size,
      'options': jsonEncode(options),
      'sourceStore': sourceStore,
      'deliveryLocal': deliveryLocal,
      'sku': sku,
      'variantId': variantId,
      'nonRefundable': nonRefundable,
      'nonRefundableReason': nonRefundableReason,
      'retailPriceSar': retailPriceSar,
      if (marketerUid.isNotEmpty) 'marketerUid': marketerUid,
      if (catalogId.isNotEmpty) 'catalogId': catalogId,
      'web_price': effectiveWebPrice,
    };
  }

  factory CartItem.fromMap(Map<String, dynamic> map) {
    return CartItem(
      lineId: map['lineId'] as String? ?? '',
      goodsId: map['goodsId'] as String? ?? '',
      title: map['title'] as String? ?? '',
      imageUrl: map['imageUrl'] as String? ?? '',
      sourceUrl: map['sourceUrl'] as String? ?? '',
      sourcePrice: (map['sourcePrice'] as num?)?.toDouble() ?? 0.0,
      sourceCurrency: map['sourceCurrency'] as String? ?? 'SAR',
      exchangeRate: (map['exchangeRate'] as num?)?.toDouble() ?? 1.0,
      quantity: (map['quantity'] as num?)?.toInt() ?? 1,
      color: map['color'] as String? ?? '',
      size: map['size'] as String? ?? '',
      options: map['options'] != null
          ? Map<String, String>.from(
              jsonDecode(map['options'] as String) as Map<String, dynamic>,
            )
          : <String, String>{},
      sourceStore: map['sourceStore'] as String? ?? 'SHEIN',
      deliveryLocal: (map['deliveryLocal'] as num?)?.toDouble() ?? 0.0,
      sku: map['sku'] as String? ?? '',
      variantId: map['variantId'] as String? ?? '',
      nonRefundable: (map['nonRefundable'] as bool?) ?? false,
      nonRefundableReason: map['nonRefundableReason'] as String? ?? '',
      retailPriceSar: (map['retailPriceSar'] as num?)?.toDouble() ?? 0.0,
      marketerUid: (map['marketerUid'] ?? '').toString().trim(),
      catalogId: (map['catalogId'] ?? '').toString().trim(),
      webPrice: ((map['web_price'] ?? map['webPriceSar']) as num?)?.toDouble(),
    );
  }

  factory CartItem.fromFirestore(Map<String, dynamic> data) {
    return CartItem.fromMap(data);
  }
}

/// ملخص التسعير القادم من الخدمة.
class CartQuote {
  CartQuote({
    required this.itemsSubtotalLocal,
    required this.serviceFeeLocal,
    required this.shippingLocal,
    required this.discountLocal,
    required this.grandTotalLocal,
    required this.linesCount,
    required this.unitsCount,
    required this.deliveryLocal,
    this.exchangeRate = 1.0,
  });

  final double itemsSubtotalLocal;
  final double serviceFeeLocal;
  final double shippingLocal;
  final double discountLocal;
  final double grandTotalLocal;
  final double exchangeRate;
  final int linesCount;
  final int unitsCount;
  final double deliveryLocal;
}
