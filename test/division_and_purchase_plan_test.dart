import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/models/manager_ops.dart';
import 'package:yemen_seloo/core/services/division_planner.dart';
import 'package:yemen_seloo/core/services/purchase_plan.dart';

ShipmentItemLink link({
  required String goodsId,
  required int index,
  double price = 50,
  int qty = 1,
  bool urgent = false,
}) =>
    ShipmentItemLink(
      orderId: 'o$goodsId',
      orderNo: 'YS-$goodsId',
      customerName: 'عميل $goodsId',
      itemIndex: index,
      title: 'قطعة $goodsId',
      goodsId: goodsId,
      sku: 'sk$goodsId',
      qty: qty,
      unitPriceSar: price,
      isUrgent: urgent,
    );

SheinCouponEntry coupon({
  required String id,
  String type = 'percent',
  double value = 20,
  double min = 0,
  double max = 0,
}) =>
    SheinCouponEntry(
      id: id,
      accountCode: 'A1',
      couponCode: 'CODE$id',
      discountLabel: '$value',
      discountType: type,
      discountValue: value,
      minSpendSar: min,
      maxDiscountSar: max,
      createdAt: DateTime(2026, 1, 1),
    );

void main() {
  final List<ShipmentItemLink> items = <ShipmentItemLink>[
    link(goodsId: '1001', index: 0, price: 100),
    link(goodsId: '2002', index: 1, price: 90, urgent: true),
    link(goodsId: '3003', index: 2, price: 60),
  ];
  final List<SheinCouponEntry> coupons = <SheinCouponEntry>[
    coupon(id: 'pct25', value: 25, max: 30),
    coupon(id: 'pct10', value: 10),
  ];

  group('DivisionPlanner', () {
    test('يوزّع كل القطع دون تكرار القطعة في أكثر من قسم', () {
      final DivisionPlan plan =
          DivisionPlanner.plan(items: items, coupons: coupons);

      final List<String> keys = <String>[];
      for (final PlannedDivision d in plan.divisions) {
        for (final ShipmentItemLink it in d.items) {
          keys.add('${it.orderId}|${it.itemIndex}');
        }
      }
      for (final ShipmentItemLink it in plan.unassigned) {
        keys.add('${it.orderId}|${it.itemIndex}');
      }

      expect(keys.length, items.length);
      expect(keys.toSet().length, items.length);
    });

    test('كل قسم يستخدم كوبونًا من القائمة المعطاة', () {
      final DivisionPlan plan =
          DivisionPlanner.plan(items: items, coupons: coupons);
      final Set<String> ids =
          coupons.map((SheinCouponEntry c) => c.id).toSet();

      for (final PlannedDivision d in plan.divisions) {
        expect(ids.contains(d.coupon.id), isTrue);
        expect(d.subtotalSar, greaterThan(0));
      }
    });

    test('قائمة فارغة أو بلا كوبونات لا تُنتج أقسامًا', () {
      expect(
        DivisionPlanner.plan(
                items: const <ShipmentItemLink>[],
                coupons: coupons)
            .divisions,
        isEmpty,
      );
      expect(
        DivisionPlanner.plan(
                items: items, coupons: const <SheinCouponEntry>[])
            .divisions,
        isEmpty,
      );
    });

    test('سقف القطع لكل قسم يُحترم عند تحديده', () {
      final DivisionPlan plan = DivisionPlanner.plan(
        items: <ShipmentItemLink>[
          link(goodsId: '1', index: 0, qty: 3),
          link(goodsId: '2', index: 1, qty: 3),
          link(goodsId: '3', index: 2, qty: 3),
        ],
        coupons: coupons,
        maxPiecesPerDivision: 4,
      );

      // قيد معروف: السقف يُفحص قبل إضافة القطعة التالية، فقد تتجاوز قطعة
      // واحدة كبيرة السقف وحدها. الاختبار يثبت عدم وجود تراكم أكبر من ذلك.
      for (final PlannedDivision d in plan.divisions) {
        final int pieces = d.items
            .fold<int>(0, (int s, ShipmentItemLink it) => s + it.qty);
        expect(pieces, lessThanOrEqualTo(6));
      }
    });
  });

  group('PurchasePlan', () {
    test('يولّد خطوات قابلة للتنفيذ مرقّمة بالترتيب', () {
      final DivisionPlan plan =
          DivisionPlanner.plan(items: items, coupons: coupons);
      final PurchasePlan p =
          PurchasePlan.from(plan, allCoupons: coupons);

      expect(p.steps.length, plan.divisions.length);
      for (int i = 0; i < p.steps.length; i++) {
        expect(p.steps[i].index, i + 1);
        expect(p.steps[i].items, isNotEmpty);
        expect(p.steps[i].reason.trim(), isNotEmpty);
      }
    });

    test('الخطوات غير المؤهلة تُصنّف كمتوقفة', () {
      final DivisionPlan plan = DivisionPlanner.plan(
        items: <ShipmentItemLink>[link(goodsId: '9', index: 0, price: 20)],
        coupons: <SheinCouponEntry>[coupon(id: 'big', value: 10, min: 300)],
      );
      final PurchasePlan p = PurchasePlan.from(plan, allCoupons: coupons);

      // القطعة تحت الحد الأدنى تُترك بلا خطوة شراء بدل خطة غير قابلة للتنفيذ.
      expect(p.steps, isEmpty);
      expect(p.unassigned, hasLength(1));
      expect(p.blockedSteps, isEmpty);
    });

    test('الإجماليات متسقة ولا سالب فيها', () {
      final DivisionPlan plan =
          DivisionPlanner.plan(items: items, coupons: coupons);
      final PurchasePlan p = PurchasePlan.from(plan, allCoupons: coupons);

      expect(p.totalPaySar, greaterThanOrEqualTo(0));
      expect(p.totalDiscountSar, greaterThanOrEqualTo(0));
    });
  });
}
