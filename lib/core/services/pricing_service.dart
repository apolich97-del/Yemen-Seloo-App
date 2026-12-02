import '../models/app_settings.dart';
import '../models/cart.dart';
import '../models/currency.dart';
import '../models/order.dart';

/// نتيجة تقدير السعر — تُعرض في شاشة الملخص، وتوحّد أسعار الصرف (سعودي / دولار / شمال / جنوب).
class PriceEstimate {
  final double subtotalSar;
  final double shippingFeeSar;
  final double serviceFeeSar;
  final double deliveryFeeSar;
  final double deliveryLocal;
  final double discountSar;
  final double totalSar;
  final double totalLocal;
  final AppCurrency currency;
  final double rate;
  final CurrencyMatrix matrix;
  final String couponCode;
  final String? couponError;
  final double eligibleSubtotalSar;
  final int excludedItemsCount;
  final Map<String, double> itemDiscounts;

  const PriceEstimate({
    required this.subtotalSar,
    required this.shippingFeeSar,
    required this.serviceFeeSar,
    required this.deliveryFeeSar,
    required this.deliveryLocal,
    required this.discountSar,
    required this.totalSar,
    required this.totalLocal,
    required this.currency,
    required this.rate,
    required this.matrix,
    this.couponCode = '',
    this.couponError,
    this.eligibleSubtotalSar = 0,
    this.excludedItemsCount = 0,
    this.itemDiscounts = const <String, double>{},
  });

  bool get shippingIsFree => shippingFeeSar == 0;
  double localOf(num sar) => roundMoney(sar * rate, currency);
}


class MissingItemNetRefund {
  final double grossSar;
  final double discountShareSar;
  final double netRefundSar;
  final bool exactItemMatch;
  const MissingItemNetRefund({
    required this.grossSar,
    required this.discountShareSar,
    required this.netRefundSar,
    this.exactItemMatch = false,
  });
}

class PricingService {
  static final RegExp _flashSalePattern = RegExp(
    r'عرض\s*سريع|فلاش|تخفيض|خصم|تصفية|flash|sale|clearance|deal',
    caseSensitive: false,
  );

  static bool isCartLineExcluded(CartLine line, Coupon coupon) {
    if (line.isFlashOrExcluded) return true;
    final titleLower = line.titleAr.toLowerCase();
    if (coupon.excludeDiscountedItems && _flashSalePattern.hasMatch(titleLower)) {
      return true;
    }
    for (final kw in coupon.excludedKeywords) {
      final k = kw.trim().toLowerCase();
      if (k.isNotEmpty && titleLower.contains(k)) return true;
    }
    if (coupon.includedCategories.isNotEmpty) {
      final matched = coupon.includedCategories.any((cat) {
        final c = cat.trim().toLowerCase();
        return c.isNotEmpty &&
            (titleLower.contains(c) || line.sellerType.toLowerCase().contains(c));
      });
      if (!matched) return true;
    }
    return false;
  }

  /// توزيع الخصم على البنود المشمولة بالهللة (largest-remainder) بحيث مجموع الأنصبة = الخصم بدقة.
  static Map<String, double> allocateDiscountProRata(
    List<CartLine> eligibleLines,
    double totalDiscountSar,
  ) {
    final out = <String, double>{};
    if (eligibleLines.isEmpty || totalDiscountSar <= 0) {
      for (final l in eligibleLines) {
        out[l.variantKey] = 0;
      }
      return out;
    }

    final bases = eligibleLines
        .map((l) => (l.lineTotalSar * 100).round().clamp(0, 999999999))
        .toList();
    final sumBase = bases.fold<int>(0, (s, b) => s + b);
    final totalHalalas =
        (totalDiscountSar * 100).round().clamp(0, sumBase > 0 ? sumBase : 0);

    if (sumBase <= 0 || totalHalalas <= 0) {
      for (final l in eligibleLines) {
        out[l.variantKey] = 0;
      }
      return out;
    }

    final allocs = List<int>.filled(eligibleLines.length, 0);
    final rems = <({int idx, double rem})>[];
    int assigned = 0;
    for (int i = 0; i < eligibleLines.length; i++) {
      final exact = (totalHalalas * bases[i]) / sumBase;
      final fl = exact.floor();
      allocs[i] = fl;
      assigned += fl;
      rems.add((idx: i, rem: exact - fl));
    }

    int left = totalHalalas - assigned;
    rems.sort((a, b) {
      final c = b.rem.compareTo(a.rem);
      return c != 0 ? c : a.idx.compareTo(b.idx);
    });
    for (final r in rems) {
      if (left <= 0) break;
      if (allocs[r.idx] < bases[r.idx]) {
        allocs[r.idx] += 1;
        left -= 1;
      }
    }
    for (int i = 0; i < eligibleLines.length; i++) {
      out[eligibleLines[i].variantKey] = allocs[i] / 100.0;
    }
    return out;
  }


  /// حساب صافي تعويض القطعة الناقصة بعد خصم نصيبها من الكوبون (Pro-Rata بالهللة)
  /// حتى لا يُعوض العميل بالسعر الإجمالي قبل الكوبون عن قطعة أخذت خصماً.
  static MissingItemNetRefund computeNetMissingRefund({
    Order? order,
    required double unitPriceSar,
    required int missingQty,
    String productCode = '',
    String description = '',
    int? itemIndex,
  }) {
    final qty = missingQty > 0 ? missingQty : 1;
    final cleanCode = productCode.trim().toLowerCase();
    double resolvedUnitSar = unitPriceSar > 0 ? unitPriceSar : 0.0;
    OrderItem? matchedItem;

    if (order != null && order.items.isNotEmpty) {
      if (itemIndex != null && itemIndex >= 0 && itemIndex < order.items.length) {
        matchedItem = order.items[itemIndex];
      }
      if (matchedItem == null && cleanCode.isNotEmpty) {
        for (final it in order.items) {
          final skuLower = it.sku.trim().toLowerCase();
          final gidLower = it.goodsId.trim().toLowerCase();
          final vkLower = it.variantKey.trim().toLowerCase();
          if ((vkLower.isNotEmpty && vkLower == cleanCode) ||
              (skuLower.isNotEmpty && skuLower == cleanCode) ||
              (gidLower.isNotEmpty && gidLower == cleanCode)) {
            matchedItem = it;
            break;
          }
        }
      }
      if (matchedItem == null && description.trim().isNotEmpty) {
        final dLower = description.trim().toLowerCase();
        for (final it in order.items) {
          if (it.title.trim().toLowerCase() == dLower) {
            matchedItem = it;
            break;
          }
        }
      }
      if (resolvedUnitSar <= 0 && matchedItem != null) {
        resolvedUnitSar = matchedItem.unitPriceSar;
      }
    }

    final grossSar = roundMoney(resolvedUnitSar * qty, AppCurrency.sar);
    if (grossSar <= 0 || order == null || order.discountSar <= 0) {
      return MissingItemNetRefund(
        grossSar: grossSar,
        discountShareSar: 0,
        netRefundSar: grossSar,
      );
    }

    // 1) البحث أولاً في خريطة itemDiscounts المحفوظة بالطلب
    if (order.itemDiscounts.isNotEmpty && matchedItem != null) {
      double? lineTotalDiscount;
      final vk = matchedItem.variantKey.trim();
      if (vk.isNotEmpty && order.itemDiscounts.containsKey(vk)) {
        lineTotalDiscount = order.itemDiscounts[vk];
      } else {
        final gid = matchedItem.goodsId.trim();
        for (final entry in order.itemDiscounts.entries) {
          if (gid.isNotEmpty && entry.key.startsWith('$gid|')) {
            lineTotalDiscount = entry.value;
            break;
          }
        }
      }
      if (lineTotalDiscount != null) {
        final lineQty = matchedItem.qty > 0 ? matchedItem.qty : 1;
        final share = roundMoney(
          (lineTotalDiscount * (qty.clamp(1, lineQty) / lineQty))
              .clamp(0.0, grossSar),
          AppCurrency.sar,
        );
        final net = roundMoney(
          (grossSar - share).clamp(0.0, grossSar),
          AppCurrency.sar,
        );
        return MissingItemNetRefund(
          grossSar: grossSar,
          discountShareSar: share,
          netRefundSar: net,
          exactItemMatch: true,
        );
      }
    }

    // 2) قطعة مستثناة (فلاش/تصفية) لم يدخل عليها خصم أصلاً -> تُرد 100%
    if (matchedItem != null && matchedItem.isFlashOrExcluded) {
      return MissingItemNetRefund(
        grossSar: grossSar,
        discountShareSar: 0,
        netRefundSar: grossSar,
      );
    }

    // 3) التناسب الاحتياطي على الأساس المؤهل (أو المجموع الفرعي)
    final baseSar = order.eligibleSubtotalSar > 0
        ? order.eligibleSubtotalSar
        : order.subtotalSar;
    if (baseSar <= 0) {
      return MissingItemNetRefund(
        grossSar: grossSar,
        discountShareSar: 0,
        netRefundSar: grossSar,
      );
    }
    final ratio = (order.discountSar / baseSar).clamp(0.0, 1.0);
    final share = roundMoney(grossSar * ratio, AppCurrency.sar);
    final net = roundMoney((grossSar - share).clamp(0.0, grossSar), AppCurrency.sar);
    return MissingItemNetRefund(
      grossSar: grossSar,
      discountShareSar: share,
      netRefundSar: net,
    );
  }

  PriceEstimate estimate({
    required List<CartLine> lines,
    required AppCurrency currency,
    required AppSettings settings,
    Coupon? coupon,
    int userUsedCount = 0,
  }) {
    final subtotal = lines.fold<double>(0, (s, l) => s + l.lineTotalSar);
    final units = lines.fold<int>(0, (s, l) => s + l.qty);

    final shipping = subtotal >= settings.freeShippingThresholdSar
        ? 0.0
        : roundMoney(units * settings.shippingPerPieceSar, AppCurrency.sar);
    final serviceFee = roundMoney(settings.serviceFeeSar, AppCurrency.sar);

    final rate0 = settings.rateFor(currency.key);
    final deliveryLocal = settings.deliveryFeeLocalFor(currency.key);
    final delivery = rate0 > 0
        ? roundMoney(deliveryLocal / rate0, AppCurrency.sar)
        : 0.0;

    var discount = 0.0;
    var eligibleSubtotal = subtotal;
    var excludedCount = 0;
    var itemDiscounts = const <String, double>{};
    String? couponError;
    String appliedCode = '';

    if (coupon != null) {
      final expired =
          coupon.expiresAt != null && coupon.expiresAt!.isBefore(DateTime.now());
      if (!coupon.active) {
        couponError = 'الكود غير مُفعّل';
      } else if (expired) {
        couponError = 'انتهت صلاحية الكود';
      } else if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
        couponError = 'تم الوصول للحد الأقصى لاستخدام هذا الكوبون';
      } else if (coupon.maxUsesPerUser > 0 &&
          userUsedCount >= coupon.maxUsesPerUser) {
        couponError = 'تجاوزت الحد المسموح لاستخدام هذا الكوبون لحسابك';
      } else if (coupon.maxItems > 0 && lines.length > coupon.maxItems) {
        couponError =
            'عدد أصناف السلة يتجاوز الحد المسموح (${coupon.maxItems})';
      } else if (coupon.maxQtyPerSku > 0 &&
          lines.any((l) => l.qty > coupon.maxQtyPerSku)) {
        couponError =
            'الكمية القصوى لكل منتج بهذا الكوبون هي ${coupon.maxQtyPerSku}';
      } else {
        final eligibleLines = <CartLine>[];
        for (final l in lines) {
          if (isCartLineExcluded(l, coupon)) {
            excludedCount++;
          } else {
            eligibleLines.add(l);
          }
        }
        eligibleSubtotal = roundMoney(
          eligibleLines.fold<double>(0, (s, l) => s + l.lineTotalSar),
          AppCurrency.sar,
        );
        if (eligibleLines.isEmpty || eligibleSubtotal <= 0) {
          couponError = 'لا توجد قطع مشمولة بهذا الكوبون في السلة';
        } else if (coupon.minOrderSar > 0 &&
            eligibleSubtotal < coupon.minOrderSar) {
          final missing =
              roundMoney(coupon.minOrderSar - eligibleSubtotal, AppCurrency.sar);
          couponError =
              'قيمة القطع المشمولة أقل من الحد الأدنى للكوبون — ينقص ${missing.toStringAsFixed(2)} ر.س';
        } else {
          discount = coupon.isPercent
              ? eligibleSubtotal * (coupon.value / 100.0)
              : coupon.value;
          if (coupon.maxDiscountSar > 0 && discount > coupon.maxDiscountSar) {
            discount = coupon.maxDiscountSar;
          }
          if (discount > eligibleSubtotal) discount = eligibleSubtotal;
          discount = roundMoney(discount, AppCurrency.sar);
          itemDiscounts = allocateDiscountProRata(eligibleLines, discount);
          appliedCode = coupon.code;
        }
      }
    }

    final baseTotalSar =
        (subtotal + shipping + serviceFee - discount).clamp(0.0, 99999999.0);
    final totalSar =
        roundMoney(baseTotalSar + delivery, AppCurrency.sar);
    final totalLocal = roundMoney(
      baseTotalSar * rate0 + deliveryLocal,
      currency,
    );

    final matrix = settings.matrixForSar(totalSar);

    return PriceEstimate(
      subtotalSar: subtotal,
      shippingFeeSar: shipping,
      serviceFeeSar: serviceFee,
      deliveryFeeSar: delivery,
      deliveryLocal: deliveryLocal,
      discountSar: roundMoney(discount, AppCurrency.sar),
      totalSar: totalSar,
      totalLocal: totalLocal,
      currency: currency,
      rate: rate0,
      matrix: matrix,
      couponCode: appliedCode,
      couponError: couponError,
      eligibleSubtotalSar: eligibleSubtotal,
      excludedItemsCount: excludedCount,
      itemDiscounts: itemDiscounts,
    );
  }
}
