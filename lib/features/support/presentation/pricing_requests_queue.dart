import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/pricing_requests_service.dart';
import '../../../core/services/settings_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../shein/presentation/widgets/shein_instructions_sheet.dart';
import '../../admin/role_guard.dart';

/// غرفة عمليات تسعير العملاء لفريق الدعم والمدير (`pricing_requests` بحد أقصى 50 طلباً).
class PricingRequestsQueueScreen extends StatefulWidget {
  const PricingRequestsQueueScreen({super.key});

  @override
  State<PricingRequestsQueueScreen> createState() =>
      _PricingRequestsQueueScreenState();
}

class _PricingRequestsQueueScreenState
    extends State<PricingRequestsQueueScreen> {
  static const MethodChannel _sheinChannel = MethodChannel('shein_launcher');

  final PricingRequestsService _service = PricingRequestsService();
  final Set<String> _alertedRequestIds = <String>{};
  final Set<String> _busyIds = <String>{};
  bool _initialSnapshotSeen = false;

  String get _staffUid =>
      Get.isRegistered<AuthService>() ? (Get.find<AuthService>().uid ?? '') : '';

  String get _staffName {
    if (!Get.isRegistered<AuthService>()) return 'موظف دعم';
    final u = Get.find<AuthService>().user.value;
    if (u == null) return 'موظف دعم';
    return u.displayName.isNotEmpty ? u.displayName : (u.email ?? 'موظف دعم');
  }

  void _checkNewPendingSound(List<PricingRequest> list) {
    final List<String> pendingIds = list
        .where((PricingRequest r) => r.status == 'pending_review')
        .map((PricingRequest r) => r.id)
        .toList();

    if (!_initialSnapshotSeen) {
      _initialSnapshotSeen = true;
      _alertedRequestIds.addAll(pendingIds);
      return;
    }

    bool hasNew = false;
    for (final String id in pendingIds) {
      if (_alertedRequestIds.add(id)) {
        hasNew = true;
      }
    }
    if (hasNew) {
      SystemSound.play(SystemSoundType.alert);
    }
  }

  Future<void> _copyLink(String url) async {
    if (url.trim().isEmpty) {
      Get.snackbar('تنبيه', 'لا يوجد رابط مرفق لهذا الطلب');
      return;
    }
    await Clipboard.setData(ClipboardData(text: url.trim()));
    Get.snackbar('تم النسخ ✓', 'تم نسخ رابط السلة إلى الحافظة');
  }

  Future<void> _openInShein(PricingRequest req) async {
    final bool ok = await showPreSheinInstructionsSheet(context, isStaff: true);
    if (!ok || !mounted) return;
    final String url = req.shareUrl.trim().isNotEmpty
        ? req.shareUrl.trim()
        : 'https://m.shein.com/ar/';
    try {
      final bool launched = await _sheinChannel.invokeMethod<bool>(
            'openSheinWithLink',
            <String, dynamic>{'url': url},
          ) ??
          false;
      if (launched) return;
    } catch (_) {}
    final Uri? uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _alertSupervisorWhatsApp(PricingRequest req) async {
    String rawPhone = '';
    if (Get.isRegistered<SettingsService>()) {
      final s = Get.find<SettingsService>().settings.value;
      rawPhone = s.supportWhatsApp.trim().isNotEmpty
          ? s.supportWhatsApp.trim()
          : s.supportPhone.trim();
    }
    final String digits = rawPhone.replaceAll(RegExp(r'[^0-9]'), '');
    final String targetPhone = digits.isEmpty
        ? '967770518757'
        : (digits.startsWith('967') ? digits : '967$digits');
    final String msg = Uri.encodeComponent(
      'تنبيه عاجل — طلب تسعير معلق (${req.quoteRef}) للعميل ${req.customerName} (${req.customerPhone}). القيمة التقديرية: ${req.webTotalSar.toStringAsFixed(2)} ر.س.',
    );
    await launchUrl(
      Uri.parse('https://wa.me/$targetPhone?text=$msg'),
      mode: LaunchMode.externalApplication,
    );
  }

  Future<void> _openWhatsAppCustomerFallback(
    PricingRequest req,
    double totalSar,
  ) async {
    final String digits = req.customerPhone.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.isEmpty) {
      Get.snackbar('تنبيه', 'رقم هاتف العميل غير متوفر لإرسال واتساب');
      return;
    }
    final String target = digits.startsWith('967') ? digits : '967$digits';
    final String msg = Uri.encodeComponent(
      'مرحباً ${req.customerName}، تم اعتماد تسعيرة سلتك (${req.quoteRef}) من تطبيق SHEIN بمبلغ ${totalSar.toStringAsFixed(2)} ر.س (صالح لمدة 24 ساعة). يمكنك التأكيد من داخل تطبيق يمن سيلو.',
    );
    await launchUrl(
      Uri.parse('https://wa.me/$target?text=$msg'),
      mode: LaunchMode.externalApplication,
    );
  }

  Future<void> _claim(PricingRequest req) async {
    if (_staffUid.isEmpty) return;
    setState(() => _busyIds.add(req.id));
    try {
      final bool claimed = await _service.claimRequest(
        requestId: req.id,
        staffUid: _staffUid,
        staffName: _staffName,
      );
      if (!claimed) {
        Get.snackbar('تم الاستلام مسبقاً', 'الطلب مستلم حالياً من موظف آخر');
      }
    } finally {
      if (mounted) setState(() => _busyIds.remove(req.id));
    }
  }

  Future<void> _showPriceSubmitDialog(PricingRequest req) async {
    final TextEditingController priceCtrl = TextEditingController(
      text: req.webTotalSar > 0 ? req.webTotalSar.toStringAsFixed(2) : '',
    );
    final TextEditingController noteCtrl = TextEditingController();
    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('إرسال التسعيرة النهائية (${req.quoteRef})'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              TextField(
                controller: priceCtrl,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                  labelText: 'السعر النهائي المعتمد من تطبيق SHEIN (ر.س)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: noteCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'ملاحظة للعميل (اختياري)',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('إرسال للعميل'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !mounted) return;

    final double? total = double.tryParse(priceCtrl.text.trim());
    if (total == null || total <= 0) {
      Get.snackbar('خطأ', 'أدخل مبلغاً صحيحاً بالريال السعودي');
      return;
    }

    setState(() => _busyIds.add(req.id));
    try {
      final bool pushSent = await _service.submitFinalPricing(
        req: req,
        approvedTotalSar: total,
        staffUid: _staffUid,
        staffName: _staffName,
        note: noteCtrl.text.trim(),
      );
      if (!mounted) return;
      Get.snackbar(
        'تم إرسال التسعيرة ✓',
        pushSent
            ? 'تم إرسال إشعار FCM للعميل وتحويل الطلب لانتظار موافقته.'
            : 'تم حفظ التسعيرة وتحويل الطلب لانتظار العميل — يمكنك إرسال رابط واتساب احتياطي.',
      );
      if (!pushSent && req.customerPhone.isNotEmpty) {
        await _openWhatsAppCustomerFallback(req, total);
      }
    } catch (e) {
      Get.snackbar('تعذر الإرسال', '$e');
    } finally {
      if (mounted) setState(() => _busyIds.remove(req.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('غرفة عمليات تسعير العملاء'),
          centerTitle: true,
        ),
        body: RoleGuard(
          allow: const <String>['manager', 'cs', 'support'],
          child: StreamBuilder<List<PricingRequest>>(
            stream: _service.watchOpenQueue(limit: 50),
            builder: (
              BuildContext context,
              AsyncSnapshot<List<PricingRequest>> snap,
            ) {
              if (snap.connectionState == ConnectionState.waiting &&
                  !snap.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final List<PricingRequest> list =
                  snap.data ?? const <PricingRequest>[];
              _checkNewPendingSound(list);

              if (list.isEmpty) {
                return Center(
                  child: Text(
                    'لا توجد طلبات تسعير معلقة حالياً',
                    style: TextStyle(fontSize: 13, color: T.muted),
                  ),
                );
              }

              return ListView.builder(
                padding: const EdgeInsets.all(14),
                itemCount: list.length,
                itemBuilder: (BuildContext ctx, int idx) {
                  final PricingRequest req = list[idx];
                  final bool isBusy = _busyIds.contains(req.id);
                  final bool claimedByMe =
                      req.claimedByUid.isNotEmpty && req.claimedByUid == _staffUid;
                  final bool claimedByOther =
                      req.claimedByUid.isNotEmpty && !claimedByMe;
                  final bool isWaitingCustomer =
                      req.status == 'priced_waiting_customer';

                  return Card(
                    margin: const EdgeInsets.only(bottom: 12),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Row(
                            children: <Widget>[
                              Expanded(
                                child: Text(
                                  '${req.quoteRef.isNotEmpty ? req.quoteRef : req.id} · ${req.customerName}',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w900,
                                    fontSize: 13.5,
                                    color: T.text,
                                  ),
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: req.status == 'in_review'
                                      ? const Color(0xFFFEF3C7)
                                      : const Color(0xFFFEE2E2),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  req.status == 'in_review'
                                      ? 'قيد المراجعة (${req.claimedByName})'
                                      : 'بانتظار الاستلام',
                                  style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w900,
                                    color: req.status == 'in_review'
                                        ? const Color(0xFF92400E)
                                        : const Color(0xFF991B1B),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'عدد القطع: ${req.items.length} · تقدير الويب: ${req.webTotalSar.toStringAsFixed(2)} ر.س',
                            style: TextStyle(fontSize: 12, color: T.muted),
                          ),
                          if (req.customerPhone.isNotEmpty)
                            Text(
                              'هاتف العميل: ${req.customerPhone}',
                              style: TextStyle(fontSize: 11.5, color: T.muted),
                            ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: <Widget>[
                              if (!req.isClaimed)
                                FilledButton.tonalIcon(
                                  onPressed: isBusy ? null : () => _claim(req),
                                  icon: const Icon(Icons.lock_outline, size: 16),
                                  label: const Text('استلام الطلب (Lock)'),
                                ),
                              if (claimedByMe)
                                OutlinedButton.icon(
                                  onPressed: isBusy
                                      ? null
                                      : () => _service.releaseClaim(req.id),
                                  icon: const Icon(Icons.lock_open, size: 16),
                                  label: const Text('فك القفل'),
                                ),
                              OutlinedButton.icon(
                                onPressed: () => _copyLink(req.shareUrl),
                                icon: const Icon(Icons.copy, size: 16),
                                label: const Text('نسخ الرابط'),
                              ),
                              OutlinedButton.icon(
                                onPressed: () => _openInShein(req),
                                icon: const Icon(Icons.open_in_new, size: 16),
                                label: const Text('فتح في شي إن'),
                              ),
                              OutlinedButton.icon(
                                onPressed: () => _alertSupervisorWhatsApp(req),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFFB91C1C),
                                ),
                                icon: const Icon(Icons.warning_amber_rounded,
                                    size: 16),
                                label: const Text('تنبيه عاجل للمشرف'),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          if (isWaitingCustomer) ...<Widget>[
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(10),
                              margin: const EdgeInsets.only(bottom: 8),
                              decoration: BoxDecoration(
                                color: const Color(0xFFECFDF5),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: const Color(0xFF10B981).withOpacity(0.45),
                                ),
                              ),
                              child: Text(
                                'تم إرسال التسعيرة (${req.approvedTotalSar.toStringAsFixed(2)} ر.س) — بانتظار موافقة العميل أو تأكيدك هاتفياً.',
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  color: Color(0xFF065F46),
                                ),
                              ),
                            ),
                            SizedBox(
                              width: double.infinity,
                              child: FilledButton.icon(
                                onPressed: isBusy
                                    ? null
                                    : () async {
                                        setState(() => _busyIds.add(req.id));
                                        try {
                                          await _service.confirmByPhoneAndCreateOrder(
                                            req: req,
                                            staffUid: _staffUid,
                                            staffName: _staffName,
                                          );
                                          if (mounted) {
                                            Get.snackbar(
                                              'تم إنشاء الطلب ✓',
                                              'تم تأكيد التسعيرة هاتفياً وإنشاء طلب غير مدفوع للعميل.',
                                            );
                                          }
                                        } catch (e) {
                                          Get.snackbar('تعذر الإنشاء', '$e');
                                        } finally {
                                          if (mounted) {
                                            setState(() => _busyIds.remove(req.id));
                                          }
                                        }
                                      },
                                style: FilledButton.styleFrom(
                                  backgroundColor: const Color(0xFF059669),
                                ),
                                icon: const Icon(Icons.phone_in_talk_rounded, size: 17),
                                label: const Text(
                                  'تأكيد هاتفياً وإنشاء طلب',
                                  style: TextStyle(fontWeight: FontWeight.w900),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                          ],
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: (isBusy || claimedByOther)
                                  ? null
                                  : () => _showPriceSubmitDialog(req),
                              icon: const Icon(Icons.send_rounded, size: 17),
                              label: Text(
                                isWaitingCustomer
                                    ? 'تعديل وإعادة إرسال التسعيرة'
                                    : 'إرسال التسعيرة النهائية للعميل',
                                style: const TextStyle(fontWeight: FontWeight.w900),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}
