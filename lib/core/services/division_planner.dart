import 'dart:math' as math;

import '../models/manager_ops.dart';

/// قسم مخطط: كوبون واحد مع القطع التي وُزّعت عليه.
class PlannedDivision {
  PlannedDivision({
    required this.coupon,
    required this.items,
    required this.subtotalSar,
    required this.discountSar,
    required this.notes,
  });

  final SheinCouponEntry coupon;
  final List<ShipmentItemLink> items;
  final double subtotalSar;
  final double discountSar;

  /// أسباب القرار، تُعرض للموظف كي يفهم لماذا وُضعت القطعة هنا.
  final List<String> notes;

  double get finalSar => math.max(0, subtotalSar - discountSar);
  double get ratePercent => subtotalSar <= 0 ? 0 : (discountSar / subtotalSar) * 100;
  int get pieces => items.fold<int>(0, (int s, ShipmentItemLink it) => s + math.max(1, it.qty));
}

/// خطة توزيع القطع على الكوبونات والأقسام.
class DivisionPlan {
  DivisionPlan({
    required this.divisions,
    required this.unassigned,
    required this.totalDiscountSar,
    required this.baselineDiscountSar,
    required this.baselineLabel,
    required this.trace,
  });

  final List<PlannedDivision> divisions;

  /// قطع لم يدخلها أي كوبون (لا مؤهل أو لا قسم يقبلها).
  final List<ShipmentItemLink> unassigned;

  final double totalDiscountSar;

  /// أفضل نتيجة لو وُضعت السلة كلها على كوبون واحد، للمقارنة.
  final double baselineDiscountSar;
  final String baselineLabel;

  /// سجل مختصر لقرارات المحرك.
  final List<String> trace;

  double get gainOverBaselineSar => totalDiscountSar - baselineDiscountSar;
  bool get improvesOnBaseline => gainOverBaselineSar > 0.01;
  int get divisionCount => divisions.length;
}

/// محرك تقسيم ذكي: يوزّع القطع على الكوبونات لتعظيم مجموع التوفير.
///
/// الفكرة الأساسية: الكوبون ذو السقف لا يزيد توفيره بعد بلوغ السقف،
/// فإضافة قطعة إليه تصبح بلا فائدة. المحرك يملأ كل كوبون حتى هدفه فقط
/// (الحد الأدنى أو السقف، أيهما أبعد)، ويوجّه الباقي إلى الكوبون التالي.
class DivisionPlanner {
  DivisionPlanner._();

  static DivisionPlan plan({
    required List<ShipmentItemLink> items,
    required List<SheinCouponEntry> coupons,
    int maxPiecesPerDivision = 0,
    int maxSearchPasses = 2,
  }) {
    final List<String> trace = <String>[];
    final List<SheinCouponEntry> usable = coupons
        .where((SheinCouponEntry c) => c.active && !c.isShippingCoupon)
        .toList();

    if (items.isEmpty || usable.isEmpty) {
      return DivisionPlan(
        divisions: <PlannedDivision>[],
        unassigned: List<ShipmentItemLink>.of(items),
        totalDiscountSar: 0,
        baselineDiscountSar: 0,
        baselineLabel: '',
        trace: <String>['لا قطع أو لا كوبونات نشطة'],
      );
    }

    // 1) خط الأساس: أفضل كوبون واحد على السلة كلها.
    double baseline = 0;
    String baselineLabel = '';
    for (final SheinCouponEntry c in usable) {
      double sum = 0;
      for (final ShipmentItemLink it in items) {
        if (_eligible(c, it)) sum += it.lineTotalSar;
      }
      final double d = c.evaluateFor(sum).netSavingsSar;
      if (d > baseline) {
        baseline = d;
        baselineLabel = _label(c);
      }
    }

    final Map<String, List<ShipmentItemLink>> buckets = <String, List<ShipmentItemLink>>{
      for (final SheinCouponEntry c in usable) c.id: <ShipmentItemLink>[],
    };
    final Set<int> used = <int>{};

    // 2) الشحيح أولًا: قطعة يقبلها كوبون واحد فقط تُحجز له قبل أن يسرقها غيره.
    final List<List<SheinCouponEntry>> eligibleByIndex = <List<SheinCouponEntry>>[];
    for (int i = 0; i < items.length; i++) {
      eligibleByIndex.add(usable.where((SheinCouponEntry c) => _eligible(c, items[i])).toList());
    }
    int scarce = 0;
    for (int i = 0; i < items.length; i++) {
      final List<SheinCouponEntry> opts = eligibleByIndex[i];
      if (opts.length == 1) {
        buckets[opts.first.id]!.add(items[i]);
        used.add(i);
        scarce++;
      }
    }
    if (scarce > 0) trace.add('حُجزت $scarce قطعة لكوبون وحيد يقبلها');

    // 3) ملء الكوبونات بترتيب أعلى عائد نظري، وكل كوبون حتى هدفه فقط.
    final List<SheinCouponEntry> ordered = usable.toList()
      ..sort((SheinCouponEntry a, SheinCouponEntry b) => _rate(b).compareTo(_rate(a)));

    for (final SheinCouponEntry c in ordered) {
      final List<ShipmentItemLink> bucket = buckets[c.id]!;
      double sum = _sum(bucket);
      final double target = _target(c);
      final List<int> candidates = <int>[];
      for (int i = 0; i < items.length; i++) {
        if (used.contains(i)) continue;
        if (!_eligible(c, items[i])) continue;
        candidates.add(i);
      }
      // الأرخص أولًا: نبلغ الهدف بأقل عدد قطع، فتبقى القطع الغالية لكوبون آخر.
      candidates.sort((int x, int y) =>
          items[x].lineTotalSar.compareTo(items[y].lineTotalSar));

      for (final int i in candidates) {
        if (target.isFinite && sum >= target - 0.01) break;
        if (maxPiecesPerDivision > 0 &&
            _pieces(bucket) + math.max(1, items[i].qty) > maxPiecesPerDivision) {
          continue;
        }
        bucket.add(items[i]);
        used.add(i);
        sum += items[i].lineTotalSar;
      }
      if (bucket.isNotEmpty) {
        trace.add('${_label(c)}: ${bucket.length} قطعة بمجموع ${sum.toStringAsFixed(2)}');
      }
    }

    // 4) إصلاح: قسم لم يبلغ الحد الأدنى يُذاب أو يُدعَم بقطعة من قسم أضعف.
    for (final SheinCouponEntry c in ordered) {
      final List<ShipmentItemLink> bucket = buckets[c.id]!;
      if (bucket.isEmpty) continue;
      if (_sum(bucket) + 0.01 >= c.minSpendSar) continue;

      bool repaired = false;
      for (final SheinCouponEntry other in ordered.reversed) {
        if (other.id == c.id) continue;
        final List<ShipmentItemLink> donor = buckets[other.id]!;
        if (donor.isEmpty) continue;
        for (int k = donor.length - 1; k >= 0; k--) {
          final ShipmentItemLink cand = donor[k];
          if (!_eligible(c, cand)) continue;
          // لا نكسر الحد الأدنى للقسم المانح.
          if (_sum(donor) - cand.lineTotalSar + 0.01 < other.minSpendSar) continue;
          donor.removeAt(k);
          bucket.add(cand);
          repaired = true;
          trace.add('نُقلت قطعة من ${_label(other)} لدعم ${_label(c)} حتى الحد الأدنى');
          break;
        }
        if (repaired && _sum(bucket) + 0.01 >= c.minSpendSar) break;
      }

      if (_sum(bucket) + 0.01 < c.minSpendSar) {
        // لا فائدة من القسم: نُعيد قطعه إلى المجمع لتلتقطها كوبونات أخرى.
        for (final ShipmentItemLink it in bucket) {
          final int idx = items.indexOf(it);
          if (idx >= 0) used.remove(idx);
        }
        trace.add('أُذيب ${_label(c)}: لم يبلغ الحد الأدنى');
        bucket.clear();
      }
    }

    // 5) القطع العائمة: تُضاف إلى أفضل قسم يقبلها ما لم يتجاوز سقفه.
    for (int i = 0; i < items.length; i++) {
      if (used.contains(i)) continue;
      SheinCouponEntry? best;
      double bestGain = 0;
      for (final SheinCouponEntry c in ordered) {
        if (!_eligible(c, items[i])) continue;
        final List<ShipmentItemLink> bucket = buckets[c.id]!;
        final double before = bucket.isEmpty ? 0 : c.evaluateFor(_sum(bucket)).netSavingsSar;
        final double after = c.evaluateFor(_sum(bucket) + items[i].lineTotalSar).netSavingsSar;
        final double gain = after - before;
        if (gain > bestGain) {
          bestGain = gain;
          best = c;
        }
      }
      if (best != null) {
        buckets[best.id]!.add(items[i]);
        used.add(i);
      }
    }

    // 6) تحسين محلي: نقل قطعة بين قسمين إن زاد إجمالي التوفير.
    for (int pass = 0; pass < maxSearchPasses; pass++) {
      bool moved = false;
      for (int i = 0; i < items.length; i++) {
        if (!used.contains(i)) continue;
        final ShipmentItemLink it = items[i];
        final SheinCouponEntry? from = _ownerOf(buckets, usable, it);
        if (from == null) continue;
        final double before = _total(buckets, usable);
        for (final SheinCouponEntry to in ordered) {
          if (to.id == from.id) continue;
          if (!_eligible(to, it)) continue;
          buckets[from.id]!.remove(it);
          buckets[to.id]!.add(it);
          final double after = _total(buckets, usable);
          if (after > before + 0.01) {
            moved = true;
            trace.add('نُقلت قطعة من ${_label(from)} إلى ${_label(to)}: +${(after - before).toStringAsFixed(2)}');
            break;
          }
          buckets[to.id]!.remove(it);
          buckets[from.id]!.add(it);
        }
      }
      if (!moved) break;
    }

    // 7) بناء النتيجة.
    final List<PlannedDivision> divisions = <PlannedDivision>[];
    final List<ShipmentItemLink> unassigned = <ShipmentItemLink>[];
    double total = 0;

    for (final SheinCouponEntry c in ordered) {
      final List<ShipmentItemLink> bucket = buckets[c.id]!;
      if (bucket.isEmpty) continue;
      final double sum = _sum(bucket);
      final CouponEval ev = c.evaluateFor(sum);
      if (!ev.meetsMin) {
        unassigned.addAll(bucket);
        continue;
      }
      final List<String> notes = <String>[];
      if (c.maxDiscountSar > 0) {
        final double saturateAt = c.maxDiscountSar / math.max(0.0001, _rate(c));
        if (sum >= saturateAt) {
          notes.add('بلغ السقف عند ${saturateAt.toStringAsFixed(0)} ر.س، الزيادة بعده بلا خصم');
        }
      }
      if (c.minSpendSar > 0) {
        notes.add('الحد الأدنى ${c.minSpendSar.toStringAsFixed(0)} ر.س محقق');
      }
      divisions.add(PlannedDivision(
        coupon: c,
        items: bucket,
        subtotalSar: sum,
        discountSar: ev.netSavingsSar,
        notes: notes,
      ));
      total += ev.netSavingsSar;
    }

    for (int i = 0; i < items.length; i++) {
      if (!used.contains(i)) unassigned.add(items[i]);
    }

    divisions.sort((PlannedDivision a, PlannedDivision b) =>
        b.discountSar.compareTo(a.discountSar));

    return DivisionPlan(
      divisions: divisions,
      unassigned: unassigned,
      totalDiscountSar: total,
      baselineDiscountSar: baseline,
      baselineLabel: baselineLabel,
      trace: trace,
    );
  }

  // ---------- أدوات داخلية ----------

  static String _label(SheinCouponEntry c) =>
      c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel;

  static bool _eligible(SheinCouponEntry c, ShipmentItemLink it) =>
      c.evaluateItemEligibility(it).eligible;

  static double _sum(List<ShipmentItemLink> l) =>
      l.fold<double>(0, (double s, ShipmentItemLink it) => s + it.lineTotalSar);

  static int _pieces(List<ShipmentItemLink> l) =>
      l.fold<int>(0, (int s, ShipmentItemLink it) => s + math.max(1, it.qty));

  /// العائد النظري للكوبون، لترتيب الأولوية قبل التوزيع.
  static double _rate(SheinCouponEntry c) {
    if (c.discountType == 'percent') return c.discountValue;
    return c.minSpendSar > 0 ? (c.discountValue / c.minSpendSar) * 100 : 100;
  }

  /// المبلغ الذي يتوقف بعده العائد: سقف الخصم، أو الحد الأدنى، أيهما أبعد.
  /// بلا سقف نأخذ كل القطع المؤهلة لأن كل زيادة تزيد التوفير.
  static double _target(SheinCouponEntry c) {
    if (c.maxDiscountSar <= 0) return double.infinity;
    final double rate = _rate(c) / 100.0;
    final double saturateAt = rate <= 0 ? double.infinity : c.maxDiscountSar / rate;
    return math.max(c.minSpendSar, saturateAt);
  }

  static double _total(Map<String, List<ShipmentItemLink>> buckets, List<SheinCouponEntry> coupons) {
    double t = 0;
    for (final SheinCouponEntry c in coupons) {
      final List<ShipmentItemLink> b = buckets[c.id]!;
      if (b.isEmpty) continue;
      t += c.evaluateFor(_sum(b)).netSavingsSar;
    }
    return t;
  }

  static SheinCouponEntry? _ownerOf(
    Map<String, List<ShipmentItemLink>> buckets,
    List<SheinCouponEntry> coupons,
    ShipmentItemLink it,
  ) {
    for (final SheinCouponEntry c in coupons) {
      final List<ShipmentItemLink> b = buckets[c.id] ?? const <ShipmentItemLink>[];
      if (b.contains(it)) return c;
    }
    return null;
  }
}
