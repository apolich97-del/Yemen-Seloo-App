import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/features/v3/services/financial_calculator_service.dart';
import 'package:yemen_seloo/features/v3/services/public_tracking_service.dart';
import 'package:yemen_seloo/features/v3/services/smart_splitter_engine.dart';

void main() {
  group('Yemen Seloo V3.1 Engines', () {
    test('SmartSplitterEngine isolates non-eligible items and maximizes savings', () {
      const coupons = [
        VirtualCoupon(
          id: 'c1',
          code: 'VIP25',
          accountAlias: 'حساب 1',
          discountRate: 0.25,
          minSpendSar: 150,
          maxDiscountCapSar: 60,
          priority: 1,
        ),
        VirtualCoupon(
          id: 'c2',
          code: 'SAVE15',
          accountAlias: 'حساب 2',
          discountRate: 0.15,
          minSpendSar: 100,
          maxDiscountCapSar: 40,
          priority: 2,
        ),
      ];

      const items = [
        SplittableCartItem(
          sku: 'SKU-A',
          title: 'فستان سهرة',
          unitPriceSar: 180,
          qty: 1,
          isCouponEligible: true,
        ),
        SplittableCartItem(
          sku: 'SKU-B',
          title: 'حقيبة يد',
          unitPriceSar: 120,
          qty: 1,
          isCouponEligible: true,
        ),
        SplittableCartItem(
          sku: 'SKU-X',
          title: 'إكسسوار عناصر أخرى',
          unitPriceSar: 35,
          qty: 1,
          isCouponEligible: false,
        ),
      ];

      final plan = SmartSplitterEngine.optimizeSplitting(
        items: items,
        coupons: coupons,
      );

      expect(plan.excludedItems.length, 1);
      expect(plan.excludedItems.first.sku, 'SKU-X');
      expect(plan.totalDiscountSar, greaterThan(45.0));
      expect(plan.grossSar, 335.0);
      expect(plan.netSar, closeTo(335.0 - plan.totalDiscountSar, 0.01));
    });

    test('FinancialCalculatorService calculates FX variance and net profit accurately', () {
      final summary = FinancialCalculatorService.calculate(
        orderId: 'ORD-101',
        netSheinCostSar: 200,
        shippingCostSar: 20,
        exchangeRateAtOrder: 413,
        exchangeRateAtPurchase: 423,
        codRevenueYer: 110000,
        driverCommissionYer: 2500,
        lockOnSave: true,
      );

      // FX variance = 200 * (423 - 413) = 2000 YER
      expect(summary.fxVarianceYer, 2000.0);
      // Total cost at order rate = 220 * 413 = 90860 YER
      // Net profit = 110000 - 90860 - 2500 - 2000 = 14640 YER
      expect(summary.netProfitYer, 14640.0);
      expect(summary.isFinancialLocked, isTrue);
    });

    test('PublicTrackingService strips PII (phone, address, prices)', () {
      final payload = PublicTrackingService.buildSanitizedPayload(
        trackingToken: 'YS-TOK-99',
        orderId: 'ORD-99',
        customerName: 'أحمد صالح الحداد',
        city: 'صنعاء',
        status: 'collected_bag',
        totalItemsCount: 6,
        gshNumbers: ['GSH1902834412', 'GSH9988771122'],
      );

      expect(payload['customerFirstName'], 'أحمد');
      expect(payload['city'], 'صنعاء');
      expect(payload['gshLast4'], ['4412', '1122']);
      expect(payload.containsKey('customerPhone'), isFalse);
      expect(payload.containsKey('address'), isFalse);
      expect(payload.containsKey('codAmountYer'), isFalse);
      expect(payload.containsKey('totalSar'), isFalse);
    });
  });
}
