import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/models/currency.dart';
import '../../core/models/manager_ops.dart';
import '../../core/models/order.dart';
import '../../core/services/auth_service.dart';
import '../../core/services/connectivity_service.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/services/offline_sorting_cache.dart';
import '../../core/services/pricing_service.dart';
import '../../core/services/order_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/seloo_barcode_scanner.dart';
import '../../core/services/product_scan_resolver.dart';
import '../../core/widgets/product_scan_matches_sheet.dart';
import '../../core/widgets/item_thumb.dart';
import '../../core/widgets/seloo_cached_image.dart';
import '../../core/widgets/signature_pad_widget.dart';
import 'admin_shell.dart';
import 'role_guard.dart';

/// مصنع الفرز والتجميع والتبليغ والتوصيل (المراحل 6 إلى 9):
/// 1) تحضيرات أولية للفرز (المرحلة 6 — شحنات السعودية + شحن المحافظات)
/// 2) قيد الفرز والباركود (المرحلة 7 — مُرسل + مُفرِز + كشف الفرز + كرت الفرز)
/// 3) المُجمّع والقطع الناقصة (المرحلة 7ج — تجميع الكيس + بلاغ وخصم الناقص)
/// 4) تم التجهيز والتبليغ (المرحلة 8 — فريق خدمة العملاء)
/// 5) تم التوصيل وكشف التحصيل (المرحلة 9 — المندوب + السند + التوقيع الإلكتروني)
class SortingFulfillmentTab extends StatefulWidget {
  const SortingFulfillmentTab({super.key});

  @override
  State<SortingFulfillmentTab> createState() => _SortingFulfillmentTabState();
}

class _SortingFulfillmentTabState extends State<SortingFulfillmentTab>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 6, vsync: this);
  late final ManagerOpsService _ops = Get.isRegistered<ManagerOpsService>()
      ? Get.find<ManagerOpsService>()
      : Get.put(ManagerOpsService(), permanent: true);
  Worker? _navWorker;

  @override
  void initState() {
    super.initState();
    _syncNavSubTab();
    if (Get.isRegistered<AdminNav>()) {
      _navWorker = ever<int>(Get.find<AdminNav>().navNonce, (_) => _syncNavSubTab());
    }
  }

  void _syncNavSubTab() {
    if (!Get.isRegistered<AdminNav>()) return;
    final nav = Get.find<AdminNav>();
    if (nav.label.value != 'الفرز والتوصيل') return;
    final sub = nav.subTab.value;
    if (sub >= 0 && sub < _tabs.length && _tabs.index != sub) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _tabs.index != sub) _tabs.animateTo(sub);
      });
    }
  }

  @override
  void dispose() {
    _navWorker?.dispose();
    _tabs.dispose();
    super.dispose();
  }

  Future<String> _pickCompressedImage() async {
    final x = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      imageQuality: 45,
      maxWidth: 960,
    );
    if (x == null) return '';
    final bytes = await x.readAsBytes();
    final mime =
        x.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    return 'data:$mime;base64,${base64Encode(bytes)}';
  }

  void _copy(String text, String label) {
    Clipboard.setData(ClipboardData(text: text));
    Get.snackbar('تم النسخ ✓', label, duration: const Duration(seconds: 2));
  }

  void _zoomImage(BuildContext ctx, String url, String title) {
    showDialog<void>(
      context: ctx,
      builder: (dctx) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AppBar(
              backgroundColor: Colors.black,
              foregroundColor: Colors.white,
              title: Text(title, style: const TextStyle(fontSize: 12.5)),
              leading: IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(dctx).pop(),
              ),
            ),
            SizedBox(
              height: MediaQuery.of(dctx).size.height * 0.72,
              width: double.infinity,
              child: InteractiveViewer(
                minScale: 0.7,
                maxScale: 5.0,
                child: SelooCachedImage(url: url, fit: BoxFit.contain),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    final isManager = auth.isManager;
    final canAccounting =
        isManager || auth.hasAnyRole(const ['accounting', 'owner']);
    final canGovShipping =
        isManager || auth.hasAnyRole(const ['gov_shipping', 'shipping']);
    final staffName = (auth.user.value?.displayName ?? '').trim().isNotEmpty
        ? auth.user.value!.displayName
        : (auth.user.value?.email ?? '');

    return RoleGuard(
      allow: const [
        'manager',
        'shipping',
        'sorter',
        'consolidator',
        'gov_shipping',
        'courier',
        'support',
        'accounting',
      ],
      child: StreamBuilder<List<SheinShipment>>(
        stream: _ops.watchShipments(),
        builder: (context, shipSnap) {
          final shipments = (shipSnap.data != null && shipSnap.data!.isNotEmpty)
              ? shipSnap.data!
              : OfflineSortingCache.loadShipmentsSnapshot();
          return StreamBuilder<List<SortingRecord>>(
            stream: _ops.watchSortingRecords(),
            builder: (context, sortSnap) {
              final liveRecords = (sortSnap.data != null && sortSnap.data!.isNotEmpty)
                  ? sortSnap.data!
                  : OfflineSortingCache.loadRecordsSnapshot();
              final queuedOffline = OfflineSortingCache.loadSortQueue();
              final records = <SortingRecord>[
                ...queuedOffline,
                ...liveRecords,
              ];
              return StreamBuilder<List<Order>>(
                stream: allOrdersStream(limit: 200),
                builder: (context, ordSnap) {
                  final orders = ordSnap.data ?? const <Order>[];
                  return StreamBuilder<List<DeliveryCollectionRecord>>(
                    stream: _ops.watchDeliveryCollections(),
                    builder: (context, delSnap) {
                      final collections =
                          delSnap.data ?? const <DeliveryCollectionRecord>[];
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
                                  fontSize: 11.5, fontWeight: FontWeight.w800),
                              tabs: [
                                Tab(
                                  text:
                                      '📦 تحضيرات الفرز (${shipments.where((s) => s.statusStage == 'saudi_received' || s.milestone == ShippingMilestone.saudiCustoms || s.milestone == ShippingMilestone.yemenArrival).length})',
                                ),
                                Tab(
                                  text:
                                      '⚙️ الفرز والباركود (${records.where((r) => r.status == 'sorted' || r.status == 'assigned').length})',
                                ),
                                Tab(
                                  text:
                                      '🧺 المُجمّع والناقص (${records.where((r) => r.status == 'missing_reported').length})',
                                ),
                                Tab(
                                  text:
                                      '📣 التجهيز والتبليغ (${records.where((r) => r.status == 'ready_notify').length})',
                                ),
                                Tab(
                                  text:
                                      '🛵 التوصيل والتحصيل (${collections.length})',
                                ),
                                Tab(
                                  text:
                                      '🚛 رحلات KSA (${shipments.where((s) => s.ksaShippingStatus == "in_transit_to_yemen").length})',
                                ),
                              ],
                            ),
                          ),
                          Expanded(
                            child: TabBarView(
                              controller: _tabs,
                              children: [
                                _Stage6PrepView(
                                  ops: _ops,
                                  shipments: shipments,
                                  records: records,
                                  isManager: isManager,
                                  canGovShipping: canGovShipping,
                                  onCopy: _copy,
                                  onZoom: _zoomImage,
                                  onOpenKsaTrips: () => _tabs.animateTo(5),
                                ),
                                _Stage7SorterView(
                                  ops: _ops,
                                  shipments: shipments,
                                  records: records,
                                  orders: orders,
                                  isManager: isManager,
                                  staffName: staffName,
                                  onCopy: _copy,
                                ),
                                _Stage7ConsolidatorView(
                                  ops: _ops,
                                  records: records,
                                  orders: orders,
                                  isManager: isManager,
                                  canAccounting: canAccounting,
                                  pickImage: _pickCompressedImage,
                                  onCopy: _copy,
                                  onZoom: _zoomImage,
                                ),
                                _Stage8NotifyView(
                                  ops: _ops,
                                  records: records,
                                  orders: orders,
                                  onCopy: _copy,
                                ),
                                _Stage9DeliveryView(
                                  ops: _ops,
                                  collections: collections,
                                  orders: orders,
                                  isManager: isManager,
                                  canAccounting: canAccounting,
                                  staffName: staffName,
                                  pickImage: _pickCompressedImage,
                                  onCopy: _copy,
                                  onZoom: _zoomImage,
                                ),
                                _KsaToHqTripsView(
                                  ops: _ops,
                                  shipments: shipments,
                                  staffName: staffName,
                                  canAccounting: canAccounting,
                                  pickImage: _pickCompressedImage,
                                  onZoom: _zoomImage,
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
      ),
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. المرحلة 6: تحضيرات أولية للفرز (شحنات السعودية + إسناد لمفرز)
// ═══════════════════════════════════════════════════════════════════════════
class _Stage6PrepView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SheinShipment> shipments;
  final List<SortingRecord> records;
  final bool isManager;
  final bool canGovShipping;
  final void Function(String text, String label) onCopy;
  final void Function(BuildContext ctx, String url, String title) onZoom;
  final VoidCallback? onOpenKsaTrips;

  const _Stage6PrepView({
    required this.ops,
    required this.shipments,
    required this.records,
    required this.isManager,
    required this.canGovShipping,
    required this.onCopy,
    required this.onZoom,
    this.onOpenKsaTrips,
  });

  @override
  State<_Stage6PrepView> createState() => _Stage6PrepViewState();
}

class _Stage6PrepViewState extends State<_Stage6PrepView> {
  bool _showAllInTransit = false;
  String _couponFilter = 'الكل';
  final TextEditingController _shipSearchCtrl = TextEditingController();
  String _shipQuery = '';

  @override
  void dispose() {
    _shipSearchCtrl.dispose();
    super.dispose();
  }

  String _last4(String raw) => ManagerOpsParser.extractSkuLast4(raw);

  Future<void> _scanShipmentForDispatch() async {
    final raw = await SelooBarcodeScannerSheet.scanSingle(
      context,
      title: '📷 مسح باركود الشحنة للإسناد السريع',
      subtitle: 'امسح باركود التتبع أو GSH أو آخر 4 أرقام لفتح قائمة العملاء والأقسام بالداخل',
    );
    if (raw == null || raw.trim().isEmpty || !mounted) return;
    final norm = ManagerOpsParser.normalizeDigits(raw.trim()).toLowerCase();
    _shipSearchCtrl.text = norm;
    setState(() => _shipQuery = norm);

    final matchedShip = widget.shipments.cast<SheinShipment?>().firstWhere(
      (s) =>
          s != null &&
          (s.trackingNo.toLowerCase() == norm ||
              _last4(s.trackingNo).toLowerCase() == norm ||
              s.sheinOrderNo.toLowerCase() == norm ||
              s.trackingNo.toLowerCase().contains(norm)),
      orElse: () => null,
    );
    if (matchedShip != null && mounted) {
      await _openShipmentDispatchSheet(matchedShip);
      return;
    }
    final matches = ProductScanResolver.resolve(norm, widget.shipments);
    if (matches.isNotEmpty && mounted) {
      await _openShipmentDispatchSheet(matches.first.shipment);
      return;
    }
    Get.snackbar('لم يتم العثور على شحنة مطابقة', 'الكود: $norm');
  }

  Future<void> _openShipmentDispatchSheet(SheinShipment s) async {
    final ctrl = TextEditingController(text: s.assignedSorterName);
    const presets = ['Apolich', 'ريان', 'مفرز 3', 'مكتب تعز'];
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (bctx) => StatefulBuilder(
        builder: (bctx, setSt) => Padding(
          padding: EdgeInsets.only(
            left: 16,
            right: 16,
            top: 14,
            bottom: MediaQuery.of(bctx).viewInsets.bottom + 18,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const Icon(Icons.qr_code_2, color: AppColors.primary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'الشحنة ${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo} (تتبع: ${_last4(s.trackingNo)})',
                        style: const TextStyle(
                            fontSize: 14, fontWeight: FontWeight.w900),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  '${s.divisionType.emoji} ${s.divisionType.labelAr} · ${s.sectionPieces} قطع'
                  '${s.couponCode.isNotEmpty ? " · كوبون: ${s.couponCode}" : ""}',
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
                const SizedBox(height: 10),
                if (s.linkedItems.isNotEmpty) ...[
                  const Text('👥 العملاء والأقسام داخل الشحنة:',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: T.card,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: T.border),
                    ),
                    child: Column(
                      children: s.linkedItems
                          .map((it) => Padding(
                                padding: const EdgeInsets.symmetric(vertical: 3),
                                child: Row(
                                  children: [
                                    ItemThumb(
                                      url: it.imageUrl,
                                      goodsId: it.goodsId,
                                      size: 36,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            '${it.customerName} (${it.orderNo})',
                                            style: const TextStyle(
                                                fontSize: 11.5,
                                                fontWeight: FontWeight.w800),
                                          ),
                                          Text(
                                            '${it.title} ×${it.qty}',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                                fontSize: 10.5, color: T.muted),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ))
                          .toList(),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                const Text('⚡ إسناد بنقرة واحدة لمفرز:',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: presets
                      .map((name) => ActionChip(
                            avatar: const Icon(Icons.person_add_alt_1, size: 14),
                            label: Text(name,
                                style: const TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w700)),
                            onPressed: () => setSt(() => ctrl.text = name),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: ctrl,
                  decoration: const InputDecoration(
                    labelText: 'اسم المفرز المعيَّن',
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton.icon(
                        icon: const Icon(Icons.assignment_turned_in_outlined,
                            size: 17),
                        label: const Text('إسناد الشحنة للمفرز ✓'),
                        onPressed: () async {
                          final sorter = ctrl.text.trim();
                          if (sorter.isEmpty) {
                            Get.snackbar('تنبيه', 'اختر أو أدخل اسم المفرز أولاً');
                            return;
                          }
                          await widget.ops.assignShipmentToSorter(
                            shipment: s,
                            sorterName: sorter,
                          );
                          if (bctx.mounted) Navigator.of(bctx).pop();
                          Get.snackbar('تم الإسناد ✓',
                              'أُسندت الشحنة إلى $sorter وأُرسل التنبيه');
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  String _saudiDispatchText(SheinShipment s) {
    final t4 = _last4(s.trackingNo);
    final b = StringBuffer();
    b.writeln('📦 تحضيرات أولية للفرز — واصل للسعودية 🇸🇦');
    b.writeln('🟢 الشحنة: ${s.sheinOrderNo.isEmpty ? "—" : s.sheinOrderNo}');
    b.writeln(
        '🟡 رقم التتبع: ${s.trackingNo.isEmpty ? "—" : s.trackingNo}${t4.isNotEmpty ? " (آخر 4: $t4)" : ""}');
    b.writeln('🔢 عدد القطع: ${s.sectionPieces}');
    if (s.accountCode.isNotEmpty) b.writeln('♕𐩢 الحساب: ${s.accountCode}');
    if (s.saudiReceivedDate.isNotEmpty || s.trackingDateLabel.isNotEmpty) {
      b.writeln(
          '📆 تاريخ الاستلام: ${s.saudiReceivedDate.isNotEmpty ? s.saudiReceivedDate : s.trackingDateLabel}');
    }
    b.writeln('👤 القسم: ${s.divisionType.emoji} ${s.customerLabel}');
    if (s.govShippingOffice.isNotEmpty || s.govWaybillNo.isNotEmpty) {
      b.writeln(
          '🚌 مكتب المحافظات: ${s.govShippingOffice.isEmpty ? "—" : s.govShippingOffice}${s.govWaybillNo.isNotEmpty ? " · بوليصة: ${s.govWaybillNo}" : ""}');
    }
    if (s.linkedItems.isNotEmpty) {
      final byOrder = <String, List<ShipmentItemLink>>{};
      for (final item in s.linkedItems) {
        byOrder.putIfAbsent('${item.customerName} (${item.orderNo})', () => []).add(item);
      }
      b.writeln('📋 طلبات العملاء داخل الشحنة:');
      byOrder.forEach((k, items) {
        final count = items.fold<int>(0, (sum, i) => sum + i.qty);
        b.writeln('• $k — $count قطعة');
      });
    }
    if (s.assignedSorterName.isNotEmpty) {
      b.writeln('⚙️ المفرز المسند: ${s.assignedSorterName}');
    }
    return b.toString().trim();
  }

  Future<void> _govShippingDialog(SheinShipment s) async {
    final officeCtrl = TextEditingController(text: s.govShippingOffice);
    final waybillCtrl = TextEditingController(text: s.govWaybillNo);
    const offices = [
      'أبو هادي للشحن',
      'الراجحي للنقل',
      'النجم السريع',
      'الهدى للنقل',
      'صنعاء / عدن السريع',
    ];
    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) => AlertDialog(
          title: const Text('🚌 شحن المحافظات — مكتب وبوليصة',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: offices
                      .map((o) => ActionChip(
                            label: Text(o, style: const TextStyle(fontSize: 10.5)),
                            onPressed: () => setSt(() => officeCtrl.text = o),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: officeCtrl,
                  decoration: const InputDecoration(labelText: 'اسم مكتب النقل / الشحن'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: waybillCtrl,
                  decoration: const InputDecoration(labelText: 'رقم البوليصة / السند'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dctx).pop(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton.icon(
              icon: const Icon(Icons.save_outlined, size: 16),
              label: const Text('حفظ شحن المحافظات'),
              onPressed: () async {
                Navigator.of(dctx).pop();
                await widget.ops.updateGovShippingDetails(
                  shipment: s,
                  officeName: officeCtrl.text.trim(),
                  waybillNo: waybillCtrl.text.trim(),
                );
                Get.snackbar('تم الحفظ ✓', 'تحديث بيانات مكتب المحافظات للشحنة');
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _assignSorterDialog(SheinShipment s) async {
    final ctrl = TextEditingController(text: s.assignedSorterName);
    final dateCtrl = TextEditingController(
      text: s.saudiReceivedDate.isNotEmpty
          ? s.saudiReceivedDate
          : '${DateTime.now().day}/${DateTime.now().month}/${DateTime.now().year}',
    );
    const presets = ['Apolich', 'ريان', 'مفرز 3', 'مكتب تعز'];

    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) => AlertDialog(
          title: const Text('إسناد الشحنة لمفرز (المرحلة 7)',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'الشحنة: ${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo} · التتبع آخر 4: ${_last4(s.trackingNo)}',
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: presets
                      .map((name) => ActionChip(
                            label: Text(name,
                                style: const TextStyle(fontSize: 11)),
                            onPressed: () => setSt(() => ctrl.text = name),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: ctrl,
                  decoration: const InputDecoration(
                    labelText: 'اسم المفرز أو جروب الفرز',
                    hintText: 'مثال: Apolich أو ريان',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: dateCtrl,
                  decoration: const InputDecoration(
                    labelText: 'تاريخ الاستلام في السعودية (اختياري)',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dctx).pop(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton.icon(
              icon: const Icon(Icons.assignment_ind_outlined, size: 17),
              label: const Text('إسناد للفرز'),
              onPressed: () async {
                final sorter = ctrl.text.trim();
                if (sorter.isEmpty) return;
                Navigator.of(dctx).pop();
                await widget.ops.assignShipmentToSorter(
                  shipment: s,
                  sorterName: sorter,
                  saudiReceivedDate: dateCtrl.text.trim(),
                );
                Get.snackbar('تم الإسناد ✓', 'أُسندت الشحنة إلى $sorter');
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final saudiList = widget.shipments.where((s) {
      if (_showAllInTransit) {
        return s.statusStage == 'saudi_received' ||
            s.statusStage == 'tracking' ||
            s.statusStage == 'ordered';
      }
      return s.statusStage == 'saudi_received' ||
          s.milestone == ShippingMilestone.saudiCustoms ||
          s.milestone == ShippingMilestone.yemenArrival;
    }).toList();

    String shipCouponTag(SheinShipment sh) =>
        sh.couponCode.isNotEmpty ? sh.couponCode : sh.couponLabel;
    final couponTags = <String>[
      'الكل',
      ...saudiList
          .map(shipCouponTag)
          .where((t) => t.isNotEmpty)
          .toSet(),
    ];
    final activeCoupon =
        couponTags.contains(_couponFilter) ? _couponFilter : 'الكل';
    final couponFiltered = activeCoupon == 'الكل'
        ? saudiList
        : saudiList.where((sh) => shipCouponTag(sh) == activeCoupon).toList();
    final sq = ManagerOpsParser.normalizeDigits(_shipQuery).trim().toLowerCase();
    final filteredSaudi = sq.isEmpty
        ? couponFiltered
        : couponFiltered.where((sh) {
            final t4 = _last4(sh.trackingNo).toLowerCase();
            return sh.trackingNo.toLowerCase().contains(sq) ||
                (t4.isNotEmpty && sq.endsWith(t4)) ||
                sh.sheinOrderNo.toLowerCase().contains(sq) ||
                sh.customerLabel.toLowerCase().contains(sq) ||
                sh.couponCode.toLowerCase().contains(sq) ||
                sh.linkedItems.any((li) =>
                    li.sku.toLowerCase().contains(sq) ||
                    li.orderNo.toLowerCase().contains(sq));
          }).toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: T.card,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: T.border),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('📦 تحضيرات أولية للفرز (السعودية ← تعز)',
                        style: TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900)),
                    const SizedBox(height: 3),
                    Text(
                      'تجهيز أقسام الشحنات الواصلة، تسجيل رقم التتبع، وإبلاغ المكتب وإسنادها للمفرزين.',
                      style: TextStyle(fontSize: 11, color: T.muted),
                    ),
                  ],
                ),
              ),
              FilterChip(
                label: const Text('كل الشحنات النشطة',
                    style: TextStyle(fontSize: 10.5)),
                selected: _showAllInTransit,
                onSelected: (v) => setState(() => _showAllInTransit = v),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        Container(
          margin: const EdgeInsets.only(bottom: 8),
          child: Row(
            children: [
              Expanded(
                flex: 3,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 11),
                  ),
                  icon: const Icon(Icons.qr_code_scanner, size: 18),
                  label: const Text(
                    '📷 مسح باركود للإسناد السريع',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
                  ),
                  onPressed: _scanShipmentForDispatch,
                ),
              ),
              if (widget.onOpenKsaTrips != null) ...[
                const SizedBox(width: 8),
                Expanded(
                  flex: 2,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 6),
                    ),
                    icon: const Icon(Icons.local_shipping_outlined, size: 17),
                    label: const Text(
                      '🚛 رحلات KSA',
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900),
                    ),
                    onPressed: widget.onOpenKsaTrips,
                  ),
                ),
              ],
            ],
          ),
        ),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _shipSearchCtrl,
                decoration: InputDecoration(
                  hintText: '🔍 ابحث أو امسح باركود التتبع (IMILE / GSH / SKU)',
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                  suffixIcon: _shipQuery.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.close, size: 17),
                          onPressed: () {
                            _shipSearchCtrl.clear();
                            setState(() => _shipQuery = '');
                          },
                        )
                      : null,
                ),
                onChanged: (v) => setState(() => _shipQuery = v),
              ),
            ),
            const SizedBox(width: 8),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
              ),
              icon: const Icon(Icons.qr_code_scanner, size: 18),
              label: const Text('كاميرا',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
              onPressed: () async {
                final raw = await SelooBarcodeScannerSheet.scanSingle(
                  context,
                  title: '📷 مسح باركود الشحنة الواصلة',
                  subtitle: 'امسح باركود IMILE أو GSH أو القطعة لمطابقتها فوراً',
                );
                if (raw != null && raw.trim().isNotEmpty && mounted) {
                  final norm = ManagerOpsParser.normalizeDigits(raw.trim());
                  _shipSearchCtrl.text = norm;
                  setState(() => _shipQuery = norm);

                  // باركود منتج؟ اعرض القطعة ولمن، بدل تركه بلا نتيجة في البحث
                  final matches =
                      ProductScanResolver.resolve(norm, widget.shipments);
                  if (matches.isNotEmpty && mounted) {
                    await ProductScanMatchesSheet.show(
                      context,
                      rawCode: norm,
                      matches: matches,
                    );
                  }
                }
              },
            ),
          ],
        ),
        const SizedBox(height: 8),
        if (couponTags.length > 1) ...[
          Row(
            children: [
              const Text('🎟️ صواني الكوبونات:',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
              const Spacer(),
              if (activeCoupon != 'الكل')
                OutlinedButton.icon(
                  icon: const Icon(Icons.content_copy, size: 14),
                  label: Text('كشف $activeCoupon',
                      style: const TextStyle(fontSize: 11)),
                  onPressed: () => widget.onCopy(
                    ManagerOpsParser.buildCouponSortManifestText(
                      couponLabel: activeCoupon,
                      shipments: filteredSaudi,
                      records: widget.records,
                    ),
                    'تم نسخ كشف فرز كوبون $activeCoupon ✓',
                  ),
                ),
            ],
          ),
          const SizedBox(height: 4),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: couponTags.map((tag) {
                final count = tag == 'الكل'
                    ? saudiList.length
                    : saudiList.where((sh) => shipCouponTag(sh) == tag).length;
                return Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: ChoiceChip(
                    label: Text(
                      tag == 'الكل' ? 'الكل ($count)' : '🎟️ $tag ($count)',
                      style: const TextStyle(fontSize: 11),
                    ),
                    selected: activeCoupon == tag,
                    onSelected: (_) => setState(() => _couponFilter = tag),
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 8),
        ],
        if (filteredSaudi.isEmpty)
          _emptyBox(
            Icons.flight_land_outlined,
            'لا توجد شحنات واصلة للسعودية حالياً',
            'عند تحويل أي شحنة من «غرفة المشتريات ← المتابعة» إلى السعودية ستظهر هنا تلقائياً، أو فعّل «كل الشحنات النشطة».',
          ),
        ...filteredSaudi.map((s) {
          final t4 = _last4(s.trackingNo);
          final sortedCount = widget.records
              .where((r) => r.shipmentId == s.id && r.status != 'missing_reported')
              .fold<int>(0, (sum, r) => sum + r.qty);

          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: s.assignedSorterName.isNotEmpty
                    ? AppColors.success.withOpacity(.45)
                    : T.border,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withOpacity(.1),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        t4.isEmpty ? 'بلا تتبع' : 'تتبع: $t4',
                        style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primary),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '${s.divisionType.emoji} ${s.customerLabel} · ${s.sheinOrderNo.isEmpty ? "بدون GSH" : s.sheinOrderNo}',
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    if (s.assignedSorterName.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.success.withOpacity(.14),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          'مفرز: ${s.assignedSorterName}',
                          style: const TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              color: AppColors.success),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    _chip('🔢 ${s.sectionPieces} قطع (المفروز $sortedCount)'),
                    if (s.couponCode.isNotEmpty || s.couponLabel.isNotEmpty)
                      _chip('🎟️ ${s.couponCode.isNotEmpty ? s.couponCode : s.couponLabel}'),
                    if (s.accountCode.isNotEmpty) _chip('👑 ${s.accountCode}'),
                    if (s.trackingNo.isNotEmpty) _chip('🟡 ${s.trackingNo}'),
                    if (s.govShippingOffice.isNotEmpty)
                      _chip('🚌 ${s.govShippingOffice}'),
                    if (s.govWaybillNo.isNotEmpty)
                      _chip('📄 بوليصة ${s.govWaybillNo}'),
                    _chip(s.milestone.labelAr),
                    if (s.ksaStatusBadgeAr.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: (s.ksaShippingStatus == 'hq_received'
                                  ? AppColors.success
                                  : T.warning)
                              .withOpacity(.14),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          s.ksaStatusBadgeAr,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w900,
                            color: s.ksaShippingStatus == 'hq_received'
                                ? AppColors.success
                                : T.warning,
                          ),
                        ),
                      ),
                    if (s.ksaShippingCostSar > 0)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.primary.withOpacity(.12),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          '💸 نقل KSA: ${s.ksaShippingCostSar.toStringAsFixed(2)} ر.س'
                          '${s.ksaCostPerPieceSar > 0 ? " (${s.ksaCostPerPieceSar.toStringAsFixed(2)}/قطعة)" : ""}',
                          style: const TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                  ],
                ),
                if (s.linkedItems.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: T.soft,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'طلبات العملاء داخل الشحنة (${s.linkedItems.length} بند):',
                          style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: T.text),
                        ),
                        const SizedBox(height: 4),
                        ...s.linkedItems.map((it) => Padding(
                              padding: const EdgeInsets.only(bottom: 2),
                              child: Text(
                                '• ${it.customerName} (${it.orderNo}) — ${it.title} × ${it.qty} ${it.sku.isNotEmpty ? "[${_last4(it.sku)}]" : ""}',
                                style: TextStyle(fontSize: 11, color: T.muted),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            )),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      icon: const Icon(Icons.assignment_ind_outlined, size: 16),
                      label: Text(s.assignedSorterName.isEmpty
                          ? 'إسناد لمفرز'
                          : 'تغيير المفرز'),
                      onPressed: () => _assignSorterDialog(s),
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.copy_all_outlined, size: 16),
                      label: const Text('نسخ بلاغ الإرسال'),
                      onPressed: () => widget.onCopy(
                        _saudiDispatchText(s),
                        'تم نسخ بيانات تحضير الفرز للإرسال',
                      ),
                    ),
                    if (widget.canGovShipping)
                      OutlinedButton.icon(
                        icon: const Icon(Icons.directions_bus_outlined, size: 16),
                        label: const Text('مكتب المحافظات'),
                        onPressed: () => _govShippingDialog(s),
                      ),
                    if (s.trackingImageUrl.isNotEmpty)
                      OutlinedButton.icon(
                        icon: const Icon(Icons.image_outlined, size: 16),
                        label: const Text('صورة التتبع'),
                        onPressed: () => widget.onZoom(
                            context, s.trackingImageUrl, 'تتبع ${s.sheinOrderNo}'),
                      ),
                    if (widget.isManager)
                      OutlinedButton.icon(
                        icon: const Icon(Icons.undo_outlined, size: 16),
                        label: const Text('إرجاع للمتابعة'),
                        onPressed: () async {
                          final reason = await _askReasonAndConfirm(
                            context,
                            title: 'إرجاع الشحنة للمتابعة',
                            message: 'سيتم إرجاع الشحنة إلى مرحلة «المتابعة بالسعودية».',
                            confirmLabel: 'تأكيد الإرجاع',
                          );
                          if (reason == null) return;
                          await widget.ops.revertShipmentStage(
                            shipment: s,
                            targetStage: 'tracking',
                            targetMilestone: ShippingMilestone.uaeTransit,
                            reason: reason,
                          );
                          Get.snackbar('تم الإرجاع ✓', 'أُعيدت الشحنة إلى مرحلة المتابعة');
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                _LivePreviewCard(
                  title: 'معاينة بلاغ تحضير الفرز (واتساب)',
                  text: _saudiDispatchText(s),
                  onCopy: () => widget.onCopy(
                    _saudiDispatchText(s),
                    'تم نسخ بيانات تحضير الفرز للإرسال',
                  ),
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
// 2. المرحلة 7: قيد الفرز (مُرسل + مُفرز + البحث بآخر 4 أرقام SKU + كشف + كرت)
// ═══════════════════════════════════════════════════════════════════════════
class _SearchCandidate {
  final String shipmentId;
  final String sheinOrderNo;
  final String trackingNo;
  final String accountCode;
  final String couponCode;
  final String sorterName;
  final String orderId;
  final String orderNo;
  final String customerName;
  final String customerPhone;
  final String userId;
  final String divisionLabel;
  final int itemIndex;
  final int qty;
  final double unitPriceSar;
  final String productCode;
  final String size;
  final String color;
  final String description;
  final String imageUrl;

  const _SearchCandidate({
    this.shipmentId = '',
    this.sheinOrderNo = '',
    this.trackingNo = '',
    this.accountCode = '',
    this.couponCode = '',
    this.sorterName = '',
    this.orderId = '',
    this.orderNo = '',
    this.customerName = '',
    this.customerPhone = '',
    this.userId = '',
    this.divisionLabel = '',
    this.itemIndex = 0,
    this.qty = 1,
    this.unitPriceSar = 0,
    this.productCode = '',
    this.size = '',
    this.color = '',
    this.description = '',
    this.imageUrl = '',
  });
}

class _Stage7SorterView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SheinShipment> shipments;
  final List<SortingRecord> records;
  final List<Order> orders;
  final bool isManager;
  final String staffName;
  final void Function(String text, String label) onCopy;

  const _Stage7SorterView({
    required this.ops,
    required this.shipments,
    required this.records,
    required this.orders,
    required this.isManager,
    required this.staffName,
    required this.onCopy,
  });

  @override
  State<_Stage7SorterView> createState() => _Stage7SorterViewState();
}

class _Stage7SorterViewState extends State<_Stage7SorterView> {
  final _searchCtrl = TextEditingController();
  String _sorterFilter = 'الكل';
  String _couponFilter = 'الكل';

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _last4(String raw) => ManagerOpsParser.extractSkuLast4(raw);

  String _sortingCardText(SortingRecord r) {
    final b = StringBuffer();
    b.writeln('🏷️ كرت فرز — يمن سيلو');
    b.writeln('👤 العميل: ${r.customerName}');
    b.writeln('🧾 رقم الطلب: ${r.orderNo.isEmpty ? "—" : r.orderNo}');
    b.writeln('📂 القسم: ${r.divisionLabel.isEmpty ? "—" : r.divisionLabel}');
    if (r.couponCode.isNotEmpty) b.writeln('🎟️ الكوبون: ${r.couponCode}');
    b.writeln('🔢 عدد القطع: ${r.qty}');
    if (r.skuLast4.isNotEmpty || r.productCode.isNotEmpty) {
      b.writeln(
          '🔖 كود المنتج: ${r.productCode.isNotEmpty ? r.productCode : r.skuLast4}');
    }
    if (r.size.isNotEmpty || r.color.isNotEmpty) {
      b.writeln('📏 المواصفات: ${r.size} ${r.color}'.trim());
    }
    if (r.itemNotes.isNotEmpty) b.writeln('📝 ملاحظة: ${r.itemNotes}');
    if (r.sorterName.isNotEmpty) b.writeln('⚙️ المفرز: ${r.sorterName}');
    return b.toString().trim();
  }

  List<_SearchCandidate> _buildCandidates(String query) {
    final q = ManagerOpsParser.normalizeDigits(query).trim().toLowerCase();
    final ordersById = {for (final o in widget.orders) o.id: o};
    final out = <_SearchCandidate>[];
    final seen = <String>{};

    // 1) قطع مرتبطة بالشحنات (الأولوية للشحنات المسندة للفرز)
    for (final s in widget.shipments) {
      for (final link in s.linkedItems) {
        final o = ordersById[link.orderId];
        OrderItem? ordItem;
        if (o != null && link.itemIndex >= 0 && link.itemIndex < o.items.length) {
          ordItem = o.items[link.itemIndex];
        }
        final rawSku = link.sku.isNotEmpty ? link.sku : (ordItem?.sku ?? '');
        final sku = rawSku.contains('|') ? '' : rawSku.trim();
        final phone = o == null
            ? ''
            : (o.receiverPhone.isNotEmpty ? o.receiverPhone : o.address.phone);
        final cand = _SearchCandidate(
          shipmentId: s.id,
          sheinOrderNo: s.sheinOrderNo,
          trackingNo: s.trackingNo,
          accountCode: s.accountCode,
          couponCode: s.couponCode.isNotEmpty ? s.couponCode : s.couponLabel,
          sorterName: s.assignedSorterName,
          orderId: link.orderId,
          orderNo: link.orderNo,
          customerName: link.customerName,
          customerPhone: phone,
          userId: o?.userId ?? '',
          divisionLabel: s.divisionType.labelAr,
          itemIndex: link.itemIndex,
          qty: link.qty,
          unitPriceSar: link.unitPriceSar > 0
              ? link.unitPriceSar
              : (ordItem?.unitPriceSar ?? 0),
          productCode: sku,
          size: ordItem?.size ?? '',
          color: ordItem?.color ?? '',
          description: link.title,
          imageUrl: link.imageUrl.isNotEmpty ? link.imageUrl : (ordItem?.imageUrl ?? ''),
        );
        final key = '${cand.orderId}:${cand.itemIndex}:$sku';
        if (_matchesQuery(cand, q) && seen.add(key)) {
          out.add(cand);
        }
      }
    }

    // 2) جميع قطع الطلبات النشطة (احتياط إذا لم تُربط القطعة بشحنة بعد)
    if (q.isNotEmpty) {
      for (final o in widget.orders) {
        if (o.status == OrderStatus.cancelled ||
            o.status == OrderStatus.delivered) {
          continue;
        }
        final cust =
            o.receiverName.isNotEmpty ? o.receiverName : o.address.receiverName;
        final phone =
            o.receiverPhone.isNotEmpty ? o.receiverPhone : o.address.phone;
        // بحث شحنة مرتبطة بالطلب لإثراء رقم طلب شي إن والتتبع في الكرت الاحتياطي
        SheinShipment? orderShip;
        for (final s in widget.shipments) {
          if (s.yemenOrderRefs.contains(o.orderNo) ||
              s.linkedItems.any((l) => l.orderId == o.id)) {
            orderShip = s;
            break;
          }
        }
        for (int i = 0; i < o.items.length; i++) {
          final it = o.items[i];
          SheinShipment? itemShip = orderShip;
          for (final s in widget.shipments) {
            if (s.linkedItems.any((l) =>
                l.orderId == o.id &&
                (l.itemIndex == i ||
                    (it.goodsId.isNotEmpty && l.goodsId == it.goodsId)))) {
              itemShip = s;
              break;
            }
          }
          final cleanSku = it.sku.contains('|') ? '' : it.sku.trim();
          final cand = _SearchCandidate(
            shipmentId: itemShip?.id ?? '',
            sheinOrderNo: itemShip?.sheinOrderNo ?? '',
            trackingNo: (itemShip?.trackingNo ?? '').isNotEmpty
                ? itemShip!.trackingNo
                : o.trackingNo,
            accountCode: itemShip?.accountCode ?? '',
            couponCode: (itemShip?.couponCode ?? '').isNotEmpty
                ? itemShip!.couponCode
                : (itemShip?.couponLabel ?? ''),
            sorterName: itemShip?.assignedSorterName ?? '',
            orderId: o.id,
            orderNo: o.orderNo,
            customerName: cust,
            customerPhone: phone,
            userId: o.userId,
            divisionLabel: itemShip != null
                ? itemShip.divisionType.labelAr
                : '💢 طلب العميل',
            itemIndex: i,
            qty: it.qty,
            unitPriceSar: it.unitPriceSar > 0.02 ? it.unitPriceSar : 0,
            productCode: cleanSku.isNotEmpty ? cleanSku : it.goodsId,
            size: it.size,
            color: it.color,
            description: it.title,
            imageUrl: it.imageUrl,
          );
          final key = '${cand.orderId}:${cand.itemIndex}:${cand.productCode}';
          if (_matchesQuery(cand, q) && seen.add(key)) {
            out.add(cand);
          }
        }
      }
    }

    return out.take(30).toList();
  }

  bool _matchesQuery(_SearchCandidate c, String q) {
    if (q.isEmpty) return c.shipmentId.isNotEmpty;
    final extracted = ManagerOpsParser.extractSkuCode(q);
    final extracted4 = ManagerOpsParser.extractSkuLast4(q);
    final hay = [
      c.productCode,
      _last4(c.productCode),
      c.customerName,
      c.orderNo,
      c.trackingNo,
      _last4(c.trackingNo),
      c.sheinOrderNo,
      c.couponCode,
      c.description,
    ].join(' ').toLowerCase();
    if (hay.contains(q)) return true;
    if (extracted.isNotEmpty && hay.contains(extracted.toLowerCase())) return true;
    if (extracted4.length >= 4 && hay.contains(extracted4.toLowerCase())) return true;
    return false;
  }

  /// المقاس واللون من سجلات الفرز إن كانت القطعة معروفة مسبقًا.
  String _sizeColorOf(ProductScanMatch m) {
    for (final SortingRecord r in widget.records) {
      if (r.orderId == m.item.orderId && r.itemIndex == m.item.itemIndex) {
        final List<String> bits = <String>[];
        if (r.size.trim().isNotEmpty) bits.add('مقاس ${r.size}');
        if (r.color.trim().isNotEmpty) bits.add('لون ${r.color}');
        return bits.join(' · ');
      }
    }
    return '';
  }

  /// فرز بنقرة بعد مسح باركود المنتج، مع منع فرز القطعة نفسها مرتين.
  /// مسح باركود المنتج نفسه لتعليمه كمفروز مباشرة، بدل البحث عن العميل.
  Future<void> _openProductScanForSort() async {
    final String? raw = await SelooBarcodeScannerSheet.scanSingle(
      context,
      title: '📷 مسح باركود المنتج للفرز',
      subtitle: 'امسح باركود القطعة نفسها لتعليمها كمفروزة فوراً',
      hint: 'أو أدخل معرّف شي إن أو رمز القطعة يدوياً',
    );
    if (raw == null || raw.trim().isEmpty || !mounted) return;

    final List<ProductScanMatch> matches =
        ProductScanResolver.resolve(raw.trim(), widget.shipments);
    if (matches.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('لا توجد قطعة بهذا الباركود في الشحنات الحالية')),
      );
      return;
    }

    final ProductScanMatch? picked = await ProductScanMatchesSheet.show(
      context,
      rawCode: raw,
      matches: matches,
      allowSort: true,
    );
    if (picked != null && mounted) await _sortFromScan(picked);
  }

  Future<void> _sortFromScan(ProductScanMatch m) async {
    final int alreadySorted = widget.records
        .where((SortingRecord r) =>
            r.shipmentId == m.shipment.id &&
            r.itemIndex == m.item.itemIndex &&
            r.status != 'missing_reported')
        .fold<int>(0, (int sum, SortingRecord r) => sum + r.qty);
    final int remaining = m.item.qty - alreadySorted;

    if (remaining <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('«${m.item.title}» مسجّلة كمفروزة بالفعل')),
      );
      return;
    }

    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: const Text('تعليم كمفروزة؟'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                ItemThumb(
                  url: m.item.imageUrl,
                  goodsId: m.item.goodsId,
                  size: 56,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        m.item.title,
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w900),
                      ),
                      if (_sizeColorOf(m).isNotEmpty)
                        Text(_sizeColorOf(m),
                            style: const TextStyle(
                                fontSize: 11, color: Colors.grey)),
                      Text(
                        'طلب ${m.item.orderNo.isEmpty ? "—" : m.item.orderNo}'
                        ' · العميل ${m.customerLabel.isEmpty ? "—" : m.customerLabel}',
                        style: const TextStyle(
                            fontSize: 11, color: Colors.grey),
                      ),
                      Text(
                        'الشحنة ${m.shipmentCode.isEmpty ? "بلا رمز" : m.shipmentCode}'
                        ' · المتبقي $remaining',
                        style: const TextStyle(
                            fontSize: 11, color: Colors.grey),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (m.matchedByAr.contains('آخر'))
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                  decoration: BoxDecoration(
                    color: Colors.orange.withOpacity(0.18),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Text(
                    'مطابقة بآخر 4 أرقام — يرجى التحقق من الصورة قبل التأكيد',
                    style:
                        TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800),
                  ),
                ),
              ),
          ],
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('فرز'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    final now = DateTime.now();
    final SortingRecord rec = SortingRecord(
      id: '',
      shipmentId: m.shipment.id,
      sheinOrderNo: m.shipment.sheinOrderNo,
      trackingNo: m.shipment.trackingNo,
      trackingLast4: _last4(m.shipment.trackingNo),
      accountCode: m.shipment.effectiveDivisionAccount,
      couponCode: m.shipment.couponCode,
      orderId: m.item.orderId,
      orderNo: m.item.orderNo,
      customerName: m.item.customerName,
      divisionLabel: m.shipment.divisionType.labelAr,
      itemIndex: m.item.itemIndex,
      qty: remaining,
      unitPriceSar: m.item.unitPriceSar,
      productCode: m.item.sku,
      skuLast4: _last4(m.item.sku),
      description: m.item.title,
      imageUrl: m.item.imageUrl,
      sorterName: widget.staffName,
      scanMethod: 'camera_barcode',
      scannedBarcode: m.item.goodsId.isNotEmpty ? m.item.goodsId : m.item.sku,
      sortedAt: now,
      status: 'sorted',
      createdAt: now,
      updatedAt: now,
    );
    final res = await widget.ops.saveSortingRecordOfflineAware(rec);
    if (!mounted) return;
    setState(() {});
    widget.onCopy(
      _sortingCardText(rec),
      res.queuedOffline
          ? 'تم تأكيد الفرز أوفلاين «${m.item.title}» (سيُزامن تلقائياً) ✓'
          : 'تم تأكيد فرز «${m.item.title}» وتسجيله بسجل المفرز ✓',
    );
  }

  Future<void> _quickSortCandidate(_SearchCandidate cand) async {
    final rec = SortingRecord(
      id: '',
      shipmentId: cand.shipmentId,
      sheinOrderNo: cand.sheinOrderNo,
      trackingNo: cand.trackingNo,
      trackingLast4: _last4(cand.trackingNo),
      accountCode: cand.accountCode,
      couponCode: cand.couponCode,
      orderId: cand.orderId,
      orderNo: cand.orderNo,
      customerName: cand.customerName,
      customerPhone: cand.customerPhone,
      userId: cand.userId,
      divisionLabel: cand.divisionLabel,
      itemIndex: cand.itemIndex,
      qty: cand.qty,
      unitPriceSar: cand.unitPriceSar > 0.02 ? cand.unitPriceSar : 0,
      productCode: cand.productCode,
      skuLast4: _last4(cand.productCode),
      size: cand.size,
      ageLabel: '',
      color: cand.color,
      description: cand.description,
      itemNotes: '',
      imageUrl: cand.imageUrl,
      sorterName: cand.sorterName.isNotEmpty ? cand.sorterName : widget.staffName,
      scanMethod: 'camera_barcode',
      scannedBarcode: cand.productCode,
      sortedAt: DateTime.now(),
      status: 'sorted',
      missingPhotoUrl: '',
      missingReason: '',
      missingRefundedSar: 0,
      customerNotified: false,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    final res = await widget.ops.saveSortingRecordOfflineAware(rec);
    if (mounted) setState(() {});
    widget.onCopy(
      _sortingCardText(rec),
      res.queuedOffline
          ? 'تم تأكيد الفرز أوفلاين لـ ${cand.customerName} ⏳'
          : 'تم تأكيد الفرز الفوري ونسخ كرت ${cand.customerName} ✓',
    );
  }

  Future<void> _openBarcodeScannerSheet() async {
    final controller = MobileScannerController(
      detectionSpeed: DetectionSpeed.noDuplicates,
    );
    bool handledSingle = false;
    bool continuousMode = true;
    String lastCode = '';
    List<_SearchCandidate> liveMatches = const <_SearchCandidate>[];
    int batchSortedCount = 0;
    bool savingQuick = false;
    _SearchCandidate? selectedForForm;

    final scanned = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.black,
      builder: (sctx) {
        bool torchOn = false;
        return StatefulBuilder(
          builder: (ctx, setLocal) => SafeArea(
            child: SizedBox(
              height: MediaQuery.of(ctx).size.height * 0.82,
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    child: Row(
                      children: [
                        const Expanded(
                          child: Text(
                            '📷 مسح باركود الفرز',
                            style: TextStyle(
                                color: Colors.white,
                                fontSize: 13.5,
                                fontWeight: FontWeight.w900),
                          ),
                        ),
                        FilterChip(
                          selected: continuousMode,
                          selectedColor: AppColors.success,
                          checkmarkColor: Colors.white,
                          backgroundColor: Colors.white12,
                          label: Text(
                            continuousMode ? '⚡ متتالي ($batchSortedCount)' : 'قطعة واحدة',
                            style: const TextStyle(
                                color: Colors.white,
                                fontSize: 11,
                                fontWeight: FontWeight.w800),
                          ),
                          onSelected: (v) => setLocal(() => continuousMode = v),
                        ),
                        IconButton(
                          tooltip: 'تشغيل/إطفاء الفلاش',
                          icon: Icon(
                            torchOn ? Icons.flash_on : Icons.flash_off,
                            color: Colors.amber,
                          ),
                          onPressed: () {
                            controller.toggleTorch();
                            setLocal(() => torchOn = !torchOn);
                          },
                        ),
                        IconButton(
                          icon: const Icon(Icons.close, color: Colors.white),
                          onPressed: () => Navigator.of(sctx).pop(lastCode),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    flex: 5,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        MobileScanner(
                          controller: controller,
                          onDetect: (capture) {
                            final codes = capture.barcodes;
                            for (final b in codes) {
                              final raw = (b.rawValue ?? '').trim();
                              if (raw.isEmpty) continue;
                              final extracted = ManagerOpsParser.extractSkuCode(raw);
                              final clean = extracted.isNotEmpty ? extracted : raw;
                              if (!continuousMode) {
                                if (handledSingle) return;
                                handledSingle = true;
                                HapticFeedback.mediumImpact();
                                Navigator.of(sctx).pop(clean);
                                return;
                              }
                              if (clean != lastCode) {
                                HapticFeedback.selectionClick();
                                final found = _buildCandidates(clean);
                                setLocal(() {
                                  lastCode = clean;
                                  liveMatches = found;
                                });
                              }
                              return;
                            }
                          },
                        ),
                        Container(
                          width: 245,
                          height: 120,
                          decoration: BoxDecoration(
                            border: Border.all(
                              color: liveMatches.isNotEmpty
                                  ? AppColors.success
                                  : AppColors.accent,
                              width: 2.5,
                            ),
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    width: double.infinity,
                    color: const Color(0xFF14111D),
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 14),
                    child: lastCode.isEmpty
                        ? const Text(
                            'وجّه الكاميرا نحو باركود SKU أو QR أو التتبع — وضع المسح المتتالي يبقي الكاميرا مفتوحة لفرز كل الأكياس بسرعة',
                            style: TextStyle(color: Colors.white70, fontSize: 11.5),
                            textAlign: TextAlign.center,
                          )
                        : Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: AppColors.primary.withOpacity(.25),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Text(
                                      lastCode,
                                      style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w900),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      liveMatches.isEmpty
                                          ? 'لا توجد مطابقة — وجّه لباركود آخر'
                                          : 'عُثر على ${liveMatches.length} مطابقة',
                                      style: TextStyle(
                                        color: liveMatches.isEmpty
                                            ? Colors.amber
                                            : AppColors.success,
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: () => setLocal(() {
                                      lastCode = '';
                                      liveMatches = const [];
                                    }),
                                    child: const Text('مسح التالي',
                                        style: TextStyle(fontSize: 11)),
                                  ),
                                ],
                              ),
                              if (liveMatches.isNotEmpty) ...[
                                const SizedBox(height: 6),
                                ...liveMatches.take(2).map((c) => Container(
                                      margin: const EdgeInsets.only(bottom: 6),
                                      padding: const EdgeInsets.all(9),
                                      decoration: BoxDecoration(
                                        color: Colors.white.withOpacity(0.08),
                                        borderRadius: BorderRadius.circular(10),
                                        border: Border.all(
                                            color: Colors.white.withOpacity(0.15)),
                                      ),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
                                              Expanded(
                                                child: Text(
                                                  '${c.customerName} · ${c.orderNo} · ×${c.qty}',
                                                  style: const TextStyle(
                                                      color: Colors.white,
                                                      fontSize: 12,
                                                      fontWeight: FontWeight.w900),
                                                  overflow: TextOverflow.ellipsis,
                                                ),
                                              ),
                                              if (c.couponCode.isNotEmpty)
                                                Container(
                                                  padding: const EdgeInsets.symmetric(
                                                      horizontal: 6, vertical: 2),
                                                  decoration: BoxDecoration(
                                                    color: const Color(0xFF7C3AED),
                                                    borderRadius: BorderRadius.circular(6),
                                                  ),
                                                  child: Text(
                                                    '🎟️ ${c.couponCode}',
                                                    style: const TextStyle(
                                                        color: Colors.white,
                                                        fontSize: 10,
                                                        fontWeight: FontWeight.w800),
                                                  ),
                                                ),
                                            ],
                                          ),
                                          Text(
                                            '${c.description} ${c.size.isNotEmpty ? "· ${c.size}" : ""} ${c.color.isNotEmpty ? "· ${c.color}" : ""}',
                                            style: const TextStyle(
                                                color: Colors.white70,
                                                fontSize: 11),
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                          const SizedBox(height: 6),
                                          Row(
                                            children: [
                                              Expanded(
                                                child: FilledButton.icon(
                                                  style: FilledButton.styleFrom(
                                                    backgroundColor:
                                                        AppColors.success,
                                                    visualDensity:
                                                        VisualDensity.compact,
                                                  ),
                                                  onPressed: savingQuick
                                                      ? null
                                                      : () async {
                                                          setLocal(() =>
                                                              savingQuick = true);
                                                          await _quickSortCandidate(
                                                              c);
                                                          HapticFeedback
                                                              .mediumImpact();
                                                          setLocal(() {
                                                            savingQuick = false;
                                                            batchSortedCount++;
                                                            lastCode = '';
                                                            liveMatches =
                                                                const [];
                                                          });
                                                        },
                                                  icon: const Icon(Icons.check,
                                                      size: 16),
                                                  label: const Text(
                                                      'فرز فوري + نسخ الكرت',
                                                      style: TextStyle(
                                                          fontSize: 11)),
                                                ),
                                              ),
                                              const SizedBox(width: 6),
                                              OutlinedButton(
                                                style: OutlinedButton.styleFrom(
                                                  foregroundColor: Colors.white,
                                                  side: const BorderSide(
                                                      color: Colors.white30),
                                                  visualDensity:
                                                      VisualDensity.compact,
                                                ),
                                                onPressed: () {
                                                  selectedForForm = c;
                                                  Navigator.of(sctx)
                                                      .pop(lastCode);
                                                },
                                                child: const Text('تعديل',
                                                    style: TextStyle(
                                                        fontSize: 11)),
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                    )),
                              ],
                            ],
                          ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
    await controller.dispose();
    if (!mounted) return;
    if (selectedForForm != null) {
      _searchCtrl.text = lastCode;
      setState(() {});
      await _openSortingSheet(cand: selectedForForm);
      return;
    }
    if (scanned == null || scanned.trim().isEmpty) return;
    final clean = ManagerOpsParser.extractSkuCode(scanned).isNotEmpty
        ? ManagerOpsParser.extractSkuCode(scanned)
        : scanned.trim();
    _searchCtrl.text = clean;
    setState(() {});
    if (!continuousMode) {
      final matches = _buildCandidates(clean);
      if (matches.length == 1) {
        await _openSortingSheet(cand: matches.first);
      } else if (matches.isEmpty) {
        Get.snackbar('تم مسح الباركود: $clean',
            'لم تُطابق أي قطعة تلقائياً — يمكنك الفرز اليدوي');
      } else {
        Get.snackbar('تم مسح الباركود: $clean',
            'عُثر على ${matches.length} قطع مطابقة بالأسفل');
      }
    }
  }

  Future<void> _openSortingSheet({
    _SearchCandidate? cand,
    SortingRecord? existing,
  }) async {
    final sheinCtrl = TextEditingController(
        text: existing?.sheinOrderNo ?? cand?.sheinOrderNo ?? '');
    final trackCtrl = TextEditingController(
        text: existing?.trackingNo ?? cand?.trackingNo ?? '');
    final track4Ctrl = TextEditingController(
      text: existing?.trackingLast4 ?? _last4(cand?.trackingNo ?? ''),
    );
    final accCtrl = TextEditingController(
        text: existing?.accountCode ?? cand?.accountCode ?? '');
    final custCtrl = TextEditingController(
        text: existing?.customerName ?? cand?.customerName ?? '');
    final ordCtrl = TextEditingController(
        text: existing?.orderNo ?? cand?.orderNo ?? '');
    final divCtrl = TextEditingController(
        text: existing?.divisionLabel ?? cand?.divisionLabel ?? '🅰️ قسم 1');
    final qtyCtrl = TextEditingController(
        text: '${existing?.qty ?? cand?.qty ?? 1}');
    final initPrice = existing?.unitPriceSar ?? cand?.unitPriceSar ?? 0;
    final priceCtrl = TextEditingController(
      text: initPrice > 0.02 ? initPrice.toStringAsFixed(2) : '',
    );
    final rawInitCode = existing?.productCode ?? cand?.productCode ?? '';
    final codeCtrl = TextEditingController(
        text: rawInitCode.contains('|') ? '' : rawInitCode);
    final sizeCtrl = TextEditingController(
        text: existing?.size ?? cand?.size ?? '');
    final ageCtrl = TextEditingController(text: existing?.ageLabel ?? '');
    final colorCtrl = TextEditingController(
        text: existing?.color ?? cand?.color ?? '');
    final descCtrl = TextEditingController(
        text: existing?.description ?? cand?.description ?? '');
    final noteCtrl = TextEditingController(text: existing?.itemNotes ?? '');
    final sorterCtrl = TextEditingController(
      text: existing?.sorterName.isNotEmpty == true
          ? existing!.sorterName
          : (cand?.sorterName.isNotEmpty == true
              ? cand!.sorterName
              : widget.staffName),
    );

    Future<void> save(bool alsoCopyCard, BuildContext sheetCtx) async {
      final code = codeCtrl.text.trim();
      final rec = SortingRecord(
        id: existing?.id ?? '',
        shipmentId: existing?.shipmentId ?? cand?.shipmentId ?? '',
        sheinOrderNo: sheinCtrl.text.trim(),
        trackingNo: trackCtrl.text.trim(),
        trackingLast4: track4Ctrl.text.trim().isNotEmpty
            ? track4Ctrl.text.trim()
            : _last4(trackCtrl.text),
        accountCode: accCtrl.text.trim(),
        couponCode: existing?.couponCode ?? cand?.couponCode ?? '',
        orderId: existing?.orderId ?? cand?.orderId ?? '',
        orderNo: ordCtrl.text.trim(),
        customerName: custCtrl.text.trim(),
        customerPhone: existing?.customerPhone ?? cand?.customerPhone ?? '',
        userId: existing?.userId ?? cand?.userId ?? '',
        divisionLabel: divCtrl.text.trim(),
        itemIndex: existing?.itemIndex ?? cand?.itemIndex ?? 0,
        qty: int.tryParse(qtyCtrl.text.trim()) ?? 1,
        unitPriceSar: double.tryParse(priceCtrl.text.trim()) ?? 0,
        productCode: code,
        skuLast4: _last4(code),
        size: sizeCtrl.text.trim(),
        ageLabel: ageCtrl.text.trim(),
        color: colorCtrl.text.trim(),
        description: descCtrl.text.trim(),
        itemNotes: noteCtrl.text.trim(),
        imageUrl: existing?.imageUrl ?? cand?.imageUrl ?? '',
        sorterName: sorterCtrl.text.trim(),
        scanMethod: existing?.scanMethod ?? 'manual',
        scannedBarcode: existing?.scannedBarcode ?? code,
        sortedAt: existing?.sortedAt ?? DateTime.now(),
        status: existing?.status ?? 'sorted',
        missingPhotoUrl: existing?.missingPhotoUrl ?? '',
        missingReason: existing?.missingReason ?? '',
        missingRefundedSar: existing?.missingRefundedSar ?? 0,
        customerNotified: existing?.customerNotified ?? false,
        createdAt: existing?.createdAt ?? DateTime.now(),
        updatedAt: DateTime.now(),
      );
      final res = await widget.ops.saveSortingRecordOfflineAware(rec);
      if (mounted) setState(() {});
      if (sheetCtx.mounted) Navigator.of(sheetCtx).pop();
      if (alsoCopyCard) {
        widget.onCopy(
          _sortingCardText(rec),
          res.queuedOffline
              ? 'تم تأكيد الفرز أوفلاين (بانتظار الإنترنت للمزامنة) ⏳'
              : 'تم تأكيد الفرز ونسخ كرت الفرز للمُجمّع ✓',
        );
      } else {
        Get.snackbar(
          res.queuedOffline ? 'تم الحفظ أوفلاين ⏳' : 'تم تأكيد الفرز ✓',
          res.queuedOffline
              ? 'تم حفظ القطعة محلياً وستُرفع تلقائياً عند عودة الشبكة'
              : 'سُجّل في كشف وسجل تدقيق المفرز',
        );
      }
    }

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (sctx) => Padding(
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
              const Text('كشف الفرز والبيان + كرت الفرز',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: custCtrl,
                      decoration: const InputDecoration(labelText: 'اسم العميل'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: ordCtrl,
                      decoration: const InputDecoration(labelText: 'رقم الطلب'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: divCtrl,
                      decoration: const InputDecoration(labelText: 'القسم'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 85,
                    child: TextField(
                      controller: qtyCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'عدد القطع'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 95,
                    child: TextField(
                      controller: priceCtrl,
                      keyboardType:
                          const TextInputType.numberWithOptions(decimal: true),
                      decoration: const InputDecoration(labelText: 'السعر ر.س'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: sheinCtrl,
                      decoration: const InputDecoration(labelText: 'رقم الشحنة GSH'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 110,
                    child: TextField(
                      controller: track4Ctrl,
                      decoration: const InputDecoration(labelText: 'التتبع (4 أرقام)'),
                    ),
                  ),
                ],
              ),
              const Divider(height: 20),
              const Text('📋 البيان',
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
              const SizedBox(height: 8),
              TextField(
                controller: codeCtrl,
                decoration: const InputDecoration(
                    labelText: 'كود المنتج (SKU مثل se2512... أو sk2509...)'),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: sizeCtrl,
                      decoration: const InputDecoration(labelText: 'المقاس'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: ageCtrl,
                      decoration: const InputDecoration(labelText: 'العمر'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: colorCtrl,
                      decoration: const InputDecoration(labelText: 'اللون'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: descCtrl,
                decoration: const InputDecoration(labelText: 'الوصف'),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: noteCtrl,
                      decoration: const InputDecoration(labelText: 'ملاحظة قطع'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: sorterCtrl,
                      decoration: const InputDecoration(labelText: 'اسم المفرز'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.save_outlined, size: 17),
                      label: const Text('تأكيد الفرز ✓'),
                      onPressed: () => save(false, sctx),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton.icon(
                      icon: const Icon(Icons.badge_outlined, size: 17),
                      label: const Text('حفظ + نسخ كرت الفرز'),
                      onPressed: () => save(true, sctx),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final shipsById = {for (final s in widget.shipments) s.id: s};
    String shipCouponTag(SheinShipment sh) =>
        sh.couponCode.isNotEmpty ? sh.couponCode : sh.couponLabel;
    String recordCouponTag(SortingRecord r) {
      if (r.couponCode.isNotEmpty) return r.couponCode;
      final sh = shipsById[r.shipmentId];
      return sh != null ? shipCouponTag(sh) : '';
    }

    final allAssignedShips = widget.shipments
        .where((s) =>
            s.assignedSorterName.isNotEmpty ||
            s.sortingStage == 'assigned' ||
            s.sortingStage == 'sorted')
        .toList();

    final couponTrays = <String>[
      'الكل',
      ...<String>{
        ...widget.shipments.map(shipCouponTag).where((t) => t.isNotEmpty),
        ...widget.records.map(recordCouponTag).where((t) => t.isNotEmpty),
      },
    ];
    final activeCoupon =
        couponTrays.contains(_couponFilter) ? _couponFilter : 'الكل';

    final assignedShips = activeCoupon == 'الكل'
        ? allAssignedShips
        : allAssignedShips
            .where((s) => shipCouponTag(s) == activeCoupon)
            .toList();

    final sorterNames = <String>{
      'الكل',
      ...assignedShips
          .map((s) => s.assignedSorterName)
          .where((n) => n.isNotEmpty),
      ...widget.records.map((r) => r.sorterName).where((n) => n.isNotEmpty),
    }.toList();

    final rawCandidates = _buildCandidates(_searchCtrl.text);
    final candidates = activeCoupon == 'الكل'
        ? rawCandidates
        : rawCandidates.where((c) => c.couponCode == activeCoupon).toList();

    final activeRecords = widget.records.where((r) {
      if (r.status != 'sorted' && r.status != 'assigned') return false;
      if (_sorterFilter != 'الكل' && r.sorterName != _sorterFilter) return false;
      if (activeCoupon != 'الكل' && recordCouponTag(r) != activeCoupon) {
        return false;
      }
      return true;
    }).toList();

    final isOnline = ConnectivityService.online;
    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        // ── شريط العمل بدون إنترنت (Offline-First Sorter & Queue Sync)
        Obx(() {
          final qCount = widget.ops.offlineSortQueueCount.value;
          final netOk = Get.isRegistered<ConnectivityService>()
              ? Get.find<ConnectivityService>().isOnline.value
              : isOnline;
          if (netOk && qCount == 0) return const SizedBox.shrink();
          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
            decoration: BoxDecoration(
              color: (!netOk ? T.warning : AppColors.primary).withOpacity(.12),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: (!netOk ? T.warning : AppColors.primary).withOpacity(.45),
              ),
            ),
            child: Row(
              children: [
                Icon(
                  netOk ? Icons.cloud_upload_outlined : Icons.wifi_off_rounded,
                  size: 18,
                  color: netOk ? AppColors.primary : T.warning,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        netOk
                            ? 'يوجد $qCount عمليات فرز بانتظار المزامنة'
                            : 'وضع العمل بدون إنترنت (Offline-First)',
                        style: const TextStyle(
                            fontSize: 11.5, fontWeight: FontWeight.w900),
                      ),
                      Text(
                        netOk
                            ? 'اضغط مزامنة الآن لرفع سجل المفرز للخادم'
                            : 'امسح وفرز القطع بشكل طبيعي — ستحفظ محلياً وتُرفع فور عودة الشبكة${qCount > 0 ? " ($qCount محفوظة)" : ""}',
                        style: TextStyle(fontSize: 10.5, color: T.muted),
                      ),
                    ],
                  ),
                ),
                if (qCount > 0 && netOk)
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    ),
                    icon: const Icon(Icons.sync, size: 15),
                    label: Text('مزامنة ($qCount)',
                        style: const TextStyle(fontSize: 11)),
                    onPressed: () async {
                      final n = await widget.ops.flushOfflineSortQueue();
                      if (mounted) setState(() {});
                      Get.snackbar('تمت المزامنة ✓', 'تم رفع $n سجل فرز بنجاح');
                    },
                  ),
              ],
            ),
          );
        }),
        // ── صواني فرز الكوبونات المستقلة (فرز قطع كل كوبون على حده)
        if (couponTrays.length > 1) ...[
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFF7C3AED).withOpacity(.06),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                  color: const Color(0xFF7C3AED).withOpacity(.22)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text(
                        '🎟️ صواني فرز الكوبونات (كل كوبون على حده)',
                        style: TextStyle(
                            fontSize: 12, fontWeight: FontWeight.w900),
                      ),
                    ),
                    if (activeCoupon != 'الكل')
                      OutlinedButton.icon(
                        icon: const Icon(Icons.content_copy, size: 14),
                        label: Text('كشف $activeCoupon',
                            style: const TextStyle(fontSize: 11)),
                        onPressed: () {
                          final trayShips = widget.shipments
                              .where((s) => shipCouponTag(s) == activeCoupon)
                              .toList();
                          widget.onCopy(
                            ManagerOpsParser.buildCouponSortManifestText(
                              couponLabel: activeCoupon,
                              shipments: trayShips,
                              records: widget.records,
                            ),
                            'تم نسخ كشف فرز كوبون $activeCoupon ✓',
                          );
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: couponTrays.map((tray) {
                      final totalPieces = tray == 'الكل'
                          ? widget.shipments
                              .fold<int>(0, (sum, s) => sum + s.sectionPieces)
                          : widget.shipments
                              .where((s) => shipCouponTag(s) == tray)
                              .fold<int>(0, (sum, s) => sum + s.sectionPieces);
                      final donePieces = tray == 'الكل'
                          ? widget.records
                              .where((r) => r.status != 'missing_reported')
                              .fold<int>(0, (sum, r) => sum + r.qty)
                          : widget.records
                              .where((r) =>
                                  recordCouponTag(r) == tray &&
                                  r.status != 'missing_reported')
                              .fold<int>(0, (sum, r) => sum + r.qty);
                      return Padding(
                        padding: const EdgeInsets.only(left: 6),
                        child: ChoiceChip(
                          label: Text(
                            tray == 'الكل'
                                ? 'الكل ($donePieces/$totalPieces)'
                                : '🎟️ $tray ($donePieces/$totalPieces)',
                            style: const TextStyle(fontSize: 11),
                          ),
                          selected: activeCoupon == tray,
                          onSelected: (_) =>
                              setState(() => _couponFilter = tray),
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
        ],

        // ── شريط المُرسِل: الشحنات المسندة لكل مفرز
        if (assignedShips.isNotEmpty) ...[
          const Text('📤 شحنات المُرسِل المسندة للمفرزين',
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
          const SizedBox(height: 6),
          SizedBox(
            height: 82,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: assignedShips.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (_, i) {
                final s = assignedShips[i];
                final doneQty = widget.records
                    .where((r) =>
                        r.shipmentId == s.id && r.status != 'missing_reported')
                    .fold<int>(0, (sum, r) => sum + r.qty);
                return Container(
                  width: 215,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: T.card,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: T.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text('تتبع ${_last4(s.trackingNo)}',
                              style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.primary)),
                          const Spacer(),
                          Text('${s.assignedSorterName}',
                              style: const TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.success)),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${s.divisionType.emoji} ${s.customerLabel}${shipCouponTag(s).isNotEmpty ? " · 🎟️ ${shipCouponTag(s)}" : ""}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11),
                      ),
                      const Spacer(),
                      Text(
                        'المفروز: $doneQty / ${s.sectionPieces} قطعة',
                        style: TextStyle(fontSize: 10.5, color: T.muted),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 12),
        ],

        // ── شريط البحث السريع بالباركود والكاميرا (آخر 4 أرقام SKU)
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _searchCtrl,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  prefixIcon: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: 'مسح باركود بالكاميرا',
                        icon: const Icon(Icons.qr_code_scanner,
                            size: 21, color: AppColors.primary),
                        onPressed: _openBarcodeScannerSheet,
                      ),
                      IconButton(
                        tooltip: 'مسح باركود منتج وفرزه',
                        icon: const Icon(Icons.inventory_2_outlined,
                            size: 20, color: AppColors.primary),
                        onPressed: _openProductScanForSort,
                      ),
                    ],
                  ),
                  hintText: 'ابحث أو امسح باركود SKU / التتبع / العميل...',
                  suffixIcon: _searchCtrl.text.isNotEmpty
                      ? IconButton(
                          icon: const Icon(Icons.clear, size: 18),
                          onPressed: () {
                            _searchCtrl.clear();
                            setState(() {});
                          },
                        )
                      : null,
                ),
              ),
            ),
            const SizedBox(width: 6),
            IconButton.filledTonal(
              tooltip: 'كاميرا الباركود',
              onPressed: _openBarcodeScannerSheet,
              icon: const Icon(Icons.camera_alt_outlined, size: 20),
            ),
            const SizedBox(width: 6),
            ElevatedButton.icon(
              icon: const Icon(Icons.add, size: 18),
              label: const Text('فرز يدوي'),
              onPressed: () => _openSortingSheet(),
            ),
          ],
        ),
        const SizedBox(height: 10),

        // ── نتائج مطابقة SKU / القطع الجاهزة للفرز
        if (candidates.isNotEmpty) ...[
          Text(
            _searchCtrl.text.trim().isEmpty
                ? '🔎 قطع الشحنات المسندة الجاهزة للمطابقة (${candidates.length})'
                : '🎯 نتائج مطابقة الباركود / الطلب (${candidates.length})',
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 6),
          ...candidates.map((c) {
            final s4 = _last4(c.productCode);
            return InkWell(
              onTap: () => _openSortingSheet(cand: c),
              borderRadius: BorderRadius.circular(12),
              child: Container(
                margin: const EdgeInsets.only(bottom: 7),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.primary.withOpacity(.35)),
                ),
                child: Row(
                  children: [
                    ItemThumb(
                      url: c.imageUrl,
                      goodsId: c.productCode,
                      size: 46,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              if (s4.isNotEmpty)
                                Container(
                                  margin: const EdgeInsets.only(left: 6),
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: AppColors.primary.withOpacity(.12),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    s4,
                                    style: const TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w900,
                                        color: AppColors.primary),
                                  ),
                                ),
                              Expanded(
                                child: Text(
                                  '${c.customerName} · ${c.orderNo} · ${c.divisionLabel}',
                                  style: const TextStyle(
                                      fontSize: 12, fontWeight: FontWeight.w800),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            ],
                          ),
                          Text(
                            '${c.description} · ×${c.qty} ${c.size.isNotEmpty ? "· ${c.size}" : ""} ${c.color.isNotEmpty ? "· ${c.color}" : ""}',
                            style: TextStyle(fontSize: 11, color: T.muted),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          if (c.productCode.isNotEmpty || c.couponCode.isNotEmpty)
                            Text(
                              [
                                if (c.productCode.isNotEmpty) c.productCode,
                                if (c.couponCode.isNotEmpty) '🎟️ ${c.couponCode}',
                              ].join(' · '),
                              style: TextStyle(fontSize: 10, color: T.muted),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.success,
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        visualDensity: VisualDensity.compact,
                      ),
                      onPressed: () => _quickSortCandidate(c),
                      child: const Text('تأكيد الفرز',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              ),
            );
          }),
          const SizedBox(height: 10),
        ],

        // ── فلتر المفرز وسجلات كشف الفرز
        Row(
          children: [
            const Text('📑 كشف الفرز الحالي',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
            const Spacer(),
            Text('${activeRecords.length} سجل',
                style: TextStyle(fontSize: 11, color: T.muted)),
          ],
        ),
        const SizedBox(height: 6),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: sorterNames
                .map((n) => Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: ChoiceChip(
                        label: Text(n, style: const TextStyle(fontSize: 11)),
                        selected: _sorterFilter == n,
                        onSelected: (_) => setState(() => _sorterFilter = n),
                      ),
                    ))
                .toList(),
          ),
        ),
        const SizedBox(height: 8),
        if (activeRecords.isEmpty)
          _emptyBox(
            Icons.qr_code_2_outlined,
            'لا توجد قطع مفروزة بعد',
            'ابحث بآخر 4 أرقام من كود المنتج SKU أعلى الشاشة أو اضغط «فرز يدوي» لتعبئة كشف الفرز وكرت الفرز.',
          ),
        ...activeRecords.map((r) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: T.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      if (r.skuLast4.isNotEmpty)
                        Container(
                          margin: const EdgeInsets.only(left: 6),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 7, vertical: 3),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withOpacity(.1),
                            borderRadius: BorderRadius.circular(7),
                          ),
                          child: Text(r.skuLast4,
                              style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.primary)),
                        ),
                      if (recordCouponTag(r).isNotEmpty)
                        Container(
                          margin: const EdgeInsets.only(left: 6),
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 3),
                          decoration: BoxDecoration(
                            color: const Color(0xFF7C3AED).withOpacity(.12),
                            borderRadius: BorderRadius.circular(7),
                          ),
                          child: Text(
                            '🎟️ ${recordCouponTag(r)}',
                            style: const TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF6D28D9)),
                          ),
                        ),
                      Expanded(
                        child: Text(
                          '${r.customerName} · ${r.orderNo} · ${r.divisionLabel}',
                          style: const TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w900),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      Text('×${r.qty}',
                          style: const TextStyle(
                              fontSize: 12, fontWeight: FontWeight.w900)),
                    ],
                  ),
                  const SizedBox(height: 5),
                  Text(
                    [
                      if (r.description.isNotEmpty) r.description,
                      if (r.size.isNotEmpty) 'مقاس: ${r.size}',
                      if (r.ageLabel.isNotEmpty) 'عمر: ${r.ageLabel}',
                      if (r.color.isNotEmpty) 'لون: ${r.color}',
                    ].join(' · '),
                    style: TextStyle(fontSize: 11, color: T.muted),
                  ),
                  if (r.imageUrl.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        ItemThumb(url: r.imageUrl, goodsId: r.productCode, size: 42),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (r.sortedAt != null)
                                Text(
                                  '🕒 ${r.sortedAt!.hour.toString().padLeft(2, "0")}:${r.sortedAt!.minute.toString().padLeft(2, "0")} · ${r.scanMethod == "camera_barcode" ? "📷 مسح باركود" : "✍️ فرز يدوي"} · ${r.sorterName}',
                                  style: TextStyle(fontSize: 10.5, color: T.muted),
                                ),
                              if (r.offlineQueued)
                                Container(
                                  margin: const EdgeInsets.only(top: 3),
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: T.warning.withOpacity(.14),
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    '⏳ محفوظ أوفلاين — بانتظار المزامنة',
                                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: T.warning),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ] else if (r.sortedAt != null || r.offlineQueued) ...[
                    const SizedBox(height: 4),
                    Text(
                      '${r.sortedAt != null ? "🕒 ${r.sortedAt!.hour.toString().padLeft(2, "0")}:${r.sortedAt!.minute.toString().padLeft(2, "0")} · " : ""}${r.scanMethod == "camera_barcode" ? "📷 باركود" : "✍️ يدوي"} · ${r.sorterName}${r.offlineQueued ? " · ⏳ أوفلاين" : ""}',
                      style: TextStyle(fontSize: 10.5, color: r.offlineQueued ? T.warning : T.muted),
                    ),
                  ],
                  if (r.itemNotes.isNotEmpty)
                    Text('ملاحظة: ${r.itemNotes}',
                        style: const TextStyle(
                            fontSize: 11, color: Color(0xFFB26A00))),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      OutlinedButton.icon(
                        icon: const Icon(Icons.badge_outlined, size: 15),
                        label: const Text('نسخ كرت الفرز'),
                        onPressed: () => widget.onCopy(
                          _sortingCardText(r),
                          'تم نسخ كرت الفرز لإرساله للمُجمّع',
                        ),
                      ),
                      OutlinedButton.icon(
                        icon: const Icon(Icons.edit_outlined, size: 15),
                        label: const Text('تعديل'),
                        onPressed: () => _openSortingSheet(existing: r),
                      ),
                      if (widget.isManager ||
                          (r.status == 'sorted' || r.status == 'assigned'))
                        IconButton(
                          tooltip: 'حذف آمن',
                          icon: const Icon(Icons.delete_outline,
                              size: 18, color: AppColors.danger),
                          onPressed: () async {
                            final reason = await _askReasonAndConfirm(
                              context,
                              title: 'حذف سجل الفرز بأمان',
                              message: 'سيتم توثيق الحذف في سجل الرقابة.',
                              confirmLabel: 'حذف السجل',
                            );
                            if (reason == null) return;
                            await widget.ops.safeDeleteSortingRecord(
                              rec: r,
                              reason: reason,
                            );
                          },
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  _LivePreviewCard(
                    title: 'معاينة كرت الفرز (للمُجمّع)',
                    text: _sortingCardText(r),
                    onCopy: () => widget.onCopy(
                      _sortingCardText(r),
                      'تم نسخ كرت الفرز لإرساله للمُجمّع',
                    ),
                  ),
                ],
              ),
            )),
      ],
    );
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. المرحلة 7ج: المُجمّع + بلاغ القطعة الناقصة + خصم الصافي (Pro-Rata)
// ═══════════════════════════════════════════════════════════════════════════

class _Stage7ConsolidatorView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SortingRecord> records;
  final List<Order> orders;
  final bool isManager;
  final bool canAccounting;
  final Future<String> Function() pickImage;
  final void Function(String text, String label) onCopy;
  final void Function(BuildContext ctx, String url, String title) onZoom;

  const _Stage7ConsolidatorView({
    required this.ops,
    required this.records,
    required this.orders,
    required this.isManager,
    required this.canAccounting,
    required this.pickImage,
    required this.onCopy,
    required this.onZoom,
  });

  @override
  State<_Stage7ConsolidatorView> createState() =>
      _Stage7ConsolidatorViewState();
}

class _Stage7ConsolidatorViewState extends State<_Stage7ConsolidatorView> {
  Future<void> _reportMissingDialog({
    required String orderId,
    required String orderNo,
    required String customerName,
    required String customerPhone,
    required String userId,
  }) async {
    Order? matchedOrder;
    for (final o in widget.orders) {
      if ((orderId.isNotEmpty && o.id == orderId) ||
          (orderNo.isNotEmpty && o.orderNo == orderNo)) {
        matchedOrder = o;
        break;
      }
    }

    int? selectedIdx = matchedOrder != null && matchedOrder.items.isNotEmpty ? 0 : null;
    final firstItem = selectedIdx != null ? matchedOrder!.items[selectedIdx] : null;
    final descCtrl = TextEditingController(text: firstItem?.title ?? '');
    final priceCtrl = TextEditingController(
      text: firstItem != null ? firstItem.unitPriceSar.toStringAsFixed(2) : '',
    );
    final codeCtrl = TextEditingController(
      text: firstItem != null
          ? (firstItem.sku.isNotEmpty ? firstItem.sku : firstItem.goodsId)
          : '',
    );
    final qtyCtrl = TextEditingController(text: '1');
    final reasonCtrl =
        TextEditingController(text: 'نقص من المورد / غير موجود بالشحنة');
    String photoUrl = '';

    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) {
          final qty = int.tryParse(qtyCtrl.text.trim()) ?? 1;
          final unitP = double.tryParse(priceCtrl.text.trim()) ?? 0;
          final netCalc = PricingService.computeNetMissingRefund(
            order: matchedOrder,
            unitPriceSar: unitP,
            missingQty: qty,
            productCode: codeCtrl.text.trim(),
            description: descCtrl.text.trim(),
            itemIndex: selectedIdx,
          );
          return AlertDialog(
            title: const Text('إبلاغ عن قطعة ناقصة 🔍🧩',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('العميل: $customerName · طلب: $orderNo',
                      style: TextStyle(fontSize: 11.5, color: T.muted)),
                  const SizedBox(height: 8),
                  if (matchedOrder != null && matchedOrder.items.isNotEmpty) ...[
                    DropdownButtonFormField<int>(
                      value: selectedIdx,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'اختر القطعة الناقصة من الطلب',
                        isDense: true,
                      ),
                      items: List.generate(
                        matchedOrder.items.length,
                        (i) {
                          final it = matchedOrder!.items[i];
                          return DropdownMenuItem<int>(
                            value: i,
                            child: Text(
                              '${it.title} (×${it.qty} · ${it.unitPriceSar.toStringAsFixed(1)} ر.س)',
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11.5),
                            ),
                          );
                        },
                      ),
                      onChanged: (idx) {
                        if (idx == null) return;
                        final it = matchedOrder!.items[idx];
                        setSt(() {
                          selectedIdx = idx;
                          descCtrl.text = it.title;
                          priceCtrl.text = it.unitPriceSar.toStringAsFixed(2);
                          codeCtrl.text =
                              it.sku.isNotEmpty ? it.sku : it.goodsId;
                        });
                      },
                    ),
                    const SizedBox(height: 8),
                  ],
                  TextField(
                    controller: descCtrl,
                    onChanged: (_) => setSt(() {}),
                    decoration: const InputDecoration(
                        labelText: 'وصف / كود القطعة الناقصة'),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: priceCtrl,
                          onChanged: (_) => setSt(() {}),
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          decoration: const InputDecoration(
                              labelText: 'سعر القطعة الأساسي (ر.س)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 80,
                        child: TextField(
                          controller: qtyCtrl,
                          onChanged: (_) => setSt(() {}),
                          keyboardType: TextInputType.number,
                          decoration:
                              const InputDecoration(labelText: 'الكمية'),
                        ),
                      ),
                    ],
                  ),
                  if (netCalc.netRefundSar > 0) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withOpacity(.08),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                            color: AppColors.primary.withOpacity(.25)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'صافي التعويض بعد الكوبون: ${netCalc.netRefundSar.toStringAsFixed(2)} ر.س',
                            style: const TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w900,
                                color: AppColors.primary),
                          ),
                          if (netCalc.discountShareSar > 0)
                            Text(
                              'السعر قبل الكوبون ${netCalc.grossSar.toStringAsFixed(2)} − نصيب الكوبون ${netCalc.discountShareSar.toStringAsFixed(2)} ر.س',
                              style: TextStyle(fontSize: 10, color: T.muted),
                            ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  TextField(
                    controller: reasonCtrl,
                    decoration:
                        const InputDecoration(labelText: 'سبب / ملاحظة النقص'),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    icon: Icon(
                      photoUrl.isEmpty
                          ? Icons.add_photo_alternate_outlined
                          : Icons.check_circle_outline,
                      size: 18,
                    ),
                    label: Text(photoUrl.isEmpty
                        ? 'إرفاق صورة القطعة الناقصة'
                        : 'تم إرفاق الصورة ✓'),
                    onPressed: () async {
                      final img = await widget.pickImage();
                      if (img.isNotEmpty) setSt(() => photoUrl = img);
                    },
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
                style:
                    ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
                onPressed: () async {
                  Navigator.of(dctx).pop();
                  await widget.ops.reportMissingSortingItem(SortingRecord(
                    id: '',
                    orderId: orderId,
                    orderNo: orderNo,
                    customerName: customerName,
                    customerPhone: customerPhone,
                    userId: userId,
                    itemIndex: selectedIdx ?? 0,
                    productCode: codeCtrl.text.trim(),
                    skuLast4:
                        ManagerOpsParser.extractSkuLast4(codeCtrl.text.trim()),
                    qty: int.tryParse(qtyCtrl.text.trim()) ?? 1,
                    unitPriceSar: double.tryParse(priceCtrl.text.trim()) ?? 0,
                    description: descCtrl.text.trim().isEmpty
                        ? 'قطعة ناقصة'
                        : descCtrl.text.trim(),
                    missingPhotoUrl: photoUrl,
                    missingReason: reasonCtrl.text.trim(),
                    status: 'missing_reported',
                    createdAt: DateTime.now(),
                    updatedAt: DateTime.now(),
                  ));
                  Get.snackbar('تم الإبلاغ 🧩',
                      'تم إرسال تنبيه النقص لخدمة العملاء والمحاسب بالصافي');
                },
                child: const Text('إرسال البلاغ'),
              ),
            ],
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ordersById = {for (final o in widget.orders) o.id: o};
    final toConsolidate = widget.records
        .where((r) => r.status == 'sorted' || r.status == 'assigned')
        .toList();
    final grouped = <String, List<SortingRecord>>{};
    for (final r in toConsolidate) {
      final key = r.orderId.isNotEmpty
          ? r.orderId
          : (r.orderNo.isNotEmpty ? r.orderNo : r.customerName);
      grouped.putIfAbsent(key, () => []).add(r);
    }
    final missingList = widget.records
        .where((r) => r.status == 'missing_reported')
        .toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        const Text('🧺 تجميع أقسام العميل في كيس واحد (المُجمّع)',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        if (grouped.isEmpty)
          _emptyBox(
            Icons.shopping_bag_outlined,
            'لا توجد أقسام بانتظار التجميع حالياً',
            'عندما ينتهي المفرزون من تعبئة كشف الفرز، تتجمع أقسام كل عميل هنا تلقائياً لوضعها في كيس واحد وترحيلها للتجهيز.',
          ),
        ...grouped.entries.map((e) {
          final recs = e.value;
          final first = recs.first;
          final ord = ordersById[first.orderId];
          final sortedPieces = recs.fold<int>(0, (s, r) => s + r.qty);
          final expectedPieces = ord == null
              ? sortedPieces
              : ord.items.fold<int>(0, (s, it) => s + it.qty);
          final divList = recs
              .map((r) => r.divisionLabel)
              .where((d) => d.isNotEmpty)
              .toSet()
              .toList();
          final divisions = divList.join(' + ');
          final isComplete = sortedPieces >= expectedPieces;

          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: isComplete
                    ? AppColors.success.withOpacity(.55)
                    : T.warning.withOpacity(.5),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${first.customerName} · ${first.orderNo}',
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: (isComplete ? AppColors.success : T.warning)
                            .withOpacity(.13),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        isComplete
                            ? 'مكتمل ✓ $sortedPieces / $expectedPieces قطعة'
                            : 'المجمّع: $sortedPieces / $expectedPieces قطعة',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: isComplete ? AppColors.success : T.warning,
                        ),
                      ),
                    ),
                  ],
                ),
                if (divList.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: divList
                        .map((d) => _chip('✓ $d مفروز'))
                        .toList(),
                  ),
                ],
                const SizedBox(height: 6),
                ...recs.map((r) => Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Row(
                        children: [
                          if (r.imageUrl.isNotEmpty) ...[
                            ItemThumb(
                                url: r.imageUrl,
                                goodsId: r.productCode,
                                size: 30),
                            const SizedBox(width: 6),
                          ],
                          Expanded(
                            child: Text(
                              '• [${r.skuLast4.isEmpty ? "—" : r.skuLast4}] ${r.description} ×${r.qty} (${r.sorterName})',
                              style: TextStyle(fontSize: 11, color: T.text),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                    )),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor:
                            isComplete ? AppColors.success : AppColors.primary,
                      ),
                      icon: const Icon(Icons.inventory_outlined, size: 16),
                      label: Text(isComplete
                          ? 'إغلاق الطلب وتجميع الكيس ✓'
                          : 'تجميع المتاح ← تم التجهيز 🟩'),
                      onPressed: () async {
                        await widget.ops.consolidateCustomerOrder(
                          orderId: first.orderId,
                          recordsForOrder: recs,
                        );
                        Get.snackbar('تم التجهيز 🟩',
                            'رُحِّل طلب ${first.orderNo} لمرحلة التجهيز والتبليغ');
                      },
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.report_problem_outlined,
                          size: 16, color: AppColors.danger),
                      label: const Text('نقص قطعة 🧩',
                          style: TextStyle(color: AppColors.danger)),
                      onPressed: () => _reportMissingDialog(
                        orderId: first.orderId,
                        orderNo: first.orderNo,
                        customerName: first.customerName,
                        customerPhone: first.customerPhone,
                        userId: first.userId,
                      ),
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.copy, size: 15),
                      label: const Text('نسخ ملخص الكيس'),
                      onPressed: () => widget.onCopy(
                        '🟩 تم التجميع — ${first.customerName} (${first.orderNo})\nالأقسام: $divisions\nعدد القطع: $sortedPieces / $expectedPieces',
                        'تم نسخ ملخص التجميع',
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                _LivePreviewCard(
                  title: 'معاينة ملخص الكيس (واتساب)',
                  text:
                      '🟩 تم التجميع — ${first.customerName} (${first.orderNo})\nالأقسام: $divisions\nعدد القطع: $sortedPieces / $expectedPieces',
                  onCopy: () => widget.onCopy(
                    '🟩 تم التجميع — ${first.customerName} (${first.orderNo})\nالأقسام: $divisions\nعدد القطع: $sortedPieces / $expectedPieces',
                    'تم نسخ ملخص التجميع',
                  ),
                ),
              ],
            ),
          );
        }),
        const Divider(height: 24),
        Row(
          children: [
            const Text('🔍🧩 القطع الناقصة المبلَّغ عنها (صافي Pro-Rata)',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
            const Spacer(),
            TextButton.icon(
              icon: const Icon(Icons.add_alert_outlined, size: 16),
              label: const Text('بلاغ جديد'),
              onPressed: () => _reportMissingDialog(
                orderId: '',
                orderNo: '',
                customerName: '',
                customerPhone: '',
                userId: '',
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        if (missingList.isEmpty)
          Text('لا توجد قطع ناقصة مسجلة.',
              style: TextStyle(fontSize: 11.5, color: T.muted)),
        ...missingList.map((m) {
          final ord = ordersById[m.orderId];
          final netCalc = PricingService.computeNetMissingRefund(
            order: ord,
            unitPriceSar: m.unitPriceSar,
            missingQty: m.qty,
            productCode: m.productCode,
            description: m.description,
            itemIndex: m.itemIndex,
          );
          final refunded = m.missingRefundedSar > 0;
          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(11),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                  color: refunded
                      ? AppColors.success.withOpacity(.45)
                      : AppColors.danger.withOpacity(.45)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    if (m.missingPhotoUrl.isNotEmpty) ...[
                      GestureDetector(
                        onTap: () => widget.onZoom(
                            context, m.missingPhotoUrl, 'قطعة ناقصة ${m.orderNo}'),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(8),
                          child: SizedBox(
                            width: 48,
                            height: 48,
                            child: SelooCachedImage(url: m.missingPhotoUrl),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                    ],
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${m.customerName} · ${m.orderNo}',
                            style: const TextStyle(
                                fontSize: 12.5, fontWeight: FontWeight.w900),
                          ),
                          Text('${m.description} ×${m.qty}',
                              style: const TextStyle(fontSize: 11.5)),
                          if (netCalc.discountShareSar > 0)
                            Text(
                              'قبل الكوبون ${netCalc.grossSar.toStringAsFixed(2)} − خصم الكوبون ${netCalc.discountShareSar.toStringAsFixed(2)} ر.س',
                              style: TextStyle(fontSize: 10, color: T.muted),
                            ),
                          if (m.missingReason.isNotEmpty)
                            Text(m.missingReason,
                                style: TextStyle(fontSize: 11, color: T.muted)),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text('${netCalc.netRefundSar.toStringAsFixed(2)} ر.س',
                            style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w900,
                                color: AppColors.danger)),
                        if (netCalc.discountShareSar > 0)
                          Text('صافي',
                              style: TextStyle(fontSize: 9.5, color: T.muted)),
                      ],
                    ),
                    if (widget.isManager)
                      IconButton(
                        tooltip: 'حذف البلاغ بأمان',
                        icon: const Icon(Icons.delete_outline,
                            size: 18, color: AppColors.danger),
                        onPressed: () async {
                          final reason = await _askReasonAndConfirm(
                            context,
                            title: 'حذف بلاغ القطعة الناقصة',
                            message: 'سيتم توثيق الحذف في سجل الرقابة.',
                            confirmLabel: 'حذف البلاغ',
                          );
                          if (reason == null) return;
                          await widget.ops.safeDeleteSortingRecord(
                            rec: m,
                            reason: reason,
                          );
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                if (refunded)
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.success.withOpacity(.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '✓ تم خصم الصافي ${m.missingRefundedSar.toStringAsFixed(2)} ر.س وإضافته لمحفظة العميل',
                      style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: AppColors.success),
                    ),
                  )
                else if (widget.canAccounting && netCalc.netRefundSar > 0)
                  ElevatedButton.icon(
                    icon: const Icon(Icons.account_balance_wallet_outlined,
                        size: 16),
                    label: Text(
                        'خصم الصافي (${netCalc.netRefundSar.toStringAsFixed(2)} ر.س) لمحفظة العميل'),
                    onPressed: () async {
                      final credited =
                          await widget.ops.deductMissingItemForCustomer(m);
                      Get.snackbar('تم الخصم ✓',
                          'أُضيف صافي ${credited.toStringAsFixed(2)} ر.س لصالح العميل');
                    },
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
// 4. المرحلة 8: تم التجهيز والتبليغ (واتساب العميل + بيانات المندوب ورقمه)
// ═══════════════════════════════════════════════════════════════════════════

class _Stage8NotifyView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SortingRecord> records;
  final List<Order> orders;
  final void Function(String text, String label) onCopy;

  const _Stage8NotifyView({
    required this.ops,
    required this.records,
    required this.orders,
    required this.onCopy,
  });

  @override
  State<_Stage8NotifyView> createState() => _Stage8NotifyViewState();
}

class _Stage8NotifyViewState extends State<_Stage8NotifyView> {
  final Map<String, TextEditingController> _courierNameCtrls = {};
  final Map<String, TextEditingController> _courierPhoneCtrls = {};

  @override
  void dispose() {
    for (final c in _courierNameCtrls.values) {
      c.dispose();
    }
    for (final c in _courierPhoneCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _nameCtrlFor(String key, String fallback) =>
      _courierNameCtrls.putIfAbsent(
          key, () => TextEditingController(text: fallback));

  TextEditingController _phoneCtrlFor(String key, String fallback) =>
      _courierPhoneCtrls.putIfAbsent(
          key, () => TextEditingController(text: fallback));

  String _waPhone(String raw) {
    var d = raw.replaceAll(RegExp(r'[^\d]'), '');
    if (d.startsWith('00')) d = d.substring(2);
    if (d.length == 9 && d.startsWith('7')) d = '967$d';
    if (d.length == 10 && d.startsWith('07')) d = '967${d.substring(1)}';
    return d;
  }

  @override
  Widget build(BuildContext context) {
    final ordersById = {for (final o in widget.orders) o.id: o};
    final readyList =
        widget.records.where((r) => r.status == 'ready_notify').toList();
    final grouped = <String, List<SortingRecord>>{};
    for (final r in readyList) {
      final k = r.orderId.isNotEmpty
          ? r.orderId
          : (r.orderNo.isNotEmpty ? r.orderNo : r.customerName);
      grouped.putIfAbsent(k, () => []).add(r);
    }

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        const Text('📣 تم التجهيز والتبليغ (واتساب العميل + بيانات المندوب)',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        if (grouped.isEmpty)
          _emptyBox(
            Icons.campaign_outlined,
            'لا توجد طلبات جاهزة بانتظار التبليغ',
            'عند اعتماد المُجمّع لتجهيز أي طلب في الكيس، يظهر هنا لخدمة العملاء لتبليغ العميل مع اسم المندوب ورقمه.',
          ),
        ...grouped.entries.map((e) {
          final key = e.key;
          final recs = e.value;
          final first = recs.first;
          final ord = ordersById[first.orderId];
          final phone = first.customerPhone.isNotEmpty
              ? first.customerPhone
              : (ord == null
                  ? ''
                  : (ord.receiverPhone.isNotEmpty
                      ? ord.receiverPhone
                      : ord.address.phone));
          final userId =
              first.userId.isNotEmpty ? first.userId : (ord?.userId ?? '');
          final notified = recs.every((r) => r.customerNotified);
          final missingForOrder = widget.records
              .where((m) =>
                  m.status == 'missing_reported' &&
                  ((first.orderId.isNotEmpty && m.orderId == first.orderId) ||
                      (first.orderNo.isNotEmpty &&
                          m.orderNo == first.orderNo)))
              .toList();
          final totalPieces = recs.fold<int>(0, (s, r) => s + r.qty);

          final courierNameCtrl = _nameCtrlFor(
            key,
            ord?.courierName.isNotEmpty == true ? ord!.courierName : '',
          );
          final courierPhoneCtrl = _phoneCtrlFor(
            key,
            (ord?.deliveryWaybill['courierPhone'] ?? ord?.driverPhone ?? '')
                .toString(),
          );

          final cName = courierNameCtrl.text.trim();
          final cPhone = courierPhoneCtrl.text.trim();
          final remText = (ord != null && ord.remainingLocal > 0.5)
              ? formatMoney(ord.remainingLocal, ord.currency)
              : 'مدفوع بالكامل (0)';

          final msg = StringBuffer()
            ..writeln('مرحباً ${first.customerName} 👑')
            ..writeln(
                'طلبك رقم ${first.orderNo} جاهز للتسليم في يمن سيلو ($totalPieces قطعة).')
            ..writeln('المبلغ المتبقي عند الاستلام: $remText');
          if (cName.isNotEmpty || cPhone.isNotEmpty) {
            msg.writeln(
                'المندوب: ${cName.isNotEmpty ? cName : "سيتم تحديده"}'
                '${cPhone.isNotEmpty ? " · رقمه: $cPhone" : ""}');
          }
          if (missingForOrder.isNotEmpty) {
            msg.writeln(
                'ملاحظة: توجد ${missingForOrder.length} قطعة ناقصة وتم تعويض صافي قيمتها في محفظتك/فاتورتك.');
          }
          final readyText = msg.toString().trim();

          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.card,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: notified
                    ? AppColors.success.withOpacity(.5)
                    : AppColors.primary.withOpacity(.4),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${first.customerName} · ${first.orderNo}',
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: (notified ? AppColors.success : AppColors.primary)
                            .withOpacity(.12),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        notified ? 'تم التبليغ ✓' : 'بانتظار التبليغ',
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: notified ? AppColors.success : AppColors.primary,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  'القطع المجهزة: $totalPieces · الهاتف: ${phone.isEmpty ? "غير مسجل" : phone}',
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: courierNameCtrl,
                        onChanged: (_) => setState(() {}),
                        decoration: const InputDecoration(
                          labelText: 'اسم المندوب',
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: courierPhoneCtrl,
                        onChanged: (_) => setState(() {}),
                        keyboardType: TextInputType.phone,
                        decoration: const InputDecoration(
                          labelText: 'رقم المندوب',
                          isDense: true,
                        ),
                      ),
                    ),
                  ],
                ),
                if (missingForOrder.isNotEmpty) ...[
                  const SizedBox(height: 5),
                  Text(
                    '⚠️ تنبيه قطعة ناقصة: ${missingForOrder.map((m) => m.description).join("، ")}',
                    style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFFB26A00)),
                  ),
                ],
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    ElevatedButton.icon(
                      icon: const Icon(Icons.notifications_active_outlined,
                          size: 16),
                      label: Text(
                          notified ? 'إعادة التبليغ' : 'تبليغ داخل التطبيق'),
                      onPressed: () async {
                        await widget.ops.markOrderReadyAndNotified(
                          orderId: first.orderId,
                          orderNo: first.orderNo,
                          userId: userId,
                          recordsForOrder: recs,
                          customNote: readyText,
                        );
                        Get.snackbar('تم التبليغ 📣',
                            'أُرسل إشعار الجاهزية للعميل ${first.customerName}');
                      },
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.chat_outlined,
                          size: 16, color: AppColors.success),
                      label: const Text('واتساب جاهز للتسليم'),
                      onPressed: () async {
                        final clean = _waPhone(phone);
                        if (clean.isEmpty) {
                          widget.onCopy(
                              readyText, 'لا يوجد رقم هاتف — تم نسخ الرسالة');
                          return;
                        }
                        final uri = Uri.parse(
                            'https://wa.me/$clean?text=${Uri.encodeComponent(readyText)}');
                        await launchUrl(uri,
                            mode: LaunchMode.externalApplication);
                      },
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.copy, size: 15),
                      label: const Text('نسخ النص'),
                      onPressed: () =>
                          widget.onCopy(readyText, 'تم نسخ رسالة الجاهزية'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                _LivePreviewCard(
                  title: 'معاينة رسالة التبليغ للعميل',
                  text: readyText,
                  onCopy: () =>
                      widget.onCopy(readyText, 'تم نسخ رسالة الجاهزية'),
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
// 5. المرحلة 9: التوصيل اليمني (العهدة -> مكان التسليم -> تسوية الخزينة)
// ═══════════════════════════════════════════════════════════════════════════

class _Stage9DeliveryView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<DeliveryCollectionRecord> collections;
  final List<Order> orders;
  final bool isManager;
  final bool canAccounting;
  final String staffName;
  final Future<String> Function() pickImage;
  final void Function(String text, String label) onCopy;
  final void Function(BuildContext ctx, String url, String title) onZoom;

  const _Stage9DeliveryView({
    required this.ops,
    required this.collections,
    required this.orders,
    required this.isManager,
    required this.canAccounting,
    required this.staffName,
    required this.pickImage,
    required this.onCopy,
    required this.onZoom,
  });

  @override
  State<_Stage9DeliveryView> createState() => _Stage9DeliveryViewState();
}

class _Stage9DeliveryViewState extends State<_Stage9DeliveryView> {
  final TextEditingController _deliverySearchCtrl = TextEditingController();
  String _deliveryQuery = '';
  int _sectionMode = 0; // 0: الكل/التسليم | 1: العهدة | 2: الخزينة والتسوية

  @override
  void dispose() {
    _deliverySearchCtrl.dispose();
    super.dispose();
  }

  /// استلام العهدة من المستودع (صورة الأكياس قبل خروج المندوب — PR #9).
  Future<void> _newCustodyDialog() async {
    final activeOrders = widget.orders
        .where((o) =>
            o.status != OrderStatus.cancelled &&
            o.status != OrderStatus.delivered)
        .toList();
    Order? selectedOrder;
    final ordNoCtrl = TextEditingController();
    final custCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final courierCtrl = TextEditingController(text: widget.staffName);
    final courierPhoneCtrl = TextEditingController();
    final amtCtrl = TextEditingController();
    String currencyKey = 'north';
    String custodyPhotoUrl = '';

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
                const Text('📦 إثبات عهدة المندوب قبل الخروج من المستودع',
                    style:
                        TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900)),
                const SizedBox(height: 6),
                Text(
                  'ملاحظة يمن سيلو: يُلزم تصوير الأكياس فقط عند الاستلام كإثبات عهدة دون تصوير العميل.',
                  style: TextStyle(fontSize: 11, color: T.muted),
                ),
                const SizedBox(height: 10),
                if (activeOrders.isNotEmpty) ...[
                  DropdownButtonFormField<Order>(
                    value: selectedOrder,
                    isExpanded: true,
                    decoration: const InputDecoration(
                        labelText: 'اختر الطلب الجاهز لاستلام العهدة'),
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
                        ordNoCtrl.text = o.orderNo;
                        custCtrl.text = o.receiverName.isNotEmpty
                            ? o.receiverName
                            : o.address.receiverName;
                        phoneCtrl.text = o.receiverPhone.isNotEmpty
                            ? o.receiverPhone
                            : o.address.phone;
                        currencyKey = o.currency.key;
                        if (o.remainingLocal > 0) {
                          amtCtrl.text = o.remainingLocal.toStringAsFixed(0);
                        }
                      });
                    },
                  ),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.qr_code_scanner, size: 17),
                    label: const Text('📷 مسح باركود الكيس لاستلام العهدة'),
                    onPressed: () async {
                      final raw = await SelooBarcodeScannerSheet.scanSingle(
                        sctx,
                        title: '📷 مسح باركود العهدة',
                        subtitle: 'امسح باركود الكيس أو الفاتورة',
                      );
                      if (raw == null || raw.trim().isEmpty) return;
                      final norm = ManagerOpsParser.normalizeDigits(raw.trim());
                      final matched = ManagerOpsParser.matchOrderByCodeOrSuffix(
                          activeOrders, norm);
                      setSt(() {
                        if (matched != null) {
                          selectedOrder = matched;
                          ordNoCtrl.text = matched.orderNo;
                          custCtrl.text = matched.receiverName.isNotEmpty
                              ? matched.receiverName
                              : matched.address.receiverName;
                          phoneCtrl.text = matched.receiverPhone.isNotEmpty
                              ? matched.receiverPhone
                              : matched.address.phone;
                          currencyKey = matched.currency.key;
                          if (matched.remainingLocal > 0) {
                            amtCtrl.text =
                                matched.remainingLocal.toStringAsFixed(0);
                          }
                        } else {
                          ordNoCtrl.text = norm;
                        }
                      });
                    },
                  ),
                ],
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: ordNoCtrl,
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
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: courierCtrl,
                        decoration:
                            const InputDecoration(labelText: 'اسم المندوب'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: courierPhoneCtrl,
                        keyboardType: TextInputType.phone,
                        decoration:
                            const InputDecoration(labelText: 'رقم المندوب'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: amtCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                      labelText: 'المبلغ المطلوب تحصيله عند التسليم'),
                ),
                const SizedBox(height: 10),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: custodyPhotoUrl.isEmpty
                        ? AppColors.primary
                        : AppColors.success,
                  ),
                  icon: Icon(
                    custodyPhotoUrl.isEmpty
                        ? Icons.camera_alt_outlined
                        : Icons.check_circle_outline,
                    size: 18,
                  ),
                  label: Text(custodyPhotoUrl.isEmpty
                      ? '📷 تصوير الأكياس قبل الخروج (إجباري للعهدة) *'
                      : 'تم تصوير الأكياس وإثبات العهدة ✓'),
                  onPressed: () async {
                    final img = await widget.pickImage();
                    if (img.isNotEmpty) setSt(() => custodyPhotoUrl = img);
                  },
                ),
                const SizedBox(height: 12),
                ElevatedButton.icon(
                  icon: const Icon(Icons.local_shipping_outlined, size: 18),
                  label: const Text('اعتماد استلام العهدة ← خروج للتسليم'),
                  onPressed: () async {
                    if (custodyPhotoUrl.isEmpty) {
                      Get.snackbar(
                        'صورة الأكياس مطلوبة',
                        'يرجى تصوير الأكياس قبل الخروج لإثبات العهدة',
                        backgroundColor: AppColors.danger,
                        colorText: Colors.white,
                      );
                      return;
                    }
                    final rec = DeliveryCollectionRecord(
                      id: '',
                      orderId: selectedOrder?.id ?? '',
                      orderNo: ordNoCtrl.text.trim(),
                      customerName: custCtrl.text.trim(),
                      customerPhone: phoneCtrl.text.trim(),
                      courierName: courierCtrl.text.trim(),
                      courierPhone: courierPhoneCtrl.text.trim(),
                      custodyStatus: 'in_custody',
                      custodyPhotoUrl: custodyPhotoUrl,
                      custodyAt: DateTime.now(),
                      collectedAmount:
                          double.tryParse(amtCtrl.text.trim()) ?? 0,
                      currencyKey: currencyKey,
                      deliveredAt: DateTime.now(),
                    );
                    await widget.ops.saveCourierCustody(rec);
                    if (sctx.mounted) Navigator.of(sctx).pop();
                    Get.snackbar('تم استلام العهدة 📦',
                        'الطلب ${rec.orderNo} أصبح في عهدة ${rec.courierName}');
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// توثيق التسليم اليمني (باب المنزل / بقالة / أمانة) + صورة الكيس في مكانه النهائي (PR #9).
  Future<void> _newCollectionDialog({DeliveryCollectionRecord? fromCustody}) async {
    final activeOrders = widget.orders
        .where((o) => o.status != OrderStatus.cancelled)
        .toList();
    Order? selectedOrder;
    if (fromCustody != null && fromCustody.orderId.isNotEmpty) {
      for (final o in activeOrders) {
        if (o.id == fromCustody.orderId) {
          selectedOrder = o;
          break;
        }
      }
    }
    final ordNoCtrl = TextEditingController(text: fromCustody?.orderNo ?? '');
    final custCtrl = TextEditingController(text: fromCustody?.customerName ?? '');
    final phoneCtrl = TextEditingController(text: fromCustody?.customerPhone ?? '');
    final courierCtrl = TextEditingController(
      text: fromCustody?.courierName.isNotEmpty == true
          ? fromCustody!.courierName
          : widget.staffName,
    );
    final courierPhoneCtrl =
        TextEditingController(text: fromCustody?.courierPhone ?? '');
    final amtCtrl = TextEditingController(
      text: (fromCustody?.collectedAmount ?? 0) > 0
          ? fromCustody!.collectedAmount.toStringAsFixed(0)
          : '',
    );
    final commAmtCtrl = TextEditingController(
      text: (fromCustody?.courierCommissionAmount ?? 0) > 0
          ? fromCustody!.courierCommissionAmount.toStringAsFixed(0)
          : '',
    );
    final commRateCtrl = TextEditingController(
      text: (fromCustody?.courierCommissionRate ?? 0) > 0
          ? fromCustody!.courierCommissionRate.toStringAsFixed(1)
          : '',
    );
    final refCtrl = TextEditingController(text: fromCustody?.refNo ?? '');
    final noteCtrl = TextEditingController(text: fromCustody?.note ?? '');
    String method = fromCustody?.method ?? 'cash';
    String currencyKey = fromCustody?.currencyKey ?? 'north';
    String dropOffType = fromCustody?.dropOffType ?? 'home_door';
    String dropOffPhotoUrl = fromCustody?.dropOffPhotoUrl ?? '';
    String receiptUrl = fromCustody?.receiptImageUrl ?? '';
    String signatureUrl = fromCustody?.signatureUrl ?? '';
    bool showSigPad = false;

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
                const Text('🛵 تأكيد التسليم باليمن وتحصيل المبلغ',
                    style:
                        TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
                const SizedBox(height: 4),
                Text(
                  'ممنوع تصوير العميل — اختر مكان التسليم وصوّر الكيس في مكانه النهائي فقط.',
                  style: TextStyle(fontSize: 11, color: T.muted),
                ),
                const SizedBox(height: 10),
                if (fromCustody == null && activeOrders.isNotEmpty) ...[
                  DropdownButtonFormField<Order>(
                    value: selectedOrder,
                    isExpanded: true,
                    decoration: const InputDecoration(
                        labelText: 'اختر الطلب لتعبئة البيانات تلقائياً'),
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
                        ordNoCtrl.text = o.orderNo;
                        custCtrl.text = o.receiverName.isNotEmpty
                            ? o.receiverName
                            : o.address.receiverName;
                        phoneCtrl.text = o.receiverPhone.isNotEmpty
                            ? o.receiverPhone
                            : o.address.phone;
                        currencyKey = o.currency.key;
                        if (o.remainingLocal > 0) {
                          amtCtrl.text = o.remainingLocal.toStringAsFixed(0);
                        }
                      });
                    },
                  ),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    icon: const Icon(Icons.qr_code_scanner, size: 17),
                    label: const Text(
                      '📷 مسح باركود الكيس / الطلب للتعبئة الفورية',
                      style: TextStyle(
                          fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                    onPressed: () async {
                      final raw = await SelooBarcodeScannerSheet.scanSingle(
                        sctx,
                        title: '📷 مسح باركود الطلب للتسليم',
                        subtitle:
                            'امسح باركود الطلب أو الفاتورة لتعبئة بيانات العميل والمبلغ تلقائياً',
                      );
                      if (raw == null || raw.trim().isEmpty) return;
                      final norm = ManagerOpsParser.normalizeDigits(raw.trim());
                      final matched = ManagerOpsParser.matchOrderByCodeOrSuffix(
                              activeOrders, norm) ??
                          activeOrders.cast<Order?>().firstWhere(
                                (o) =>
                                    o != null &&
                                    (o.trackingNo.toLowerCase() ==
                                            norm.toLowerCase() ||
                                        o.orderNo.toLowerCase() ==
                                            norm.toLowerCase() ||
                                        o.items.any((it) =>
                                            it.sku.toLowerCase() ==
                                            norm.toLowerCase())),
                                orElse: () => null,
                              );
                      setSt(() {
                        if (matched != null) {
                          selectedOrder = matched;
                          ordNoCtrl.text = matched.orderNo;
                          custCtrl.text = matched.receiverName.isNotEmpty
                              ? matched.receiverName
                              : matched.address.receiverName;
                          phoneCtrl.text = matched.receiverPhone.isNotEmpty
                              ? matched.receiverPhone
                              : matched.address.phone;
                          currencyKey = matched.currency.key;
                          if (matched.remainingLocal > 0) {
                            amtCtrl.text =
                                matched.remainingLocal.toStringAsFixed(0);
                          }
                        } else {
                          ordNoCtrl.text = norm;
                        }
                      });
                    },
                  ),
                ],
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: ordNoCtrl,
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
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: courierCtrl,
                        decoration:
                            const InputDecoration(labelText: 'اسم المندوب'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: amtCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration:
                            const InputDecoration(labelText: 'المبلغ المحصل'),
                        onChanged: (_) => setSt(() {}),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: commAmtCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration: const InputDecoration(
                          labelText: 'عمولة المندوب (مبلغ ثابت)',
                          hintText: '0',
                        ),
                        onChanged: (_) => setSt(() {}),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: commRateCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration: const InputDecoration(
                          labelText: 'أو نسبة العمولة %',
                          hintText: 'مثال: 5',
                        ),
                        onChanged: (_) => setSt(() {}),
                      ),
                    ),
                  ],
                ),
                Builder(builder: (_) {
                  final calc = PricingService.computeCourierCashNet(
                    collectedAmount: double.tryParse(amtCtrl.text.trim()) ?? 0,
                    commissionAmount:
                        double.tryParse(commAmtCtrl.text.trim()) ?? 0,
                    commissionRate:
                        double.tryParse(commRateCtrl.text.trim()) ?? 0,
                  );
                  return Container(
                    margin: const EdgeInsets.only(top: 6),
                    padding: const EdgeInsets.symmetric(
                        horizontal: 10, vertical: 8),
                    decoration: BoxDecoration(
                      color: AppColors.success.withOpacity(.09),
                      borderRadius: BorderRadius.circular(10),
                      border:
                          Border.all(color: AppColors.success.withOpacity(.3)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '🧮 حاسبة الكاش: خصم عمولة ${calc.commissionAmount.toStringAsFixed(0)}',
                            style: TextStyle(fontSize: 11, color: T.muted),
                          ),
                        ),
                        Text(
                          'الصافي للخزينة: ${calc.netHandoverAmount.toStringAsFixed(0)}',
                          style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w900,
                            color: AppColors.success,
                          ),
                        ),
                      ],
                    ),
                  );
                }),
                const SizedBox(height: 8),
                const Text('📍 مكان التسليم (طبيعة المجتمع اليمني):',
                    style:
                        TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: const [
                    ('home_door', '🚪 باب المنزل'),
                    ('grocery_baqala', '🏪 بقالة'),
                    ('amana_trust', '🤝 أمانة / مستودع'),
                    ('office', '🏢 مكتب تسليم'),
                  ].map((opt) {
                    return ChoiceChip(
                      label: Text(opt.$2, style: const TextStyle(fontSize: 11)),
                      selected: dropOffType == opt.$1,
                      onSelected: (_) => setSt(() => dropOffType = opt.$1),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: method,
                        decoration:
                            const InputDecoration(labelText: 'طريقة التحصيل'),
                        items: const [
                          DropdownMenuItem(value: 'cash', child: Text('نقدي')),
                          DropdownMenuItem(
                              value: 'transfer', child: Text('حوالة / سند')),
                        ],
                        onChanged: (v) => setSt(() => method = v ?? 'cash'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: currencyKey,
                        decoration: const InputDecoration(labelText: 'العملة'),
                        items: const [
                          DropdownMenuItem(
                              value: 'north', child: Text('ريال شمال')),
                          DropdownMenuItem(
                              value: 'south', child: Text('ريال جنوب')),
                          DropdownMenuItem(
                              value: 'sar', child: Text('ريال سعودي')),
                          DropdownMenuItem(value: 'usd', child: Text('دولار')),
                        ],
                        onChanged: (v) =>
                            setSt(() => currencyKey = v ?? 'north'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: refCtrl,
                        decoration: const InputDecoration(
                            labelText: 'رقم السند / الحوالة'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: noteCtrl,
                        decoration: const InputDecoration(labelText: 'ملاحظة'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: dropOffPhotoUrl.isEmpty
                        ? AppColors.primary
                        : AppColors.success,
                  ),
                  icon: Icon(
                    dropOffPhotoUrl.isEmpty
                        ? Icons.camera_alt_outlined
                        : Icons.check_circle_outline,
                    size: 18,
                  ),
                  label: Text(dropOffPhotoUrl.isEmpty
                      ? '📷 صورة الكيس بمكان التسليم (بدون العميل) *'
                      : 'تم تصوير الكيس في مكان التسليم ✓'),
                  onPressed: () async {
                    final img = await widget.pickImage();
                    if (img.isNotEmpty) setSt(() => dropOffPhotoUrl = img);
                  },
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        icon: Icon(
                          receiptUrl.isEmpty
                              ? Icons.receipt_long_outlined
                              : Icons.check_circle_outline,
                          size: 17,
                        ),
                        label: Text(receiptUrl.isEmpty
                            ? 'صورة الحوالة/السند'
                            : 'تم إرفاق السند ✓'),
                        onPressed: () async {
                          final img = await widget.pickImage();
                          if (img.isNotEmpty) setSt(() => receiptUrl = img);
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        icon: Icon(
                          signatureUrl.isEmpty
                              ? Icons.draw_outlined
                              : Icons.verified_outlined,
                          size: 17,
                        ),
                        label: Text(signatureUrl.isEmpty
                            ? 'توقيع (اختياري)'
                            : 'تم التوقيع ✓'),
                        onPressed: () =>
                            setSt(() => showSigPad = !showSigPad),
                      ),
                    ),
                  ],
                ),
                if (showSigPad) ...[
                  const SizedBox(height: 10),
                  SignaturePadWidget(
                    confirmLabel: 'اعتماد توقيع المستلم',
                    onConfirm: (pngBytes) async {
                      setSt(() {
                        signatureUrl =
                            'data:image/png;base64,${base64Encode(pngBytes)}';
                        showSigPad = false;
                      });
                    },
                  ),
                ],
                const SizedBox(height: 14),
                ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.success),
                  icon: const Icon(Icons.check_circle_outline, size: 18),
                  label: const Text('تم التسليم والتحصيل ✓'),
                  onPressed: () async {
                    if (dropOffPhotoUrl.isEmpty && receiptUrl.isEmpty) {
                      Get.snackbar(
                        'صورة إثبات التسليم مطلوبة',
                        'يرجى تصوير الكيس في مكانه النهائي (بدون تصوير العميل)',
                        backgroundColor: AppColors.danger,
                        colorText: Colors.white,
                      );
                      return;
                    }
                    final rec = DeliveryCollectionRecord(
                      id: fromCustody?.id ?? '',
                      orderId: selectedOrder?.id ?? fromCustody?.orderId ?? '',
                      orderNo: ordNoCtrl.text.trim(),
                      customerName: custCtrl.text.trim(),
                      customerPhone: phoneCtrl.text.trim(),
                      courierName: courierCtrl.text.trim(),
                      courierPhone: courierPhoneCtrl.text.trim(),
                      custodyStatus: 'delivered',
                      custodyPhotoUrl: fromCustody?.custodyPhotoUrl ?? '',
                      custodyAt: fromCustody?.custodyAt,
                      dropOffType: dropOffType,
                      dropOffPhotoUrl: dropOffPhotoUrl,
                      method: method,
                      collectedAmount:
                          double.tryParse(amtCtrl.text.trim()) ?? 0,
                      courierCommissionAmount: PricingService.computeCourierCashNet(
                        collectedAmount:
                            double.tryParse(amtCtrl.text.trim()) ?? 0,
                        commissionAmount:
                            double.tryParse(commAmtCtrl.text.trim()) ?? 0,
                        commissionRate:
                            double.tryParse(commRateCtrl.text.trim()) ?? 0,
                      ).commissionAmount,
                      courierCommissionRate:
                          double.tryParse(commRateCtrl.text.trim()) ?? 0,
                      netHandoverAmount: PricingService.computeCourierCashNet(
                        collectedAmount:
                            double.tryParse(amtCtrl.text.trim()) ?? 0,
                        commissionAmount:
                            double.tryParse(commAmtCtrl.text.trim()) ?? 0,
                        commissionRate:
                            double.tryParse(commRateCtrl.text.trim()) ?? 0,
                      ).netHandoverAmount,
                      currencyKey: currencyKey,
                      refNo: refCtrl.text.trim(),
                      receiptImageUrl: receiptUrl,
                      signatureUrl: signatureUrl,
                      note: noteCtrl.text.trim(),
                      deliveredAt: DateTime.now(),
                    );
                    await widget.ops.saveDeliveryCollection(rec);
                    if (sctx.mounted) Navigator.of(sctx).pop();
                    Get.snackbar('تم التسليم ✓',
                        'سُجّل تسليم ${rec.orderNo} (${rec.dropOffTypeAr}) بنجاح');
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// تسوية ذمة المندوب وتوريد الكاش/السند للخزينة (PR #10).
  Future<void> _settleCourierDialog({
    required String courierName,
    required List<DeliveryCollectionRecord> records,
  }) async {
    final refCtrl = TextEditingController();
    String voucherUrl = '';
    final cashSum = records
        .where((r) => r.method == 'cash')
        .fold<double>(0, (s, r) => s + r.collectedAmount);
    final transferSum = records
        .where((r) => r.method != 'cash')
        .fold<double>(0, (s, r) => s + r.collectedAmount);
    final commSum = records.fold<double>(
        0, (s, r) => s + r.effectiveCommission);
    final netCashSum = records
        .where((r) => r.method == 'cash')
        .fold<double>(0, (s, r) => s + r.effectiveNetHandover);

    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) => AlertDialog(
          title: Text('🏦 تسوية ذمة المندوب: $courierName',
              style:
                  const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('عدد الطلبات المسلمة غير المسوّاة: ${records.length}',
                    style: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text('💵 إجمالي الكاش المحصل: ${cashSum.toStringAsFixed(0)}',
                    style: const TextStyle(
                        fontSize: 11.5, fontWeight: FontWeight.w800)),
                Text('🧮 عمولة المندوب المخصومة: -${commSum.toStringAsFixed(0)}',
                    style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: T.warning)),
                Text('✅ صافي الكاش المطلوب توريده للخزينة: ${netCashSum.toStringAsFixed(0)}',
                    style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        color: AppColors.success)),
                Text('🏦 إجمالي الحوالات/السندات: ${transferSum.toStringAsFixed(0)}',
                    style: const TextStyle(
                        fontSize: 11.5, color: AppColors.primary)),
                const SizedBox(height: 10),
                TextField(
                  controller: refCtrl,
                  decoration: const InputDecoration(
                    labelText: 'رقم سند قبض الخزينة / الإيصال',
                  ),
                ),
                const SizedBox(height: 10),
                ElevatedButton.icon(
                  icon: Icon(
                    voucherUrl.isEmpty
                        ? Icons.receipt_long_outlined
                        : Icons.check_circle_outline,
                    size: 18,
                  ),
                  label: Text(voucherUrl.isEmpty
                      ? '📷 تصوير سند إيصال التوريد *'
                      : 'تم إرفاق صورة سند الخزينة ✓'),
                  onPressed: () async {
                    final img = await widget.pickImage();
                    if (img.isNotEmpty) setSt(() => voucherUrl = img);
                  },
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
              style: ElevatedButton.styleFrom(backgroundColor: AppColors.success),
              onPressed: () async {
                if (voucherUrl.isEmpty && refCtrl.text.trim().isEmpty) {
                  Get.snackbar('تنبيه', 'أرفق صورة السند أو رقم الإيصال أولاً');
                  return;
                }
                await widget.ops.settleCourierCollectionsBatch(
                  records: records,
                  voucherUrl: voucherUrl,
                  voucherRefNo: refCtrl.text.trim(),
                  settledByName: widget.staffName,
                );
                if (dctx.mounted) Navigator.of(dctx).pop();
                Get.snackbar('تمت التسوية ✓',
                    'أُغلقت ذمة المندوب $courierName ووردت المبالغ للخزينة');
              },
              child: const Text('إغلاق ذمة المندوب وتوريد الخزينة ✓'),
            ),
          ],
        ),
      ),
    );
  }

  String _collectionSummaryText() {
    final b = StringBuffer();
    b.writeln('🛵 كشف تحصيل الطلبات المسلمة — يمن سيلو');
    double cash = 0;
    double transfer = 0;
    for (final c in widget.collections) {
      if (c.method == 'cash') {
        cash += c.collectedAmount;
      } else {
        transfer += c.collectedAmount;
      }
      b.writeln(
          '• ${c.orderNo} | ${c.customerName} | ${c.dropOffTypeAr} | ${c.method == "cash" ? "نقدي" : "حوالة"} ${c.collectedAmount.toStringAsFixed(0)} ${AppCurrencyX.fromKey(c.currencyKey).shortAr}${c.refNo.isNotEmpty ? " (سند: ${c.refNo})" : ""}');
    }
    b.writeln('💵 إجمالي النقدي: ${cash.toStringAsFixed(0)}');
    b.writeln('🏦 إجمالي الحوالات: ${transfer.toStringAsFixed(0)}');
    return b.toString().trim();
  }

  @override
  Widget build(BuildContext context) {
    final cashTotal = widget.collections
        .where((c) => c.custodyStatus != 'in_custody' && c.method == 'cash')
        .fold<double>(0, (s, c) => s + c.collectedAmount);
    final transferTotal = widget.collections
        .where((c) => c.custodyStatus != 'in_custody' && c.method != 'cash')
        .fold<double>(0, (s, c) => s + c.collectedAmount);
    final totalCommission = widget.collections
        .where((c) => c.custodyStatus != 'in_custody')
        .fold<double>(0, (s, c) => s + c.effectiveCommission);
    final netCashAfterCommission = widget.collections
        .where((c) => c.custodyStatus != 'in_custody' && c.method == 'cash')
        .fold<double>(0, (s, c) => s + c.effectiveNetHandover);
    final custodyCount =
        widget.collections.where((c) => c.custodyStatus == 'in_custody').length;
    final unsettledDelivered = widget.collections
        .where((c) =>
            c.custodyStatus == 'delivered' && !c.courierSettled)
        .toList();

    // تجميع العهد غير المسواة حسب المندوب للوحة الخزينة (PR #10)
    final unsettledByCourier = <String, List<DeliveryCollectionRecord>>{};
    for (final c in unsettledDelivered) {
      final cname =
          c.courierName.trim().isNotEmpty ? c.courierName.trim() : 'مندوب غير محدد';
      unsettledByCourier.putIfAbsent(cname, () => []).add(c);
    }

    final filtered = widget.collections.where((c) {
      if (_sectionMode == 1 && c.custodyStatus != 'in_custody') return false;
      final dq =
          ManagerOpsParser.normalizeDigits(_deliveryQuery).trim().toLowerCase();
      if (dq.isEmpty) return true;
      return c.orderNo.toLowerCase().contains(dq) ||
          c.customerName.toLowerCase().contains(dq) ||
          c.customerPhone.toLowerCase().contains(dq) ||
          c.courierName.toLowerCase().contains(dq) ||
          c.refNo.toLowerCase().contains(dq);
    }).toList();

    return ListView(
      padding: const EdgeInsets.all(12),
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: T.card,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: T.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('نقدي مسلّم',
                            style: TextStyle(fontSize: 10.5, color: T.muted)),
                        Text(cashTotal.toStringAsFixed(0),
                            style: const TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w900,
                                color: AppColors.success)),
                      ],
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('حوالات / سندات',
                            style: TextStyle(fontSize: 10.5, color: T.muted)),
                        Text(transferTotal.toStringAsFixed(0),
                            style: const TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w900,
                                color: AppColors.primary)),
                      ],
                    ),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text('عُهَد جارية',
                          style: TextStyle(fontSize: 10.5, color: T.muted)),
                      Text('$custodyCount',
                          style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.w900,
                              color: T.warning)),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                decoration: BoxDecoration(
                  color: AppColors.primary.withOpacity(.08),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        '🧮 حاسبة الكاش: خصم عمولة المناديب (-${totalCommission.toStringAsFixed(0)})',
                        style: TextStyle(fontSize: 11, color: T.muted),
                      ),
                    ),
                    Text(
                      'صافي الخزينة: ${netCashAfterCommission.toStringAsFixed(0)}',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w900,
                        color: AppColors.success,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.inventory_2_outlined, size: 16),
                      label: const Text('📦 استلام عهدة',
                          style: TextStyle(fontSize: 11.5)),
                      onPressed: _newCustodyDialog,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: ElevatedButton.icon(
                      icon: const Icon(Icons.add_task, size: 16),
                      label: const Text('🛵 تسجيل تسليم',
                          style: TextStyle(fontSize: 11.5)),
                      onPressed: () => _newCollectionDialog(),
                    ),
                  ),
                ],
              ),
              if (widget.collections.isNotEmpty) ...[
                const SizedBox(height: 8),
                _LivePreviewCard(
                  title: 'معاينة كشف تحصيل المندوب (واتساب)',
                  text: _collectionSummaryText(),
                  onCopy: () => widget.onCopy(
                      _collectionSummaryText(), 'تم نسخ كشف تحصيل المندوب'),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 10),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text('الكل (${widget.collections.length})',
                      style: const TextStyle(fontSize: 11)),
                  selected: _sectionMode == 0,
                  onSelected: (_) => setState(() => _sectionMode = 0),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text('📦 العُهد الجارية ($custodyCount)',
                      style: const TextStyle(fontSize: 11)),
                  selected: _sectionMode == 1,
                  onSelected: (_) => setState(() => _sectionMode = 1),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: ChoiceChip(
                  label: Text(
                      '🏦 الخزينة وتسوية المناديب (${unsettledByCourier.length})',
                      style: const TextStyle(fontSize: 11)),
                  selected: _sectionMode == 2,
                  onSelected: (_) => setState(() => _sectionMode = 2),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),

        // ── قسم تسوية الخزينة للمحاسب (PR #10)
        if (_sectionMode == 2) ...[
          const Text('🏦 لوحة الخزينة وإغلاق عُهَد المناديب',
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
          const SizedBox(height: 8),
          if (unsettledByCourier.isEmpty)
            _emptyBox(
              Icons.account_balance_outlined,
              'تمت تسوية جميع ذمم المناديب ✓',
              'لا توجد مبالغ كاش أو سندات معلّقة بانتظار التوريد للخزينة.',
            ),
          ...unsettledByCourier.entries.map((entry) {
            final cName = entry.key;
            final recs = entry.value;
            final cash = recs
                .where((r) => r.method == 'cash')
                .fold<double>(0, (s, r) => s + r.collectedAmount);
            final transfer = recs
                .where((r) => r.method != 'cash')
                .fold<double>(0, (s, r) => s + r.collectedAmount);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: T.warning.withOpacity(.55)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.delivery_dining,
                          color: AppColors.primary, size: 20),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '🛵 $cName (${recs.length} تسليمات)',
                          style: const TextStyle(
                              fontSize: 13, fontWeight: FontWeight.w900),
                        ),
                      ),
                      Text(
                        'صافي كاش: ${recs.where((r) => r.method == 'cash').fold<double>(0, (s, r) => s + r.effectiveNetHandover).toStringAsFixed(0)}',
                        style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w900,
                            color: AppColors.success),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'إجمالي كاش: ${cash.toStringAsFixed(0)} · عمولة مخصومة: -${recs.fold<double>(0, (s, r) => s + r.effectiveCommission).toStringAsFixed(0)} · حوالات: ${transfer.toStringAsFixed(0)} · الطلبات: ${recs.map((r) => r.orderNo).join("، ")}',
                    style: TextStyle(fontSize: 11, color: T.muted),
                  ),
                  if (widget.canAccounting) ...[
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.success),
                        icon: const Icon(Icons.verified_outlined, size: 17),
                        label: const Text(
                            'توريد الكاش + تصوير السند ← إغلاق ذمة المندوب'),
                        onPressed: () => _settleCourierDialog(
                          courierName: cName,
                          records: recs,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            );
          }),
        ] else ...[
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _deliverySearchCtrl,
                  decoration: InputDecoration(
                    hintText:
                        '🔍 بحث أو مسح باركود التسليم (رقم الطلب / المندوب / العميل)',
                    isDense: true,
                    contentPadding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    suffixIcon: _deliveryQuery.isNotEmpty
                        ? IconButton(
                            icon: const Icon(Icons.close, size: 17),
                            onPressed: () {
                              _deliverySearchCtrl.clear();
                              setState(() => _deliveryQuery = '');
                            },
                          )
                        : null,
                  ),
                  onChanged: (v) => setState(() => _deliveryQuery = v),
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                ),
                icon: const Icon(Icons.qr_code_scanner, size: 18),
                label: const Text('كاميرا',
                    style:
                        TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                onPressed: () async {
                  final raw = await SelooBarcodeScannerSheet.scanSingle(
                    context,
                    title: '📷 مسح باركود الطلب المسلم',
                    subtitle: 'ابحث عن سند التسليم بالكاميرا مباشرة',
                  );
                  if (raw != null && raw.trim().isNotEmpty && mounted) {
                    final norm = ManagerOpsParser.normalizeDigits(raw.trim());
                    _deliverySearchCtrl.text = norm;
                    setState(() => _deliveryQuery = norm);
                  }
                },
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (filtered.isEmpty)
            _emptyBox(
              Icons.local_shipping_outlined,
              'لا توجد سجلات توصيل مطابقة',
              'يبدأ المندوب بتصوير الأكياس لاستلام العهدة، ثم عند التسليم يختار (باب المنزل / بقالة / أمانة) ويصور الكيس دون تصوير العميل.',
            ),
          ...filtered.map((c) {
            final cur = AppCurrencyX.fromKey(c.currencyKey);
            final isCustody = c.custodyStatus == 'in_custody';
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: c.courierSettled
                      ? AppColors.success.withOpacity(.6)
                      : isCustody
                          ? T.warning.withOpacity(.55)
                          : T.border,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${c.customerName} · ${c.orderNo}',
                          style: const TextStyle(
                              fontSize: 13, fontWeight: FontWeight.w900),
                        ),
                      ),
                      Text(
                        formatMoney(c.collectedAmount, cur),
                        style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w900,
                            color: AppColors.success),
                      ),
                    ],
                  ),
                  const SizedBox(height: 5),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _chip(c.custodyStatusAr),
                      if (!isCustody) _chip('📍 ${c.dropOffTypeAr}'),
                      if (!isCustody)
                        _chip(c.method == 'cash' ? '💵 نقدي' : '🏦 حوالة/سند'),
                      if (c.courierName.isNotEmpty)
                        _chip('🛵 ${c.courierName}'),
                      if (c.refNo.isNotEmpty) _chip('سند: ${c.refNo}'),
                      if (c.settlementRefNo.isNotEmpty)
                        _chip('خزينة: ${c.settlementRefNo}'),
                      _chip(c.courierSettled
                          ? '🏦 تم التوريد للخزينة ✓'
                          : c.accountingApproved
                              ? '✓ معتمد محاسبياً'
                              : '⏳ بانتظار التسوية'),
                    ],
                  ),
                  if (c.custodyPhotoUrl.isNotEmpty ||
                      c.dropOffPhotoUrl.isNotEmpty ||
                      c.receiptImageUrl.isNotEmpty ||
                      c.settlementVoucherUrl.isNotEmpty ||
                      c.signatureUrl.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        if (c.custodyPhotoUrl.isNotEmpty)
                          GestureDetector(
                            onTap: () => widget.onZoom(context,
                                c.custodyPhotoUrl, 'صورة العهدة ${c.orderNo}'),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: SizedBox(
                                width: 56,
                                height: 56,
                                child: SelooCachedImage(url: c.custodyPhotoUrl),
                              ),
                            ),
                          ),
                        if (c.dropOffPhotoUrl.isNotEmpty)
                          GestureDetector(
                            onTap: () => widget.onZoom(
                                context,
                                c.dropOffPhotoUrl,
                                'إثبات التسليم (${c.dropOffTypeAr})'),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: SizedBox(
                                width: 56,
                                height: 56,
                                child: SelooCachedImage(url: c.dropOffPhotoUrl),
                              ),
                            ),
                          ),
                        if (c.receiptImageUrl.isNotEmpty)
                          GestureDetector(
                            onTap: () => widget.onZoom(context,
                                c.receiptImageUrl, 'سند ${c.orderNo}'),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: SizedBox(
                                width: 56,
                                height: 56,
                                child: SelooCachedImage(url: c.receiptImageUrl),
                              ),
                            ),
                          ),
                        if (c.settlementVoucherUrl.isNotEmpty)
                          GestureDetector(
                            onTap: () => widget.onZoom(
                                context,
                                c.settlementVoucherUrl,
                                'سند خزينة ${c.settlementRefNo}'),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(8),
                              child: SizedBox(
                                width: 56,
                                height: 56,
                                child: SelooCachedImage(
                                    url: c.settlementVoucherUrl),
                              ),
                            ),
                          ),
                        if (c.signatureUrl.isNotEmpty)
                          GestureDetector(
                            onTap: () => widget.onZoom(context, c.signatureUrl,
                                'توقيع ${c.customerName}'),
                            child: Container(
                              width: 88,
                              height: 56,
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: T.border),
                              ),
                              child: SelooCachedImage(
                                  url: c.signatureUrl, fit: BoxFit.contain),
                            ),
                          ),
                      ],
                    ),
                  ],
                  if (isCustody) ...[
                    const SizedBox(height: 8),
                    ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.success),
                      icon: const Icon(Icons.check_circle_outline, size: 16),
                      label: const Text('تأكيد تسليم العهدة بالميدان ← تم التسليم'),
                      onPressed: () =>
                          _newCollectionDialog(fromCustody: c),
                    ),
                  ],
                  if (widget.canAccounting && !isCustody) ...[
                    const SizedBox(height: 6),
                    SwitchListTile.adaptive(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      title: const Text('اعتماد المحاسبة',
                          style: TextStyle(
                              fontSize: 12, fontWeight: FontWeight.w700)),
                      value: c.accountingApproved,
                      onChanged: (v) =>
                          widget.ops.approveDeliveryCollection(c.id, v),
                    ),
                  ],
                  if (widget.isManager)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        icon: const Icon(Icons.delete_outline,
                            size: 16, color: AppColors.danger),
                        label: const Text('حذف السجل بأمان',
                            style: TextStyle(
                                fontSize: 11, color: AppColors.danger)),
                        onPressed: () async {
                          final reason = await _askReasonAndConfirm(
                            context,
                            title: 'حذف سجل التحصيل بأمان',
                            message: 'سيتم توثيق الحذف في سجل الرقابة المحاسبية.',
                            confirmLabel: 'حذف السجل',
                          );
                          if (reason == null) return;
                          await widget.ops.safeDeleteDeliveryCollection(
                            rec: c,
                            reason: reason,
                          );
                        },
                      ),
                    ),
                ],
              ),
            );
          }),
        ],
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

Future<String?> _askReasonAndConfirm(
  BuildContext ctx, {
  required String title,
  required String message,
  required String confirmLabel,
}) async {
  final reasonCtrl = TextEditingController();
  return showDialog<String>(
    context: ctx,
    builder: (dctx) => AlertDialog(
      title: Text(title,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(message, style: TextStyle(fontSize: 11.5, color: T.muted)),
          const SizedBox(height: 10),
          TextField(
            controller: reasonCtrl,
            decoration: const InputDecoration(
              labelText: 'السبب (لتوثيق الرقابة)',
              hintText: 'مثال: إدخال مكرر أو تعديل مرحلة',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(dctx).pop(null),
          child: const Text('إلغاء'),
        ),
        ElevatedButton(
          onPressed: () => Navigator.of(dctx).pop(reasonCtrl.text.trim()),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
}

class _LivePreviewCard extends StatelessWidget {
  final String title;
  final String text;
  final VoidCallback onCopy;

  const _LivePreviewCard({
    required this.title,
    required this.text,
    required this.onCopy,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: T.soft.withOpacity(.7),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: T.border),
      ),
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          tilePadding: const EdgeInsets.symmetric(horizontal: 10),
          childrenPadding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
          dense: true,
          title: Row(
            children: [
              const Icon(Icons.visibility_outlined,
                  size: 15, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(title,
                    style: const TextStyle(
                        fontSize: 11, fontWeight: FontWeight.w800)),
              ),
              TextButton.icon(
                style: TextButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 6)),
                icon: const Icon(Icons.copy, size: 13),
                label: const Text('نسخ', style: TextStyle(fontSize: 10.5)),
                onPressed: onCopy,
              ),
            ],
          ),
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: T.border),
              ),
              child: SelectableText(
                text,
                style: const TextStyle(
                    fontSize: 10.5, height: 1.4, fontFamily: 'monospace'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}


// ═══════════════════════════════════════════════════════════════════════════
// 6. رحلات الشحن الخارجي (السعودية ← مقر الشركة باليمن)
// ═══════════════════════════════════════════════════════════════════════════

class _KsaToHqTripsView extends StatefulWidget {
  final ManagerOpsService ops;
  final List<SheinShipment> shipments;
  final String staffName;
  final bool canAccounting;
  final Future<String> Function() pickImage;
  final void Function(BuildContext ctx, String url, String title) onZoom;

  const _KsaToHqTripsView({
    required this.ops,
    required this.shipments,
    required this.staffName,
    required this.canAccounting,
    required this.pickImage,
    required this.onZoom,
  });

  @override
  State<_KsaToHqTripsView> createState() => _KsaToHqTripsViewState();
}

class _KsaToHqTripsViewState extends State<_KsaToHqTripsView> {
  Future<void> _openCarrierDialog([KsaCarrier? existing]) async {
    final nameCtrl = TextEditingController(text: existing?.name ?? '');
    final phoneCtrl = TextEditingController(text: existing?.phone ?? '');
    final costCtrl = TextEditingController(
      text: (existing?.unitCostSar ?? 0) > 0
          ? existing!.unitCostSar.toStringAsFixed(2)
          : '',
    );
    final noteCtrl = TextEditingController(text: existing?.notes ?? '');
    String costUnit = existing?.costUnit ?? 'carton';

    await showDialog<void>(
      context: context,
      builder: (dctx) => StatefulBuilder(
        builder: (dctx, setSt) => AlertDialog(
          title: Text(
            existing == null
                ? '🚛 إضافة مكتب شحن / سائق (السعودية)'
                : '✏️ تعديل بيانات ${existing.name}',
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'اسم مكتب الشحن أو السائق *',
                    hintText: 'مثال: مكتب الصقر / السائق أبو محمد',
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'رقم الجوال (السعودية / اليمن)',
                  ),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  value: costUnit,
                  decoration: const InputDecoration(labelText: 'وحدة التسعير'),
                  items: const [
                    DropdownMenuItem(value: 'carton', child: Text('لكل كرتونة')),
                    DropdownMenuItem(value: 'kg', child: Text('لكل كيلو (KG)')),
                  ],
                  onChanged: (v) => setSt(() => costUnit = v ?? 'carton'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: costCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                    labelText: 'سعر الوحدة الافتراضي (ر.س)',
                    hintText: 'مثال: 50',
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: noteCtrl,
                  decoration: const InputDecoration(labelText: 'ملاحظات (اختياري)'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dctx).pop(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton.icon(
              icon: const Icon(Icons.save_outlined, size: 17),
              label: const Text('حفظ المكتب/السائق ✓'),
              onPressed: () async {
                final name = nameCtrl.text.trim();
                if (name.isEmpty) {
                  Get.snackbar('تنبيه', 'أدخل اسم مكتب الشحن أو السائق أولاً');
                  return;
                }
                final now = DateTime.now();
                await widget.ops.saveKsaCarrier(
                  KsaCarrier(
                    id: existing?.id ?? '',
                    name: name,
                    phone: phoneCtrl.text.trim(),
                    costUnit: costUnit,
                    unitCostSar: double.tryParse(costCtrl.text.trim()) ?? 0,
                    notes: noteCtrl.text.trim(),
                    active: true,
                    createdAt: existing?.createdAt ?? now,
                    updatedAt: now,
                  ),
                );
                if (dctx.mounted) Navigator.of(dctx).pop();
                Get.snackbar('تم الحفظ ✓', 'حُفظت بيانات $name بنجاح');
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openCreateTripSheet(List<KsaCarrier> carriers) async {
    KsaCarrier? selectedCarrier = carriers.isNotEmpty ? carriers.first : null;
    final carrierNameCtrl =
        TextEditingController(text: selectedCarrier?.name ?? '');
    final carrierPhoneCtrl =
        TextEditingController(text: selectedCarrier?.phone ?? '');
    String costUnit = selectedCarrier?.costUnit ?? 'carton';
    final unitCountCtrl = TextEditingController(text: '1');
    final unitCostCtrl = TextEditingController(
      text: (selectedCarrier?.unitCostSar ?? 0) > 0
          ? selectedCarrier!.unitCostSar.toStringAsFixed(2)
          : '0',
    );
    final totalCostCtrl = TextEditingController(
      text: (selectedCarrier?.unitCostSar ?? 0) > 0
          ? selectedCarrier!.unitCostSar.toStringAsFixed(2)
          : '',
    );
    final rateCtrl = TextEditingController(text: '140');
    final noteCtrl = TextEditingController();
    String allocationMode = 'by_pieces';
    String receiptUrl = '';
    bool showAllShipments = false;

    final eligiblePool = widget.shipments
        .where((s) => s.ksaShippingStatus != 'hq_received')
        .toList();
    final initialPool =
        eligiblePool.isNotEmpty ? eligiblePool : widget.shipments;
    final selectedIds = <String>{};

    void recalcFromUnits() {
      final units = double.tryParse(unitCountCtrl.text.trim()) ?? 0;
      final rate = double.tryParse(unitCostCtrl.text.trim()) ?? 0;
      if (units > 0 && rate > 0) {
        totalCostCtrl.text = (units * rate).toStringAsFixed(2);
      }
    }

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (sctx) => StatefulBuilder(
        builder: (sctx, setSt) {
          final visibleShips = showAllShipments ? widget.shipments : initialPool;
          final pickedShips = widget.shipments
              .where((s) => selectedIds.contains(s.id))
              .toList();
          final totalCostSar = double.tryParse(totalCostCtrl.text.trim()) ?? 0;
          final previewAlloc = PricingService.allocateKsaTripCosts(
            totalCostSar: totalCostSar,
            shipments: pickedShips
                .map((s) => KsaShipmentWeight(
                      id: s.id,
                      pieces: s.sectionPieces > 0 ? s.sectionPieces : 1,
                    ))
                .toList(),
            mode: allocationMode,
          );

          return Padding(
            padding: EdgeInsets.only(
              left: 16,
              right: 16,
              top: 14,
              bottom: MediaQuery.of(sctx).viewInsets.bottom + 18,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '🚛 تسيير رحلة شحن من السعودية إلى مقر الشركة',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'اختر المكتب/السائق، حدد الشحنات الجاهزة في السعودية، وأدخل التكلفة الإجمالية ليتم توزيعها آلياً على كل طلب.',
                    style: TextStyle(fontSize: 11, color: T.muted),
                  ),
                  const SizedBox(height: 10),
                  if (carriers.isNotEmpty) ...[
                    DropdownButtonFormField<KsaCarrier>(
                      value: selectedCarrier,
                      isExpanded: true,
                      decoration: const InputDecoration(
                          labelText: 'اختر مكتب الشحن / السائق المحفوظ'),
                      items: carriers
                          .map((c) => DropdownMenuItem<KsaCarrier>(
                                value: c,
                                child: Text(
                                  '${c.name} (${c.unitCostSar.toStringAsFixed(0)} ر.س/${c.costUnitAr})',
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ))
                          .toList(),
                      onChanged: (c) {
                        if (c == null) return;
                        setSt(() {
                          selectedCarrier = c;
                          carrierNameCtrl.text = c.name;
                          carrierPhoneCtrl.text = c.phone;
                          costUnit = c.costUnit;
                          unitCostCtrl.text = c.unitCostSar.toStringAsFixed(2);
                          recalcFromUnits();
                        });
                      },
                    ),
                    const SizedBox(height: 8),
                  ],
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: carrierNameCtrl,
                          decoration: const InputDecoration(
                              labelText: 'اسم المكتب / السائق *'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: carrierPhoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration:
                              const InputDecoration(labelText: 'رقم الجوال'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: unitCountCtrl,
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          decoration: InputDecoration(
                            labelText: costUnit == 'kg'
                                ? 'الوزن (كيلو)'
                                : 'عدد الكراتين',
                          ),
                          onChanged: (_) => setSt(recalcFromUnits),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: unitCostCtrl,
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          decoration:
                              const InputDecoration(labelText: 'سعر الوحدة ر.س'),
                          onChanged: (_) => setSt(recalcFromUnits),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: totalCostCtrl,
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          decoration: const InputDecoration(
                              labelText: 'التكلفة الإجمالية ر.س *'),
                          onChanged: (_) => setSt(() {}),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: Wrap(
                          spacing: 6,
                          children: [
                            ChoiceChip(
                              label: const Text('حسب القطع',
                                  style: TextStyle(fontSize: 11)),
                              selected: allocationMode == 'by_pieces',
                              onSelected: (_) =>
                                  setSt(() => allocationMode = 'by_pieces'),
                            ),
                            ChoiceChip(
                              label: const Text('بالتساوي',
                                  style: TextStyle(fontSize: 11)),
                              selected: allocationMode == 'equal',
                              onSelected: (_) =>
                                  setSt(() => allocationMode = 'equal'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      SizedBox(
                        width: 105,
                        child: TextField(
                          controller: rateCtrl,
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          decoration: const InputDecoration(
                            labelText: 'صرف SAR←YER',
                            isDense: true,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Text(
                        '📦 الشحنات المرتبطة بالرحلة (${selectedIds.length}/${visibleShips.length}):',
                        style: const TextStyle(
                            fontSize: 12, fontWeight: FontWeight.w900),
                      ),
                      const Spacer(),
                      TextButton(
                        onPressed: () =>
                            setSt(() => showAllShipments = !showAllShipments),
                        child: Text(
                          showAllShipments ? 'الجاهزة فقط' : 'عرض الكل',
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                    ],
                  ),
                  Container(
                    constraints: const BoxConstraints(maxHeight: 190),
                    decoration: BoxDecoration(
                      color: T.card,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: T.border),
                    ),
                    child: visibleShips.isEmpty
                        ? Padding(
                            padding: const EdgeInsets.all(14),
                            child: Text(
                              'لا توجد شحنات متاحة للربط حالياً.',
                              style: TextStyle(fontSize: 11.5, color: T.muted),
                            ),
                          )
                        : ListView.builder(
                            shrinkWrap: true,
                            itemCount: visibleShips.length,
                            itemBuilder: (_, idx) {
                              final sh = visibleShips[idx];
                              final checked = selectedIds.contains(sh.id);
                              final allocVal =
                                  previewAlloc.costByShipmentIdSar[sh.id] ?? 0;
                              return CheckboxListTile(
                                dense: true,
                                value: checked,
                                onChanged: (v) => setSt(() {
                                  if (v == true) {
                                    selectedIds.add(sh.id);
                                  } else {
                                    selectedIds.remove(sh.id);
                                  }
                                }),
                                title: Text(
                                  '${sh.sheinOrderNo.isNotEmpty ? sh.sheinOrderNo : sh.customerLabel} · ${sh.sectionPieces} قطعة',
                                  style: const TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800),
                                ),
                                subtitle: Text(
                                  '${sh.trackingNo.isNotEmpty ? "تتبع: ${sh.trackingNo}" : sh.statusStageAr}'
                                  '${checked && allocVal > 0 ? " · حصة التكلفة: ${allocVal.toStringAsFixed(2)} ر.س" : ""}',
                                  style:
                                      TextStyle(fontSize: 10.5, color: T.muted),
                                ),
                              );
                            },
                          ),
                  ),
                  if (pickedShips.isNotEmpty && totalCostSar > 0) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withOpacity(.09),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        '📊 توزيع التكلفة: ${pickedShips.length} شحنات (${previewAlloc.totalPieces} قطعة) · تكلفة القطعة: ${previewAlloc.costPerPieceSar.toStringAsFixed(2)} ر.س',
                        style: const TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w900,
                          color: AppColors.primary,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  TextField(
                    controller: noteCtrl,
                    decoration:
                        const InputDecoration(labelText: 'ملاحظات الرحلة / رقم الكراتين'),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    icon: Icon(
                      receiptUrl.isEmpty
                          ? Icons.receipt_long_outlined
                          : Icons.check_circle_outline,
                      size: 18,
                    ),
                    label: Text(receiptUrl.isEmpty
                        ? '📷 رفع صورة سند الاستلام من المكتب / السائق'
                        : 'تم إرفاق صورة سند الاستلام ✓'),
                    onPressed: () async {
                      final img = await widget.pickImage();
                      if (img.isNotEmpty) setSt(() => receiptUrl = img);
                    },
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    icon: const Icon(Icons.local_shipping_outlined, size: 18),
                    label: const Text(
                        'تسيير الرحلة (في الطريق إلى اليمن) 🚚'),
                    onPressed: () async {
                      if (carrierNameCtrl.text.trim().isEmpty) {
                        Get.snackbar('تنبيه', 'أدخل اسم مكتب الشحن أو السائق');
                        return;
                      }
                      if (pickedShips.isEmpty) {
                        Get.snackbar('تنبيه', 'اختر شحنة واحدة على الأقل للرحلة');
                        return;
                      }
                      if (totalCostSar <= 0) {
                        Get.snackbar('تنبيه', 'أدخل التكلفة الإجمالية للرحلة');
                        return;
                      }
                      final trip = await widget.ops.createOrDispatchKsaTrip(
                        carrier: selectedCarrier,
                        carrierName: carrierNameCtrl.text.trim(),
                        carrierPhone: carrierPhoneCtrl.text.trim(),
                        costUnit: costUnit,
                        unitCount:
                            double.tryParse(unitCountCtrl.text.trim()) ?? 1,
                        unitCostSar:
                            double.tryParse(unitCostCtrl.text.trim()) ?? 0,
                        totalCostSar: totalCostSar,
                        sarToYerRate:
                            double.tryParse(rateCtrl.text.trim()) ?? 140,
                        allocationMode: allocationMode,
                        shipments: pickedShips,
                        receiptVoucherUrl: receiptUrl,
                        notes: noteCtrl.text.trim(),
                      );
                      if (sctx.mounted) Navigator.of(sctx).pop();
                      Get.snackbar(
                        'تم تسيير الرحلة ✓',
                        'رحلة ${trip.tripNo} في الطريق إلى اليمن بتكلفة ${trip.totalCostSar.toStringAsFixed(2)} ر.س',
                      );
                    },
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<KsaCarrier>>(
      stream: widget.ops.watchKsaCarriers(),
      builder: (context, carrierSnap) {
        final carriers = carrierSnap.data ?? const <KsaCarrier>[];
        return StreamBuilder<List<KsaShippingTrip>>(
          stream: widget.ops.watchKsaTrips(),
          builder: (context, tripSnap) {
            final trips = tripSnap.data ?? const <KsaShippingTrip>[];
            return StreamBuilder<List<AccountingExpenseRecord>>(
              stream: widget.ops.watchAccountingExpenses(),
              builder: (context, expSnap) {
                final expenses =
                    expSnap.data ?? const <AccountingExpenseRecord>[];
                final totalExpSar =
                    expenses.fold<double>(0, (s, e) => s + e.amountSar);

                return ListView(
                  padding: const EdgeInsets.all(12),
                  children: [
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: T.card,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: T.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            '🚛 إدارة رحلات الشحن الخارجي (السعودية ← مقر الشركة)',
                            style: TextStyle(
                                fontSize: 13.5, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'حفظ مكاتب الشحن والسائقين، ربط شحنات السعودية برحلة واحدة، توزيع التكلفة آلياً على الطلبات، وتوثيق سند الاستلام وإغلاقها محاسبياً.',
                            style: TextStyle(fontSize: 11, color: T.muted),
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton.icon(
                                  icon: const Icon(Icons.add_business_outlined,
                                      size: 16),
                                  label: const Text('مكتب / سائق',
                                      style: TextStyle(fontSize: 11.5)),
                                  onPressed: () => _openCarrierDialog(),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                flex: 2,
                                child: ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primary,
                                    foregroundColor: Colors.white,
                                  ),
                                  icon: const Icon(
                                      Icons.local_shipping_outlined,
                                      size: 17),
                                  label: const Text('+ رحلة شحن جديدة',
                                      style: TextStyle(fontSize: 12)),
                                  onPressed: () =>
                                      _openCreateTripSheet(carriers),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),

                    // قاعدة بيانات مكاتب الشحن / السائقين
                    Row(
                      children: [
                        const Text(
                          '🏢 مكاتب الشحن والسائقون (السعودية)',
                          style: TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w900),
                        ),
                        const Spacer(),
                        Text(
                          '${carriers.length} مسجل',
                          style: TextStyle(fontSize: 11, color: T.muted),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    if (carriers.isEmpty)
                      _emptyBox(
                        Icons.store_mall_directory_outlined,
                        'لا توجد مكاتب شحن أو سائقين محفوظين بعد',
                        'أضف مكتب الشحن أو السائق في السعودية مع رقم جواله وسعر الكرتونة أو الكيلو.',
                      )
                    else
                      ...carriers.map((c) => Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: T.card,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: T.border),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.local_shipping_outlined,
                                    color: AppColors.primary, size: 20),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        c.name,
                                        style: const TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w900),
                                      ),
                                      Text(
                                        '📞 ${c.phone.isEmpty ? "بدون رقم" : c.phone} · ${c.unitCostSar.toStringAsFixed(2)} ر.س / ${c.costUnitAr}',
                                        style: TextStyle(
                                            fontSize: 11, color: T.muted),
                                      ),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: const Icon(Icons.edit_outlined, size: 18),
                                  onPressed: () => _openCarrierDialog(c),
                                ),
                                IconButton(
                                  icon: Icon(Icons.delete_outline,
                                      size: 18, color: T.danger),
                                  onPressed: () async {
                                    await widget.ops.deleteKsaCarrier(c.id);
                                    Get.snackbar('تم الحذف',
                                        'حُذف ${c.name} من القائمة');
                                  },
                                ),
                              ],
                            ),
                          )),
                    const SizedBox(height: 12),

                    // سجل رحلات الشحن (Trip Log)
                    Row(
                      children: [
                        const Text(
                          '🧾 سجل رحلات الشحن الخارجي (Trip Log)',
                          style: TextStyle(
                              fontSize: 12.5, fontWeight: FontWeight.w900),
                        ),
                        const Spacer(),
                        if (expenses.isNotEmpty)
                          _chip(
                              'المحاسبة: ${expenses.length} قيد (${totalExpSar.toStringAsFixed(0)} ر.س)'),
                      ],
                    ),
                    const SizedBox(height: 6),
                    if (trips.isEmpty)
                      _emptyBox(
                        Icons.route_outlined,
                        'لا توجد رحلات شحن مسجلة بعد',
                        'أنشئ أول رحلة شحن لربط الشحنات المجهزة بالسعودية وتوزيع تكلفة النقل تلقائياً.',
                      ),
                    ...trips.map((trip) {
                      final isReceived = trip.status == 'hq_received';
                      return Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: isReceived
                                ? AppColors.success.withOpacity(.5)
                                : T.warning.withOpacity(.55),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    '${trip.tripNo} · ${trip.carrierName}',
                                    style: const TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w900),
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: (isReceived
                                            ? AppColors.success
                                            : T.warning)
                                        .withOpacity(.14),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text(
                                    trip.statusAr,
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w900,
                                      color: isReceived
                                          ? AppColors.success
                                          : T.warning,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                _chip(
                                    '💸 الإجمالي: ${trip.totalCostSar.toStringAsFixed(2)} ر.س (${trip.totalCostYer.toStringAsFixed(0)} ر.ي)'),
                                _chip(
                                    '📦 ${trip.shipmentIds.length} شحنات · ${trip.totalPieces} قطعة'),
                                _chip(
                                    '⚖️ لكل قطعة: ${trip.costPerPieceSar.toStringAsFixed(2)} ر.س'),
                                if (trip.carrierPhone.isNotEmpty)
                                  _chip('📞 ${trip.carrierPhone}'),
                              ],
                            ),
                            if (trip.shipmentIds.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: T.soft,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'توزيع التكلفة على الشحنات:',
                                      style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w800),
                                    ),
                                    const SizedBox(height: 4),
                                    ...List.generate(trip.shipmentIds.length,
                                        (idx) {
                                      final sid = trip.shipmentIds[idx];
                                      final lbl = idx <
                                              trip.shipmentLabels.length
                                          ? trip.shipmentLabels[idx]
                                          : sid;
                                      final alloc =
                                          trip.costByShipmentSar[sid] ?? 0;
                                      return Text(
                                        '• $lbl — حصة الشحن: ${alloc.toStringAsFixed(2)} ر.س',
                                        style: TextStyle(
                                            fontSize: 11, color: T.muted),
                                      );
                                    }),
                                  ],
                                ),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                if (trip.receiptVoucherUrl.isNotEmpty)
                                  OutlinedButton.icon(
                                    icon: const Icon(Icons.image_outlined,
                                        size: 16),
                                    label: const Text('سند الاستلام'),
                                    onPressed: () => widget.onZoom(
                                      context,
                                      trip.receiptVoucherUrl,
                                      'سند رحلة ${trip.tripNo}',
                                    ),
                                  ),
                                if (trip.receiptVoucherUrl.isNotEmpty)
                                  const SizedBox(width: 8),
                                if (!isReceived)
                                  Expanded(
                                    child: ElevatedButton.icon(
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.success,
                                        foregroundColor: Colors.white,
                                      ),
                                      icon: const Icon(
                                          Icons.verified_outlined,
                                          size: 17),
                                      label: const Text(
                                          '✅ تم الاستلام في مقر الشركة'),
                                      onPressed: () async {
                                        final ok = await showDialog<bool>(
                                          context: context,
                                          builder: (dctx) => AlertDialog(
                                            title: Text(
                                              'اعتماد وصول الرحلة ${trip.tripNo} لمقر الشركة',
                                              style: const TextStyle(
                                                  fontSize: 14,
                                                  fontWeight: FontWeight.w900),
                                            ),
                                            content: Text(
                                              'سيتم تحديث حالة جميع الشحنات المرتبطة وتسجيل مصروف ${trip.totalCostSar.toStringAsFixed(2)} ر.س في سجلات المحاسبة.',
                                              style: TextStyle(
                                                  fontSize: 12, color: T.muted),
                                            ),
                                            actions: [
                                              TextButton(
                                                onPressed: () =>
                                                    Navigator.of(dctx).pop(false),
                                                child: const Text('إلغاء'),
                                              ),
                                              ElevatedButton(
                                                style: ElevatedButton.styleFrom(
                                                  backgroundColor:
                                                      AppColors.success,
                                                ),
                                                onPressed: () =>
                                                    Navigator.of(dctx).pop(true),
                                                child: const Text(
                                                    'اعتماد الاستلام ✓'),
                                              ),
                                            ],
                                          ),
                                        );
                                        if (ok != true) return;
                                        await widget.ops.markKsaTripHqReceived(
                                          trip: trip,
                                          receivedByName: widget.staffName,
                                        );
                                        Get.snackbar(
                                          'تم الاستلام في المقر ✓',
                                          'أُغلقت رحلة ${trip.tripNo} وسُجّلت في المحاسبة تلقائياً',
                                        );
                                      },
                                    ),
                                  )
                                else
                                  Expanded(
                                    child: Text(
                                      '✓ اعتُمدت في المقر والمحاسبة بواسطة ${trip.hqReceivedBy.isEmpty ? "الإدارة" : trip.hqReceivedBy}',
                                      style: const TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w800,
                                        color: AppColors.success,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                );
              },
            );
          },
        );
      },
    );
  }
}
