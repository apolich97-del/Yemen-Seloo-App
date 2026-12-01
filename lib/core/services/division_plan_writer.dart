import 'dart:math' as math;

import '../models/manager_ops.dart';
import '../models/order.dart';
import 'division_planner.dart';
import 'manager_ops_service.dart';

/// ملاحظة واحدة على خطة قبل حفظها: حاجز يمنع الحفظ، أو تحذير يُعرض فقط.
class DivisionWriteIssue {
  const DivisionWriteIssue({
    required this.divisionLabel,
    required this.messageAr,
    this.blocking = false,
  });

  final String divisionLabel;
  final String messageAr;
  final bool blocking;

  @override
  String toString() => '${blocking ? "⛔" : "⚠️"} $divisionLabel: $messageAr';
}

/// نتيجة كتابة الخطة في Firestore.
class DivisionPlanWriteResult {
  const DivisionPlanWriteResult({
    required this.shipmentIds,
    required this.issues,
    required this.pieces,
    required this.totalBeforeSar,
    required this.totalAfterSar,
  });

  final List<String> shipmentIds;
  final List<DivisionWriteIssue> issues;
  final int pieces;
  final double totalBeforeSar;
  final double totalAfterSar;

  bool get hasBlocking =>
      issues.any((DivisionWriteIssue i) => i.blocking);

  double get totalSavedSar =>
      math.max(0, totalBeforeSar - totalAfterSar);

  int get writtenCount => shipmentIds.length;

  static DivisionPlanWriteResult blocked(List<DivisionWriteIssue> issues) =>
      DivisionPlanWriteResult(
        shipmentIds: const <String>[],
        issues: issues,
        pieces: 0,
        totalBeforeSar: 0,
        totalAfterSar: 0,
      );
}

/// جسر بين خطة محرك التقسيم وبين الأقسام المحفوظة في غرفة المشتريات.
///
/// لا يقرر شيئاً بنفسه: يأخذ توزيع [DivisionPlanner] كما هو، يتحقق منه،
/// ثم يحفظ كل قسم كشحنة في مرحلة division_prep مع كوبونه وحسابه وقطعه.
class DivisionPlanWriter {
  DivisionPlanWriter({required this.ops});

  final ManagerOpsService ops;

  /// الرموز المتاحة للأقسام بالترتيب. الخطة التي تتجاوزها تُرفض بدل
  /// أن تُحفظ أقسامًا برموز مكررة يصعب تمييزها.
  static const List<DivisionSymbol> symbols = <DivisionSymbol>[
    DivisionSymbol.partA,
    DivisionSymbol.partB,
    DivisionSymbol.partC,
    DivisionSymbol.partD,
    DivisionSymbol.partE,
  ];

  static String _keyOf(ShipmentItemLink it) =>
      '${it.orderId}|${it.itemIndex}|${it.goodsId}|${it.title}';

  static String _labelOf(PlannedDivision d, int index) =>
      'قسم ${index + 1} (${d.coupon.discountLabel})';

  /// يفحص الخطة قبل أي كتابة. لا يعدّل شيئاً.
  List<DivisionWriteIssue> validate(DivisionPlan plan) {
    final List<DivisionWriteIssue> issues = <DivisionWriteIssue>[];

    if (plan.divisions.isEmpty) {
      issues.add(const DivisionWriteIssue(
        divisionLabel: 'الخطة',
        messageAr: 'لا يوجد أي قسم قابل للحفظ',
        blocking: true,
      ));
      return issues;
    }

    if (plan.divisions.length > symbols.length) {
      issues.add(DivisionWriteIssue(
        divisionLabel: 'الخطة',
        messageAr:
            'الخطة تحتاج ${plan.divisions.length} أقسام والمتاح ${symbols.length} رموز فقط',
        blocking: true,
      ));
    }

    final Set<String> seen = <String>{};
    for (int i = 0; i < plan.divisions.length; i++) {
      final PlannedDivision d = plan.divisions[i];
      final String label = _labelOf(d, i);

      if (d.items.isEmpty) {
        issues.add(DivisionWriteIssue(
          divisionLabel: label,
          messageAr: 'قسم بلا قطع',
          blocking: true,
        ));
        continue;
      }

      if (d.subtotalSar + 0.5 < d.coupon.minSpendSar) {
        issues.add(DivisionWriteIssue(
          divisionLabel: label,
          messageAr:
              'مجموع القسم ${d.subtotalSar.toStringAsFixed(2)} ر.س أقل من الحد الأدنى '
              '${d.coupon.minSpendSar.toStringAsFixed(2)} ر.س',
          blocking: true,
        ));
      }

      if (d.discountSar <= 0.009) {
        issues.add(DivisionWriteIssue(
          divisionLabel: label,
          messageAr: 'لا يوفّر شيئاً على قطعه، فالأولى دمجه في قسم آخر',
          blocking: false,
        ));
      }

      for (final ShipmentItemLink it in d.items) {
        final String k = _keyOf(it);
        if (!seen.add(k)) {
          issues.add(DivisionWriteIssue(
            divisionLabel: label,
            messageAr: 'القطعة «${it.title}» مكررة في أكثر من قسم',
            blocking: true,
          ));
        }
        if (it.qty <= 0) {
          issues.add(DivisionWriteIssue(
            divisionLabel: label,
            messageAr: 'كمية غير صحيحة للقطعة «${it.title}»',
            blocking: true,
          ));
        }
      }
    }

    if (plan.unassigned.isNotEmpty) {
      final int pieces = plan.unassigned.fold<int>(
          0, (int s, ShipmentItemLink it) => s + math.max(1, it.qty));
      issues.add(DivisionWriteIssue(
        divisionLabel: 'قطع بلا كوبون',
        messageAr: '$pieces قطعة ستبقى خارج الأقسام',
        blocking: false,
      ));
    }

    return issues;
  }

  /// يحفظ الخطة كأقسام. يعيد النتيجة كاملة، ويمنع الكتابة عند وجود حاجز.
  Future<DivisionPlanWriteResult> write(
    DivisionPlan plan, {
    DateTime? now,
    bool urgent = false,
    bool syncOrders = true,
    bool dryRun = false,
  }) async {
    final List<DivisionWriteIssue> issues = validate(plan);
    if (issues.any((DivisionWriteIssue i) => i.blocking)) {
      return DivisionPlanWriteResult.blocked(issues);
    }
    if (dryRun) {
      return DivisionPlanWriteResult(
        shipmentIds: const <String>[],
        issues: issues,
        pieces: plan.divisions.fold<int>(0,
            (int s, PlannedDivision d) => s + d.pieces),
        totalBeforeSar: plan.divisions.fold<double>(
            0, (double s, PlannedDivision d) => s + d.subtotalSar),
        totalAfterSar: plan.divisions.fold<double>(
            0, (double s, PlannedDivision d) => s + d.finalSar),
      );
    }

    final DateTime ts = now ?? DateTime.now();
    final int totalPieces = plan.divisions.fold<int>(
        0, (int s, PlannedDivision d) => s + d.pieces);

    final List<String> ids = <String>[];
    for (int i = 0; i < plan.divisions.length; i++) {
      final PlannedDivision d = plan.divisions[i];
      final DivisionSymbol sym = symbols[i];

      final String customerLabel = d.items
          .map((ShipmentItemLink e) => e.customerName.trim())
          .where((String c) => c.isNotEmpty)
          .toSet()
          .join(' + ');

      final List<String> refs = d.items
          .map((ShipmentItemLink e) => e.orderNo.trim())
          .where((String r) => r.isNotEmpty)
          .toSet()
          .toList();

      final SheinShipment shipment = SheinShipment(
        id: '',
        divisionType: sym,
        customerLabel: customerLabel.isEmpty
            ? 'قسم ${sym.key} · ${d.coupon.discountLabel}'
            : customerLabel,
        sectionPieces: d.pieces,
        orderTotalPieces: totalPieces,
        repeatCount: i,
        couponId: d.coupon.id,
        couponCode: d.coupon.couponCode,
        couponLabel: d.coupon.discountLabel,
        afterCouponSar: d.finalSar,
        beforeDiscountSar: d.subtotalSar,
        couponSavingsSar: d.discountSar,
        accountCode: d.coupon.accountCode,
        divisionAccountCode: d.coupon.accountCode,
        uploadAccountCode: d.coupon.accountCode,
        yemenOrderRefs: refs,
        milestone: ShippingMilestone.preparing,
        statusStage: 'division_prep',
        linkedItems: d.items,
        isUrgentPriority: urgent,
        note: d.notes.isEmpty ? '' : d.notes.join(' · '),
        createdAt: ts,
        updatedAt: ts,
      );

      ids.add(await ops.saveShipment(shipment, syncOrders: syncOrders));
    }

    return DivisionPlanWriteResult(
      shipmentIds: ids,
      issues: issues,
      pieces: totalPieces,
      totalBeforeSar: plan.divisions.fold<double>(
          0, (double s, PlannedDivision d) => s + d.subtotalSar),
      totalAfterSar: plan.divisions.fold<double>(
          0, (double s, PlannedDivision d) => s + d.finalSar),
    );
  }

  /// يحفظ أقسام خطة المحرك الذكي (SmartDivisionPlanner) كما هي.
  /// يستخدم رمز كل قسم كما اختاره المحرك، فلا يعيد ترقيمها.
  Future<DivisionPlanWriteResult> writeSections(
    SmartPlanResult plan, {
    DateTime? now,
    bool syncOrders = true,
    bool dryRun = false,
  }) async {
    final List<PlannedSection> sections = plan.sections
        .where((PlannedSection s) => s.items.isNotEmpty)
        .toList();
    final List<DivisionWriteIssue> issues = <DivisionWriteIssue>[];

    if (sections.isEmpty) {
      issues.add(const DivisionWriteIssue(
        divisionLabel: 'الخطة',
        messageAr: 'لا يوجد أي قسم قابل للحفظ',
        blocking: true,
      ));
      return DivisionPlanWriteResult.blocked(issues);
    }

    final Set<String> seen = <String>{};
    for (final PlannedSection sec in sections) {
      for (final ShipmentItemLink it in sec.items) {
        final String k = _keyOf(it);
        if (!seen.add(k)) {
          issues.add(DivisionWriteIssue(
            divisionLabel: sec.title,
            messageAr: 'القطعة «${it.title}» مكررة في أكثر من قسم',
            blocking: true,
          ));
        }
      }
      if (sec.coupon == null) {
        issues.add(DivisionWriteIssue(
          divisionLabel: sec.title,
          messageAr: 'قسم بلا كوبون، لن يُحتسب له توفير',
          blocking: false,
        ));
      }
    }

    if (plan.unassignedItems.isNotEmpty) {
      issues.add(DivisionWriteIssue(
        divisionLabel: 'قطع بلا كوبون',
        messageAr:
            '${plan.unassignedItems.length} قطعة ستبقى خارج الأقسام',
        blocking: false,
      ));
    }

    if (issues.any((DivisionWriteIssue i) => i.blocking)) {
      return DivisionPlanWriteResult.blocked(issues);
    }

    final int totalPieces = sections.fold<int>(
        0, (int s, PlannedSection x) => s + x.piecesCount);
    final double beforeSar = sections.fold<double>(
        0, (double s, PlannedSection x) => s + x.subtotalSar);
    final double afterSar = sections.fold<double>(
        0, (double s, PlannedSection x) => s + x.afterCouponSar);

    if (dryRun) {
      return DivisionPlanWriteResult(
        shipmentIds: const <String>[],
        issues: issues,
        pieces: totalPieces,
        totalBeforeSar: beforeSar,
        totalAfterSar: afterSar,
      );
    }

    final DateTime ts = now ?? DateTime.now();
    final List<String> ids = <String>[];
    for (int i = 0; i < sections.length; i++) {
      final PlannedSection sec = sections[i];
      final SheinCouponEntry? coupon = sec.coupon;

      final String customerLabel = sec.items
          .map((ShipmentItemLink e) => e.customerName.trim())
          .where((String c) => c.isNotEmpty)
          .toSet()
          .join(' + ');

      final List<String> refs = sec.items
          .map((ShipmentItemLink e) => e.orderNo.trim())
          .where((String r) => r.isNotEmpty)
          .toSet()
          .toList();

      final SheinShipment shipment = SheinShipment(
        id: '',
        divisionType: sec.symbol,
        customerLabel: customerLabel.isEmpty ? sec.title : customerLabel,
        sectionPieces: sec.piecesCount,
        orderTotalPieces: totalPieces,
        repeatCount: i,
        couponId: coupon?.id ?? '',
        couponCode: coupon?.couponCode ?? '',
        couponLabel: coupon?.discountLabel ?? sec.title,
        afterCouponSar: sec.afterCouponSar,
        beforeDiscountSar: sec.subtotalSar,
        couponSavingsSar: sec.estimatedSavingsSar,
        accountCode: coupon?.accountCode ?? '',
        divisionAccountCode: coupon?.accountCode ?? '',
        uploadAccountCode: coupon?.accountCode ?? '',
        yemenOrderRefs: refs,
        milestone: ShippingMilestone.preparing,
        statusStage: 'division_prep',
        linkedItems: sec.items,
        isUrgentPriority: sec.isUrgentPriority,
        note: sec.reasonAr,
        createdAt: ts,
        updatedAt: ts,
      );

      ids.add(await ops.saveShipment(shipment, syncOrders: syncOrders));
    }

    return DivisionPlanWriteResult(
      shipmentIds: ids,
      issues: issues,
      pieces: totalPieces,
      totalBeforeSar: beforeSar,
      totalAfterSar: afterSar,
    );
  }
}
