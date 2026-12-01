import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/models/manager_ops.dart';
import '../../core/models/order.dart';
import '../../core/services/auth_service.dart';
import '../../core/services/manager_ops_service.dart';
import '../../core/services/coupon_suggestion_service.dart';
import '../../core/services/division_plan_writer.dart';
import '../../core/services/order_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/item_thumb.dart';
import '../../core/widgets/seloo_cached_image.dart';
import 'cart_simulator_sheet.dart';
import 'admin_shell.dart';
import 'role_guard.dart';

/// غرفة عمليات المشتريات (المراحل 1 إلى 5):
/// 0) استلام الطلبات + عواجل ⚡ + المحرك الذكي للتقسيم
/// 1) كوبوناتي الذكية (تطبيق 📱 vs ويب 🌐 + المفضلة + OCR + نسخ الكود)
/// 2) التقسيم والرفع (مساحة كاملة + تحقق ذكي + ضم متعدد)
/// 3) تم الطلب (مساحة فاتورة كاملة + OCR + كشف خصم البطاقة 💱)
/// 4) متابعة الشحن والاستلام بالسعودية + شحن المحافظات + معاينة حية
class PurchasingOpsTab extends StatefulWidget {
  const PurchasingOpsTab({super.key});

  @override
  State<PurchasingOpsTab> createState() => _PurchasingOpsTabState();
}

class _PurchasingOpsTabState extends State<PurchasingOpsTab>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 5, vsync: this);
  late final ManagerOpsService _ops = Get.isRegistered<ManagerOpsService>()
      ? Get.find<ManagerOpsService>()
      : Get.put(ManagerOpsService(), permanent: true);

  Worker? _navWorker;
  String _couponChannelFilter = 'all'; // all | app | web | fav
  String _stage1Search = '';
  String _plannerMode = 'balanced'; // balanced | max_discount | min_shipments
  String _distributionMode = 'max_savings'; // max_savings | priority_waterfall | manual
  final Set<String> _selectedPlanCouponIds = <String>{};
  bool _savingPlan = false;

  /// يحفظ أقسام الخطة المقترحة كشحنات في مرحلة division_prep بنقرة واحدة.
  Widget _smartPlanSaveBar() {
    final SmartPlanResult? plan = _smartPlan;
    if (plan == null || plan.sections.isEmpty) return const SizedBox.shrink();
    return Align(
      alignment: AlignmentDirectional.centerStart,
      child: FilledButton.icon(
        onPressed: _savingPlan
            ? null
            : () async {
                setState(() => _savingPlan = true);
                try {
                  final DivisionPlanWriteResult res =
                      await DivisionPlanWriter(ops: _ops).writeSections(plan);
                  if (!mounted) return;
                  if (res.hasBlocking) {
                    Get.snackbar(
                      'لم تُحفظ الخطة',
                      res.issues
                          .where((DivisionWriteIssue i) => i.blocking)
                          .map((DivisionWriteIssue i) => i.messageAr)
                          .take(2)
                          .join(' · '),
                    );
                  } else {
                    Get.snackbar(
                      'تم الحفظ',
                      '${res.writtenCount} أقسام · ${res.pieces} قطعة · '
                          'توفير ${res.totalSavedSar.toStringAsFixed(2)} ر.س',
                    );
                    setState(() => _smartPlan = null);
                  }
                } catch (_) {
                  if (mounted) {
                    Get.snackbar('تعذر الحفظ', 'حاول مرة أخرى');
                  }
                } finally {
                  if (mounted) setState(() => _savingPlan = false);
                }
              },
        icon: _savingPlan
            ? const SizedBox(
                width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
            : const Icon(Icons.save_alt, size: 16),
        label: Text(_savingPlan ? 'جارٍ الحفظ…' : 'حفظ كل الأقسام كشحنات'),
      ),
    );
  }
  final Map<String, String> _manualItemCouponMap = <String, String>{};
  String _divisionCouponTray = 'ALL';
  SmartPlanResult? _smartPlan;
  final Set<String> _selectedDivIds = <String>{};

  @override
  void initState() {
    super.initState();
    if (Get.isRegistered<AdminNav>()) {
      final nav = Get.find<AdminNav>();
      _applyNavTab(nav.subTab.value);
      _navWorker = ever<int>(nav.navNonce, (_) {
        if (nav.label.value == 'غرفة المشتريات') {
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

  Future<(String, String)> _pickImageAndOcr() async {
    final x = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      imageQuality: 74,
      maxWidth: 1280,
    );
    if (x == null) return ('', '');
    final bytes = await x.readAsBytes();
    final mime =
        x.path.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    final dataUrl = 'data:$mime;base64,${base64Encode(bytes)}';
    String ocrText = '';
    final rec = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final res = await rec.processImage(InputImage.fromFilePath(x.path));
      ocrText = res.text;
    } catch (_) {
    } finally {
      await rec.close();
    }
    return (dataUrl, ocrText);
  }

  void _copy(String text, String label) {
    Clipboard.setData(ClipboardData(text: text));
    Get.snackbar('تم النسخ ✓', label, duration: const Duration(seconds: 2));
  }

  Future<void> _openSheinUrl(String rawUrl) async {
    final clean = rawUrl.trim();
    if (clean.isEmpty) return;
    final uri = Uri.tryParse(clean);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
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

  Future<String?> _askReasonDialog(
      BuildContext ctx, String title, String hint) async {
    final ctrl = TextEditingController();
    return showDialog<String>(
      context: ctx,
      builder: (dctx) => AlertDialog(
        title: Text(title,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: TextField(
          controller: ctrl,
          decoration: InputDecoration(
            labelText: hint,
            isDense: true,
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dctx),
              child: const Text('إلغاء')),
          FilledButton(
              onPressed: () => Navigator.pop(dctx, ctrl.text.trim()),
              child: const Text('تأكيد')),
        ],
      ),
    );
  }

  String _shortOrderCode(String orderNo) {
    final clean = orderNo.trim().toUpperCase();
    final m = RegExp(r'([A-Z]\d{3})$').firstMatch(clean);
    if (m != null) return m.group(1)!;
    return clean.length > 6 ? clean.substring(clean.length - 5) : clean;
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    final isManager = auth.isManager;
    final canEditCoupons = isManager || auth.hasRole('couponer');
    final canDeleteDivision = isManager || auth.hasRole('divider');
    final canDeleteOrdered = isManager || auth.hasRole('uploader');
    final myEmail = (auth.user.value?.email ?? '').trim().toLowerCase();

    return RoleGuard(
      allow: const [
        'manager',
        'couponer',
        'divider',
        'uploader',
        'shipping',
        'sorter',
        'consolidator',
        'support',
      ],
      child: StreamBuilder<List<SheinCouponEntry>>(
        stream: _ops.watchCoupons(),
        builder: (context, coupSnap) {
          final coupons = coupSnap.data ?? const <SheinCouponEntry>[];
          return StreamBuilder<List<SheinShipment>>(
            stream: _ops.watchShipments(),
            builder: (context, shipSnap) {
              if (shipSnap.hasError) {
                return Center(
                  child: Text('تعذر تحميل غرفة المشتريات: ${shipSnap.error}',
                      style: TextStyle(color: T.danger, fontSize: 12)),
                );
              }
              final shipments = shipSnap.data ?? const <SheinShipment>[];
              return StreamBuilder<List<Order>>(
                stream: allOrdersStream(limit: 200),
                builder: (context, ordSnap) {
                  final orders = ordSnap.data ?? const <Order>[];
                  return StreamBuilder<List<ManagerCard>>(
                    stream: isManager || auth.hasRole('uploader')
                        ? _ops.watchCards()
                        : Stream.value(const <ManagerCard>[]),
                    builder: (context, cardSnap) {
                      final cards = cardSnap.data ?? const <ManagerCard>[];
                      final incomingCount = orders
                          .where((o) =>
                              o.status == OrderStatus.verifying ||
                              o.status == OrderStatus.processing)
                          .length;
                      final divCount = shipments
                          .where((s) => s.statusStage == 'division_prep')
                          .length;
                      final ordCount = shipments
                          .where((s) => s.statusStage == 'ordered')
                          .length;
                      final trkCount = shipments
                          .where((s) =>
                              s.statusStage == 'tracking' ||
                              s.statusStage == 'saudi_received')
                          .length;

                      return Column(
                        children: [
                          Container(
                            color: T.surface,
                            child: TabBar(
                              controller: _tabs,
                              isScrollable: true,
                              labelStyle: const TextStyle(
                                  fontSize: 11.5, fontWeight: FontWeight.w800),
                              tabs: [
                                Tab(text: '📥 1. استلام الطلبات ($incomingCount)'),
                                Tab(
                                    text:
                                        '🎟️ كوبوناتي (${coupons.where((c) => c.active).length})'),
                                Tab(text: '✂️ التقسيم والرفع ($divCount)'),
                                Tab(text: '🟦 تم الطلب ($ordCount)'),
                                Tab(text: '🚚 المتابعة 🇸🇦 ($trkCount)'),
                              ],
                            ),
                          ),
                          Expanded(
                            child: TabBarView(
                              controller: _tabs,
                              children: [
                                _stage1View(
                                  context,
                                  orders: orders,
                                  shipments: shipments,
                                  coupons: coupons,
                                ),
                                _couponsView(
                                  context,
                                  coupons: coupons,
                                  canEdit: canEditCoupons,
                                  myEmail: myEmail,
                                ),
                                _divisionView(
                                  context,
                                  orders: orders,
                                  shipments: shipments,
                                  coupons: coupons,
                                  cards: cards,
                                  canDeleteDivision: canDeleteDivision,
                                ),
                                _orderedView(
                                  context,
                                  shipments: shipments,
                                  cards: cards,
                                  isManager: isManager,
                                  canDeleteOrdered: canDeleteOrdered,
                                  canRevert: canDeleteOrdered,
                                ),
                                _trackingView(
                                  context,
                                  shipments: shipments,
                                  isManager: isManager,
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

  // ════════════════ 0) استلام الطلبات + عواجل + التقسيم الذكي ════════════════

  Widget _stage1View(
    BuildContext context, {
    required List<Order> orders,
    required List<SheinShipment> shipments,
    required List<SheinCouponEntry> coupons,
  }) {
    final incoming = orders
        .where((o) =>
            o.status == OrderStatus.verifying ||
            o.status == OrderStatus.processing ||
            o.status == OrderStatus.unpaid)
        .toList();

    final q = _stage1Search.trim();
    final filtered = q.isEmpty
        ? incoming
        : incoming.where((o) {
            final up = o.orderNo.toUpperCase();
            final cust = (o.receiverName.isNotEmpty
                    ? o.receiverName
                    : o.address.receiverName)
                .toLowerCase();
            return up.contains(q.toUpperCase()) ||
                cust.contains(q.toLowerCase()) ||
                ManagerOpsParser.matchOrderByCodeOrSuffix([o], q) != null;
          }).toList();

    // حساب التغطية الحالية لكل طلب وقطعه
    final coveredByOrderIdx = <String, int>{};
    for (final s in shipments) {
      for (final it in s.linkedItems) {
        final k = '${it.orderId}_${it.itemIndex}';
        coveredByOrderIdx[k] = (coveredByOrderIdx[k] ?? 0) + it.qty;
      }
    }

    // جمع كافة القطع العاجلة غير المغطاة في «قسم عواجل»
    final urgentItems = <({Order order, int idx, OrderItem item, int remaining})>[];
    for (final o in incoming) {
      for (int i = 0; i < o.items.length; i++) {
        final it = o.items[i];
        if (!it.isUrgent) continue;
        final cov = coveredByOrderIdx['${o.id}_$i'] ?? 0;
        final rem = it.qty - cov;
        if (rem > 0) {
          urgentItems.add((order: o, idx: i, item: it, remaining: rem));
        }
      }
    }

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        // 1) بطاقة عواجل ⚡ — أولوية قصوى للرفع
        if (urgentItems.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.danger.withOpacity(.08),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: AppColors.danger.withOpacity(.55), width: 1.4),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const Text('⚡ قسم عواجل — أولوية قصوى للرفع',
                        style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w900,
                            color: AppColors.danger)),
                    const Spacer(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppColors.danger,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        '${urgentItems.fold<int>(0, (s, e) => s + e.remaining)} قطعة',
                        style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.w900),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                ...urgentItems.take(8).map((u) => Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Row(
                        children: [
                          _chip(_shortOrderCode(u.order.orderNo)),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              '${u.item.title} (${u.remaining}× · ${u.item.unitPriceSar.toStringAsFixed(0)} ر.س)',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11.5),
                            ),
                          ),
                          if (u.item.productUrl.isNotEmpty || u.item.goodsId.isNotEmpty)
                            IconButton(
                              tooltip: 'فتح في تطبيق شي إن',
                              icon: const Icon(Icons.open_in_new, size: 15),
                              onPressed: () => _openSheinUrl(
                                u.item.productUrl.isNotEmpty
                                    ? u.item.productUrl
                                    : 'https://ar.shein.com/product-p-${u.item.goodsId}.html',
                              ),
                            ),
                        ],
                      ),
                    )),
                const SizedBox(height: 8),
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
                  onPressed: () {
                    final preLinks = urgentItems
                        .map((u) => ShipmentItemLink(
                              orderId: u.order.id,
                              orderNo: u.order.orderNo,
                              customerName: u.order.receiverName.isNotEmpty
                                  ? u.order.receiverName
                                  : u.order.address.receiverName,
                              itemIndex: u.idx,
                              title: u.item.title,
                              goodsId: u.item.goodsId,
                              sku: u.item.sku,
                              qty: u.remaining,
                              unitPriceSar: u.item.unitPriceSar,
                              productUrl: u.item.productUrl,
                              imageUrl: u.item.imageUrl,
                              isUrgent: true,
                              isFlashOrExcluded: u.item.isFlashOrExcluded,
                              isPreorder: u.item.isPreorder,
                            ))
                        .toList();
                    _openDivisionWorkspace(
                      context,
                      orders: orders,
                      coupons: coupons,
                      initialItems: preLinks,
                      initialUrgent: true,
                      initialSymbol: DivisionSymbol.urgent,
                    );
                  },
                  icon: const Icon(Icons.bolt, size: 18),
                  label: const Text('فتح عواجل في مساحة التقسيم والرفع ⚡'),
                ),
              ],
            ),
          ),

        // 2) صندوق محرك التقسيم الذكي (Smart Auto-Splitter)
        Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: T.card,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.primary.withOpacity(.4)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: Text('✨ محرك التقسيم الآلي متعدد الكوبونات',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900)),
                  ),
                  FilledButton.tonalIcon(
                    onPressed: () {
                      final res = SmartDivisionPlanner.buildPlan(
                        orders: incoming,
                        existingShipments: shipments,
                        coupons: coupons,
                        mode: _plannerMode,
                        distributionMode: _distributionMode,
                        selectedCouponIds: _selectedPlanCouponIds,
                        manualItemCouponMap: _manualItemCouponMap,
                      );
                      setState(() => _smartPlan = res);
                    },
                    icon: const Icon(Icons.auto_awesome, size: 16),
                    label: const Text('اقترح خطة التقسيم',
                        style: TextStyle(fontSize: 11)),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (coupons.where((c) => c.active).isNotEmpty) ...[
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(left: 6),
                        child: FilterChip(
                          label: Text(
                            'كل الكوبونات النشطة (${coupons.where((c) => c.active).length})',
                            style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700),
                          ),
                          selected: _selectedPlanCouponIds.isEmpty,
                          onSelected: (_) => setState(() {
                            _selectedPlanCouponIds.clear();
                            if (_smartPlan != null) {
                              _smartPlan = SmartDivisionPlanner.buildPlan(
                                orders: incoming,
                                existingShipments: shipments,
                                coupons: coupons,
                                mode: _plannerMode,
                                distributionMode: _distributionMode,
                                selectedCouponIds: _selectedPlanCouponIds,
                                manualItemCouponMap: _manualItemCouponMap,
                              );
                            }
                          }),
                        ),
                      ),
                      ...coupons.where((c) => c.active).map((c) {
                        final picked = _selectedPlanCouponIds.contains(c.id);
                        final lbl = c.couponCode.isNotEmpty ? c.couponCode : c.discountLabel;
                        return Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: FilterChip(
                            label: Text(
                              '$lbl (${c.discountLabel})',
                              style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700),
                            ),
                            selected: picked,
                            onSelected: (v) => setState(() {
                              if (v) {
                                _selectedPlanCouponIds.add(c.id);
                              } else {
                                _selectedPlanCouponIds.remove(c.id);
                              }
                              if (_smartPlan != null) {
                                _smartPlan = SmartDivisionPlanner.buildPlan(
                                  orders: incoming,
                                  existingShipments: shipments,
                                  coupons: coupons,
                                  mode: _plannerMode,
                                  distributionMode: _distributionMode,
                                  selectedCouponIds: _selectedPlanCouponIds,
                                  manualItemCouponMap: _manualItemCouponMap,
                                );
                              }
                            }),
                          ),
                        );
                      }),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
              ],
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  for (final dm in const [
                    ('max_savings', '🎯 أعلى توفير'),
                    ('priority_waterfall', '📊 ملء بالأولوية'),
                    ('manual', '✋ توزيع يدوي'),
                  ])
                    ChoiceChip(
                      showCheckmark: false,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      label: Text(dm.$2, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700)),
                      selected: _distributionMode == dm.$1,
                      onSelected: (_) => setState(() {
                        _distributionMode = dm.$1;
                        _smartPlan = SmartDivisionPlanner.buildPlan(
                          orders: incoming,
                          existingShipments: shipments,
                          coupons: coupons,
                          mode: _plannerMode,
                          distributionMode: dm.$1,
                          selectedCouponIds: _selectedPlanCouponIds,
                          manualItemCouponMap: _manualItemCouponMap,
                        );
                      }),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: [
                  for (final m in const [
                    ('max_discount', '💎 أقصى خصم'),
                    ('balanced', '⚖️ متوازن'),
                    ('min_shipments', '📦 أقل شحنات'),
                  ])
                    ChoiceChip(
                      showCheckmark: false,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      label: Text(m.$2, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700)),
                      selected: _plannerMode == m.$1,
                      onSelected: (_) => setState(() {
                        _plannerMode = m.$1;
                        _smartPlan = SmartDivisionPlanner.buildPlan(
                          orders: incoming,
                          existingShipments: shipments,
                          coupons: coupons,
                          mode: m.$1,
                          distributionMode: _distributionMode,
                          selectedCouponIds: _selectedPlanCouponIds,
                          manualItemCouponMap: _manualItemCouponMap,
                        );
                      }),
                    ),
                ],
              ),
              if (_smartPlan != null) ...[
                const SizedBox(height: 10),
                if (_smartPlan!.sections.isEmpty)
                  Text('كل القطع في الطلبات النشطة مقسّمة ومغطاة حالياً ✓',
                      style: TextStyle(fontSize: 11.5, color: T.success, fontWeight: FontWeight.w800))
                else ...[
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: T.soft,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '${_smartPlan!.sections.length} أقسام مقترحة · الإجمالي ${_smartPlan!.totalBeforeSar.toStringAsFixed(0)} ر.س · التوفير المتوقع ${_smartPlan!.totalSavingsSar.toStringAsFixed(0)} ر.س',
                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(height: 8),
                  _smartPlanSaveBar(),
                  const SizedBox(height: 8),
                  ..._smartPlan!.sections.map((sec) => Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.all(9),
                        decoration: BoxDecoration(
                          color: sec.isUrgentPriority
                              ? AppColors.danger.withOpacity(.06)
                              : T.surface,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                              color: sec.isUrgentPriority
                                  ? AppColors.danger.withOpacity(.4)
                                  : T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(sec.title,
                                      style: const TextStyle(
                                          fontSize: 12, fontWeight: FontWeight.w900)),
                                ),
                                Text('${sec.piecesCount} قطعة · ${sec.subtotalSar.toStringAsFixed(0)} ر.س',
                                    style: TextStyle(
                                        fontSize: 11,
                                        color: T.primary,
                                        fontWeight: FontWeight.w800)),
                              ],
                            ),
                            if (sec.coupon != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 3),
                                child: Text(
                                  '🎟️ ${sec.coupon!.discountLabel} (${sec.coupon!.accountCode}) · ${sec.couponEval?.hintAr ?? ""}',
                                  style: const TextStyle(
                                      fontSize: 10.5,
                                      color: AppColors.success,
                                      fontWeight: FontWeight.w700),
                                ),
                              ),
                            Text(sec.reasonAr,
                                style: TextStyle(fontSize: 10, color: T.muted)),
                          ],
                        ),
                      )),
                  if (_smartPlan!.unassignedItems.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Container(
                      padding: const EdgeInsets.all(9),
                      decoration: BoxDecoration(
                        color: T.warning.withOpacity(.08),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: T.warning.withOpacity(.45)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '⚠️ قطع غير مشمولة أو مرفوضة (${_smartPlan!.unassignedItems.length})',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w900,
                              color: T.warning,
                            ),
                          ),
                          const SizedBox(height: 4),
                          ..._smartPlan!.unassignedItems.take(5).map((u) => Padding(
                                padding: const EdgeInsets.only(bottom: 3),
                                child: Text(
                                  '• ${_shortOrderCode(u.item.orderNo)} · ${u.item.title} (${u.reasonAr})',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(fontSize: 10),
                                ),
                              )),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 6),
                  FilledButton.icon(
                    onPressed: () async {
                      final plan = _smartPlan!;
                      for (final sec in plan.sections) {
                        final refs = sec.items
                            .map((i) => _shortOrderCode(i.orderNo))
                            .toSet()
                            .toList();
                        await _ops.saveShipment(
                          SheinShipment(
                            id: '',
                            divisionType: sec.symbol,
                            customerLabel: sec.items
                                .map((i) => i.customerName)
                                .toSet()
                                .join(' + '),
                            sectionPieces: sec.piecesCount,
                            orderTotalPieces: sec.piecesCount,
                            couponId: sec.coupon?.id ?? '',
                            couponCode: sec.coupon?.couponCode ?? '',
                            couponLabel: sec.coupon?.discountLabel ?? '',
                            afterCouponSar: sec.afterCouponSar,
                            beforeDiscountSar: sec.subtotalSar,
                            couponSavingsSar: sec.estimatedSavingsSar,
                            accountCode: sec.coupon?.accountCode ?? '',
                            divisionAccountCode: sec.coupon?.accountCode ?? '',
                            yemenOrderRefs: refs,
                            linkedItems: sec.items,
                            isUrgentPriority: sec.isUrgentPriority,
                            isUrgentYemen: sec.isUrgentPriority,
                            statusStage: 'division_prep',
                            note: 'مُنشأ بالمحرك الذكي: ${sec.reasonAr}',
                            createdAt: DateTime.now(),
                            updatedAt: DateTime.now(),
                          ),
                          syncOrders: false,
                        );
                      }
                      setState(() => _smartPlan = null);
                      _tabs.animateTo(2);
                      Get.snackbar('تمت الإضافة ✨',
                          'أُضيفت ${plan.sections.length} أقسام لغرفة التقسيم والرفع');
                    },
                    icon: const Icon(Icons.check_circle_outline, size: 17),
                    label: const Text('اعتماد وإنشاء كل الأقسام في التجهيز ✓'),
                  ),
                ],
              ],
            ],
          ),
        ),

        // 3) شريط البحث بالرمز المختصر (مثل F006)
        TextField(
          decoration: InputDecoration(
            labelText: 'بحث سريع بالرمز المختصر (مثال: F006) أو اسم العميل',
            prefixIcon: const Icon(Icons.search, size: 18),
            suffixIcon: _stage1Search.isNotEmpty
                ? IconButton(
                    icon: const Icon(Icons.clear, size: 18),
                    onPressed: () => setState(() => _stage1Search = ''),
                  )
                : null,
          ),
          onChanged: (v) => setState(() => _stage1Search = v),
        ),
        const SizedBox(height: 10),
        if (filtered.isEmpty)
          _emptyBox(
            Icons.inbox_outlined,
            'لا توجد طلبات واردة مطابقة',
            'تظهر هنا طلبات العملاء الواردة لبدء التقسيم والتأكد من تغطية كل القطع.',
          )
        else
          ...filtered.map((o) {
            final totalPieces = o.totalPieces;
            int coveredPieces = 0;
            final uncoveredLinks = <ShipmentItemLink>[];
            final cust = o.receiverName.isNotEmpty
                ? o.receiverName
                : o.address.receiverName;
            for (int i = 0; i < o.items.length; i++) {
              final it = o.items[i];
              final cov = coveredByOrderIdx['${o.id}_$i'] ?? 0;
              coveredPieces += cov > it.qty ? it.qty : cov;
              final rem = it.qty - cov;
              if (rem > 0) {
                uncoveredLinks.add(ShipmentItemLink(
                  orderId: o.id,
                  orderNo: o.orderNo,
                  customerName: cust,
                  itemIndex: i,
                  title: it.title,
                  goodsId: it.goodsId,
                  sku: it.sku,
                  qty: rem,
                  unitPriceSar: it.unitPriceSar,
                  productUrl: it.productUrl,
                  imageUrl: it.imageUrl,
                  isUrgent: it.isUrgent,
                  isFlashOrExcluded: it.isFlashOrExcluded,
                  isPreorder: it.isPreorder,
                ));
              }
            }
            final shortCode = _shortOrderCode(o.orderNo);
            final done = coveredPieces >= totalPieces && totalPieces > 0;
            final hasUrgent = o.items.any((i) => i.isUrgent);

            return Container(
              margin: const EdgeInsets.only(bottom: 9),
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(13),
                border: Border.all(
                  color: done
                      ? AppColors.success.withOpacity(.45)
                      : (hasUrgent
                          ? AppColors.danger.withOpacity(.55)
                          : T.border),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      InkWell(
                        onTap: () => _copy(shortCode, 'تم نسخ $shortCode'),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withOpacity(.14),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(shortCode,
                              style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.primary)),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text('$cust · ${o.orderNo}',
                            style: const TextStyle(
                                fontSize: 12, fontWeight: FontWeight.w800),
                            overflow: TextOverflow.ellipsis),
                      ),
                      _chip(done
                          ? 'مكتمل ✓ ($coveredPieces/$totalPieces)'
                          : 'مغطى $coveredPieces / $totalPieces'),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      _chip(o.status.labelAr),
                      _chip('${o.totalSar.toStringAsFixed(0)} SAR'),
                      if (hasUrgent) _chip('⚡ عاجل'),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ...List.generate(o.items.length, (idx) {
                    final it = o.items[idx];
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Row(
                        children: [
                          InkWell(
                            onTap: () => _ops.toggleOrderItemUrgent(
                              order: o,
                              itemIndex: idx,
                              isUrgent: !it.isUrgent,
                            ),
                            child: Icon(
                              it.isUrgent ? Icons.bolt : Icons.bolt_outlined,
                              size: 16,
                              color: it.isUrgent ? AppColors.danger : T.muted,
                            ),
                          ),
                          const SizedBox(width: 5),
                          Expanded(
                            child: Text(
                              '${it.title} (${it.qty}× · ${it.unitPriceSar.toStringAsFixed(0)} SAR)${it.isFlashOrExcluded ? " [فلاش]" : ""}${it.isPreorder ? " [طلب مسبق]" : ""}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 11, color: T.text),
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      FilledButton.tonalIcon(
                        onPressed: () => _openDivisionWorkspace(
                          context,
                          orders: orders,
                          coupons: coupons,
                          initialItems: uncoveredLinks.isNotEmpty
                              ? uncoveredLinks
                              : o.items
                                  .asMap()
                                  .entries
                                  .map((e) => ShipmentItemLink(
                                        orderId: o.id,
                                        orderNo: o.orderNo,
                                        customerName: cust,
                                        itemIndex: e.key,
                                        title: e.value.title,
                                        goodsId: e.value.goodsId,
                                        sku: e.value.sku,
                                        qty: e.value.qty,
                                        unitPriceSar: e.value.unitPriceSar,
                                        productUrl: e.value.productUrl,
                                        imageUrl: e.value.imageUrl,
                                        isUrgent: e.value.isUrgent,
                                        isFlashOrExcluded:
                                            e.value.isFlashOrExcluded,
                                        isPreorder: e.value.isPreorder,
                                      ))
                                  .toList(),
                          initialUrgent: hasUrgent,
                        ),
                        icon: const Icon(Icons.call_split, size: 15),
                        label: Text(
                            done ? 'قسم إضافي / تعويض' : 'بدء التقسيم (${uncoveredLinks.length} بنود)'),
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

  // ════════════════ 1) كوبوناتي الذكية ════════════════

  Widget _couponsView(
    BuildContext context, {
    required List<SheinCouponEntry> coupons,
    required bool canEdit,
    required String myEmail,
  }) {
    final visible = coupons.where((c) {
      if (_couponChannelFilter == 'app') return c.channel != 'web';
      if (_couponChannelFilter == 'web') return c.channel == 'web';
      if (_couponChannelFilter == 'fav') return c.isFavoriteFor(myEmail);
      return true;
    }).toList()
      ..sort((a, b) {
        final fa = a.isFavoriteFor(myEmail) ? 1 : 0;
        final fb = b.isFavoriteFor(myEmail) ? 1 : 0;
        if (fa != fb) return fb.compareTo(fa);
        return b.parsedNumericDiscount.compareTo(a.parsedNumericDiscount);
      });

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          margin: const EdgeInsets.only(bottom: 10),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: T.soft,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: T.softBorder),
          ),
          child: Text(
            '💡 كوبونات تطبيق شي إن الرسمي 📱 قد تختلف عن كوبونات المتصفح 🌐 حتى بنفس حساب جوجل — حدد قناة الكوبون بدقة واستخدم المفضلة ⭐ لسهولة النسخ أثناء التقسيم والرفع.',
            style: TextStyle(fontSize: 11, color: T.text, height: 1.45),
          ),
        ),
        if (canEdit) ...[
          FilledButton.icon(
            onPressed: () => _openCouponDialog(context),
            icon: const Icon(Icons.add_circle_outline, size: 18),
            label: const Text('إضافة كوبون حساب (لصق أو OCR ذكي 🎟️)'),
          ),
          const SizedBox(height: 10),
        ],
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              for (final f in const [
                ('all', 'الكل'),
                ('app', '📱 تطبيق شي إن الرسمي'),
                ('web', '🌐 ويب (المتصفح)'),
                ('fav', '⭐ المفضلة'),
              ])
                Padding(
                  padding: const EdgeInsets.only(left: 6),
                  child: ChoiceChip(
                    label: Text(f.$2, style: const TextStyle(fontSize: 11)),
                    selected: _couponChannelFilter == f.$1,
                    onSelected: (_) =>
                        setState(() => _couponChannelFilter = f.$1),
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (visible.isEmpty)
          _emptyBox(
            Icons.confirmation_number_outlined,
            'لا توجد كوبونات في هذا التصنيف',
            'يضيف مسؤول الكوبونات نسب الخصم وشروطها مع التفريق بين التطبيق والويب.',
          )
        else
          ...visible.map((c) {
            final isFav = c.isFavoriteFor(myEmail);
            final sampleEval = c.evaluateFor(c.minSpendSar > 0 ? c.minSpendSar : 300);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                    color: c.active
                        ? (isFav
                            ? Colors.amber.withOpacity(.7)
                            : AppColors.primary.withOpacity(.35))
                        : T.border),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (c.screenshotUrl.isNotEmpty)
                    GestureDetector(
                      onTap: () =>
                          _zoomImage(context, c.screenshotUrl, c.accountCode),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: SelooCachedImage(
                          url: c.screenshotUrl,
                          width: 64,
                          height: 64,
                          fit: BoxFit.cover,
                        ),
                      ),
                    )
                  else
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: T.soft,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.local_offer_outlined, size: 26),
                    ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                c.accountCode.isEmpty
                                    ? 'حساب غير محدد'
                                    : c.accountCode,
                                style: const TextStyle(
                                    fontSize: 13, fontWeight: FontWeight.w900),
                              ),
                            ),
                            IconButton(
                              tooltip: 'تفضيل ⭐',
                              visualDensity: VisualDensity.compact,
                              icon: Icon(
                                isFav ? Icons.star : Icons.star_border,
                                color: isFav ? Colors.amber : T.muted,
                                size: 20,
                              ),
                              onPressed: () =>
                                  _ops.toggleCouponFavorite(c.id, myEmail, !isFav),
                            ),
                          ],
                        ),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            _chip('🪙 ${c.discountLabel}'),
                            _chip(c.channelLabelAr),
                            _chip(c.minSpendSar > 0
                                ? 'حد أدنى: ${c.minSpendSar.toStringAsFixed(0)} ر.س'
                                : '✨ بدون حد أدنى'),
                            if (c.maxDiscountSar > 0)
                              _chip('سقف: ${c.maxDiscountSar.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '')} ر.س'),
                            if (c.optimalCapSpendSar > 0)
                              _chip('🎯 النطاق الذهبي: ${c.minSpendSar.toStringAsFixed(0)}–${c.optimalCapSpendSar.toStringAsFixed(0)} ر.س'),
                            if (c.excludesFlash) _chip('🚫 عدا الفلاش'),
                            if (c.excludesMarketplace) _chip('🚫 عدا Marketplace/ترويج'),
                            if (c.isShippingCoupon) _chip('🚚 كوبون شحن فقط'),
                            if (c.priority != 10) _chip('🎯 أولوية ${c.priority}'),
                            if (c.excludedKeywords.isNotEmpty)
                              _chip('⛔ مستثنى: ${c.excludedKeywords.take(2).join("/")}'),
                            if (sampleEval.badgeAr.isNotEmpty)
                              _chip(sampleEval.badgeAr),
                            if (c.rejectedGoodsIds.isNotEmpty)
                              _chip('❌ رُفضت مع ${c.rejectedGoodsIds.length} قطعة'),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            if (c.couponCode.isNotEmpty)
                              OutlinedButton.icon(
                                onPressed: () => _copy(
                                    c.couponCode, 'نسخ كود ${c.couponCode}'),
                                icon: const Icon(Icons.copy, size: 14),
                                label: Text('نسخ الكود: ${c.couponCode}',
                                    style: const TextStyle(fontSize: 11)),
                              ),
                            if (c.note.isNotEmpty)
                              Text(c.note,
                                  style:
                                      TextStyle(fontSize: 11, color: T.muted)),
                          ],
                        ),
                      ],
                    ),
                  ),
                  if (canEdit)
                    Column(
                      children: [
                        Switch(
                          value: c.active,
                          onChanged: (v) => _ops.toggleCouponActive(c.id, v),
                        ),
                        IconButton(
                          tooltip: 'تعديل الكوبون',
                          icon: const Icon(Icons.edit_outlined, size: 18),
                          onPressed: () =>
                              _openCouponDialog(context, existing: c),
                        ),
                        IconButton(
                          tooltip: 'حذف الكوبون',
                          icon: const Icon(Icons.delete_outline,
                              size: 18, color: AppColors.danger),
                          onPressed: () => _ops.deleteCoupon(c.id),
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

  Future<void> _openCouponDialog(BuildContext context,
      {SheinCouponEntry? existing}) async {
    final smartPasteCtrl = TextEditingController();
    final accCtrl = TextEditingController(text: existing?.accountCode ?? '');
    final codeCtrl = TextEditingController(text: existing?.couponCode ?? '');
    final discCtrl =
        TextEditingController(text: existing?.discountLabel ?? '25%');
    final minCtrl = TextEditingController(
        text: (existing?.minSpendSar ?? 0) > 0
            ? existing!.minSpendSar.toStringAsFixed(0)
            : '');
    String fmtNum(double v) => v.toStringAsFixed(2).replaceFirst(RegExp(r'\.00$'), '');
    final maxCtrl = TextEditingController(
        text: (existing?.maxDiscountSar ?? 0) > 0
            ? fmtNum(existing!.maxDiscountSar)
            : '');
    final priorityCtrl = TextEditingController(text: '${existing?.priority ?? 10}');
    final exclKwCtrl = TextEditingController(text: existing?.excludedKeywords.join('، ') ?? '');
    final expCtrl = TextEditingController(text: existing?.expiresAtLabel ?? '');
    final noteCtrl = TextEditingController(text: existing?.note ?? '');
    String channel = existing?.channel ?? 'app';
    bool excludesFlash = existing?.excludesFlash ?? false;
    bool excludesMarketplace = existing?.excludesMarketplace ?? false;
    bool isShippingCoupon = existing?.isShippingCoupon ?? false;
    String shot = existing?.screenshotUrl ?? '';

    void applyParsed(ParsedCouponInfo p) {
      if (p.discountLabel.isNotEmpty) discCtrl.text = p.discountLabel;
      if (p.couponCode.isNotEmpty) codeCtrl.text = p.couponCode;
      if (p.explicitNoMin) {
        minCtrl.text = '0';
      } else if (p.minSpendSar > 0) {
        minCtrl.text = fmtNum(p.minSpendSar);
      }
      if (p.maxDiscountSar > 0) {
        maxCtrl.text = fmtNum(p.maxDiscountSar);
      }
      if (p.accountCode.isNotEmpty && accCtrl.text.trim().isEmpty) {
        accCtrl.text = p.accountCode;
      }
      if (p.excludedKeywords.isNotEmpty) {
        exclKwCtrl.text = p.excludedKeywords.join('، ');
      }
      if (p.expiresAtLabel.isNotEmpty) expCtrl.text = p.expiresAtLabel;
      if (p.note.isNotEmpty && noteCtrl.text.trim().isEmpty) {
        noteCtrl.text = p.note;
      }
      channel = p.channel;
      excludesFlash = p.excludesFlash;
      excludesMarketplace = p.excludesMarketplace;
      isShippingCoupon = p.isShippingCoupon;
    }

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: Text(
              existing == null ? 'إضافة كوبون حساب ذكي' : 'تعديل الكوبون'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: smartPasteCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: '📋 لصق نص الكوبون أو شروطه (يُحلّل تلقائياً)',
                      isDense: true,
                    ),
                    onChanged: (v) {
                      if (v.trim().isEmpty) return;
                      setS(() => applyParsed(
                          ManagerOpsParser.parseCouponTextOrOcr(v)));
                    },
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () async {
                            final (img, ocr) = await _pickImageAndOcr();
                            if (img.isNotEmpty) {
                              setS(() {
                                shot = img;
                                if (ocr.isNotEmpty) {
                                  smartPasteCtrl.text = ocr;
                                  applyParsed(
                                      ManagerOpsParser.parseCouponTextOrOcr(ocr));
                                }
                              });
                            }
                          },
                          icon: const Icon(Icons.document_scanner_outlined,
                              size: 16),
                          label: Text(shot.isEmpty
                              ? 'مسح لقطة الكوبون OCR'
                              : 'تم المسح ✓'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: ChoiceChip(
                          label: const Text('📱 تطبيق شي إن الرسمي',
                              style: TextStyle(fontSize: 11)),
                          selected: channel == 'app',
                          onSelected: (_) => setS(() => channel = 'app'),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: ChoiceChip(
                          label: const Text('🌐 متصفح ويب',
                              style: TextStyle(fontSize: 11)),
                          selected: channel == 'web',
                          onSelected: (_) => setS(() => channel = 'web'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: accCtrl,
                          decoration: const InputDecoration(
                              labelText: 'حساب التقسيم (مثال: Y.5 | A157)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: codeCtrl,
                          textDirection: TextDirection.ltr,
                          decoration: const InputDecoration(
                              labelText: 'كود الكوبون للنسخ'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: discCtrl,
                          decoration: const InputDecoration(
                              labelText: 'الخصم 🪙 (مثال: 25%)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: minCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                              labelText: 'الحد الأدنى (ر.س)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: maxCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                              labelText: 'سقف الخصم (ر.س)'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: excludesMarketplace,
                    onChanged: (v) =>
                        setS(() => excludesMarketplace = v ?? false),
                    title: const Text('يستثني Marketplace والمنتجات الترويجية (شروط شي إن)',
                        style: TextStyle(fontSize: 11.5)),
                  ),
                  CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: excludesFlash,
                    onChanged: (v) =>
                        setS(() => excludesFlash = v ?? false),
                    title: const Text('يستثني عروض الفلاش / بعض المنتجات',
                        style: TextStyle(fontSize: 11.5)),
                  ),
                  CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    value: isShippingCoupon,
                    onChanged: (v) =>
                        setS(() => isShippingCoupon = v ?? false),
                    title: const Text('كوبون شحن فقط (لا يدخل في خصم وتقسيم القطع)',
                        style: TextStyle(fontSize: 11.5)),
                  ),
                  Row(
                    children: [
                      SizedBox(
                        width: 110,
                        child: TextField(
                          controller: priorityCtrl,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(
                              labelText: 'الأولوية (1 الأعلى)'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: exclKwCtrl,
                          decoration: const InputDecoration(
                              labelText: 'كلمات مستثناة (فاصلة)'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: expCtrl,
                    decoration: const InputDecoration(
                        labelText: 'ينتهي في (اختياري)'),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: noteCtrl,
                    decoration: const InputDecoration(labelText: 'ملاحظة'),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('إلغاء')),
            FilledButton(
              onPressed: () async {
                if (accCtrl.text.trim().isEmpty &&
                    codeCtrl.text.trim().isEmpty) {
                  Get.snackbar('تنبيه', 'أدخل حساب التقسيم أو كود الكوبون');
                  return;
                }
                final rawDisc = discCtrl.text.trim();
                final parsedVal = double.tryParse(
                      rawDisc.replaceAll(RegExp(r'[^0-9.]'), ''),
                    ) ??
                    0;
                final isPct = rawDisc.contains('%');
                await _ops.saveCoupon(
                  SheinCouponEntry(
                    id: existing?.id ?? '',
                    accountCode: accCtrl.text.trim(),
                    couponCode: codeCtrl.text.trim().toUpperCase(),
                    discountLabel: rawDisc,
                    discountType: isPct ? 'percent' : 'fixed',
                    discountValue: parsedVal,
                    minSpendSar: double.tryParse(minCtrl.text.trim()) ?? 0,
                    maxDiscountSar: double.tryParse(maxCtrl.text.trim()) ?? 0,
                    channel: channel,
                    excludesFlash: excludesFlash,
                    excludesMarketplace: excludesMarketplace,
                    isShippingCoupon: isShippingCoupon,
                    priority: int.tryParse(priorityCtrl.text.trim()) ?? 10,
                    excludedKeywords: exclKwCtrl.text
                        .split(RegExp(r'[,،]'))
                        .map((e) => e.trim())
                        .where((e) => e.isNotEmpty)
                        .toList(),
                    expiresAtLabel: expCtrl.text.trim(),
                    favoriteBy: existing?.favoriteBy ?? const [],
                    rejectedGoodsIds: existing?.rejectedGoodsIds ?? const [],
                    usageCount: existing?.usageCount ?? 0,
                    avgRealDiscountPct: existing?.avgRealDiscountPct ?? 0,
                    note: noteCtrl.text.trim(),
                    screenshotUrl: shot,
                    active: existing?.active ?? true,
                    createdAt: existing?.createdAt ?? DateTime.now(),
                    createdBy: existing?.createdBy ?? '',
                  ),
                );
                if (ctx.mounted) Navigator.pop(ctx);
              },
              child: const Text('حفظ الكوبون'),
            ),
          ],
        ),
      ),
    );
  }

  // ════════════════ 2) التقسيم والرفع (مساحة كاملة + ضم متعدد) ════════════════

  Widget _divisionView(
    BuildContext context, {
    required List<Order> orders,
    required List<SheinShipment> shipments,
    required List<SheinCouponEntry> coupons,
    required List<ManagerCard> cards,
    required bool canDeleteDivision,
  }) {
    final divShipments = shipments
        .where((s) => s.statusStage == 'division_prep')
        .toList()
      ..sort((a, b) {
        final ua = (a.isUrgentPriority || a.divisionType == DivisionSymbol.urgent) ? 1 : 0;
        final ub = (b.isUrgentPriority || b.divisionType == DivisionSymbol.urgent) ? 1 : 0;
        if (ua != ub) return ub.compareTo(ua);
        return b.updatedAt.compareTo(a.updatedAt);
      });

    final trayKeys = <String>{};
    for (final s in divShipments) {
      final tag = s.couponCode.isNotEmpty
          ? s.couponCode
          : (s.couponLabel.isNotEmpty ? s.couponLabel : '');
      if (tag.isNotEmpty) trayKeys.add(tag);
    }
    final noCouponCount = divShipments
        .where((s) => s.couponCode.isEmpty && s.couponLabel.isEmpty)
        .length;
    final visibleDivisions = _divisionCouponTray == 'ALL'
        ? divShipments
        : _divisionCouponTray == 'NONE'
            ? divShipments
                .where((s) => s.couponCode.isEmpty && s.couponLabel.isEmpty)
                .toList()
            : divShipments
                .where((s) =>
                    s.couponCode == _divisionCouponTray ||
                    (s.couponCode.isEmpty &&
                        s.couponLabel == _divisionCouponTray))
                .toList();

    final selectedSections = divShipments
        .where((s) => _selectedDivIds.contains(s.id))
        .toList();

    return Column(
      children: [
        if (selectedSections.isNotEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            color: AppColors.primary.withOpacity(.12),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'محدد ${selectedSections.length} قسم (${selectedSections.fold<int>(0, (s, e) => s + e.sectionPieces)} قطعة)',
                    style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w900,
                        color: AppColors.primary),
                  ),
                ),
                TextButton(
                  onPressed: () => setState(() => _selectedDivIds.clear()),
                  child: const Text('إلغاء التحديد'),
                ),
                const SizedBox(width: 4),
                FilledButton.icon(
                  onPressed: () => _openBatchMergeOrderedDialog(
                    context,
                    sections: selectedSections,
                    cards: cards,
                  ),
                  icon: const Icon(Icons.merge_type, size: 16),
                  label: const Text('ضم المحدد في شحنة 🟢'),
                ),
              ],
            ),
          ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.all(14),
            children: [
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: () => _openDivisionWorkspace(
                        context,
                        orders: orders,
                        coupons: coupons,
                      ),
                      icon: const Icon(Icons.open_in_full, size: 16),
                      label: const Text(
                          'مساحة التقسيم الموسعة ✂️',
                          style: TextStyle(fontSize: 11.5)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton.icon(
                    onPressed: () {
                      final allLinks = visibleDivisions
                          .expand((d) => d.linkedItems)
                          .toList();
                      if (allLinks.isEmpty) {
                        Get.snackbar('تنبيه', 'لا توجد قطع في صواني التقسيم حالياً');
                        return;
                      }
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => CartCouponSimulatorPage(
                            division: visibleDivisions.length == 1
                                ? visibleDivisions.first
                                : null,
                            initialItems: allLinks,
                            coupons: coupons,
                            ops: _ops,
                          ),
                        ),
                      );
                    },
                    icon: const Icon(Icons.science_outlined, size: 16),
                    label: const Text('محاكي السلة 🧪',
                        style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              if (trayKeys.isNotEmpty || noCouponCount > 0) ...[
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(left: 6),
                        child: ChoiceChip(
                          label: Text(
                            'الكل (${divShipments.length})',
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                          ),
                          selected: _divisionCouponTray == 'ALL',
                          onSelected: (_) => setState(() => _divisionCouponTray = 'ALL'),
                        ),
                      ),
                      ...trayKeys.map((code) {
                        final list = divShipments.where((s) =>
                            s.couponCode == code ||
                            (s.couponCode.isEmpty && s.couponLabel == code));
                        final pcs = list.fold<int>(0, (sum, s) => sum + s.sectionPieces);
                        return Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: ChoiceChip(
                            label: Text(
                              '🎟️ $code ($pcs قطعة)',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                            selected: _divisionCouponTray == code,
                            onSelected: (_) => setState(() => _divisionCouponTray = code),
                          ),
                        );
                      }),
                      if (noCouponCount > 0)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: ChoiceChip(
                            label: Text(
                              'بدون كوبون ($noCouponCount)',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                            selected: _divisionCouponTray == 'NONE',
                            onSelected: (_) => setState(() => _divisionCouponTray = 'NONE'),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
              ],
              if (_divisionCouponTray != 'ALL' &&
                  _divisionCouponTray != 'NONE' &&
                  visibleDivisions.isNotEmpty) ...[
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withOpacity(.08),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: AppColors.primary.withOpacity(.3)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          'صينية $_divisionCouponTray · ${visibleDivisions.length} أقسام · ${visibleDivisions.fold<int>(0, (sum, s) => sum + s.sectionPieces)} قطعة · توفير ${visibleDivisions.fold<double>(0, (sum, s) => sum + s.couponSavingsSar).toStringAsFixed(0)} ر.س',
                          style: const TextStyle(
                              fontSize: 11, fontWeight: FontWeight.w900),
                        ),
                      ),
                      OutlinedButton.icon(
                        onPressed: () {
                          final txt = ManagerOpsParser.buildCouponSortManifestText(
                            couponLabel: _divisionCouponTray,
                            shipments: visibleDivisions,
                          );
                          _copy(txt, 'تم نسخ كشف فرز كوبون $_divisionCouponTray ✓');
                        },
                        icon: const Icon(Icons.fact_check_outlined, size: 15),
                        label: const Text('نسخ الكشف', style: TextStyle(fontSize: 11)),
                      ),
                    ],
                  ),
                ),
              ],
              if (visibleDivisions.isEmpty)
                _emptyBox(
                  Icons.content_cut_outlined,
                  'لا توجد أقسام قيد التجهيز',
                  'استخدم تبويب "1. استلام الطلبات" أو زر مساحة التقسيم الموسعة لتجهيز الأقسام.',
                )
              else
                ...visibleDivisions.map((s) => _divisionCard(
                      context,
                      s,
                      orders: orders,
                      coupons: coupons,
                      cards: cards,
                      canDeleteDivision: canDeleteDivision,
                    )),
            ],
          ),
        ),
      ],
    );
  }

  Widget _divisionCard(
    BuildContext context,
    SheinShipment s, {
    required List<Order> orders,
    required List<SheinCouponEntry> coupons,
    required List<ManagerCard> cards,
    required bool canDeleteDivision,
  }) {
    final tpl = ManagerOpsParser.buildDivisionWhatsAppText(s);
    final isUrg = s.isUrgentPriority || s.divisionType == DivisionSymbol.urgent;
    final checked = _selectedDivIds.contains(s.id);
    final divAcc = s.effectiveDivisionAccount;
    final upAcc = s.uploadAccountCode;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: checked
              ? AppColors.primary
              : (isUrg ? AppColors.danger.withOpacity(.55) : T.border),
          width: checked ? 1.8 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Checkbox(
                visualDensity: VisualDensity.compact,
                value: checked,
                onChanged: (v) => setState(() {
                  if (v == true) {
                    _selectedDivIds.add(s.id);
                  } else {
                    _selectedDivIds.remove(s.id);
                  }
                }),
              ),
              Text(s.divisionType.emoji, style: const TextStyle(fontSize: 18)),
              const SizedBox(width: 6),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s.customerLabel,
                        style: const TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w900)),
                    Text(
                      '${isUrg ? "⚡ عاجل · " : ""}${s.sectionPieces} قطعة'
                      '${s.couponLabel.isNotEmpty ? " · 🪙 ${s.couponLabel}" : ""}'
                      '${s.afterCouponSar > 0 ? " · ${s.afterCouponSar.toStringAsFixed(0)} ر.س" : ""}',
                      style: TextStyle(fontSize: 11, color: T.muted),
                    ),
                  ],
                ),
              ),
              if (s.couponCode.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () =>
                      _copy(s.couponCode, 'نسخ كود ${s.couponCode}'),
                  icon: const Icon(Icons.copy, size: 13),
                  label: Text(s.couponCode,
                      style: const TextStyle(fontSize: 10.5)),
                ),
              IconButton(
                tooltip: 'تعديل في المساحة الموسعة',
                icon: const Icon(Icons.edit_outlined, size: 18),
                onPressed: () => _openDivisionWorkspace(
                  context,
                  orders: orders,
                  coupons: coupons,
                  existing: s,
                ),
              ),
              if (canDeleteDivision)
                IconButton(
                  tooltip: 'حذف آمن',
                  icon: const Icon(Icons.delete_outline,
                      size: 18, color: AppColors.danger),
                  onPressed: () async {
                    final reason = await _askReasonDialog(
                      context,
                      'حذف قسم التجهيز',
                      'سبب الحذف (يُوثّق في السجل)',
                    );
                    if (reason == null) return;
                    await _ops.safeDeleteShipment(shipment: s, reason: reason);
                    setState(() => _selectedDivIds.remove(s.id));
                  },
                ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            children: [
              if (divAcc.isNotEmpty) _chip('👑 حساب التقسيم: $divAcc'),
              if (upAcc.isNotEmpty) _chip('💳 حساب الرفع: $upAcc'),
              ...s.yemenOrderRefs.map((r) => _chip('🧾 $r')),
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
                  Text('القطع (${s.linkedItems.length} بند):',
                      style: const TextStyle(
                          fontSize: 10.5, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  ...s.linkedItems.map((it) => Padding(
                        padding: const EdgeInsets.only(bottom: 3),
                        child: Row(
                          children: [
                            ItemThumb(url: it.imageUrl, goodsId: it.goodsId, size: 30),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                '${it.orderNo.isNotEmpty ? "${_shortOrderCode(it.orderNo)} · " : ""}${it.title} (${it.qty}×)',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 10.5),
                              ),
                            ),
                            if (it.effectiveProductUrl.isNotEmpty)
                              InkWell(
                                onTap: () => _openSheinUrl(it.effectiveProductUrl),
                                child: const Padding(
                                  padding: EdgeInsets.symmetric(horizontal: 5),
                                  child: Text('📱 فتح بشي إن',
                                      style: TextStyle(
                                          fontSize: 10,
                                          color: AppColors.primary,
                                          fontWeight: FontWeight.w800)),
                                ),
                              ),
                            if (s.couponId.isNotEmpty && it.goodsId.isNotEmpty)
                              InkWell(
                                onTap: () async {
                                  final alt = await _ops.rejectItemAndReassignDivision(
                                    division: s,
                                    item: it,
                                    allCoupons: coupons,
                                  );
                                  final altName = alt == null
                                      ? 'صينية غير مشمولة'
                                      : (alt.couponCode.isNotEmpty ? alt.couponCode : alt.discountLabel);
                                  Get.snackbar(
                                    'تمت إعادة التوجيه ✓',
                                    'نُقلت ${it.title} تلقائياً إلى ($altName)',
                                  );
                                },
                                child: const Padding(
                                  padding: EdgeInsets.symmetric(horizontal: 4),
                                  child: Text('❌ لا يشملها الكوبون',
                                      style: TextStyle(
                                          fontSize: 10,
                                          color: AppColors.danger,
                                          fontWeight: FontWeight.w800)),
                                ),
                              ),
                          ],
                        ),
                      )),
                ],
              ),
            ),
          ],
          const SizedBox(height: 8),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: T.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: T.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('معاينة القالب الجاهز للنسخ:',
                    style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        color: T.muted)),
                const SizedBox(height: 3),
                SelectableText(tpl, style: const TextStyle(fontSize: 10.5)),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              if (s.linkedItems.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => CartCouponSimulatorPage(
                          division: s,
                          initialItems: s.linkedItems,
                          coupons: coupons,
                          ops: _ops,
                        ),
                      ),
                    );
                  },
                  icon: const Icon(Icons.science_outlined, size: 14),
                  label: const Text('محاكي السلة 🧪',
                      style: TextStyle(fontSize: 11)),
                ),
              if (s.linkedItems.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () {
                    final matchedCoup = coupons.cast<SheinCouponEntry?>().firstWhere(
                          (c) =>
                              c != null &&
                              (c.id == s.couponId ||
                                  (s.couponCode.isNotEmpty &&
                                      c.couponCode.toUpperCase() ==
                                          s.couponCode.toUpperCase())),
                          orElse: () => null,
                        );
                    Get.toNamed('/shein', arguments: {
                      'queueItems': s.linkedItems
                          .map((it) => {
                                'goodsId': it.goodsId,
                                'productUrl': it.effectiveProductUrl,
                                'title': it.title,
                                'qty': it.qty,
                              })
                          .toList(),
                      'queueLabel': '${s.divisionType.emoji} ${s.customerLabel}',
                      'couponCode': s.couponCode,
                      'couponLabel': s.couponLabel.isNotEmpty
                          ? s.couponLabel
                          : (matchedCoup?.discountLabel ?? ''),
                      'couponChannel': matchedCoup?.channel ?? 'app',
                    });
                  },
                  icon: const Icon(Icons.shopping_cart_checkout, size: 14),
                  label: const Text('تجهيز بمتصفح شي إن 🚀',
                      style: TextStyle(fontSize: 11)),
                ),
              if (s.couponCode.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => _copy(
                    s.couponCode,
                    'تم نسخ كود الكوبون ${s.couponCode} — الصقه عند الدفع في شي إن',
                  ),
                  icon: const Icon(Icons.confirmation_number_outlined, size: 14),
                  label: Text('نسخ الكوبون (${s.couponCode})',
                      style: const TextStyle(fontSize: 11)),
                ),
              OutlinedButton.icon(
                onPressed: () => _copy(tpl, 'نسخ قالب التجهيز لـ ${s.customerLabel}'),
                icon: const Icon(Icons.copy, size: 14),
                label: const Text('نسخ القالب 📋', style: TextStyle(fontSize: 11)),
              ),
              OutlinedButton.icon(
                onPressed: () {
                  final m = ManagerOpsParser.buildCouponSortManifestText(
                    couponLabel: s.couponCode.isNotEmpty
                        ? s.couponCode
                        : (s.couponLabel.isNotEmpty ? s.couponLabel : s.customerLabel),
                    shipments: [s],
                  );
                  _copy(m, 'تم نسخ كشف فرز الكوبون لـ ${s.customerLabel} ✓');
                },
                icon: const Icon(Icons.fact_check_outlined, size: 14),
                label: const Text('كشف الفرز', style: TextStyle(fontSize: 11)),
              ),
              if (s.cartUrl.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => _openSheinUrl(s.cartUrl),
                  icon: const Icon(Icons.phone_android, size: 14),
                  label: const Text('فتح السلة في شي إن 📱',
                      style: TextStyle(fontSize: 11)),
                ),
              if (s.backupScreenshotUrl.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () => _zoomImage(
                      context, s.backupScreenshotUrl, '👁️‍🗨️ لقطة السلة'),
                  icon: const Icon(Icons.visibility_outlined, size: 14),
                  label: const Text('👁️‍🗨️ لقطة السلة',
                      style: TextStyle(fontSize: 11)),
                ),
              FilledButton.icon(
                onPressed: () => _openOrderedWorkspace(
                  context,
                  shipment: s,
                  cards: cards,
                ),
                icon: const Icon(Icons.check_circle_outline, size: 14),
                label: const Text('تأكيد الشراء (تم الطلب 🟢)',
                    style: TextStyle(fontSize: 11)),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _openDivisionWorkspace(
    BuildContext context, {
    required List<Order> orders,
    required List<SheinCouponEntry> coupons,
    SheinShipment? existing,
    List<ShipmentItemLink>? initialItems,
    bool initialUrgent = false,
    DivisionSymbol? initialSymbol,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => _DivisionWorkspacePage(
          ops: _ops,
          orders: orders,
          coupons: coupons,
          existing: existing,
          initialItems: initialItems,
          initialUrgent: initialUrgent,
          initialSymbol: initialSymbol,
          pickImage: _pickCompressedImage,
          shortCodeOf: _shortOrderCode,
          onOpenUrl: _openSheinUrl,
          onCopy: _copy,
        ),
      ),
    );
  }

  // ════════════════ 3) تم الطلب (🟢 GSH... + OCR + خصم البطاقة) ════════════════

  Widget _orderedView(
    BuildContext context, {
    required List<SheinShipment> shipments,
    required List<ManagerCard> cards,
    required bool isManager,
    required bool canDeleteOrdered,
    required bool canRevert,
  }) {
    final ordered = shipments
        .where((s) => s.statusStage == 'ordered')
        .toList()
      ..sort((a, b) => b.updatedAt.compareTo(a.updatedAt));

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        FilledButton.icon(
          onPressed: () => _openOrderedWorkspace(context, cards: cards),
          icon: const Icon(Icons.receipt_long_outlined, size: 18),
          label: const Text(
              'تسجيل طلبية شي إن جديدة (مساحة الفاتورة الكاملة 🟢 GSH...)'),
        ),
        const SizedBox(height: 12),
        if (ordered.isEmpty)
          _emptyBox(
            Icons.shopping_bag_outlined,
            'لا توجد شحنات في «تم الطلب» حالياً',
            'عند اعتماد الشراء من «التقسيم والرفع» أو عبر الضم المتعدد تظهر الشحنات هنا.',
          )
        else
          ...ordered.map((s) {
            final preview = ManagerOpsParser.buildOrderedWhatsAppText(s);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: s.isHeld
                      ? AppColors.danger.withOpacity(.55)
                      : AppColors.success.withOpacity(.4),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Text('🟢', style: TextStyle(fontSize: 16)),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo,
                          style: const TextStyle(
                              fontSize: 13.5, fontWeight: FontWeight.w900),
                        ),
                      ),
                      if (s.mergedFromIds.length > 1)
                        _chip('مجمع (${s.mergedFromIds.length} أقسام)'),
                      const SizedBox(width: 4),
                      if (s.effectiveUploadAccount.isNotEmpty)
                        _chip('💳 ${s.effectiveUploadAccount}'),
                      IconButton(
                        tooltip: 'تعديل في مساحة الفاتورة',
                        icon: const Icon(Icons.edit_outlined, size: 18),
                        onPressed: () => _openOrderedWorkspace(
                          context,
                          shipment: s,
                          cards: cards,
                        ),
                      ),
                      if (canDeleteOrdered)
                        IconButton(
                          tooltip: 'حذف آمن',
                          icon: const Icon(Icons.delete_outline,
                              size: 18, color: AppColors.danger),
                          onPressed: () async {
                            final reason = await _askReasonDialog(
                              context,
                              'حذف شحنة تم الطلب',
                              'سبب الحذف (يُوثّق في سجل الرقابة)',
                            );
                            if (reason == null) return;
                            await _ops.safeDeleteShipment(
                                shipment: s, reason: reason);
                          },
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      _chip('${s.sectionPieces} قطعة'),
                      if (s.beforeDiscountSar > 0)
                        _chip('قبل الخصم: ${s.beforeDiscountSar.toStringAsFixed(0)} ر.س'),
                      if (s.couponSavingsSar > 0)
                        _chip('توفير: ${s.couponSavingsSar.toStringAsFixed(0)} ر.س'),
                      if (s.paidSar > 0 || s.afterCouponSar > 0)
                        _chip('مدفوع: ${(s.paidSar > 0 ? s.paidSar : s.afterCouponSar).toStringAsFixed(0)} ر.س'),
                      if (s.cardChargedUsd > 0)
                        _chip('💳 ${s.cardChargedUsd.toStringAsFixed(2)} USD'),
                      if (s.bankCommission > 0)
                        _chip('💱 عمولة: ${s.bankCommission.toStringAsFixed(2)}'),
                      if (s.trackingNo.isNotEmpty)
                        _chip('🟡 تتبع: ${s.trackingNo}'),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: T.surface,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: T.border),
                    ),
                    child: SelectableText(preview,
                        style: const TextStyle(fontSize: 10.5)),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () =>
                            _copy(preview, 'نسخ قالب ${s.sheinOrderNo}'),
                        icon: const Icon(Icons.copy, size: 14),
                        label: const Text('نسخ القالب',
                            style: TextStyle(fontSize: 11)),
                      ),
                      if (s.invoiceImageUrl.isNotEmpty)
                        OutlinedButton.icon(
                          onPressed: () => _zoomImage(context,
                              s.invoiceImageUrl, 'فاتورة ${s.sheinOrderNo}'),
                          icon: const Icon(Icons.receipt, size: 14),
                          label: const Text('الفاتورة',
                              style: TextStyle(fontSize: 11)),
                        ),
                      if (canRevert)
                        OutlinedButton.icon(
                          onPressed: () async {
                            final reason = await _askReasonDialog(
                              context,
                              'إرجاع إلى مرحلة التقسيم',
                              'سبب الإرجاع',
                            );
                            if (reason == null) return;
                            await _ops.revertShipmentStage(
                              shipment: s,
                              targetStage: 'division_prep',
                              targetMilestone: ShippingMilestone.preparing,
                              reason: reason,
                            );
                          },
                          icon: const Icon(Icons.undo, size: 14),
                          label: const Text('إرجاع للتقسيم ↩️',
                              style: TextStyle(fontSize: 11)),
                        ),
                      FilledButton.icon(
                        onPressed: () => _advanceShipmentMilestone(
                          s,
                          ShippingMilestone.chinaWarehouse,
                          'tracking',
                        ),
                        icon: const Icon(Icons.local_shipping_outlined,
                            size: 14),
                        label: const Text('بدء التتبع 🚚',
                            style: TextStyle(fontSize: 11)),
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

  Future<void> _openBatchMergeOrderedDialog(
    BuildContext context, {
    required List<SheinShipment> sections,
    required List<ManagerCard> cards,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => _OrderedWorkspacePage(
          ops: _ops,
          cards: cards,
          batchSections: sections,
          pickImageAndOcr: _pickImageAndOcr,
        ),
      ),
    );
    if (mounted) setState(() => _selectedDivIds.clear());
  }

  Future<void> _openOrderedWorkspace(
    BuildContext context, {
    SheinShipment? shipment,
    required List<ManagerCard> cards,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => _OrderedWorkspacePage(
          ops: _ops,
          cards: cards,
          shipment: shipment,
          pickImageAndOcr: _pickImageAndOcr,
        ),
      ),
    );
  }

  // ════════════════ 4) المتابعة والاستلام بالسعودية + شحن المحافظات ════════════════

  Widget _trackingView(
    BuildContext context, {
    required List<SheinShipment> shipments,
    required bool isManager,
  }) {
    final active = shipments
        .where((s) =>
            s.statusStage == 'tracking' || s.statusStage == 'saudi_received')
        .toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        if (active.isEmpty)
          _emptyBox(
            Icons.track_changes_outlined,
            'لا توجد شحنات قيد التتبع حالياً',
            'عند بدء التتبع من قسم "تم الطلب"، تُحدَّث هنا مراحل الصين 🇨🇳 ← الإمارات 🇦🇪 ← السعودية 🇸🇦 ← تعز 🇾🇪.',
          )
        else
          ...active.map((s) {
            final preview = ManagerOpsParser.buildStagePreviewText(s);
            return Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: s.isHeld
                      ? AppColors.danger.withOpacity(.55)
                      : T.border,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(s.milestone.emoji,
                          style: const TextStyle(fontSize: 18)),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo}'
                              '${s.trackingNo.isEmpty ? "" : " · 🟡 ${s.trackingNo}"}',
                              style: const TextStyle(
                                  fontSize: 12.5, fontWeight: FontWeight.w900),
                            ),
                            Text(
                              '${s.milestone.labelAr} · ${s.sectionPieces} قطعة (${s.linkedItems.length} بند)',
                              style: TextStyle(fontSize: 11, color: T.muted),
                            ),
                          ],
                        ),
                      ),
                      if (isManager) ...[
                        IconButton(
                          tooltip: 'إرجاع لتم الطلب ↩️',
                          icon: const Icon(Icons.undo, size: 18),
                          onPressed: () async {
                            final reason = await _askReasonDialog(
                              context,
                              'إرجاع إلى تم الطلب',
                              'سبب الإرجاع (اختياري)',
                            );
                            if (reason == null) return;
                            await _ops.revertShipmentStage(
                              shipment: s,
                              targetStage: 'ordered',
                              targetMilestone: ShippingMilestone.preparing,
                              reason: reason,
                            );
                          },
                        ),
                        IconButton(
                          tooltip: 'حذف آمن (المدير فقط)',
                          icon: const Icon(Icons.delete_outline,
                              size: 18, color: AppColors.danger),
                          onPressed: () async {
                            final reason = await _askReasonDialog(
                              context,
                              'حذف شحنة متابعة',
                              'سبب الحذف (إلزامي للتوثيق)',
                            );
                            if (reason == null) return;
                            await _ops.safeDeleteShipment(
                                shipment: s, reason: reason);
                          },
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: T.surface,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: T.border),
                    ),
                    child: SelectableText(preview,
                        style: const TextStyle(fontSize: 10.5)),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _milestoneBtn(s, ShippingMilestone.chinaWarehouse,
                          '🇨🇳 مطار الصين', 'tracking'),
                      _milestoneBtn(s, ShippingMilestone.uaeTransit,
                          '🇦🇪 الإمارات', 'tracking'),
                      _milestoneBtn(s, ShippingMilestone.saudiCustoms,
                          '🇸🇦 استلام السعودية', 'saudi_received'),
                      _milestoneBtn(s, ShippingMilestone.yemenArrival,
                          '🇾🇪 مقر تعز', 'saudi_received'),
                      OutlinedButton.icon(
                        onPressed: () =>
                            _copy(preview, 'تم نسخ بطاقة الحالة'),
                        icon: const Icon(Icons.copy, size: 14),
                        label: const Text('نسخ المعاينة',
                            style: TextStyle(fontSize: 11)),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => _editTrackingDialog(context, s),
                        icon: const Icon(Icons.edit_location_alt_outlined,
                            size: 14),
                        label: const Text('تحديث التتبع 🟡',
                            style: TextStyle(fontSize: 11)),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => _govShippingDialog(context, s),
                        icon: const Icon(Icons.apartment_outlined, size: 14),
                        label: Text(
                          s.govShippingOffice.isEmpty
                              ? 'شحن المحافظات'
                              : '🏢 ${s.govShippingOffice}',
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                      if (s.trackingImageUrl.isNotEmpty)
                        OutlinedButton.icon(
                          onPressed: () => _zoomImage(context,
                              s.trackingImageUrl, 'لقطة تتبع ${s.trackingNo}'),
                          icon: const Icon(Icons.image_outlined, size: 14),
                          label: const Text('صورة التتبع',
                              style: TextStyle(fontSize: 11)),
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

  Future<void> _govShippingDialog(BuildContext context, SheinShipment s) async {
    final officeCtrl = TextEditingController(text: s.govShippingOffice);
    final waybillCtrl = TextEditingController(text: s.govWaybillNo);
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('بيانات مكتب شحن المحافظات',
            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: officeCtrl,
              decoration: const InputDecoration(
                  labelText: 'اسم مكتب النقل (مثال: راحة / النجم / بن معمر)'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: waybillCtrl,
              decoration: const InputDecoration(
                  labelText: 'رقم بوليصة الشحن / السند'),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('إلغاء')),
          FilledButton(
            onPressed: () async {
              await _ops.updateGovShippingDetails(
                shipment: s,
                officeName: officeCtrl.text,
                waybillNo: waybillCtrl.text,
              );
              if (ctx.mounted) Navigator.pop(ctx);
              Get.snackbar('تم الحفظ', 'تم توثيق مكتب النقل والبوليصة');
            },
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
  }

  Widget _milestoneBtn(
    SheinShipment s,
    ShippingMilestone m,
    String label,
    String stage,
  ) {
    final active = s.milestone == m;
    return ChoiceChip(
      selected: active,
      label: Text(label, style: const TextStyle(fontSize: 10.5)),
      onSelected: (_) => _advanceShipmentMilestone(s, m, stage),
    );
  }

  Future<void> _advanceShipmentMilestone(
    SheinShipment s,
    ShippingMilestone m,
    String stage,
  ) async {
    final synced = await _ops.updateShipmentMilestone(
      shipment: s,
      milestone: m,
      statusStage: stage,
    );
    Get.snackbar(
      'تم التحديث ✓',
      synced > 0
          ? 'انتقلت لـ ${m.shortAr} وتمت مزامنة $synced طلب عميل حسب أبطأ قطعة'
          : 'انتقلت الشحنة إلى ${m.shortAr}',
      duration: const Duration(seconds: 3),
    );
  }

  Future<void> _editTrackingDialog(
      BuildContext context, SheinShipment s) async {
    final trackCtrl = TextEditingController(text: s.trackingNo);
    final dateCtrl = TextEditingController(text: s.trackingDateLabel);
    String imgUrl = s.trackingImageUrl;
    ShippingMilestone m = s.milestone;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: Text('تتبع شحنة ${s.sheinOrderNo}',
              style:
                  const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: trackCtrl,
                  decoration: const InputDecoration(
                      labelText: '🟡 رقم التتبع (IMILE / ... )'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: dateCtrl,
                  decoration:
                      const InputDecoration(labelText: 'تاريخ التتبع'),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<ShippingMilestone>(
                  value: m,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'مرحلة المسار'),
                  items: ShippingMilestone.values
                      .map((v) => DropdownMenuItem(
                            value: v,
                            child: Text('${v.emoji} ${v.labelAr}',
                                style: const TextStyle(fontSize: 11.5)),
                          ))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setS(() => m = v);
                  },
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () async {
                    final img = await _pickCompressedImage();
                    if (img.isNotEmpty) setS(() => imgUrl = img);
                  },
                  icon: const Icon(Icons.image_outlined, size: 16),
                  label: Text(imgUrl.isEmpty
                      ? 'إرفاق لقطة شاشة التتبع'
                      : 'تم إرفاق لقطة التتبع ✓'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('إلغاء')),
            FilledButton(
              onPressed: () async {
                final synced = await _ops.updateShipmentMilestone(
                  shipment: s,
                  milestone: m,
                  trackingNo: trackCtrl.text.trim(),
                  trackingDateLabel: dateCtrl.text.trim(),
                  trackingImageUrl: imgUrl,
                );
                if (ctx.mounted) Navigator.pop(ctx);
                if (synced > 0) {
                  Get.snackbar('تمت المزامنة',
                      'تحدّث $synced طلب عميل وفق أبطأ قطعة متأخرة');
                }
              },
              child: const Text('حفظ ومزامنة'),
            ),
          ],
        ),
      ),
    );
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
}

// ═══════════════════════════════════════════════════════════════════════════
// مساحة التقسيم والرفع الموسعة (صفحة كاملة + تحقق ذكي + ربط كوبون)
// ═══════════════════════════════════════════════════════════════════════════
class _DivisionWorkspacePage extends StatefulWidget {
  final ManagerOpsService ops;
  final List<Order> orders;
  final List<SheinCouponEntry> coupons;
  final SheinShipment? existing;
  final List<ShipmentItemLink>? initialItems;
  final bool initialUrgent;
  final DivisionSymbol? initialSymbol;
  final Future<String> Function() pickImage;
  final String Function(String) shortCodeOf;
  final Future<void> Function(String) onOpenUrl;
  final void Function(String, String) onCopy;

  const _DivisionWorkspacePage({
    required this.ops,
    required this.orders,
    required this.coupons,
    this.existing,
    this.initialItems,
    this.initialUrgent = false,
    this.initialSymbol,
    required this.pickImage,
    required this.shortCodeOf,
    required this.onOpenUrl,
    required this.onCopy,
  });

  @override
  State<_DivisionWorkspacePage> createState() => _DivisionWorkspacePageState();
}

class _DivisionWorkspacePageState extends State<_DivisionWorkspacePage> {
  late DivisionSymbol _sym;
  late bool _isUrgent;
  late TextEditingController _pasteCtrl;
  late TextEditingController _custCtrl;
  late TextEditingController _piecesCtrl;
  late TextEditingController _totalPiecesCtrl;
  late TextEditingController _afterCtrl;
  late TextEditingController _divAccCtrl;
  late TextEditingController _upAccCtrl;
  late TextEditingController _couponLabelCtrl;
  late TextEditingController _couponCodeCtrl;
  late TextEditingController _cartCtrl;
  late TextEditingController _noteCtrl;

  String _couponId = '';
  String _backupUrl = '';
  bool _saving = false;
  bool _fetchingRealCart = false;
  List<String> _realCartWarnings = const <String>[];
  late List<ShipmentItemLink> _linked;
  ParsedPasteInfo? _lastPaste;

  @override
  void initState() {
    super.initState();
    final ex = widget.existing;
    _sym = widget.initialSymbol ?? ex?.divisionType ?? DivisionSymbol.partA;
    _isUrgent = widget.initialUrgent || (ex?.isUrgentPriority ?? false);
    _linked = List<ShipmentItemLink>.from(
        ex?.linkedItems ?? widget.initialItems ?? const []);

    final derivedPieces = _linked.fold<int>(0, (s, i) => s + i.qty);
    final derivedCust = _linked.map((e) => e.customerName).toSet().join(' + ');
    final derivedSum = _linked.fold<double>(0, (s, i) => s + i.lineTotalSar);

    _pasteCtrl = TextEditingController();
    _custCtrl = TextEditingController(
        text: (ex?.customerLabel ?? '').isNotEmpty
            ? ex!.customerLabel
            : derivedCust);
    _piecesCtrl = TextEditingController(
        text: '${ex?.sectionPieces ?? (derivedPieces > 0 ? derivedPieces : 1)}');
    _totalPiecesCtrl = TextEditingController(
        text: '${ex?.orderTotalPieces ?? (derivedPieces > 0 ? derivedPieces : 1)}');
    _afterCtrl = TextEditingController(
        text: (ex?.afterCouponSar ?? 0) > 0
            ? ex!.afterCouponSar.toStringAsFixed(2)
            : (derivedSum > 0 ? derivedSum.toStringAsFixed(2) : ''));
    _divAccCtrl =
        TextEditingController(text: ex?.effectiveDivisionAccount ?? '');
    _upAccCtrl = TextEditingController(text: ex?.uploadAccountCode ?? '');
    _couponLabelCtrl = TextEditingController(text: ex?.couponLabel ?? '');
    _couponCodeCtrl = TextEditingController(text: ex?.couponCode ?? '');
    _cartCtrl = TextEditingController(text: ex?.cartUrl ?? '');
    _noteCtrl = TextEditingController(text: ex?.note ?? '');
    _couponId = ex?.couponId ?? '';
    _backupUrl = ex?.backupScreenshotUrl ?? '';
  }

  @override
  void dispose() {
    for (final c in [
      _pasteCtrl,
      _custCtrl,
      _piecesCtrl,
      _totalPiecesCtrl,
      _afterCtrl,
      _divAccCtrl,
      _upAccCtrl,
      _couponLabelCtrl,
      _couponCodeCtrl,
      _cartCtrl,
      _noteCtrl,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  void _analyzePasted(String raw) {
    final p = ManagerOpsParser.parsePastedSheinCartOrOrder(raw);
    _lastPaste = p;
    if (p.urls.isNotEmpty && _cartCtrl.text.trim().isEmpty) {
      _cartCtrl.text = p.urls.first;
    }
    // مطابقة تلقائية للطلب عبر الرقم الكامل أو الرمز المختصر (مثل F006)
    final matchedOrders = <Order>[];
    for (final tok in [...p.fullOrderNos, ...p.orderSuffixes]) {
      final m = ManagerOpsParser.matchOrderByCodeOrSuffix(widget.orders, tok);
      if (m != null && !matchedOrders.any((x) => x.id == m.id)) {
        matchedOrders.add(m);
      }
    }
    if (matchedOrders.isNotEmpty && _linked.isEmpty) {
      for (final o in matchedOrders) {
        final cust = o.receiverName.isNotEmpty
            ? o.receiverName
            : o.address.receiverName;
        for (int i = 0; i < o.items.length; i++) {
          final it = o.items[i];
          if (p.goodsIds.isNotEmpty &&
              it.goodsId.isNotEmpty &&
              !p.goodsIds.contains(it.goodsId)) {
            continue;
          }
          _linked.add(ShipmentItemLink(
            orderId: o.id,
            orderNo: o.orderNo,
            customerName: cust,
            itemIndex: i,
            title: it.title,
            goodsId: it.goodsId,
            sku: it.sku,
            qty: it.qty,
            unitPriceSar: it.unitPriceSar,
            productUrl: it.productUrl,
            imageUrl: it.imageUrl,
            isUrgent: it.isUrgent,
            isFlashOrExcluded: it.isFlashOrExcluded,
            isPreorder: it.isPreorder,
          ));
        }
      }
      if (_linked.isEmpty && matchedOrders.isNotEmpty) {
        for (final o in matchedOrders) {
          final cust = o.receiverName.isNotEmpty
              ? o.receiverName
              : o.address.receiverName;
          for (int i = 0; i < o.items.length; i++) {
            final it = o.items[i];
            _linked.add(ShipmentItemLink(
              orderId: o.id,
              orderNo: o.orderNo,
              customerName: cust,
              itemIndex: i,
              title: it.title,
              goodsId: it.goodsId,
              sku: it.sku,
              qty: it.qty,
              unitPriceSar: it.unitPriceSar,
              productUrl: it.productUrl,
              imageUrl: it.imageUrl,
              isUrgent: it.isUrgent,
              isFlashOrExcluded: it.isFlashOrExcluded,
              isPreorder: it.isPreorder,
            ));
          }
        }
      }
      _custCtrl.text = _linked.map((e) => e.customerName).toSet().join(' + ');
      _piecesCtrl.text = '${_linked.fold<int>(0, (s, i) => s + i.qty)}';
      _totalPiecesCtrl.text = _piecesCtrl.text;
    }
    if (p.detectedTotalSar > 0 && _afterCtrl.text.trim().isEmpty) {
      _afterCtrl.text = p.detectedTotalSar.toStringAsFixed(2);
    }
    // أيضاً دعم لصق قالب واتساب جاهز
    if (raw.contains('🔢') || raw.contains('👑')) {
      final tpl = ManagerOpsParser.parseWhatsAppTemplate(raw);
      _sym = tpl.divisionType;
      if (tpl.customerLabel.isNotEmpty) _custCtrl.text = tpl.customerLabel;
      if (tpl.accountCode.isNotEmpty) _divAccCtrl.text = tpl.accountCode;
      if (tpl.couponLabel.isNotEmpty) _couponLabelCtrl.text = tpl.couponLabel;
      if (tpl.afterCouponSar > 0) {
        _afterCtrl.text = tpl.afterCouponSar.toStringAsFixed(2);
      }
    }
  }

  /// يعرض القطع التي استُبعدت من الكوبون المختار، بصورتها وسببها،
  /// ليتأكد الموظف بالعين قبل الحفظ.
  Widget _exclusionsPanel(CouponSuggestionResult suggestion) {
    if (_couponId.isEmpty) return const SizedBox.shrink();
    final CouponCandidate? sel = suggestion.ranked
        .where((CouponCandidate c) => c.coupon.id == _couponId)
        .firstOrNull;
    if (sel == null || sel.exclusions.isEmpty) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: T.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            'قطعة مستبعدة من ${sel.codeLabel}: ${sel.exclusions.length}',
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 6),
          ...sel.exclusions.map((CouponExclusion e) => Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  children: <Widget>[
                    ItemThumb(url: e.imageUrl, goodsId: e.goodsId, size: 28),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '${e.title} · ${e.reasonAr}',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 10.5, color: T.muted),
                      ),
                    ),
                  ],
                ),
              )),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final beforeSar = _linked.fold<double>(0, (s, i) => s + i.lineTotalSar);
    final linkedPieces = _linked.fold<int>(0, (s, i) => s + i.qty);
    final activeCoupons = widget.coupons.where((c) => c.active).toList();
    final hasFlash = _linked.any((i) => i.isFlashOrExcluded);

    // تقييم الكوبونات على القطع المؤهلة فعلاً، لا على مجموع القسم كله
    final suggestion = CouponSuggestionService.suggestForItems(
      _linked,
      activeCoupons,
      accountCode: _divAccCtrl.text.trim(),
    );
    final evals = suggestion.ranked;

    // لافتة التحقق الذكي
    final warnings = <String>[..._realCartWarnings];
    if (_lastPaste != null &&
        _lastPaste!.detectedItemCount > 0 &&
        linkedPieces > 0 &&
        _lastPaste!.detectedItemCount != linkedPieces) {
      warnings.add(
          '⚠️ اختلاف عدد القطع: في النص ${_lastPaste!.detectedItemCount} مقابل $linkedPieces في طلب العميل');
    }
    if (hasFlash && _couponId.isNotEmpty) {
      final chosen = activeCoupons.where((c) => c.id == _couponId).firstOrNull;
      if (chosen != null && chosen.excludesFlash) {
        warnings.add('⚠️ هذا القسم يحتوي قطعة فلاش قد تُستثنى من الكوبون المختار');
      }
    }

    final previewShip = SheinShipment(
      id: widget.existing?.id ?? '',
      divisionType: _sym,
      customerLabel: _custCtrl.text.trim(),
      sectionPieces: int.tryParse(_piecesCtrl.text.trim()) ?? linkedPieces,
      orderTotalPieces:
          int.tryParse(_totalPiecesCtrl.text.trim()) ?? linkedPieces,
      couponId: _couponId,
      couponCode: _couponCodeCtrl.text.trim(),
      couponLabel: _couponLabelCtrl.text.trim(),
      afterCouponSar: double.tryParse(_afterCtrl.text.trim()) ?? 0,
      divisionAccountCode: _divAccCtrl.text.trim(),
      uploadAccountCode: _upAccCtrl.text.trim(),
      yemenOrderRefs:
          _linked.map((e) => widget.shortCodeOf(e.orderNo)).toSet().toList(),
      cartUrl: _cartCtrl.text.trim(),
      isUrgentPriority: _isUrgent,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );

    return Scaffold(
      appBar: AppBar(
        title: Text(
            widget.existing == null ? 'مساحة التقسيم والرفع' : 'تعديل القسم'),
        actions: [
          FilledButton.icon(
            onPressed: _saving ? null : _save,
            icon: const Icon(Icons.save_outlined, size: 17),
            label: Text(_saving ? 'جاري الحفظ...' : 'حفظ القسم'),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          TextField(
            controller: _pasteCtrl,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText:
                  '📋 لصق الرمز المختصر (F006) أو رابط سلة شي إن الحقيقي أو قالب واتساب',
            ),
            onChanged: (v) => setState(() => _analyzePasted(v)),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              FilledButton.tonalIcon(
                onPressed: _fetchingRealCart
                    ? null
                    : () async {
                        final rawLink = _cartCtrl.text.trim().isNotEmpty
                            ? _cartCtrl.text.trim()
                            : _pasteCtrl.text.trim();
                        if (rawLink.isEmpty) {
                          Get.snackbar('تنبيه', 'الصق رابط سلة شي إن الحقيقي أولاً');
                          return;
                        }
                        setState(() => _fetchingRealCart = true);
                        final res = await ManagerOpsParser.matchRealSheinCartUrl(
                          cartUrl: rawLink,
                          orders: widget.orders,
                        );
                        if (!mounted) return;
                        setState(() {
                          _fetchingRealCart = false;
                          if (res.error.isNotEmpty) {
                            Get.snackbar('تعذر الجلب', res.error);
                            return;
                          }
                          _linked = List<ShipmentItemLink>.from(res.matchedLinks);
                          _realCartWarnings = res.warnings;
                          if (_cartCtrl.text.trim().isEmpty) _cartCtrl.text = rawLink;
                          final names = _linked
                              .where((e) => e.customerName != 'قطعة من رابط السلة')
                              .map((e) => e.customerName)
                              .toSet()
                              .join(' + ');
                          if (names.isNotEmpty) _custCtrl.text = names;
                          _piecesCtrl.text = '${res.cartPiecesCount}';
                          _totalPiecesCtrl.text = '${res.cartPiecesCount}';
                          if (res.cartSubtotalSar > 0) {
                            _afterCtrl.text = res.cartSubtotalSar.toStringAsFixed(2);
                          }
                        });
                        if (res.error.isEmpty) {
                          Get.snackbar(
                            'تمت المطابقة ✓',
                            'جُلبت ${res.cartPiecesCount} قطعة وطُوبقت مع الطلبات (${res.cartSubtotalSar.toStringAsFixed(1)} ر.س)',
                          );
                        }
                      },
                icon: _fetchingRealCart
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.link_outlined, size: 16),
                label: Text(_fetchingRealCart
                    ? 'جارٍ قراءة رابط السلة...'
                    : 'سحب ومطابقة رابط شي إن الحقيقي (الطريقة 1)'),
              ),
              if (_linked.isNotEmpty)
                OutlinedButton.icon(
                  onPressed: () {
                    final matchedCoup = widget.coupons
                        .cast<SheinCouponEntry?>()
                        .firstWhere(
                          (c) =>
                              c != null &&
                              (c.id == _couponId ||
                                  (_couponCodeCtrl.text.trim().isNotEmpty &&
                                      c.couponCode.toUpperCase() ==
                                          _couponCodeCtrl.text
                                              .trim()
                                              .toUpperCase())),
                          orElse: () => null,
                        );
                    Get.toNamed('/shein', arguments: {
                      'queueItems': _linked
                          .map((it) => {
                                'goodsId': it.goodsId,
                                'productUrl': it.effectiveProductUrl,
                                'title': it.title,
                                'qty': it.qty,
                              })
                          .toList(),
                      'queueLabel': '${_sym.emoji} ${_custCtrl.text.trim()}',
                      'couponCode': _couponCodeCtrl.text.trim(),
                      'couponLabel': _couponLabelCtrl.text.trim().isNotEmpty
                          ? _couponLabelCtrl.text.trim()
                          : (matchedCoup?.discountLabel ?? ''),
                      'couponChannel': matchedCoup?.channel ?? 'app',
                    });
                  },
                  icon: const Icon(Icons.shopping_cart_checkout, size: 16),
                  label: const Text('تجهيز تلقائي بمتصفح شي إن (الطريقة 2)'),
                ),
            ],
          ),
          const SizedBox(height: 10),
          if (warnings.isNotEmpty)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFB26A00).withOpacity(.14),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFB26A00)),
              ),
              child: Text(warnings.join('\n'),
                  style: const TextStyle(
                      fontSize: 11.5, fontWeight: FontWeight.w800)),
            ),
          if (evals.isNotEmpty) ...[
            const Text('🎯 أفضل كوبون لهذا القسم (اختر بنقرة):',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            SizedBox(
              height: 92,
              child: ListView.builder(
                scrollDirection: Axis.horizontal,
                itemCount: evals.length,
                itemBuilder: (_, i) {
                  final row = evals[i];
                  final selected = _couponId == row.coupon.id;
                  return InkWell(
                    onTap: () => setState(() {
                      _couponId = row.coupon.id;
                      _couponLabelCtrl.text = row.coupon.discountLabel;
                      _couponCodeCtrl.text = row.coupon.couponCode;
                      _divAccCtrl.text = row.coupon.accountCode;
                      if (beforeSar > 0) {
                        _afterCtrl.text = (beforeSar - row.discountSar)
                            .toStringAsFixed(2);
                      }
                    }),
                    child: Container(
                      width: 230,
                      margin: const EdgeInsets.only(left: 8),
                      padding: const EdgeInsets.all(9),
                      decoration: BoxDecoration(
                        color: selected
                            ? AppColors.primary.withOpacity(.12)
                            : T.card,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                            color: selected ? AppColors.primary : T.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${row.coupon.discountLabel} · ${row.coupon.accountCode} ${row.coupon.channel == "web" ? "🌐" : "📱"}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                                fontSize: 11.5, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            row.excludedCount > 0 && row.eligibleCount == 0
                                ? '❌ لا تُقبل أي قطعة مع هذا الكوبون'
                                : row.excludedCount > 0
                                    ? '${row.headlineAr} · استُبعدت ${row.excludedCount} قطعة'
                                    : row.headlineAr,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                fontSize: 10.5,
                                color: row.eligibleCount == 0 && row.excludedCount > 0
                                    ? AppColors.danger
                                    : T.muted),
                          ),
                          if (row.coupon.couponCode.isNotEmpty)
                            Text('الكود: ${row.coupon.couponCode}',
                                style: const TextStyle(
                                    fontSize: 10,
                                    color: AppColors.primary,
                                    fontWeight: FontWeight.w800)),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 10),
          ],
          _exclusionsPanel(suggestion),
          SwitchListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            value: _isUrgent,
            onChanged: (v) => setState(() {
              _isUrgent = v;
              if (v) _sym = DivisionSymbol.urgent;
            }),
            title: const Text('⚡ أولوية عاجلة للرفع (عواجل)',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
          ),
          DropdownButtonFormField<DivisionSymbol>(
            value: _sym,
            decoration: const InputDecoration(labelText: 'رمز القسم'),
            items: DivisionSymbol.values
                .map((d) => DropdownMenuItem(value: d, child: Text(d.labelAr)))
                .toList(),
            onChanged: (v) => setState(() => _sym = v ?? _sym),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _custCtrl,
            decoration: const InputDecoration(labelText: 'اسم العميل / العملاء'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _divAccCtrl,
                  decoration: const InputDecoration(
                      labelText: '👑 حساب التقسيم (حساب الكوبون)'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _upAccCtrl,
                  decoration: const InputDecoration(
                      labelText: '💳 حساب الرفع الفعلي (اختياري هنا)'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _couponLabelCtrl,
                  decoration: const InputDecoration(labelText: '🪙 نسبة الكوبون'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _couponCodeCtrl,
                  textDirection: TextDirection.ltr,
                  decoration:
                      const InputDecoration(labelText: 'كود الكوبون للنسخ'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              if (_couponCodeCtrl.text.trim().isNotEmpty)
                IconButton(
                  tooltip: 'نسخ الكود',
                  icon: const Icon(Icons.copy, size: 18),
                  onPressed: () => widget.onCopy(
                      _couponCodeCtrl.text.trim(), 'تم نسخ كود الكوبون'),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _piecesCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: '🔢 قطع القسم'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _totalPiecesCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: '🔢 إجمالي الطلب'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _afterCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: '💰 بعد الكوبون (ر.س)'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _cartCtrl,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                      labelText: '🔗 رابط سلة/مشاركة شي إن'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              if (_cartCtrl.text.trim().isNotEmpty)
                IconButton(
                  tooltip: 'فتح في تطبيق شي إن 📱',
                  icon: const Icon(Icons.open_in_new, color: AppColors.primary),
                  onPressed: () => widget.onOpenUrl(_cartCtrl.text),
                ),
            ],
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () async {
              final img = await widget.pickImage();
              if (img.isNotEmpty) setState(() => _backupUrl = img);
            },
            icon: const Icon(Icons.visibility_outlined, size: 16),
            label: Text(_backupUrl.isEmpty
                ? '👁️‍🗨️ إرفاق لقطة السلة الاحتياطية'
                : 'تم إرفاق لقطة السلة ✓'),
          ),
          const SizedBox(height: 12),
          const Text('معاينة قالب الواتساب الحي:',
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900)),
          const SizedBox(height: 4),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: T.soft,
              borderRadius: BorderRadius.circular(10),
            ),
            child: SelectableText(
              ManagerOpsParser.buildDivisionWhatsAppText(previewShip),
              style: const TextStyle(fontSize: 11),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final ex = widget.existing;
      final beforeSar = _linked.fold<double>(0, (s, i) => s + i.lineTotalSar);
      final afterVal = double.tryParse(_afterCtrl.text.trim()) ?? 0;
      final savVal = (beforeSar > afterVal && afterVal > 0)
          ? beforeSar - afterVal
          : 0.0;
      final refs = _linked
          .map((e) => widget.shortCodeOf(e.orderNo))
          .where((e) => e.isNotEmpty)
          .toSet()
          .toList();

      await widget.ops.saveShipment(
        SheinShipment(
          id: ex?.id ?? '',
          divisionType: _sym,
          customerLabel: _custCtrl.text.trim().isEmpty
              ? 'بدون اسم'
              : _custCtrl.text.trim(),
          sectionPieces: int.tryParse(_piecesCtrl.text.trim()) ??
              (_linked.isEmpty
                  ? 1
                  : _linked.fold<int>(0, (s, i) => s + i.qty)),
          orderTotalPieces: int.tryParse(_totalPiecesCtrl.text.trim()) ?? 1,
          couponId: _couponId,
          couponCode: _couponCodeCtrl.text.trim().toUpperCase(),
          couponLabel: _couponLabelCtrl.text.trim(),
          afterCouponSar: afterVal,
          beforeDiscountSar: beforeSar,
          couponSavingsSar: savVal,
          collectedSar: ex?.collectedSar ?? beforeSar,
          accountCode: _upAccCtrl.text.trim().isNotEmpty
              ? _upAccCtrl.text.trim()
              : _divAccCtrl.text.trim(),
          divisionAccountCode: _divAccCtrl.text.trim(),
          uploadAccountCode: _upAccCtrl.text.trim(),
          yemenOrderRefs: refs,
          cartUrl: _cartCtrl.text.trim(),
          backupScreenshotUrl: _backupUrl,
          invoiceImageUrl: ex?.invoiceImageUrl ?? '',
          trackingImageUrl: ex?.trackingImageUrl ?? '',
          sheinOrderNo: ex?.sheinOrderNo ?? '',
          trackingNo: ex?.trackingNo ?? '',
          statusStage: ex?.statusStage ?? 'division_prep',
          milestone: ex?.milestone ?? ShippingMilestone.preparing,
          linkedItems: _linked,
          isUrgentPriority: _isUrgent,
          isUrgentYemen: _isUrgent || (ex?.isUrgentYemen ?? false),
          note: _noteCtrl.text.trim(),
          createdAt: ex?.createdAt ?? DateTime.now(),
          updatedAt: DateTime.now(),
          createdBy: ex?.createdBy ?? '',
        ),
      );
      if (mounted) Navigator.of(context).pop();
      Get.snackbar('تم الحفظ ✓', 'تم حفظ القسم في قائمة التقسيم والرفع');
    } catch (e) {
      Get.snackbar('تعذر الحفظ', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// مساحة تأكيد الشراء والفاتورة الكاملة (المفرد أو الضم المتعدد + OCR + بطاقة البنك)
// ═══════════════════════════════════════════════════════════════════════════
class _OrderedWorkspacePage extends StatefulWidget {
  final ManagerOpsService ops;
  final List<ManagerCard> cards;
  final SheinShipment? shipment;
  final List<SheinShipment>? batchSections;
  final Future<(String, String)> Function() pickImageAndOcr;

  const _OrderedWorkspacePage({
    required this.ops,
    required this.cards,
    this.shipment,
    this.batchSections,
    required this.pickImageAndOcr,
  });

  @override
  State<_OrderedWorkspacePage> createState() => _OrderedWorkspacePageState();
}

class _OrderedWorkspacePageState extends State<_OrderedWorkspacePage> {
  late TextEditingController _pasteCtrl;
  late TextEditingController _gshCtrl;
  late TextEditingController _upAccCtrl;
  late TextEditingController _custCtrl;
  late TextEditingController _piecesCtrl;
  late TextEditingController _beforeCtrl;
  late TextEditingController _savingsCtrl;
  late TextEditingController _paidCtrl;
  late TextEditingController _dateCtrl;
  late TextEditingController _commCtrl;
  late TextEditingController _trackCtrl;
  late TextEditingController _usdCtrl;
  late TextEditingController _revCtrl;

  String _invoiceUrl = '';
  String _selectedCardId = '';
  bool _logToLedger = true;
  bool _saving = false;

  bool get isBatch =>
      widget.batchSections != null && widget.batchSections!.isNotEmpty;

  @override
  void initState() {
    super.initState();
    final s = widget.shipment;
    final batch = widget.batchSections ?? const <SheinShipment>[];

    final initPieces = isBatch
        ? batch.fold<int>(0, (sum, e) => sum + e.sectionPieces)
        : (s?.sectionPieces ?? 1);
    final initCust = isBatch
        ? batch.map((e) => e.customerLabel).toSet().join(' + ')
        : (s?.customerLabel ?? '');
    final initUpAcc = isBatch
        ? batch.first.effectiveUploadAccount
        : (s?.effectiveUploadAccount ?? '');
    final initRev = isBatch
        ? batch.fold<double>(0, (sum, e) => sum + e.effectiveRevenueSar)
        : (s?.effectiveRevenueSar ?? 0);
    final initBefore = isBatch
        ? batch.fold<double>(0, (sum, e) => sum + e.beforeDiscountSar)
        : (s?.beforeDiscountSar ?? 0);
    final initPaid = isBatch
        ? batch.fold<double>(0, (sum, e) => sum + e.afterCouponSar)
        : ((s?.paidSar ?? 0) > 0 ? s!.paidSar : (s?.afterCouponSar ?? 0));

    _pasteCtrl = TextEditingController();
    _gshCtrl = TextEditingController(text: s?.sheinOrderNo ?? '');
    _upAccCtrl = TextEditingController(text: initUpAcc);
    _custCtrl = TextEditingController(text: initCust);
    _piecesCtrl = TextEditingController(text: '$initPieces');
    _beforeCtrl = TextEditingController(
        text: initBefore > 0 ? initBefore.toStringAsFixed(2) : '');
    _savingsCtrl = TextEditingController(
        text: (s?.couponSavingsSar ?? 0) > 0
            ? s!.couponSavingsSar.toStringAsFixed(2)
            : '');
    _paidCtrl = TextEditingController(
        text: initPaid > 0 ? initPaid.toStringAsFixed(2) : '');
    _dateCtrl = TextEditingController(text: s?.shipmentDateLabel ?? '');
    _commCtrl = TextEditingController(
        text: (s?.bankCommission ?? 0) > 0
            ? s!.bankCommission.toStringAsFixed(2)
            : '');
    _trackCtrl = TextEditingController(text: s?.trackingNo ?? '');
    _usdCtrl = TextEditingController(
        text: (s?.cardChargedUsd ?? 0) > 0
            ? s!.cardChargedUsd.toStringAsFixed(2)
            : '');
    _revCtrl = TextEditingController(
        text: initRev > 0 ? initRev.toStringAsFixed(2) : '');
    _invoiceUrl = s?.invoiceImageUrl ?? '';
    _selectedCardId = (s?.cardId ?? '').isNotEmpty
        ? s!.cardId
        : (widget.cards.isNotEmpty ? widget.cards.first.id : '');
  }

  @override
  void dispose() {
    for (final c in [
      _pasteCtrl,
      _gshCtrl,
      _upAccCtrl,
      _custCtrl,
      _piecesCtrl,
      _beforeCtrl,
      _savingsCtrl,
      _paidCtrl,
      _dateCtrl,
      _commCtrl,
      _trackCtrl,
      _usdCtrl,
      _revCtrl,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  void _applyInvoiceOcr(String raw) {
    final inv = ManagerOpsParser.parseSheinInvoice(raw);
    if (inv.sheinOrderNo.isNotEmpty) _gshCtrl.text = inv.sheinOrderNo;
    if (inv.beforeDiscountSar > 0) {
      _beforeCtrl.text = inv.beforeDiscountSar.toStringAsFixed(2);
    }
    if (inv.savingsSar > 0) {
      _savingsCtrl.text = inv.savingsSar.toStringAsFixed(2);
    }
    if (inv.paidSar > 0) _paidCtrl.text = inv.paidSar.toStringAsFixed(2);
    if (inv.paidUsd > 0) _usdCtrl.text = inv.paidUsd.toStringAsFixed(2);
    if (inv.bankCommission > 0) {
      _commCtrl.text = inv.bankCommission.toStringAsFixed(2);
    }
    if (inv.itemsCount > 0) _piecesCtrl.text = '${inv.itemsCount}';
    if (inv.dateLabel.isNotEmpty) _dateCtrl.text = inv.dateLabel;
    if (inv.cardLast4.isNotEmpty) {
      final hit = widget.cards
          .where((c) => c.last4.trim() == inv.cardLast4)
          .firstOrNull;
      if (hit != null) _selectedCardId = hit.id;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(isBatch
            ? 'ضم ${widget.batchSections!.length} أقسام في شحنة 🟢'
            : 'توثيق وفاتورة تم الطلب 🟢'),
        actions: [
          FilledButton.icon(
            onPressed: _saving ? null : _save,
            icon: const Icon(Icons.save_outlined, size: 17),
            label: Text(_saving ? 'جاري الحفظ...' : 'حفظ الطلب'),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          TextField(
            controller: _pasteCtrl,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: '📋 لصق نص الفاتورة أو قالب واتساب للتحليل الفوري',
            ),
            onChanged: (v) => setState(() => _applyInvoiceOcr(v)),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () async {
              final (img, ocr) = await widget.pickImageAndOcr();
              if (img.isNotEmpty) {
                setState(() {
                  _invoiceUrl = img;
                  if (ocr.isNotEmpty) {
                    _pasteCtrl.text = ocr;
                    _applyInvoiceOcr(ocr);
                  }
                });
              }
            },
            icon: const Icon(Icons.document_scanner_outlined, size: 17),
            label: Text(_invoiceUrl.isEmpty
                ? '📸 إرفاق صورة الفاتورة + قراءة الأرقام OCR'
                : 'تم إرفاق الفاتورة ومسحها ✓'),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _gshCtrl,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                      labelText: '🟢 رقم الطلبية (GSH...)'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _upAccCtrl,
                  decoration: const InputDecoration(
                      labelText: '💳 حساب الرفع (الدفع)'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _custCtrl,
                  decoration: const InputDecoration(labelText: 'العميل / المجمع'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _piecesCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: '🔢 القطع'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _beforeCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: 'قبل الخصم (ر.س)'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _savingsCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: 'توفير الكوبون (ر.س)'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _paidCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: 'المدفوع (ر.س)'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _dateCtrl,
                  decoration:
                      const InputDecoration(labelText: '📆 تاريخ الشراء'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _trackCtrl,
                  textDirection: TextDirection.ltr,
                  decoration:
                      const InputDecoration(labelText: '🟡 رقم التتبع (إن توفر)'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (widget.cards.isNotEmpty)
            DropdownButtonFormField<String>(
              value: widget.cards.any((c) => c.id == _selectedCardId)
                  ? _selectedCardId
                  : widget.cards.first.id,
              decoration: const InputDecoration(labelText: 'بطاقة الدفع'),
              items: widget.cards
                  .map((c) => DropdownMenuItem(
                        value: c.id,
                        child: Text(c.displayTitle,
                            style: const TextStyle(fontSize: 12)),
                      ))
                  .toList(),
              onChanged: (v) {
                if (v != null) setState(() => _selectedCardId = v);
              },
            ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _usdCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: const InputDecoration(
                      labelText: 'خصم البطاقة (USD من SMS)'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _commCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: '💱 عمولة البنك'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _revCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration:
                      const InputDecoration(labelText: 'المحصّل (ر.س)'),
                ),
              ),
            ],
          ),
          if ((widget.shipment?.cardChargedUsd ?? 0) == 0)
            CheckboxListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              value: _logToLedger,
              onChanged: (v) => setState(() => _logToLedger = v ?? false),
              title: const Text(
                'تسجيل خصم الدولار في دفتر البطاقة تلقائياً',
                style: TextStyle(fontSize: 11.5),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final usd =
          double.tryParse(_usdCtrl.text.replaceAll(',', '.').trim()) ?? 0;
      final comm =
          double.tryParse(_commCtrl.text.replaceAll(',', '.').trim()) ?? 0;
      final rev =
          double.tryParse(_revCtrl.text.replaceAll(',', '.').trim()) ?? 0;
      final before =
          double.tryParse(_beforeCtrl.text.replaceAll(',', '.').trim()) ?? 0;
      final sav =
          double.tryParse(_savingsCtrl.text.replaceAll(',', '.').trim()) ?? 0;
      final paid =
          double.tryParse(_paidCtrl.text.replaceAll(',', '.').trim()) ?? 0;

      String sid;
      if (isBatch) {
        sid = await widget.ops.mergeDivisionsToOrdered(
          sections: widget.batchSections!,
          sheinOrderNo: _gshCtrl.text.trim(),
          uploadAccountCode: _upAccCtrl.text.trim(),
          beforeDiscountSar: before,
          couponSavingsSar: sav,
          paidSar: paid,
          collectedSar: rev,
          cardId: _selectedCardId,
          cardChargedUsd: usd,
          bankCommission: comm,
          trackingNo: _trackCtrl.text.trim(),
          invoiceImageUrl: _invoiceUrl,
          shipmentDateLabel: _dateCtrl.text.trim(),
        );
      } else {
        final s = widget.shipment;
        final upAcc = _upAccCtrl.text.trim();
        final updated = SheinShipment(
          id: s?.id ?? '',
          divisionType: s?.divisionType ?? DivisionSymbol.full,
          customerLabel: _custCtrl.text.trim().isEmpty
              ? _gshCtrl.text.trim()
              : _custCtrl.text.trim(),
          sectionPieces: int.tryParse(_piecesCtrl.text.trim()) ?? 1,
          orderTotalPieces: s?.orderTotalPieces ??
              (int.tryParse(_piecesCtrl.text.trim()) ?? 1),
          repeatCount: s?.repeatCount ?? 0,
          couponId: s?.couponId ?? '',
          couponCode: s?.couponCode ?? '',
          couponLabel: s?.couponLabel ?? '',
          afterCouponSar: paid > 0 ? paid : (s?.afterCouponSar ?? 0),
          beforeDiscountSar: before > 0 ? before : (s?.beforeDiscountSar ?? 0),
          couponSavingsSar: sav > 0 ? sav : (s?.couponSavingsSar ?? 0),
          paidSar: paid,
          collectedSar: rev,
          accountCode: upAcc.isNotEmpty
              ? upAcc
              : (s?.accountCode ?? ''),
          divisionAccountCode: s?.effectiveDivisionAccount ?? '',
          uploadAccountCode: upAcc,
          yemenOrderRefs: s?.yemenOrderRefs ?? const [],
          cartUrl: s?.cartUrl ?? '',
          backupScreenshotUrl: s?.backupScreenshotUrl ?? '',
          invoiceImageUrl: _invoiceUrl,
          trackingImageUrl: s?.trackingImageUrl ?? '',
          sheinOrderNo: _gshCtrl.text.trim().toUpperCase(),
          trackingNo: _trackCtrl.text.trim(),
          bankCommission: comm,
          cardId: _selectedCardId,
          cardChargedUsd: usd,
          cardUnitRateYer: s?.cardUnitRateYer ?? 0,
          shippingCostYer: s?.shippingCostYer ?? 0,
          milestone: _trackCtrl.text.trim().isNotEmpty
              ? ShippingMilestone.chinaWarehouse
              : (s?.milestone ?? ShippingMilestone.preparing),
          shipmentDateLabel: _dateCtrl.text.trim(),
          trackingDateLabel: s?.trackingDateLabel ?? '',
          statusStage: _trackCtrl.text.trim().isNotEmpty
              ? 'tracking'
              : 'ordered',
          linkedItems: s?.linkedItems ?? const [],
          isUrgentYemen: s?.isUrgentYemen ?? false,
          isUrgentPriority: s?.isUrgentPriority ?? false,
          note: s?.note ?? '',
          createdAt: s?.createdAt ?? DateTime.now(),
          updatedAt: DateTime.now(),
          createdBy: s?.createdBy ?? '',
        );
        sid = await widget.ops.saveShipment(updated);
      }

      if (_logToLedger && usd > 0) {
        var cid = _selectedCardId;
        if (cid.isEmpty) {
          cid = await widget.ops
              .saveCard(label: 'ماستركارد الكريمي', last4: '4588');
        }
        await widget.ops.addCardTransaction(
          CardTransaction(
            id: '',
            cardId: cid,
            type: CardTxType.sheinPurchase,
            amountUsd: usd,
            bankCommission: comm,
            shipmentId: sid,
            sheinOrderNo: _gshCtrl.text.trim().toUpperCase(),
            accountCode: _upAccCtrl.text.trim(),
            proofImageUrl: _invoiceUrl,
            note: 'شراء شحنة ${_gshCtrl.text.trim()}',
            occurredAt: DateTime.now(),
            createdAt: DateTime.now(),
          ),
        );
      }
      if (mounted) Navigator.of(context).pop();
      Get.snackbar('تم الحفظ ✓', 'تم توثيق الشحنة في تم الطلب');
    } catch (e) {
      Get.snackbar('تعذر الحفظ', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }
}
