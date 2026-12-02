import 'order.dart';

/// نوع حركة دفتر بطاقة الدفع والتسوية الشخصية للمدير.
enum CardTxType {
  topupBusiness,
  topupPersonalRepay,
  personalBankDeposit,
  sheinPurchase,
  bankRefundDeposit,
  personalWithdrawal,
}

extension CardTxTypeX on CardTxType {
  String get key => switch (this) {
        CardTxType.topupBusiness => 'topup_business',
        CardTxType.topupPersonalRepay => 'topup_personal_repay',
        CardTxType.personalBankDeposit => 'personal_bank_deposit',
        CardTxType.sheinPurchase => 'shein_purchase',
        CardTxType.bankRefundDeposit => 'bank_refund_deposit',
        CardTxType.personalWithdrawal => 'personal_withdrawal',
      };

  String get labelAr => switch (this) {
        CardTxType.topupBusiness => 'تغذية البطاقة من أموال العمل (+)',
        CardTxType.topupPersonalRepay => 'تغذية البطاقة كسداد شخصي (+)',
        CardTxType.personalBankDeposit => 'إيداع سداد لحساب البطاقة (شخصي)',
        CardTxType.sheinPurchase => 'شراء شحنة SHEIN.COM (-)',
        CardTxType.bankRefundDeposit => 'إيداع/استرداد من البطاقة للحساب (-)',
        CardTxType.personalWithdrawal => 'مسحوبات شخصية من البطاقة (-)',
      };

  String get shortAr => switch (this) {
        CardTxType.topupBusiness => 'تغذية عمل',
        CardTxType.topupPersonalRepay => 'تغذية سداد',
        CardTxType.personalBankDeposit => 'إيداع سداد',
        CardTxType.sheinPurchase => 'شراء شي إن',
        CardTxType.bankRefundDeposit => 'استرداد للحساب',
        CardTxType.personalWithdrawal => 'سحب شخصي',
      };

  /// أثر الحركة على رصيد البطاقة بالدولار (+1 يزيد الرصيد، -1 يخصمه، 0 لا يمس البطاقة مباشرة).
  int get cardUsdSign => switch (this) {
        CardTxType.topupBusiness || CardTxType.topupPersonalRepay => 1,
        CardTxType.sheinPurchase ||
        CardTxType.bankRefundDeposit ||
        CardTxType.personalWithdrawal =>
          -1,
        CardTxType.personalBankDeposit => 0,
      };

  bool get isTopup =>
      this == CardTxType.topupBusiness || this == CardTxType.topupPersonalRepay;

  bool get isPersonalDebtIncrease => this == CardTxType.personalWithdrawal;

  bool get isPersonalRepayment =>
      this == CardTxType.topupPersonalRepay ||
      this == CardTxType.personalBankDeposit;

  int get colorValue => switch (this) {
        CardTxType.topupBusiness => 0xFF15803D,
        CardTxType.topupPersonalRepay => 0xFF0E7490,
        CardTxType.personalBankDeposit => 0xFF1A56DB,
        CardTxType.sheinPurchase => 0xFF6B21A8,
        CardTxType.bankRefundDeposit => 0xFFB26A00,
        CardTxType.personalWithdrawal => 0xFFB3261E,
      };

  static CardTxType fromKey(String? key) {
    for (final t in CardTxType.values) {
      if (t.key == key) return t;
    }
    return CardTxType.sheinPurchase;
  }
}

/// بطاقة دفع إلكترونية (مثل ***4588 - جاري تعز).
class ManagerCard {
  final String id;
  final String label;
  final String last4;
  final String accountNo;
  final String regionKey; // south (تعز/عدن) | north (صنعاء)
  final String note;
  final DateTime createdAt;

  const ManagerCard({
    required this.id,
    required this.label,
    required this.last4,
    this.accountNo = '',
    this.regionKey = 'south',
    this.note = '',
    required this.createdAt,
  });

  String get displayTitle =>
      last4.isEmpty ? label : '$label (***$last4)';

  factory ManagerCard.fromDoc(String id, Map<String, dynamic> m) => ManagerCard(
        id: id,
        label: (m['label'] ?? 'بطاقة الدفع').toString(),
        last4: (m['last4'] ?? '').toString(),
        accountNo: (m['accountNo'] ?? '').toString(),
        regionKey: (m['regionKey'] ?? 'south').toString(),
        note: (m['note'] ?? '').toString(),
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
      );

  Map<String, dynamic> toMap() => {
        'label': label,
        'last4': last4,
        'accountNo': accountNo,
        'regionKey': regionKey,
        'note': note,
      };
}

/// حركة في دفتر البطاقة والتسوية الشخصية.
class CardTransaction {
  final String id;
  final String cardId;
  final CardTxType type;
  final double amountUsd;
  final double feeUsd;
  final double amountYer;
  final double effectiveRateYerPerUsd;
  final double bankCommission;
  final bool countsAsPersonalDebt;
  final String refNo;
  final String shipmentId;
  final String sheinOrderNo;
  final String accountCode;
  final String proofImageUrl;
  final String rawText;
  final String note;
  final DateTime occurredAt;
  final DateTime createdAt;
  final String createdBy;

  const CardTransaction({
    required this.id,
    required this.cardId,
    required this.type,
    required this.amountUsd,
    this.feeUsd = 0,
    this.amountYer = 0,
    this.effectiveRateYerPerUsd = 0,
    this.bankCommission = 0,
    this.countsAsPersonalDebt = false,
    this.refNo = '',
    this.shipmentId = '',
    this.sheinOrderNo = '',
    this.accountCode = '',
    this.proofImageUrl = '',
    this.rawText = '',
    this.note = '',
    required this.occurredAt,
    required this.createdAt,
    this.createdBy = '',
  });

  double get netCardUsdDelta => amountUsd * type.cardUsdSign;

  double get computedRateYerPerUsd {
    if (effectiveRateYerPerUsd > 0) return effectiveRateYerPerUsd;
    if (amountUsd > 0 && amountYer > 0) return amountYer / amountUsd;
    return 0;
  }

  factory CardTransaction.fromDoc(String id, Map<String, dynamic> m) =>
      CardTransaction(
        id: id,
        cardId: (m['cardId'] ?? '').toString(),
        type: CardTxTypeX.fromKey(m['type'] as String?),
        amountUsd: (m['amountUsd'] as num?)?.toDouble() ?? 0,
        feeUsd: (m['feeUsd'] as num?)?.toDouble() ?? 0,
        amountYer: (m['amountYer'] as num?)?.toDouble() ?? 0,
        effectiveRateYerPerUsd:
            (m['effectiveRateYerPerUsd'] as num?)?.toDouble() ?? 0,
        bankCommission: (m['bankCommission'] as num?)?.toDouble() ?? 0,
        countsAsPersonalDebt: (m['countsAsPersonalDebt'] as bool?) ?? false,
        refNo: (m['refNo'] ?? '').toString(),
        shipmentId: (m['shipmentId'] ?? '').toString(),
        sheinOrderNo: (m['sheinOrderNo'] ?? '').toString(),
        accountCode: (m['accountCode'] ?? '').toString(),
        proofImageUrl: (m['proofImageUrl'] ?? '').toString(),
        rawText: (m['rawText'] ?? '').toString(),
        note: (m['note'] ?? '').toString(),
        occurredAt: _parseTs(m['occurredAt']) ?? DateTime.now(),
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
        createdBy: (m['createdBy'] ?? '').toString(),
      );

  Map<String, dynamic> toMap() => {
        'cardId': cardId,
        'type': type.key,
        'amountUsd': amountUsd,
        'feeUsd': feeUsd,
        'amountYer': amountYer,
        'effectiveRateYerPerUsd': computedRateYerPerUsd,
        'bankCommission': bankCommission,
        'countsAsPersonalDebt': countsAsPersonalDebt,
        'refNo': refNo,
        'shipmentId': shipmentId,
        'sheinOrderNo': sheinOrderNo,
        'accountCode': accountCode,
        'proofImageUrl': proofImageUrl,
        'rawText': rawText,
        'note': note,
        'occurredAt': occurredAt,
        'createdBy': createdBy,
      };

}

/// رموز تقسيم الطلب المعتمدة لدى الإدارة.
enum DivisionSymbol {
  full,
  partA,
  partB,
  partC,
  partD,
  partE,
  replacement,
  urgent,
}

extension DivisionSymbolX on DivisionSymbol {
  String get key => switch (this) {
        DivisionSymbol.full => 'full',
        DivisionSymbol.partA => 'A',
        DivisionSymbol.partB => 'B',
        DivisionSymbol.partC => 'C',
        DivisionSymbol.partD => 'D',
        DivisionSymbol.partE => 'E',
        DivisionSymbol.replacement => 'replacement',
        DivisionSymbol.urgent => 'urgent',
      };

  String get emoji => switch (this) {
        DivisionSymbol.full => '💢',
        DivisionSymbol.partA => '🅰️',
        DivisionSymbol.partB => '🅱️',
        DivisionSymbol.partC => '©️',
        DivisionSymbol.partD => '🆎',
        DivisionSymbol.partE => '🆑',
        DivisionSymbol.replacement => '♻️',
        DivisionSymbol.urgent => '🚫',
      };

  String get labelAr => switch (this) {
        DivisionSymbol.full => '💢 كامل',
        DivisionSymbol.partA => '🅰️ قسم 1',
        DivisionSymbol.partB => '🅱️ قسم 2',
        DivisionSymbol.partC => '©️ قسم 3',
        DivisionSymbol.partD => '🆎 قسم 4',
        DivisionSymbol.partE => '🆑 قسم 5',
        DivisionSymbol.replacement => '♻️ بديل',
        DivisionSymbol.urgent => '🚫 عاجل',
      };

  static DivisionSymbol fromKey(String? key) {
    for (final d in DivisionSymbol.values) {
      if (d.key == key) return d;
    }
    return DivisionSymbol.partA;
  }
}

/// نتيجة تقييم ذكي لكوبون على سلة أو قسم بمبلغ محدد.
class CouponEval {
  final SheinCouponEntry coupon;
  final bool meetsMin;
  final double missingToMinSar;
  final double netSavingsSar;
  final double effectivePercent;
  final String badgeAr;
  final String hintAr;

  const CouponEval({
    required this.coupon,
    required this.meetsMin,
    required this.missingToMinSar,
    required this.netSavingsSar,
    required this.effectivePercent,
    required this.badgeAr,
    required this.hintAr,
  });
}

/// كوبون متوفر في حساب شي إن (مجموعة كوبوناتي) مع تحليل ذكي للشروط والقناة.
class SheinCouponEntry {
  final String id;
  final String accountCode; // حساب التقسيم المرتبط
  final String couponCode; // كود الكوبون للنسخ
  final String discountLabel; // مثل 25% أو 50 ر.س
  final String discountType; // percent | fixed
  final double discountValue;
  final double minSpendSar;
  final double maxDiscountSar; // 0 = بلا سقف
  final String channel; // app | web
  final String categoryScope; // all | women | kids | home | no_flash
  final bool excludesFlash;
  final bool excludesMarketplace;
  final bool isShippingCoupon;
  final int priority;
  final List<String> excludedKeywords;
  final List<String> includedCategories;
  final String expiresAtLabel;
  final List<String> favoriteBy;
  final List<String> rejectedGoodsIds;
  final int usageCount;
  final double avgRealDiscountPct;
  final String note;
  final String screenshotUrl;
  final bool active;
  final DateTime createdAt;
  final String createdBy;

  const SheinCouponEntry({
    required this.id,
    required this.accountCode,
    this.couponCode = '',
    required this.discountLabel,
    this.discountType = 'percent',
    this.discountValue = 0,
    this.minSpendSar = 0,
    this.maxDiscountSar = 0,
    this.channel = 'app',
    this.categoryScope = 'all',
    this.excludesFlash = false,
    this.excludesMarketplace = false,
    this.isShippingCoupon = false,
    this.priority = 10,
    this.excludedKeywords = const [],
    this.includedCategories = const [],
    this.expiresAtLabel = '',
    this.favoriteBy = const [],
    this.rejectedGoodsIds = const [],
    this.usageCount = 0,
    this.avgRealDiscountPct = 0,
    this.note = '',
    this.screenshotUrl = '',
    this.active = true,
    required this.createdAt,
    this.createdBy = '',
  });

  bool isFavoriteFor(String email) {
    final e = email.trim().toLowerCase();
    if (e.isEmpty) return false;
    return favoriteBy.any((x) => x.trim().toLowerCase() == e);
  }

  String get channelLabelAr =>
      channel == 'web' ? '🌐 متصفح (ويب)' : '📱 تطبيق شي إن';

  double get parsedNumericDiscount {
    if (discountValue > 0) return discountValue;
    final m = RegExp(r'([0-9]+(?:\.[0-9]+)?)').firstMatch(discountLabel);
    return m == null ? 0 : (double.tryParse(m.group(1)!) ?? 0);
  }

  /// السقف الذهبي للشراء: المبلغ الذي يصل عنده خصم النسبة إلى الحد الأقصى تماماً (مثلاً 40% بسقف 93.57 -> 233.93 ر.س).
  double get optimalCapSpendSar {
    final val = parsedNumericDiscount;
    if (discountType == 'percent' && val > 0 && maxDiscountSar > 0) {
      return maxDiscountSar / (val / 100.0);
    }
    return 0;
  }

  double calcFor(double amountSar) {
    if (isShippingCoupon) return 0;
    final val = parsedNumericDiscount;
    if (val <= 0 || amountSar <= 0) return 0;
    double raw = discountType == 'fixed' ? val : (amountSar * (val / 100.0));
    if (maxDiscountSar > 0 && raw > maxDiscountSar) raw = maxDiscountSar;
    if (raw > amountSar) raw = amountSar;
    return raw;
  }

  ({bool eligible, int stage, String reasonAr}) evaluateItemEligibility(
      ShipmentItemLink item) {
    final codeTag = couponCode.isNotEmpty ? couponCode : discountLabel;
    if (isShippingCoupon) {
      return (
        eligible: false,
        stage: 1,
        reasonAr: 'كوبون شحن فقط (لا يخصم قيمة القطع)',
      );
    }
    if (item.goodsId.isNotEmpty && rejectedGoodsIds.contains(item.goodsId)) {
      return (
        eligible: false,
        stage: 3,
        reasonAr: 'مرفوضة من شي إن تحت كوبون $codeTag',
      );
    }
    final hay = item.title.toLowerCase();
    if (excludesMarketplace &&
        (item.isFlashOrExcluded ||
            RegExp(
              r'marketplace|ماركت\s*بليس|ترويج|صفقة|shein\s*club|خصم\s*مباشر|بائع\s*خارجي|سيلر|promo',
              caseSensitive: false,
            ).hasMatch(item.title))) {
      return (
        eligible: false,
        stage: 1,
        reasonAr: 'مستثناة (Marketplace / ترويجية) من $codeTag',
      );
    }
    if (excludesFlash &&
        (item.isFlashOrExcluded ||
            RegExp(
              r'عرض\s*سريع|فلاش|تخفيض|خصم|تصفية|flash|sale|clearance|deal|club|صفقة',
              caseSensitive: false,
            ).hasMatch(item.title))) {
      return (
        eligible: false,
        stage: 1,
        reasonAr: 'مستثناة (عرض سريع / مخفضة) من $codeTag',
      );
    }
    for (final rawKw in excludedKeywords) {
      final kw = rawKw.trim().toLowerCase();
      if (kw.isNotEmpty && hay.contains(kw)) {
        return (
          eligible: false,
          stage: 2,
          reasonAr: 'مستثناة بشروط الكوبون ($rawKw)',
        );
      }
    }
    final cats = includedCategories
        .map((c) => c.trim().toLowerCase())
        .where((c) => c.isNotEmpty)
        .toList();
    if (cats.isNotEmpty && !cats.any((cat) => hay.contains(cat))) {
      return (
        eligible: false,
        stage: 1,
        reasonAr: 'فئة غير مشمولة بكوبون $codeTag',
      );
    }
    return (
      eligible: true,
      stage: 0,
      reasonAr: 'مشمولة بكوبون $codeTag',
    );
  }

  CouponEval evaluateFor(double amountSar) {
    if (isShippingCoupon) {
      return CouponEval(
        coupon: this,
        meetsMin: amountSar >= minSpendSar,
        missingToMinSar:
            amountSar >= minSpendSar ? 0.0 : (minSpendSar - amountSar),
        netSavingsSar: 0,
        effectivePercent: 0,
        badgeAr: '🚚 كوبون شحن',
        hintAr:
            'خصم شحن حتى ${parsedNumericDiscount.toStringAsFixed(0)} ر.س — لا يُحسب ضمن خصم القطع',
      );
    }
    final val = parsedNumericDiscount;
    if (val <= 0) {
      return CouponEval(
        coupon: this,
        meetsMin: true,
        missingToMinSar: 0,
        netSavingsSar: 0,
        effectivePercent: 0,
        badgeAr: '',
        hintAr: 'أدخل نسبة أو قيمة الخصم للتحليل الذكي',
      );
    }
    final meets = amountSar >= minSpendSar;
    final missing = meets ? 0.0 : (minSpendSar - amountSar);
    final savings = meets ? calcFor(amountSar) : 0.0;
    final effPct =
        meets && amountSar > 0 ? (savings / amountSar) * 100.0 : 0.0;

    String badge = '';
    String hint = '';
    final optCap = optimalCapSpendSar;
    if (!meets && missing <= 85 && minSpendSar > 0) {
      badge = '⚡ قريب التفعيل';
      final pot = calcFor(minSpendSar);
      hint =
          'أضف ${missing.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '')} ر.س من قطع مؤهلة لتوفير ${pot.toStringAsFixed(0)} ر.س';
    } else if (meets && optCap > 0 && amountSar > optCap * 1.15) {
      badge = '⚠️ تجاوز السقف';
      final over = amountSar - optCap;
      hint =
          'وصل للحد الأقصى ${maxDiscountSar.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '')} ر.س (${effPct.toStringAsFixed(0)}%) — ${over.toStringAsFixed(0)} ر.س زائدة بلا خصم، انقلها لكوبون آخر';
    } else if (meets && effPct >= 20) {
      badge = '💎 كوبون قوي';
      hint =
          'يوفر ${savings.toStringAsFixed(1)} ر.س (${effPct.toStringAsFixed(0)}%)';
    } else if (meets && maxDiscountSar > 0 && savings >= maxDiscountSar) {
      badge = '⚠️ سقف مكتمل';
      hint =
          'الخصم وصل للحد الأقصى ${maxDiscountSar.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '')} ر.س (${effPct.toStringAsFixed(0)}%)';
    } else if (meets) {
      hint =
          'يوفر ${savings.toStringAsFixed(0)} ر.س (${effPct.toStringAsFixed(0)}%)';
    } else {
      hint =
          'يحتاج حد أدنى ${minSpendSar.toStringAsFixed(0)} ر.س (متبقي ${missing.toStringAsFixed(0)})';
    }

    return CouponEval(
      coupon: this,
      meetsMin: meets,
      missingToMinSar: missing,
      netSavingsSar: savings,
      effectivePercent: effPct,
      badgeAr: badge,
      hintAr: hint,
    );
  }

  factory SheinCouponEntry.fromDoc(String id, Map<String, dynamic> m) =>
      SheinCouponEntry(
        id: id,
        accountCode: (m['accountCode'] ?? '').toString(),
        couponCode: (m['couponCode'] ?? '').toString(),
        discountLabel: (m['discountLabel'] ?? '').toString(),
        discountType: (m['discountType'] ?? 'percent').toString(),
        discountValue: (m['discountValue'] as num?)?.toDouble() ?? 0,
        minSpendSar: (m['minSpendSar'] as num?)?.toDouble() ?? 0,
        maxDiscountSar: (m['maxDiscountSar'] as num?)?.toDouble() ?? 0,
        channel: (m['channel'] ?? 'app').toString(),
        categoryScope: (m['categoryScope'] ?? 'all').toString(),
        excludesFlash: (m['excludesFlash'] as bool?) ?? false,
        excludesMarketplace: (m['excludesMarketplace'] as bool?) ?? false,
        isShippingCoupon: (m['isShippingCoupon'] as bool?) ?? false,
        priority: (m['priority'] as num?)?.toInt() ?? 10,
        excludedKeywords: ((m['excludedKeywords'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        includedCategories: ((m['includedCategories'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        expiresAtLabel: (m['expiresAtLabel'] ?? '').toString(),
        favoriteBy: ((m['favoriteBy'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        rejectedGoodsIds: ((m['rejectedGoodsIds'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        usageCount: (m['usageCount'] as num?)?.toInt() ?? 0,
        avgRealDiscountPct:
            (m['avgRealDiscountPct'] as num?)?.toDouble() ?? 0,
        note: (m['note'] ?? '').toString(),
        screenshotUrl: (m['screenshotUrl'] ?? '').toString(),
        active: (m['active'] as bool?) ?? true,
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
        createdBy: (m['createdBy'] ?? '').toString(),
      );

  Map<String, dynamic> toMap() => {
        'accountCode': accountCode,
        'couponCode': couponCode,
        'discountLabel': discountLabel,
        'discountType': discountType,
        'discountValue': discountValue,
        'minSpendSar': minSpendSar,
        'maxDiscountSar': maxDiscountSar,
        'channel': channel,
        'categoryScope': categoryScope,
        'excludesFlash': excludesFlash,
        'excludesMarketplace': excludesMarketplace,
        'isShippingCoupon': isShippingCoupon,
        'priority': priority,
        'excludedKeywords': excludedKeywords,
        'includedCategories': includedCategories,
        'expiresAtLabel': expiresAtLabel,
        'favoriteBy': favoriteBy,
        'rejectedGoodsIds': rejectedGoodsIds,
        'usageCount': usageCount,
        'avgRealDiscountPct': avgRealDiscountPct,
        'note': note,
        'screenshotUrl': screenshotUrl,
        'active': active,
        'createdBy': createdBy,
      };
}

/// ربط قطعة محددة من طلب عميل داخل قسم/شحنة شي إن.
class ShipmentItemLink {
  final String orderId;
  final String orderNo;
  final String customerName;
  final int itemIndex;
  final String title;
  final String goodsId;
  final String sku;
  final int qty;
  final double unitPriceSar;
  final String productUrl;

  /// صورة القطعة كما وصلت من الطلب، لعرض مصغّر يتحقق به الموظف.
  final String imageUrl;
  final bool isUrgent;
  final bool isFlashOrExcluded;
  final bool isPreorder;

  const ShipmentItemLink({
    required this.orderId,
    required this.orderNo,
    required this.customerName,
    required this.itemIndex,
    required this.title,
    this.goodsId = '',
    this.sku = '',
    this.qty = 1,
    this.unitPriceSar = 0,
    this.productUrl = '',
    this.imageUrl = '',
    this.isUrgent = false,
    this.isFlashOrExcluded = false,
    this.isPreorder = false,
  });

  double get lineTotalSar => unitPriceSar * qty;

  String get effectiveProductUrl {
    if (productUrl.trim().isNotEmpty) return productUrl.trim();
    if (goodsId.trim().isNotEmpty) {
      return 'https://ar.shein.com/product-p-${goodsId.trim()}.html';
    }
    return '';
  }

  factory ShipmentItemLink.fromMap(Map<String, dynamic> m) => ShipmentItemLink(
        orderId: (m['orderId'] ?? '').toString(),
        orderNo: (m['orderNo'] ?? '').toString(),
        customerName: (m['customerName'] ?? '').toString(),
        itemIndex: (m['itemIndex'] as num?)?.toInt() ?? 0,
        title: (m['title'] ?? '').toString(),
        goodsId: (m['goodsId'] ?? '').toString(),
        sku: (m['sku'] ?? '').toString(),
        qty: (m['qty'] as num?)?.toInt() ?? 1,
        unitPriceSar: (m['unitPriceSar'] as num?)?.toDouble() ?? 0,
        productUrl: (m['productUrl'] ?? '').toString(),
        imageUrl: (m['imageUrl'] ?? '').toString(),
        isUrgent: (m['isUrgent'] as bool?) ?? false,
        isFlashOrExcluded: (m['isFlashOrExcluded'] as bool?) ?? false,
        isPreorder: (m['isPreorder'] as bool?) ?? false,
      );

  Map<String, dynamic> toMap() => {
        'orderId': orderId,
        'orderNo': orderNo,
        'customerName': customerName,
        'itemIndex': itemIndex,
        'title': title,
        'goodsId': goodsId,
        'sku': sku,
        'qty': qty,
        'unitPriceSar': unitPriceSar,
        'productUrl': productUrl,
        'imageUrl': imageUrl,
        'isUrgent': isUrgent,
        'isFlashOrExcluded': isFlashOrExcluded,
        'isPreorder': isPreorder,
      };
}

/// قسم / شحنة شي إن في غرفة العمليات (التقسيم ← تم الطلب ← متابعة الشحن والفرز).
class SheinShipment {
  final String id;
  final DivisionSymbol divisionType;
  final String customerLabel;
  final int sectionPieces;
  final int orderTotalPieces;
  final int repeatCount;
  final String couponId;
  final String couponCode;
  final String couponLabel;
  final double afterCouponSar;
  final double beforeDiscountSar;
  final double couponSavingsSar;
  final double paidSar;
  final double collectedSar;
  final String accountCode;
  final String divisionAccountCode;
  final String uploadAccountCode;
  final List<String> yemenOrderRefs;
  final String cartUrl;
  final String backupScreenshotUrl; // 👁️‍🗨️
  final String invoiceImageUrl;
  final String trackingImageUrl;
  final String sheinOrderNo; // 🟢 GSH...
  final String trackingNo; // 🟡 IMILE...
  final double bankCommission; // 💱
  final String cardId;
  final double cardChargedUsd;
  final double cardUnitRateYer;
  final double shippingCostYer;
  final ShippingMilestone milestone;
  final String shipmentDateLabel;
  final String trackingDateLabel;
  final String statusStage; // division_prep | ordered | tracking | saudi_received
  final List<ShipmentItemLink> linkedItems;
  final String assignedSorterName;
  final String sortingStage; // none | ready | assigned | sorted | consolidated
  final String saudiReceivedDate;
  final bool isHeld;
  final String holdReason;
  final String holdDateLabel;
  final bool isUrgentYemen;
  final bool isUrgentPriority;
  final String shippingChannel; // standard | governorate_office
  final String govShippingOffice;
  final String govWaybillNo;
  final List<String> mergedFromIds;
  final String ksaTripId;
  final String ksaCarrierName;
  final String ksaCarrierPhone;
  final double ksaShippingCostSar;
  final double ksaCostPerPieceSar;
  final String ksaShippingStatus; // '' | in_transit_to_yemen | hq_received
  final String note;
  final DateTime createdAt;
  final DateTime updatedAt;
  final String createdBy;

  const SheinShipment({
    required this.id,
    this.divisionType = DivisionSymbol.partA,
    required this.customerLabel,
    this.sectionPieces = 1,
    this.orderTotalPieces = 1,
    this.repeatCount = 0,
    this.couponId = '',
    this.couponCode = '',
    this.couponLabel = '',
    this.afterCouponSar = 0,
    this.beforeDiscountSar = 0,
    this.couponSavingsSar = 0,
    this.paidSar = 0,
    this.collectedSar = 0,
    this.accountCode = '',
    this.divisionAccountCode = '',
    this.uploadAccountCode = '',
    this.yemenOrderRefs = const [],
    this.cartUrl = '',
    this.backupScreenshotUrl = '',
    this.invoiceImageUrl = '',
    this.trackingImageUrl = '',
    this.sheinOrderNo = '',
    this.trackingNo = '',
    this.bankCommission = 0,
    this.cardId = '',
    this.cardChargedUsd = 0,
    this.cardUnitRateYer = 0,
    this.shippingCostYer = 0,
    this.milestone = ShippingMilestone.preparing,
    this.shipmentDateLabel = '',
    this.trackingDateLabel = '',
    this.statusStage = 'division_prep',
    this.linkedItems = const [],
    this.assignedSorterName = '',
    this.sortingStage = 'none',
    this.saudiReceivedDate = '',
    this.isHeld = false,
    this.holdReason = '',
    this.holdDateLabel = '',
    this.isUrgentYemen = false,
    this.isUrgentPriority = false,
    this.shippingChannel = 'standard',
    this.govShippingOffice = '',
    this.govWaybillNo = '',
    this.mergedFromIds = const [],
    this.ksaTripId = '',
    this.ksaCarrierName = '',
    this.ksaCarrierPhone = '',
    this.ksaShippingCostSar = 0,
    this.ksaCostPerPieceSar = 0,
    this.ksaShippingStatus = '',
    this.note = '',
    required this.createdAt,
    required this.updatedAt,
    this.createdBy = '',
  });

  String get effectiveDivisionAccount =>
      divisionAccountCode.isNotEmpty ? divisionAccountCode : accountCode;
  String get effectiveUploadAccount =>
      uploadAccountCode.isNotEmpty ? uploadAccountCode : accountCode;

  double get linkedRevenueSar =>
      linkedItems.fold<double>(0, (s, i) => s + i.lineTotalSar);

  double get effectiveRevenueSar =>
      collectedSar > 0 ? collectedSar : linkedRevenueSar;

  double cardCostYer(double fallbackRateYerPerUsd) {
    if (cardChargedUsd <= 0) return 0;
    final r = cardUnitRateYer > 0 ? cardUnitRateYer : fallbackRateYerPerUsd;
    return cardChargedUsd * r;
  }

  /// صافي الربح التقديري باليمني للشحنة.
  double netProfitYer({
    required double sarToYer,
    required double fallbackUsdToYer,
  }) {
    final revYer = effectiveRevenueSar * sarToYer;
    final costYer = cardCostYer(fallbackUsdToYer);
    final commYer = bankCommission * sarToYer;
    return revYer - costYer - commYer - shippingCostYer;
  }

  String get ksaStatusBadgeAr => switch (ksaShippingStatus) {
        'in_transit_to_yemen' => '🚚 في الطريق إلى اليمن',
        'hq_received' => '🏢 تم الاستلام في مقر الشركة',
        _ => '',
      };

  String get statusStageAr {
    if (isHeld) return 'معلّقة (${holdReason.isEmpty ? "تعليق شحنة" : holdReason})';
    if (ksaShippingStatus == 'in_transit_to_yemen') return 'في الطريق إلى اليمن';
    return switch (statusStage) {
        'division_prep' => 'تم التجهيز والتقسيم',
        'ordered' => 'تم الطلب في شي إن',
        'tracking' => 'متابعة الشحن',
        'saudi_received' => 'تم الاستلام في السعودية',
        _ => 'تم التجهيز',
      };
  }

  factory SheinShipment.fromDoc(String id, Map<String, dynamic> m) {
    final rawLinks = (m['linkedItems'] as List?) ?? const [];
    final links = rawLinks
        .whereType<Map>()
        .map((e) => ShipmentItemLink.fromMap(Map<String, dynamic>.from(e)))
        .toList();
    return SheinShipment(
      id: id,
      divisionType: DivisionSymbolX.fromKey(m['divisionType'] as String?),
      customerLabel: (m['customerLabel'] ?? '').toString(),
      sectionPieces: (m['sectionPieces'] as num?)?.toInt() ?? 1,
      orderTotalPieces: (m['orderTotalPieces'] as num?)?.toInt() ?? 1,
      repeatCount: (m['repeatCount'] as num?)?.toInt() ?? 0,
      couponId: (m['couponId'] ?? '').toString(),
      couponCode: (m['couponCode'] ?? '').toString(),
      couponLabel: (m['couponLabel'] ?? '').toString(),
      afterCouponSar: (m['afterCouponSar'] as num?)?.toDouble() ?? 0,
      beforeDiscountSar: (m['beforeDiscountSar'] as num?)?.toDouble() ?? 0,
      couponSavingsSar: (m['couponSavingsSar'] as num?)?.toDouble() ?? 0,
      paidSar: (m['paidSar'] as num?)?.toDouble() ?? 0,
      collectedSar: (m['collectedSar'] as num?)?.toDouble() ?? 0,
      accountCode: (m['accountCode'] ?? '').toString(),
      divisionAccountCode: (m['divisionAccountCode'] ?? '').toString(),
      uploadAccountCode: (m['uploadAccountCode'] ?? '').toString(),
      yemenOrderRefs: ((m['yemenOrderRefs'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      cartUrl: (m['cartUrl'] ?? '').toString(),
      backupScreenshotUrl: (m['backupScreenshotUrl'] ?? '').toString(),
      invoiceImageUrl: (m['invoiceImageUrl'] ?? '').toString(),
      trackingImageUrl: (m['trackingImageUrl'] ?? '').toString(),
      sheinOrderNo: (m['sheinOrderNo'] ?? '').toString(),
      trackingNo: (m['trackingNo'] ?? '').toString(),
      bankCommission: (m['bankCommission'] as num?)?.toDouble() ?? 0,
      cardId: (m['cardId'] ?? '').toString(),
      cardChargedUsd: (m['cardChargedUsd'] as num?)?.toDouble() ?? 0,
      cardUnitRateYer: (m['cardUnitRateYer'] as num?)?.toDouble() ?? 0,
      shippingCostYer: (m['shippingCostYer'] as num?)?.toDouble() ?? 0,
      milestone: ShippingMilestoneX.fromKey(m['milestone'] as String?),
      shipmentDateLabel: (m['shipmentDateLabel'] ?? '').toString(),
      trackingDateLabel: (m['trackingDateLabel'] ?? '').toString(),
      statusStage: (m['statusStage'] ?? 'division_prep').toString(),
      linkedItems: links,
      assignedSorterName: (m['assignedSorterName'] ?? '').toString(),
      sortingStage: (m['sortingStage'] ?? 'none').toString(),
      saudiReceivedDate: (m['saudiReceivedDate'] ?? '').toString(),
      isHeld: (m['isHeld'] as bool?) ?? false,
      holdReason: (m['holdReason'] ?? '').toString(),
      holdDateLabel: (m['holdDateLabel'] ?? '').toString(),
      isUrgentYemen: (m['isUrgentYemen'] as bool?) ?? false,
      isUrgentPriority: (m['isUrgentPriority'] as bool?) ?? false,
      shippingChannel: (m['shippingChannel'] ?? 'standard').toString(),
      govShippingOffice: (m['govShippingOffice'] ?? '').toString(),
      govWaybillNo: (m['govWaybillNo'] ?? '').toString(),
      mergedFromIds: ((m['mergedFromIds'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      ksaTripId: (m['ksaTripId'] ?? '').toString(),
      ksaCarrierName: (m['ksaCarrierName'] ?? '').toString(),
      ksaCarrierPhone: (m['ksaCarrierPhone'] ?? '').toString(),
      ksaShippingCostSar: (m['ksaShippingCostSar'] as num?)?.toDouble() ?? 0,
      ksaCostPerPieceSar: (m['ksaCostPerPieceSar'] as num?)?.toDouble() ?? 0,
      ksaShippingStatus: (m['ksaShippingStatus'] ?? '').toString(),
      note: (m['note'] ?? '').toString(),
      createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
      updatedAt: _parseTs(m['updatedAt']) ?? DateTime.now(),
      createdBy: (m['createdBy'] ?? '').toString(),
    );
  }

  Map<String, dynamic> toMap() => {
        'divisionType': divisionType.key,
        'customerLabel': customerLabel,
        'sectionPieces': sectionPieces,
        'orderTotalPieces': orderTotalPieces,
        'repeatCount': repeatCount,
        'couponId': couponId,
        'couponCode': couponCode,
        'couponLabel': couponLabel,
        'afterCouponSar': afterCouponSar,
        'beforeDiscountSar': beforeDiscountSar,
        'couponSavingsSar': couponSavingsSar,
        'paidSar': paidSar,
        'collectedSar': collectedSar,
        'accountCode': accountCode.isNotEmpty
            ? accountCode
            : (uploadAccountCode.isNotEmpty ? uploadAccountCode : divisionAccountCode),
        'divisionAccountCode': divisionAccountCode,
        'uploadAccountCode': uploadAccountCode,
        'yemenOrderRefs': yemenOrderRefs,
        'cartUrl': cartUrl,
        'backupScreenshotUrl': backupScreenshotUrl,
        'invoiceImageUrl': invoiceImageUrl,
        'trackingImageUrl': trackingImageUrl,
        'sheinOrderNo': sheinOrderNo,
        'trackingNo': trackingNo,
        'bankCommission': bankCommission,
        'cardId': cardId,
        'cardChargedUsd': cardChargedUsd,
        'cardUnitRateYer': cardUnitRateYer,
        'shippingCostYer': shippingCostYer,
        'milestone': milestone.key,
        'shipmentDateLabel': shipmentDateLabel,
        'trackingDateLabel': trackingDateLabel,
        'statusStage': statusStage,
        'linkedItems': linkedItems.map((e) => e.toMap()).toList(),
        'assignedSorterName': assignedSorterName,
        'sortingStage': sortingStage,
        'saudiReceivedDate': saudiReceivedDate,
        'isHeld': isHeld,
        'holdReason': holdReason,
        'holdDateLabel': holdDateLabel,
        'isUrgentYemen': isUrgentYemen,
        'isUrgentPriority': isUrgentPriority,
        'shippingChannel': shippingChannel,
        'govShippingOffice': govShippingOffice,
        'govWaybillNo': govWaybillNo,
        'mergedFromIds': mergedFromIds,
        'ksaTripId': ksaTripId,
        'ksaCarrierName': ksaCarrierName,
        'ksaCarrierPhone': ksaCarrierPhone,
        'ksaShippingCostSar': ksaShippingCostSar,
        'ksaCostPerPieceSar': ksaCostPerPieceSar,
        'ksaShippingStatus': ksaShippingStatus,
        'note': note,
        'createdBy': createdBy,
      };

  Map<String, dynamic> toCacheJson() => {
        'id': id,
        ...toMap(),
        'createdAt': createdAt.toIso8601String(),
        'updatedAt': updatedAt.toIso8601String(),
      };

  factory SheinShipment.fromCacheJson(Map<String, dynamic> m) =>
      SheinShipment.fromDoc((m['id'] ?? '').toString(), m);
}

/// كشف الفرز + البيان + كرت الفرز + بلاغ القطعة الناقصة (المرحلة 7 و 8).
class SortingRecord {
  final String id;
  final String shipmentId;
  final String sheinOrderNo;
  final String trackingNo;
  final String trackingLast4;
  final String accountCode;
  final String couponCode;
  final String orderId;
  final String orderNo;
  final String customerName;
  final String customerPhone;
  final String userId;
  final String divisionLabel;
  final int itemIndex;
  final int qty;
  final double unitPriceSar;
  final String productCode; // sk2509...
  final String skuLast4;
  final String size;
  final String ageLabel;
  final String color;
  final String description;
  final String itemNotes;
  final String imageUrl;
  final String sorterName;
  final String sorterUid;
  final String scanMethod; // camera_barcode | manual
  final String scannedBarcode;
  final String auditLogId;
  final bool offlineQueued;
  final DateTime? sortedAt;
  final String status; // assigned | sorted | consolidated | ready_notify | missing_reported
  final String missingPhotoUrl;
  final String missingReason;
  final double missingRefundedSar;
  final bool customerNotified;
  final DateTime createdAt;
  final DateTime updatedAt;

  const SortingRecord({
    required this.id,
    this.shipmentId = '',
    this.sheinOrderNo = '',
    this.trackingNo = '',
    this.trackingLast4 = '',
    this.accountCode = '',
    this.couponCode = '',
    this.orderId = '',
    this.orderNo = '',
    this.customerName = '',
    this.customerPhone = '',
    this.userId = '',
    this.divisionLabel = '',
    this.itemIndex = 0,
    this.qty = 1,
    this.unitPriceSar = 0,
    this.productCode = '',
    this.skuLast4 = '',
    this.size = '',
    this.ageLabel = '',
    this.color = '',
    this.description = '',
    this.itemNotes = '',
    this.imageUrl = '',
    this.sorterName = '',
    this.sorterUid = '',
    this.scanMethod = 'manual',
    this.scannedBarcode = '',
    this.auditLogId = '',
    this.offlineQueued = false,
    this.sortedAt,
    this.status = 'sorted',
    this.missingPhotoUrl = '',
    this.missingReason = '',
    this.missingRefundedSar = 0,
    this.customerNotified = false,
    required this.createdAt,
    required this.updatedAt,
  });

  String get sortingCardText => [
        '🏷️ كرت فرز — يمن سيلو',
        'العميل: $customerName',
        'رقم الطلب: ${orderNo.isEmpty ? "—" : orderNo}',
        'القسم: ${divisionLabel.isEmpty ? "—" : divisionLabel}',
        'عدد القطع: $qty',
        if (productCode.isNotEmpty) 'الكود: $productCode',
        if (size.isNotEmpty || color.isNotEmpty)
          'المواصفات: ${[color, size, ageLabel].where((e) => e.isNotEmpty).join(" · ")}',
      ].join('\n');

  factory SortingRecord.fromDoc(String id, Map<String, dynamic> m) =>
      SortingRecord(
        id: id,
        shipmentId: (m['shipmentId'] ?? '').toString(),
        sheinOrderNo: (m['sheinOrderNo'] ?? '').toString(),
        trackingNo: (m['trackingNo'] ?? '').toString(),
        trackingLast4: (m['trackingLast4'] ?? '').toString(),
        accountCode: (m['accountCode'] ?? '').toString(),
        couponCode: (m['couponCode'] ?? '').toString(),
        orderId: (m['orderId'] ?? '').toString(),
        orderNo: (m['orderNo'] ?? '').toString(),
        customerName: (m['customerName'] ?? '').toString(),
        customerPhone: (m['customerPhone'] ?? '').toString(),
        userId: (m['userId'] ?? '').toString(),
        divisionLabel: (m['divisionLabel'] ?? '').toString(),
        itemIndex: (m['itemIndex'] as num?)?.toInt() ?? 0,
        qty: (m['qty'] as num?)?.toInt() ?? 1,
        unitPriceSar: (m['unitPriceSar'] as num?)?.toDouble() ?? 0,
        productCode: (m['productCode'] ?? '').toString(),
        skuLast4: (m['skuLast4'] ?? '').toString(),
        size: (m['size'] ?? '').toString(),
        ageLabel: (m['ageLabel'] ?? '').toString(),
        color: (m['color'] ?? '').toString(),
        description: (m['description'] ?? '').toString(),
        itemNotes: (m['itemNotes'] ?? '').toString(),
        imageUrl: (m['imageUrl'] ?? '').toString(),
        sorterName: (m['sorterName'] ?? '').toString(),
        sorterUid: (m['sorterUid'] ?? '').toString(),
        scanMethod: (m['scanMethod'] ?? 'manual').toString(),
        scannedBarcode: (m['scannedBarcode'] ?? '').toString(),
        auditLogId: (m['auditLogId'] ?? '').toString(),
        offlineQueued: (m['offlineQueued'] as bool?) ?? false,
        sortedAt: _parseTs(m['sortedAt']),
        status: (m['status'] ?? 'sorted').toString(),
        missingPhotoUrl: (m['missingPhotoUrl'] ?? '').toString(),
        missingReason: (m['missingReason'] ?? '').toString(),
        missingRefundedSar: (m['missingRefundedSar'] as num?)?.toDouble() ?? 0,
        customerNotified: (m['customerNotified'] as bool?) ?? false,
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
        updatedAt: _parseTs(m['updatedAt']) ?? DateTime.now(),
      );

  Map<String, dynamic> toMap() => {
        'shipmentId': shipmentId,
        'sheinOrderNo': sheinOrderNo,
        'trackingNo': trackingNo,
        'trackingLast4': trackingLast4,
        'accountCode': accountCode,
        'couponCode': couponCode,
        'orderId': orderId,
        'orderNo': orderNo,
        'customerName': customerName,
        'customerPhone': customerPhone,
        'userId': userId,
        'divisionLabel': divisionLabel,
        'itemIndex': itemIndex,
        'qty': qty,
        'unitPriceSar': unitPriceSar,
        'productCode': productCode,
        'skuLast4': skuLast4,
        'size': size,
        'ageLabel': ageLabel,
        'color': color,
        'description': description,
        'itemNotes': itemNotes,
        'imageUrl': imageUrl,
        'sorterName': sorterName,
        'sorterUid': sorterUid,
        'scanMethod': scanMethod,
        'scannedBarcode': scannedBarcode,
        'auditLogId': auditLogId,
        if (sortedAt != null) 'sortedAt': sortedAt!.toIso8601String(),
        'status': status,
        'missingPhotoUrl': missingPhotoUrl,
        'missingReason': missingReason,
        'missingRefundedSar': missingRefundedSar,
        'customerNotified': customerNotified,
      };

  Map<String, dynamic> toCacheJson() => {
        'id': id,
        ...toMap(),
        'offlineQueued': offlineQueued,
        'createdAt': createdAt.toIso8601String(),
        'updatedAt': updatedAt.toIso8601String(),
      };

  factory SortingRecord.fromCacheJson(Map<String, dynamic> m) =>
      SortingRecord.fromDoc((m['id'] ?? '').toString(), m);
}

/// كشف تسليم وتحصيل المندوب (المرحلة 9 — تم التوصيل).
class DeliveryCollectionRecord {
  final String id;
  final String orderId;
  final String orderNo;
  final String customerName;
  final String customerPhone;
  final String courierName;
  final String courierPhone;
  final String custodyStatus; // in_custody | delivered | settled
  final String custodyPhotoUrl;
  final DateTime? custodyAt;
  final String dropOffType; // home_door | grocery_baqala | amana_trust | office
  final String dropOffPhotoUrl;
  final String method; // cash | transfer
  final double collectedAmount;
  final double courierCommissionAmount;
  final double courierCommissionRate;
  final double netHandoverAmount;
  final String currencyKey;
  final String refNo;
  final String receiptImageUrl;
  final String signatureUrl;
  final bool accountingApproved;
  final bool courierSettled;
  final String settlementVoucherUrl;
  final String settlementRefNo;
  final DateTime? settledAt;
  final String settledByName;
  final String note;
  final DateTime deliveredAt;
  const DeliveryCollectionRecord({
    required this.id,
    this.orderId = '',
    this.orderNo = '',
    this.customerName = '',
    this.customerPhone = '',
    this.courierName = '',
    this.courierPhone = '',
    this.custodyStatus = 'delivered',
    this.custodyPhotoUrl = '',
    this.custodyAt,
    this.dropOffType = 'home_door',
    this.dropOffPhotoUrl = '',
    this.method = 'cash',
    this.collectedAmount = 0,
    this.courierCommissionAmount = 0,
    this.courierCommissionRate = 0,
    this.netHandoverAmount = 0,
    this.currencyKey = 'north',
    this.refNo = '',
    this.receiptImageUrl = '',
    this.signatureUrl = '',
    this.accountingApproved = false,
    this.courierSettled = false,
    this.settlementVoucherUrl = '',
    this.settlementRefNo = '',
    this.settledAt,
    this.settledByName = '',
    this.note = '',
    required this.deliveredAt,
  });

  String get dropOffTypeAr => switch (dropOffType) {
        'grocery_baqala' => 'بقالة',
        'amana_trust' => 'أمانة / مستودع ثقة',
        'office' => 'مكتب تسليم',
        _ => 'باب المنزل',
      };

  double get effectiveNetHandover {
    if (netHandoverAmount > 0 || courierCommissionAmount > 0) {
      final v = netHandoverAmount > 0
          ? netHandoverAmount
          : (collectedAmount - courierCommissionAmount);
      return v < 0 ? 0.0 : v;
    }
    if (courierCommissionRate > 0) {
      final comm = collectedAmount * (courierCommissionRate / 100.0);
      final v = collectedAmount - comm;
      return v < 0 ? 0.0 : v;
    }
    return collectedAmount;
  }

  double get effectiveCommission {
    if (courierCommissionAmount > 0) {
      return courierCommissionAmount > collectedAmount
          ? collectedAmount
          : courierCommissionAmount;
    }
    if (courierCommissionRate > 0) {
      final comm = collectedAmount * (courierCommissionRate / 100.0);
      return comm > collectedAmount ? collectedAmount : comm;
    }
    return 0.0;
  }

  String get custodyStatusAr => switch (custodyStatus) {
        'in_custody' => 'عهدة مع المندوب',
        'settled' => 'تمت التسوية للخزينة ✓',
        _ => 'تم التسليم بالميدان',
      };

  factory DeliveryCollectionRecord.fromDoc(
          String id, Map<String, dynamic> m) =>
      DeliveryCollectionRecord(
        id: id,
        orderId: (m['orderId'] ?? '').toString(),
        orderNo: (m['orderNo'] ?? '').toString(),
        customerName: (m['customerName'] ?? '').toString(),
        customerPhone: (m['customerPhone'] ?? '').toString(),
        courierName: (m['courierName'] ?? '').toString(),
        courierPhone: (m['courierPhone'] ?? '').toString(),
        custodyStatus: (m['custodyStatus'] ?? 'delivered').toString(),
        custodyPhotoUrl: (m['custodyPhotoUrl'] ?? '').toString(),
        custodyAt: _parseTs(m['custodyAt']),
        dropOffType: (m['dropOffType'] ?? 'home_door').toString(),
        dropOffPhotoUrl: (m['dropOffPhotoUrl'] ?? '').toString(),
        method: (m['method'] ?? 'cash').toString(),
        collectedAmount: (m['collectedAmount'] as num?)?.toDouble() ?? 0,
        courierCommissionAmount:
            (m['courierCommissionAmount'] as num?)?.toDouble() ?? 0,
        courierCommissionRate:
            (m['courierCommissionRate'] as num?)?.toDouble() ?? 0,
        netHandoverAmount: (m['netHandoverAmount'] as num?)?.toDouble() ?? 0,
        currencyKey: (m['currencyKey'] ?? 'north').toString(),
        refNo: (m['refNo'] ?? '').toString(),
        receiptImageUrl: (m['receiptImageUrl'] ?? '').toString(),
        signatureUrl: (m['signatureUrl'] ?? '').toString(),
        accountingApproved: (m['accountingApproved'] as bool?) ?? false,
        courierSettled: (m['courierSettled'] as bool?) ?? false,
        settlementVoucherUrl: (m['settlementVoucherUrl'] ?? '').toString(),
        settlementRefNo: (m['settlementRefNo'] ?? '').toString(),
        settledAt: _parseTs(m['settledAt']),
        settledByName: (m['settledByName'] ?? '').toString(),
        note: (m['note'] ?? '').toString(),
        deliveredAt: _parseTs(m['deliveredAt']) ?? DateTime.now(),
      );
  Map<String, dynamic> toMap() => {
        'orderId': orderId,
        'orderNo': orderNo,
        'customerName': customerName,
        'customerPhone': customerPhone,
        'courierName': courierName,
        'courierPhone': courierPhone,
        'custodyStatus': custodyStatus,
        'custodyPhotoUrl': custodyPhotoUrl,
        if (custodyAt != null) 'custodyAt': custodyAt!.toIso8601String(),
        'dropOffType': dropOffType,
        'dropOffPhotoUrl': dropOffPhotoUrl,
        'method': method,
        'collectedAmount': collectedAmount,
        'courierCommissionAmount': courierCommissionAmount,
        'courierCommissionRate': courierCommissionRate,
        'netHandoverAmount': effectiveNetHandover,
        'currencyKey': currencyKey,
        'refNo': refNo,
        'receiptImageUrl': receiptImageUrl,
        'signatureUrl': signatureUrl,
        'accountingApproved': accountingApproved,
        'courierSettled': courierSettled,
        'settlementVoucherUrl': settlementVoucherUrl,
        'settlementRefNo': settlementRefNo,
        if (settledAt != null) 'settledAt': settledAt!.toIso8601String(),
        'settledByName': settledByName,
        'note': note,
      };
}

/// ملاحظات التوصيل وتأكيدات مندوبة المناديب وعاجل اليمن (المرحلة 3).
class DeliveryNoteRecord {
  final String id;
  final String orderId;
  final String orderNo;
  final String customerName;
  final String courierName;
  final String noteType; // delivery_note | courier_confirm | urgent_yemen | governorate_office
  final String noteText;
  final bool confirmed;
  final String createdBy;
  final DateTime createdAt;
  final DateTime updatedAt;

  const DeliveryNoteRecord({
    required this.id,
    this.orderId = '',
    this.orderNo = '',
    this.customerName = '',
    this.courierName = '',
    this.noteType = 'delivery_note',
    this.noteText = '',
    this.confirmed = false,
    this.createdBy = '',
    required this.createdAt,
    required this.updatedAt,
  });

  String get noteTypeAr => switch (noteType) {
        'courier_confirm' => 'تأكيد مندوبة المناديب',
        'urgent_yemen' => '⚡🔴 عاجل اليمن',
        'governorate_office' => 'مكتب نقل المحافظات',
        _ => 'ملاحظة توصيل',
      };

  factory DeliveryNoteRecord.fromDoc(String id, Map<String, dynamic> m) =>
      DeliveryNoteRecord(
        id: id,
        orderId: (m['orderId'] ?? '').toString(),
        orderNo: (m['orderNo'] ?? '').toString(),
        customerName: (m['customerName'] ?? '').toString(),
        courierName: (m['courierName'] ?? '').toString(),
        noteType: (m['noteType'] ?? 'delivery_note').toString(),
        noteText: (m['noteText'] ?? '').toString(),
        confirmed: (m['confirmed'] as bool?) ?? false,
        createdBy: (m['createdBy'] ?? '').toString(),
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
        updatedAt: _parseTs(m['updatedAt']) ?? DateTime.now(),
      );

  Map<String, dynamic> toMap() => {
        'orderId': orderId,
        'orderNo': orderNo,
        'customerName': customerName,
        'courierName': courierName,
        'noteType': noteType,
        'noteText': noteText,
        'confirmed': confirmed,
        'createdBy': createdBy,
      };
}

/// تنبيه داخلي للموظفين (قطع ناقصة / بدائل / استثناءات).
class StaffAlertRecord {
  final String id;
  final String target;
  final String orderId;
  final String orderNo;
  final String title;
  final String body;
  final String type;
  final bool read;
  final DateTime createdAt;

  const StaffAlertRecord({
    required this.id,
    this.target = '',
    this.orderId = '',
    this.orderNo = '',
    this.title = '',
    this.body = '',
    this.type = '',
    this.read = false,
    required this.createdAt,
  });

  factory StaffAlertRecord.fromDoc(String id, Map<String, dynamic> m) {
    final type = (m['type'] ?? '').toString();
    final orderNo = (m['orderNo'] ?? '').toString();
    final refNo = (m['refundRefNo'] ?? '').toString();
    final amtSar = (m['amountSar'] as num?)?.toDouble() ?? 0;
    final amtLoc = (m['amountLocal'] as num?)?.toDouble() ?? 0;
    final cust = (m['customerName'] ?? '').toString();
    final summary = (m['summary'] ?? '').toString();
    final reason = (m['reason'] ?? '').toString();

    var title = (m['title'] ?? '').toString().trim();
    var body = (m['body'] ?? '').toString().trim();

    if (title.isEmpty) {
      title = switch (type) {
        'customer_replacement_submitted' =>
          '♻️ عميل أرسل بديل قطعة ناقصة (${orderNo.isEmpty ? "طلب" : orderNo})',
        'missing_item_report' || 'missing_sorting_item' =>
          '⚠️ بلاغ قطعة ناقصة في الفرز (${orderNo.isEmpty ? "طلب" : orderNo})',
        'urgent_yemen_flag' =>
          '⚡🔴 تنبيه شحنة عاجل اليمن (${orderNo.isEmpty ? "شحنة" : orderNo})',
        'refund_request' =>
          '💸 طلب استرجاع مبلغ (${orderNo.isEmpty ? "طلب" : orderNo})',
        _ => orderNo.isNotEmpty
            ? '🔔 تنبيه تشغيلي للطلب $orderNo'
            : '🔔 تنبيه تشغيلي للفريق',
      };
    }

    if (body.isEmpty) {
      final parts = <String>[
        if (cust.isNotEmpty) 'العميل: $cust',
        if (summary.isNotEmpty) summary,
        if (reason.isNotEmpty) 'السبب: $reason',
        if (amtSar > 0) 'المبلغ: ${amtSar.toStringAsFixed(2)} ر.س',
        if (amtLoc > 0) 'المحلي: ${amtLoc.toStringAsFixed(0)}',
        if (refNo.isNotEmpty) 'مرجع: $refNo',
      ];
      body = parts.isEmpty ? 'تفاصيل الإشعار مرتبطة بالطلب $orderNo' : parts.join(' · ');
    }

    return StaffAlertRecord(
      id: id,
      target: (m['target'] ?? '').toString(),
      orderId: (m['orderId'] ?? '').toString(),
      orderNo: orderNo,
      title: title,
      body: body,
      type: type,
      read: (m['read'] as bool?) ?? (m['seen'] as bool?) ?? false,
      createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
    );
  }
}


/// مكتب الشحن أو السائق المعتمد في السعودية (KSA to HQ).
class KsaCarrier {
  final String id;
  final String name;
  final String phone;
  final String costUnit; // carton | kg
  final double unitCostSar;
  final String notes;
  final bool active;
  final DateTime createdAt;
  final DateTime updatedAt;

  const KsaCarrier({
    required this.id,
    required this.name,
    this.phone = '',
    this.costUnit = 'carton',
    this.unitCostSar = 0,
    this.notes = '',
    this.active = true,
    required this.createdAt,
    required this.updatedAt,
  });

  String get costUnitAr => costUnit == 'kg' ? 'كيلو' : 'كرتونة';

  factory KsaCarrier.fromDoc(String id, Map<String, dynamic> m) => KsaCarrier(
        id: id,
        name: (m['name'] ?? '').toString(),
        phone: (m['phone'] ?? '').toString(),
        costUnit: (m['costUnit'] ?? 'carton').toString(),
        unitCostSar: (m['unitCostSar'] as num?)?.toDouble() ?? 0,
        notes: (m['notes'] ?? '').toString(),
        active: (m['active'] as bool?) ?? true,
        createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
        updatedAt: _parseTs(m['updatedAt']) ?? DateTime.now(),
      );

  Map<String, dynamic> toMap() => {
        'name': name,
        'phone': phone,
        'costUnit': costUnit,
        'unitCostSar': unitCostSar,
        'notes': notes,
        'active': active,
      };
}

/// رحلة شحن خارجي من السعودية إلى مقر الشركة باليمن (Trip Log).
class KsaShippingTrip {
  final String id;
  final String tripNo;
  final String carrierId;
  final String carrierName;
  final String carrierPhone;
  final String costUnit; // carton | kg
  final double unitCount;
  final double unitCostSar;
  final double totalCostSar;
  final double sarToYerRate;
  final String allocationMode; // by_pieces | equal
  final List<String> shipmentIds;
  final List<String> shipmentLabels;
  final int totalPieces;
  final Map<String, double> costByShipmentSar;
  final double costPerPieceSar;
  final String receiptVoucherUrl;
  final String status; // in_transit_to_yemen | hq_received
  final DateTime dispatchedAt;
  final DateTime? hqReceivedAt;
  final String hqReceivedBy;
  final String accountedExpenseId;
  final String notes;
  final DateTime createdAt;
  final DateTime updatedAt;

  const KsaShippingTrip({
    required this.id,
    this.tripNo = '',
    this.carrierId = '',
    this.carrierName = '',
    this.carrierPhone = '',
    this.costUnit = 'carton',
    this.unitCount = 1,
    this.unitCostSar = 0,
    this.totalCostSar = 0,
    this.sarToYerRate = 140,
    this.allocationMode = 'by_pieces',
    this.shipmentIds = const [],
    this.shipmentLabels = const [],
    this.totalPieces = 0,
    this.costByShipmentSar = const {},
    this.costPerPieceSar = 0,
    this.receiptVoucherUrl = '',
    this.status = 'in_transit_to_yemen',
    required this.dispatchedAt,
    this.hqReceivedAt,
    this.hqReceivedBy = '',
    this.accountedExpenseId = '',
    this.notes = '',
    required this.createdAt,
    required this.updatedAt,
  });

  String get statusAr => status == 'hq_received'
      ? '🏢 تم الاستلام في مقر الشركة'
      : '🚚 في الطريق إلى اليمن';

  double get totalCostYer => totalCostSar * (sarToYerRate > 0 ? sarToYerRate : 140);

  factory KsaShippingTrip.fromDoc(String id, Map<String, dynamic> m) {
    final rawMap = (m['costByShipmentSar'] as Map?) ?? const {};
    final costMap = <String, double>{};
    rawMap.forEach((k, v) {
      costMap[k.toString()] = (v as num?)?.toDouble() ?? 0.0;
    });
    return KsaShippingTrip(
      id: id,
      tripNo: (m['tripNo'] ?? '').toString(),
      carrierId: (m['carrierId'] ?? '').toString(),
      carrierName: (m['carrierName'] ?? '').toString(),
      carrierPhone: (m['carrierPhone'] ?? '').toString(),
      costUnit: (m['costUnit'] ?? 'carton').toString(),
      unitCount: (m['unitCount'] as num?)?.toDouble() ?? 1,
      unitCostSar: (m['unitCostSar'] as num?)?.toDouble() ?? 0,
      totalCostSar: (m['totalCostSar'] as num?)?.toDouble() ?? 0,
      sarToYerRate: (m['sarToYerRate'] as num?)?.toDouble() ?? 140,
      allocationMode: (m['allocationMode'] ?? 'by_pieces').toString(),
      shipmentIds: ((m['shipmentIds'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      shipmentLabels: ((m['shipmentLabels'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      totalPieces: (m['totalPieces'] as num?)?.toInt() ?? 0,
      costByShipmentSar: costMap,
      costPerPieceSar: (m['costPerPieceSar'] as num?)?.toDouble() ?? 0,
      receiptVoucherUrl: (m['receiptVoucherUrl'] ?? '').toString(),
      status: (m['status'] ?? 'in_transit_to_yemen').toString(),
      dispatchedAt: _parseTs(m['dispatchedAt']) ?? DateTime.now(),
      hqReceivedAt: _parseTs(m['hqReceivedAt']),
      hqReceivedBy: (m['hqReceivedBy'] ?? '').toString(),
      accountedExpenseId: (m['accountedExpenseId'] ?? '').toString(),
      notes: (m['notes'] ?? '').toString(),
      createdAt: _parseTs(m['createdAt']) ?? DateTime.now(),
      updatedAt: _parseTs(m['updatedAt']) ?? DateTime.now(),
    );
  }

  Map<String, dynamic> toMap() => {
        'tripNo': tripNo,
        'carrierId': carrierId,
        'carrierName': carrierName,
        'carrierPhone': carrierPhone,
        'costUnit': costUnit,
        'unitCount': unitCount,
        'unitCostSar': unitCostSar,
        'totalCostSar': totalCostSar,
        'sarToYerRate': sarToYerRate,
        'allocationMode': allocationMode,
        'shipmentIds': shipmentIds,
        'shipmentLabels': shipmentLabels,
        'totalPieces': totalPieces,
        'costByShipmentSar': costByShipmentSar,
        'costPerPieceSar': costPerPieceSar,
        'receiptVoucherUrl': receiptVoucherUrl,
        'status': status,
        'dispatchedAt': dispatchedAt.toIso8601String(),
        if (hqReceivedAt != null) 'hqReceivedAt': hqReceivedAt!.toIso8601String(),
        'hqReceivedBy': hqReceivedBy,
        'accountedExpenseId': accountedExpenseId,
        'notes': notes,
      };
}

/// قيد مصروفات محاسبي معتمد (يُسجّل تلقائياً عند استلام رحلة الشحن في مقر الشركة).
class AccountingExpenseRecord {
  final String id;
  final String category; // ksa_shipping
  final String tripId;
  final String tripNo;
  final String title;
  final String carrierName;
  final double amountSar;
  final double amountYer;
  final double sarToYerRate;
  final String receiptVoucherUrl;
  final List<String> shipmentIds;
  final String createdBy;
  final DateTime occurredAt;
  final String notes;

  const AccountingExpenseRecord({
    required this.id,
    this.category = 'ksa_shipping',
    this.tripId = '',
    this.tripNo = '',
    required this.title,
    this.carrierName = '',
    this.amountSar = 0,
    this.amountYer = 0,
    this.sarToYerRate = 140,
    this.receiptVoucherUrl = '',
    this.shipmentIds = const [],
    this.createdBy = '',
    required this.occurredAt,
    this.notes = '',
  });

  factory AccountingExpenseRecord.fromDoc(
          String id, Map<String, dynamic> m) =>
      AccountingExpenseRecord(
        id: id,
        category: (m['category'] ?? 'ksa_shipping').toString(),
        tripId: (m['tripId'] ?? '').toString(),
        tripNo: (m['tripNo'] ?? '').toString(),
        title: (m['title'] ?? '').toString(),
        carrierName: (m['carrierName'] ?? '').toString(),
        amountSar: (m['amountSar'] as num?)?.toDouble() ?? 0,
        amountYer: (m['amountYer'] as num?)?.toDouble() ?? 0,
        sarToYerRate: (m['sarToYerRate'] as num?)?.toDouble() ?? 140,
        receiptVoucherUrl: (m['receiptVoucherUrl'] ?? '').toString(),
        shipmentIds: ((m['shipmentIds'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        createdBy: (m['createdBy'] ?? '').toString(),
        occurredAt: _parseTs(m['occurredAt']) ?? DateTime.now(),
        notes: (m['notes'] ?? '').toString(),
      );

  Map<String, dynamic> toMap() => {
        'category': category,
        'tripId': tripId,
        'tripNo': tripNo,
        'title': title,
        'carrierName': carrierName,
        'amountSar': amountSar,
        'amountYer': amountYer,
        'sarToYerRate': sarToYerRate,
        'receiptVoucherUrl': receiptVoucherUrl,
        'shipmentIds': shipmentIds,
        'createdBy': createdBy,
        'occurredAt': occurredAt.toIso8601String(),
        'notes': notes,
      };
}

DateTime? _parseTs(dynamic v) {
  if (v == null) return null;
  if (v is DateTime) return v;
  if (v is String) return DateTime.tryParse(v);
  try {
    return (v as dynamic).toDate() as DateTime;
  } catch (_) {
    return null;
  }
}
