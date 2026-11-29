import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../core/models/manager_ops.dart';
import '../../core/models/order.dart';
import '../../core/services/auth_service.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/services/order_service.dart';
import '../../core/services/settings_service.dart';
import '../../core/theme/app_theme.dart';
import '../orders/order_detail_screen.dart';
import 'admin_shell.dart';
import 'dashboard_tab.dart';
import 'role_guard.dart';

/// المرحلة 3 — غرفة الرقابة والاستثناءات والتنسيق الشامل:
/// 1) الرقابة والأرباح + خط سير المراحل (1 إلى 9) + التنبيهات الداخلية
/// 2) تعليق شحنات شي إن (Hold / Resume)
/// 3) القطع البديلة والناقصة (♻️ بديل + اعتماد بدائل العملاء + ملخص النواقص)
/// 4) المناديب وملاحظات التوصيل (تأكيد مندوبة المناديب + ملاحظة توصيل + ⚡🔴 عاجل اليمن)
/// 5) أرقام الطلبات والبحث الموحد (YS... / GSH... / IMILE... / الحساب / آخر 4 SKU)
class ExecutiveControlTab extends StatefulWidget {
  const ExecutiveControlTab({super.key});

  @override
  State<ExecutiveControlTab> createState() => _ExecutiveControlTabState();
}

class _ExecutiveControlTabState extends State<ExecutiveControlTab>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 5, vsync: this);
  late final ManagerOpsService _ops = Get.isRegistered<ManagerOpsService>()
      ? Get.find<ManagerOpsService>()
      : Get.put(ManagerOpsService(), permanent: true);
  Worker? _navWorker;

  @override
  void initState() {
    super.initState();
    if (Get.isRegistered<AdminNav>()) {
      final nav = Get.find<AdminNav>();
      _applyNavTab(nav.subTab.value);
      _navWorker = ever<int>(nav.navNonce, (_) {
        if (nav.label.value == 'الرقابة والاستثناءات') {
          _applyNavTab(nav.subTab.value);
        }
      });
    }
  }

  void _applyNavTab(int subTab) {
    if (subTab >= 0 && subTab < 5 && _tabs.index != subTab) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _tabs.index != subTab) _tabs.animateTo(subTab);
      });
    }
  }

  @override
  void dispose() {
    _navWorker?.dispose();
    _tabs.dispose();
    super.dispose();
  }

  void _copy(String text, String label) {
    Clipboard.setData(ClipboardData(text: text));
    Get.snackbar('تم النسخ ✓', label, duration: const Duration(seconds: 2));
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    final isManager = auth.isManager;
    final staffName = (auth.user.value?.displayName ?? '').trim().isNotEmpty
        ? auth.user.value!.displayName
        : (auth.user.value?.email ?? '');

    return RoleGuard(
      allow: const ['manager', 'support', 'divider', 'uploader', 'shipping', 'sorter', 'consolidator', 'gov_shipping', 'courier', 'accounting'],
      child: StreamBuilder<List<SheinShipment>>(
        stream: _ops.watchShipments(),
        builder: (context, shipSnap) {
          final shipments = shipSnap.data ?? const <SheinShipment>[];
          return StreamBuilder<List<Order>>(
            stream: allOrdersStream(limit: 200),
            builder: (context, ordSnap) {
              final orders = ordSnap.data ?? const <Order>[];
              return StreamBuilder<List<SortingRecord>>(
                stream: _ops.watchSortingRecords(),
                builder: (context, sortSnap) {
                  final sortRecords = sortSnap.data ?? const <SortingRecord>[];
                  return StreamBuilder<List<DeliveryNoteRecord>>(
                    stream: _ops.watchDeliveryNotes(),
                    builder: (context, noteSnap) {
                      final notes =
                          noteSnap.data ?? const <DeliveryNoteRecord>[];
                      return StreamBuilder<List<StaffAlertRecord>>(
                        stream: _ops.watchStaffAlerts(),
                        builder: (context, alertSnap) {
                          final alerts =
                              alertSnap.data ?? const <StaffAlertRecord>[];
                          final heldCount =
                              shipments.where((s) => s.isHeld).length;
                          final repCount = orders
                                  .where((o) =>
                                      o.replacementStatus == 'pending_admin' ||
                                      o.replacementStatus ==
                                          'pending_customer' ||
                                      o.items.any((it) =>
                                          it.stockStatus == 'out_of_stock'))
                                  .length +
                              shipments
                                  .where((s) =>
                                      s.divisionType ==
                                      DivisionSymbol.replacement)
                                  .length;
                          final pendingNotes =
                              notes.where((n) => !n.confirmed).length;

                          return Column(
                            children: [
                              Container(
                                color: T.surface,
                                child: TabBar(
                                  controller: _tabs,
                                  isScrollable: true,
                                  labelColor: AppColors.primary,
                                  unselectedLabelColor: T.muted,
                                  indicatorColor: AppColors.primary,
                                  labelStyle: const TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800),
                                  tabs: [
                                    Tab(
                                      text:
                                          '📊 الرقابة والتنبيهات (${alerts.where((a) => !a.read).length})',
                                    ),
                                    Tab(text: '⏸️ تعليق الشحنات ($heldCount)'),
                                    Tab(text: '♻️ البديلة والناقصة ($repCount)'),
                                    Tab(
                                        text:
                                            '🛵 المناديب والتوصيل ($pendingNotes)'),
                                    Tab(
                                        text:
                                            '🔶 أرقام الطلبات (${orders.length})'),
                                  ],
                                ),
                              ),
                              Expanded(
                                child: TabBarView(
                                  controller: _tabs,
                                  children: [
                                    _OverviewControlView(
                                      ops: _ops,
                                      orders: orders,
                                      shipments: shipments,
                                      sortRecords: sortRecords,
                                      alerts: alerts,
                                      isManager: isManager,
                                      onSelectLocalTab: (i) => _tabs.animateTo(i),
                                    ),
                                    _HeldShipmentsView(
                                      ops: _ops,
                                      shipments: shipments,
                                      onCopy: _copy,
                                    ),
                                    _ReplacementsAndMissingView(
                                      orders: orders,
                                      shipments: shipments,
                                      sortRecords: sortRecords,
                                      onCopy: _copy,
                                    ),
                                    _CourierNotesAndUrgentView(
                                      ops: _ops,
                                      orders: orders,
                                      shipments: shipments,
                                      notes: notes,
                                      isManager: isManager,
                                      staffName: staffName,
                                      onCopy: _copy,
                                    ),
                                    _UnifiedOrderRegistryView(
                                      orders: orders,
                                      shipments: shipments,
                                      sortRecords: sortRecords,
                                      onCopy: _copy,
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          );
                        },
                      );
                    },
                  );
                },
              );
            },
          );
        },
      ),
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. لوحة الرقابة الشاملة (المراحل 1–9 + الأرباح للمدير + تنبيهات الفريق)
// ═══════════════════════════════════════════════════════════════════════════
class _OverviewControlView extends StatelessWidget {
  final ManagerOpsService ops;
  final List<Order> orders;
  final List<SheinShipment> shipments;
  final List<SortingRecord> sortRecords;
  final List<StaffAlertRecord> alerts;
  final bool isManager;
  final ValueChanged<int> onSelectLocalTab;

  const _OverviewControlView({
    required this.ops,
    required this.orders,
    required this.shipments,
    required this.sortRecords,
    required this.alerts,
    required this.isManager,
    required this.onSelectLocalTab,
  });

  @override
  Widget build(BuildContext context) {
    final activeOrders =
        orders.where((o) => o.status != OrderStatus.cancelled).toList();
    final stageNew = activeOrders
        .where((o) =>
            o.status == OrderStatus.unpaid || o.status == OrderStatus.verifying)
        .length;
    final stagePrep =
        shipments.where((s) => s.statusStage == 'division_prep').length;
    final stageOrdered = shipments
        .where(
            (s) => s.statusStage == 'ordered' || s.statusStage == 'tracking')
        .length;
    final stageSaudi = shipments
        .where((s) =>
            s.statusStage == 'saudi_received' ||
            s.milestone == ShippingMilestone.saudiCustoms)
        .length;
    final stageSorting = sortRecords
        .where((r) => r.status == 'sorted' || r.status == 'assigned')
        .length;
    final stageReady =
        sortRecords.where((r) => r.status == 'ready_notify').length;
    final stageDelivered =
        activeOrders.where((o) => o.status == OrderStatus.delivered).length;
    final heldCount = shipments.where((s) => s.isHeld).length;
    final urgentCount =
        shipments.where((s) => s.isUrgentYemen || s.divisionType == DivisionSymbol.urgent).length;

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        const Text('🧭 مسار التشغيل الكامل (المراحل 1 ← 9)',
            style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _StageBox('1-2 طلبات جديدة/تحقق', '$stageNew', const Color(0xFFB26A00),
                onTap: () => adminGo('الطلبات', filter: 'new_verify')),
            _StageBox('3 التقسيم والرفع', '$stagePrep', AppColors.primary,
                onTap: () => adminGo('غرفة المشتريات', subTab: 2)),
            _StageBox('4-5 تم الطلب والتتبع', '$stageOrdered', const Color(0xFF1A56DB),
                onTap: () => adminGo('غرفة المشتريات', subTab: 3)),
            _StageBox('6 واصل السعودية', '$stageSaudi', const Color(0xFF0E7490),
                onTap: () => adminGo('الفرز والتوصيل', subTab: 0)),
            _StageBox('7 قيد الفرز', '$stageSorting', const Color(0xFF6B21A8),
                onTap: () => adminGo('الفرز والتوصيل', subTab: 1)),
            _StageBox('8 جاهز للتسليم', '$stageReady', AppColors.success,
                onTap: () => adminGo('الفرز والتوصيل', subTab: 3)),
            _StageBox('9 تم التوصيل', '$stageDelivered', AppColors.success,
                onTap: () => adminGo('الفرز والتوصيل', subTab: 4)),
            _StageBox('⏸️ معلّقة', '$heldCount', AppColors.danger,
                onTap: () => onSelectLocalTab(1)),
            _StageBox('⚡🔴 عاجل اليمن', '$urgentCount', AppColors.danger,
                onTap: () => onSelectLocalTab(3)),
          ],
        ),
        if (isManager) ...[
          const SizedBox(height: 14),
          StreamBuilder<List<CardTransaction>>(
            stream: ops.watchCardTransactions(),
            builder: (context, txSnap) {
              final txs = txSnap.data ?? const <CardTransaction>[];
              final settings = Get.isRegistered<SettingsService>()
                  ? Get.find<SettingsService>().settings.value
                  : null;
              final fallbackSouth = settings?.usdRateSouth ?? 1570.0;
              final sarPerUsd = settings?.sarPerUsd ?? 3.75;

              double cardBalUsd = 0;
              double topupUsd = 0;
              double topupYer = 0;
              double personalDebtYer = 0;
              double personalRepayYer = 0;
              for (final t in txs) {
                cardBalUsd += t.netCardUsdDelta;
                if (t.type.isTopup) {
                  topupUsd += t.amountUsd;
                  topupYer += t.amountYer;
                }
              }
              final avgRate = (topupUsd > 0 && topupYer > 0)
                  ? (topupYer / topupUsd)
                  : fallbackSouth;
              final sarToYer = avgRate / (sarPerUsd > 0 ? sarPerUsd : 3.75);

              for (final t in txs) {
                final rate = t.computedRateYerPerUsd > 0
                    ? t.computedRateYerPerUsd
                    : avgRate;
                final effYer = t.amountYer > 0
                    ? t.amountYer
                    : (t.amountUsd > 0 ? t.amountUsd * rate : 0.0);
                if (t.type.isPersonalDebtIncrease ||
                    (t.type == CardTxType.bankRefundDeposit &&
                        t.countsAsPersonalDebt)) {
                  personalDebtYer += effYer;
                } else if (t.type.isPersonalRepayment) {
                  personalRepayYer += effYer;
                }
              }
              final netProfitYer = shipments.fold<double>(
                0,
                (s, sh) => (sh.effectiveRevenueSar > 0 || sh.cardChargedUsd > 0)
                    ? s +
                        sh.netProfitYer(
                          sarToYer: sarToYer,
                          fallbackUsdToYer: avgRate,
                        )
                    : s,
              );
              final netPersonalYer = personalDebtYer - personalRepayYer;

              return Container(
                padding: const EdgeInsets.all(13),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.primary.withOpacity(.35)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('💼 الخلاصة المالية للمدير (البطاقة والأرباح)',
                        style: TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: _FinCol(
                            'رصيد البطاقة المتاح',
                            '${cardBalUsd.toStringAsFixed(2)}\$',
                            AppColors.primary,
                          ),
                        ),
                        Expanded(
                          child: _FinCol(
                            'صافي ربح الشحنات',
                            '${netProfitYer.toStringAsFixed(0)} YER',
                            netProfitYer >= 0
                                ? AppColors.success
                                : AppColors.danger,
                          ),
                        ),
                        Expanded(
                          child: _FinCol(
                            netPersonalYer > 0
                                ? 'عليه للمسحوبات'
                                : (netPersonalYer < 0
                                    ? 'له رصيد سداد'
                                    : 'حساب شخصي متوازن'),
                            '${netPersonalYer.abs().toStringAsFixed(0)} YER',
                            netPersonalYer > 0
                                ? AppColors.danger
                                : AppColors.success,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          ),
        ],
        const SizedBox(height: 14),
        Row(
          children: [
            const Text('🔔 تنبيهات الفريق والاستثناءات',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
            const Spacer(),
            Text('${alerts.where((a) => !a.read).length} غير مقروء',
                style: TextStyle(fontSize: 11, color: T.muted)),
          ],
        ),
        const SizedBox(height: 8),
        if (alerts.isEmpty)
          _emptyBox(
            Icons.notifications_none_outlined,
            'لا توجد تنبيهات تشغيلية حالياً',
            'تظهر هنا تلقائياً بلاغات القطع الناقصة، وطلبات البدائل المرسلة من العملاء، والتنبيهات بين الأقسام.',
          ),
        ...alerts.take(40).map((a) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: a.read
                      ? T.border
                      : AppColors.primary.withOpacity(.5),
                ),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    a.read
                        ? Icons.mark_email_read_outlined
                        : Icons.notification_important_outlined,
                    size: 20,
                    color: a.read ? T.muted : AppColors.primary,
                  ),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(a.title,
                            style: TextStyle(
                                fontSize: 12.5,
                                fontWeight: a.read
                                    ? FontWeight.w700
                                    : FontWeight.w900)),
                        if (a.body.isNotEmpty)
                          Text(a.body,
                              style: TextStyle(fontSize: 11, color: T.muted)),
                        if (a.orderNo.isNotEmpty)
                          Text('الطلب: ${a.orderNo}',
                              style: const TextStyle(
                                  fontSize: 10.5,
                                  color: AppColors.primary,
                                  fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                  if (!a.read)
                    TextButton(
                      onPressed: () => ops.markStaffAlertRead(a.id),
                      child: const Text('تمت المراجعة',
                          style: TextStyle(fontSize: 11)),
                    ),
                ],
              ),
            )),
      ],
    );
  }
}

class _StageBox extends StatelessWidget {
  final String label;
  final String val;
  final Color color;
  final VoidCallback? onTap;
  const _StageBox(this.label, this.val, this.color, {this.onTap});

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          width: 116,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
          decoration: BoxDecoration(
            color: T.card,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: color.withOpacity(.4)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(val,
                        style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w900,
                            color: color)),
                  ),
                  if (onTap != null)
                    Icon(Icons.arrow_forward_ios_rounded,
                        size: 11, color: color.withOpacity(.7)),
                ],
              ),
              const SizedBox(height: 2),
              Text(label,
                  style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: T.muted),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis),
            ],
          ),
        ),
      );
}

class _FinCol extends StatelessWidget {
  final String label;
  final String val;
  final Color color;
  const _FinCol(this.label, this.val, this.color);

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 10.5, color: T.muted)),
          const SizedBox(height: 3),
          Text(val,
              style: TextStyle(
                  fontSize: 13, fontWeight: FontWeight.w900, color: color)),
        ],
      );
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. تعليق شحنات شي إن (Hold / Resume)
// ═══════════════════════════════════════════════════════════════════════════
class _HeldShipmentsView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SheinShipment> shipments;
  final void Function(String text, String label) onCopy;

  const _HeldShipmentsView({
    required this.ops,
    required this.shipments,
    required this.onCopy,
  });

  @override
  State<_HeldShipmentsView> createState() => _HeldShipmentsViewState();
}

class _HeldShipmentsViewState extends State<_HeldShipmentsView> {
  Future<void> _holdShipmentDialog() async {
    final active = widget.shipments.where((s) => !s.isHeld).toList();
    if (active.isEmpty) {
      Get.snackbar('تنبيه', 'لا توجد شحنات نشطة للتعليق');
      return;
    }
    SheinShipment selected = active.first;
    final reasonCtrl = TextEditingController();
    const presets = [
      'فحص جمركي مؤقت',
      'تأخر من مستودع شي إن',
      'مراجعة سداد / عميل',
      'انتظار تجميع باقي الأقسام',
    ];

    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) => AlertDialog(
          title: const Text('⏸️ تعليق شحنة شي إن',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DropdownButtonFormField<SheinShipment>(
                  value: selected,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'اختر الشحنة'),
                  items: active
                      .take(60)
                      .map((s) => DropdownMenuItem<SheinShipment>(
                            value: s,
                            child: Text(
                              '${s.sheinOrderNo.isEmpty ? "قسم" : s.sheinOrderNo} · ${s.customerLabel}',
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 12),
                            ),
                          ))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setSt(() => selected = v);
                  },
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: presets
                      .map((p) => ActionChip(
                            label: Text(p, style: const TextStyle(fontSize: 10.5)),
                            onPressed: () => setSt(() => reasonCtrl.text = p),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: reasonCtrl,
                  decoration: const InputDecoration(labelText: 'سبب التعليق'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dctx).pop(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
              onPressed: () async {
                Navigator.of(dctx).pop();
                await widget.ops.toggleShipmentHold(
                  shipment: selected,
                  hold: true,
                  reason: reasonCtrl.text.trim().isEmpty
                      ? 'تعليق مؤقت للمتابعة'
                      : reasonCtrl.text.trim(),
                );
                Get.snackbar('تم التعليق ⏸️',
                    'وُضعت الشحنة في قائمة الشحنات المعلّقة');
              },
              child: const Text('تأكيد التعليق'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final held = widget.shipments.where((s) => s.isHeld).toList();
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Row(
          children: [
            const Expanded(
              child: Text('⏸️ تعليق شحنات شي إن ومتابعتها',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
            ),
            ElevatedButton.icon(
              icon: const Icon(Icons.pause_circle_outline, size: 17),
              label: const Text('تعليق شحنة'),
              onPressed: _holdShipmentDialog,
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (held.isEmpty)
          _emptyBox(
            Icons.pause_presentation_outlined,
            'لا توجد شحنات معلّقة حالياً',
            'عند توقف أي شحنة بالجمارك أو تأخرها عن المسار الطبيعي، سجّل تعليقها هنا لمتابعتها مع الفريق حتى استئنافها.',
          ),
        ...held.map((s) {
          final txt =
              '⏸️ تعليق شحنة شي إن\n🟢 ${s.sheinOrderNo.isEmpty ? "—" : s.sheinOrderNo}\n🟡 تتبع: ${s.trackingNo.isEmpty ? "—" : s.trackingNo}\n👤 ${s.divisionType.emoji} ${s.customerLabel}\n⚠️ السبب: ${s.holdReason}';
          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.danger.withOpacity(.45)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${s.divisionType.emoji} ${s.customerLabel} · ${s.sheinOrderNo.isEmpty ? "بدون GSH" : s.sheinOrderNo}',
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900),
                      ),
                    ),
                    if (s.holdDateLabel.isNotEmpty)
                      Text(s.holdDateLabel,
                          style: TextStyle(fontSize: 11, color: T.muted)),
                  ],
                ),
                const SizedBox(height: 5),
                Text('السبب: ${s.holdReason}',
                    style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: AppColors.danger)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    if (s.trackingNo.isNotEmpty) _chip('🟡 ${s.trackingNo}'),
                    if (s.accountCode.isNotEmpty) _chip('👑 ${s.accountCode}'),
                    _chip('🔢 ${s.sectionPieces} قطعة'),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.success),
                      icon: const Icon(Icons.play_arrow, size: 17),
                      label: const Text('استئناف الشحنة ✓'),
                      onPressed: () async {
                        await widget.ops.toggleShipmentHold(
                            shipment: s, hold: false);
                        Get.snackbar('تم الاستئناف ✓',
                            'أُعيدت الشحنة إلى المسار النشط');
                      },
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.copy, size: 15),
                      label: const Text('نسخ بلاغ التعليق'),
                      onPressed: () =>
                          widget.onCopy(txt, 'تم نسخ بلاغ تعليق الشحنة'),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),
      ],
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. القطع البديلة والناقصة (♻️ بديل + مقترحات بدائل العملاء)
// ═══════════════════════════════════════════════════════════════════════════
class _ReplacementsAndMissingView extends StatelessWidget {
  final List<Order> orders;
  final List<SheinShipment> shipments;
  final List<SortingRecord> sortRecords;
  final void Function(String text, String label) onCopy;

  const _ReplacementsAndMissingView({
    required this.orders,
    required this.shipments,
    required this.sortRecords,
    required this.onCopy,
  });

  @override
  Widget build(BuildContext context) {
    final svc = Get.find<OrderService>();
    final pendingAdminReps =
        orders.where((o) => o.replacementStatus == 'pending_admin').toList();
    final pendingCustReps = orders
        .where((o) =>
            o.replacementStatus == 'pending_customer' ||
            (o.replacementStatus.isEmpty &&
                o.items.any((it) => it.stockStatus == 'out_of_stock')))
        .toList();
    final repShipments = shipments
        .where((s) => s.divisionType == DivisionSymbol.replacement)
        .toList();
    final missingRecs =
        sortRecords.where((r) => r.status == 'missing_reported').toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        const Text('♻️ بدائل العملاء بانتظار اعتماد الإدارة',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        if (pendingAdminReps.isEmpty)
          Text('لا توجد مقترحات بديلة مرسلة من العملاء بانتظار الاعتماد.',
              style: TextStyle(fontSize: 11.5, color: T.muted)),
        ...pendingAdminReps.map((o) {
          final prop = o.replacementProposal;
          final cust = o.receiverName.isNotEmpty
              ? o.receiverName
              : o.address.receiverName;
          final diffSar = (prop['diffSar'] as num?)?.toDouble() ?? 0.0;
          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.primary.withOpacity(.45)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text('${o.orderNo} · $cust',
                          style: const TextStyle(
                              fontSize: 13, fontWeight: FontWeight.w900)),
                    ),
                    TextButton(
                      onPressed: () => Get.to(
                          () => const OrderDetailScreen(),
                          arguments: o.id),
                      child: const Text('تفاصيل الطلب',
                          style: TextStyle(fontSize: 11)),
                    ),
                  ],
                ),
                Text('القطعة الأصلية: ${prop['oldTitle'] ?? '—'}',
                    style: TextStyle(fontSize: 11.5, color: T.muted)),
                Text(
                    'البديل المقترح: ${prop['newTitle'] ?? '—'} (فارق: ${diffSar >= 0 ? "+" : ""}${diffSar.toStringAsFixed(2)} ر.س)',
                    style: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.success),
                        icon: const Icon(Icons.check, size: 16),
                        label: const Text('اعتماد البديل ✓'),
                        onPressed: () async {
                          await svc.resolveCustomerReplacement(
                            order: o,
                            approve: true,
                          );
                          Get.snackbar('تم الاعتماد ♻️',
                              'تم اعتماد البديل وتسوية الفارق للطلب ${o.orderNo}');
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.close,
                            size: 16, color: AppColors.danger),
                        label: const Text('طلب بديل آخر',
                            style: TextStyle(color: AppColors.danger)),
                        onPressed: () async {
                          await svc.resolveCustomerReplacement(
                            order: o,
                            approve: false,
                            adminNote: 'يرجى اختيار بديل آخر متوفر',
                          );
                          Get.snackbar('تم الإشعار',
                              'أُبلغ العميل باختيار بديل آخر');
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),

        const Divider(height: 22),
        Text(
            '⏳ طلبات بانتظار رد العميل بالبديل (${pendingCustReps.length})',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        ...pendingCustReps.map((o) => ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.swap_horiz, color: Color(0xFFB26A00)),
              title: Text(
                  '${o.orderNo} · ${o.receiverName.isNotEmpty ? o.receiverName : o.address.receiverName}',
                  style: const TextStyle(
                      fontSize: 12.5, fontWeight: FontWeight.w800)),
              subtitle: const Text('بانتظار اختيار العميل لرابط بديل',
                  style: TextStyle(fontSize: 11)),
              trailing: TextButton(
                onPressed: () =>
                    Get.to(() => const OrderDetailScreen(), arguments: o.id),
                child: const Text('فتح'),
              ),
            )),

        const Divider(height: 22),
        Text('♻️ أقسام البديل المرفوعة في شي إن (${repShipments.length})',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        ...repShipments.map((s) => ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: const Text('♻️', style: TextStyle(fontSize: 18)),
              title: Text(
                  '${s.customerLabel} · ${s.sheinOrderNo.isEmpty ? "قيد الرفع" : s.sheinOrderNo}',
                  style: const TextStyle(
                      fontSize: 12.5, fontWeight: FontWeight.w800)),
              subtitle: Text(
                  '${s.sectionPieces} قطعة · ${s.statusStageAr}${s.trackingNo.isNotEmpty ? " · ${s.trackingNo}" : ""}',
                  style: const TextStyle(fontSize: 11)),
              trailing: IconButton(
                icon: const Icon(Icons.copy, size: 17),
                onPressed: () => onCopy(
                  ManagerOpsParser.buildOrderedWhatsAppText(s),
                  'تم نسخ بيانات شحنة البديل',
                ),
              ),
            )),

        const Divider(height: 22),
        Text('🧩 ملخص القطع الناقصة (${missingRecs.length})',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        ...missingRecs.map((m) => ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                m.missingRefundedSar > 0
                    ? Icons.check_circle_outline
                    : Icons.report_problem_outlined,
                color: m.missingRefundedSar > 0
                    ? AppColors.success
                    : AppColors.danger,
              ),
              title: Text('${m.customerName} · ${m.orderNo}',
                  style: const TextStyle(
                      fontSize: 12.5, fontWeight: FontWeight.w800)),
              subtitle: Text(
                  '${m.description} ×${m.qty} · ${m.missingRefundedSar > 0 ? "تم الخصم للمحفظة (${m.missingRefundedSar.toStringAsFixed(2)} ر.س)" : "بانتظار خصم المحاسب"}',
                  style: const TextStyle(fontSize: 11)),
            )),
      ],
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. المناديب وملاحظات التوصيل + ⚡🔴 عاجل اليمن
// ═══════════════════════════════════════════════════════════════════════════
class _CourierNotesAndUrgentView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<Order> orders;
  final List<SheinShipment> shipments;
  final List<DeliveryNoteRecord> notes;
  final bool isManager;
  final String staffName;
  final void Function(String text, String label) onCopy;

  const _CourierNotesAndUrgentView({
    required this.ops,
    required this.orders,
    required this.shipments,
    required this.notes,
    required this.isManager,
    required this.staffName,
    required this.onCopy,
  });

  @override
  State<_CourierNotesAndUrgentView> createState() =>
      _CourierNotesAndUrgentViewState();
}

class _CourierNotesAndUrgentViewState
    extends State<_CourierNotesAndUrgentView> {
  String _filter = 'all';

  Future<void> _addNoteDialog() async {
    final activeOrders =
        widget.orders.where((o) => o.status != OrderStatus.cancelled).toList();
    Order? selectedOrder;
    final ordCtrl = TextEditingController();
    final custCtrl = TextEditingController();
    final courierCtrl = TextEditingController();
    final textCtrl = TextEditingController();
    String noteType = 'courier_confirm';

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (sctx) => StatefulBuilder(
        builder: (sctx, setSt) => Padding(
          padding: EdgeInsets.only(
            left: 16,
            right: 16,
            top: 14,
            bottom: MediaQuery.of(sctx).viewInsets.bottom + 16,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('🛵 إضافة ملاحظة توصيل / تأكيد مندوبة المناديب',
                    style:
                        TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900)),
                const SizedBox(height: 10),
                if (activeOrders.isNotEmpty)
                  DropdownButtonFormField<Order>(
                    value: selectedOrder,
                    isExpanded: true,
                    decoration: const InputDecoration(
                        labelText: 'ربط بطلب عميل (اختياري)'),
                    items: activeOrders
                        .take(80)
                        .map((o) => DropdownMenuItem<Order>(
                              value: o,
                              child: Text(
                                '${o.orderNo} — ${o.receiverName.isNotEmpty ? o.receiverName : o.address.receiverName}',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12),
                              ),
                            ))
                        .toList(),
                    onChanged: (o) {
                      if (o == null) return;
                      setSt(() {
                        selectedOrder = o;
                        ordCtrl.text = o.orderNo;
                        custCtrl.text = o.receiverName.isNotEmpty
                            ? o.receiverName
                            : o.address.receiverName;
                        if (o.courierName.isNotEmpty) {
                          courierCtrl.text = o.courierName;
                        }
                      });
                    },
                  ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: noteType,
                  decoration: const InputDecoration(labelText: 'التصنيف'),
                  items: const [
                    DropdownMenuItem(
                        value: 'courier_confirm',
                        child: Text('تأكيد طلبات مندوبة المناديب')),
                    DropdownMenuItem(
                        value: 'delivery_note', child: Text('ملاحظة توصيل')),
                    DropdownMenuItem(
                        value: 'urgent_yemen',
                        child: Text('⚡🔴 عاجل — اليمن')),
                    DropdownMenuItem(
                        value: 'governorate_office',
                        child: Text('مكتب نقل المحافظات')),
                  ],
                  onChanged: (v) =>
                      setSt(() => noteType = v ?? 'courier_confirm'),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: ordCtrl,
                        decoration:
                            const InputDecoration(labelText: 'رقم الطلب'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: custCtrl,
                        decoration:
                            const InputDecoration(labelText: 'اسم العميل'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: courierCtrl,
                  decoration: const InputDecoration(
                      labelText: 'اسم المندوب / مكتب النقل'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: textCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                      labelText: 'نص الملاحظة / تعليمات التوصيل'),
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  icon: const Icon(Icons.save_outlined, size: 17),
                  label: const Text('حفظ الملاحظة'),
                  onPressed: () async {
                    if (textCtrl.text.trim().isEmpty &&
                        ordCtrl.text.trim().isEmpty) {
                      return;
                    }
                    await widget.ops.saveDeliveryNote(DeliveryNoteRecord(
                      id: '',
                      orderId: selectedOrder?.id ?? '',
                      orderNo: ordCtrl.text.trim(),
                      customerName: custCtrl.text.trim(),
                      courierName: courierCtrl.text.trim(),
                      noteType: noteType,
                      noteText: textCtrl.text.trim(),
                      createdBy: widget.staffName,
                      createdAt: DateTime.now(),
                      updatedAt: DateTime.now(),
                    ));
                    if (sctx.mounted) Navigator.of(sctx).pop();
                    Get.snackbar('تم الحفظ ✓', 'أُضيفت الملاحظة لفريق التوصيل');
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = widget.notes.where((n) {
      if (_filter == 'all') return true;
      return n.noteType == _filter;
    }).toList();

    final urgentShips = widget.shipments
        .where((s) => s.isUrgentYemen || s.divisionType == DivisionSymbol.urgent)
        .toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Row(
          children: [
            const Expanded(
              child: Text('🛵 المناديب وملاحظات التوصيل وعاجل اليمن',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
            ),
            ElevatedButton.icon(
              icon: const Icon(Icons.add_comment_outlined, size: 17),
              label: const Text('إضافة ملاحظة'),
              onPressed: _addNoteDialog,
            ),
          ],
        ),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final e in const [
                ('all', 'الكل'),
                ('courier_confirm', 'تأكيد المناديب'),
                ('delivery_note', 'ملاحظة توصيل'),
                ('urgent_yemen', '⚡🔴 عاجل اليمن'),
                ('governorate_office', 'مكاتب المحافظات'),
              ])
                Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: ChoiceChip(
                    label: Text(e.$2, style: const TextStyle(fontSize: 11)),
                    selected: _filter == e.$1,
                    onSelected: (_) => setState(() => _filter = e.$1),
                  ),
                ),
            ],
          ),
        ),
        if (urgentShips.isNotEmpty) ...[
          const SizedBox(height: 10),
          const Text('⚡🔴 شحنات عاجل — اليمن',
              style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w900,
                  color: AppColors.danger)),
          const SizedBox(height: 6),
          ...urgentShips.map((s) => Container(
                margin: const EdgeInsets.only(bottom: 7),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.danger.withOpacity(.45)),
                ),
                child: Row(
                  children: [
                    const Text('⚡🔴', style: TextStyle(fontSize: 16)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${s.customerLabel} · ${s.sheinOrderNo.isEmpty ? "—" : s.sheinOrderNo}',
                            style: const TextStyle(
                                fontSize: 12.5, fontWeight: FontWeight.w900),
                          ),
                          Text(
                            '${s.milestone.labelAr}${s.trackingNo.isNotEmpty ? " · تتبع: ${s.trackingNo}" : ""}',
                            style: TextStyle(fontSize: 11, color: T.muted),
                          ),
                        ],
                      ),
                    ),
                    TextButton(
                      onPressed: () => widget.ops.toggleShipmentUrgentYemen(
                          shipment: s, urgent: !s.isUrgentYemen),
                      child: Text(s.isUrgentYemen ? 'إزالة العاجل' : 'تثبيت',
                          style: const TextStyle(fontSize: 11)),
                    ),
                  ],
                ),
              )),
        ],
        const SizedBox(height: 10),
        if (filtered.isEmpty)
          _emptyBox(
            Icons.note_alt_outlined,
            'لا توجد ملاحظات توصيل مسجلة',
            'تُستخدم هذه القائمة لتأكيدات مندوبة المناديب، وملاحظات التسليم الخاصة، وشحنات عاجل اليمن.',
          ),
        ...filtered.map((n) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: n.confirmed
                      ? AppColors.success.withOpacity(.45)
                      : T.border,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _chip(n.noteTypeAr),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '${n.orderNo} ${n.customerName.isNotEmpty ? "· ${n.customerName}" : ""}',
                          style: const TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w900),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (widget.isManager)
                        IconButton(
                          icon: const Icon(Icons.delete_outline,
                              size: 18, color: AppColors.danger),
                          onPressed: () => widget.ops.deleteDeliveryNote(n.id),
                        ),
                    ],
                  ),
                  if (n.courierName.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text('المندوب / المكتب: ${n.courierName}',
                          style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: AppColors.primary)),
                    ),
                  if (n.noteText.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(n.noteText,
                          style: TextStyle(fontSize: 12, color: T.text)),
                    ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          controlAffinity: ListTileControlAffinity.leading,
                          title: Text(
                            n.confirmed ? 'تم التأكيد ✓' : 'تأكيد المندوبة/المندوب',
                            style: const TextStyle(
                                fontSize: 11.5, fontWeight: FontWeight.w700),
                          ),
                          value: n.confirmed,
                          onChanged: (v) => widget.ops
                              .toggleDeliveryNoteConfirmed(n.id, v ?? false),
                        ),
                      ),
                      IconButton(
                        icon: const Icon(Icons.copy, size: 17),
                        onPressed: () => widget.onCopy(
                          '${n.noteTypeAr}\nالطلب: ${n.orderNo} | ${n.customerName}\nالمندوب: ${n.courierName}\n${n.noteText}',
                          'تم نسخ ملاحظة التوصيل',
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            )),
      ],
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. أرقام الطلبات والبحث الموحد (YS... / GSH... / IMILE... / 👑 / SKU)
// ═══════════════════════════════════════════════════════════════════════════
class _UnifiedOrderRegistryView extends StatefulWidget {
  final List<Order> orders;
  final List<SheinShipment> shipments;
  final List<SortingRecord> sortRecords;
  final void Function(String text, String label) onCopy;

  const _UnifiedOrderRegistryView({
    required this.orders,
    required this.shipments,
    required this.sortRecords,
    required this.onCopy,
  });

  @override
  State<_UnifiedOrderRegistryView> createState() =>
      _UnifiedOrderRegistryViewState();
}

class _UnifiedOrderRegistryViewState extends State<_UnifiedOrderRegistryView> {
  final _qCtrl = TextEditingController();

  @override
  void dispose() {
    _qCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = ManagerOpsParser.normalizeDigits(_qCtrl.text).trim().toLowerCase();

    final shipsByOrderId = <String, List<SheinShipment>>{};
    for (final s in widget.shipments) {
      for (final link in s.linkedItems) {
        if (link.orderId.isNotEmpty) {
          shipsByOrderId.putIfAbsent(link.orderId, () => []).add(s);
        }
      }
    }

    final filteredOrders = widget.orders.where((o) {
      if (q.isEmpty) return true;
      final cust =
          o.receiverName.isNotEmpty ? o.receiverName : o.address.receiverName;
      final phone =
          o.receiverPhone.isNotEmpty ? o.receiverPhone : o.address.phone;
      final linked = shipsByOrderId[o.id] ?? const <SheinShipment>[];
      final hay = [
        o.orderNo,
        cust,
        phone,
        o.trackingNo,
        ...o.items.map((it) => '${it.sku} ${it.goodsId} ${it.title}'),
        ...linked.map(
            (s) => '${s.sheinOrderNo} ${s.trackingNo} ${s.accountCode}'),
      ].join(' ').toLowerCase();
      return hay.contains(q);
    }).toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        TextField(
          controller: _qCtrl,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            prefixIcon: const Icon(Icons.search),
            hintText:
                'ابحث برقم طلب YS، رقم شحنة GSH، تتبع، حساب 👑، هاتف، أو آخر 4 SKU...',
            suffixIcon: _qCtrl.text.isNotEmpty
                ? IconButton(
                    icon: const Icon(Icons.clear, size: 18),
                    onPressed: () {
                      _qCtrl.clear();
                      setState(() {});
                    },
                  )
                : null,
          ),
        ),
        const SizedBox(height: 10),
        if (filteredOrders.isEmpty)
          _emptyBox(
            Icons.manage_search,
            'لا توجد نتائج مطابقة',
            'جرّب البحث برقم الطلب (مثل YS26)، أو رقم الشحنة GSH، أو آخر 4 أرقام من التتبع أو كود المنتج SKU.',
          ),
        ...filteredOrders.take(60).map((o) {
          final cust = o.receiverName.isNotEmpty
              ? o.receiverName
              : o.address.receiverName;
          final linked = shipsByOrderId[o.id] ?? const <SheinShipment>[];
          final sortedCount = widget.sortRecords
              .where((r) => r.orderId == o.id && r.status != 'missing_reported')
              .fold<int>(0, (sum, r) => sum + r.qty);
          final totalPieces =
              o.items.fold<int>(0, (sum, it) => sum + it.qty);

          final copySummary = [
            '🔶 ${o.orderNo} | $cust',
            'الحالة: ${o.status.labelAr} (${o.milestone.shortAr})',
            if (o.trackingNo.isNotEmpty) 'تتبع: ${o.trackingNo}',
            if (linked.isNotEmpty)
              'أقسام شي إن: ${linked.map((s) => "${s.divisionType.emoji}${s.sheinOrderNo.isEmpty ? "" : s.sheinOrderNo}").join(" / ")}',
          ].join('\n');

          return Container(
            margin: const EdgeInsets.only(bottom: 9),
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: T.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 7, vertical: 3),
                      decoration: BoxDecoration(
                        color: Color(o.status.colorValue).withOpacity(.14),
                        borderRadius: BorderRadius.circular(7),
                      ),
                      child: Text(
                        o.orderNo,
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w900,
                          color: Color(o.status.colorValue),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(cust,
                          style: const TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w900),
                          overflow: TextOverflow.ellipsis),
                    ),
                    Text('$sortedCount / $totalPieces قطعة',
                        style: TextStyle(fontSize: 11, color: T.muted)),
                  ],
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    _chip(o.status.labelAr),
                    _chip(o.milestone.labelAr),
                    if (o.trackingNo.isNotEmpty) _chip('🟡 ${o.trackingNo}'),
                    ...linked.map((s) => _chip(
                        '${s.divisionType.emoji} ${s.sheinOrderNo.isEmpty ? "قيد الرفع" : s.sheinOrderNo}${s.accountCode.isNotEmpty ? " (${s.accountCode})" : ""}')),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    OutlinedButton.icon(
                      icon: const Icon(Icons.copy, size: 15),
                      label: const Text('نسخ البطاقة'),
                      onPressed: () =>
                          widget.onCopy(copySummary, 'تم نسخ بيانات ${o.orderNo}'),
                    ),
                    const SizedBox(width: 8),
                    TextButton.icon(
                      icon: const Icon(Icons.open_in_new, size: 15),
                      label: const Text('فتح الطلب'),
                      onPressed: () => Get.to(
                          () => const OrderDetailScreen(),
                          arguments: o.id),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),
      ],
    );
  }
}

Widget _chip(String t) => Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: T.soft,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(t,
          style: TextStyle(
              fontSize: 10.5, fontWeight: FontWeight.w700, color: T.text)),
    );

Widget _emptyBox(IconData icon, String title, String desc) => Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: T.border),
      ),
      child: Column(
        children: [
          Icon(icon, size: 38, color: T.muted),
          const SizedBox(height: 8),
          Text(title,
              style: TextStyle(
                  fontSize: 13, fontWeight: FontWeight.w800, color: T.text)),
          const SizedBox(height: 4),
          Text(desc,
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 11, color: T.muted)),
        ],
      ),
    );
