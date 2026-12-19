import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/services/settings_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../support_requests/data/support_requests_service.dart';
import '../../support_requests/presentation/support_requests_screen.dart';
import '../data/notification_settings_service.dart';
import '../role_guard.dart';

/// شاشة مستقلة لإدارة مفاتيح التحكم بالإشعارات وواتساب الآلي (`system_settings/notifications`).
class NotificationSettingsScreen extends StatefulWidget {
  const NotificationSettingsScreen({super.key});

  @override
  State<NotificationSettingsScreen> createState() =>
      _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState
    extends State<NotificationSettingsScreen> {
  final _service = NotificationSettingsService();
  final _limitCtrl = TextEditingController(text: '1000');

  NotificationSettings _cfg = NotificationSettings.defaults();
  bool _loading = true;
  bool _saving = false;

  static const String _sampleTemplate =
      'مرحباً، نود إبلاغكم بتحديث حالة طلبكم لدى منصة يمن سيلو. للمساعدة يرجى الرد على هذه الرسالة.';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _limitCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final loaded = await _service.load();
    if (!mounted) return;
    setState(() {
      _cfg = loaded;
      _limitCtrl.text = '${loaded.monthlyAutoWhatsappLimit}';
      _loading = false;
    });
  }

  Future<void> _save() async {
    final parsedLimit = int.tryParse(_limitCtrl.text.trim()) ?? 1000;
    final next = _cfg.copyWith(
      monthlyAutoWhatsappLimit: parsedLimit > 0 ? parsedLimit : 1000,
    );
    setState(() => _saving = true);
    try {
      await _service.save(next);
      if (!mounted) return;
      setState(() {
        _cfg = next;
        _saving = false;
      });
      Get.snackbar('تم الحفظ', 'تم حفظ إعدادات الإشعارات الآلية بنجاح.');
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      Get.snackbar('تعذر الحفظ', '$e');
    }
  }

  Future<void> _copyTemplate() async {
    await Clipboard.setData(const ClipboardData(text: _sampleTemplate));
    Get.snackbar('تم النسخ', 'تم نسخ قالب الرسالة الجاهز.');
  }

  Future<void> _openManualWa() async {
    final wa = Get.isRegistered<SettingsService>()
        ? Get.find<SettingsService>().settings.value.supportWhatsApp
        : SupportRequestsService.defaultSupportWhatsApp;
    final url = SupportRequestsService.buildWhatsappUrl(wa, message: _sampleTemplate);
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Widget _toggleTile({
    required String title,
    required String warning,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: T.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  title,
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 13.5,
                    color: T.text,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  warning,
                  style: const TextStyle(
                    fontSize: 11.5,
                    color: Color(0xFFB45309),
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
          Switch(value: value, onChanged: onChanged),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ratio = _cfg.monthlyAutoWhatsappLimit <= 0
        ? 0.0
        : (_cfg.monthlyAutoWhatsappCount / _cfg.monthlyAutoWhatsappLimit)
            .clamp(0.0, 1.0);

    return RoleGuard(
      allow: const <String>['admin', 'manager', 'owner'],
      child: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          backgroundColor: T.bg,
          appBar: AppBar(
            title: const Text('مفاتيح التحكم بالإشعارات وواتساب'),
          ),
          body: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: <Widget>[
                    // عداد الحصة الشهرية
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFEF3C7),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFFF59E0B)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Row(
                            children: <Widget>[
                              const Icon(Icons.notifications_active_outlined,
                                  color: Color(0xFF92400E)),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  'الرسائل الآلية المستهلكة هذا الشهر: ${_cfg.monthlyAutoWhatsappCount} من ${_cfg.monthlyAutoWhatsappLimit}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w900,
                                    fontSize: 13,
                                    color: Color(0xFF78350F),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: LinearProgressIndicator(
                              value: ratio,
                              minHeight: 7,
                              backgroundColor: const Color(0xFFFDE68A),
                              color: ratio >= 0.9
                                  ? Colors.red
                                  : const Color(0xFFD97706),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'الشهر الحالي: ${_cfg.currentMonth} — إشعارات التطبيق الداخلية (FCM) مفعّلة ومجانية دائماً.',
                            style: const TextStyle(
                              fontSize: 11.5,
                              color: Color(0xFF92400E),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    _toggleTile(
                      title: 'إرسال استعادة رمز الدخول (PIN) عبر واتساب الآلي',
                      warning:
                          'تنبيه تكلفة: قد يستهلك من باقة WhatsApp Cloud API عند التفعيل.',
                      value: _cfg.autoResetPinEnabled,
                      onChanged: (v) => setState(
                        () => _cfg = _cfg.copyWith(autoResetPinEnabled: v),
                      ),
                    ),
                    _toggleTile(
                      title: 'إرسال تحديثات حالة الطلب عبر واتساب الآلي',
                      warning:
                          'تنبيه تكلفة: عند إيقافه أو بلوغ الحد (1000) يتحول لخيار النسخ / wa.me.',
                      value: _cfg.autoOrderStatusEnabled,
                      onChanged: (v) => setState(
                        () => _cfg = _cfg.copyWith(autoOrderStatusEnabled: v),
                      ),
                    ),
                    _toggleTile(
                      title: 'إرسال تنبيهات الموظفين عبر واتساب الآلي',
                      warning:
                          'تنبيه تكلفة: إشعارات الموظفين الداخلية (FCM) تعمل مجاناً دائماً.',
                      value: _cfg.autoStaffAlertsEnabled,
                      onChanged: (v) => setState(
                        () => _cfg = _cfg.copyWith(autoStaffAlertsEnabled: v),
                      ),
                    ),
                    TextField(
                      controller: _limitCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'الحد الشهري للرسائل الآلية',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton.icon(
                      onPressed: _saving ? null : _save,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: T.primary,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 13),
                      ),
                      icon: const Icon(Icons.save_rounded),
                      label: Text(_saving ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: () =>
                          Get.to(() => const SupportRequestsScreen()),
                      icon: const Icon(Icons.support_agent_rounded),
                      label: const Text('فتح قائمة طلبات التواصل مع الدعم'),
                    ),
                    if (!_cfg.canSendAuto('auto_order_status_enabled')) ...<Widget>[
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              'الوضع اليدوي المجاني (بديل الإرسال الآلي)',
                              style: TextStyle(
                                fontWeight: FontWeight.w900,
                                fontSize: 13,
                                color: T.text,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              _sampleTemplate,
                              style: TextStyle(fontSize: 12, color: T.muted),
                            ),
                            const SizedBox(height: 10),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: <Widget>[
                                OutlinedButton.icon(
                                  onPressed: _copyTemplate,
                                  icon: const Icon(Icons.copy_rounded, size: 16),
                                  label: const Text('نسخ'),
                                ),
                                ElevatedButton.icon(
                                  onPressed: _openManualWa,
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: const Color(0xFF16A34A),
                                    foregroundColor: Colors.white,
                                  ),
                                  icon: const Icon(Icons.chat_rounded, size: 16),
                                  label: const Text(
                                      'إرسال عبر واتساب العادي (wa.me)'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
        ),
      ),
    );
  }
}
