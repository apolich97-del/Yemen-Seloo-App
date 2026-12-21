import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/models/app_settings.dart';
import 'package:yemen_seloo/core/models/currency.dart';
import 'package:yemen_seloo/features/historical_orders/data/historical_order_service.dart';

void main() {
  group('Historical orders normalization & status rules', () {
    test('normalizes Arabic digits, whitespace, case, and separators', () {
      expect(
        HistoricalOrderService.normalizePreviousOrderRef('  legacy_٠١٢.٣٤  '),
        'LEGACY-012-34',
      );
      expect(
        HistoricalOrderService.normalizePreviousOrderRef('wa   ٢٠٢٦__٧٨٩'),
        'WA-2026-789',
      );
      expect(
        HistoricalOrderService.normalizePreviousOrderRef('---sh_001---'),
        'SH-001',
      );
    });

    test('allowed historical statuses exclude delivered', () {
      expect(
        kHistoricalAllowedStatuses,
        containsAll(<String>[
          'verifying',
          'processing',
          'shipped',
          'outForDelivery',
        ]),
      );
      expect(kHistoricalAllowedStatuses, isNot(contains('delivered')));
      expect(kHistoricalAllowedStatuses, isNot(contains('cancelled')));
    });
  });

  group('Real SKU extraction (excludes goodsId)', () {
    test('extracts last 4 from explicit SKU JSON/query/code and ignores goodsId', () {
      const sampleJson =
          '{"goodsId":"9988776655","goods_id":"1122334455","sku":"sz24051234567890"}';
      final extracted = HistoricalOrderService.extractSkuLast4FromText(sampleJson);
      expect(extracted, contains('7890'));
      expect(extracted, isNot(contains('6655')));
      expect(extracted, isNot(contains('4455')));

      const queryUrl =
          'https://m.shein.com/ar/product.html?goods_id=123456789&skuCode=SW2411009988';
      final fromUrl = HistoricalOrderService.extractSkuLast4FromText(queryUrl);
      expect(fromUrl, contains('9988'));
      expect(fromUrl, isNot(contains('6789')));
    });

    test('returns empty list for blank text or goodsId-only payload', () {
      expect(HistoricalOrderService.extractSkuLast4FromText('   '), isEmpty);
      expect(
        HistoricalOrderService.extractSkuLast4FromText('{"goodsId":"5544332211"}'),
        isEmpty,
      );
    });

    test('last4FromSku normalizes and ignores values shorter than 4 chars', () {
      expect(HistoricalOrderService.last4FromSku('ab-12-34-xy'), '34XY');
      expect(HistoricalOrderService.last4FromSku('12a'), '');
    });
  });

  group('Historical totals, >20% diff guard & paymentPlan', () {
    const settings = AppSettings();

    test('computes auto totalLocal when manual override is omitted', () {
      final res = HistoricalOrderService.computeTotals(
        totalSar: 100,
        paidTotalLocal: 40,
        currency: AppCurrency.sar,
        settings: settings,
      );
      expect(res.totalLocal, 100);
      expect(res.autoTotalLocal, 100);
      expect(res.remainingLocal, 60);
      expect(res.paymentPlan, 'half_deferred');
      expect(res.manualOverride, isFalse);
      expect(res.requiresDiffConfirmation, isFalse);
    });

    test('flags requiresDiffConfirmation when manual override differs >20%', () {
      final res = HistoricalOrderService.computeTotals(
        totalSar: 100,
        paidTotalLocal: 50,
        currency: AppCurrency.sar,
        settings: settings,
        manualTotalLocal: 150, // |150 - 100| / 150 = 0.333 > 0.20
      );
      expect(res.manualOverride, isTrue);
      expect(res.requiresDiffConfirmation, isTrue);
      expect(res.diffRatio, greaterThan(0.20));
      expect(res.remainingLocal, 100);
      expect(res.paymentPlan, 'half_deferred');
    });

    test('does not flag requiresDiffConfirmation when diff is <= 20%', () {
      final res = HistoricalOrderService.computeTotals(
        totalSar: 100,
        paidTotalLocal: 110,
        currency: AppCurrency.sar,
        settings: settings,
        manualTotalLocal: 110, // |110 - 100| / 110 = 0.0909 <= 0.20
      );
      expect(res.manualOverride, isTrue);
      expect(res.requiresDiffConfirmation, isFalse);
      expect(res.remainingLocal, 0);
      expect(res.paymentPlan, 'full');
    });

    test('clamps remainingLocal to 0 and derives full plan when overpaid', () {
      final res = HistoricalOrderService.computeTotals(
        totalSar: 80,
        paidTotalLocal: 100,
        currency: AppCurrency.sar,
        settings: settings,
      );
      expect(res.remainingLocal, 0);
      expect(res.paymentPlan, 'full');
    });

    test('formats historical barcode match card message in Arabic', () {
      const match = HistoricalBarcodeMatch(
        orderId: 'ord_1',
        orderNo: 'YS-HIST-1',
        previousOrderRef: 'LEGACY-001',
        customerName: 'أحمد علي',
        remainingLocal: 250,
        currency: AppCurrency.sar,
        matchedSkuLast4: '7890',
      );
      expect(match.cardMessage, contains('طلب سابق — أحمد علي — المتبقي:'));
    });
  });
}
