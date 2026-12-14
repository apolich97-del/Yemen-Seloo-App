import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/system_limits_service.dart';
import 'package:yemen_seloo/features/cart/domain/cart_item.dart';
import 'package:yemen_seloo/features/shein/presentation/widgets/price_quote_timer_banner.dart';

void main() {
  group('Master Blueprint V10.0 — Pure Domain & Policy Tests', () {
    test('PriceQuoteValidity calculates 24h countdown and expiry cleanly', () {
      final DateTime now = DateTime.utc(2026, 12, 14, 12, 0, 0);
      final DateTime pricedAt = now.subtract(const Duration(hours: 10));
      final Duration rem = PriceQuoteValidity.remaining(pricedAt, now: now);
      expect(rem.inHours, 14);
      expect(PriceQuoteValidity.isExpired(pricedAt, now: now), isFalse);

      final DateTime oldPricedAt = now.subtract(const Duration(hours: 25));
      expect(PriceQuoteValidity.remaining(oldPricedAt, now: now), Duration.zero);
      expect(PriceQuoteValidity.isExpired(oldPricedAt, now: now), isTrue);
    });

    test('SystemLimitsService resolves tiers and enforces Golden Trial without revealing 500 SAR', () {
      expect(SystemLimitsService.lockedScannerMessage.contains('500'), isFalse);

      expect(
        SystemLimitsService.resolveTier(null, isSignedIn: false),
        UsageQuotaTier.guest,
      );
      expect(
        SystemLimitsService.resolveTier(
          <String, dynamic>{'role': 'customer', 'totalPurchasedSar': 0},
          isSignedIn: true,
        ),
        UsageQuotaTier.newCustomer,
      );
      expect(
        SystemLimitsService.resolveTier(
          <String, dynamic>{'role': 'customer', 'hasPaidOrder': true},
          isSignedIn: true,
        ),
        UsageQuotaTier.activeCustomer,
      );
      expect(
        SystemLimitsService.resolveTier(
          <String, dynamic>{'role': 'customer', 'customerTier': 'vip_delegate'},
          isSignedIn: true,
        ),
        UsageQuotaTier.vipDelegate,
      );

      final DateTime now = DateTime.utc(2026, 12, 14, 12, 0, 0);
      final GoldenTrialStatus activeTrial = SystemLimitsService.evaluateGoldenTrial(
        <String, dynamic>{
          'role': 'customer',
          'goldenTrialUsesLeft': 2,
          'trialStartedAt': now.subtract(const Duration(hours: 6)),
        },
        isSignedIn: true,
        now: now,
      );
      expect(activeTrial.canUseFloatingScanner, isTrue);
      expect(activeTrial.usesLeft, 2);

      final GoldenTrialStatus expiredTrial = SystemLimitsService.evaluateGoldenTrial(
        <String, dynamic>{
          'role': 'customer',
          'goldenTrialUsesLeft': 2,
          'trialStartedAt': now.subtract(const Duration(hours: 50)),
        },
        isSignedIn: true,
        now: now,
      );
      expect(expiredTrial.canUseFloatingScanner, isFalse);
      expect(expiredTrial.lockedReason, SystemLimitsService.lockedScannerMessage);
    });

    test('SystemLimitsService.checkCartAgainstLimits validates item count and SAR caps per tier', () {
      expect(
        SystemLimitsService.checkCartAgainstLimits(
          tier: UsageQuotaTier.guest,
          itemCount: 11,
          webTotalSar: 100,
        ),
        isNotNull,
      );
      expect(
        SystemLimitsService.checkCartAgainstLimits(
          tier: UsageQuotaTier.newCustomer,
          itemCount: 5,
          webTotalSar: 320,
        ),
        isNotNull,
      );
      expect(
        SystemLimitsService.checkCartAgainstLimits(
          tier: UsageQuotaTier.activeCustomer,
          itemCount: 20,
          webTotalSar: 900,
        ),
        isNull,
      );
      expect(
        SystemLimitsService.checkCartAgainstLimits(
          tier: UsageQuotaTier.vipDelegate,
          itemCount: 80,
          webTotalSar: 5000,
        ),
        isNull,
      );
    });

    test('CartItem detects limited-stock badge flag from options', () {
      final CartItem item = CartItem(
        lineId: 'l1',
        goodsId: '123456',
        title: 'فستان صيفي',
        imageUrl: '',
        sourceUrl: '',
        sourcePrice: 50,
        sourceCurrency: 'SAR',
        exchangeRate: 140,
        quantity: 1,
        options: const <String, String>{
          '_isLimitedStock': 'true',
          '_stockHint': 'الكمية محدودة',
        },
      );
      expect(item.isLimitedStock, isTrue);
      expect(item.stockHint, 'الكمية محدودة');
    });
  });
}
