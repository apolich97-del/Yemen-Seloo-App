import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../core/models/manager_ops.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/item_thumb.dart';

/// شاشة محاكي السلة الذكي قبل دخول شي إن:
/// 1) بطاقة الكوبون النشط بالأعلى (نسبة، حد أدنى، سقف، نطاق ذهبي)
/// 2) قائمتا القطع الحيّة: «قابلة للكوبون» (زر رفضت من شي إن) + «مستثناة» (زر تجاهل الاستثناء) + تعديل الصافي المؤهّل
/// 3) شريط سفلي ثابت بمؤشر تقدم ثنائي المراحل + الخصم المتوقع + زر التأكيد والمطابقة مع متصفح شي إن
class CartCouponSimulatorPage extends StatefulWidget {
  final SheinShipment? division;
  final List<ShipmentItemLink> initialItems;
  final List<SheinCouponEntry> coupons;
  final ManagerOpsService ops;

  const CartCouponSimulatorPage({
    super.key,
    this.division,
    required this.initialItems,
    required this.coupons,
    required this.ops,
  });

  @override
  State<CartCouponSimulatorPage> createState() =>
      _CartCouponSimulatorPageState();
}

class _CartCouponSimulatorPageState extends State<CartCouponSimulatorPage> {
  late List<ShipmentItemLink> _items;
  late List<SheinCouponEntry> _productCoupons;
  SheinCouponEntry? _activeCoupon;

  final Set<String> _manualRejectedKeys = <String>{};
  final Set<String> _forcedIncludeKeys = <String>{};
  final Set<String> _newlyRejectedGoodsIds = <String>{};
  bool _rememberRejections = true;
  bool _saving = false;

  // كاش مقارنة الكوبونات: يُعاد حسابه فقط عند تغيّر السلة أو الاختيارات
  Map<String, double> _expectedCache = <String, double>{};
  String _expectedSig = '';

  String _keyOf(ShipmentItemLink it) => '${it.orderId}_${it.itemIndex}_${it.goodsId}';

  /// بصمة السلة الحالية، لتجنّب إعادة تقييم كل كوبون على كل بناء للواجهة.
  String _simSignature() {
    double retail = 0;
    for (final it in _items) {
      retail += it.lineTotalSar;
    }
    return '${_items.length}|${retail.toStringAsFixed(2)}|'
        '${_manualRejectedKeys.length}|${_forcedIncludeKeys.length}|'
        '${_productCoupons.length}|${_activeCoupon?.id ?? ''}';
  }

  Map<String, double> _expectedDiscounts() {
    final String sig = _simSignature();
    if (sig == _expectedSig) return _expectedCache;
    _expectedSig = sig;
    _expectedCache = <String, double>{
      for (final cand in _productCoupons) cand.id: _expectedDiscount(cand),
    };
    return _expectedCache;
  }

  @override
  void initState() {
    super.initState();
    _items = List<ShipmentItemLink>.from(widget.initialItems);
    _productCoupons = widget.coupons
        .where((c) => c.active && !c.isShippingCoupon)
        .toList()
      ..sort((a, b) => a.priority.compareTo(b.priority));

    final div = widget.division;
    if (div != null && _productCoupons.isNotEmpty) {
      _activeCoupon = _productCoupons.cast<SheinCouponEntry?>().firstWhere(
            (c) =>
                c != null &&
                (c.id == div.couponId ||
                    (div.couponCode.isNotEmpty &&
                        c.couponCode.toUpperCase() ==
                            div.couponCode.toUpperCase())),
            orElse: () => _productCoupons.first,
          );
    } else if (_productCoupons.isNotEmpty) {
      _activeCoupon = _productCoupons.first;
    }
  }

  ({
    List<({ShipmentItemLink item, String reason})> eligible,
    List<({ShipmentItemLink item, String reason})> ineligible,
  }) _classify() {
    final elig = <({ShipmentItemLink item, String reason})>[];
    final inelig = <({ShipmentItemLink item, String reason})>[];
    final c = _activeCoupon;

    for (final it in _items) {
      final k = _keyOf(it);
      if (_manualRejectedKeys.contains(k)) {
        inelig.add((
          item: it,
          reason: 'رُفضت من شي إن${c != null && c.couponCode.isNotEmpty ? " (${c.couponCode})" : ""}',
        ));
        continue;
      }
      if (_forcedIncludeKeys.contains(k)) {
        elig.add((item: it, reason: 'إدراج يدوي (تجاهل الاستثناء)'));
        continue;
      }
      if (c == null) {
        elig.add((item: it, reason: 'بدون كوبون'));
        continue;
      }
      final chk = c.evaluateItemEligibility(it);
      if (chk.eligible) {
        elig.add((item: it, reason: 'مؤهلة للكوبون'));
      } else {
        inelig.add((item: it, reason: chk.reasonAr));
      }
    }
    return (eligible: elig, ineligible: inelig);
  }

  /// الخصم المتوقع لكوبون معيّن على السلة الحالية، بنفس منطق التصنيف اليدوي.
  double _expectedDiscount(SheinCouponEntry c) {
    double sum = 0;
    for (final it in _items) {
      final k = _keyOf(it);
      if (_manualRejectedKeys.contains(k)) continue;
      if (_forcedIncludeKeys.contains(k)) {
        sum += it.lineTotalSar;
        continue;
      }
      if (c.evaluateItemEligibility(it).eligible) sum += it.lineTotalSar;
    }
    return c.evaluateFor(sum).netSavingsSar;
  }

  /// أفضل كوبون للسلة الحالية بحسب التوفير الفعلي، وليس بحسب الترتيب اليدوي فقط.
  SheinCouponEntry? _bestCoupon(Map<String, double> expected) {
    SheinCouponEntry? best;
    double bestVal = 0;
    for (final cand in _productCoupons) {
      final v = expected[cand.id] ?? 0;
      if (v > bestVal + 0.009) {
        best = cand;
        bestVal = v;
      } else if (best != null &&
          (v - bestVal).abs() <= 0.009 &&
          cand.priority < best.priority) {
        best = cand;
      }
    }
    return bestVal > 0 ? best : null;
  }

  Future<void> _editNetPrice(ShipmentItemLink item) async {
    final ctrl = TextEditingController(
      text: item.unitPriceSar.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), ''),
    );
    final newVal = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل السعر الصافي المؤهل (ر.س)',
            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              item.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 11.5, color: T.muted),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: ctrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'سعر القطعة الواحدة بعد العروض التلقائية (ر.س)',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            onPressed: () {
              final v = double.tryParse(ctrl.text.trim().replaceAll(',', '.'));
              Navigator.of(ctx).pop(v);
            },
            child: const Text('تحديث السعر'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (newVal == null || newVal < 0 || !mounted) return;

    setState(() {
      final idx = _items.indexWhere((x) => _keyOf(x) == _keyOf(item));
      if (idx != -1) {
        _items[idx] = ShipmentItemLink(
          orderId: item.orderId,
          orderNo: item.orderNo,
          customerName: item.customerName,
          itemIndex: item.itemIndex,
          title: item.title,
          goodsId: item.goodsId,
          sku: item.sku,
          qty: item.qty,
          unitPriceSar: newVal,
          productUrl: item.productUrl,
          imageUrl: item.imageUrl,
          isUrgent: item.isUrgent,
          isFlashOrExcluded: item.isFlashOrExcluded,
          isPreorder: item.isPreorder,
        );
      }
    });
  }

  Future<void> _confirmAndLaunchShein(
    List<ShipmentItemLink> eligibleItems,
    List<ShipmentItemLink> ineligibleItems,
    double eligibleSum,
    double finalDiscount,
  ) async {
    if (eligibleItems.isEmpty) {
      Get.snackbar('تنبيه', 'لا توجد قطع مؤهلة في السلة للمطابقة');
      return;
    }
    setState(() => _saving = true);
    try {
      final c = _activeCoupon;
      if (_rememberRejections &&
          c != null &&
          c.id.isNotEmpty &&
          _newlyRejectedGoodsIds.isNotEmpty) {
        await widget.ops.markItemsRejectedForCoupon(
          c.id,
          _newlyRejectedGoodsIds.toList(),
        );
      }

      String shortOf(String ord) =>
          ord.contains('-') ? ord.split('-').last : ord;

      final div = widget.division;
      if (div != null) {
        await widget.ops.saveShipment(
          SheinShipment(
            id: div.id,
            divisionType: div.divisionType,
            customerLabel: eligibleItems
                .map((e) => e.customerName)
                .where((e) => e.trim().isNotEmpty)
                .toSet()
                .join(' + '),
            sectionPieces: eligibleItems.fold<int>(0, (s, e) => s + e.qty),
            orderTotalPieces: div.orderTotalPieces,
            couponId: c?.id ?? div.couponId,
            couponCode: c?.couponCode ?? div.couponCode,
            couponLabel: c?.discountLabel ?? div.couponLabel,
            beforeDiscountSar: eligibleSum,
            couponSavingsSar: finalDiscount,
            afterCouponSar: math.max(0.0, eligibleSum - finalDiscount),
            accountCode: c?.accountCode ?? div.accountCode,
            divisionAccountCode: c?.accountCode ?? div.divisionAccountCode,
            uploadAccountCode: div.uploadAccountCode,
            yemenOrderRefs:
                eligibleItems.map((e) => shortOf(e.orderNo)).toSet().toList(),
            linkedItems: eligibleItems,
            isUrgentPriority: div.isUrgentPriority,
            isUrgentYemen: div.isUrgentYemen,
            statusStage: div.statusStage,
            note: div.note,
            createdAt: div.createdAt,
            updatedAt: DateTime.now(),
            createdBy: div.createdBy,
          ),
          syncOrders: false,
        );

        if (ineligibleItems.isNotEmpty) {
          final ineligSum =
              ineligibleItems.fold<double>(0, (s, e) => s + e.lineTotalSar);
          // نختار للقطع المستثناة الكوبون الأعلى توفيرًا، لا أول كوبون يطابقها
          SheinCouponEntry? altC;
          double altBest = 0;
          for (final cand in _productCoupons) {
            if (c != null && cand.id == c.id) continue;
            if (!ineligibleItems
                .every((it) => cand.evaluateItemEligibility(it).eligible)) {
              continue;
            }
            final s = cand.evaluateFor(ineligSum).netSavingsSar;
            if (s > altBest) {
              altBest = s;
              altC = cand;
            }
          }
          final altSav = altC?.evaluateFor(ineligSum).netSavingsSar ?? 0.0;
          await widget.ops.saveShipment(
            SheinShipment(
              id: '',
              divisionType: DivisionSymbol.partE,
              customerLabel:
                  'عناصر مستثناة (${ineligibleItems.map((e) => e.customerName).toSet().take(2).join(" + ")})',
              sectionPieces:
                  ineligibleItems.fold<int>(0, (s, e) => s + e.qty),
              orderTotalPieces:
                  ineligibleItems.fold<int>(0, (s, e) => s + e.qty),
              couponId: altC?.id ?? '',
              couponCode: altC?.couponCode ?? '',
              couponLabel: altC?.discountLabel ?? '',
              beforeDiscountSar: ineligSum,
              couponSavingsSar: altSav,
              afterCouponSar: math.max(0.0, ineligSum - altSav),
              accountCode: altC?.accountCode ?? '',
              divisionAccountCode: altC?.accountCode ?? '',
              yemenOrderRefs: ineligibleItems
                  .map((e) => shortOf(e.orderNo))
                  .toSet()
                  .toList(),
              linkedItems: ineligibleItems,
              statusStage: 'division_prep',
              note: 'معزولة تلقائياً من محاكي السلة الذكي',
              createdAt: DateTime.now(),
              updatedAt: DateTime.now(),
            ),
            syncOrders: false,
          );
        }
      }

      if (c != null && c.couponCode.isNotEmpty) {
        await Clipboard.setData(ClipboardData(text: c.couponCode));
      }
      if (!mounted) return;
      Navigator.of(context).pop();
      Get.toNamed('/shein', arguments: {
        'queueItems': eligibleItems
            .map((it) => {
                  'goodsId': it.goodsId,
                  'productUrl': it.effectiveProductUrl,
                  'title': it.title,
                  'qty': it.qty,
                })
            .toList(),
        'queueLabel': widget.division != null
            ? '${widget.division!.divisionType.emoji} ${widget.division!.customerLabel}'
            : '🧪 محاكي السلة المؤهل',
        'couponCode': c?.couponCode ?? '',
        'couponLabel': c?.discountLabel ?? '',
        'couponChannel': c?.channel ?? 'app',
      });
    } catch (e) {
      Get.snackbar('تعذر الحفظ', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _activeCoupon;
    final split = _classify();
    final eligibleItems = split.eligible.map((e) => e.item).toList();
    final ineligibleItems = split.ineligible.map((e) => e.item).toList();

    final retailAll = _items.fold<double>(0, (s, it) => s + it.lineTotalSar);
    final eligibleSub =
        eligibleItems.fold<double>(0, (s, it) => s + it.lineTotalSar);
    final minSpend = c?.minSpendSar ?? 0;
    final maxDisc = c?.maxDiscountSar ?? 0;
    final goldenCap = c?.optimalCapSpendSar ?? 0;

    final meetsMin = eligibleSub >= minSpend;
    final missing = meetsMin ? 0.0 : (minSpend - eligibleSub);
    final finalDiscount = (c != null && meetsMin) ? c.calcFor(eligibleSub) : 0.0;
    final finalNet = math.max(0.0, eligibleSub - finalDiscount);
    final overflowSar =
        (goldenCap > 0 && eligibleSub > goldenCap) ? (eligibleSub - goldenCap) : 0.0;

    final double progressRatio;
    if (!meetsMin && minSpend > 0) {
      progressRatio = (eligibleSub / minSpend).clamp(0.0, 1.0);
    } else if (goldenCap > 0) {
      progressRatio = (eligibleSub / goldenCap).clamp(0.0, 1.0);
    } else {
      progressRatio = 1.0;
    }

    final Color barColor = !meetsMin
        ? AppColors.danger
        : (overflowSar > 1 ? T.warning : AppColors.success);

    // مقارنة الكوبونات على نفس السلة: التوفير المتوقع لكل كوبون، وأفضلها
    final Map<String, double> expected = _expectedDiscounts();
    final SheinCouponEntry? bestCoupon = _bestCoupon(expected);

    String fmt(double v) =>
        v.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '');

    return Scaffold(
      backgroundColor: T.surface,
      appBar: AppBar(
        title: const Text('🧪 محاكي السلة الذكي',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
        actions: [
          Row(
            children: [
              const Text('حفظ المرفوض', style: TextStyle(fontSize: 10.5)),
              Switch(
                value: _rememberRejections,
                onChanged: (v) => setState(() => _rememberRejections = v),
              ),
            ],
          ),
        ],
      ),
      body: Column(
        children: [
          // القسم الأول: بطاقة الكوبون النشط أعلى الشاشة
          Container(
            width: double.infinity,
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
            decoration: BoxDecoration(
              color: T.card,
              border: Border(bottom: BorderSide(color: T.border)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (_productCoupons.isNotEmpty)
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: _productCoupons.map((cand) {
                        final selected = c?.id == cand.id;
                        final codeLabel = cand.couponCode.isNotEmpty
                            ? cand.couponCode
                            : cand.discountLabel;
                        final exp = expected[cand.id] ?? 0;
                        final isBest = bestCoupon?.id == cand.id;
                        return Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: ChoiceChip(
                            selected: selected,
                            label: Text(
                              '${isBest ? "⭐ " : ""}$codeLabel (${cand.discountLabel} · ${cand.minSpendSar > 0 ? "> ${cand.minSpendSar.toStringAsFixed(0)}" : "مفتوح"}${exp > 0 ? " · يوفّر ${fmt(exp)}" : ""})',
                              style: const TextStyle(
                                  fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                            onSelected: (_) => setState(() {
                              _activeCoupon = cand;
                              _manualRejectedKeys.clear();
                              _forcedIncludeKeys.clear();
                            }),
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                if (bestCoupon != null && c != null && bestCoupon.id != c.id)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            'المقترح: ${bestCoupon.couponCode.isNotEmpty ? bestCoupon.couponCode : bestCoupon.discountLabel} يوفّر ${fmt(expected[bestCoupon.id] ?? 0)} ر.س على هذه السلة',
                            style: const TextStyle(
                                fontSize: 11.5, fontWeight: FontWeight.w800),
                          ),
                        ),
                        TextButton(
                          onPressed: () => setState(() {
                            _activeCoupon = bestCoupon;
                            _manualRejectedKeys.clear();
                            _forcedIncludeKeys.clear();
                          }),
                          child: const Text('طبّق المقترح',
                              style: TextStyle(fontSize: 11.5)),
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 6),
                if (c != null)
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      _statBadge(
                        '🎟️ الكود: ${c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel}',
                        AppColors.primary,
                      ),
                      _statBadge('🪙 الخصم: ${c.discountLabel}', AppColors.success),
                      _statBadge(
                        minSpend > 0
                            ? 'الحد الأدنى: ${fmt(minSpend)} ر.س'
                            : '✨ بدون حد أدنى',
                        T.info,
                      ),
                      if (maxDisc > 0)
                        _statBadge(
                          'السقف: ${fmt(maxDisc)} ر.س${goldenCap > 0 ? " (الذهبي ≤ ${fmt(goldenCap)} ر.س)" : ""}',
                          T.warning,
                        ),
                    ],
                  ),
              ],
            ),
          ),

          // القسم الثاني: قوائم القطع (قابلة للكوبون + مستثناة)
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(12),
              children: [
                Row(
                  children: [
                    const Icon(Icons.check_circle,
                        size: 16, color: AppColors.success),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'مجموعة (أ) قابلة للكوبون (${split.eligible.length} قطعة · ${fmt(eligibleSub)} ر.س)',
                        style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w900,
                            color: AppColors.success),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                if (split.eligible.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: T.card,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: T.border),
                    ),
                    child: Text(
                      'لا توجد قطع مؤهلة حالياً — أعد إدراج قطعة من القائمة المستثناة بالأسفل.',
                      style: TextStyle(fontSize: 11.5, color: T.muted),
                    ),
                  )
                else
                  ...split.eligible.map((entry) {
                    final it = entry.item;
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.success.withOpacity(.07),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                            color: AppColors.success.withOpacity(.35)),
                      ),
                      child: Row(
                        children: [
                          ItemThumb(url: it.imageUrl, goodsId: it.goodsId, size: 40),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${it.orderNo.isNotEmpty ? "${it.orderNo} · " : ""}${it.title}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '${it.customerName} · ×${it.qty} · ${entry.reason}',
                                  style: TextStyle(
                                      fontSize: 10.5, color: T.muted),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 6),
                          InkWell(
                            onTap: () => _editNetPrice(it),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 5),
                              decoration: BoxDecoration(
                                color: T.card,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: T.border),
                              ),
                              child: Column(
                                children: [
                                  Text('${fmt(it.lineTotalSar)} ر.س',
                                      style: const TextStyle(
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w900)),
                                  Text('تعديل ✏️',
                                      style: TextStyle(
                                          fontSize: 9.5, color: T.muted)),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.danger,
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 9, vertical: 8),
                              visualDensity: VisualDensity.compact,
                            ),
                            onPressed: () {
                              setState(() {
                                final k = _keyOf(it);
                                _forcedIncludeKeys.remove(k);
                                _manualRejectedKeys.add(k);
                                if (it.goodsId.isNotEmpty) {
                                  _newlyRejectedGoodsIds.add(it.goodsId);
                                }
                              });
                            },
                            child: const Text('رفضت من شي إن',
                                style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w800)),
                          ),
                        ],
                      ),
                    );
                  }),

                const SizedBox(height: 14),
                Row(
                  children: [
                    Icon(Icons.do_not_disturb_on_outlined,
                        size: 16, color: T.muted),
                    const SizedBox(width: 6),
                    Text(
                      'مجموعة (ب) عناصر أخرى / مستثناة (${split.ineligible.length})',
                      style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w900,
                          color: T.muted),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                if (split.ineligible.isEmpty)
                  Text('لا توجد قطع مستثناة حالياً.',
                      style: TextStyle(fontSize: 11, color: T.muted))
                else
                  ...split.ineligible.map((entry) {
                    final it = entry.item;
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: T.card,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: T.border),
                      ),
                      child: Row(
                        children: [
                          ItemThumb(url: it.imageUrl, goodsId: it.goodsId, size: 40),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${it.orderNo.isNotEmpty ? "${it.orderNo} · " : ""}${it.title}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w700,
                                      color: T.muted),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '⛔ ${entry.reason} · ${fmt(it.lineTotalSar)} ر.س',
                                  style: TextStyle(
                                      fontSize: 10.5,
                                      color: T.warning,
                                      fontWeight: FontWeight.w800),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 6),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 9, vertical: 8),
                              visualDensity: VisualDensity.compact,
                            ),
                            onPressed: () {
                              setState(() {
                                final k = _keyOf(it);
                                _manualRejectedKeys.remove(k);
                                _forcedIncludeKeys.add(k);
                                _newlyRejectedGoodsIds.remove(it.goodsId);
                              });
                            },
                            child: const Text('تجاهل الاستثناء',
                                style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w800)),
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),

          // القسم الثالث: شريط الحساب السفلي الثابت
          Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 14),
            decoration: BoxDecoration(
              color: T.card,
              border: Border(top: BorderSide(color: T.border)),
              boxShadow: const [
                BoxShadow(
                  color: Colors.black12,
                  blurRadius: 8,
                  offset: Offset(0, -2),
                ),
              ],
            ),
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          !meetsMin
                              ? '⚠️ ينقصك ${fmt(missing)} ر.س من قطع مؤهلة لتفعيل الكوبون'
                              : (overflowSar > 1
                                  ? '⚠️ الكوبون مفعّل — ${fmt(overflowSar)} ر.س زائدة فوق السقف الذهبي!'
                                  : '✓ الكوبون مفعّل وفي النطاق الذهبي المثالي'),
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w900,
                            color: barColor,
                          ),
                        ),
                      ),
                      Text(
                        '${fmt(eligibleSub)} / ${fmt(goldenCap > 0 ? goldenCap : minSpend)} ر.س',
                        style: const TextStyle(
                            fontSize: 11, fontWeight: FontWeight.w800),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: LinearProgressIndicator(
                      value: progressRatio,
                      minHeight: 8,
                      backgroundColor: T.border.withOpacity(.4),
                      valueColor: AlwaysStoppedAnimation<Color>(barColor),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      _miniTotal('التجزئة', '${fmt(retailAll)} ر.س', T.muted),
                      _miniTotal('الصافي المؤهل', '${fmt(eligibleSub)} ر.س', T.text),
                      _miniTotal('الخصم المتوقع', '-${fmt(finalDiscount)} ر.س',
                          AppColors.success),
                      _miniTotal('النهائي المقدر', '${fmt(finalNet)} ر.س',
                          AppColors.primary),
                    ],
                  ),
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    onPressed: _saving
                        ? null
                        : () => _confirmAndLaunchShein(
                              eligibleItems,
                              ineligibleItems,
                              eligibleSub,
                              finalDiscount,
                            ),
                    icon: _saving
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                                strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.shopping_cart_checkout, size: 18),
                    label: Text(
                      _saving
                          ? 'جاري الحفظ والتجهيز...'
                          : '🚀 تأكيد ومطابقة مع شي إن (${eligibleItems.length} قطعة)',
                      style: const TextStyle(
                          fontSize: 12.5, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _statBadge(String label, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: color.withOpacity(.1),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: color.withOpacity(.28)),
        ),
        child: Text(
          label,
          style: TextStyle(
              fontSize: 10.5, fontWeight: FontWeight.w800, color: color),
        ),
      );

  Widget _miniTotal(String label, String val, Color color) => Expanded(
        child: Column(
          children: [
            Text(label, style: TextStyle(fontSize: 9.5, color: T.muted)),
            const SizedBox(height: 2),
            Text(val,
                style: TextStyle(
                    fontSize: 11.5, fontWeight: FontWeight.w900, color: color)),
          ],
        ),
      );
}
