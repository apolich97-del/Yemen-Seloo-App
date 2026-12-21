import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/models/currency.dart';
import '../../core/models/order.dart';
import '../../core/routes/app_routes.dart';
import '../../core/services/auth_service.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/services/order_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/seloo_barcode_scanner.dart';
import 'order_preview_sheet.dart';
import '../orders/order_detail_screen.dart';
import '../shein/data/shein_share_api.dart';
import 'admin_shell.dart';
import 'role_guard.dart';

/// إدارة الطلبات: تغيير الحالة + رقم التتبع + تعيين المندوب.
class OrdersTab extends StatefulWidget {
  const OrdersTab({super.key});

  @override
  State<OrdersTab> createState() => _OrdersTabState();
}

class _OrdersTabState extends State<OrdersTab> {
  OrderStatus? _filter;
  bool _newAndVerifyOnly = false;
  String _query = '';
  final TextEditingController _searchCtrl = TextEditingController();
  final _orders = Get.find<OrderService>();
  Worker? _navWorker;

  @override
  void initState() {
    super.initState();
    if (Get.isRegistered<AdminNav>()) {
      final nav = Get.find<AdminNav>();
      _applyNavFilter(nav.stageFilter.value);
      _navWorker = ever<int>(nav.navNonce, (_) {
        if (nav.label.value == 'الطلبات') {
          _applyNavFilter(nav.stageFilter.value);
        }
      });
    }
  }

  void _applyNavFilter(String f) {
    if (!mounted) return;
    if (f == 'new_verify') {
      setState(() {
        _newAndVerifyOnly = true;
        _filter = null;
      });
    } else if (f.isNotEmpty) {
      setState(() => _newAndVerifyOnly = false);
    }
  }

  @override
  void dispose() {
    _navWorker?.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return RoleGuard(
      allow: ['manager', 'support', 'divider', 'uploader', 'shipping', 'consolidator', 'gov_shipping', 'courier', 'accounting', 'marketer'],
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _searchCtrl,
                    decoration: InputDecoration(
                      hintText: 'ابحث برقم الطلب أو التتبع أو الباركود أو الهاتف',
                      prefixIcon: const Icon(Icons.search, size: 18),
                      suffixIcon: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (_query.isNotEmpty)
                            IconButton(
                              tooltip: 'مسح البحث',
                              icon: const Icon(Icons.close, size: 17),
                              onPressed: () {
                                _searchCtrl.clear();
                                setState(() => _query = '');
                              },
                            ),
                          IconButton(
                            tooltip: 'مسح باركود الطلب أو القطعة بالكاميرا',
                            icon: const Icon(Icons.qr_code_scanner, size: 20),
                            onPressed: () async {
                              final raw = await SelooBarcodeScannerSheet.scanSingle(
                                context,
                                title: '📷 مسح باركود الطلب / القطعة',
                                subtitle: 'امسح رقم الطلب أو التتبع أو SKU للبحث المباشر',
                              );
                              if (raw != null && raw.trim().isNotEmpty && mounted) {
                                final norm = ManagerOpsParser.normalizeDigits(raw.trim());
                                _searchCtrl.text = norm;
                                setState(() => _query = norm);
                              }
                            },
                          ),
                        ],
                      ),
                    ),
                    onChanged: (v) => setState(() => _query = v.trim()),
                  ),
                ),
                if (Get.find<AuthService>().isManager ||
                    Get.find<AuthService>()
                        .hasAnyRole(const ['support', 'accounting'])) ...[
                  const SizedBox(width: 8),
                  ElevatedButton.icon(
                    onPressed: _openCreateExternalOrderSheet,
                    icon: const Icon(Icons.person_add_alt_1_outlined, size: 17),
                    label: const Text('طلب خارجي',
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                    style: ElevatedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (Get.find<AuthService>().isManager ||
              Get.find<AuthService>()
                  .hasAnyRole(const ['support', 'cs', 'accounting']))
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => Get.toNamed(AppRoutes.historicalOrders),
                      icon: const Icon(Icons.history_edu_outlined, size: 16),
                      label: const Text('طلب تاريخي',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        minimumSize: const Size.fromHeight(38),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => Get.toNamed(AppRoutes.customerDebts),
                      icon: const Icon(Icons.account_balance_wallet_outlined, size: 16),
                      label: const Text('الذمم',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800)),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        minimumSize: const Size.fromHeight(38),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          SizedBox(
            height: 50,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              children: [
                _chip('الكل', null),
                ...OrderStatus.values.map((s) => _chip(s.labelAr, s)),
              ],
            ),
          ),
          Expanded(
            child: StreamBuilder<List<Order>>(
              stream: allOrdersStream(status: _filter),
              builder: (context, snap) {
                if (snap.hasError) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.cloud_off, size: 42, color: T.muted),
                          const SizedBox(height: 8),
                          const Text('تعذر تحميل الطلبات',
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 4),
                          Text('${snap.error}',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 10.5, color: T.muted)),
                        ],
                      ),
                    ),
                  );
                }
                if (!snap.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                var list = snap.data!;
                if (_newAndVerifyOnly) {
                  list = list.where((o) => o.status == OrderStatus.unpaid || o.status == OrderStatus.verifying).toList();
                }
                if (_query.isNotEmpty) {
                  final q = ManagerOpsParser.normalizeDigits(_query).toLowerCase();
                  list = list
                      .where((o) =>
                          o.orderNo.toLowerCase().contains(q) ||
                          o.address.phone.contains(q) ||
                          o.address.receiverName.toLowerCase().contains(q) ||
                          o.trackingNo.toLowerCase().contains(q) ||
                          o.receiverPhone.contains(q) ||
                          o.couponCode.toLowerCase().contains(q) ||
                          o.items.any((it) =>
                              it.sku.toLowerCase().contains(q) ||
                              it.goodsId.toLowerCase().contains(q)))
                      .toList();
                }
                if (list.isEmpty) {
                  return const Center(child: Text('لا توجد طلبات'));
                }
                return ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: list.length,
                  itemBuilder: (_, i) => _row(list[i]),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _chip(String label, OrderStatus? s) {
    final active = _filter == s;
    return Padding(
      padding: const EdgeInsets.only(left: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: active,
        selectedColor: AppColors.primary.withOpacity(.12),
        onSelected: (_) => setState(() { _newAndVerifyOnly = false; _filter = s; }),
      ),
    );
  }

  Widget _row(Order o) => Card(
        margin: const EdgeInsets.only(bottom: 10),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: () => Get.to(() => const OrderDetailScreen(), arguments: o.id),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Flexible(
                            child: Text(
                              o.orderNo,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w800,
                                  color: T.text),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Icon(Icons.open_in_new, size: 13, color: T.primary),
                        ],
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'معاينة الطلب كاملة',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(Icons.visibility_outlined, size: 17, color: T.primary),
                    onPressed: () => showOrderPreview(o),
                  ),
                  IconButton(
                    tooltip: 'تعديل سريع',
                    visualDensity: VisualDensity.compact,
                    icon: const Icon(Icons.edit_outlined, size: 17),
                    onPressed: () => _openEditor(o),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: Color(o.status.colorValue).withOpacity(.14),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(o.status.labelAr,
                        style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: Color(o.status.colorValue))),
                  ),
                  const SizedBox(width: 6),
                  Text('${o.milestone.emoji} ${o.milestone.shortAr}',
                      style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: T.muted)),
                  if (o.is24hElapsed && o.status == OrderStatus.processing) ...[
                    const SizedBox(width: 5),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                      decoration: BoxDecoration(
                        color: T.warning.withOpacity(.16),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text('+24س',
                          style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: T.warning)),
                    ),
                  ],
                  if (o.isHistorical) ...[
                    const SizedBox(width: 5),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: Colors.amber.withOpacity(.16),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: Colors.amber.shade700.withOpacity(.4)),
                      ),
                      child: Text('🕰 سابق',
                          style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: Colors.amber.shade900)),
                    ),
                  ],
                  if (o.isExternalOrder) ...[
                    const SizedBox(width: 5),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withOpacity(.14),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: AppColors.primary.withOpacity(.35)),
                      ),
                      child: const Text('🎧 خارجي',
                          style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.primary)),
                    ),
                  ],
                  if (o.isDeferred) ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: AppColors.accent.withOpacity(.2),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: AppColors.accent),
                      ),
                      child: Text('آجل 50%',
                          style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w900,
                              color: T.dark ? T.accent : const Color(0xFF7A5E00))),
                    ),
                  ],
                  const Spacer(),
                  Text(
                    formatMoney(o.totalLocal, o.currency),
                    style: TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 13.5,
                        color: T.primary),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                '${o.address.city} · ${o.address.receiverName} · ${o.address.phone} · ${o.totalPieces} قطعة',
                style: TextStyle(fontSize: 11.5, color: T.muted),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => _updateStatus(o),
                      child: const Text('تحديث الحالة', style: TextStyle(fontSize: 12)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => _assignCourier(o),
                      child: const Text('تعيين مندوب', style: TextStyle(fontSize: 12)),
                    ),
                  ),
                ],
              ),
              if (!o.status.isTerminal) ...[
                const SizedBox(height: 6),
                Row(
                  children: [
                    if (o.items.isNotEmpty)
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _requestReplacement(o),
                          icon: const Icon(Icons.swap_horiz, size: 15),
                          label: Text(
                            o.hasPendingReplacement ? 'بانتظار بديل العميل' : 'نفاد / بديل ذكي',
                            style: const TextStyle(fontSize: 11),
                          ),
                        ),
                      ),
                    if (o.hasSubmittedReplacement) ...[
                      const SizedBox(width: 6),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: () => _reviewReplacement(o),
                          icon: const Icon(Icons.fact_check_outlined, size: 15),
                          label: const Text('اعتماد البديل', style: TextStyle(fontSize: 11)),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ],
          ),
        ),
      );

  Future<void> _requestReplacement(Order o) async {
    int chosenIdx = 0;
    final reasonCtrl = TextEditingController(text: 'نفدت القطعة من المخزون — يرجى اختيار بديل');
    final ok = await Get.dialog<bool>(
      AlertDialog(
        title: Text('تنبيه نفاد قطعة — ${o.orderNo}',
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: StatefulBuilder(
          builder: (ctx, setLocal) => SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  o.is24hElapsed
                      ? 'تنبيه (+24 ساعة على الطلب): اختر القطعة المنتهية لإبلاغ العميل بإرسال بديل.'
                      : 'اختر القطعة المنتهية لإشعار العميل فوراً بإرسال بديل بنفس القيمة أو بفارق يُسوى تلقائياً.',
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
                const SizedBox(height: 8),
                ...List.generate(o.items.length, (i) {
                  final it = o.items[i];
                  return RadioListTile<int>(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: i,
                    groupValue: chosenIdx,
                    onChanged: (v) => setLocal(() => chosenIdx = v ?? 0),
                    title: Text(it.title, maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12)),
                    subtitle: Text('${it.unitPriceSar.toStringAsFixed(2)} ر.س × ${it.qty}',
                        style: const TextStyle(fontSize: 10.5)),
                  );
                }),
                const SizedBox(height: 8),
                TextField(
                  controller: reasonCtrl,
                  decoration: const InputDecoration(labelText: 'سبب التنبيه للعميل', isDense: true),
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Get.back(result: false), child: const Text('إلغاء')),
          ElevatedButton(onPressed: () => Get.back(result: true), child: const Text('إرسال التنبيه')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await _orders.requestItemReplacement(
        order: o,
        itemIndex: chosenIdx,
        reason: reasonCtrl.text.trim(),
      );
      Get.snackbar('تم الإرسال ✓', 'تم إشعار العميل بطلب القطعة البديلة');
    } catch (e) {
      Get.snackbar('تعذر الإرسال', '$e');
    }
  }

  Future<void> _reviewReplacement(Order o) async {
    final p = o.replacementProposal;
    final oldTitle = (p['oldTitle'] ?? '').toString();
    final newTitle = (p['newTitle'] ?? '').toString();
    final newUrl = (p['newProductUrl'] ?? '').toString();
    final diffSar = (p['diffSar'] as num?)?.toDouble() ?? 0.0;
    final noteCtrl = TextEditingController();
    final decision = await Get.dialog<bool>(
      AlertDialog(
        title: const Text('مراجعة القطعة البديلة', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('الأصلية: $oldTitle', style: const TextStyle(fontSize: 12)),
            const SizedBox(height: 4),
            Text('البديلة: $newTitle', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
            if (newUrl.isNotEmpty) ...[
              const SizedBox(height: 4),
              SelectableText(newUrl, style: const TextStyle(fontSize: 10.5)),
            ],
            const SizedBox(height: 6),
            Text(
              diffSar == 0
                  ? 'الفارق: لا يوجد (نفس السعر)'
                  : (diffSar > 0
                      ? 'الفارق: +${diffSar.toStringAsFixed(2)} ر.س (يُضاف على المتبقي)'
                      : 'الفارق: ${diffSar.toStringAsFixed(2)} ر.س (يُخصم من المتبقي أو يُضاف للمحفظة)'),
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w800,
                color: diffSar > 0 ? T.danger : (diffSar < 0 ? T.success : T.primary),
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: noteCtrl,
              decoration: const InputDecoration(labelText: 'ملاحظة (اختياري)', isDense: true),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Get.back(result: false), child: const Text('رفض')),
          ElevatedButton(onPressed: () => Get.back(result: true), child: const Text('اعتماد وتحديث الفاتورة')),
        ],
      ),
    );
    if (decision == null) return;
    try {
      await _orders.resolveCustomerReplacement(
        order: o,
        approve: decision,
        adminNote: noteCtrl.text.trim(),
      );
      Get.snackbar('تم ✓', decision ? 'تم اعتماد البديل وتسوية الفارق' : 'تم رفض البديل وطلب آخر');
    } catch (e) {
      Get.snackbar('تعذر التنفيذ', '$e');
    }
  }

  Future<void> _updateStatus(Order o) async {
    final next = o.status.nextStatuses;
    if (next.isEmpty) {
      Get.snackbar('لا انتقال متاح', 'حالة الطلب نهائية: ${o.status.labelAr}');
      return;
    }
    final to = await showDialog<OrderStatus>(
      context: context,
      builder: (_) => SimpleDialog(
        title: const Text('الحالة الجديدة', style: TextStyle(fontSize: 15)),
        children: next
            .map((s) => SimpleDialogOption(
                  onPressed: () => Navigator.pop(context, s),
                  child: Text(s.labelAr),
                ))
            .toList(),
      ),
    );
    if (to == null) return;
    final tracking = TextEditingController(text: o.trackingNo);
    final courier = TextEditingController(text: o.courierName);
    final proof = TextEditingController(text: o.proofImageUrl);
    final courierPhone = TextEditingController();
    final collected = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('تأكيد: ${to.labelAr}', style: const TextStyle(fontSize: 15)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (to == OrderStatus.shipped) ...[
              TextField(
                controller: tracking,
                decoration: const InputDecoration(labelText: 'رقم التتبع'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: courier,
                decoration: const InputDecoration(labelText: 'شركة الشحن'),
              ),
            ],
            if (to == OrderStatus.outForDelivery) ...[
              TextField(
                controller: courier,
                decoration: const InputDecoration(labelText: 'اسم المندوب'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: courierPhone,
                keyboardType: TextInputType.phone,
                textDirection: TextDirection.ltr,
                decoration:
                    const InputDecoration(labelText: 'رقم جوال المندوب'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: collected,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                    labelText: 'مبلغ التحصيل (بالعملة المحلية)'),
              ),
            ],
            if (to == OrderStatus.delivered)
              TextField(
                controller: proof,
                decoration: const InputDecoration(labelText: 'رابط صورة إثبات التسليم'),
              ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
          ElevatedButton(onPressed: () => Navigator.pop(context, true), child: const Text('تأكيد')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await _orders.advanceStatus(
        orderId: o.id,
        to: to,
        trackingNo: tracking.text.trim(),
        courierName: courier.text.trim(),
        proofUrl: proof.text.trim(),
        courierPhone: courierPhone.text.trim(),
        collectedLocal: double.tryParse(collected.text.trim()),
      );
      Get.snackbar('تم التحديث', 'الطلب الآن: ${to.labelAr} — أُرسل إشعار للعميل');
    } catch (e) {
      Get.snackbar('تعذر التحديث', '$e');
    }
  }

  Future<void> _assignCourier(Order o) async {
    final ctrl = TextEditingController(text: o.courierName);
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('تعيين مندوب', style: TextStyle(fontSize: 15)),
        content: TextField(
          controller: ctrl,
          decoration: const InputDecoration(labelText: 'اسم/رقم المندوب'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('إلغاء')),
          ElevatedButton(onPressed: () => Navigator.pop(context, true), child: const Text('حفظ')),
        ],
      ),
    );
    if (ok != true) return;
    // تعيين المندوب لا يغيّر الحالة — يُسجَّل في الحقل courierName.
    try {
      await _orders.advanceStatus(
        orderId: o.id,
        to: o.status,
        note: 'تعيين مندوب',
        courierName: ctrl.text.trim(),
      );
      Get.snackbar('تم', 'تم تعيين المندوب');
    } catch (e) {
      Get.snackbar('تعذر الحفظ', '$e');
    }
  }
}


/// محرّر الطلب للموظف: الحالة، التتبع، المندوب، وملاحظة تُسجَّل في سجل الطلب.
extension _StaffOrderEditor on _OrdersTabState {
  Future<void> _openEditor(Order o) async {
    final orders = Get.find<OrderService>();
    var status = o.status;
    final tracking = TextEditingController(text: o.trackingNo);
    final courier = TextEditingController(text: o.courierName);
    final note = TextEditingController();

    await Get.dialog(
      AlertDialog(
        title: Text('الطلب ${o.orderNo}',
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                  '${o.address.receiverName} · ${o.address.phone}\n'
                  '${o.address.fullAr}',
                  style: TextStyle(fontSize: 11, height: 1.5, color: T.text)),
              const SizedBox(height: 6),
              Text(
                  '${o.items.length} منتج · إجمالي ${o.totalSar.toStringAsFixed(2)} ر.س · '
                  'مدفوع ${o.paidTotalLocal.toStringAsFixed(2)} · متبقٍ ${o.remainingLocal.toStringAsFixed(2)}',
                  style: TextStyle(fontSize: 11, color: T.muted)),
              const Divider(height: 16),
              // معاينة المنتجات كاملة
              ...o.items.map((it) => Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('• ', style: TextStyle(color: T.muted)),
                        Expanded(
                          child: Text(
                            '${it.title.length > 60 ? '${it.title.substring(0, 60)}…' : it.title}'
                            ' × ${it.qty}'
                            '${it.color.isNotEmpty ? ' · ${it.color}' : ''}'
                            '${it.size.isNotEmpty ? ' · ${it.size}' : ''}',
                            style: TextStyle(fontSize: 10.5, height: 1.5, color: T.text),
                          ),
                        ),
                      ],
                    ),
                  )),
              const Divider(height: 16),
              const Divider(height: 18),
              const Text('الحالة',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              DropdownButtonFormField<OrderStatus>(
                value: status,
                isExpanded: true,
                items: OrderStatus.values
                    .map((e) => DropdownMenuItem(
                          value: e,
                          child: Text(e.labelAr,
                              style: const TextStyle(fontSize: 12)),
                        ))
                    .toList(),
                onChanged: (v) => status = v ?? status,
              ),
              const SizedBox(height: 8),
              TextField(
                controller: tracking,
                decoration: const InputDecoration(
                    labelText: 'رقم التتبع', isDense: true),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: courier,
                decoration: const InputDecoration(
                    labelText: 'اسم المندوب', isDense: true),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: note,
                decoration: const InputDecoration(
                    labelText: 'ملاحظة داخلية (تُسجَّل في سجل الطلب)',
                    isDense: true),
              ),
            ],
          ),
        ),
        actions: [
          if (Get.find<AuthService>().isManager)
            TextButton(
              onPressed: () async {
                final reasonCtrl = TextEditingController();
                final ok = await Get.dialog<bool>(
                  AlertDialog(
                    title: const Text('أرشفة وحذف الطلب؟'),
                    content: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('سيُحفظ سجل الطلب ${o.orderNo} في أرشيف المحذوفات قبل حذفه.',
                            style: const TextStyle(fontSize: 12)),
                        const SizedBox(height: 8),
                        TextField(
                          controller: reasonCtrl,
                          decoration: const InputDecoration(labelText: 'سبب الحذف (اختياري)', isDense: true),
                        ),
                      ],
                    ),
                    actions: [
                      TextButton(
                          onPressed: () => Get.back(result: false),
                          child: const Text('إلغاء')),
                      ElevatedButton(
                          onPressed: () => Get.back(result: true),
                          child: const Text('تأكيد الحذف')),
                    ],
                  ),
                );
                if (ok != true) return;
                try {
                  await _orders.managerArchiveAndDeleteOrder(o, reason: reasonCtrl.text.trim());
                  Get.back();
                  Get.snackbar('تم الحذف والأرشفة', 'أُزيل الطلب ${o.orderNo}');
                } catch (e) {
                  Get.snackbar('تعذر الحذف', '$e');
                }
              },
              child: const Text('حذف وأرشفة',
                  style: TextStyle(color: AppColors.danger)),
            ),
          TextButton(onPressed: Get.back, child: const Text('إغلاق')),
          ElevatedButton(
            onPressed: () async {
              try {
                await orders.advanceStatus(
                  orderId: o.id,
                  to: status,
                  note: note.text.trim(),
                  trackingNo: tracking.text.trim(),
                  courierName: courier.text.trim(),
                );
                Get.back();
                Get.snackbar('تم التحديث', 'حُفظت حالة الطلب ${o.orderNo}');
              } catch (e) {
                Get.snackbar('تعذر الحفظ', '$e');
              }
            },
            child: const Text('حفظ التعديل'),
          ),
        ],
      ),
    );
  }

  Future<void> _openCreateExternalOrderSheet() async {
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final cityCtrl = TextEditingController(text: 'تعز');
    final addrCtrl = TextEditingController();
    final linkCtrl = TextEditingController();
    final itemTitleCtrl = TextEditingController();
    final itemSkuCtrl = TextEditingController();
    final itemQtyCtrl = TextEditingController(text: '1');
    final itemPriceCtrl = TextEditingController();
    final itemSizeCtrl = TextEditingController();
    final itemColorCtrl = TextEditingController();
    final payRefCtrl = TextEditingController();
    final paySenderCtrl = TextEditingController();
    final payAmountCtrl = TextEditingController();
    final noteCtrl = TextEditingController();

    AppCurrency currency = AppCurrency.south;
    String externalSource = 'whatsapp';
    String shippingMode = 'governorate';
    String paymentStatus = 'unpaid';
    bool pullingCart = false;
    bool saving = false;
    String cartStatus = '';
    final items = <OrderItem>[];

    await Get.bottomSheet(
      StatefulBuilder(
        builder: (ctx, setLocal) {
          final totalSar = items.fold<double>(0, (s, it) => s + it.lineTotalSar);
          final totalPcs = items.fold<int>(0, (s, it) => s + it.qty);
          return Container(
            constraints: BoxConstraints(maxHeight: MediaQuery.of(ctx).size.height * 0.92),
            decoration: BoxDecoration(
              color: T.surface,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
            ),
            padding: EdgeInsets.fromLTRB(
                16, 12, 16, MediaQuery.of(ctx).viewInsets.bottom + 18),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          '🎧 تسجيل طلب خارجي (عميل بدون تطبيق)',
                          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close),
                        onPressed: () => Navigator.of(ctx).pop(),
                      ),
                    ],
                  ),
                  Text(
                    'يُربط هذا الطلب تلقائياً بحساب العميل فور تسجيله بنفس رقم الجوال.',
                    style: TextStyle(fontSize: 11.5, color: T.muted),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: nameCtrl,
                          decoration: const InputDecoration(labelText: 'اسم العميل *', isDense: true),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: phoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration: const InputDecoration(labelText: 'رقم الجوال *', isDense: true),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: cityCtrl,
                          decoration: const InputDecoration(labelText: 'المحافظة / المدينة', isDense: true),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: externalSource,
                          decoration: const InputDecoration(labelText: 'مصدر الطلب', isDense: true),
                          items: const [
                            DropdownMenuItem(value: 'whatsapp', child: Text('واتساب')),
                            DropdownMenuItem(value: 'phone', child: Text('اتصال هاتفي')),
                            DropdownMenuItem(value: 'office', child: Text('مكتب / حضورياً')),
                          ],
                          onChanged: (v) => setLocal(() => externalSource = v ?? 'whatsapp'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: addrCtrl,
                    decoration: const InputDecoration(labelText: 'العنوان / مكتب النقل (اختياري)', isDense: true),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<AppCurrency>(
                          value: currency,
                          decoration: const InputDecoration(labelText: 'العملة', isDense: true),
                          items: AppCurrency.values
                              .map((c) => DropdownMenuItem(value: c, child: Text(c.labelAr)))
                              .toList(),
                          onChanged: (v) => setLocal(() => currency = v ?? AppCurrency.south),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          value: shippingMode,
                          decoration: const InputDecoration(labelText: 'طريقة التسليم', isDense: true),
                          items: const [
                            DropdownMenuItem(value: 'governorate', child: Text('شحن للمحافظات')),
                            DropdownMenuItem(value: 'home', child: Text('توصيل للمنزل')),
                            DropdownMenuItem(value: 'driver', child: Text('سائق خاص')),
                          ],
                          onChanged: (v) => setLocal(() => shippingMode = v ?? 'governorate'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withOpacity(.06),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.primary.withOpacity(.22)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text('🛒 سحب تلقائي من رابط سلة شي إن (حتى 99 قطعة)',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900)),
                        const SizedBox(height: 6),
                        TextField(
                          controller: linkCtrl,
                          maxLines: 2,
                          decoration: const InputDecoration(
                            hintText: 'الصق رابط سلة شي إن المشتركة هنا...',
                            isDense: true,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton.icon(
                                onPressed: pullingCart
                                    ? null
                                    : () async {
                                        final raw = linkCtrl.text.trim();
                                        if (raw.isEmpty) {
                                          setLocal(() => cartStatus = 'الصق رابط السلة أولاً');
                                          return;
                                        }
                                        setLocal(() {
                                          pullingCart = true;
                                          cartStatus = 'جارٍ سحب القطع من شي إن...';
                                        });
                                        try {
                                          final pulled = await SheinShareApi().fetchSharedCart(raw);
                                          int added = 0;
                                          for (final m in pulled) {
                                            if (items.length >= 120) break;
                                            final qty = ((m['quantity'] as num?)?.toInt() ?? 1).clamp(1, 99);
                                            final price = (m['sourcePrice'] as num?)?.toDouble() ?? 0.0;
                                            final sku = '${m['sku'] ?? ''}'.trim();
                                            items.add(OrderItem(
                                              goodsId: '${m['goodsId'] ?? ''}',
                                              sku: sku.contains('|') ? '' : sku,
                                              title: '${m['title'] ?? 'منتج شي إن'}',
                                              imageUrl: '${m['imageUrl'] ?? ''}',
                                              qty: qty,
                                              unitPriceSar: price,
                                              size: '${m['size'] ?? ''}',
                                              color: '${m['color'] ?? ''}',
                                              productUrl: '${m['productUrl'] ?? ''}',
                                              sellerType: 'shein',
                                            ));
                                            added++;
                                          }
                                          setLocal(() {
                                            pullingCart = false;
                                            cartStatus = added > 0
                                                ? 'تم سحب $added صنف بنجاح ✓'
                                                : 'لم يُعثر على قطع في الرابط';
                                          });
                                        } catch (e) {
                                          setLocal(() {
                                            pullingCart = false;
                                            cartStatus = 'تعذر السحب: $e';
                                          });
                                        }
                                      },
                                icon: pullingCart
                                    ? const SizedBox(
                                        width: 14,
                                        height: 14,
                                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                      )
                                    : const Icon(Icons.cloud_download_outlined, size: 16),
                                label: const Text('سحب القطع من الرابط', style: TextStyle(fontSize: 12)),
                              ),
                            ),
                          ],
                        ),
                        if (cartStatus.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Text(cartStatus,
                              style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: cartStatus.contains('✓') ? AppColors.success : T.muted)),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  ExpansionTile(
                    tilePadding: EdgeInsets.zero,
                    title: const Text('➕ أو إضافة قطعة يدوياً',
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
                    children: [
                      TextField(
                        controller: itemTitleCtrl,
                        decoration: const InputDecoration(labelText: 'اسم القطعة / الوصف', isDense: true),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: itemSkuCtrl,
                              decoration: const InputDecoration(labelText: 'SKU / كود', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 6),
                          SizedBox(
                            width: 72,
                            child: TextField(
                              controller: itemQtyCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(labelText: 'الكمية', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 6),
                          SizedBox(
                            width: 96,
                            child: TextField(
                              controller: itemPriceCtrl,
                              keyboardType: const TextInputType.numberWithOptions(decimal: true),
                              decoration: const InputDecoration(labelText: 'السعر ر.س', isDense: true),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: itemSizeCtrl,
                              decoration: const InputDecoration(labelText: 'المقاس', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: TextField(
                              controller: itemColorCtrl,
                              decoration: const InputDecoration(labelText: 'اللون', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 6),
                          ElevatedButton(
                            onPressed: () {
                              final t = itemTitleCtrl.text.trim();
                              final p = double.tryParse(itemPriceCtrl.text.trim()) ?? 0;
                              final q = (int.tryParse(itemQtyCtrl.text.trim()) ?? 1).clamp(1, 99);
                              if (t.isEmpty || p <= 0) {
                                Get.snackbar('بيانات ناقصة', 'أدخل اسم القطعة والسعر بالريال السعودي');
                                return;
                              }
                              setLocal(() {
                                items.add(OrderItem(
                                  sku: itemSkuCtrl.text.trim(),
                                  title: t,
                                  imageUrl: '',
                                  qty: q,
                                  unitPriceSar: p,
                                  size: itemSizeCtrl.text.trim(),
                                  color: itemColorCtrl.text.trim(),
                                  sellerType: 'external',
                                ));
                                itemTitleCtrl.clear();
                                itemSkuCtrl.clear();
                                itemPriceCtrl.clear();
                                itemSizeCtrl.clear();
                                itemColorCtrl.clear();
                                itemQtyCtrl.text = '1';
                              });
                            },
                            child: const Text('إضافة'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                    ],
                  ),
                  if (items.isNotEmpty) ...[
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: T.card,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: T.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'القطع المضافة: ${items.length} صنف ($totalPcs قطعة) — ${totalSar.toStringAsFixed(2)} ر.س',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 6),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxHeight: 160),
                            child: ListView.builder(
                              shrinkWrap: true,
                              itemCount: items.length,
                              itemBuilder: (_, idx) {
                                final it = items[idx];
                                return ListTile(
                                  dense: true,
                                  contentPadding: EdgeInsets.zero,
                                  title: Text(it.title, maxLines: 1, overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700)),
                                  subtitle: Text(
                                    '×${it.qty} · ${it.unitPriceSar.toStringAsFixed(2)} ر.س ${it.size.isNotEmpty ? "· ${it.size}" : ""}',
                                    style: TextStyle(fontSize: 10.5, color: T.muted),
                                  ),
                                  trailing: IconButton(
                                    icon: const Icon(Icons.delete_outline, size: 17, color: AppColors.danger),
                                    onPressed: () => setLocal(() => items.removeAt(idx)),
                                  ),
                                );
                              },
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  DropdownButtonFormField<String>(
                    value: paymentStatus,
                    decoration: const InputDecoration(labelText: 'حالة الدفع عند التسجيل', isDense: true),
                    items: const [
                      DropdownMenuItem(value: 'unpaid', child: Text('بانتظار الدفع')),
                      DropdownMenuItem(value: 'verifying', child: Text('بانتظار التحقق من الحوالة')),
                      DropdownMenuItem(value: 'processing', child: Text('مدفوع — اعتماد فوري للتجهيز')),
                    ],
                    onChanged: (v) => setLocal(() => paymentStatus = v ?? 'unpaid'),
                  ),
                  if (paymentStatus == 'verifying' || paymentStatus == 'processing') ...[
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: paySenderCtrl,
                            decoration: const InputDecoration(labelText: 'اسم المرسل', isDense: true),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: payRefCtrl,
                            decoration: const InputDecoration(labelText: 'رقم المرجع / الحوالة', isDense: true),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    TextField(
                      controller: payAmountCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      decoration: InputDecoration(
                        labelText: 'المبلغ المدفوع (${currency.shortAr}) — اختياري',
                        isDense: true,
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  TextField(
                    controller: noteCtrl,
                    decoration: const InputDecoration(labelText: 'ملاحظات خدمة العملاء', isDense: true),
                  ),
                  const SizedBox(height: 14),
                  ElevatedButton.icon(
                    onPressed: saving
                        ? null
                        : () async {
                            if (nameCtrl.text.trim().isEmpty || phoneCtrl.text.trim().length < 9) {
                              Get.snackbar('تنبيه', 'أدخل اسم العميل ورقم الجوال (9 أرقام على الأقل)');
                              return;
                            }
                            if (items.isEmpty) {
                              Get.snackbar('تنبيه', 'اسحب قطعاً من رابط شي إن أو أضف قطعة يدوياً');
                              return;
                            }
                            setLocal(() => saving = true);
                            try {
                              final ref = await _orders.submitExternalOrder(
                                customerName: nameCtrl.text.trim(),
                                customerPhone: phoneCtrl.text.trim(),
                                city: cityCtrl.text.trim(),
                                addressLine: addrCtrl.text.trim(),
                                currency: currency,
                                items: items,
                                paymentStatus: paymentStatus,
                                paymentSenderName: paySenderCtrl.text.trim(),
                                paymentRefNo: payRefCtrl.text.trim(),
                                paymentAmountLocal: double.tryParse(payAmountCtrl.text.trim()),
                                externalSource: externalSource,
                                shippingMode: shippingMode,
                                shippingGovernorate: cityCtrl.text.trim(),
                                note: noteCtrl.text.trim(),
                              );
                              if (ctx.mounted) Navigator.of(ctx).pop();
                              Get.snackbar('تم الحفظ ✓', 'تم إنشاء الطلب الخارجي ${ref.orderNo}');
                            } catch (e) {
                              setLocal(() => saving = false);
                              Get.snackbar('تعذر الحفظ', '$e');
                            }
                          },
                    icon: saving
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.check_circle_outline),
                    label: Text(saving ? 'جارٍ إنشاء الطلب...' : 'اعتماد وحفظ الطلب الخارجي'),
                  ),
                ],
              ),
            ),
          );
        },
      ),
      isScrollControlled: true,
    );
  }

}
