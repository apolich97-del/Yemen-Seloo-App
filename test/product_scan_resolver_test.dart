import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/models/manager_ops.dart';
import 'package:yemen_seloo/core/services/product_scan_resolver.dart';

ShipmentItemLink link({
  required int index,
  String goodsId = '',
  String sku = '',
  String title = 'قطعة',
  String orderNo = 'YS-1',
}) =>
    ShipmentItemLink(
      orderId: 'o1',
      orderNo: orderNo,
      customerName: 'عبدالله',
      itemIndex: index,
      title: title,
      goodsId: goodsId,
      sku: sku,
      qty: 1,
      unitPriceSar: 40,
    );

SheinShipment shipment({
  String id = 's1',
  String customerLabel = 'عبدالله',
  String couponLabel = 'EA4400',
  String trackingNo = 'IMILE123456',
  List<ShipmentItemLink> items = const <ShipmentItemLink>[],
}) =>
    SheinShipment(
      id: id,
      customerLabel: customerLabel,
      couponLabel: couponLabel,
      trackingNo: trackingNo,
      linkedItems: items,
      createdAt: DateTime(2026, 1, 1),
      updatedAt: DateTime(2026, 1, 1),
    );

void main() {
  final SheinShipment s1 = shipment(items: <ShipmentItemLink>[
    link(index: 0, goodsId: '4455667', sku: 'sk2509ABC123', title: 'قطعة أ'),
    link(index: 1, goodsId: '7788991', sku: 'sk2510XYZ456', title: 'قطعة ب'),
  ]);

  group('ProductScanResolver — أولوية المطابقة', () {
    test('معرّف شي إن يتقدّم على غيره', () {
      final List<ProductScanMatch> m =
          ProductScanResolver.resolve('4455667', <SheinShipment>[s1]);

      expect(m, hasLength(1));
      expect(m.first.matchedByAr, 'معرّف شي إن');
      expect(m.first.item.goodsId, '4455667');
      expect(m.first.customerLabel, 'عبدالله');
      expect(m.first.couponLabel, 'EA4400');
    });

    test('رمز القطعة الكامل', () {
      final List<ProductScanMatch> m =
          ProductScanResolver.resolve('sk2510XYZ456', <SheinShipment>[s1]);

      expect(m, hasLength(1));
      expect(m.first.matchedByAr, 'رمز القطعة');
      expect(m.first.item.title, 'قطعة ب');
    });

    test('آخر أربعة أرقام تطابق لكن بدرجة أدنى', () {
      final List<ProductScanMatch> m =
          ProductScanResolver.resolve('C123', <SheinShipment>[s1]);

      expect(m, hasLength(1));
      expect(m.first.matchedByAr, 'آخر أربعة من الرمز');
      expect(m.first.item.goodsId, '4455667');
    });

    test('الأرقام العربية تُطبَّع', () {
      expect(ProductScanResolver.normalize('٤٤٥٥٦٦٧'), '4455667');
      final List<ProductScanMatch> m =
          ProductScanResolver.resolve('٤٤٥٥٦٦٧', <SheinShipment>[s1]);
      expect(m, hasLength(1));
    });
  });

  group('ProductScanResolver — حالات الحماية', () {
    test('كود لا يخص أي قطعة', () {
      expect(ProductScanResolver.resolve('ZZZ999', <SheinShipment>[s1]), isEmpty);
      expect(ProductScanResolver.resolveSingle('ZZZ999', <SheinShipment>[s1]),
          isNull);
      expect(ProductScanResolver.resolve('', <SheinShipment>[s1]), isEmpty);
    });

    test('تعدد النتائج عند تشابه آخر أربعة', () {
      final SheinShipment s2 = shipment(id: 's2', items: <ShipmentItemLink>[
        link(index: 0, goodsId: '1111111', sku: 'sk2509ZZZ1234', title: 'قطعة ج'),
      ]);
      final SheinShipment s3 = shipment(id: 's3', items: <ShipmentItemLink>[
        link(index: 0, goodsId: '2222222', sku: 'sk2510YYY1234', title: 'قطعة د'),
      ]);

      final List<ProductScanMatch> many =
          ProductScanResolver.resolve('1234', <SheinShipment>[s2, s3]);

      expect(many.length, greaterThanOrEqualTo(2));
      expect(ProductScanResolver.resolveSingle('1234', <SheinShipment>[s2, s3]),
          isNull);
    });

    test('resolveSingle يعيد القطعة عند تطابق واحد فقط', () {
      final ProductScanMatch? one =
          ProductScanResolver.resolveSingle('4455667', <SheinShipment>[s1]);

      expect(one, isNotNull);
      expect(one!.item.itemIndex, 0);
      expect(one.shipment.id, 's1');
    });

    test('حماية الفرز المزدوج: القطعة نفسها لا تعطي مطابقتين', () {
      final List<ProductScanMatch> m =
          ProductScanResolver.resolve('4455667', <SheinShipment>[s1, s1]);

      expect(m.map((ProductScanMatch e) => '${e.shipment.id}|${e.item.itemIndex}'),
          hasLength(2));
      expect(ProductScanResolver.resolveSingle('4455667', <SheinShipment>[s1]),
          isNotNull);
    });
  });
}
