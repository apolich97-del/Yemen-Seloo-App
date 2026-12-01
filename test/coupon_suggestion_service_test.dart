import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/models/manager_ops.dart';
import 'package:yemen_seloo/core/services/coupon_suggestion_service.dart';

ShipmentItemLink link({
  String goodsId = '1001',
  String title = 'قطعة',
  double price = 100,
  int qty = 1,
  bool flash = false,
  int index = 0,
}) =>
    ShipmentItemLink(
      orderId: 'o1',
      orderNo: 'YS-1001',
      customerName: 'عبدالله',
      itemIndex: index,
      title: title,
      goodsId: goodsId,
      sku: 'sk$goodsId',
      qty: qty,
      unitPriceSar: price,
      isFlashOrExcluded: flash,
    );

SheinCouponEntry coupon({
  String id = 'c1',
  String type = 'percent',
  double value = 20,
  double min = 0,
  double max = 0,
  bool excludesFlash = false,
  int priority = 10,
}) =>
    SheinCouponEntry(
      id: id,
      accountCode: 'A1',
      couponCode: 'CODE$id',
      discountLabel: type == 'percent' ? '$value%' : '$value ر.س',
      discountType: type,
      discountValue: value,
      minSpendSar: min,
      maxDiscountSar: max,
      excludesFlash: excludesFlash,
      priority: priority,
      createdAt: DateTime(2026, 1, 1),
    );

void main() {
  group('coupon_suggestion_service', () {
    test('التوفير على نسبة من السلة', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[link(price: 100)],
        <SheinCouponEntry>[coupon(value: 20)],
      );

      expect(r.best, isNotNull);
      expect(r.best!.discountSar, closeTo(20, 0.01));
      expect(r.best!.payableSar, closeTo(80, 0.01));
    });

    test('احترام سقف الخصم maxDiscountSar', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[link(price: 200)],
        <SheinCouponEntry>[coupon(value: 50, max: 30)],
      );

      expect(r.best!.discountSar, closeTo(30, 0.01));
    });

    test('احترام الحد الأدنى minSpendSar وتحديد المتبقي', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[link(price: 100)],
        <SheinCouponEntry>[coupon(min: 150)],
      );

      final CouponCandidate c = r.ranked.first;
      expect(c.meetsMin, isFalse);
      expect(c.missingToMinSar, closeTo(50, 0.01));
    });

    test('استبعاد قطعة Flash مع سبب واضح', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[
          link(goodsId: '1001', price: 100),
          link(goodsId: '2002', price: 80, flash: true, index: 1),
        ],
        <SheinCouponEntry>[coupon(excludesFlash: true)],
      );

      final CouponCandidate c = r.ranked.first;
      expect(c.eligibleSubtotalSar, closeTo(100, 0.01));
      expect(c.excludedCount, 1);
      expect(c.exclusions, isNotEmpty);
      expect(c.exclusions.first.reasonAr.trim(), isNotEmpty);
      expect(c.exclusions.first.goodsId, '2002');
    });

    test('ترتيب البدائل واختيار الأفضل', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[link(price: 300)],
        <SheinCouponEntry>[
          coupon(id: 'weak', value: 10),
          coupon(id: 'strong', value: 25),
          coupon(id: 'fixed', type: 'fixed', value: 40),
        ],
      );

      expect(r.best!.coupon.couponCode, 'CODEstrong');
      expect(r.ranked.length, 3);
      for (int i = 1; i < r.ranked.length; i++) {
        expect(r.ranked[i - 1].discountSar,
            greaterThanOrEqualTo(r.ranked[i].discountSar));
      }
    });

    test('كوبونات الشحن وغير النشطة لا تُحسب', () {
      final CouponSuggestionResult r = CouponSuggestionService.suggestForItems(
        <ShipmentItemLink>[link(price: 100)],
        <SheinCouponEntry>[
          SheinCouponEntry(
            id: 'ship',
            accountCode: 'A1',
            discountLabel: 'شحن',
            isShippingCoupon: true,
            createdAt: DateTime(2026, 1, 1),
          ),
        ],
      );

      expect(r.best, isNull);
      expect(r.ranked, isEmpty);
    });
  });
}
