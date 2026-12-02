import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/models/app_settings.dart';
import 'package:yemen_seloo/core/models/cart.dart';
import 'package:yemen_seloo/core/models/currency.dart';
import 'package:yemen_seloo/core/models/order.dart';
import 'package:yemen_seloo/core/services/pricing_service.dart';
import 'package:yemen_seloo/core/models/manager_ops.dart';
import 'package:yemen_seloo/core/services/offline_sorting_cache.dart';
import 'package:yemen_seloo/core/services/product_scan_resolver.dart';


CartLine _line({
  required String goodsId,
  required String title,
  required double priceSar,
  int qty = 1,
  bool isFlashOrExcluded = false,
  String sellerType = 'shein',
}) =>
    CartLine(
      goodsId: goodsId,
      variantKey: '$goodsId|أسود|M',
      titleAr: title,
      imageUrl: '',
      color: 'أسود',
      size: 'M',
      qty: qty,
      unitPriceSar: priceSar,
      isFlashOrExcluded: isFlashOrExcluded,
      sellerType: sellerType,
    );

void main() {
  final pricing = PricingService();
  const settings = AppSettings();

  group('Pro-Rata Halala Allocation — توزيع الهللات بدقة', () {
    test('مجموع أنصبة الكوبون يساوي تماماً إجمالي الخصم (47.77 ر.س) مع الكسور', () {
      final lines = [
        _line(goodsId: '101', title: 'فستان سهرة', priceSar: 99.13, qty: 1),
        _line(goodsId: '102', title: 'بلوزة صيفية', priceSar: 53.27, qty: 2),
        _line(goodsId: '103', title: 'حقيبة يد', priceSar: 41.19, qty: 1),
      ];
      final alloc = PricingService.allocateDiscountProRata(lines, 47.77);
      final sumHalalas =
          alloc.values.fold<int>(0, (s, v) => s + (v * 100).round());
      expect(sumHalalas, 4777);
      expect(alloc['101|أسود|M'], greaterThan(alloc['103|أسود|M']!));
    });

    test('خصم بنسبة مئوية مع سقف maxDiscountSar يُقص عند السقف ويوزَّع بالهللة', () {
      final lines = [
        _line(goodsId: '201', title: 'جاكيت شتوي', priceSar: 220, qty: 1),
        _line(goodsId: '202', title: 'بنطلون جينز', priceSar: 180, qty: 1),
      ];
      const coupon = Coupon(
        code: 'CAP25',
        type: 'percent',
        value: 25, // 25% of 400 = 100
        minOrderSar: 100,
        maxDiscountSar: 60,
      );
      final est = pricing.estimate(
        lines: lines,
        currency: AppCurrency.sar,
        settings: settings,
        coupon: coupon,
      );
      expect(est.couponError, isNull);
      expect(est.discountSar, 60.0);
      final sumAlloc = est.itemDiscounts.values.fold<double>(0, (s, v) => s + v);
      expect((sumAlloc * 100).round(), 6000);
    });
  });

  group('شروط واستثناءات وحدود الكوبونات', () {
    test('الحد الأدنى يُحسب على القطع المشمولة فقط وليس السلة مع الفلاش', () {
      final lines = [
        _line(goodsId: '301', title: 'عرض فلاش تيشيرت', priceSar: 150, isFlashOrExcluded: true),
        _line(goodsId: '302', title: 'تنورة كلاسيك', priceSar: 80),
      ];
      const coupon = Coupon(
        code: 'MIN120',
        type: 'percent',
        value: 15,
        minOrderSar: 120,
        excludeDiscountedItems: true,
      );
      final est = pricing.estimate(
        lines: lines,
        currency: AppCurrency.sar,
        settings: settings,
        coupon: coupon,
      );
      expect(est.discountSar, 0);
      expect(est.excludedItemsCount, 1);
      expect(est.eligibleSubtotalSar, 80.0);
      expect(est.couponError, contains('ينقص 40.00 ر.س'));
    });

    test('احترام maxUses و maxUsesPerUser و maxItems و maxQtyPerSku', () {
      final lines = [
        _line(goodsId: '401', title: 'قميص', priceSar: 100, qty: 2),
      ];
      const exhausted = Coupon(code: 'C1', type: 'percent', value: 10, maxUses: 5, usedCount: 5);
      expect(
        pricing.estimate(lines: lines, currency: AppCurrency.sar, settings: settings, coupon: exhausted).couponError,
        isNotNull,
      );

      const perUser = Coupon(code: 'C2', type: 'percent', value: 10, maxUsesPerUser: 1);
      expect(
        pricing.estimate(lines: lines, currency: AppCurrency.sar, settings: settings, coupon: perUser, userUsedCount: 1).couponError,
        isNotNull,
      );

      const qtyCap = Coupon(code: 'C3', type: 'percent', value: 10, maxQtyPerSku: 1);
      expect(
        pricing.estimate(lines: lines, currency: AppCurrency.sar, settings: settings, coupon: qtyCap).couponError,
        isNotNull,
      );
    });
  });

  group('صافي خصم القطعة الناقصة (Pro-Rata Net Refund)', () {
    test('رد قطعة ناقصة بالاعتماد على خريطة itemDiscounts المحفوظة للطلب', () {
      final order = Order(
        id: 'o1',
        orderNo: 'YS-1001',
        userId: 'u1',
        currency: AppCurrency.north,
        exchangeRate: 140,
        items: [
          OrderItem(
            sku: 'SH-501',
            variantKey: '501|أسود|M',
            goodsId: '501',
            title: 'فستان طويل',
            imageUrl: '',
            qty: 2,
            unitPriceSar: 100,
          ),
          OrderItem(
            sku: 'SH-502',
            variantKey: '502|أبيض|L',
            goodsId: '502',
            title: 'حقيبة فلاش',
            imageUrl: '',
            qty: 1,
            unitPriceSar: 50,
            isFlashOrExcluded: true,
          ),
        ],
        subtotalSar: 250,
        eligibleSubtotalSar: 200,
        itemDiscounts: {'501|أسود|M': 40.0},
        shippingFeeSar: 0,
        deliveryFeeSar: 10,
        discountSar: 40,
        totalSar: 220,
        totalLocal: 30800,
        address: Address(id: 'a1', city: 'تعز', district: 'صالة', line: 'الشارع', phone: '770000000', receiverName: 'أحمد'),
        status: OrderStatus.processing,
        timeline: [],
        createdAt: DateTime(2026, 1, 1),
        updatedAt: DateTime(2026, 1, 1),
      );

      // فقدان قطعة واحدة من qty=2 سعرها 100 وخصم السطر 40 -> نصيب القطعة الواحدة = 20 -> الصافي 80
      final onePiece = PricingService.computeNetMissingRefund(
        order: order,
        unitPriceSar: 100,
        missingQty: 1,
        productCode: 'SH-501',
        itemIndex: 0,
      );
      expect(onePiece.exactItemMatch, isTrue);
      expect(onePiece.grossSar, 100.0);
      expect(onePiece.discountShareSar, 20.0);
      expect(onePiece.netRefundSar, 80.0);

      // قطعة مستثناة من الكوبون (فلاش) تُرد بالكامل 50 ر.س دون خصم
      final flashPiece = PricingService.computeNetMissingRefund(
        order: order,
        unitPriceSar: 50,
        missingQty: 1,
        productCode: 'SH-502',
        itemIndex: 1,
      );
      expect(flashPiece.discountShareSar, 0.0);
      expect(flashPiece.netRefundSar, 50.0);
    });

    test('حساب الصافي التناسبي عند عدم توفر خريطة itemDiscounts', () {
      final legacyOrder = Order(
        id: 'o2',
        orderNo: 'YS-1002',
        userId: 'u1',
        currency: AppCurrency.sar,
        exchangeRate: 1,
        items: [
          OrderItem(sku: 'A1', goodsId: '900', title: 'طقم', imageUrl: '', qty: 1, unitPriceSar: 100),
        ],
        subtotalSar: 200,
        eligibleSubtotalSar: 200,
        shippingFeeSar: 0,
        deliveryFeeSar: 0,
        discountSar: 30, // 15%
        totalSar: 170,
        totalLocal: 170,
        address: Address(id: 'a1', city: 'تعز', district: 'صالة', line: 'الشارع', phone: '770000000', receiverName: 'أحمد'),
        status: OrderStatus.processing,
        timeline: [],
        createdAt: DateTime(2026, 1, 1),
        updatedAt: DateTime(2026, 1, 1),
      );
      final res = PricingService.computeNetMissingRefund(
        order: legacyOrder,
        unitPriceSar: 100,
        missingQty: 1,
        productCode: 'A1',
      );
      expect(res.discountShareSar, 15.0);
      expect(res.netRefundSar, 85.0);
    });
  });

  group('Offline Sorting Cache & Audit Serialization', () {
    test('حفظ واسترجاع الشحنات وسجلات الفرز وسجل التدقيق بدون إنترنت', () {
      final ship = SheinShipment(
        id: 'sh_off_1',
        customerLabel: 'فراس',
        sheinOrderNo: 'GSH123456',
        trackingNo: 'IMILE998877',
        couponCode: 'VIP20',
        linkedItems: [
          ShipmentItemLink(
            orderId: 'o_off_1',
            orderNo: 'YS-500',
            customerName: 'فراس',
            itemIndex: 0,
            title: 'جاكيت جينز',
            goodsId: '8877665',
            sku: 'sk2601ABC7788',
            qty: 1,
            unitPriceSar: 75,
            imageUrl: 'https://img.example.com/1.jpg',
          ),
        ],
        createdAt: DateTime(2026, 5, 1, 10, 0),
        updatedAt: DateTime(2026, 5, 1, 12, 0),
      );
      final encodedShips = OfflineSortingCache.encodeShipments([ship]);
      final decodedShips = OfflineSortingCache.decodeShipments(encodedShips);
      expect(decodedShips, hasLength(1));
      expect(decodedShips.first.trackingNo, 'IMILE998877');

      final scanMatches = ProductScanResolver.resolve('8877665', decodedShips);
      expect(scanMatches, hasLength(1));
      expect(scanMatches.first.item.title, 'جاكيت جينز');

      final rec = SortingRecord(
        id: 'rec_1',
        shipmentId: 'sh_off_1',
        orderId: 'o_off_1',
        orderNo: 'YS-500',
        customerName: 'فراس',
        productCode: 'sk2601ABC7788',
        skuLast4: '7788',
        description: 'جاكيت جينز',
        imageUrl: 'https://img.example.com/1.jpg',
        sorterName: 'أحمد المفرز',
        sorterUid: 'uid_sorter_1',
        scanMethod: 'camera_barcode',
        scannedBarcode: '8877665',
        auditLogId: 'audit_999',
        offlineQueued: true,
        sortedAt: DateTime(2026, 5, 1, 14, 30),
        createdAt: DateTime(2026, 5, 1, 14, 30),
        updatedAt: DateTime(2026, 5, 1, 14, 30),
      );
      final encodedRecs = OfflineSortingCache.encodeSortingRecords([rec]);
      final decodedRecs = OfflineSortingCache.decodeSortingRecords(encodedRecs);
      expect(decodedRecs, hasLength(1));
      expect(decodedRecs.first.auditLogId, 'audit_999');
      expect(decodedRecs.first.scanMethod, 'camera_barcode');
      expect(decodedRecs.first.scannedBarcode, '8877665');
      expect(decodedRecs.first.offlineQueued, isTrue);
      expect(decodedRecs.first.sortedAt?.hour, 14);
    });
  });

  group('KSA-to-HQ Trip Cost Allocation & Courier Cash Net Calculator', () {
    test('allocates trip cost by pieces conserving exact halalas', () {
      final alloc = PricingService.allocateKsaTripCosts(
        totalCostSar: 100.0,
        shipments: const [
          KsaShipmentWeight(id: 'sh_1', pieces: 1),
          KsaShipmentWeight(id: 'sh_2', pieces: 2),
          KsaShipmentWeight(id: 'sh_3', pieces: 3),
        ],
        mode: 'by_pieces',
      );
      expect(alloc.totalPieces, 6);
      final sum = alloc.costByShipmentIdSar.values
          .fold<double>(0, (a, b) => a + b);
      expect((sum * 100).round(), 10000);
      expect(alloc.costByShipmentIdSar['sh_1'], closeTo(16.67, 0.01));
      expect(alloc.costByShipmentIdSar['sh_2'], closeTo(33.33, 0.01));
      expect(alloc.costByShipmentIdSar['sh_3'], closeTo(50.00, 0.01));
      expect(alloc.costPerPieceSar, closeTo(16.67, 0.01));
    });

    test('allocates trip cost equally across shipments conserving exact halalas', () {
      final alloc = PricingService.allocateKsaTripCosts(
        totalCostSar: 100.0,
        shipments: const [
          KsaShipmentWeight(id: 'a', pieces: 5),
          KsaShipmentWeight(id: 'b', pieces: 1),
          KsaShipmentWeight(id: 'c', pieces: 4),
        ],
        mode: 'equal',
      );
      final sum = alloc.costByShipmentIdSar.values
          .fold<double>(0, (a, b) => a + b);
      expect((sum * 100).round(), 10000);
      expect(alloc.costByShipmentIdSar['a'], closeTo(33.34, 0.01));
      expect(alloc.costByShipmentIdSar['b'], closeTo(33.33, 0.01));
      expect(alloc.costByShipmentIdSar['c'], closeTo(33.33, 0.01));
    });

    test('computes courier cash net after fixed or percentage commission and clamps bounds', () {
      final fixed = PricingService.computeCourierCashNet(
        collectedAmount: 15000,
        commissionAmount: 1500,
      );
      expect(fixed.grossCollected, 15000);
      expect(fixed.commissionAmount, 1500);
      expect(fixed.netHandoverAmount, 13500);

      final pct = PricingService.computeCourierCashNet(
        collectedAmount: 10000,
        commissionRate: 5,
      );
      expect(pct.commissionAmount, 500);
      expect(pct.netHandoverAmount, 9500);

      final clamped = PricingService.computeCourierCashNet(
        collectedAmount: 800,
        commissionAmount: 1200,
      );
      expect(clamped.commissionAmount, 800);
      expect(clamped.netHandoverAmount, 0);
    });

    test('serializes DeliveryCollectionRecord commission & SheinShipment KSA trip fields cleanly', () {
      final rec = DeliveryCollectionRecord(
        id: 'dc_1',
        orderId: 'o_1',
        orderNo: 'YS-901',
        courierName: 'فراس',
        method: 'cash',
        collectedAmount: 25000,
        courierCommissionAmount: 1200,
        courierCommissionRate: 0,
        netHandoverAmount: 23800,
        deliveredAt: DateTime(2026, 6, 1),
      );
      final decoded = DeliveryCollectionRecord.fromDoc('dc_1', rec.toMap());
      expect(decoded.courierCommissionAmount, 1200);
      expect(decoded.effectiveNetHandover, 23800);

      final ship = SheinShipment(
        id: 'sh_ksa',
        customerLabel: 'دفعة 1',
        sectionPieces: 10,
        ksaTripId: 'trip_1',
        ksaCarrierName: 'مكتب الصقر',
        ksaCarrierPhone: '0501234567',
        ksaShippingCostSar: 45.0,
        ksaCostPerPieceSar: 4.5,
        ksaShippingStatus: 'in_transit_to_yemen',
        createdAt: DateTime(2026, 6, 1),
        updatedAt: DateTime(2026, 6, 1),
      );
      final decodedShip = SheinShipment.fromDoc('sh_ksa', ship.toMap());
      expect(decodedShip.ksaTripId, 'trip_1');
      expect(decodedShip.ksaShippingCostSar, 45.0);
      expect(decodedShip.ksaStatusBadgeAr, '🚚 في الطريق إلى اليمن');
    });
  });
}
