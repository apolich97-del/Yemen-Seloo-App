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
import '../../core/services/order_service.dart';
import '../../core/services/settings_service.dart';
import '../../core/theme/app_theme.dart';
import 'role_guard.dart';

/// غرفة عمليات المشتريات:
/// 1) كوبوناتي (الكوبنة ولقطات الحسابات)
/// 2) التقسيم والرفع (💢 🅰️ 🅱️ ©️ 🆎 🆑 🚫 ♻️ + لقطة 👁️‍🗨️ + ربط القطع)
/// 3) تم الطلب (🟢 GSH... + 👑 + فاتورة + خصم البطاقة وعمولة البنك 💱)
/// 4) متابعة الشحن والاستلام في السعودية (مع التحديث التلقائي للعميل حسب أبطأ قطعة)
class PurchasingOpsTab extends StatefulWidget {
  const PurchasingOpsTab({super.key});

  @override
  State<PurchasingOpsTab> createState() => _PurchasingOpsTabState();
}

class _PurchasingOpsTabState extends State<PurchasingOpsTab>
    with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 4, vsync: this);
  late final ManagerOpsService _ops = Get.isRegistered<ManagerOpsService>()
      ? Get.find<ManagerOpsService>()
      : Get.put(ManagerOpsService(), permanent: true);

  @override
  void dispose() {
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
      imageQuality: 45,
      maxWidth: 960,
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
                child: _ShipImg(url: url, fit: BoxFit.contain),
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
    final isManager = auth.role == 'manager' || auth.isMainManager;

    return RoleGuard(
      allow: const ['manager', 'shipping', 'support'],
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
                    stream: isManager
                        ? _ops.watchCards()
                        : Stream.value(const <ManagerCard>[]),
                    builder: (context, cardSnap) {
                      final cards = cardSnap.data ?? const <ManagerCard>[];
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
                                Tab(text: '🎟️ كوبوناتي (${coupons.where((c) => c.active).length})'),
                                Tab(
                                  text:
                                      '✂️ التقسيم (${shipments.where((s) => s.statusStage == 'division_prep').length})',
                                ),
                                Tab(
                                  text:
                                      '🟦 تم الطلب (${shipments.where((s) => s.statusStage == 'ordered').length})',
                                ),
                                Tab(
                                  text:
                                      '🚚 المتابعة 🇸🇦 (${shipments.where((s) => s.statusStage == 'tracking' || s.statusStage == 'saudi_received').length})',
                                ),
                              ],
                            ),
                          ),
                          Expanded(
                            child: TabBarView(
                              controller: _tabs,
                              children: [
                                _couponsView(context, coupons),
                                _divisionView(
                                  context,
                                  orders: orders,
                                  shipments: shipments,
                                  coupons: coupons,
                                  cards: cards,
                                ),
                                _orderedView(
                                  context,
                                  shipments: shipments,
                                  cards: cards,
                                  isManager: isManager,
                                ),
                                _trackingView(context, shipments: shipments),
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

  // ════════════════ 1) كوبوناتي ════════════════

  Widget _couponsView(BuildContext context, List<SheinCouponEntry> coupons) {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        FilledButton.icon(
          onPressed: () => _openCouponDialog(context),
          icon: const Icon(Icons.add_photo_alternate_outlined, size: 18),
          label: const Text('إضافة كوبون + لقطة شاشة الحساب'),
        ),
        const SizedBox(height: 12),
        if (coupons.isEmpty)
          _emptyBox(
            Icons.confirmation_number_outlined,
            'لا توجد كوبونات مضافة بعد',
            'أضف الكوبونات المتوفرة لكل حساب (مثل Y.5 | A157 — 60%) ليستخدمها موظف التقسيم مباشرة.',
          )
        else
          ...coupons.map((c) => Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (c.screenshotUrl.isNotEmpty)
                        InkWell(
                          onTap: () => _zoomImage(
                              context, c.screenshotUrl, 'كوبون ${c.accountCode}'),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: SizedBox(
                              width: 70,
                              height: 70,
                              child: _ShipImg(url: c.screenshotUrl),
                            ),
                          ),
                        )
                      else
                        Container(
                          width: 56,
                          height: 56,
                          decoration: BoxDecoration(
                            color: T.primary.withOpacity(.12),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Icon(Icons.local_offer_outlined,
                              color: T.primary),
                        ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text('👑 ${c.accountCode}',
                                    style: TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w900,
                                        color: T.text)),
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 7, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: AppColors.success.withOpacity(.14),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text('🪙 ${c.discountLabel}',
                                      style: const TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w800,
                                          color: AppColors.success)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${c.minSpendSar > 0 ? 'حد أدنى: ${c.minSpendSar.toStringAsFixed(0)} ر.س · ' : ''}'
                              '${c.note.isEmpty ? 'جاهز للاستخدام' : c.note}',
                              style: TextStyle(fontSize: 11, color: T.muted),
                            ),
                          ],
                        ),
                      ),
                      Column(
                        children: [
                          Switch(
                            value: c.active,
                            onChanged: (v) => _ops.toggleCouponActive(c.id, v),
                          ),
                          IconButton(
                            icon: Icon(Icons.delete_outline,
                                size: 18, color: AppColors.danger),
                            onPressed: () => _ops.deleteCoupon(c.id),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              )),
      ],
    );
  }

  Future<void> _openCouponDialog(BuildContext context) async {
    final accCtrl = TextEditingController();
    final discCtrl = TextEditingController(text: '60%');
    final minCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    String shot = '';

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('إضافة كوبون حساب (كوبوناتي)'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: accCtrl,
                  decoration: const InputDecoration(
                      labelText: 'حساب الرفع (مثال: Y.5 | A157)'),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: discCtrl,
                        decoration: const InputDecoration(
                            labelText: 'نسبة الكوبون 🪙 (مثال: 60%)'),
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
                  ],
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: noteCtrl,
                  decoration: const InputDecoration(labelText: 'ملاحظة'),
                ),
                const SizedBox(height: 10),
                OutlinedButton.icon(
                  onPressed: () async {
                    final img = await _pickCompressedImage();
                    if (img.isNotEmpty) setS(() => shot = img);
                  },
                  icon: const Icon(Icons.image_outlined, size: 16),
                  label: Text(shot.isEmpty
                      ? 'إرفاق لقطة شاشة الكوبون'
                      : 'تم إرفاق لقطة الكوبون ✓'),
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
                if (accCtrl.text.trim().isEmpty) {
                  Get.snackbar('تنبيه', 'أدخل اسم/رقم الحساب');
                  return;
                }
                await _ops.saveCoupon(
                  SheinCouponEntry(
                    id: '',
                    accountCode: accCtrl.text.trim(),
                    discountLabel: discCtrl.text.trim(),
                    minSpendSar: double.tryParse(minCtrl.text.trim()) ?? 0,
                    note: noteCtrl.text.trim(),
                    screenshotUrl: shot,
                    createdAt: DateTime.now(),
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

  // ════════════════ 2) التقسيم والرفع ════════════════

  Widget _divisionView(
    BuildContext context, {
    required List<Order> orders,
    required List<SheinShipment> shipments,
    required List<SheinCouponEntry> coupons,
    required List<ManagerCard> cards,
  }) {
    final activeOrders = orders
        .where((o) =>
            o.status == OrderStatus.verifying ||
            o.status == OrderStatus.processing)
        .toList();

    final divShipments =
        shipments.where((s) => s.statusStage == 'division_prep').toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        FilledButton.icon(
          onPressed: () => _openDivisionDialog(
            context,
            orders: orders,
            shipments: shipments,
            coupons: coupons,
          ),
          icon: const Icon(Icons.call_split, size: 18),
          label: const Text('إنشاء قسم / لصق قالب التجهيز (💢 🅰️ 🅱️ 👁️‍🗨️)'),
        ),
        const SizedBox(height: 12),
        if (activeOrders.isNotEmpty) ...[
          Text('الطلبات النشطة ومؤشر اكتمال التقسيم:',
              style: TextStyle(
                  fontSize: 12, fontWeight: FontWeight.w900, color: T.primary)),
          const SizedBox(height: 6),
          SizedBox(
            height: 108,
            child: ListView.builder(
              scrollDirection: Axis.horizontal,
              itemCount: activeOrders.length,
              itemBuilder: (_, i) {
                final o = activeOrders[i];
                int coveredPieces = 0;
                for (final s in shipments) {
                  for (final it in s.linkedItems) {
                    if (it.orderId == o.id) coveredPieces += it.qty;
                  }
                }
                final total = o.totalPieces;
                final done = coveredPieces >= total && total > 0;
                return Container(
                  width: 215,
                  margin: const EdgeInsets.only(left: 8),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: T.card,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                        color: done
                            ? AppColors.success.withOpacity(.5)
                            : T.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(o.address.receiverName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w900,
                                    color: T.text)),
                          ),
                          Text('$coveredPieces/$total',
                              style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w900,
                                  color: done
                                      ? AppColors.success
                                      : const Color(0xFFB26A00))),
                        ],
                      ),
                      Text('${o.orderNo} · ${o.items.length} سطر',
                          style: TextStyle(fontSize: 10, color: T.muted)),
                      const Spacer(),
                      SizedBox(
                        width: double.infinity,
                        height: 30,
                        child: OutlinedButton(
                          onPressed: () => _openDivisionDialog(
                            context,
                            orders: orders,
                            shipments: shipments,
                            coupons: coupons,
                            preselectedOrder: o,
                          ),
                          child: const Text('تقسيم هذا الطلب',
                              style: TextStyle(fontSize: 10.5)),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 14),
        ],
        if (divShipments.isEmpty)
          _emptyBox(
            Icons.content_cut_outlined,
            'لا توجد أقسام قيد التجهيز حالياً',
            'قسّم أي طلب من الشريط أعلاه أو الصق قالب التجهيز الجاهز من واتساب مع لقطة السلة البديلة 👁️‍🗨️.',
          )
        else
          ...divShipments.map((s) => _divisionCard(
                context,
                s,
                orders: orders,
                shipments: shipments,
                coupons: coupons,
                cards: cards,
              )),
      ],
    );
  }

  Widget _divisionCard(
    BuildContext context,
    SheinShipment s, {
    required List<Order> orders,
    required List<SheinShipment> shipments,
    required List<SheinCouponEntry> coupons,
    required List<ManagerCard> cards,
  }) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text('${s.divisionType.emoji} ${s.customerLabel}',
                    style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w900,
                        color: T.text)),
                const Spacer(),
                if (s.afterCouponSar > 0)
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.success.withOpacity(.14),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text('💰 ${s.afterCouponSar.toStringAsFixed(2)} ر.س',
                        style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w900,
                            color: AppColors.success)),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                _chip('🔢 القسم: ${s.sectionPieces} / الكل: ${s.orderTotalPieces}'),
                if (s.couponLabel.isNotEmpty) _chip('🪙 ${s.couponLabel}'),
                if (s.repeatCount > 0) _chip('🔂 مكرر: ${s.repeatCount}'),
                if (s.accountCode.isNotEmpty) _chip('👑 ${s.accountCode}'),
              ],
            ),
            if (s.linkedItems.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'القطع المرتبطة: ${s.linkedItems.map((e) => '${e.orderNo} (${e.title})').join('، ')}',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 10.5, color: T.muted),
              ),
            ],
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                FilledButton.icon(
                  onPressed: () => _openMarkOrderedDialog(
                    context,
                    shipment: s,
                    cards: cards,
                  ),
                  icon: const Icon(Icons.check_circle_outline, size: 15),
                  label: const Text('تم الطلب 🟢', style: TextStyle(fontSize: 11)),
                ),
                OutlinedButton.icon(
                  onPressed: () => _copy(
                    ManagerOpsParser.buildDivisionWhatsAppText(s),
                    'نسخ قالب التجهيز',
                  ),
                  icon: const Icon(Icons.copy, size: 14),
                  label: const Text('نسخ القالب', style: TextStyle(fontSize: 11)),
                ),
                if (s.backupScreenshotUrl.isNotEmpty)
                  OutlinedButton.icon(
                    onPressed: () => _zoomImage(context,
                        s.backupScreenshotUrl, '👁️‍🗨️ لقطة السلة · ${s.customerLabel}'),
                    icon: const Icon(Icons.visibility_outlined, size: 14),
                    label: const Text('لقطة 👁️‍🗨️', style: TextStyle(fontSize: 11)),
                  ),
                if (s.cartUrl.isNotEmpty)
                  OutlinedButton.icon(
                    onPressed: () async {
                      final u = Uri.tryParse(s.cartUrl);
                      if (u != null) {
                        await launchUrl(u,
                            mode: LaunchMode.externalApplication);
                      }
                    },
                    icon: const Icon(Icons.open_in_new, size: 14),
                    label: const Text('فتح السلة', style: TextStyle(fontSize: 11)),
                  ),
                IconButton(
                  tooltip: 'تعديل',
                  icon: const Icon(Icons.edit_outlined, size: 18),
                  onPressed: () => _openDivisionDialog(
                    context,
                    orders: orders,
                    shipments: shipments,
                    coupons: coupons,
                    existing: s,
                  ),
                ),
                IconButton(
                  tooltip: 'حذف',
                  icon: Icon(Icons.delete_outline,
                      size: 18, color: AppColors.danger),
                  onPressed: () => _ops.deleteShipment(s.id),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openDivisionDialog(
    BuildContext context, {
    required List<Order> orders,
    required List<SheinShipment> shipments,
    required List<SheinCouponEntry> coupons,
    Order? preselectedOrder,
    SheinShipment? existing,
  }) async {
    DivisionSymbol div = existing?.divisionType ?? DivisionSymbol.partA;
    final pasteCtrl = TextEditingController();
    final custCtrl = TextEditingController(
        text: existing?.customerLabel ??
            (preselectedOrder?.address.receiverName ?? ''));
    final secPiecesCtrl = TextEditingController(
        text: '${existing?.sectionPieces ?? 1}');
    final totalPiecesCtrl = TextEditingController(
        text: '${existing?.orderTotalPieces ?? (preselectedOrder?.totalPieces ?? 1)}');
    final repeatCtrl =
        TextEditingController(text: '${existing?.repeatCount ?? 0}');
    final couponCtrl =
        TextEditingController(text: existing?.couponLabel ?? '');
    final priceCtrl = TextEditingController(
        text: (existing != null && existing.afterCouponSar > 0)
            ? existing.afterCouponSar.toStringAsFixed(2)
            : '');
    final accCtrl = TextEditingController(text: existing?.accountCode ?? '');
    final urlCtrl = TextEditingController(text: existing?.cartUrl ?? '');
    final noteCtrl = TextEditingController(text: existing?.note ?? '');
    String shotUrl = existing?.backupScreenshotUrl ?? '';

    Order? selectedOrder = preselectedOrder;
    final selectedKeys = <String>{
      for (final l in existing?.linkedItems ?? const <ShipmentItemLink>[])
        '${l.orderId}::${l.itemIndex}'
    };

    // القطع المغطاة مسبقاً في شحنات أخرى (لتنبيه الموظف)
    final alreadyCoveredKeys = <String>{};
    for (final s in shipments) {
      if (existing != null && s.id == existing.id) continue;
      for (final l in s.linkedItems) {
        alreadyCoveredKeys.add('${l.orderId}::${l.itemIndex}');
      }
    }

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          void parsePaste() {
            final p = ManagerOpsParser.parseWhatsAppTemplate(pasteCtrl.text);
            setS(() {
              div = p.divisionType;
              if (p.customerLabel.isNotEmpty) custCtrl.text = p.customerLabel;
              secPiecesCtrl.text = '${p.sectionPieces}';
              totalPiecesCtrl.text = '${p.orderTotalPieces}';
              repeatCtrl.text = '${p.repeatCount}';
              if (p.couponLabel.isNotEmpty) couponCtrl.text = p.couponLabel;
              if (p.afterCouponSar > 0) {
                priceCtrl.text = p.afterCouponSar.toStringAsFixed(2);
              }
              if (p.accountCode.isNotEmpty) accCtrl.text = p.accountCode;
              if (p.cartUrl.isNotEmpty) urlCtrl.text = p.cartUrl;
            });
          }

          return AlertDialog(
            title: Text(existing == null ? 'قسم جديد للتجهيز' : 'تعديل القسم',
                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
            content: SizedBox(
              width: MediaQuery.of(ctx).size.width * 0.94,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      controller: pasteCtrl,
                      maxLines: 2,
                      decoration: InputDecoration(
                        labelText: 'لصق قالب التجهيز من واتساب (اختياري)',
                        suffixIcon: IconButton(
                          icon: const Icon(Icons.auto_fix_high),
                          onPressed: parsePaste,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<Order?>(
                      value: selectedOrder,
                      isExpanded: true,
                      decoration: const InputDecoration(
                          labelText: 'ربط بطلب عميل (لاختيار القطع وتتبع أبطأ قطعة)'),
                      items: [
                        const DropdownMenuItem<Order?>(
                            value: null,
                            child: Text('بدون ربط بطلب حالياً',
                                style: TextStyle(fontSize: 12))),
                        ...orders.take(80).map((o) => DropdownMenuItem<Order?>(
                              value: o,
                              child: Text(
                                '${o.orderNo} — ${o.address.receiverName} (${o.totalPieces} ق)',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 11.5),
                              ),
                            )),
                      ],
                      onChanged: (o) {
                        setS(() {
                          selectedOrder = o;
                          if (o != null) {
                            if (custCtrl.text.trim().isEmpty) {
                              custCtrl.text = o.address.receiverName;
                            }
                            totalPiecesCtrl.text = '${o.totalPieces}';
                          }
                        });
                      },
                    ),
                    if (selectedOrder != null) ...[
                      const SizedBox(height: 6),
                      Text('اختر القطع التي تدخل في هذا القسم:',
                          style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: T.primary)),
                      ...List.generate(selectedOrder!.items.length, (idx) {
                        final it = selectedOrder!.items[idx];
                        final key = '${selectedOrder!.id}::$idx';
                        final checked = selectedKeys.contains(key);
                        final coveredElsewhere = alreadyCoveredKeys.contains(key);
                        final skuShort = it.sku.trim().length >= 4 &&
                                !it.sku.contains('|')
                            ? ' · SKU ••${it.sku.trim().substring(it.sku.trim().length - 4)}'
                            : '';
                        return CheckboxListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          value: checked,
                          onChanged: (v) {
                            setS(() {
                              if (v == true) {
                                selectedKeys.add(key);
                              } else {
                                selectedKeys.remove(key);
                              }
                              int cnt = 0;
                              for (int j = 0;
                                  j < selectedOrder!.items.length;
                                  j++) {
                                if (selectedKeys
                                    .contains('${selectedOrder!.id}::$j')) {
                                  cnt += selectedOrder!.items[j].qty;
                                }
                              }
                              if (cnt > 0) secPiecesCtrl.text = '$cnt';
                            });
                          },
                          title: Text(it.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 11.5)),
                          subtitle: Text(
                            '×${it.qty} · ${it.unitPriceSar.toStringAsFixed(2)} ر.س$skuShort'
                            '${coveredElsewhere ? ' · (مغطّى بقسم آخر)' : ''}',
                            style: TextStyle(
                                fontSize: 10,
                                color: coveredElsewhere
                                    ? const Color(0xFFB26A00)
                                    : T.muted),
                          ),
                        );
                      }),
                    ],
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: DivisionSymbol.values
                          .map((d) => ChoiceChip(
                                selected: div == d,
                                label: Text(d.labelAr,
                                    style: const TextStyle(fontSize: 11)),
                                onSelected: (_) => setS(() => div = d),
                              ))
                          .toList(),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: custCtrl,
                      decoration: const InputDecoration(labelText: 'اسم العميل / المندوب'),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: secPiecesCtrl,
                            keyboardType: TextInputType.number,
                            decoration:
                                const InputDecoration(labelText: '🔢 قطع القسم'),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: TextField(
                            controller: totalPiecesCtrl,
                            keyboardType: TextInputType.number,
                            decoration:
                                const InputDecoration(labelText: '🔢 إجمالي الطلب'),
                          ),
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: TextField(
                            controller: repeatCtrl,
                            keyboardType: TextInputType.number,
                            decoration:
                                const InputDecoration(labelText: '🔂 مكرر'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (coupons.where((c) => c.active).isNotEmpty)
                      DropdownButtonFormField<String?>(
                        value: null,
                        isExpanded: true,
                        decoration: const InputDecoration(
                            labelText: 'اختيار سريع من كوبوناتي (اختياري)'),
                        items: coupons
                            .where((c) => c.active)
                            .map((c) => DropdownMenuItem<String?>(
                                  value: c.id,
                                  child: Text(
                                      '👑 ${c.accountCode} · 🪙 ${c.discountLabel}',
                                      style: const TextStyle(fontSize: 11.5)),
                                ))
                            .toList(),
                        onChanged: (cid) {
                          final found = coupons
                              .cast<SheinCouponEntry?>()
                              .firstWhere((c) => c?.id == cid, orElse: () => null);
                          if (found != null) {
                            setS(() {
                              accCtrl.text = found.accountCode;
                              couponCtrl.text = found.discountLabel;
                            });
                          }
                        },
                      ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: couponCtrl,
                            decoration:
                                const InputDecoration(labelText: '🪙 الكوبون (60%)'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: priceCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            decoration: const InputDecoration(
                                labelText: '💰 السعر بعد الكوبون (ر.س)'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: accCtrl,
                      decoration: const InputDecoration(
                          labelText: '👑 حساب الرفع (مثال: Y.5 | A157)'),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: urlCtrl,
                      decoration: const InputDecoration(
                          labelText: 'رابط السلة (onelink.shein.com)'),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: () async {
                        final img = await _pickCompressedImage();
                        if (img.isNotEmpty) setS(() => shotUrl = img);
                      },
                      icon: const Icon(Icons.visibility_outlined, size: 16),
                      label: Text(shotUrl.isEmpty
                          ? '👁️‍🗨️ رفع لقطة الشاشة البديلة للسلة'
                          : 'تم إرفاق لقطة السلة البديلة ✓'),
                    ),
                    const SizedBox(height: 6),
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
                  if (custCtrl.text.trim().isEmpty) {
                    Get.snackbar('تنبيه', 'أدخل اسم العميل');
                    return;
                  }
                  final links = <ShipmentItemLink>[];
                  for (final k in selectedKeys) {
                    final parts = k.split('::');
                    if (parts.length != 2) continue;
                    final oid = parts[0];
                    final idx = int.tryParse(parts[1]) ?? -1;
                    final ord = orders.cast<Order?>().firstWhere(
                          (o) => o?.id == oid,
                          orElse: () => null,
                        );
                    if (ord == null || idx < 0 || idx >= ord.items.length) {
                      continue;
                    }
                    final it = ord.items[idx];
                    links.add(ShipmentItemLink(
                      orderId: ord.id,
                      orderNo: ord.orderNo,
                      customerName: ord.address.receiverName,
                      itemIndex: idx,
                      title: it.title,
                      goodsId: it.goodsId,
                      sku: it.sku,
                      qty: it.qty,
                      unitPriceSar: it.unitPriceSar,
                    ));
                  }

                  final s = SheinShipment(
                    id: existing?.id ?? '',
                    divisionType: div,
                    customerLabel: custCtrl.text.trim(),
                    sectionPieces: int.tryParse(secPiecesCtrl.text) ?? 1,
                    orderTotalPieces: int.tryParse(totalPiecesCtrl.text) ?? 1,
                    repeatCount: int.tryParse(repeatCtrl.text) ?? 0,
                    couponLabel: couponCtrl.text.trim(),
                    afterCouponSar: double.tryParse(
                            priceCtrl.text.replaceAll(',', '.')) ??
                        0,
                    collectedSar: existing?.collectedSar ?? 0,
                    accountCode: accCtrl.text.trim(),
                    cartUrl: urlCtrl.text.trim(),
                    backupScreenshotUrl: shotUrl,
                    invoiceImageUrl: existing?.invoiceImageUrl ?? '',
                    trackingImageUrl: existing?.trackingImageUrl ?? '',
                    sheinOrderNo: existing?.sheinOrderNo ?? '',
                    trackingNo: existing?.trackingNo ?? '',
                    bankCommission: existing?.bankCommission ?? 0,
                    cardId: existing?.cardId ?? '',
                    cardChargedUsd: existing?.cardChargedUsd ?? 0,
                    cardUnitRateYer: existing?.cardUnitRateYer ?? 0,
                    shippingCostYer: existing?.shippingCostYer ?? 0,
                    milestone: existing?.milestone ?? ShippingMilestone.preparing,
                    shipmentDateLabel: existing?.shipmentDateLabel ?? '',
                    trackingDateLabel: existing?.trackingDateLabel ?? '',
                    statusStage: existing?.statusStage ?? 'division_prep',
                    linkedItems: links,
                    note: noteCtrl.text.trim(),
                    createdAt: existing?.createdAt ?? DateTime.now(),
                    updatedAt: DateTime.now(),
                  );
                  await _ops.saveShipment(s);
                  if (ctx.mounted) Navigator.pop(ctx);
                },
                child: const Text('حفظ القسم'),
              ),
            ],
          );
        },
      ),
    );
  }

  // ════════════════ 3) تم الطلب ════════════════

  Widget _orderedView(
    BuildContext context, {
    required List<SheinShipment> shipments,
    required List<ManagerCard> cards,
    required bool isManager,
  }) {
    final settings = Get.isRegistered<SettingsService>()
        ? Get.find<SettingsService>().settings.value
        : null;
    final usdToYer = settings?.usdRateSouth ?? 1570.0;
    final sarPerUsd = settings?.sarPerUsd ?? 3.75;
    final sarToYer = usdToYer / (sarPerUsd > 0 ? sarPerUsd : 3.75);

    final ordered =
        shipments.where((s) => s.statusStage == 'ordered').toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        FilledButton.icon(
          onPressed: () => _openMarkOrderedDialog(context, cards: cards),
          icon: const Icon(Icons.receipt_outlined, size: 18),
          label: const Text('تسجيل شحنة تم طلبها (🟢 GSH / OCR فاتورة)'),
        ),
        const SizedBox(height: 12),
        if (ordered.isEmpty)
          _emptyBox(
            Icons.inventory_outlined,
            'لا توجد شحنات في تبويب تم الطلب حالياً',
            'قم بترقية قسم من تبويب التقسيم أو سجّل فاتورة شي إن 🟢 هنا.',
          )
        else
          ...ordered.map((s) {
            final netProfit = s.netProfitYer(
              sarToYer: sarToYer,
              fallbackUsdToYer: usdToYer,
            );
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text(
                          '🟢 ${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo}',
                          style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w900,
                              color: T.text),
                        ),
                        const Spacer(),
                        Text(
                            '${s.divisionType.emoji} · ${s.sectionPieces} قطعة',
                            style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                color: T.primary)),
                      ],
                    ),
                    const SizedBox(height: 5),
                    Text(
                      'العميل: ${s.customerLabel}'
                      '${s.accountCode.isNotEmpty ? ' · ♕𐩢 ${s.accountCode}' : ''}'
                      '${s.shipmentDateLabel.isNotEmpty ? ' · 📆 ${s.shipmentDateLabel}' : ''}'
                      '${s.bankCommission > 0 ? ' · 💱 ${s.bankCommission.toStringAsFixed(2)}' : ''}',
                      style: TextStyle(fontSize: 11, color: T.muted),
                    ),
                    if (isManager && s.cardChargedUsd > 0)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          'خصم البطاقة: ${s.cardChargedUsd.toStringAsFixed(2)} USD'
                          '${s.effectiveRevenueSar > 0 ? ' · صافي الربح التقديري: ${netProfit.toStringAsFixed(0)} YER' : ''}',
                          style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: netProfit >= 0
                                  ? AppColors.success
                                  : AppColors.danger),
                        ),
                      ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        FilledButton.icon(
                          onPressed: () => _advanceShipmentMilestone(s,
                              ShippingMilestone.chinaWarehouse, 'tracking'),
                          icon: const Icon(Icons.flight_takeoff, size: 15),
                          label: const Text('تم الشحن 🇨🇳',
                              style: TextStyle(fontSize: 11)),
                        ),
                        OutlinedButton.icon(
                          onPressed: () => _copy(
                            ManagerOpsParser.buildOrderedWhatsAppText(s),
                            'نسخ قالب الشحنة 🟢',
                          ),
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
                        IconButton(
                          icon: const Icon(Icons.edit_outlined, size: 18),
                          onPressed: () => _openMarkOrderedDialog(
                            context,
                            shipment: s,
                            cards: cards,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          }),
      ],
    );
  }

  Future<void> _openMarkOrderedDialog(
    BuildContext context, {
    SheinShipment? shipment,
    required List<ManagerCard> cards,
  }) async {
    final custCtrl = TextEditingController(text: shipment?.customerLabel ?? '');
    final gshCtrl = TextEditingController(text: shipment?.sheinOrderNo ?? '');
    final trackCtrl = TextEditingController(text: shipment?.trackingNo ?? '');
    final piecesCtrl =
        TextEditingController(text: '${shipment?.sectionPieces ?? 1}');
    final dateCtrl =
        TextEditingController(text: shipment?.shipmentDateLabel ?? '');
    final accCtrl = TextEditingController(text: shipment?.accountCode ?? '');
    final commCtrl = TextEditingController(
        text: (shipment != null && shipment.bankCommission > 0)
            ? shipment.bankCommission.toStringAsFixed(2)
            : '');
    final chargedUsdCtrl = TextEditingController(
        text: (shipment != null && shipment.cardChargedUsd > 0)
            ? shipment.cardChargedUsd.toStringAsFixed(2)
            : '');
    final revenueSarCtrl = TextEditingController(
        text: (shipment != null && shipment.effectiveRevenueSar > 0)
            ? shipment.effectiveRevenueSar.toStringAsFixed(2)
            : '');
    final pasteCtrl = TextEditingController();
    String invoiceUrl = shipment?.invoiceImageUrl ?? '';
    String selectedCardId = shipment?.cardId.isNotEmpty == true
        ? shipment!.cardId
        : (cards.isNotEmpty ? cards.first.id : '');
    bool logToCardLedger = shipment?.cardChargedUsd == 0;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          void parseInput(String raw) {
            final inv = ManagerOpsParser.parseSheinInvoice(raw);
            final tpl = ManagerOpsParser.parseWhatsAppTemplate(raw);
            setS(() {
              if (inv.sheinOrderNo.isNotEmpty) {
                gshCtrl.text = inv.sheinOrderNo;
              } else if (tpl.sheinOrderNo.isNotEmpty) {
                gshCtrl.text = tpl.sheinOrderNo;
              }
              if (inv.dateLabel.isNotEmpty) {
                dateCtrl.text = inv.dateLabel;
              } else if (tpl.dateLabel.isNotEmpty) {
                dateCtrl.text = tpl.dateLabel;
              }
              if (tpl.trackingNo.isNotEmpty) trackCtrl.text = tpl.trackingNo;
              if (tpl.accountCode.isNotEmpty) accCtrl.text = tpl.accountCode;
              if (tpl.bankCommission > 0) {
                commCtrl.text = tpl.bankCommission.toStringAsFixed(2);
              }
              if (tpl.sectionPieces > 1) {
                piecesCtrl.text = '${tpl.sectionPieces}';
              }
            });
          }

          return AlertDialog(
            title: const Text('تسجيل بيانات الطلب في شي إن 🟢',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
            content: SizedBox(
              width: MediaQuery.of(ctx).size.width * 0.92,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    OutlinedButton.icon(
                      onPressed: () async {
                        final (img, txt) = await _pickImageAndOcr();
                        if (img.isNotEmpty) {
                          invoiceUrl = img;
                          if (txt.isNotEmpty) {
                            pasteCtrl.text = txt;
                            parseInput(txt);
                          } else {
                            setS(() {});
                          }
                        }
                      },
                      icon: const Icon(Icons.receipt_long_outlined, size: 16),
                      label: Text(
                        invoiceUrl.isEmpty
                            ? 'رفع صورة فاتورة شي إن (OCR)'
                            : 'تم إرفاق صورة الفاتورة ✓',
                        style: const TextStyle(fontSize: 11),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: pasteCtrl,
                      maxLines: 2,
                      decoration: InputDecoration(
                        labelText: 'أو الصق قالب الشحنة / نص الفاتورة',
                        suffixIcon: IconButton(
                          icon: const Icon(Icons.auto_fix_high),
                          onPressed: () => parseInput(pasteCtrl.text),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: custCtrl,
                      decoration: const InputDecoration(labelText: 'العميل / المندوب'),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: gshCtrl,
                            decoration: const InputDecoration(
                                labelText: '🟢 رقم الشحنة (GSH...)'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: piecesCtrl,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                                labelText: '🔢 عدد القطع'),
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
                                labelText: '♕ حساب الرفع (Y. S. 6)'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: dateCtrl,
                            decoration:
                                const InputDecoration(labelText: '📆 التاريخ'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: commCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            decoration: const InputDecoration(
                                labelText: '💱 عمولة البنك'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: trackCtrl,
                            decoration: const InputDecoration(
                                labelText: '🟡 رقم التتبع'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (cards.isNotEmpty)
                      DropdownButtonFormField<String>(
                        value: cards.any((c) => c.id == selectedCardId)
                            ? selectedCardId
                            : cards.first.id,
                        decoration:
                            const InputDecoration(labelText: 'بطاقة الدفع'),
                        items: cards
                            .map((c) => DropdownMenuItem(
                                  value: c.id,
                                  child: Text(c.displayTitle,
                                      style: const TextStyle(fontSize: 12)),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) setS(() => selectedCardId = v);
                        },
                      ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: chargedUsdCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            decoration: const InputDecoration(
                                labelText: 'خصم البطاقة (USD من SMS)'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: revenueSarCtrl,
                            keyboardType:
                                const TextInputType.numberWithOptions(
                                    decimal: true),
                            decoration: const InputDecoration(
                                labelText: 'المحصّل من العميل (ر.س)'),
                          ),
                        ),
                      ],
                    ),
                    if (shipment?.cardChargedUsd == 0)
                      CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        value: logToCardLedger,
                        onChanged: (v) => setS(() => logToCardLedger = v ?? false),
                        title: const Text(
                            'تسجيل خصم الدولار في دفتر البطاقة تلقائياً',
                            style: TextStyle(fontSize: 11.5)),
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
                  final usd = double.tryParse(
                          chargedUsdCtrl.text.replaceAll(',', '.')) ??
                      0;
                  final comm = double.tryParse(
                          commCtrl.text.replaceAll(',', '.')) ??
                      0;
                  final rev = double.tryParse(
                          revenueSarCtrl.text.replaceAll(',', '.')) ??
                      0;
                  final updated = SheinShipment(
                    id: shipment?.id ?? '',
                    divisionType:
                        shipment?.divisionType ?? DivisionSymbol.full,
                    customerLabel: custCtrl.text.trim().isEmpty
                        ? gshCtrl.text.trim()
                        : custCtrl.text.trim(),
                    sectionPieces: int.tryParse(piecesCtrl.text) ?? 1,
                    orderTotalPieces: shipment?.orderTotalPieces ??
                        (int.tryParse(piecesCtrl.text) ?? 1),
                    repeatCount: shipment?.repeatCount ?? 0,
                    couponLabel: shipment?.couponLabel ?? '',
                    afterCouponSar: shipment?.afterCouponSar ?? 0,
                    collectedSar: rev,
                    accountCode: accCtrl.text.trim(),
                    cartUrl: shipment?.cartUrl ?? '',
                    backupScreenshotUrl: shipment?.backupScreenshotUrl ?? '',
                    invoiceImageUrl: invoiceUrl,
                    trackingImageUrl: shipment?.trackingImageUrl ?? '',
                    sheinOrderNo: gshCtrl.text.trim().toUpperCase(),
                    trackingNo: trackCtrl.text.trim(),
                    bankCommission: comm,
                    cardId: selectedCardId,
                    cardChargedUsd: usd,
                    cardUnitRateYer: shipment?.cardUnitRateYer ?? 0,
                    shippingCostYer: shipment?.shippingCostYer ?? 0,
                    milestone: shipment?.milestone ?? ShippingMilestone.preparing,
                    shipmentDateLabel: dateCtrl.text.trim(),
                    trackingDateLabel: shipment?.trackingDateLabel ?? '',
                    statusStage: trackCtrl.text.trim().isNotEmpty
                        ? 'tracking'
                        : 'ordered',
                    linkedItems: shipment?.linkedItems ?? const [],
                    note: shipment?.note ?? '',
                    createdAt: shipment?.createdAt ?? DateTime.now(),
                    updatedAt: DateTime.now(),
                  );
                  final sid = await _ops.saveShipment(updated);
                  if (logToCardLedger && usd > 0) {
                    var cid = selectedCardId;
                    if (cid.isEmpty) {
                      cid = await _ops.saveCard(
                          label: 'ماستركارد الكريمي', last4: '4588');
                    }
                    await _ops.addCardTransaction(
                      CardTransaction(
                        id: '',
                        cardId: cid,
                        type: CardTxType.sheinPurchase,
                        amountUsd: usd,
                        bankCommission: comm,
                        shipmentId: sid,
                        sheinOrderNo: gshCtrl.text.trim().toUpperCase(),
                        accountCode: accCtrl.text.trim(),
                        proofImageUrl: invoiceUrl,
                        note: 'شراء شحنة ${gshCtrl.text.trim()}',
                        occurredAt: DateTime.now(),
                        createdAt: DateTime.now(),
                      ),
                    );
                  }
                  if (ctx.mounted) Navigator.pop(ctx);
                },
                child: const Text('حفظ الطلب'),
              ),
            ],
          );
        },
      ),
    );
  }

  // ════════════════ 4) المتابعة والاستلام بالسعودية ════════════════

  Widget _trackingView(
    BuildContext context, {
    required List<SheinShipment> shipments,
  }) {
    final active = shipments
        .where((s) =>
            s.statusStage == 'ordered' ||
            s.statusStage == 'tracking' ||
            s.statusStage == 'saudi_received')
        .toList();

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: T.primary.withOpacity(.08),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: T.primary.withOpacity(.25)),
          ),
          child: Text(
            'مزامنة ذكية تلقائية: عند تحديث مرحلة أي شحنة، يُحدَّث طلب العميل تلقائياً حسب «أبطأ قطعة/قسم متأخر» حتى لا تتقدم خريطته قبل وصول آخر قطعة.',
            style: TextStyle(fontSize: 11, color: T.text, height: 1.4),
          ),
        ),
        const SizedBox(height: 12),
        if (active.isEmpty)
          _emptyBox(
            Icons.local_shipping_outlined,
            'لا توجد شحنات قيد التتبع بعد',
            'عند شحن الطلب من الصين ورفع رقم التتبع 🟡 يظهر هنا لتحديثه حتى الاستلام بالسعودية واليمن.',
          )
        else
          ...active.map((s) => Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            '🟢 ${s.sheinOrderNo.isEmpty ? s.customerLabel : s.sheinOrderNo}',
                            style: TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w900,
                                color: T.text),
                          ),
                          const Spacer(),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: T.primary.withOpacity(.14),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                                '${s.milestone.emoji} ${s.milestone.shortAr}',
                                style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w800,
                                    color: T.primary)),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${s.customerLabel} · 🔢 ${s.sectionPieces} ق'
                        '${s.trackingNo.isNotEmpty ? ' · 🟡 تتبع: ${s.trackingNo}' : ''}'
                        '${s.accountCode.isNotEmpty ? ' · ♕ ${s.accountCode}' : ''}',
                        style: TextStyle(fontSize: 11, color: T.muted),
                      ),
                      if (s.linkedItems.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text(
                            'الطلبات المربوطة: ${s.linkedItems.map((e) => e.orderNo).toSet().join('، ')}',
                            style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: T.primary),
                          ),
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
                            onPressed: () => _editTrackingDialog(context, s),
                            icon: const Icon(Icons.edit_location_alt_outlined,
                                size: 14),
                            label: const Text('تحديث التتبع 🟡',
                                style: TextStyle(fontSize: 11)),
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
                ),
              )),
      ],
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
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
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

class _ShipImg extends StatelessWidget {
  final String url;
  final BoxFit fit;

  const _ShipImg({required this.url, this.fit = BoxFit.cover});

  @override
  Widget build(BuildContext context) {
    if (url.startsWith('data:')) {
      try {
        final idx = url.indexOf(',');
        final bytes = base64Decode(idx >= 0 ? url.substring(idx + 1) : url);
        return Image.memory(bytes, fit: fit);
      } catch (_) {
        return const Center(child: Icon(Icons.broken_image_outlined));
      }
    }
    return Image.network(url,
        fit: fit,
        errorBuilder: (_, __, ___) =>
            const Center(child: Icon(Icons.broken_image_outlined)));
  }
}
