import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/features/v3/screens/smart_sorter_camera_screen.dart';
import 'package:yemen_seloo/features/v3/services/contextual_guide_service.dart';
import 'package:yemen_seloo/features/v3/services/coupon_screenshot_parser_service.dart';
import 'package:yemen_seloo/features/v3/services/financial_calculator_service.dart';
import 'package:yemen_seloo/features/v3/services/local_inventory_and_whatsapp.dart';
import 'package:yemen_seloo/features/v3/services/public_tracking_service.dart';
import 'package:yemen_seloo/features/v3/services/smart_splitter_engine.dart';

void main() {
  group('Yemen Seloo V3.1 & V3.2 Engines', () {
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

      expect(summary.fxVarianceYer, 2000.0);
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

    test('SmartSorterCameraScreen extracts full SHEIN SKU and damaged last-4 fallback', () {
      final codes = SmartSorterCameraScreen.extractCandidateCodes(
        'Label: sz2409188211 / damaged 7741',
      );
      expect(codes, contains('SZ2409188211'));
      expect(codes, contains('8211'));
      expect(codes, contains('7741'));
    });

    test('CouponScreenshotParserService parses Gemini JSON and offline OCR text', () {
      final jsonDrafts = CouponScreenshotParserService.parseJsonResponse(
        '```json\n[{"code":"shein25","discountType":"percent","value":25,"minSpendSar":199,"maxDiscountSar":70,"notes":"VIP"}]\n```',
      );
      expect(jsonDrafts.length, 1);
      expect(jsonDrafts.first.code, 'SHEIN25');
      expect(jsonDrafts.first.value, 25);
      expect(jsonDrafts.first.minSpendSar, 199);

      final ocrDraft = CouponScreenshotParserService.parseOfflineText(
        '20% OFF orders over 150 SAR',
      );
      expect(ocrDraft.discountType, 'percent');
      expect(ocrDraft.value, 20);
      expect(ocrDraft.minSpendSar, 150);
    });

    test('WhatsappTemplateService builds clean tracking and master shipment templates', () {
      final msg = WhatsappTemplateService.buildCustomerTrackingMessage(
        customerName: 'أحمد',
        orderId: 'ORD-55',
        trackingUrl: 'https://yemenseloo.app/?track=YS-55',
        hasCustomItems: true,
      );
      expect(msg, contains('ORD-55'));
      expect(msg, contains('تفصيل خاص'));
      expect(msg, contains('https://yemenseloo.app/?track=YS-55'));

      final masterMsg = WhatsappTemplateService.buildMasterShipmentTemplate(
        masterTrackingNumber: 'MST-10',
        gshNumbers: ['GSH111', 'GSH222'],
        orderIds: ['ORD-1', 'ORD-2'],
        totalPieces: 14,
      );
      expect(masterMsg, contains('MST-10'));
      expect(masterMsg, contains('GSH111 , GSH222'));
      expect(masterMsg, contains('14'));
    });

    test('ContextualGuideService strictly hides guides from customers and inactive users', () {
      final guideService = ContextualGuideService();

      expect(guideService.isStaffRole('customer'), isFalse);
      expect(guideService.isStaffRole(null), isFalse);
      expect(guideService.isStaffRole(''), isFalse);
      expect(guideService.isStaffRole('splitter', isActive: false), isFalse);

      expect(guideService.getGuideForAction('customer', 'screen_splitter'), isNull);
      expect(guideService.getGuideForAction('customer', 'btn_close_bag'), isNull);
      expect(
        guideService.getGuideForAction('splitter', 'btn_import_live_cart', isActive: false),
        isNull,
      );

      expect(guideService.isStaffRole('splitter'), isTrue);
      expect(guideService.isStaffRole('manager'), isTrue);
      expect(guideService.isStaffRole('divider'), isTrue);

      final syncGuide = guideService.getGuideForAction('sorter', 'btn_sync_offline');
      expect(syncGuide, isNotNull);
      expect(syncGuide!.alwaysConfirm, isTrue);

      final bagGuide = guideService.getGuideForAction('collector', 'btn_close_bag');
      expect(bagGuide, isNotNull);
      expect(bagGuide!.alwaysConfirm, isTrue);

      final adminMerged = guideService.getGuideForAction('manager', 'btn_settle_cash');
      expect(adminMerged, isNotNull);
      expect(adminMerged!.alwaysConfirm, isTrue);
    });
  });
}
