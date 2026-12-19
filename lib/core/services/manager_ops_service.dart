import '../../features/v3/services/fcm_worker_client.dart';
import 'dart:math' as math;

import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:firebase_auth/firebase_auth.dart';
import 'package:get/get.dart';

import '../models/manager_ops.dart';
import '../models/order.dart';
import '../../features/shein/data/shein_share_api.dart';
import 'connectivity_service.dart';
import 'notification_service.dart';
import 'offline_sorting_cache.dart';
import 'pricing_service.dart';
import 'auth_service.dart';
import 'vip_delegate_service.dart';
import 'wallet_service.dart';


class RealCartMatchResult {
  final List<ShipmentItemLink> matchedLinks;
  final int cartProductsCount;
  final int cartPiecesCount;
  final double cartSubtotalSar;
  final List<String> warnings;
  final String error;

  const RealCartMatchResult({
    this.matchedLinks = const [],
    this.cartProductsCount = 0,
    this.cartPiecesCount = 0,
    this.cartSubtotalSar = 0,
    this.warnings = const [],
    this.error = '',
  });
}

class ParsedBankMovement {
  final CardTxType type;
  final double amountUsd;
  final double feeUsd;
  final double amountYer;
  final String cardLast4;
  final String accountNo;
  final String timeLabel;
  final String summary;

  const ParsedBankMovement({
    required this.type,
    required this.amountUsd,
    this.feeUsd = 0,
    this.amountYer = 0,
    this.cardLast4 = '',
    this.accountNo = '',
    this.timeLabel = '',
    this.summary = '',
  });
}

class ParsedSheinInvoice {
  final String sheinOrderNo;
  final double paidSar;
  final double paidUsd;
  final double beforeDiscountSar;
  final double savingsSar;
  final double bankCommission;
  final int itemsCount;
  final String cardLast4;
  final String dateLabel;

  const ParsedSheinInvoice({
    this.sheinOrderNo = '',
    this.paidSar = 0,
    this.paidUsd = 0,
    this.beforeDiscountSar = 0,
    this.savingsSar = 0,
    this.bankCommission = 0,
    this.itemsCount = 0,
    this.cardLast4 = '',
    this.dateLabel = '',
  });
}

class ParsedCouponInfo {
  final String couponCode;
  final String discountLabel;
  final String discountType;
  final double discountValue;
  final double minSpendSar;
  final double maxDiscountSar;
  final String accountCode;
  final String expiresAtLabel;
  final String channel; // app | web
  final bool excludesFlash;
  final bool excludesMarketplace;
  final bool isShippingCoupon;
  final bool explicitNoMin;
  final List<String> excludedKeywords;
  final String note;

  const ParsedCouponInfo({
    this.couponCode = '',
    this.discountLabel = '',
    this.discountType = 'percent',
    this.discountValue = 0,
    this.minSpendSar = 0,
    this.maxDiscountSar = 0,
    this.accountCode = '',
    this.expiresAtLabel = '',
    this.channel = 'app',
    this.excludesFlash = false,
    this.excludesMarketplace = false,
    this.isShippingCoupon = false,
    this.explicitNoMin = false,
    this.excludedKeywords = const [],
    this.note = '',
  });
}

class ParsedPasteInfo {
  final List<String> orderSuffixes; // e.g. ['F006']
  final List<String> fullOrderNos; // e.g. ['YS26NV4-F006']
  final List<String> goodsIds;
  final List<String> skuCodes;
  final List<String> urls;
  final int detectedItemCount;
  final double detectedTotalSar;

  const ParsedPasteInfo({
    this.orderSuffixes = const [],
    this.fullOrderNos = const [],
    this.goodsIds = const [],
    this.skuCodes = const [],
    this.urls = const [],
    this.detectedItemCount = 0,
    this.detectedTotalSar = 0,
  });
}

class ParsedWhatsAppTemplate {
  final DivisionSymbol divisionType;
  final String customerLabel;
  final int sectionPieces;
  final int orderTotalPieces;
  final int repeatCount;
  final String couponLabel;
  final double afterCouponSar;
  final String accountCode;
  final String cartUrl;
  final String sheinOrderNo;
  final String trackingNo;
  final double bankCommission;
  final String dateLabel;

  const ParsedWhatsAppTemplate({
    this.divisionType = DivisionSymbol.partA,
    this.customerLabel = '',
    this.sectionPieces = 1,
    this.orderTotalPieces = 1,
    this.repeatCount = 0,
    this.couponLabel = '',
    this.afterCouponSar = 0,
    this.accountCode = '',
    this.cartUrl = '',
    this.sheinOrderNo = '',
    this.trackingNo = '',
    this.bankCommission = 0,
    this.dateLabel = '',
  });
}

class ManagerOpsParser {
  ManagerOpsParser._();

  static String normalizeDigits(String raw) {
    const ar = '٠١٢٣٤٥٦٧٨٩';
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    final b = StringBuffer();
    for (int i = 0; i < raw.length; i++) {
      final ch = raw[i];
      final ia = ar.indexOf(ch);
      final ifa = fa.indexOf(ch);
      if (ia >= 0) {
        b.write(ia);
      } else if (ifa >= 0) {
        b.write(ifa);
      } else if (ch == '٫') {
        b.write('.');
      } else if (ch == '٬') {
        b.write(',');
      } else {
        b.write(ch);
      }
    }
    return b.toString();
  }

  static double _parseNum(String? raw) {
    if (raw == null) return 0;
    var clean = normalizeDigits(raw).trim();
    // إذا كانت الفاصلة العشرية مكتوبة بصيغة 54,27 أو 68,987.91
    if (clean.contains(',') && clean.contains('.')) {
      clean = clean.replaceAll(',', '');
    } else if (clean.contains(',') && !clean.contains('.')) {
      final parts = clean.split(',');
      if (parts.length == 2 && parts[1].length <= 2) {
        clean = '${parts[0]}.${parts[1]}';
      } else {
        clean = clean.replaceAll(',', '');
      }
    }
    return double.tryParse(clean) ?? 0;
  }

  /// يقرأ رسائل البنك وإشعارات تغذية البطاقة ورسائل الشراء والإيداع (حتى لو وُجدت عدة رسائل في صورة واحدة).
  static List<ParsedBankMovement> parseKuraimiMessages(String raw) {
    final text = normalizeDigits(raw);
    final out = <ParsedBankMovement>[];

    // 1) جميع عمليات الشراء من SHEIN.COM داخل النص/اللقطة
    final sheinRe = RegExp(
      r'تم\s+خصم\s+([0-9.,]+)\s*USD[\s\S]{0,140}?(?:SHEIN|shein)[^\n]*(?:بتاريخ\s*([0-9/: ]+))?',
      caseSensitive: false,
    );
    for (final m in sheinRe.allMatches(text)) {
      final usd = _parseNum(m.group(1));
      if (usd <= 0) continue;
      final dt = (m.group(2) ?? '').trim();
      out.add(ParsedBankMovement(
        type: CardTxType.sheinPurchase,
        amountUsd: usd,
        timeLabel: dt,
        summary: 'خصم شراء SHEIN.COM ($usd USD)',
      ));
    }

    // 2) رسالة SMS لتغذية البطاقة: "تم خصم 22,461.18 مقابل تغذية بطاقة 4588***"
    final topupSmsRe = RegExp(
      r'تم\s+خصم\s+([0-9.,]+)[\s\S]{0,60}?مقابل\s+تغذية\s+بطاقة\s*\*?([0-9]{3,6})\*?',
      caseSensitive: false,
    );
    for (final m in topupSmsRe.allMatches(text)) {
      final yer = _parseNum(m.group(1));
      final last4 = (m.group(2) ?? '').replaceAll('*', '');
      if (yer > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.topupBusiness,
          amountUsd: 0,
          amountYer: yer,
          cardLast4: last4,
          summary: 'تغذية بطاقة ***$last4 بمبلغ $yer YER',
        ));
      }
    }

    // 3) إشعار تغذية البطاقة الكامل من التطبيق (مثل 43.00 USD + 0.86 USD + 68,987.91 YER)
    if (text.contains('تغذية البطاقة') ||
        text.contains('رسوم تغذية') ||
        text.contains('بـعملة') ||
        text.contains('بعملة الحساب')) {
      final cardM = RegExp(r'\*{2,4}\s*([0-9]{4})|([0-9]{4})\s*\*{2,4}')
          .firstMatch(text);
      final last4 = cardM?.group(1) ?? cardM?.group(2) ?? '';
      final accM = RegExp(r'(?:من حساب|جاري|YER-)[^\d]*(\d{6,12})').firstMatch(text);
      final usdMatches = RegExp(r'([0-9.,]+)\s*USD', caseSensitive: false)
          .allMatches(text)
          .map((e) => _parseNum(e.group(1)))
          .where((v) => v > 0)
          .toList()
        ..sort();
      final yerM = RegExp(r'([0-9.,]+)\s*YER', caseSensitive: false).firstMatch(text);
      final yerVal = _parseNum(yerM?.group(1));

      double netUsd = 0;
      double feeUsd = 0;
      if (usdMatches.length >= 2) {
        feeUsd = usdMatches.first;
        // غالباً القائمة فيها fee، net، و total = net + fee
        for (final v in usdMatches) {
          if (v > feeUsd && (netUsd == 0 || v < usdMatches.last)) {
            netUsd = v;
          }
        }
        if (netUsd <= 0) netUsd = usdMatches[usdMatches.length - 1] - feeUsd;
      } else if (usdMatches.length == 1) {
        netUsd = usdMatches.first;
      }
      if (netUsd > 0 || yerVal > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.topupBusiness,
          amountUsd: netUsd,
          feeUsd: feeUsd,
          amountYer: yerVal,
          cardLast4: last4,
          accountNo: accM?.group(1) ?? '',
          summary: 'إشعار تغذية ***$last4: $netUsd USD ($yerVal YER)',
        ));
      }
    }

    // 4) إشعار إيداع/استرداد من البطاقة للحساب البنكي: "تم ايداع 4,694.76 من بطاقة 4588***"
    final depositRe = RegExp(
      r'تم\s+(?:ايداع|إيداع)\s+([0-9.,]+)\s+من\s+بطاقة\s*\*?([0-9]{3,6})\*?',
      caseSensitive: false,
    );
    for (final m in depositRe.allMatches(text)) {
      final yer = _parseNum(m.group(1));
      final last4 = (m.group(2) ?? '').replaceAll('*', '');
      if (yer > 0) {
        out.add(ParsedBankMovement(
          type: CardTxType.bankRefundDeposit,
          amountUsd: 0,
          amountYer: yer,
          cardLast4: last4,
          summary: 'إيداع من بطاقة ***$last4 للحساب: $yer YER',
        ));
      }
    }

    return out;
  }

  /// استخراج رمز المنتج الكامل (se|sk|sg|sw|sm|sl|sp...) أو أي بادئة شي إن بحرفين متبوعة بـ 10+ أرقام.
  static String extractSkuCode(String raw) {
    final text = normalizeDigits(raw);
    final m = RegExp(r'\b([a-z]{2}\d{10,})\b', caseSensitive: false).firstMatch(text);
    return m == null ? '' : m.group(1)!.toLowerCase();
  }

  /// استخراج آخر 4 أرقام سواءً من رمز تتبع IMILE/SHEIN أو من كود قطعة se/sk/...
  static String extractSkuLast4(String raw) {
    final clean = normalizeDigits(raw).split('|').first.trim();
    if (clean.isEmpty) return '';
    final sku = extractSkuCode(clean);
    if (sku.length >= 4) return sku.substring(sku.length - 4);
    final digits = clean.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.length >= 4) return digits.substring(digits.length - 4);
    return digits;
  }

  /// مطابقة الطلب برقم كامل (YS26...-F006) أو بالرمز المختصر (آخر حرف + 3 أرقام مثل F006).
  static Order? matchOrderByCodeOrSuffix(List<Order> orders, String rawQuery) {
    final q = normalizeDigits(rawQuery).trim().toUpperCase();
    if (q.isEmpty) return null;
    final suffixM = RegExp(r'([A-Z]\d{3})\b').firstMatch(q);
    final token = suffixM?.group(1) ?? q;
    for (final o in orders) {
      final up = o.orderNo.toUpperCase();
      if (up.endsWith(token) || up.endsWith('-$token') || up.contains(token)) {
        return o;
      }
    }
    return null;
  }

  /// استخراج شروط الكوبون ذكياً من نص منسوخ أو OCR لقطة شاشة كوبون شي إن (يدعم العربي + نص ML Kit اللاتيني).
  static ParsedCouponInfo parseCouponTextOrOcr(String raw) {
    final text = normalizeDigits(raw).replaceAll('٪', '%').replaceAll('﷼', ' SR ');
    // إزالة التواريخ والمؤقتات التنازلية حتى لا تختلط أرقامها بسقف الخصم أو الحد الأدنى
    final textNoDates = text
        .replaceAll(RegExp(r'20\d{2}[/-]\d{1,2}[/-]\d{1,2}(?:\s+\d{1,2}:\d{2})?'), ' ')
        .replaceAll(RegExp(r'\b\d{1,2}\s*:\s*\d{1,2}(?:\s*:\s*\d{1,2})?\b'), ' ');

    final pctM = RegExp(r'(\d{1,2}(?:\.\d+)?)\s*%').firstMatch(textNoDates);
    final fixedM = RegExp(
      r'(?:خصم|وفّر|وفر|off|save|discount)[^\d\n]{0,12}([0-9.,]+)\s*(?:SAR|SR|ر\.?س|ريال|\$)?|([0-9.,]+)\s*(?:SAR|SR|ر\.?س|ريال)\s*(?:off|discount|خصم)?',
      caseSensitive: false,
    ).firstMatch(textNoDates);

    String discType = 'percent';
    double discVal = 0;
    String discLabel = '';
    if (pctM != null) {
      discVal = _parseNum(pctM.group(1));
      discType = 'percent';
      discLabel = '${discVal.toStringAsFixed(discVal == discVal.roundToDouble() ? 0 : 1)}%';
    } else if (fixedM != null) {
      discVal = _parseNum(fixedM.group(1) ?? fixedM.group(2));
      discType = 'fixed';
      discLabel = '${discVal.toStringAsFixed(0)} ر.س';
    }

    final noMinExplicit = RegExp(
      r'بدون\s*حد\s*أدنى|لا\s*يوجد\s*حد\s*أدنى|دون\s*حد\s*أدنى|بلا\s*حد\s*أدنى|على\s*(?:جميع|كل)\s*(?:المنتجات|الطلبات)|no\s*min(?:imum)?(?:\s*spend)?|all\s*(?:items|orders|products)|SHEIN\s*Saver',
      caseSensitive: false,
    ).hasMatch(textNoDates);

    final minM = noMinExplicit
        ? null
        : RegExp(
            r'(?:طلبات\s*أكثر\s*من|أكثر\s*من|فوق|حد\s*أدنى|orders?\s*over|min(?:imum)?\s*(?:spend)?|للطلبات\s*(?:فوق|من)|>)[^\d\n]{0,18}(?:SR|SAR)?\s*([0-9.,]+)',
            caseSensitive: false,
          ).firstMatch(textNoDates);

    final maxM = RegExp(
      r'(?:الحد\s*الأقصى|بحد\s*أقصى|سقف\s*الخصم|حتى\s*خصم|up\s*to|max(?:imum)?\s*(?:discount|off)?)[^\d\n]{0,18}(?:SR|SAR)?\s*([0-9.,]+)',
      caseSensitive: false,
    ).firstMatch(textNoDates);

    double minSpend = _parseNum(minM?.group(1));
    double maxDiscount = _parseNum(maxM?.group(1));

    // استخلاص أرقام OCR اللاتيني إذا سقطت الكلمات العربية (مثل 40% + 93.57 + 149 أو 42% + SR42)
    if (discVal > 0 && discType == 'percent') {
      final srNumM = RegExp(r'\b(?:SR|SAR)\s*([0-9]+(?:\.[0-9]+)?)\b', caseSensitive: false)
          .firstMatch(textNoDates);
      if (maxDiscount <= 0 && srNumM != null) {
        final v = _parseNum(srNumM.group(1));
        if (v > 0 && (v - minSpend).abs() > 0.01) {
          maxDiscount = v;
        }
      }
      if ((maxDiscount <= 0 || (!noMinExplicit && minSpend <= 0))) {
        final cands = <double>[];
        for (final m in RegExp(r'\b(\d{2,4}(?:\.\d{1,2})?)\b').allMatches(textNoDates)) {
          final rawNum = m.group(1)!;
          final v = _parseNum(rawNum);
          if (v <= 0 || v == discVal || v > 3000) continue;
          if (!cands.contains(v)) cands.add(v);
        }
        if (cands.isNotEmpty) {
          cands.sort();
          final decCand = cands.where((x) => (x - x.roundToDouble()).abs() > 0.01).toList();
          if (maxDiscount <= 0 && decCand.isNotEmpty) {
            maxDiscount = decCand.first;
          }
          final remaining = cands.where((x) => (x - maxDiscount).abs() > 0.01).toList();
          if (maxDiscount <= 0 && remaining.length >= 2) {
            maxDiscount = remaining.first;
            if (!noMinExplicit && minSpend <= 0 && remaining.last >= 80) {
              minSpend = remaining.last;
            }
          } else if (!noMinExplicit && minSpend <= 0 && remaining.isNotEmpty) {
            final big = remaining.lastWhere((x) => x >= 89, orElse: () => 0);
            if (big > 0) minSpend = big;
          }
        }
      }
    }

    String parsedCode = '';
    final explicitCodeM = RegExp(
      r'(?:code|كود|الرمز)\s*[:：]?\s*([A-Z0-9][A-Z0-9\-]{3,22})',
      caseSensitive: false,
    ).firstMatch(text);
    if (explicitCodeM != null) {
      parsedCode = explicitCodeM.group(1) ?? '';
    } else {
      for (final m in RegExp(
        r'\b([A-Z]{2,6}[-]?[0-9]{2,8}(?:[-]?[A-Z0-9]{2,12})?)\b',
        caseSensitive: false,
      ).allMatches(textNoDates)) {
        final cand = m.group(1) ?? '';
        if (RegExp(r'^SR\d+$', caseSensitive: false).hasMatch(cand)) continue;
        parsedCode = cand;
        break;
      }
    }

    final accM = RegExp(r'([YS]\.\d+\s*\|\s*[A-Z0-9]+|[YS]\.\d+)', caseSensitive: false)
        .firstMatch(text);
    final expM = RegExp(
      r'(?:ينتهي|صالح\s*حتى|expires?|valid\s*(?:until|thru))\s*[:：]?\s*([^\n]{4,22})',
      caseSensitive: false,
    ).firstMatch(text);

    final isWeb = RegExp(r'\bweb\b|المتصفح|الويب', caseSensitive: false).hasMatch(text);
    final isShipping = RegExp(
      r'كوبون\s*شحن|خصم\s*(?:على\s*)?الشحن|shipping\s*coupon|free\s*shipping',
      caseSensitive: false,
    ).hasMatch(text);
    final excludesMkt = RegExp(
      r'marketplace|المنتجات\s*الترويجية|ترويجية|لمنتجات\s*مختارة|منتجات\s*محددة|selected\s*(?:items|products)',
      caseSensitive: false,
    ).hasMatch(text);
    final noFlash = RegExp(
      r'لا\s*يشمل\s*(?:منتجات\s*)?(?:العرض\s*السريع|التخفيضات|الخصومات|الفلاش)|عدا\s*(?:الفلاش|العروض)|مستثنى|باستثناء|غير\s*شامل\s*الفلاش|no\s*flash|exclude\s*(?:flash|sale|discounted)',
      caseSensitive: false,
    ).hasMatch(text);

    final excludedKws = <String>[];
    if (RegExp(r'فلاش|عرض\s*سريع|flash', caseSensitive: false).hasMatch(text)) {
      excludedKws.addAll(['فلاش', 'flash']);
    }
    if (excludesMkt) {
      excludedKws.addAll(['Marketplace', 'ترويجية', 'صفقة']);
    }
    if (RegExp(r'لا\s*يشمل\s*الإكسسوار|بدون\s*اكسسوار|exclude\s*accessor', caseSensitive: false).hasMatch(text)) {
      excludedKws.addAll(['إكسسوار', 'اكسسوار']);
    }
    if (RegExp(r'لا\s*يشمل\s*الأحذية|exclude\s*shoes', caseSensitive: false).hasMatch(text)) {
      excludedKws.addAll(['حذاء', 'أحذية', 'صندل']);
    }

    final noteParts = <String>[];
    if (isShipping) noteParts.add('كوبون شحن فقط');
    if (excludesMkt) noteParts.add('يستثني Marketplace والمنتجات الترويجية');
    if (noFlash) noteParts.add('يستثني عروض الفلاش/بعض المنتجات');
    if (noMinExplicit) noteParts.add('بدون حد أدنى');

    return ParsedCouponInfo(
      couponCode: parsedCode.toUpperCase().trim(),
      discountLabel: discLabel,
      discountType: discType,
      discountValue: discVal,
      minSpendSar: noMinExplicit ? 0 : minSpend,
      maxDiscountSar: maxDiscount,
      accountCode: (accM?.group(1) ?? '').trim(),
      expiresAtLabel: (expM?.group(1) ?? '').trim(),
      channel: isWeb ? 'web' : 'app',
      excludesFlash: noFlash,
      excludesMarketplace: excludesMkt,
      isShippingCoupon: isShipping,
      explicitNoMin: noMinExplicit,
      excludedKeywords: excludedKws.toSet().toList(),
      note: noteParts.join(' · '),
    );
  }

  /// استخراج الروابط وأرقام الطلبات ومعرفات المنتجات ورموز SKU من النص أو الرابط الملصوق في التقسيم.
  static ParsedPasteInfo parsePastedSheinCartOrOrder(String raw) {
    final text = normalizeDigits(raw);
    final fullNos = RegExp(r'\b(YS[A-Z0-9-]+)\b', caseSensitive: false)
        .allMatches(text)
        .map((m) => m.group(1)!.toUpperCase())
        .toSet()
        .toList();
    final suffixes = RegExp(r'\b([A-Z]\d{3})\b')
        .allMatches(text.toUpperCase())
        .map((m) => m.group(1)!)
        .toSet()
        .toList();
    final gids = <String>{};
    for (final m in RegExp(r'-p-(\d{5,14})\.html', caseSensitive: false).allMatches(text)) {
      gids.add(m.group(1)!);
    }
    for (final m in RegExp(r'''(?:goods_id|goodsId)[=:\s"']+(\d{5,14})''', caseSensitive: false).allMatches(text)) {
      gids.add(m.group(1)!);
    }
    final skus = RegExp(r'\b((?:se|sk|sg|sw|sm|sl|sp)\d{10,})\b', caseSensitive: false)
        .allMatches(text)
        .map((m) => m.group(1)!.toLowerCase())
        .toSet()
        .toList();
    final urls = RegExp(r'https?://[^\s]+', caseSensitive: false)
        .allMatches(text)
        .map((m) => m.group(0)!)
        .toList();
    final cntM = RegExp(r'(?:items?|قطعة|قطع)\s*[:：]?\s*(\d+)|\b(\d+)\s*(?:قطعة|قطع|items?)', caseSensitive: false)
        .firstMatch(text);
    final detCount = int.tryParse(cntM?.group(1) ?? cntM?.group(2) ?? '') ?? 0;
    final totalM = RegExp(r'(?:المجموع|الإجمالي|total|SAR|ر\.س)\s*[:：]?\s*([0-9.,]+)', caseSensitive: false)
        .firstMatch(text);
    final detTotal = _parseNum(totalM?.group(1));

    return ParsedPasteInfo(
      orderSuffixes: suffixes,
      fullOrderNos: fullNos,
      goodsIds: gids.toList(),
      skuCodes: skus,
      urls: urls,
      detectedItemCount: detCount > 0 ? detCount : (gids.length > skus.length ? gids.length : skus.length),
      detectedTotalSar: detTotal,
    );
  }

  static ParsedSheinInvoice parseSheinInvoice(String raw) {
    final text = normalizeDigits(raw);
    final gshM = RegExp(r'\b(GSH[A-Z0-9]{6,})\b', caseSensitive: false)
        .firstMatch(text);
    final dateM =
        RegExp(r'(20\d{2}[/-]\d{1,2}[/-]\d{1,2}(?:\s+\d{1,2}:\d{2})?|\d{1,2}[/-]\d{1,2}[/-]20\d{2})')
            .firstMatch(text);

    double paid = 0;
    double paidUsd = 0;
    double subtotal = 0;
    double savings = 0;
    double comm = 0;

    final paidM = RegExp(
      r'(?:المجموع\s*المدفوع|الإجمالي\s*المدفوع|المبلغ\s*المدفوع|Grand\s*Total|Order\s*Total|Total\s*Paid|المجموع)\s*[:：]?\s*(?:SAR|SR|ر\.?س)?\s*([0-9.,]+)',
      caseSensitive: false,
    ).firstMatch(text);
    if (paidM != null) paid = _parseNum(paidM.group(1));

    final usdM = RegExp(r'([0-9.,]+)\s*(?:USD|\$)', caseSensitive: false).firstMatch(text);
    if (usdM != null) paidUsd = _parseNum(usdM.group(1));

    final subM = RegExp(
      r'(?:إجمالي\s*المبلغ|سعر\s*التجزئة|المجموع\s*الفرعي|Subtotal|Items?\s*Total)\s*[:：]?\s*(?:SAR|SR|ر\.?س)?\s*([0-9.,]+)',
      caseSensitive: false,
    ).firstMatch(text);
    if (subM != null) subtotal = _parseNum(subM.group(1));

    final savM = RegExp(
      r'(?:خصم\s*الكوبون|توفير|الخصم|Coupon\s*Discount|Discount|Saved)\s*[:：]?\s*-?\s*(?:SAR|SR|ر\.?س)?\s*([0-9.,]+)',
      caseSensitive: false,
    ).firstMatch(text);
    if (savM != null) savings = _parseNum(savM.group(1));
    if (savings <= 0 && subtotal > paid && paid > 0) savings = subtotal - paid;

    final commM = RegExp(r'(?:عمولة|رسوم\s*البنك|fee)\s*[:：]?\s*([0-9.,]+)', caseSensitive: false)
        .firstMatch(text);
    if (commM != null) comm = _parseNum(commM.group(1));

    final countM = RegExp(r'(?:عدد\s*القطع|المنتجات|Items?)\s*[:：]?\s*(\d+)|(\d+)\s*(?:قطعة|قطع|items?)', caseSensitive: false)
        .firstMatch(text);
    final itemsCount = int.tryParse(countM?.group(1) ?? countM?.group(2) ?? '') ?? 0;

    final cardM = RegExp(r'(?:\*{2,4}|Ending\s*in|بطاقة)\s*(\d{4})', caseSensitive: false)
        .firstMatch(text);

    return ParsedSheinInvoice(
      sheinOrderNo: (gshM?.group(1) ?? '').toUpperCase(),
      paidSar: paid,
      paidUsd: paidUsd,
      beforeDiscountSar: subtotal,
      savingsSar: savings,
      bankCommission: comm,
      itemsCount: itemsCount,
      cardLast4: cardM?.group(1) ?? '',
      dateLabel: (dateM?.group(1) ?? '').trim(),
    );
  }

  static ParsedWhatsAppTemplate parseWhatsAppTemplate(String raw) {
    final text = normalizeDigits(raw);
    DivisionSymbol div = DivisionSymbol.partA;
    if (text.contains('💢')) {
      div = DivisionSymbol.full;
    } else if (text.contains('🅰️')) {
      div = DivisionSymbol.partA;
    } else if (text.contains('🅱️')) {
      div = DivisionSymbol.partB;
    } else if (text.contains('©️')) {
      div = DivisionSymbol.partC;
    } else if (text.contains('🆎')) {
      div = DivisionSymbol.partD;
    } else if (text.contains('🆑')) {
      div = DivisionSymbol.partE;
    } else if (text.contains('♻️')) {
      div = DivisionSymbol.replacement;
    } else if (text.contains('🚫')) {
      div = DivisionSymbol.urgent;
    }

    final gshM =
        RegExp(r'\b(GSH[A-Z0-9]{6,})\b', caseSensitive: false).firstMatch(text);
    final urlM =
        RegExp(r'https?://[^\s]+', caseSensitive: false).firstMatch(text);
    final numsAfterPiece = RegExp(r'🔢[^\d\n]{0,6}(\d+)').allMatches(text).toList();
    int secPieces = 1;
    int totalPieces = 1;
    if (numsAfterPiece.isNotEmpty) {
      secPieces = int.tryParse(numsAfterPiece.first.group(1) ?? '') ?? 1;
      totalPieces = numsAfterPiece.length >= 2
          ? (int.tryParse(numsAfterPiece[1].group(1) ?? '') ?? secPieces)
          : secPieces;
    }
    final repM = RegExp(r'🔂[^\d\n]{0,6}(\d+)').firstMatch(text);
    final coupM = RegExp(r'🪙[^\d\n]{0,6}(\d+%?)').firstMatch(text);
    final priceM = RegExp(r'💰[^\d\n]{0,8}([0-9.,]+)').firstMatch(text);
    final commM = RegExp(r'💱[^\d\n]{0,8}([0-9.,]+)').firstMatch(text);
    final trackM = RegExp(r'(?:🟡|رقم التتبع)[^\d\n]*(\d{4,24})').firstMatch(text);
    final accM = RegExp(r'(?:👑|♕𐩢)[^\n]*?([YS]\.?[^\n`]+)', caseSensitive: false)
        .firstMatch(text);
    final dateM = RegExp(r'📆[^\n|]*\|\s*([^\n]+)').firstMatch(text);

    // اسم العميل بعد رمز القسم الأول
    String customer = '';
    final custM = RegExp(r'[💢🅰️🅱️©️🆎🆑♻️🚫]\s*\|?\s*([^|\n🔢🪙]+)').firstMatch(text);
    if (custM != null) {
      customer = (custM.group(1) ?? '').trim();
    }

    return ParsedWhatsAppTemplate(
      divisionType: div,
      customerLabel: customer,
      sectionPieces: secPieces,
      orderTotalPieces: totalPieces,
      repeatCount: int.tryParse(repM?.group(1) ?? '') ?? 0,
      couponLabel: (coupM?.group(1) ?? '').trim(),
      afterCouponSar: _parseNum(priceM?.group(1)),
      accountCode: (accM?.group(1) ?? '').replaceAll('`', '').trim(),
      cartUrl: (urlM?.group(0) ?? '').trim(),
      sheinOrderNo: (gshM?.group(1) ?? '').toUpperCase(),
      trackingNo: (trackM?.group(1) ?? '').trim(),
      bankCommission: _parseNum(commM?.group(1)),
      dateLabel: (dateM?.group(1) ?? '').trim(),
    );
  }

  /// توليد قالب التجهيز والتقسيم المعتمد لنسخه في جروبات الواتساب.
  static String buildDivisionWhatsAppText(SheinShipment s) {
    final buf = StringBuffer();
    if (s.isUrgentPriority || s.divisionType == DivisionSymbol.urgent) {
      buf.write('⚡ عاجل | ');
    }
    buf.write('${s.divisionType.emoji}| ${s.customerLabel} ');
    buf.write('🔢|${s.sectionPieces}');
    final cleanCoup = s.couponLabel.trim();
    final isZeroCoupon = cleanCoup.isEmpty || cleanCoup == '0' || cleanCoup == '0%' || cleanCoup == '0.0%';
    if (!isZeroCoupon) buf.write(' 🪙|$cleanCoup');
    if (s.couponCode.isNotEmpty) buf.write(' (كود: ${s.couponCode})');
    buf.write(' | 🔢 ${s.orderTotalPieces}');
    if (s.afterCouponSar > 0) {
      buf.write(' | 💰:${s.afterCouponSar.toStringAsFixed(2)}﷼');
    }
    if (s.repeatCount > 0) buf.write(' | 🔂:${s.repeatCount}');
    if (s.yemenOrderRefs.isNotEmpty) {
      buf.write(' | 🧾:${s.yemenOrderRefs.join(", ")}');
    }
    final divAcc = s.effectiveDivisionAccount;
    if (divAcc.isNotEmpty) {
      buf.write('\n\n👑 حساب التقسيم: `$divAcc`');
    }
    if (s.uploadAccountCode.isNotEmpty && s.uploadAccountCode != divAcc) {
      buf.write('\n💳 حساب الرفع: `${s.uploadAccountCode}`');
    }
    if (s.cartUrl.isNotEmpty) {
      buf.write('\n\n${s.cartUrl}');
    }
    return buf.toString();
  }

  /// توليد قالب الشحنة المعتمدة بعد الطلب/التتبع بنفس رموز المدير.
  static String buildOrderedWhatsAppText(SheinShipment s) {
    final buf = StringBuffer();
    if (s.isUrgentPriority || s.isUrgentYemen) buf.writeln('⚡🔴 عاجل أولوية');
    buf.writeln('🟢 `${s.sheinOrderNo.isEmpty ? "—" : s.sheinOrderNo}`');
    if (s.customerLabel.isNotEmpty) buf.writeln('👤 ${s.customerLabel}');
    if (s.yemenOrderRefs.isNotEmpty) {
      buf.writeln('🧾 طلبات اليمن: ${s.yemenOrderRefs.join(" · ")}');
    }
    buf.writeln();
    buf.writeln('🟡 رقم التتبع');
    if (s.trackingNo.isNotEmpty) buf.writeln(s.trackingNo);
    buf.writeln();
    buf.writeln('🔢 | ${s.sectionPieces}');
    if (s.beforeDiscountSar > 0) {
      buf.writeln('💵 قبل الخصم: ${s.beforeDiscountSar.toStringAsFixed(2)} SAR · توفير: ${s.couponSavingsSar.toStringAsFixed(2)} SAR');
    }
    final paidVal = s.paidSar > 0 ? s.paidSar : s.afterCouponSar;
    if (paidVal > 0) buf.writeln('💰 المدفوع: ${paidVal.toStringAsFixed(2)} SAR');
    if (s.shipmentDateLabel.isNotEmpty) {
      buf.writeln('\n📆 | ${s.shipmentDateLabel}');
    }
    if (s.bankCommission > 0) {
      buf.writeln('\n💱: ${s.bankCommission.toStringAsFixed(2)}');
    }
    final upAcc = s.effectiveUploadAccount;
    if (upAcc.isNotEmpty) {
      buf.writeln('\n♕𐩢 | `$upAcc`');
    }
    return buf.toString().trim();
  }

  /// معاينة نص الحالة الجاهزة للنسخ في المراحل 4–8 (الشحن والفرز والتوصيل).
  static String buildCouponSortManifestText({
    required String couponLabel,
    required List<SheinShipment> shipments,
    List<SortingRecord> records = const [],
  }) {
    final sortedMap = <String, int>{};
    final missingMap = <String, int>{};
    for (final r in records) {
      final k = '${r.shipmentId}:${r.orderId}:${r.itemIndex}';
      if (r.status == 'missing_reported') {
        missingMap[k] = (missingMap[k] ?? 0) + r.qty;
      } else if (r.status == 'sorted' || r.status == 'consolidated') {
        sortedMap[k] = (sortedMap[k] ?? 0) + r.qty;
      }
    }
    final allItems = <({SheinShipment s, ShipmentItemLink item})>[];
    for (final s in shipments) {
      for (final it in s.linkedItems) {
        allItems.add((s: s, item: it));
      }
    }
    final totalPieces = allItems.fold<int>(0, (sum, e) => sum + e.item.qty);
    final totalNet = shipments.fold<double>(0, (sum, s) => sum + s.afterCouponSar);
    final totalSave = shipments.fold<double>(0, (sum, s) => sum + s.couponSavingsSar);
    final sortedPieces = allItems.fold<int>(0, (sum, e) {
      final k = '${e.s.id}:${e.item.orderId}:${e.item.itemIndex}';
      return sum + (sortedMap[k] ?? 0);
    });

    final lines = <String>[
      '📦 كشف فرز وشراء كوبون: $couponLabel',
      '📊 القطع: $totalPieces (مفروز: $sortedPieces) | التوفير: -${totalSave.toStringAsFixed(0)} ر.س | الصافي: ${totalNet.toStringAsFixed(2)} ر.س',
      '──────────────────────────',
    ];
    for (int i = 0; i < allItems.length; i++) {
      final e = allItems[i];
      final k = '${e.s.id}:${e.item.orderId}:${e.item.itemIndex}';
      final st = (missingMap[k] ?? 0) > 0
          ? '✕ ناقص'
          : (sortedMap[k] ?? 0) >= e.item.qty
              ? '✓ مفروز'
              : '○ بانتظار الفرز';
      final shortRef = e.item.orderNo.contains('-')
          ? e.item.orderNo.split('-').last
          : e.item.orderNo;
      lines.add(
        '${i + 1}. [$shortRef] ×${e.item.qty} · ${e.item.title}${e.s.trackingNo.isNotEmpty ? " · تتبع:${extractSkuLast4(e.s.trackingNo)}" : ""} · $st',
      );
    }
    return lines.join('\n');
  }

  static String buildStagePreviewText(SheinShipment s) {
    final lines = <String>[
      '${s.milestone.emoji} ${s.milestone.labelAr}',
      if (s.sheinOrderNo.isNotEmpty) '🟢 شحنة: ${s.sheinOrderNo}',
      if (s.trackingNo.isNotEmpty) '🟡 تتبع: ${s.trackingNo} (آخر 4: ${extractSkuLast4(s.trackingNo)})',
      if (s.customerLabel.isNotEmpty) '👤 المستلم: ${s.customerLabel}',
      if (s.yemenOrderRefs.isNotEmpty) '🧾 الطلبات: ${s.yemenOrderRefs.join(" · ")}',
      '🔢 عدد القطع: ${s.sectionPieces}',
      if (s.govShippingOffice.isNotEmpty)
        '🏢 مكتب المحافظات: ${s.govShippingOffice}${s.govWaybillNo.isNotEmpty ? " · بوليصة: ${s.govWaybillNo}" : ""}',
    ];
    return lines.join('\n');
  }

  /// الطريقة الأولى: جلب محتوى رابط سلة شي إن الحقيقي ومطابقة كل قطعة مع طلبات العملاء المسجلة.
  static Future<RealCartMatchResult> matchRealSheinCartUrl({
    required String cartUrl,
    required List<Order> orders,
  }) async {
    try {
      final rawProducts = await SheinShareApi().fetchSharedCart(cartUrl);
      if (rawProducts.isEmpty) {
        return const RealCartMatchResult(
          error: 'لم يتم العثور على منتجات داخل رابط سلة شي إن.',
        );
      }

      final links = <ShipmentItemLink>[];
      final warnings = <String>[];
      final unmatchedTitles = <String>[];
      int totalPieces = 0;
      double totalSar = 0;

      for (final p in rawProducts) {
        final gid = (p['goodsId'] ?? '').toString().trim();
        final pSku = (p['sku'] ?? '').toString().trim().toLowerCase();
        final pTitle = (p['title'] ?? '').toString().trim();
        final pQty = (p['quantity'] is num) ? (p['quantity'] as num).toInt() : 1;
        final pPrice = (p['sourcePrice'] is num) ? (p['sourcePrice'] as num).toDouble() : 0.0;
        totalPieces += pQty;
        totalSar += pPrice * pQty;

        Order? matchedOrder;
        int matchedIdx = -1;
        OrderItem? matchedItem;

        for (final o in orders) {
          if (o.status == OrderStatus.cancelled || o.status == OrderStatus.delivered) continue;
          for (int i = 0; i < o.items.length; i++) {
            final it = o.items[i];
            final sameGid = gid.isNotEmpty && it.goodsId.trim() == gid;
            final sameSku = pSku.isNotEmpty && it.sku.trim().toLowerCase() == pSku;
            if (sameGid || sameSku) {
              matchedOrder = o;
              matchedIdx = i;
              matchedItem = it;
              break;
            }
          }
          if (matchedOrder != null) break;
        }

        if (matchedOrder != null && matchedItem != null) {
          final cust = matchedOrder.receiverName.isNotEmpty
              ? matchedOrder.receiverName
              : matchedOrder.address.receiverName;
          final effectivePrice = pPrice > 0.05 ? pPrice : matchedItem.unitPriceSar;
          if (pQty != matchedItem.qty) {
            warnings.add('⚠️ اختلاف كمية ($pTitle): في رابط شي إن $pQty مقابل ${matchedItem.qty} في طلب ${matchedOrder.orderNo}');
          }
          if (pPrice > 0.05 && matchedItem.unitPriceSar > 0 && (pPrice - matchedItem.unitPriceSar).abs() > 2) {
            warnings.add('⚠️ فرق سعر ($pTitle): شي إن ${pPrice.toStringAsFixed(1)} ر.س مقابل ${matchedItem.unitPriceSar.toStringAsFixed(1)} ر.س');
          }
          links.add(ShipmentItemLink(
            orderId: matchedOrder.id,
            orderNo: matchedOrder.orderNo,
            customerName: cust,
            itemIndex: matchedIdx,
            title: matchedItem.title.isNotEmpty ? matchedItem.title : pTitle,
            goodsId: gid.isNotEmpty ? gid : matchedItem.goodsId,
            sku: matchedItem.sku.isNotEmpty ? matchedItem.sku : pSku,
            qty: pQty,
            unitPriceSar: effectivePrice,
            productUrl: matchedItem.productUrl.isNotEmpty
                ? matchedItem.productUrl
                : (p['productUrl'] ?? '').toString(),
            imageUrl: matchedItem.imageUrl.isNotEmpty
                ? matchedItem.imageUrl
                : (p['imageUrl'] ?? '').toString(),
            isUrgent: matchedItem.isUrgent,
            isFlashOrExcluded: matchedItem.isFlashOrExcluded,
            isPreorder: matchedItem.isPreorder,
          ));
        } else {
          unmatchedTitles.add('$pTitle (×$pQty)');
          links.add(ShipmentItemLink(
            orderId: '',
            orderNo: 'رابط-شي-إن',
            customerName: 'قطعة من رابط السلة',
            itemIndex: links.length,
            title: pTitle.isEmpty ? 'منتج SHEIN #$gid' : pTitle,
            goodsId: gid,
            sku: pSku,
            qty: pQty,
            unitPriceSar: pPrice,
            productUrl: (p['productUrl'] ?? '').toString(),
            imageUrl: (p['imageUrl'] ?? '').toString(),
          ));
        }
      }

      if (unmatchedTitles.isNotEmpty) {
        warnings.add('ℹ️ ${unmatchedTitles.length} قطعة في رابط شي إن غير مربوطة بطلب مسجل حالياً.');
      }

      return RealCartMatchResult(
        matchedLinks: links,
        cartProductsCount: rawProducts.length,
        cartPiecesCount: totalPieces,
        cartSubtotalSar: totalSar,
        warnings: warnings,
      );
    } catch (e) {
      return RealCartMatchResult(error: '$e');
    }
  }
}

/// قسم مقترح من محرك التقسيم الذكي.
class PlannedSection {
  final DivisionSymbol symbol;
  final String title;
  final List<ShipmentItemLink> items;
  final SheinCouponEntry? coupon;
  final CouponEval? couponEval;
  final bool isUrgentPriority;
  final String reasonAr;

  const PlannedSection({
    required this.symbol,
    required this.title,
    required this.items,
    this.coupon,
    this.couponEval,
    this.isUrgentPriority = false,
    this.reasonAr = '',
  });

  int get piecesCount => items.fold<int>(0, (s, i) => s + i.qty);
  double get subtotalSar => items.fold<double>(0, (s, i) => s + i.lineTotalSar);
  double get estimatedSavingsSar => couponEval?.netSavingsSar ?? 0;
  double get afterCouponSar => math.max(0, subtotalSar - estimatedSavingsSar);
}

class UnassignedPlanItem {
  final ShipmentItemLink item;
  final String reasonAr;

  const UnassignedPlanItem({required this.item, required this.reasonAr});
}

class SmartPlanResult {
  final List<PlannedSection> sections;
  final double totalBeforeSar;
  final double totalSavingsSar;
  final List<UnassignedPlanItem> unassignedItems;
  final int excludedCount;

  const SmartPlanResult({
    required this.sections,
    required this.totalBeforeSar,
    required this.totalSavingsSar,
    this.unassignedItems = const [],
    this.excludedCount = 0,
  });
}

/// محرك التقسيم الذكي متعدد الكوبونات (3 مراحل تصفية + 3 أوضاع توزيع + فرز كل كوبون على حده).
class SmartDivisionPlanner {
  SmartDivisionPlanner._();

  static SmartPlanResult buildPlan({
    required List<Order> orders,
    required List<SheinShipment> existingShipments,
    required List<SheinCouponEntry> coupons,
    String mode = 'balanced', // max_discount | min_shipments | balanced
    String distributionMode = 'max_savings', // max_savings | priority_waterfall | manual
    Set<String> selectedCouponIds = const {},
    Map<String, String> manualItemCouponMap = const {},
  }) {
    final rawActive = coupons.where((c) => c.active).toList();
    final activeCoupons = (selectedCouponIds.isNotEmpty
            ? rawActive.where((c) => selectedCouponIds.contains(c.id)).toList()
            : rawActive)
        ..sort((a, b) {
          final pa = a.priority;
          final pb = b.priority;
          if (pa != pb) return pa.compareTo(pb);
          return b.parsedNumericDiscount.compareTo(a.parsedNumericDiscount);
        });

    // حساب القطع غير المغطاة بعد في الطلبات النشطة
    final coveredQty = <String, int>{};
    for (final s in existingShipments) {
      for (final it in s.linkedItems) {
        final k = '${it.orderId}_${it.itemIndex}';
        coveredQty[k] = (coveredQty[k] ?? 0) + it.qty;
      }
    }

    final uncoveredUrgent = <ShipmentItemLink>[];
    final uncoveredNormal = <ShipmentItemLink>[];
    final uncoveredFlash = <ShipmentItemLink>[];
    final uncoveredPreorder = <ShipmentItemLink>[];

    for (final o in orders) {
      if (o.status == OrderStatus.cancelled || o.status == OrderStatus.delivered) {
        continue;
      }
      final cust = o.receiverName.isNotEmpty
          ? o.receiverName
          : o.address.receiverName;
      for (int idx = 0; idx < o.items.length; idx++) {
        final it = o.items[idx];
        final cov = coveredQty['${o.id}_$idx'] ?? 0;
        final rem = it.qty - cov;
        if (rem <= 0) continue;
        final link = ShipmentItemLink(
          orderId: o.id,
          orderNo: o.orderNo,
          customerName: cust,
          itemIndex: idx,
          title: it.title,
          goodsId: it.goodsId,
          sku: it.sku,
          qty: rem,
          unitPriceSar: it.unitPriceSar,
          productUrl: it.productUrl,
          imageUrl: it.imageUrl,
          isUrgent: it.isUrgent,
          isFlashOrExcluded: it.isFlashOrExcluded,
          isPreorder: it.isPreorder,
        );
        if (it.isUrgent) {
          uncoveredUrgent.add(link);
        } else if (it.isPreorder) {
          uncoveredPreorder.add(link);
        } else if (it.isFlashOrExcluded) {
          uncoveredFlash.add(link);
        } else {
          uncoveredNormal.add(link);
        }
      }
    }

    CouponEval? pickBestCoupon(List<ShipmentItemLink> items, {required bool hasFlash}) {
      final sum = items.fold<double>(0, (s, i) => s + i.lineTotalSar);
      if (sum <= 0 || activeCoupons.isEmpty) return null;

      CouponEval? best;
      double bestScore = -1;
      for (final c in activeCoupons) {
        if (hasFlash && c.excludesFlash) continue;
        if (items.any((it) => !c.evaluateItemEligibility(it).eligible)) continue;
        final ev = c.evaluateFor(sum);
        if (!ev.meetsMin) continue;
        final favBonus = c.favoriteBy.isNotEmpty ? 4.0 : 0.0;
        final score = ev.netSavingsSar + favBonus;
        if (score > bestScore) {
          bestScore = score;
          best = ev;
        }
      }
      return best;
    }

    final planned = <PlannedSection>[];
    final unassigned = <UnassignedPlanItem>[];

    // 1) أولوية قصوى: عواجل ⚡ (تُجمع معاً لسرعة الرفع والشحن)
    if (uncoveredUrgent.isNotEmpty) {
      final ev = pickBestCoupon(
        uncoveredUrgent,
        hasFlash: uncoveredUrgent.any((i) => i.isFlashOrExcluded),
      );
      planned.add(PlannedSection(
        symbol: DivisionSymbol.urgent,
        title: '⚡ قسم عواجل (${uncoveredUrgent.map((e) => e.customerName).toSet().take(2).join(" + ")})',
        items: uncoveredUrgent,
        coupon: ev?.coupon,
        couponEval: ev,
        isUrgentPriority: true,
        reasonAr: 'أولوية قصوى للرفع الفوري قبل بقية الأقسام',
      ));
    }

    // 2) القطع العادية: تصفية ثلاثية المراحل وتوزيع متعدد الكوبونات (أعلى توفير / أولوية / يدوي)
    if (uncoveredNormal.isNotEmpty) {
      if (activeCoupons.isEmpty) {
        planned.add(PlannedSection(
          symbol: DivisionSymbol.full,
          title: '📦 قسم موحّد بدون كوبون (${uncoveredNormal.length} بند)',
          items: uncoveredNormal,
          reasonAr: 'لا توجد كوبونات مفعّلة — تجميع في قسم واحد',
        ));
      } else {
        final productCoupons = activeCoupons.where((c) => !c.isShippingCoupon).toList();
        final poolCoupons = productCoupons.isNotEmpty ? productCoupons : activeCoupons;

        final byCoupon = <String, List<ShipmentItemLink>>{
          for (final c in poolCoupons) c.id: <ShipmentItemLink>[],
        };
        final runningSar = <String, double>{
          for (final c in poolCoupons) c.id: 0.0,
        };

        /// حساب الفائدة الحدية لإضافة قطعة على كوبون مع احترام سقف الخصم الفعلي والحد الأدنى
        double marginalScore(double lineTotal, SheinCouponEntry c) {
          if (lineTotal <= 0) return 0;
          final cur = runningSar[c.id] ?? 0.0;
          final next = cur + lineTotal;
          final curSave = c.calcFor(cur);
          final nextSave = c.calcFor(next);
          final marginal = math.max(0.0, nextSave - curSave);
          // إذا امتلأ سقف الكوبون (مثلاً 42% بسقف 42 -> امتلأت 100 ر.س) تهبط أولويته لصالح كوبون آخر لم يُستنفد
          if (marginal <= 0.05 && c.maxDiscountSar > 0) return -1.0;
          final minBonus = (c.minSpendSar > 0 && cur < c.minSpendSar) ? 1.5 : 0.0;
          final openMinSmall = (c.minSpendSar == 0 && c.optimalCapSpendSar <= 140) ? 0.5 : 0.0;
          return marginal + minBonus + openMinSmall;
        }

        final sorted = [...uncoveredNormal]
          ..sort((a, b) => b.lineTotalSar.compareTo(a.lineTotalSar));

        for (final item in sorted) {
          final eligibleCoupons = <SheinCouponEntry>[];
          final rejectionReasons = <String>[];
          for (final c in poolCoupons) {
            final chk = c.evaluateItemEligibility(item);
            if (chk.eligible) {
              eligibleCoupons.add(c);
            } else {
              rejectionReasons.add(chk.reasonAr);
            }
          }

          if (eligibleCoupons.isEmpty) {
            unassigned.add(UnassignedPlanItem(
              item: item,
              reasonAr: rejectionReasons.join(' · '),
            ));
            continue;
          }

          final manualKey = '${item.orderId}_${item.itemIndex}';
          final manualCid = manualItemCouponMap[manualKey];
          SheinCouponEntry chosen = eligibleCoupons.first;

          if (manualCid != null &&
              eligibleCoupons.any((c) => c.id == manualCid)) {
            chosen = eligibleCoupons.firstWhere((c) => c.id == manualCid);
          } else if (distributionMode == 'max_savings') {
            eligibleCoupons.sort((a, b) {
              final diff = marginalScore(item.lineTotalSar, b) -
                  marginalScore(item.lineTotalSar, a);
              if (diff.abs() > 0.05) return diff > 0 ? 1 : -1;
              return a.priority.compareTo(b.priority);
            });
            chosen = eligibleCoupons.first;
          } else if (distributionMode == 'priority_waterfall') {
            chosen = eligibleCoupons.firstWhere(
              (c) {
                final opt = c.optimalCapSpendSar;
                final cap = opt > 0
                    ? opt
                    : (c.minSpendSar > 0 ? c.minSpendSar * 1.45 : 350.0);
                return (runningSar[c.id] ?? 0) < cap ||
                    eligibleCoupons.length == 1;
              },
              orElse: () => eligibleCoupons.last,
            );
          }

          byCoupon[chosen.id]!.add(item);
          runningSar[chosen.id] =
              (runningSar[chosen.id] ?? 0) + item.lineTotalSar;
        }

        final symbols = [
          DivisionSymbol.partA,
          DivisionSymbol.partB,
          DivisionSymbol.partC,
          DivisionSymbol.partD,
          DivisionSymbol.partE,
        ];
        int secIdx = 0;

        for (final c in poolCoupons) {
          final itemsForCoupon = byCoupon[c.id] ?? const <ShipmentItemLink>[];
          if (itemsForCoupon.isEmpty) continue;

          if (mode == 'min_shipments') {
            final sum = itemsForCoupon.fold<double>(0, (s, i) => s + i.lineTotalSar);
            final ev = c.evaluateFor(sum);
            final sym = symbols[secIdx % symbols.length];
            planned.add(PlannedSection(
              symbol: sym,
              title: '${sym.emoji} صينية ${c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel}',
              items: itemsForCoupon,
              coupon: c,
              couponEval: ev,
              reasonAr: 'فرز مستقل لكوبون ${c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel}',
            ));
            secIdx++;
            continue;
          }

          final optCap = c.optimalCapSpendSar;
          double targetMin = mode == 'max_discount' ? 220.0 : 350.0;
          if (c.minSpendSar > 0) {
            targetMin = c.minSpendSar;
          } else if (optCap > 0) {
            targetMin = optCap;
          }
          final double targetCap = optCap > 0
              ? math.max(targetMin, optCap)
              : (c.minSpendSar > 0 ? c.minSpendSar * 1.55 : targetMin * 1.3);

          final bucket = <ShipmentItemLink>[];
          double bucketSum = 0;
          for (final item in itemsForCoupon) {
            if (bucket.isNotEmpty &&
                bucketSum >= targetMin &&
                bucketSum + item.lineTotalSar > targetCap * 1.08) {
              final ev = c.evaluateFor(bucketSum);
              final sym = symbols[secIdx % symbols.length];
              final codeTitle = c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel;
              planned.add(PlannedSection(
                symbol: sym,
                title: '${sym.emoji} صينية $codeTitle · دفعة ${secIdx + 1}',
                items: List<ShipmentItemLink>.from(bucket),
                coupon: c,
                couponEval: ev,
                reasonAr: 'نطاق الكوبون الذهبي (${bucketSum.toStringAsFixed(0)} ر.س)',
              ));
              bucket.clear();
              bucketSum = 0;
              secIdx++;
            }
            bucket.add(item);
            bucketSum += item.lineTotalSar;
            if (bucketSum >= targetMin &&
                (optCap <= 0 || bucketSum >= optCap * 0.92)) {
              final ev = c.evaluateFor(bucketSum);
              final sym = symbols[secIdx % symbols.length];
              final codeTitle = c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel;
              planned.add(PlannedSection(
                symbol: sym,
                title: '${sym.emoji} صينية $codeTitle · دفعة ${secIdx + 1}',
                items: List<ShipmentItemLink>.from(bucket),
                coupon: c,
                couponEval: ev,
                reasonAr: 'مستقل لكوبون $codeTitle (${bucketSum.toStringAsFixed(0)} ر.س)',
              ));
              bucket.clear();
              bucketSum = 0;
              secIdx++;
            }
          }
          if (bucket.isNotEmpty) {
            final ev = c.evaluateFor(bucketSum);
            final sym = secIdx == 0 ? DivisionSymbol.full : symbols[secIdx % symbols.length];
            final codeTitle = c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel;
            planned.add(PlannedSection(
              symbol: sym,
              title: '${sym.emoji} صينية $codeTitle · دفعة ${secIdx + 1}',
              items: bucket,
              coupon: c,
              couponEval: ev,
              reasonAr: 'مستقل لكوبون $codeTitle (${bucketSum.toStringAsFixed(0)} ر.س)',
            ));
            secIdx++;
          }
        }
      }
    }

    // 3) عزل عروض الفلاش/المستثناة حتى لا تكسر نسبة الكوبون
    if (uncoveredFlash.isNotEmpty) {
      final ev = pickBestCoupon(uncoveredFlash, hasFlash: true);
      planned.add(PlannedSection(
        symbol: DivisionSymbol.partD,
        title: '🔥 قسم عروض فلاش / مستثناة',
        items: uncoveredFlash,
        coupon: ev?.coupon,
        couponEval: ev,
        reasonAr: 'مفصول لتفادي تعطيل كوبون السلة الأساسية',
      ));
    }

    // 4) عزل قطع الطلب المسبق (Preorder) حتى لا تؤخر وصول الطلب
    if (uncoveredPreorder.isNotEmpty) {
      final ev = pickBestCoupon(uncoveredPreorder, hasFlash: false);
      planned.add(PlannedSection(
        symbol: DivisionSymbol.partE,
        title: '⏳ قسم الطلب المسبق',
        items: uncoveredPreorder,
        coupon: ev?.coupon,
        couponEval: ev,
        reasonAr: 'مفصول عن السريع حتى لا يؤخر التجهيز',
      ));
    }

    final totalBefore = planned.fold<double>(0, (s, p) => s + p.subtotalSar);
    final totalSav = planned.fold<double>(0, (s, p) => s + p.estimatedSavingsSar);
    return SmartPlanResult(
      sections: planned,
      totalBeforeSar: totalBefore,
      totalSavingsSar: totalSav,
      unassignedItems: unassigned,
      excludedCount: unassigned.length,
    );
  }
}

class ManagerOpsService extends GetxService {
  final _db = FirebaseFirestore.instance;
  final _auth = FirebaseAuth.instance;
  final RxInt offlineSortQueueCount = 0.obs;
  bool _flushingOfflineQueue = false;
  String get _email => _auth.currentUser?.email ?? 'المدير';
  String get _uid => _auth.currentUser?.uid ?? '';

  @override
  void onInit() {
    super.onInit();
    offlineSortQueueCount.value = OfflineSortingCache.loadSortQueue().length;
    if (Get.isRegistered<ConnectivityService>()) {
      ever<bool>(Get.find<ConnectivityService>().isOnline, (online) {
        if (online && offlineSortQueueCount.value > 0) {
          flushOfflineSortQueue();
        }
      });
    }
  }

  CollectionReference<Map<String, dynamic>> get _cardsCol =>
      _db.collection('manager_cards');
  CollectionReference<Map<String, dynamic>> get _txCol =>
      _db.collection('manager_card_tx');
  CollectionReference<Map<String, dynamic>> get _couponsCol =>
      _db.collection('shein_account_coupons');
  CollectionReference<Map<String, dynamic>> get _shipmentsCol =>
      _db.collection('shein_shipments');
  CollectionReference<Map<String, dynamic>> get _sortingCol =>
      _db.collection('sorting_records');
  CollectionReference<Map<String, dynamic>> get _deliveryCol =>
      _db.collection('delivery_collections');
  CollectionReference<Map<String, dynamic>> get _deliveryNotesCol =>
      _db.collection('delivery_notes');
  CollectionReference<Map<String, dynamic>> get _staffAlertsCol =>
      _db.collection('staff_alerts');
  CollectionReference<Map<String, dynamic>> get _ksaCarriersCol =>
      _db.collection('ksa_shipping_carriers');
  CollectionReference<Map<String, dynamic>> get _ksaTripsCol =>
      _db.collection('ksa_shipping_trips');
  CollectionReference<Map<String, dynamic>> get _expensesCol =>
      _db.collection('accounting_expenses');

  Stream<List<ManagerCard>> watchCards() => _cardsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => ManagerCard.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => a.createdAt.compareTo(b.createdAt));
        return list;
      });

  Stream<List<CardTransaction>> watchCardTransactions() =>
      _txCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => CardTransaction.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.occurredAt.compareTo(a.occurredAt));
        return list;
      });

  Stream<List<SheinCouponEntry>> watchCoupons() =>
      _couponsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SheinCouponEntry.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
        return list;
      });

  Stream<List<SheinShipment>> watchShipments() =>
      _shipmentsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SheinShipment.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        OfflineSortingCache.saveShipmentsSnapshot(list);
        return list;
      });

  Future<String> saveCard({
    String? id,
    required String label,
    required String last4,
    String accountNo = '',
    String regionKey = 'south',
    String note = '',
  }) async {
    final doc = id == null || id.isEmpty ? _cardsCol.doc() : _cardsCol.doc(id);
    await doc.set({
      'label': label.trim(),
      'last4': last4.trim(),
      'accountNo': accountNo.trim(),
      'regionKey': regionKey,
      'note': note.trim(),
      if (id == null || id.isEmpty) 'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
    return doc.id;
  }

  Future<void> addCardTransaction(CardTransaction tx) async {
    final doc = _txCol.doc();
    final map = tx.toMap();
    map['occurredAt'] = Timestamp.fromDate(tx.occurredAt);
    map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = _email;
    await doc.set(map);
  }

  Future<void> deleteCardTransaction(String id) async {
    await _txCol.doc(id).delete();
  }

  Future<void> saveCoupon(SheinCouponEntry entry) async {
    final doc = entry.id.isEmpty ? _couponsCol.doc() : _couponsCol.doc(entry.id);
    final map = entry.toMap();
    if (entry.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = entry.createdBy.isNotEmpty ? entry.createdBy : _email;
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
  }

  Future<void> toggleCouponActive(String id, bool active) async {
    await _couponsCol.doc(id).update({
      'active': active,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> deleteCoupon(String id) async {
    await _couponsCol.doc(id).delete();
  }

  Future<String> saveShipment(SheinShipment s, {bool syncOrders = true}) async {
    final doc = s.id.isEmpty ? _shipmentsCol.doc() : _shipmentsCol.doc(s.id);
    final map = s.toMap();
    if (s.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['createdBy'] = s.createdBy.isNotEmpty ? s.createdBy : _email;
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));

    if (syncOrders && s.linkedItems.isNotEmpty) {
      final orderIds = s.linkedItems
          .map((e) => e.orderId.trim())
          .where((e) => e.isNotEmpty)
          .toSet();
      if (orderIds.isNotEmpty) {
        await syncOrdersSlowestMilestoneForOrderIds(orderIds);
      }
    }
    return doc.id;
  }

  Future<int> updateShipmentMilestone({
    required SheinShipment shipment,
    required ShippingMilestone milestone,
    String statusStage = '',
    String trackingNo = '',
    String trackingImageUrl = '',
    String trackingDateLabel = '',
  }) async {
    final nextStage = statusStage.isNotEmpty
        ? statusStage
        : switch (milestone) {
            ShippingMilestone.preparing =>
              shipment.sheinOrderNo.isNotEmpty ? 'ordered' : 'division_prep',
            ShippingMilestone.saudiCustoms => 'saudi_received',
            ShippingMilestone.chinaWarehouse ||
            ShippingMilestone.uaeTransit =>
              'tracking',
            ShippingMilestone.yemenArrival ||
            ShippingMilestone.outForDelivery ||
            ShippingMilestone.delivered =>
              'saudi_received',
          };

    await _shipmentsCol.doc(shipment.id).update({
      'milestone': milestone.key,
      'statusStage': nextStage,
      if (trackingNo.trim().isNotEmpty) 'trackingNo': trackingNo.trim(),
      if (trackingImageUrl.trim().isNotEmpty)
        'trackingImageUrl': trackingImageUrl.trim(),
      if (trackingDateLabel.trim().isNotEmpty)
        'trackingDateLabel': trackingDateLabel.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });

    final orderIds = shipment.linkedItems
        .map((e) => e.orderId.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (orderIds.isEmpty) return 0;
    return syncOrdersSlowestMilestoneForOrderIds(orderIds);
  }

  Future<void> deleteShipment(String id) async {
    await _shipmentsCol.doc(id).delete();
  }

  /// مزامنة مرحلة طلبات العملاء تلقائياً بناءً على "أبطأ قطعة متأخرة" عبر جميع الشحنات المرتبطة بالطلب.
  Future<int> syncOrdersSlowestMilestoneForOrderIds(Set<String> orderIds) async {
    if (orderIds.isEmpty) return 0;
    final snap = await _shipmentsCol.get();
    final allShipments = snap.docs
        .map((d) => SheinShipment.fromDoc(d.id, d.data()))
        .toList();

    int syncedCount = 0;
    for (final oid in orderIds) {
      final covering = allShipments
          .where((s) => s.linkedItems.any((it) => it.orderId == oid))
          .toList();
      if (covering.isEmpty) continue;

      // اختيار أبطأ شحنة (أقل stepIndex) بحيث لا يتقدم الطلب قبل آخر قطعة متأخرة!
      covering.sort(
          (a, b) => a.milestone.stepIndex.compareTo(b.milestone.stepIndex));
      final slowest = covering.first;
      final minMilestone = slowest.milestone;

      // عدّ تغطية القطع للأمان والوضوح
      final coveredIndices = <int>{};
      for (final s in covering) {
        for (final it in s.linkedItems) {
          if (it.orderId == oid) coveredIndices.add(it.itemIndex);
        }
      }

      try {
        final orderRef = _db.collection('orders').doc(oid);
        final orderDoc = await orderRef.get();
        if (!orderDoc.exists) continue;
        final o = Order.fromDoc(orderDoc.id, orderDoc.data()!);
        if (o.status == OrderStatus.cancelled) continue;

        final prevMilestone = o.milestone;
        final mappedStatus = minMilestone.mappedOrderStatus;
        final note = covering.length > 1
            ? 'تتبع أبطأ قسم (${covering.length} أقسام · ${coveredIndices.length}/${math.max(coveredIndices.length, o.items.length)} قطعة): ${minMilestone.labelAr}'
            : '${minMilestone.emoji} ${minMilestone.labelAr}';

        await orderRef.update({
          'shippingStage': minMilestone.key,
          'shippingStageNote': note,
          'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
          if (slowest.trackingNo.trim().isNotEmpty)
            'trackingNo': slowest.trackingNo.trim(),
          if (slowest.trackingImageUrl.trim().isNotEmpty)
            'trackingImageUrl': slowest.trackingImageUrl.trim(),
          'status': mappedStatus.key,
          'updatedAt': FieldValue.serverTimestamp(),
        });

        if (prevMilestone != minMilestone) {
          await orderRef.collection('events').add({
            'status': mappedStatus.key,
            'at': Timestamp.now(),
            'byName': _email,
            'note': note,
          });
          if (Get.isRegistered<NotificationService>()) {
            await Get.find<NotificationService>().pushUserNotification(
              targetUid: o.userId,
              title: 'تحديث شحنة الطلب ${o.orderNo}',
              body: note,
              type: 'shipping',
              orderId: o.id,
            );
          }
        }
        syncedCount++;
      } catch (_) {}
    }
    return syncedCount;
  }

  Future<void> toggleCouponFavorite(String id, String email, bool fav) async {
    final clean = email.trim().toLowerCase();
    if (clean.isEmpty) return;
    await _couponsCol.doc(id).update({
      'favoriteBy': fav
          ? FieldValue.arrayUnion([clean])
          : FieldValue.arrayRemove([clean]),
    });
  }

  Future<void> markItemsRejectedForCoupon(
      String couponId, List<String> goodsIds) async {
    final clean =
        goodsIds.map((g) => g.trim()).where((g) => g.isNotEmpty).toList();
    if (couponId.isEmpty || clean.isEmpty) return;
    await _couponsCol.doc(couponId).update({
      'rejectedGoodsIds': FieldValue.arrayUnion(clean),
    });
  }

  /// المرحلة 3: تسجيل رفض شي إن للقطعة تحت الكوبون الحالي ونقلها إلى أفضل كوبون بديل أو صينية غير مشمولة.
  Future<SheinCouponEntry?> rejectItemAndReassignDivision({
    required SheinShipment division,
    required ShipmentItemLink item,
    required List<SheinCouponEntry> allCoupons,
  }) async {
    if (division.couponId.isNotEmpty && item.goodsId.isNotEmpty) {
      await markItemsRejectedForCoupon(division.couponId, [item.goodsId]);
    }
    final remaining = division.linkedItems
        .where((it) =>
            !(it.orderId == item.orderId && it.itemIndex == item.itemIndex))
        .toList();

    SheinCouponEntry? altCoupon;
    for (final c in allCoupons
        .where((x) => x.active && x.id != division.couponId)
        .toList()
      ..sort((a, b) => a.priority.compareTo(b.priority))) {
      if (item.goodsId.isNotEmpty && c.rejectedGoodsIds.contains(item.goodsId)) {
        continue;
      }
      if (c.evaluateItemEligibility(item).eligible) {
        altCoupon = c;
        break;
      }
    }

    String shortOf(String ord) =>
        ord.contains('-') ? ord.split('-').last : ord;

    final itemTotal = item.lineTotalSar;
    final altSav = altCoupon?.evaluateFor(itemTotal).netSavingsSar ?? 0.0;
    final altTag = (altCoupon?.couponCode.isNotEmpty ?? false)
        ? altCoupon!.couponCode
        : (altCoupon?.discountLabel ?? '');

    if (remaining.isNotEmpty) {
      final remSum =
          remaining.fold<double>(0, (sum, e) => sum + e.lineTotalSar);
      final curCoupon = allCoupons.cast<SheinCouponEntry?>().firstWhere(
            (c) => c != null && c.id == division.couponId,
            orElse: () => null,
          );
      final remSav = curCoupon?.evaluateFor(remSum).netSavingsSar ?? 0.0;
      await saveShipment(
        SheinShipment(
          id: division.id,
          divisionType: division.divisionType,
          customerLabel:
              remaining.map((e) => e.customerName).toSet().join(' + '),
          sectionPieces: remaining.fold<int>(0, (sum, e) => sum + e.qty),
          orderTotalPieces: division.orderTotalPieces,
          couponId: division.couponId,
          couponCode: division.couponCode,
          couponLabel: division.couponLabel,
          beforeDiscountSar: remSum,
          couponSavingsSar: remSav,
          afterCouponSar: math.max(0, remSum - remSav),
          accountCode: division.accountCode,
          divisionAccountCode: division.divisionAccountCode,
          uploadAccountCode: division.uploadAccountCode,
          yemenOrderRefs:
              remaining.map((e) => shortOf(e.orderNo)).toSet().toList(),
          linkedItems: remaining,
          isUrgentPriority: division.isUrgentPriority,
          isUrgentYemen: division.isUrgentYemen,
          statusStage: division.statusStage,
          note: division.note,
          createdAt: division.createdAt,
          updatedAt: DateTime.now(),
          createdBy: division.createdBy,
        ),
        syncOrders: false,
      );
      await saveShipment(
        SheinShipment(
          id: '',
          divisionType: DivisionSymbol.partE,
          customerLabel:
              '${item.customerName} (${altTag.isNotEmpty ? "محوّلة لـ $altTag" : "غير مشمولة بكوبون"})',
          sectionPieces: item.qty,
          orderTotalPieces: item.qty,
          couponId: altCoupon?.id ?? '',
          couponCode: altCoupon?.couponCode ?? '',
          couponLabel: altCoupon?.discountLabel ?? '',
          beforeDiscountSar: itemTotal,
          couponSavingsSar: altSav,
          afterCouponSar: math.max(0, itemTotal - altSav),
          accountCode: altCoupon?.accountCode ?? division.accountCode,
          divisionAccountCode:
              altCoupon?.accountCode ?? division.divisionAccountCode,
          yemenOrderRefs: [shortOf(item.orderNo)],
          linkedItems: [item],
          isUrgentPriority: item.isUrgent,
          statusStage: 'division_prep',
          note:
              'رُفضت من ${division.couponCode.isNotEmpty ? division.couponCode : division.couponLabel} وتم توجيهها تلقائياً',
          createdAt: DateTime.now(),
          updatedAt: DateTime.now(),
        ),
        syncOrders: false,
      );
    } else {
      await saveShipment(
        SheinShipment(
          id: division.id,
          divisionType: division.divisionType,
          customerLabel: division.customerLabel,
          sectionPieces: item.qty,
          orderTotalPieces: division.orderTotalPieces,
          couponId: altCoupon?.id ?? '',
          couponCode: altCoupon?.couponCode ?? '',
          couponLabel: altCoupon?.discountLabel ?? '',
          beforeDiscountSar: itemTotal,
          couponSavingsSar: altSav,
          afterCouponSar: math.max(0, itemTotal - altSav),
          accountCode: altCoupon?.accountCode ?? division.accountCode,
          divisionAccountCode:
              altCoupon?.accountCode ?? division.divisionAccountCode,
          uploadAccountCode: division.uploadAccountCode,
          yemenOrderRefs: division.yemenOrderRefs,
          linkedItems: division.linkedItems,
          isUrgentPriority: division.isUrgentPriority,
          isUrgentYemen: division.isUrgentYemen,
          statusStage: division.statusStage,
          note:
              'تحويل تلقائي بعد استثناء ${division.couponCode.isNotEmpty ? division.couponCode : "الكوبون"}',
          createdAt: division.createdAt,
          updatedAt: DateTime.now(),
          createdBy: division.createdBy,
        ),
        syncOrders: false,
      );
    }
    return altCoupon;
  }

  /// تبديل علم «عاجل ⚡» على قطعة محددة داخل طلب العميل لتظهر فوراً في قسم عواجل.
  Future<void> toggleOrderItemUrgent({
    required Order order,
    required int itemIndex,
    required bool isUrgent,
  }) async {
    if (itemIndex < 0 || itemIndex >= order.items.length) return;
    final nextItems = List<OrderItem>.from(order.items);
    nextItems[itemIndex] = nextItems[itemIndex].copyWith(isUrgent: isUrgent);
    await _db.collection('orders').doc(order.id).update({
      'items': nextItems.map((e) => e.toMap()).toList(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// ضم عدة أقسام من المرحلة 3 (division_prep) في شحنة واحدة حقيقية (تم الطلب 🟢) بحساب رفع وفاتورة موحدة.
  Future<String> mergeDivisionsToOrdered({
    required List<SheinShipment> sections,
    required String sheinOrderNo,
    required String uploadAccountCode,
    required double beforeDiscountSar,
    required double couponSavingsSar,
    required double paidSar,
    required double collectedSar,
    required String cardId,
    required double cardChargedUsd,
    required double bankCommission,
    String trackingNo = '',
    String invoiceImageUrl = '',
    String shipmentDateLabel = '',
  }) async {
    if (sections.isEmpty) return '';
    final mergedLinks = <ShipmentItemLink>[];
    final orderRefs = <String>{};
    final custLabels = <String>{};
    final divAccounts = <String>{};
    final coupons = <String>{};
    final urls = <String>[];
    final ids = <String>[];
    int totalPieces = 0;
    double afterSum = 0;
    bool urgentAny = false;

    for (final s in sections) {
      ids.add(s.id);
      mergedLinks.addAll(s.linkedItems);
      orderRefs.addAll(s.yemenOrderRefs);
      for (final l in s.linkedItems) {
        if (l.orderNo.isNotEmpty) orderRefs.add(l.orderNo);
      }
      if (s.customerLabel.trim().isNotEmpty) {
        custLabels.add(s.customerLabel.trim());
      }
      if (s.effectiveDivisionAccount.isNotEmpty) {
        divAccounts.add(s.effectiveDivisionAccount);
      }
      if (s.couponLabel.isNotEmpty) coupons.add(s.couponLabel);
      if (s.cartUrl.isNotEmpty) urls.add(s.cartUrl);
      totalPieces += s.sectionPieces;
      afterSum += s.afterCouponSar;
      if (s.isUrgentPriority || s.divisionType == DivisionSymbol.urgent) {
        urgentAny = true;
      }
    }

    final upAcc = uploadAccountCode.trim().isNotEmpty
        ? uploadAccountCode.trim()
        : sections.first.effectiveUploadAccount;

    final merged = SheinShipment(
      id: '',
      divisionType: urgentAny
          ? DivisionSymbol.urgent
          : (sections.length > 1
              ? DivisionSymbol.full
              : sections.first.divisionType),
      customerLabel: custLabels.join(' + '),
      sectionPieces: totalPieces,
      orderTotalPieces: totalPieces,
      couponId: sections.first.couponId,
      couponCode: sections.first.couponCode,
      couponLabel: coupons.join(' + '),
      afterCouponSar: paidSar > 0 ? paidSar : afterSum,
      beforeDiscountSar: beforeDiscountSar,
      couponSavingsSar: couponSavingsSar,
      paidSar: paidSar,
      collectedSar: collectedSar,
      accountCode: upAcc,
      divisionAccountCode: divAccounts.join(' · '),
      uploadAccountCode: upAcc,
      yemenOrderRefs: orderRefs.toList(),
      cartUrl: urls.isNotEmpty ? urls.first : '',
      backupScreenshotUrl: sections.first.backupScreenshotUrl,
      invoiceImageUrl: invoiceImageUrl,
      sheinOrderNo: sheinOrderNo.trim().toUpperCase(),
      trackingNo: trackingNo.trim(),
      bankCommission: bankCommission,
      cardId: cardId,
      cardChargedUsd: cardChargedUsd,
      milestone: trackingNo.trim().isNotEmpty
          ? ShippingMilestone.chinaWarehouse
          : ShippingMilestone.preparing,
      shipmentDateLabel: shipmentDateLabel,
      statusStage: trackingNo.trim().isNotEmpty ? 'tracking' : 'ordered',
      linkedItems: mergedLinks,
      isUrgentPriority: urgentAny,
      isUrgentYemen: urgentAny,
      mergedFromIds: ids,
      note: sections.length > 1
          ? 'شحنة مجمعة من ${sections.length} أقسام'
          : sections.first.note,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
      createdBy: _email,
    );

    final newId = await saveShipment(merged, syncOrders: false);
    if (ids.length > 1 || (ids.length == 1 && ids.first != newId)) {
      final batch = _db.batch();
      for (final oldId in ids) {
        if (oldId != newId) batch.delete(_shipmentsCol.doc(oldId));
      }
      await batch.commit();
    }

    final orderIds = mergedLinks
        .map((e) => e.orderId.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (orderIds.isNotEmpty) {
      await syncOrdersSlowestMilestoneForOrderIds(orderIds);
    }
    return newId;
  }

  /// إرجاع الشحنة للمرحلة السابقة مع توثيق السبب في سجل الرقابة.
  Future<void> revertShipmentStage({
    required SheinShipment shipment,
    required String targetStage,
    required ShippingMilestone targetMilestone,
    String reason = '',
  }) async {
    await _shipmentsCol.doc(shipment.id).update({
      'statusStage': targetStage,
      'milestone': targetMilestone.key,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    try {
      await _db.collection('audit_logs').add({
        'action': 'revert_shipment_stage',
        'shipmentId': shipment.id,
        'sheinOrderNo': shipment.sheinOrderNo,
        'fromStage': shipment.statusStage,
        'toStage': targetStage,
        'reason': reason.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    final orderIds = shipment.linkedItems
        .map((e) => e.orderId.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (orderIds.isNotEmpty) {
      await syncOrdersSlowestMilestoneForOrderIds(orderIds);
    }
  }

  /// حذف آمن لقسم أو شحنة مع تسجيل الأثر في سجل التدقيق وإعادة مزامنة الطلبات.
  Future<void> safeDeleteShipment({
    required SheinShipment shipment,
    String reason = '',
  }) async {
    try {
      await _db.collection('audit_logs').add({
        'action': 'delete_shipment',
        'shipmentId': shipment.id,
        'sheinOrderNo': shipment.sheinOrderNo,
        'customerLabel': shipment.customerLabel,
        'statusStage': shipment.statusStage,
        'reason': reason.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    await _shipmentsCol.doc(shipment.id).delete();
    final orderIds = shipment.linkedItems
        .map((e) => e.orderId.trim())
        .where((e) => e.isNotEmpty)
        .toSet();
    if (orderIds.isNotEmpty) {
      await syncOrdersSlowestMilestoneForOrderIds(orderIds);
    }
  }

  Future<void> safeDeleteSortingRecord({
    required SortingRecord rec,
    String reason = '',
  }) async {
    try {
      await _db.collection('audit_logs').add({
        'action': 'delete_sorting_record',
        'recordId': rec.id,
        'orderNo': rec.orderNo,
        'productCode': rec.productCode,
        'status': rec.status,
        'reason': reason.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    await _sortingCol.doc(rec.id).delete();
  }

  Future<void> safeDeleteDeliveryCollection({
    required DeliveryCollectionRecord rec,
    String reason = '',
  }) async {
    try {
      await _db.collection('audit_logs').add({
        'action': 'delete_delivery_collection',
        'collectionId': rec.id,
        'orderNo': rec.orderNo,
        'amount': rec.collectedAmount,
        'reason': reason.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    await _deliveryCol.doc(rec.id).delete();
  }

  /// تحديث بيانات شحن المحافظات (مكتب النقل وبوليصة الشحن).
  Future<void> updateGovShippingDetails({
    required SheinShipment shipment,
    required String officeName,
    required String waybillNo,
  }) async {
    await _shipmentsCol.doc(shipment.id).update({
      'shippingChannel': 'governorate_office',
      'govShippingOffice': officeName.trim(),
      'govWaybillNo': waybillNo.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  // ════════════════ المرحلة 6، 7، 8: الفرز والتجميع والناقص والتبليغ ════════════════

  Stream<List<SortingRecord>> watchSortingRecords() =>
      _sortingCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => SortingRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        OfflineSortingCache.saveRecordsSnapshot(list);
        return list;
      });

  Future<void> assignShipmentToSorter({
    required SheinShipment shipment,
    required String sorterName,
    String? saudiReceivedDate,
  }) async {
    final cleanSorter = sorterName.trim();
    await _shipmentsCol.doc(shipment.id).update({
      'assignedSorterName': cleanSorter,
      'sortingStage': 'assigned',
      if (saudiReceivedDate != null && saudiReceivedDate.trim().isNotEmpty)
        'saudiReceivedDate': saudiReceivedDate.trim(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    try {
      await _staffAlertsCol.add({
        'target': 'sorter',
        'orderId': shipment.linkedItems.isNotEmpty ? shipment.linkedItems.first.orderId : '',
        'orderNo': shipment.yemenOrderRefs.isNotEmpty ? shipment.yemenOrderRefs.join('، ') : shipment.sheinOrderNo,
        'title': 'إسناد شحنة للفرز — $cleanSorter',
        'body': 'الشحنة ${shipment.sheinOrderNo.isNotEmpty ? shipment.sheinOrderNo : shipment.trackingNo} (${shipment.sectionPieces} قطع) أُسندت إلى $cleanSorter بواسطة $_email',
        'createdAt': FieldValue.serverTimestamp(),
        'read': false,
      });
      await FcmWorkerClient().notifySorterAssigned(
        shipmentCode: shipment.sheinOrderNo.isNotEmpty ? shipment.sheinOrderNo : shipment.trackingNo,
        orderId: shipment.linkedItems.isNotEmpty ? shipment.linkedItems.first.orderId : '',
      );
    } catch (_) {}
  }

  Future<String> saveSortingRecord(SortingRecord rec) async {
    final doc = rec.id.isEmpty ? _sortingCol.doc() : _sortingCol.doc(rec.id);
    final enriched = SortingRecord(
      id: doc.id,
      shipmentId: rec.shipmentId,
      sheinOrderNo: rec.sheinOrderNo,
      trackingNo: rec.trackingNo,
      trackingLast4: rec.trackingLast4,
      accountCode: rec.accountCode,
      couponCode: rec.couponCode,
      orderId: rec.orderId,
      orderNo: rec.orderNo,
      customerName: rec.customerName,
      customerPhone: rec.customerPhone,
      userId: rec.userId,
      divisionLabel: rec.divisionLabel,
      itemIndex: rec.itemIndex,
      qty: rec.qty,
      unitPriceSar: rec.unitPriceSar,
      productCode: rec.productCode,
      skuLast4: rec.skuLast4,
      size: rec.size,
      ageLabel: rec.ageLabel,
      color: rec.color,
      description: rec.description,
      itemNotes: rec.itemNotes,
      imageUrl: rec.imageUrl,
      sorterName: rec.sorterName,
      sorterUid: rec.sorterUid.isNotEmpty ? rec.sorterUid : _uid,
      scanMethod: rec.scanMethod,
      scannedBarcode: rec.scannedBarcode,
      auditLogId: rec.auditLogId.isNotEmpty
          ? rec.auditLogId
          : 'sort_${DateTime.now().millisecondsSinceEpoch}_${rec.itemIndex}',
      offlineQueued: false,
      sortedAt: rec.sortedAt ?? DateTime.now(),
      status: rec.status,
      missingPhotoUrl: rec.missingPhotoUrl,
      missingReason: rec.missingReason,
      missingRefundedSar: rec.missingRefundedSar,
      customerNotified: rec.customerNotified,
      createdAt: rec.createdAt,
      updatedAt: DateTime.now(),
    );
    final map = enriched.toMap();
    if (rec.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
    if (rec.shipmentId.isNotEmpty) {
      await _shipmentsCol.doc(rec.shipmentId).update({
        'sortingStage': rec.status == 'consolidated' || rec.status == 'ready_notify'
            ? 'consolidated'
            : 'sorted',
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    try {
      await _db.collection('audit_logs').add({
        'action': rec.status == 'missing_reported' ? 'missing_item_report' : 'sorter_confirm',
        'auditLogId': enriched.auditLogId,
        'orderId': enriched.orderId,
        'orderNo': enriched.orderNo,
        'sorterName': enriched.sorterName,
        'sorterUid': enriched.sorterUid,
        'productCode': enriched.productCode,
        'scannedBarcode': enriched.scannedBarcode,
        'scanMethod': enriched.scanMethod,
        'qty': enriched.qty,
        'sortedAt': (enriched.sortedAt ?? DateTime.now()).toIso8601String(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    return doc.id;
  }

  /// حفظ سجل الفرز مع الدعم الكامل للعمل أوفلاين (Offline-First)
  /// إذا انقطع الإنترنت يُخزَّن محلياً ويُزامَن تلقائياً فور عودة الاتصال.
  Future<({String id, bool queuedOffline})> saveSortingRecordOfflineAware(
    SortingRecord rec,
  ) async {
    final withAudit = SortingRecord(
      id: rec.id,
      shipmentId: rec.shipmentId,
      sheinOrderNo: rec.sheinOrderNo,
      trackingNo: rec.trackingNo,
      trackingLast4: rec.trackingLast4,
      accountCode: rec.accountCode,
      couponCode: rec.couponCode,
      orderId: rec.orderId,
      orderNo: rec.orderNo,
      customerName: rec.customerName,
      customerPhone: rec.customerPhone,
      userId: rec.userId,
      divisionLabel: rec.divisionLabel,
      itemIndex: rec.itemIndex,
      qty: rec.qty,
      unitPriceSar: rec.unitPriceSar,
      productCode: rec.productCode,
      skuLast4: rec.skuLast4,
      size: rec.size,
      ageLabel: rec.ageLabel,
      color: rec.color,
      description: rec.description,
      itemNotes: rec.itemNotes,
      imageUrl: rec.imageUrl,
      sorterName: rec.sorterName,
      sorterUid: rec.sorterUid.isNotEmpty ? rec.sorterUid : _uid,
      scanMethod: rec.scanMethod,
      scannedBarcode: rec.scannedBarcode,
      auditLogId: rec.auditLogId.isNotEmpty
          ? rec.auditLogId
          : 'sort_${DateTime.now().millisecondsSinceEpoch}_${rec.itemIndex}',
      offlineQueued: false,
      sortedAt: rec.sortedAt ?? DateTime.now(),
      status: rec.status,
      missingPhotoUrl: rec.missingPhotoUrl,
      missingReason: rec.missingReason,
      missingRefundedSar: rec.missingRefundedSar,
      customerNotified: rec.customerNotified,
      createdAt: rec.createdAt,
      updatedAt: DateTime.now(),
    );

    final online = ConnectivityService.online;
    if (online) {
      try {
        final id = await saveSortingRecord(withAudit)
            .timeout(const Duration(seconds: 7));
        return (id: id, queuedOffline: false);
      } catch (_) {}
    }

    final q = OfflineSortingCache.enqueueSortAction(withAudit);
    offlineSortQueueCount.value = q.length;
    return (id: 'offline_${withAudit.auditLogId}', queuedOffline: true);
  }

  Future<int> flushOfflineSortQueue() async {
    if (_flushingOfflineQueue) return 0;
    final queue = OfflineSortingCache.loadSortQueue();
    if (queue.isEmpty) {
      offlineSortQueueCount.value = 0;
      return 0;
    }
    _flushingOfflineQueue = true;
    int synced = 0;
    final remaining = <SortingRecord>[];
    try {
      for (final item in queue) {
        try {
          await saveSortingRecord(item).timeout(const Duration(seconds: 8));
          synced++;
        } catch (_) {
          remaining.add(item);
        }
      }
      OfflineSortingCache.saveSortQueue(remaining);
      offlineSortQueueCount.value = remaining.length;
    } finally {
      _flushingOfflineQueue = false;
    }
    return synced;
  }

  Future<void> deleteSortingRecord(String id) async {
    await _sortingCol.doc(id).delete();
  }

  /// ترحيل جميع سجلات الفرز للطلب من المفرز إلى «تم التجهيز» بواسطة المُجمّع.
  Future<void> consolidateCustomerOrder({
    required String orderId,
    required List<SortingRecord> recordsForOrder,
  }) async {
    for (final r in recordsForOrder) {
      if (r.status == 'missing_reported') continue;
      await _sortingCol.doc(r.id).update({
        'status': 'ready_notify',
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    if (orderId.trim().isNotEmpty) {
      try {
        final orderRef = _db.collection('orders').doc(orderId);
        final doc = await orderRef.get();
        if (doc.exists) {
          final o = Order.fromDoc(doc.id, doc.data()!);
          if (!o.status.isTerminal &&
              o.milestone.stepIndex < ShippingMilestone.yemenArrival.stepIndex) {
            await orderRef.update({
              'shippingStage': ShippingMilestone.yemenArrival.key,
              'shippingStageNote': 'تم تجميع وتجهيز الطلب للتسليم في مقر الشركة',
              'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
              'status': OrderStatus.shipped.key,
              'updatedAt': FieldValue.serverTimestamp(),
            });
            await orderRef.collection('events').add({
              'status': OrderStatus.shipped.key,
              'at': Timestamp.now(),
              'byName': _email,
              'note': '🧺 تم فرز وتجميع أقسام الطلب في كيس واحد — جاهز للتسليم',
            });
          }
        }
      } catch (_) {}
    }
  }

  /// إبلاغ المُجمّع عن قطعة ناقصة -> تنبيه فوري لخدمة العملاء والمحاسب.
  Future<void> reportMissingSortingItem(SortingRecord rec) async {
    await saveSortingRecord(rec);
    try {
      await _db.collection('staff_alerts').add({
        'target': 'accounting',
        'orderId': rec.orderId,
        'orderNo': rec.orderNo,
        'title': 'قطعة ناقصة في طلب ${rec.orderNo}',
        'body': '${rec.description.isNotEmpty ? rec.description : rec.productCode} — ${rec.missingReason}',
        'createdAt': FieldValue.serverTimestamp(),
        'read': false,
      });
    } catch (_) {}
  }

  /// خصم صافي قيمة القطعة الناقصة (بعد حصة الكوبون Pro-Rata) لصالح العميل.
  Future<double> deductMissingItemForCustomer(SortingRecord rec) async {
    Order? order;
    String targetUid = rec.userId.trim();
    double rate = 140.0;
    DocumentReference<Map<String, dynamic>>? orderRef;

    if (rec.orderId.trim().isNotEmpty) {
      orderRef = _db.collection('orders').doc(rec.orderId.trim());
      final snap = await orderRef.get();
      if (snap.exists) {
        order = Order.fromDoc(snap.id, snap.data()!);
        if (targetUid.isEmpty) targetUid = order.userId;
        if (order.exchangeRate > 0) rate = order.exchangeRate;
      }
    }

    final calc = PricingService.computeNetMissingRefund(
      order: order,
      unitPriceSar: rec.unitPriceSar,
      missingQty: rec.qty,
      productCode: rec.productCode,
      description: rec.description,
      itemIndex: rec.itemIndex,
    );
    final amountSar = calc.netRefundSar;
    if (amountSar <= 0) return 0;

    if (orderRef != null && order != null) {
      final amountLocal = amountSar * rate;
      final newRem = (order.remainingLocal - amountLocal).clamp(0.0, 999999999.0);
      await orderRef.update({
        'refundedTotalSar': order.refundedTotalSar + amountSar,
        'remainingLocal': newRem,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      final discountNote = calc.discountShareSar > 0
          ? ' (قبل الكوبون ${calc.grossSar.toStringAsFixed(2)} - حصة الكوبون ${calc.discountShareSar.toStringAsFixed(2)} = صافي ${amountSar.toStringAsFixed(2)} ر.س)'
          : ' (${amountSar.toStringAsFixed(2)} ر.س)';
      await orderRef.collection('events').add({
        'status': order.status.key,
        'at': Timestamp.now(),
        'byName': _email,
        'note': 'خصم قيمة قطعة ناقصة: ${rec.description}$discountNote وإضافتها لرصيد العميل',
      });
    }

    if (targetUid.isNotEmpty && Get.isRegistered<WalletService>()) {
      await Get.find<WalletService>().credit(
        uid: targetUid,
        amountSar: amountSar,
        amountLocal: amountSar * rate,
        note: 'تعويض قطعة ناقصة — طلب ${rec.orderNo}: ${rec.description}',
      );
    }
    if (targetUid.isNotEmpty && Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: targetUid,
        title: 'تعويض قطعة ناقصة — ${rec.orderNo}',
        body: 'تمت إضافة ${amountSar.toStringAsFixed(2)} ر.س (صافي بعد خصم الكوبون) لمحفظتك عن (${rec.description}).',
        type: 'refund',
        orderId: rec.orderId,
      );
    }
    await _sortingCol.doc(rec.id).update({
      'missingRefundedSar': amountSar,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    return amountSar;
  }

  /// تبليغ العميل من خدمة العملاء بأن طلبه جاهز للتسليم.
  Future<void> markOrderReadyAndNotified({
    required String orderId,
    required String orderNo,
    required String userId,
    required List<SortingRecord> recordsForOrder,
    String customNote = '',
  }) async {
    for (final r in recordsForOrder) {
      await _sortingCol.doc(r.id).update({
        'customerNotified': true,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    if (userId.trim().isNotEmpty && Get.isRegistered<NotificationService>()) {
      await Get.find<NotificationService>().pushUserNotification(
        targetUid: userId.trim(),
        title: 'طلبك $orderNo جاهز للتسليم 🟢',
        body: customNote.trim().isNotEmpty
            ? customNote.trim()
            : 'تم تجهيز طلبك بالكامل وهو جاهز الآن للاستلام أو التوصيل.',
        type: 'order',
        orderId: orderId,
      );
    }
    if (orderId.trim().isNotEmpty) {
      try {
        await _db.collection('orders').doc(orderId).collection('events').add({
          'status': OrderStatus.shipped.key,
          'at': Timestamp.now(),
          'byName': _email,
          'note': '📣 تم تبليغ العميل بجاهزية الطلب للتسليم',
        });
      } catch (_) {}
    }
  }

  // ════════════════ المرحلة 9: تم التوصيل وكشف تحصيل المندوب ════════════════

  Stream<List<DeliveryCollectionRecord>> watchDeliveryCollections() =>
      _deliveryCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => DeliveryCollectionRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.deliveredAt.compareTo(a.deliveredAt));
        return list;
      });

  /// تسجيل استلام العهدة من المستودع (صورة الأكياس قبل خروج المندوب).
  Future<String> saveCourierCustody(DeliveryCollectionRecord rec) async {
    final doc = rec.id.isEmpty ? _deliveryCol.doc() : _deliveryCol.doc(rec.id);
    final map = rec.toMap();
    map['custodyStatus'] = 'in_custody';
    map['custodyAt'] = Timestamp.fromDate(rec.custodyAt ?? DateTime.now());
    map['deliveredAt'] = Timestamp.fromDate(rec.deliveredAt);
    if (rec.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
    if (rec.orderId.trim().isNotEmpty) {
      try {
        final orderRef = _db.collection('orders').doc(rec.orderId.trim());
        await orderRef.update({
          'status': OrderStatus.outForDelivery.key,
          'shippingStage': ShippingMilestone.outForDelivery.key,
          'courierName': rec.courierName,
          if (rec.custodyPhotoUrl.isNotEmpty) 'proofImageUrl': rec.custodyPhotoUrl,
          'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
        await orderRef.collection('events').add({
          'status': OrderStatus.outForDelivery.key,
          'at': Timestamp.now(),
          'byName': rec.courierName.isNotEmpty ? rec.courierName : _email,
          'note': '📦 استلم المندوب (${rec.courierName}) العهدة وخرج للتسليم',
        });
      } catch (_) {}
    }
    return doc.id;
  }

  /// توثيق التسليم الميداني باليمن (باب المنزل / بقالة / أمانة) + صورة الكيس في مكانه النهائي (بدون تصوير العميل).
  Future<void> saveDeliveryCollection(DeliveryCollectionRecord rec) async {
    final doc = rec.id.isEmpty ? _deliveryCol.doc() : _deliveryCol.doc(rec.id);
    final map = rec.toMap();
    map['custodyStatus'] = rec.courierSettled ? 'settled' : 'delivered';
    map['deliveredAt'] = Timestamp.fromDate(rec.deliveredAt);
    if (rec.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
    if (rec.orderId.trim().isNotEmpty) {
      try {
        final orderRef = _db.collection('orders').doc(rec.orderId.trim());
        final finalProof = rec.dropOffPhotoUrl.isNotEmpty
            ? rec.dropOffPhotoUrl
            : rec.receiptImageUrl;
        await orderRef.update({
          'status': OrderStatus.delivered.key,
          'shippingStage': ShippingMilestone.delivered.key,
          'courierName': rec.courierName,
          if (finalProof.isNotEmpty) 'proofImageUrl': finalProof,
          if (rec.signatureUrl.isNotEmpty) 'customerSignatureUrl': rec.signatureUrl,
          if (rec.signatureUrl.isNotEmpty) 'deliverySigned': true,
          'shippingStageUpdatedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
        await orderRef.collection('events').add({
          'status': OrderStatus.delivered.key,
          'at': Timestamp.now(),
          'byName': rec.courierName.isNotEmpty ? rec.courierName : _email,
          'note':
              '✅ تم التسليم (${rec.dropOffTypeAr}) والتحصيل (${rec.method == "cash" ? "نقدي" : "حوالة"}: ${rec.collectedAmount.toStringAsFixed(0)})',
        });
      } catch (_) {}
    }
  }

  Future<void> approveDeliveryCollection(String id, bool approved) async {
    await _deliveryCol.doc(id).update({
      'accountingApproved': approved,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// إغلاق ذمة المندوب وتوريد التحصيل للخزينة مع صورة سند الإيصال (PR #10).
  Future<void> settleCourierCollectionsBatch({
    required List<DeliveryCollectionRecord> records,
    required String voucherUrl,
    required String voucherRefNo,
    required String settledByName,
  }) async {
    if (records.isEmpty) return;
    final batch = _db.batch();
    final now = DateTime.now();
    for (final rec in records) {
      batch.update(_deliveryCol.doc(rec.id), {
        'accountingApproved': true,
        'courierSettled': true,
        'custodyStatus': 'settled',
        'settlementVoucherUrl': voucherUrl,
        'settlementRefNo': voucherRefNo.trim(),
        'settledAt': now.toIso8601String(),
        'settledByName': settledByName.trim(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    try {
      final totalCash = records
          .where((r) => r.method == 'cash')
          .fold<double>(0, (s, r) => s + r.collectedAmount);
      final totalTransfer = records
          .where((r) => r.method != 'cash')
          .fold<double>(0, (s, r) => s + r.collectedAmount);
      final totalCommission = records.fold<double>(
          0, (s, r) => s + r.effectiveCommission);
      final totalNetCashHandover = records
          .where((r) => r.method == 'cash')
          .fold<double>(0, (s, r) => s + r.effectiveNetHandover);
      await _db.collection('audit_logs').add({
        'action': 'courier_treasury_settlement',
        'courierName': records.first.courierName,
        'count': records.length,
        'totalCash': totalCash,
        'totalTransfer': totalTransfer,
        'totalCommission': totalCommission,
        'totalNetCashHandover': totalNetCashHandover,
        'voucherRefNo': voucherRefNo.trim(),
        'settledBy': settledByName.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    try {
      final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
      final canCredit = auth?.hasAnyRole(
            VipDelegateService.settlementAuthorizedRoles,
          ) ??
          false;
      if (canCredit) {
        final vipSvc = VipDelegateService(db: _db);
        for (final rec in records) {
          final oid = rec.orderId.trim();
          if (oid.isEmpty) continue;
          final oSnap = await _db.collection('orders').doc(oid).get();
          final od = oSnap.data();
          if (od == null) continue;
          final uid = '${od['userId'] ?? ''}'.trim();
          final totalSar = (od['totalSar'] as num?)?.toDouble() ?? 0.0;
          await vipSvc.incrementTotalPurchasedSar(
            userId: uid,
            amountSar: totalSar,
            orderId: oid,
          );
        }
      }
    } catch (_) {}
  }

  // ════════════════ المرحلة 3: تعليق الشحنات، ملاحظات التوصيل، التنبيهات ════════════════

  Future<void> toggleShipmentHold({
    required SheinShipment shipment,
    required bool hold,
    String reason = '',
  }) async {
    final now = DateTime.now();
    final dateStr = '${now.day}/${now.month}/${now.year}';
    await _shipmentsCol.doc(shipment.id).update({
      'isHeld': hold,
      'holdReason': hold ? reason.trim() : '',
      'holdDateLabel': hold ? dateStr : '',
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> toggleShipmentUrgentYemen({
    required SheinShipment shipment,
    required bool urgent,
  }) async {
    await _shipmentsCol.doc(shipment.id).update({
      'isUrgentYemen': urgent,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Stream<List<DeliveryNoteRecord>> watchDeliveryNotes() =>
      _deliveryNotesCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => DeliveryNoteRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
        return list;
      });

  Future<void> saveDeliveryNote(DeliveryNoteRecord rec) async {
    final doc =
        rec.id.isEmpty ? _deliveryNotesCol.doc() : _deliveryNotesCol.doc(rec.id);
    final map = rec.toMap();
    if (rec.id.isEmpty) {
      map['createdAt'] = FieldValue.serverTimestamp();
      if ((map['createdBy'] ?? '').toString().isEmpty) {
        map['createdBy'] = _email;
      }
    }
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
  }

  Future<void> toggleDeliveryNoteConfirmed(String id, bool confirmed) async {
    await _deliveryNotesCol.doc(id).update({
      'confirmed': confirmed,
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  Future<void> deleteDeliveryNote(String id) async {
    await _deliveryNotesCol.doc(id).delete();
  }

  Stream<List<StaffAlertRecord>> watchStaffAlerts() =>
      _staffAlertsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => StaffAlertRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
        return list;
      });

  Future<void> markStaffAlertRead(String id) async {
    await _staffAlertsCol.doc(id).update({'read': true, 'seen': true});
  }

  // ════════════════ الشحن الخارجي (السعودية ← مقر الشركة باليمن) ════════════════

  Stream<List<KsaCarrier>> watchKsaCarriers() =>
      _ksaCarriersCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => KsaCarrier.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => a.name.compareTo(b.name));
        return list;
      });

  Future<String> saveKsaCarrier(KsaCarrier carrier) async {
    final doc = carrier.id.isEmpty
        ? _ksaCarriersCol.doc()
        : _ksaCarriersCol.doc(carrier.id);
    final map = carrier.toMap();
    if (carrier.id.isEmpty) map['createdAt'] = FieldValue.serverTimestamp();
    map['updatedAt'] = FieldValue.serverTimestamp();
    await doc.set(map, SetOptions(merge: true));
    return doc.id;
  }

  Future<void> deleteKsaCarrier(String id) async {
    await _ksaCarriersCol.doc(id).delete();
  }

  Stream<List<KsaShippingTrip>> watchKsaTrips() =>
      _ksaTripsCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => KsaShippingTrip.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.dispatchedAt.compareTo(a.dispatchedAt));
        return list;
      });

  Stream<List<AccountingExpenseRecord>> watchAccountingExpenses() =>
      _expensesCol.snapshots().map((snap) {
        final list = snap.docs
            .map((d) => AccountingExpenseRecord.fromDoc(d.id, d.data()))
            .toList();
        list.sort((a, b) => b.occurredAt.compareTo(a.occurredAt));
        return list;
      });

  /// إنشاء وتسيير رحلة شحن من السعودية إلى مقر الشركة مع توزيع التكلفة على الشحنات.
  Future<KsaShippingTrip> createOrDispatchKsaTrip({
    KsaCarrier? carrier,
    required String carrierName,
    String carrierPhone = '',
    String costUnit = 'carton',
    double unitCount = 1,
    double unitCostSar = 0,
    required double totalCostSar,
    double sarToYerRate = 140,
    String allocationMode = 'by_pieces',
    required List<SheinShipment> shipments,
    String receiptVoucherUrl = '',
    String notes = '',
  }) async {
    final alloc = PricingService.allocateKsaTripCosts(
      totalCostSar: totalCostSar,
      shipments: shipments
          .map((s) => KsaShipmentWeight(
                id: s.id,
                pieces: s.sectionPieces > 0 ? s.sectionPieces : 1,
              ))
          .toList(),
      mode: allocationMode,
    );
    final now = DateTime.now();
    final doc = _ksaTripsCol.doc();
    final tripNo =
        'KSA-${now.year % 100}${now.month.toString().padLeft(2, "0")}${now.day.toString().padLeft(2, "0")}-${doc.id.substring(0, math.min(4, doc.id.length)).toUpperCase()}';
    final labels = shipments
        .map((s) => s.sheinOrderNo.isNotEmpty
            ? s.sheinOrderNo
            : (s.trackingNo.isNotEmpty ? s.trackingNo : s.customerLabel))
        .toList();
    final trip = KsaShippingTrip(
      id: doc.id,
      tripNo: tripNo,
      carrierId: carrier?.id ?? '',
      carrierName: carrierName.trim(),
      carrierPhone: carrierPhone.trim(),
      costUnit: costUnit,
      unitCount: unitCount,
      unitCostSar: unitCostSar,
      totalCostSar: totalCostSar,
      sarToYerRate: sarToYerRate > 0 ? sarToYerRate : 140,
      allocationMode: allocationMode,
      shipmentIds: shipments.map((s) => s.id).toList(),
      shipmentLabels: labels,
      totalPieces: alloc.totalPieces,
      costByShipmentSar: alloc.costByShipmentIdSar,
      costPerPieceSar: alloc.costPerPieceSar,
      receiptVoucherUrl: receiptVoucherUrl,
      status: 'in_transit_to_yemen',
      dispatchedAt: now,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    );

    final batch = _db.batch();
    batch.set(doc, {
      ...trip.toMap(),
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
    for (final s in shipments) {
      final allocatedSar = alloc.costByShipmentIdSar[s.id] ?? 0.0;
      final allocatedYer = allocatedSar * trip.sarToYerRate;
      batch.update(_shipmentsCol.doc(s.id), {
        'ksaTripId': doc.id,
        'ksaCarrierName': trip.carrierName,
        'ksaCarrierPhone': trip.carrierPhone,
        'ksaShippingCostSar': allocatedSar,
        'ksaCostPerPieceSar': alloc.costPerPieceSar,
        'ksaShippingStatus': 'in_transit_to_yemen',
        'shippingCostYer': allocatedYer,
        'milestone': ShippingMilestone.yemenArrival.key,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    try {
      await _db.collection('audit_logs').add({
        'action': 'ksa_trip_dispatched',
        'tripId': doc.id,
        'tripNo': tripNo,
        'carrierName': trip.carrierName,
        'shipmentsCount': shipments.length,
        'totalPieces': alloc.totalPieces,
        'totalCostSar': totalCostSar,
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
    return trip;
  }

  /// اعتماد وصول رحلة الشحن في مقر الشركة وإدراج تكلفتها في سجلات المحاسبة.
  Future<void> markKsaTripHqReceived({
    required KsaShippingTrip trip,
    required String receivedByName,
  }) async {
    final now = DateTime.now();
    final expenseDoc = trip.accountedExpenseId.isEmpty
        ? _expensesCol.doc()
        : _expensesCol.doc(trip.accountedExpenseId);
    final batch = _db.batch();

    batch.set(
      expenseDoc,
      {
        ...AccountingExpenseRecord(
          id: expenseDoc.id,
          category: 'ksa_shipping',
          tripId: trip.id,
          tripNo: trip.tripNo,
          title:
              'تكلفة شحن خارجي (${trip.tripNo}) · ${trip.carrierName} (${trip.shipmentIds.length} شحنات / ${trip.totalPieces} قطعة)',
          carrierName: trip.carrierName,
          amountSar: trip.totalCostSar,
          amountYer: trip.totalCostYer,
          sarToYerRate: trip.sarToYerRate,
          receiptVoucherUrl: trip.receiptVoucherUrl,
          shipmentIds: trip.shipmentIds,
          createdBy: receivedByName.trim().isNotEmpty
              ? receivedByName.trim()
              : _email,
          occurredAt: now,
          notes: trip.notes,
        ).toMap(),
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      },
      SetOptions(merge: true),
    );

    batch.update(_ksaTripsCol.doc(trip.id), {
      'status': 'hq_received',
      'hqReceivedAt': now.toIso8601String(),
      'hqReceivedBy': receivedByName.trim().isNotEmpty
          ? receivedByName.trim()
          : _email,
      'accountedExpenseId': expenseDoc.id,
      'updatedAt': FieldValue.serverTimestamp(),
    });

    for (final sid in trip.shipmentIds) {
      batch.update(_shipmentsCol.doc(sid), {
        'ksaShippingStatus': 'hq_received',
        'statusStage': 'saudi_received',
        'milestone': ShippingMilestone.yemenArrival.key,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    try {
      await _db.collection('audit_logs').add({
        'action': 'ksa_trip_hq_received',
        'tripId': trip.id,
        'tripNo': trip.tripNo,
        'expenseId': expenseDoc.id,
        'amountSar': trip.totalCostSar,
        'amountYer': trip.totalCostYer,
        'receivedBy': receivedByName.trim(),
        'byEmail': _email,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {}
  }
}
