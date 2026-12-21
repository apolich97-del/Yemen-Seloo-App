import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/models/currency.dart';
import '../../core/models/order.dart';
import '../../core/services/order_service.dart';
import '../../core/services/settings_service.dart';
import '../../core/theme/app_theme.dart';
import '../support_requests/data/support_requests_service.dart';
import '../support_requests/presentation/contact_support_sheet.dart';

/// الدعم الذكي v2 — ردود فورية آلية من بيانات الطلب المحمّلة فقط (دون API خارجي أو AI أو دردشة حية).
class SmartSupportSheet extends StatefulWidget {
  final Order order;
  final OrderService orderService;
  final VoidCallback? onOpenTimeline;

  const SmartSupportSheet({
    super.key,
    required this.order,
    required this.orderService,
    this.onOpenTimeline,
  });

  static Future<void> show(
    BuildContext context, {
    required Order order,
    required OrderService orderService,
    VoidCallback? onOpenTimeline,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => SmartSupportSheet(
        order: order,
        orderService: orderService,
        onOpenTimeline: onOpenTimeline,
      ),
    );
  }

  /// توليد الرد الآلي لكل سؤال بناءً على بيانات الطلب الفعلية فقط.
  static String answerForTopic(String topic, Order order) {
    final stageAr = order.shippingStageAr;
    final lastEvent = order.timeline.isNotEmpty ? order.timeline.last : null;
    final lastEventText = lastEvent == null
        ? 'لا توجد أحداث إضافية مسجلة بعد.'
        : 'آخر تحديث (${lastEvent.status.labelAr}): ${lastEvent.note.trim().isNotEmpty ? lastEvent.note.trim() : lastEvent.byName}';

    switch (topic) {
      case 'where':
        return 'مرحلة طلبك الحالية: $stageAr.\n$lastEventText';
      case 'eta':
        return 'المدة المتوقعة للوصول: ${order.expectedDeliveryAr}.';
      case 'delay':
        final note = order.shippingStageNote.trim();
        return note.isNotEmpty
            ? 'المرحلة الحالية: $stageAr.\nملاحظة الشحن: $note'
            : 'المرحلة الحالية: $stageAr.\nلا توجد ملاحظة تأخير إضافية مسجلة حالياً؛ يمكنك طلب تسريع الشحن أو التواصل مع الموظف عند الحاجة.';
      case 'balance':
        return 'المدفوع حتى الآن: ${formatMoney(order.paidTotalLocal, order.currency)}\n'
            'المتبقي عليك: ${formatMoney(order.remainingLocal, order.currency)}';
      case 'track':
        return order.trackingUrl.trim().isNotEmpty
            ? 'رابط التتبع متاح لطلبك (${order.trackingNo.isNotEmpty ? order.trackingNo : order.orderNo}). يمكنك فتحه بالأسفل.'
            : 'رابط التتبع يصدر فور شحن الطلب — تابع المراحل هنا';
      default:
        return '';
    }
  }

  @override
  State<SmartSupportSheet> createState() => _SmartSupportSheetState();
}

class _SmartSupportSheetState extends State<SmartSupportSheet> {
  String _activeTopic = '';
  bool _sendingExpedite = false;
  bool _expediteJustSent = false;

  String get _supportWhatsApp {
    if (Get.isRegistered<SettingsService>()) {
      final raw = Get.find<SettingsService>().settings.value.supportWhatsApp.trim();
      if (raw.isNotEmpty) return raw;
    }
    return SupportRequestsService.defaultSupportWhatsApp;
  }

  bool get _expediteCooldown =>
      _expediteJustSent || widget.order.isExpediteCooldownActive;

  Future<void> _openWhatsApp() async {
    final msg = 'مرحباً خدمة عملاء يمن سيلو، أود الاستفسار بخصوص الطلب رقم ${widget.order.orderNo}';
    final url = SupportRequestsService.buildWhatsappUrl(_supportWhatsApp, message: msg);
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _openTrackingUrl() async {
    final raw = widget.order.trackingUrl.trim();
    if (raw.isEmpty) return;
    final uri = Uri.tryParse(raw);
    if (uri == null || !(uri.isScheme('http') || uri.isScheme('https'))) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _handleExpedite() async {
    if (_expediteCooldown || _sendingExpedite) return;
    setState(() => _sendingExpedite = true);
    try {
      await widget.orderService.requestExpedite(
        widget.order.id,
        orderNo: widget.order.orderNo,
        customerName: widget.order.address.receiverName,
      );
      if (!mounted) return;
      setState(() {
        _expediteJustSent = true;
        _activeTopic = 'expedite';
      });
    } catch (e) {
      if (!mounted) return;
      Get.snackbar('تعذر الإرسال', '$e');
    } finally {
      if (mounted) setState(() => _sendingExpedite = false);
    }
  }

  void _openHumanSupport() {
    final order = widget.order;
    Navigator.of(context).pop();
    ContactSupportSheet.show(
      context,
      initialMessage: 'استفسار بخصوص الطلب رقم ${order.orderNo}',
      orderId: order.id,
      orderNo: order.orderNo,
    );
  }

  Widget _topicChip(String key, IconData icon, String label) {
    final selected = _activeTopic == key;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () => setState(() => _activeTopic = key),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(
          color: selected ? T.primary.withOpacity(0.1) : T.bg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: selected ? T.primary : T.border),
        ),
        child: Row(
          children: <Widget>[
            Icon(icon, size: 18, color: T.primary),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: T.text,
                ),
              ),
            ),
            Icon(Icons.chevron_left_rounded, size: 18, color: T.muted),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.order;
    final hasTrackingUrl = o.trackingUrl.trim().isNotEmpty;
    final canExpediteStatus = !o.status.isTerminal &&
        (o.status == OrderStatus.verifying ||
            o.status == OrderStatus.processing ||
            o.status == OrderStatus.shipped ||
            o.status == OrderStatus.outForDelivery);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Container(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.of(context).size.height * 0.88,
        ),
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 22),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
          border: Border.all(color: T.border),
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Center(
                child: Container(
                  width: 42,
                  height: 4,
                  decoration: BoxDecoration(
                    color: T.border,
                    borderRadius: BorderRadius.circular(99),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.all(9),
                    decoration: BoxDecoration(
                      color: T.primary.withOpacity(0.12),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(Icons.support_agent_rounded, color: T.primary, size: 22),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          'مساعد الطلب الذكي',
                          style: TextStyle(
                            fontSize: 15.5,
                            fontWeight: FontWeight.w900,
                            color: T.text,
                          ),
                        ),
                        Text(
                          'طلب ${o.orderNo} · إجابات فورية من بيانات طلبك',
                          style: TextStyle(fontSize: 11.5, color: T.muted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              _topicChip('where', Icons.location_on_outlined, 'أين طلبي؟'),
              const SizedBox(height: 8),
              _topicChip('eta', Icons.schedule_rounded, 'متى يصل طلبي؟'),
              const SizedBox(height: 8),
              _topicChip('delay', Icons.info_outline_rounded, 'لماذا تأخر؟'),
              const SizedBox(height: 8),
              _topicChip('balance', Icons.account_balance_wallet_outlined, 'كم المتبقي عليّ؟'),
              const SizedBox(height: 8),
              _topicChip('track', Icons.track_changes_rounded, 'كيف أتتبع طلبي؟'),
              if (_activeTopic.isNotEmpty && _activeTopic != 'expedite') ...<Widget>[
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: T.primary.withOpacity(0.07),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: T.primary.withOpacity(0.28)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Text(
                        SmartSupportSheet.answerForTopic(_activeTopic, o),
                        style: TextStyle(fontSize: 12.5, color: T.text, height: 1.5),
                      ),
                      if (_activeTopic == 'track') ...<Widget>[
                        const SizedBox(height: 10),
                        if (hasTrackingUrl)
                          ElevatedButton.icon(
                            onPressed: _openTrackingUrl,
                            icon: const Icon(Icons.open_in_new_rounded, size: 17),
                            label: const Text('فتح رابط التتبع'),
                          )
                        else
                          OutlinedButton.icon(
                            onPressed: () {
                              Navigator.of(context).pop();
                              widget.onOpenTimeline?.call();
                            },
                            icon: const Icon(Icons.timeline_rounded, size: 17),
                            label: const Text('عرض الخط الزمني للمراحل'),
                          ),
                      ],
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
              if (canExpediteStatus) ...<Widget>[
                if (_expediteJustSent)
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFF10B981).withOpacity(0.1),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF10B981).withOpacity(0.35)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Text(
                          '✅ تم استلام طلب التسريع. سيتواصل معك فريق خدمة العملاء قريباً إن لزم',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                            color: T.text,
                            height: 1.4,
                          ),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: _openWhatsApp,
                          icon: const Icon(Icons.chat_rounded, size: 17),
                          style: OutlinedButton.styleFrom(foregroundColor: T.whatsapp),
                          label: const Text('تحدث عبر واتساب'),
                        ),
                      ],
                    ),
                  )
                else ...<Widget>[
                  ElevatedButton.icon(
                    onPressed: (_expediteCooldown || _sendingExpedite)
                        ? null
                        : _handleExpedite,
                    icon: _sendingExpedite
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.bolt_rounded, size: 18),
                    label: const Text('أريد تسريع الشحن'),
                  ),
                  if (_expediteCooldown) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      'لقد طلبت تسريع هذا الطلب خلال الـ 24 ساعة الماضية. سنعود إليك قريباً',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 11.5, color: T.muted, height: 1.4),
                    ),
                  ],
                ],
                const SizedBox(height: 10),
              ],
              OutlinedButton.icon(
                onPressed: _openHumanSupport,
                icon: const Icon(Icons.person_outline_rounded, size: 18),
                label: const Text('أريد التحدث مع موظف'),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _openWhatsApp,
                style: OutlinedButton.styleFrom(foregroundColor: T.whatsapp),
                icon: const Icon(Icons.chat_rounded, size: 18),
                label: const Text('تواصل مباشر عبر واتساب'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
