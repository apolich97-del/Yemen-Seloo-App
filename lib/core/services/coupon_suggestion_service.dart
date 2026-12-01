import '../models/manager_ops.dart';

/// سبب استبعاد قطعة واحدة من كوبون معيّن، بلغة يفهمها الموظف.
class CouponExclusion {
  const CouponExclusion({
    required this.title,
    required this.reasonAr,
    this.imageUrl = '',
    this.goodsId = '',
  });

  final String title;
  final String reasonAr;
  final String imageUrl;
  final String goodsId;
}

/// تقييم كوبون واحد على سلة محددة، مع أرقامه وأسباب استبعاده.
class CouponCandidate {
  const CouponCandidate({
    required this.coupon,
    required this.eligibleSubtotalSar,
    required this.discountSar,
    required this.payableSar,
    required this.meetsMin,
    required this.missingToMinSar,
    required this.eligibleCount,
    required this.excludedCount,
    required this.exclusions,
    this.isBest = false,
  });

  final SheinCouponEntry coupon;
  final double eligibleSubtotalSar;
  final double discountSar;
  final double payableSar;
  final bool meetsMin;
  final double missingToMinSar;
  final int eligibleCount;
  final int excludedCount;
  final List<CouponExclusion> exclusions;
  final bool isBest;

  /// النسبة الفعلية بعد السقف، وهي الرقم الذي يجب أن يقارن به الموظف.
  double get effectivePercent =>
      eligibleSubtotalSar <= 0 ? 0 : (discountSar / eligibleSubtotalSar) * 100;

  /// هل يحتاج الكوبون دعماً بمبلغ إضافي ليعمل؟
  bool get needsTopUp => !meetsMin && missingToMinSar > 0.009;

  String get codeLabel =>
      coupon.couponCode.trim().isNotEmpty
          ? coupon.couponCode.trim()
          : coupon.discountLabel;

  /// سطر جاهز للعرض في بطاقة «أفضل كوبون».
  String get headlineAr {
    if (discountSar <= 0.009) {
      return needsTopUp
          ? 'يحتاج إضافة ${missingToMinSar.toStringAsFixed(2)} ر.س ليعمل'
          : 'لا يوفّر شيئاً على هذه السلة';
    }
    return 'يوفّر ${discountSar.toStringAsFixed(2)} ر.س '
        '(${effectivePercent.toStringAsFixed(1)}%)';
  }
}

/// نتيجة الاقتراح: كل الكوبونات مرتبة، وأفضلها موسوم.
class CouponSuggestionResult {
  const CouponSuggestionResult({
    required this.ranked,
    required this.best,
    required this.cartTotalSar,
    required this.itemCount,
    required this.accountCode,
  });

  final List<CouponCandidate> ranked;
  final CouponCandidate? best;
  final double cartTotalSar;
  final int itemCount;
  final String accountCode;

  bool get hasSuggestion => best != null && best!.discountSar > 0.009;

  /// أعلى توفير ممكن من كوبون واحد، لعرض الفرق أمام خطة التقسيم.
  double get bestDiscountSar => best?.discountSar ?? 0;
}

/// يقترح الكوبونات المناسبة لسلة محددة، ويرتبها بالتوفير الفعلي لا بالنسبة المعلنة.
class CouponSuggestionService {
  CouponSuggestionService._();

  static String _defaultKey(ShipmentItemLink item) =>
      '${item.orderId}_${item.itemIndex}_${item.goodsId}';

  static CouponSuggestionResult suggestForItems(
    List<ShipmentItemLink> items,
    List<SheinCouponEntry> coupons, {
    String accountCode = '',
    Set<String> forcedIncludeKeys = const <String>{},
    Set<String> manualRejectedKeys = const <String>{},
    String Function(ShipmentItemLink item)? keyOf,
    int maxExclusionsPerCoupon = 6,
  }) {
    final String Function(ShipmentItemLink) key = keyOf ?? _defaultKey;
    final double cartTotal =
        items.fold<double>(0, (double s, ShipmentItemLink it) => s + it.lineTotalSar);

    final List<SheinCouponEntry> usable = coupons
        .where((SheinCouponEntry c) => c.active && !c.isShippingCoupon)
        .where((SheinCouponEntry c) =>
            accountCode.trim().isEmpty ||
            c.accountCode.trim().isEmpty ||
            c.accountCode.trim() == accountCode.trim())
        .toList();

    final List<CouponCandidate> ranked = <CouponCandidate>[];
    for (final SheinCouponEntry c in usable) {
      double eligible = 0;
      int okCount = 0;
      int noCount = 0;
      final List<CouponExclusion> exclusions = <CouponExclusion>[];

      for (final ShipmentItemLink it in items) {
        final String k = key(it);
        if (manualRejectedKeys.contains(k)) {
          noCount++;
          if (exclusions.length < maxExclusionsPerCoupon) {
            exclusions.add(CouponExclusion(
              title: it.title,
              reasonAr: 'استبعدتها أنت يدوياً',
              imageUrl: it.imageUrl,
              goodsId: it.goodsId,
            ));
          }
          continue;
        }
        if (forcedIncludeKeys.contains(k)) {
          eligible += it.lineTotalSar;
          okCount++;
          continue;
        }
        final ({bool eligible, int stage, String reasonAr}) chk =
            c.evaluateItemEligibility(it);
        if (chk.eligible) {
          eligible += it.lineTotalSar;
          okCount++;
        } else {
          noCount++;
          if (exclusions.length < maxExclusionsPerCoupon) {
            exclusions.add(CouponExclusion(
            title: it.title,
            reasonAr: chk.reasonAr,
            imageUrl: it.imageUrl,
            goodsId: it.goodsId,
          ));
          }
        }
      }

      final CouponEval ev = c.evaluateFor(eligible);
      final double discount = ev.netSavingsSar <= 0 ? 0 : ev.netSavingsSar;
      ranked.add(CouponCandidate(
        coupon: c,
        eligibleSubtotalSar: eligible,
        discountSar: discount,
        payableSar: eligible - discount,
        meetsMin: ev.meetsMin,
        missingToMinSar: ev.missingToMinSar,
        eligibleCount: okCount,
        excludedCount: noCount,
        exclusions: exclusions,
      ));
    }

    ranked.sort((CouponCandidate a, CouponCandidate b) {
      final int bySave = b.discountSar.compareTo(a.discountSar);
      if (bySave != 0) return bySave;
      final int byPriority = a.coupon.priority.compareTo(b.coupon.priority);
      if (byPriority != 0) return byPriority;
      final int byMin = a.coupon.minSpendSar.compareTo(b.coupon.minSpendSar);
      if (byMin != 0) return byMin;
      return a.codeLabel.compareTo(b.codeLabel);
    });

    CouponCandidate? best;
    if (ranked.isNotEmpty && ranked.first.discountSar > 0.009) {
      best = ranked.first;
      ranked[0] = CouponCandidate(
        coupon: best.coupon,
        eligibleSubtotalSar: best.eligibleSubtotalSar,
        discountSar: best.discountSar,
        payableSar: best.payableSar,
        meetsMin: best.meetsMin,
        missingToMinSar: best.missingToMinSar,
        eligibleCount: best.eligibleCount,
        excludedCount: best.excludedCount,
        exclusions: best.exclusions,
        isBest: true,
      );
      best = ranked.first;
    }

    return CouponSuggestionResult(
      ranked: ranked,
      best: best,
      cartTotalSar: cartTotal,
      itemCount: items.length,
      accountCode: accountCode,
    );
  }

  /// يحوّل قطع سلة العميل إلى شكل يقبله محرك التقييم.
  /// يبقى التحويل عند العميل كي لا تعتمد الخدمة على واجهات المتجر.
  static List<ShipmentItemLink> linksFromSimpleItems(
    List<({
      String goodsId,
      String title,
      int qty,
      double unitPriceSar,
      String productUrl,
      String imageUrl,
    })> items,
  ) {
    final List<ShipmentItemLink> out = <ShipmentItemLink>[];
    for (int i = 0; i < items.length; i++) {
      final ({
        String goodsId,
        String title,
        int qty,
        double unitPriceSar,
        String productUrl,
        String imageUrl,
      }) it = items[i];
      out.add(ShipmentItemLink(
        orderId: '',
        orderNo: '',
        customerName: '',
        itemIndex: i,
        title: it.title,
        goodsId: it.goodsId,
        qty: it.qty <= 0 ? 1 : it.qty,
        unitPriceSar: it.unitPriceSar,
        productUrl: it.productUrl,
        imageUrl: it.imageUrl,
      ));
    }
    return out;
  }
}
