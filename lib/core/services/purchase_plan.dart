import 'dart:math' as math;

import '../models/manager_ops.dart';
import 'division_planner.dart';

/// خطوة شراء واحدة: قسم واحد، كوبون واحد، يُشترى في جلسة واحدة على شي إن.
class PurchaseStep {
  PurchaseStep({
    required this.index,
    required this.coupon,
    required this.items,
    required this.subtotalSar,
    required this.discountSar,
    required this.gapToMinSar,
    required this.fallbackCoupon,
    required this.reason,
  });

  /// ترتيب التنفيذ، يبدأ من 1.
  final int index;
  final SheinCouponEntry coupon;
  final List<ShipmentItemLink> items;
  final double subtotalSar;
  final double discountSar;

  /// كم ينقص للوصول إلى الحد الأدنى، صفر إذا تحقق.
  final double gapToMinSar;

  /// كوبون بديل جاهز إن رفضت شي إن الكوبون الأساسي.
  final SheinCouponEntry? fallbackCoupon;

  /// سبب ترتيب هذه الخطوة، ليقرأه الموظف لا ليُخمّنه.
  final String reason;

  int get pieces => items.fold<int>(0, (int s, ShipmentItemLink it) => s + it.qty);

  double get paySar => math.max(0, subtotalSar - discountSar);

  bool get ready => gapToMinSar <= 0.01;

  String get couponCode =>
      coupon.couponCode.isNotEmpty ? coupon.couponCode : coupon.discountLabel;
}

/// خطة شراء كاملة قابلة للتنفيذ والتسليم لفريق المشتريات.
class PurchasePlan {
  PurchasePlan({
    required this.steps,
    required this.unassigned,
    required this.totalPaySar,
    required this.totalDiscountSar,
    required this.baselineDiscountSar,
    required this.trace,
  });

  final List<PurchaseStep> steps;
  final List<ShipmentItemLink> unassigned;
  final double totalPaySar;
  final double totalDiscountSar;
  final double baselineDiscountSar;
  final List<String> trace;

  double get gainOverSingleCouponSar => totalDiscountSar - baselineDiscountSar;

  /// هل الخطة أفضل من استخدام كوبون واحد على كل السلة؟
  bool get worthSplitting => gainOverSingleCouponSar > 0.5;

  /// خطوات لا يمكن تنفيذها الآن لأنها تحت الحد الأدنى.
  List<PurchaseStep> get blockedSteps =>
      steps.where((PurchaseStep s) => !s.ready).toList();

  /// يبني خطة الشراء من مخرج محرك التقسيم، ويرتب التنفيذ بذكاء:
  /// العاجل أولًا، ثم الأعلى توفيرًا، ثم الأقرب انتهاءً.
  factory PurchasePlan.from(
    DivisionPlan plan, {
    List<SheinCouponEntry> allCoupons = const <SheinCouponEntry>[],
  }) {
    final List<PlannedDivision> sorted = plan.divisions
        .where((PlannedDivision d) => d.items.isNotEmpty)
        .toList()
      ..sort((PlannedDivision a, PlannedDivision b) {
        final bool aUrgent = a.items.any((ShipmentItemLink it) => it.isUrgentPriority);
        final bool bUrgent = b.items.any((ShipmentItemLink it) => it.isUrgentPriority);
        if (aUrgent != bUrgent) return aUrgent ? -1 : 1;
        final int bySaving = b.discountSar.compareTo(a.discountSar);
        if (bySaving != 0) return bySaving;
        return b.ratePercent.compareTo(a.ratePercent);
      });

    final List<PurchaseStep> steps = <PurchaseStep>[];
    int index = 1;
    for (final PlannedDivision d in sorted) {
      final double gap = math.max(0, d.coupon.minSpendSar - d.subtotalSar);
      steps.add(
        PurchaseStep(
          index: index++,
          coupon: d.coupon,
          items: d.items,
          subtotalSar: d.subtotalSar,
          discountSar: d.discountSar,
          gapToMinSar: gap,
          fallbackCoupon: _fallbackFor(d, allCoupons),
          reason: _reasonFor(d, gap),
        ),
      );
    }

    final double pay = steps.fold<double>(0, (double s, PurchaseStep st) => s + st.paySar);
    return PurchasePlan(
      steps: steps,
      unassigned: plan.unassigned,
      totalPaySar: pay,
      totalDiscountSar: plan.totalDiscountSar,
      baselineDiscountSar: plan.baselineDiscountSar,
      trace: plan.trace,
    );
  }

  /// كوبون بديل: أقرب كوبون آخر يقبل كل قطع القسم ويحقق حدّه الأدنى.
  static SheinCouponEntry? _fallbackFor(
    PlannedDivision d,
    List<SheinCouponEntry> all,
  ) {
    SheinCouponEntry? best;
    double bestValue = -1;
    for (final SheinCouponEntry c in all) {
      if (c.id == d.coupon.id || c.isShippingCoupon || !c.active) continue;
      final bool coversAll = d.items.every(
        (ShipmentItemLink it) => c.evaluateItemEligibility(it).eligible,
      );
      if (!coversAll) continue;
      final double value = c.evaluateFor(d.subtotalSar).netSavingsSar;
      if (value > bestValue) {
        bestValue = value;
        best = c;
      }
    }
    return bestValue > 0 ? best : null;
  }

  static String _reasonFor(PlannedDivision d, double gap) {
    if (gap > 0.01) {
      return 'ناقص ${gap.toStringAsFixed(2)} ر.س عن الحد الأدنى';
    }
    if (d.coupon.maxDiscountSar > 0 &&
        d.discountSar + 0.01 >= d.coupon.maxDiscountSar) {
      return 'وصل سقف الخصم، الزيادة هنا بلا فائدة';
    }
    return 'أعلى توفير متاح لهذه القطع';
  }

  /// نص جاهز للنسخ إلى واتساب فريق المشتريات.
  String toWhatsAppText({String header = 'خطة الشراء من SHEIN'}) {
    final StringBuffer b = StringBuffer();
    b.writeln('🛒 $header');
    b.writeln('الإجمالي بعد الخصم: ${_m(totalPaySar)} ر.س'
        ' | التوفير: ${_m(totalDiscountSar)} ر.س');
    if (worthSplitting) {
      b.writeln('التقسيم يزيد ${_m(gainOverSingleCouponSar)} ر.س عن كوبون واحد.');
    }
    b.writeln('');
    for (final PurchaseStep s in steps) {
      b.writeln('الخطوة ${s.index}: كوبون ${s.couponCode}');
      b.writeln('  الحساب: ${s.coupon.accountCode.isEmpty ? 'غير محدد' : s.coupon.accountCode}');
      b.writeln('  القطع: ${s.pieces} | قبل: ${_m(s.subtotalSar)} | '
          'خصم: ${_m(s.discountSar)} | دفع: ${_m(s.paySar)}');
      if (!s.ready) {
        b.writeln('  ⚠️ ناقص ${_m(s.gapToMinSar)} ر.س، لا تُشترَ الآن');
      }
      if (s.fallbackCoupon != null) {
        b.writeln('  بديل إن رُفض: ${s.fallbackCoupon!.couponCode}');
      }
      b.writeln('  السبب: ${s.reason}');
      b.writeln('');
    }
    if (unassigned.isNotEmpty) {
      b.writeln('قطع خارج الخطة: ${unassigned.length}'
          ' (${unassigned.map((ShipmentItemLink e) => e.orderNo).toSet().join('، ')})');
    }
    b.writeln('قاعدة التوقف: تغيّر سعر قطعة أكثر من 0.5 ر.س أو 2% يوقف الخطوة.');
    return b.toString();
  }

  static String _m(double v) => v.toStringAsFixed(2);
}
