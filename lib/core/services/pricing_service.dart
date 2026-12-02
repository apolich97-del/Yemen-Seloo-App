import '../models/app_settings.dart';
import '../models/cart.dart';
import '../models/currency.dart';
import '../models/order.dart';

class KsaShipmentWeight {
  final String id;
  final int pieces;
  const KsaShipmentWeight({required this.id, required this.pieces});
}

class KsaTripAllocation {
  final Map<String, double> costByShipmentIdSar;
  final double costPerPieceSar;
  final int totalPieces;
  const KsaTripAllocation({
    required this.costByShipmentIdSar,
    required this.costPerPieceSar,
    required this.totalPieces,
  });
}

class CourierCashNetSummary {
  final double grossCollected;
  final double commissionAmount;
  final double netHandoverAmount;
  const CourierCashNetSummary({
    required this.grossCollected,
    required this.commissionAmount,
    required this.netHandoverAmount,
  });
}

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

  /// توزيع تكلفة رحلة الشحن الخارجي (السعودية ← اليمن) آلياً بدقة الهللة
  /// حسب عدد القطع (`by_pieces`) أو بالتساوي (`equal`) مع حفظ المجموع بالهللة.
  static KsaTripAllocation allocateKsaTripCosts({
    required double totalCostSar,
    required List<KsaShipmentWeight> shipments,
    String mode = 'by_pieces',
  }) {
    if (shipments.isEmpty) {
      return const KsaTripAllocation(
        costByShipmentIdSar: {},
        costPerPieceSar: 0,
        totalPieces: 0,
      );
    }
    final totalPieces =
        shipments.fold<int>(0, (s, e) => s + (e.pieces > 0 ? e.pieces : 0));
    final cleanCost = totalCostSar > 0 ? totalCostSar : 0.0;
    final totalHalala = (cleanCost * 100).round();
    if (totalHalala <= 0) {
      return KsaTripAllocation(
        costByShipmentIdSar: {for (final s in shipments) s.id: 0.0},
        costPerPieceSar: 0.0,
        totalPieces: totalPieces,
      );
    }

    final weights = <int>[];
    for (final s in shipments) {
      weights.add(mode == 'equal' ? 1 : (s.pieces > 0 ? s.pieces : 1));
    }
    final weightSum = weights.fold<int>(0, (a, b) => a + b);
    final safeDenom = weightSum > 0 ? weightSum : shipments.length;

    final rawShares = List<double>.generate(
      shipments.length,
      (i) => (totalHalala * weights[i]) / safeDenom,
    );
    final floorShares = rawShares.map((v) => v.floor()).toList();
    var remainder = totalHalala - floorShares.fold<int>(0, (a, b) => a + b);

    final idxByRem = List<int>.generate(shipments.length, (i) => i)
      ..sort((a, b) =>
          (rawShares[b] - floorShares[b]).compareTo(rawShares[a] - floorShares[a]));
    for (var i = 0; i < idxByRem.length && remainder > 0; i++) {
      floorShares[idxByRem[i]] += 1;
      remainder -= 1;
    }

    final map = <String, double>{};
    for (var i = 0; i < shipments.length; i++) {
      map[shipments[i].id] = floorShares[i] / 100.0;
    }
    final perPiece = totalPieces > 0
        ? ((cleanCost / totalPieces) * 100).round() / 100.0
        : 0.0;
    return KsaTripAllocation(
      costByShipmentIdSar: map,
      costPerPieceSar: perPiece,
      totalPieces: totalPieces,
    );
  }

  /// حاسبة الكاش وخصم عمولة المندوب تلقائياً: الصافي المستحق توريده للخزينة.
  static CourierCashNetSummary computeCourierCashNet({
    required double collectedAmount,
    double commissionAmount = 0,
    double commissionRate = 0,
  }) {
    final gross = collectedAmount > 0 ? collectedAmount : 0.0;
    var comm = commissionAmount > 0
        ? commissionAmount
        : (commissionRate > 0 ? gross * (commissionRate / 100.0) : 0.0);
    if (comm < 0) comm = 0.0;
    if (comm > gross) comm = gross;
    final roundedGross = (gross * 100).round() / 100.0;
    final roundedComm = (comm * 100).round() / 100.0;
    final roundedNet = ((roundedGross - roundedComm).clamp(0.0, roundedGross) * 100).round() / 100.0;
    return CourierCashNetSummary(
      grossCollected: roundedGross,
      commissionAmount: roundedComm,
      netHandoverAmount: roundedNet,
    );
  }
}
