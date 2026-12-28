import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/controllers/orders_controller.dart';
import '../../core/models/currency.dart';
import '../../core/models/order.dart';
import '../../core/widgets/order_stage_bar.dart';
import '../../core/services/order_service.dart';
import '../../core/services/settings_service.dart';
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/seloo_cached_image.dart';
import '../reviews/nps_review_sheet.dart';
import 'order_invoice_actions.dart';

/// المرحلة 3 — «طلباتي»: شريط الحالات + بطاقات الطلبات.
class MyOrdersScreen extends GetView<OrdersController> {
  const MyOrdersScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final settings = Get.find<SettingsService>();
    return Scaffold(
      appBar: AppBar(title: const Text('طلباتي')),
      body: Column(
        children: [
          SizedBox(
            height: 52,
            child: Obx(() => ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  itemCount: kOrderTabs.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                  itemBuilder: (_, i) {
                    final s = kOrderTabs[i];
                    final active = controller.selectedTab.value?.key == s?.key;
                    return ChoiceChip(
                      label: Text(s == null ? 'الكل' : s.labelAr),
                      selected: active,
                      selectedColor: AppColors.primary.withOpacity(.12),
                      labelStyle: TextStyle(
                        fontSize: 12.5,
                        color: active ? T.primary : T.text,
                        fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      ),
                      onSelected: (_) => controller.selectTab(s),
                    );
                  },
                )),
          ),
          Expanded(
            child: Obx(() {
              if (controller.loading.value) {
                return const Center(child: CircularProgressIndicator());
              }
              if (controller.error.value.isNotEmpty) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(controller.error.value,
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                  ),
                );
              }
              if (controller.orders.isEmpty) return _empty();
              return RefreshIndicator(
                onRefresh: () async => controller.selectTab(controller.selectedTab.value),
                child: ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: controller.orders.length,
                  itemBuilder: (_, i) =>
                      _orderCard(controller.orders[i], settings),
                ),
              );
            }),
          ),
        ],
      ),
    );
  }

  Widget _empty() => Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.receipt_long_outlined, size: 64, color: Colors.grey.shade400),
            const SizedBox(height: 12),
            const Text('لا توجد طلبات في هذا التبويب',
                style: TextStyle(fontSize: 13, color: AppColors.muted)),
            const SizedBox(height: 6),
            Text('الحساب الحالي: ${Get.find<AuthService>().uid ?? 'غير مسجّل'}',
                style: const TextStyle(fontSize: 10, color: AppColors.muted)),
            const SizedBox(height: 8),
            TextButton(onPressed: () => Get.toNamed('/cart'), child: const Text('ابدأ التسوق')),
          ],
        ),
      );

  Widget _orderCard(Order o, SettingsService settings) {
    // 🟡 قيد التعديل · 🟢 تم اعتماد الطلب · 🔒 تم إغلاق التعديل
    final Color statusColor = o.editingLocked
        ? AppColors.muted
        : o.approvedAt == null
            ? const Color(0xFFF59E0B)
            : const Color(0xFF10B981);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => controller.open(o),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(o.orderNo,
                        style: TextStyle(
                            fontSize: 14, fontWeight: FontWeight.w800, color: T.text)),
                    if (o.isHistorical) ...[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: Colors.amber.withOpacity(.16),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: Colors.amber.shade700.withOpacity(.35)),
                        ),
                        child: Text(
                          'طلب سابق (مؤرشف)',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: Colors.amber.shade900,
                          ),
                        ),
                      ),
                    ],
                    const Spacer(),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: statusColor.withOpacity(.12),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        o.editStateAr,
                        style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: statusColor),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  '${o.createdAt.day}/${o.createdAt.month}/${o.createdAt.year} · ${o.totalPieces} قطعة',
                  style: const TextStyle(fontSize: 12, color: AppColors.muted),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    ...o.thumbnails.take(3).map((u) => Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: SelooCachedImage(
                                url: u, width: 44, height: 44, fit: BoxFit.cover,
                                errorWidget: Container(
                                  width: 44,
                                  height: 44,
                                  color: const Color(0xFFEDF1EF),
                                )),
                          ),
                        )),
                    const Spacer(),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(
                          formatMoney(o.totalLocal, o.currency),
                          style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w900,
                              color: T.primary),
                        ),
                        if (o.isHistorical)
                          Text(
                            'مدفوع: ${formatMoney(o.paidTotalLocal, o.currency)} · متبقٍ: ${formatMoney(o.remainingLocal, o.currency)}',
                            style: const TextStyle(fontSize: 10, color: AppColors.muted, fontWeight: FontWeight.w700),
                          )
                        else if (o.currency != AppCurrency.sar)
                          Text(
                            '≈ ${formatMoney(o.totalSar, AppCurrency.sar)}',
                            style: const TextStyle(fontSize: 10, color: AppColors.muted),
                          ),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                OrderStageBar(
                  status: o.status,
                  whatsappSent: o.hasWhatsAppSent,
                  compact: true,
                  stageHint: o.stageHintAr,
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => controller.open(o),
                        child: const Text('تفاصيل الطلب'),
                      ),
                    ),
                    if (o.npsPending && o.status == OrderStatus.delivered) ...[
                      const SizedBox(width: 8),
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: () => showNpsReviewSheet(o),
                          icon: const Icon(Icons.star_outline, size: 16),
                          label: const Text('قيّم', style: TextStyle(fontSize: 12)),
                          style: ElevatedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                        ),
                      ),
                    ] else if (!o.isHistorical &&
                        !o.status.isTerminal &&
                        (o.status == OrderStatus.processing ||
                            o.status == OrderStatus.shipped ||
                            o.status == OrderStatus.verifying)) ...[
                      const SizedBox(width: 8),
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: o.isExpediteCooldownActive
                              ? null
                              : () => controller.requestExpedite(o),
                          icon: const Icon(Icons.bolt, size: 16),
                          label: Text(o.isExpediteCooldownActive ? 'طُلب التسريع' : 'تسريع الشحن',
                              style: const TextStyle(fontSize: 12)),
                          style: ElevatedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                        ),
                      ),
                    ],
                  ],
                ),
                if (o.status == OrderStatus.processing ||
                    o.status == OrderStatus.outForDelivery ||
                    o.status == OrderStatus.delivered) ...[
                  const SizedBox(height: 8),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () => OrderInvoiceActions.downloadOrGenerateInvoice(o),
                      icon: const Icon(Icons.picture_as_pdf_outlined, size: 17),
                      label: const Text('تحميل الفاتورة (PDF)',
                          style: TextStyle(fontSize: 12.5)),
                    ),
                  ),
                ],
                if (o.needsApproval) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () => _approve(o),
                      icon: const Icon(Icons.verified, size: 17),
                      label: Text('اعتماد التعديل الأخير (نسخة ${o.revision})',
                          style: const TextStyle(fontSize: 12.5)),
                      style: ElevatedButton.styleFrom(
                          minimumSize: const Size.fromHeight(46)),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// يثبّت آخر نسخة ويُظهر إيصال الاعتماد برقم الطلب ووقته.
  Future<void> _approve(Order o) async {
    try {
      final Map<String, dynamic> res =
          await Get.find<OrderService>().approveDraftOrder(o.id);
      await Get.dialog<void>(
        AlertDialog(
          title: const Text('تم الاعتماد', style: TextStyle(fontSize: 16)),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              const Text('✅ تم اعتماد آخر تعديل على طلبك',
                  style: TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              Text('رقم الطلب: ${res['orderNo'] ?? o.orderNo}'),
              Text('النسخة: ${res['revision'] ?? o.revision}'),
              Text('وقت الاعتماد: ${_fmt(res['approvedAt'])}'),
            ],
          ),
          actions: <Widget>[
            TextButton(onPressed: () => Get.back<void>(), child: const Text('حسناً')),
          ],
        ),
      );
    } catch (e) {
      Get.snackbar('تعذر الاعتماد', '$e');
    }
  }

  static String _fmt(Object? iso) {
    final DateTime? d = iso is String ? DateTime.tryParse(iso)?.toLocal() : null;
    if (d == null) return '—';
    String two(int v) => v.toString().padLeft(2, '0');
    return '${d.year}/${two(d.month)}/${two(d.day)} ${two(d.hour)}:${two(d.minute)}';
  }
}
