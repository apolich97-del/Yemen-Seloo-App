import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/vip_delegate_service.dart';
import 'package:yemen_seloo/features/shein/application/shein_floating_scanner_service.dart';
import 'package:yemen_seloo/features/v3/services/cart_screenshot_price_sync_service.dart';

void main() {
  group('Phase A — VIP Delegate Gate', () {
    test('parseThresholdSar defaults to 500 and reads custom positive threshold', () {
      expect(VipDelegateService.parseThresholdSar(null), 500.0);
      expect(VipDelegateService.parseThresholdSar(<String, dynamic>{}), 500.0);
      expect(
        VipDelegateService.parseThresholdSar(<String, dynamic>{
          'vipScannerThresholdSar': -50,
        }),
        500.0,
      );
      expect(
        VipDelegateService.parseThresholdSar(<String, dynamic>{
          'vipScannerThresholdSar': 750,
        }),
        750.0,
      );
    });

    test('remainingToVipSar and progressRatio clamp cleanly', () {
      expect(
        VipDelegateService.remainingToVipSar(
          totalPurchasedSar: 180.5,
          thresholdSar: 500,
        ),
        319.5,
      );
      expect(
        VipDelegateService.remainingToVipSar(
          totalPurchasedSar: 620,
          thresholdSar: 500,
        ),
        0.0,
      );
      expect(
        VipDelegateService.progressRatio(
          totalPurchasedSar: 250,
          thresholdSar: 500,
        ),
        0.5,
      );
      expect(
        VipDelegateService.progressRatio(
          totalPurchasedSar: 900,
          thresholdSar: 500,
        ),
        1.0,
      );
    });

    test('staff roles and approved VIP delegates unlock scanner access', () {
      expect(VipDelegateService.isStaffEligible(role: 'admin'), isTrue);
      expect(VipDelegateService.isStaffEligible(role: 'cs'), isTrue);
      expect(VipDelegateService.isStaffEligible(role: 'splitter'), isTrue);
      expect(VipDelegateService.isStaffEligible(role: 'customer'), isFalse);

      expect(
        VipDelegateService.canAccessScannerFromUserData(<String, dynamic>{
          'role': 'customer',
          'isScannerUnlocked': false,
        }),
        isFalse,
      );
      expect(
        VipDelegateService.canAccessScannerFromUserData(<String, dynamic>{
          'role': 'customer',
          'isScannerUnlocked': true,
          'customerTier': 'vip_delegate',
        }),
        isTrue,
      );
      expect(
        VipDelegateService.isApprovedDelegateFromUserData(<String, dynamic>{
          'customerTier': 'vip_delegate',
          'isScannerUnlocked': false,
        }),
        isTrue,
      );
    });
  });

  group('Phase B — Two-Stage Pricing Sync Parsing', () {
    test('parses pricingStage, rejectionReasons, and item is_coupon_eligible', () {
      const targets = <ScreenshotSyncTargetItem>[
        ScreenshotSyncTargetItem(
          lineId: 'l1',
          goodsId: '1001',
          sku: 'sku1',
          title: 'بوت مطاطي',
          webPriceSar: 54.0,
          qty: 1,
        ),
      ];

      final approved = CartScreenshotPriceSyncService.parseServerResponse(
        responseData: <String, dynamic>{
          'auditId': 'pm_1',
          'pricingStage': 'final_approved',
          'rejectionReasons': <String>[],
          'matchedCount': 1,
          'pendingCount': 0,
          'webTotalSar': 54.0,
          'approvedTotalSar': 48.0,
          'results': <Map<String, dynamic>>[
            <String, dynamic>{
              'lineId': 'l1',
              'goodsId': '1001',
              'webTitle': 'بوت مطاطي',
              'web_price': 54.0,
              'approvedPrice': 48.0,
              'qty': 1,
              'status': 'matched',
              'decision': 'matched',
              'is_coupon_eligible': false,
            },
          ],
        },
        targets: targets,
        imageCount: 1,
      );

      expect(approved.isFinalApproved, isTrue);
      expect(approved.rejectionReasons, isEmpty);
      expect(approved.matchedItems.first.isCouponEligible, isFalse);

      final review = CartScreenshotPriceSyncService.parseServerResponse(
        responseData: <String, dynamic>{
          'auditId': 'pm_2',
          'pricingStage': 'needs_review',
          'rejectionReasons': <String>[
            'عملة الصفحة ليست الريال السعودي.',
            'السلة ليست في وضع الزائر أو لا يمكن تأكيد ذلك.',
          ],
          'results': <Map<String, dynamic>>[
            <String, dynamic>{
              'lineId': 'l1',
              'status': 'matched',
              'approvedPrice': 48.0,
            },
          ],
        },
        targets: targets,
      );

      expect(review.needsReview, isTrue);
      expect(review.rejectionReasons.length, 2);
    });
  });

  group('Phase C — Floating Scanner Bubble Settings', () {
    test('clamps bounds and roundtrips via map', () {
      const outOfBounds = ScannerBubbleSettings(
        bubbleSizeDp: 120,
        bubbleOpacity: 0.05,
        edgeSnap: false,
        autoHide: false,
        waitTimeSec: 12,
      );
      final clamped = outOfBounds.clamped();
      expect(clamped.bubbleSizeDp, 80);
      expect(clamped.bubbleOpacity, 0.20);
      expect(clamped.waitTimeSec, 5);

      final decoded = ScannerBubbleSettings.fromMap(clamped.toMap());
      expect(decoded.bubbleSizeDp, 80);
      expect(decoded.bubbleOpacity, 0.20);
      expect(decoded.edgeSnap, isFalse);
      expect(decoded.autoHide, isFalse);
      expect(decoded.waitTimeSec, 5);
    });
  });
}
