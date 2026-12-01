import '../models/manager_ops.dart';

/// مطابقة واحدة بين كود ممسوح وقطعة داخل شحنة.
class ProductScanMatch {
  const ProductScanMatch({
    required this.shipment,
    required this.item,
    required this.score,
    required this.matchedByAr,
  });

  final SheinShipment shipment;
  final ShipmentItemLink item;

  /// أقل = أدق. يُستخدم للترتيب فقط.
  final int score;

  /// كيف طابقت القطعة: بمعرّف شي إن، أو رمز القطعة، أو آخر أربعة.
  final String matchedByAr;

  String get customerLabel => shipment.customerLabel;
  String get couponLabel => shipment.couponLabel;
  String get shipmentCode =>
      shipment.trackingNo.isNotEmpty ? shipment.trackingNo : shipment.sheinOrderNo;
}

/// يقرأ باركود المنتج من كاميرا الجوال ويحوّله إلى القطعة والشحنة التي يخصّها.
///
/// يُستخدم في الفرز وفي أي شاشة تحتاج معرفة «هذه القطعة لمن؟».
/// لا يعدّل شيئاً: مطابقة فقط، والقرار يبقى للموظف.
class ProductScanResolver {
  ProductScanResolver._();

  static const int _minPartial = 6;

  /// يحوّل الأرقام العربية إلى لاتينية ويحذف كل ما ليس حرفاً أو رقماً.
  static String normalize(String raw) {
    final StringBuffer out = StringBuffer();
    for (final int rune in raw.runes) {
      // ٠-٩ العربية الهندية
      if (rune >= 0x0660 && rune <= 0x0669) {
        out.writeCharCode(0x30 + (rune - 0x0660));
        continue;
      }
      // ۰-۹ الفارسية
      if (rune >= 0x06F0 && rune <= 0x06F9) {
        out.writeCharCode(0x30 + (rune - 0x06F0));
        continue;
      }
      final String ch = String.fromCharCode(rune);
      if (RegExp(r'[A-Za-z0-9]').hasMatch(ch)) out.write(ch.toUpperCase());
    }
    return out.toString();
  }

  static bool _hit(String code, String value) {
    final String v = normalize(value);
    if (v.isEmpty) return false;
    if (v == code) return true;
    if (code.length >= _minPartial && v.length >= _minPartial) {
      if (v.endsWith(code) || code.endsWith(v)) return true;
    }
    return false;
  }

  /// يعيد القطع المطابقة مرتّبة من الأدق إلى الأقل.
  static List<ProductScanMatch> resolve(
    String rawCode,
    List<SheinShipment> shipments,
  ) {
    final String code = normalize(rawCode);
    if (code.length < 3) return const <ProductScanMatch>[];

    final List<ProductScanMatch> out = <ProductScanMatch>[];
    for (final SheinShipment s in shipments) {
      for (final ShipmentItemLink it in s.linkedItems) {
        int? score;
        String by = '';

        if (normalize(it.goodsId) == code && code.isNotEmpty) {
          score = 0;
          by = 'معرّف شي إن';
        } else if (normalize(it.sku) == code && code.isNotEmpty) {
          score = 1;
          by = 'رمز القطعة';
        } else if (_hit(code, it.goodsId)) {
          score = 2;
          by = 'جزء من معرّف شي إن';
        } else if (_hit(code, it.sku)) {
          score = 3;
          by = 'جزء من رمز القطعة';
        } else if (code.length == 4 && normalize(it.sku).endsWith(code)) {
          score = 4;
          by = 'آخر أربعة من الرمز';
        }

        if (score != null) {
          out.add(ProductScanMatch(
            shipment: s,
            item: it,
            score: score,
            matchedByAr: by,
          ));
        }
      }
    }

    out.sort((ProductScanMatch a, ProductScanMatch b) {
      final int byScore = a.score.compareTo(b.score);
      if (byScore != 0) return byScore;
      return a.item.title.compareTo(b.item.title);
    });
    return out;
  }

  /// هل الكود يخص قطعة واحدة فقط؟ مفيد للفرز السريع بلا نافذة اختيار.
  static ProductScanMatch? resolveSingle(
    String rawCode,
    List<SheinShipment> shipments,
  ) {
    final List<ProductScanMatch> all = resolve(rawCode, shipments);
    if (all.isEmpty) return null;
    final String firstKey = '${all.first.shipment.id}|${all.first.item.itemIndex}';
    for (final ProductScanMatch m in all) {
      if ('${m.shipment.id}|${m.item.itemIndex}' != firstKey) return null;
    }
    return all.first;
  }
}
