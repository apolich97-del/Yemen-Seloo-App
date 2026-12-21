import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/settings_service.dart';
import '../../../core/theme/app_theme.dart';
import '../data/support_requests_service.dart';

/// نافذة وواجهة «طلب التواصل مع الدعم» (بديل الدردشة الحية).
class ContactSupportSheet extends StatefulWidget {
  final String? initialMessage;
  final String orderId;
  final String orderNo;
  final bool embedded;

  const ContactSupportSheet({
    super.key,
    this.initialMessage,
    this.orderId = '',
    this.orderNo = '',
    this.embedded = false,
  });

  static Future<void> show(
    BuildContext context, {
    String? initialMessage,
    String orderId = '',
    String orderNo = '',
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
        child: ContactSupportSheet(
          initialMessage: initialMessage,
          orderId: orderId,
          orderNo: orderNo,
        ),
      ),
    );
  }

  @override
  State<ContactSupportSheet> createState() => _ContactSupportSheetState();
}

class _ContactSupportSheetState extends State<ContactSupportSheet> {
  final _service = SupportRequestsService();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();
  bool _sending = false;
  bool _submitted = false;

  bool get _isSignedIn =>
      Get.isRegistered<AuthService>() && Get.find<AuthService>().isSignedIn;

  String get _supportWa {
    if (Get.isRegistered<SettingsService>()) {
      final raw = Get.find<SettingsService>().settings.value.supportWhatsApp;
      if (raw.trim().isNotEmpty) return raw.trim();
    }
    return SupportRequestsService.defaultSupportWhatsApp;
  }

  @override
  void initState() {
    super.initState();
    if (widget.initialMessage != null && widget.initialMessage!.trim().isNotEmpty) {
      _msgCtrl.text = widget.initialMessage!.trim();
    }
    if (_isSignedIn) {
      final user = Get.find<AuthService>().user.value;
      if (user != null) {
        _nameCtrl.text = user.displayName;
        _phoneCtrl.text = user.phone ?? '';
      }
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _openDirectWhatsApp() async {
    final msg = SupportRequestsService.buildGuestWhatsappMessage(
      name: _nameCtrl.text,
      phone: _phoneCtrl.text,
      message: _msgCtrl.text.trim().isEmpty
          ? 'أرغب بالتواصل مع خدمة العملاء'
          : _msgCtrl.text,
    );
    final url = SupportRequestsService.buildWhatsappUrl(_supportWa, message: msg);
    final uri = Uri.tryParse(url);
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  Future<void> _submit() async {
    final name = _nameCtrl.text.trim();
    final phone = _phoneCtrl.text.trim();
    final message = _msgCtrl.text.trim();

    if (name.isEmpty || phone.isEmpty || message.isEmpty) {
      Get.snackbar('بيانات ناقصة', 'يرجى تعبئة الاسم ورقم الهاتف ووصف الاستفسار.');
      return;
    }

    if (!_isSignedIn) {
      await _openDirectWhatsApp();
      return;
    }

    setState(() => _sending = true);
    try {
      await _service.createRequest(
        name: name,
        phone: phone,
        message: message,
        orderId: widget.orderId,
        orderNo: widget.orderNo,
      );
      if (!mounted) return;
      setState(() {
        _submitted = true;
        _sending = false;
      });
      Get.snackbar(
        'تم إرسال طلب التواصل',
        'وصل طلبك إلى فريق خدمة العملاء وسيتواصلون معك عبر الواتساب قريباً.',
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _sending = false);
      Get.snackbar('تعذر الإرسال', '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Container(
              padding: const EdgeInsets.all(10),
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
                    '💬 تواصل مع الدعم',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w900,
                      color: T.text,
                    ),
                  ),
                  Text(
                    'أرسل طلبك وسيرد عليك فريقنا مباشرة عبر الواتساب',
                    style: TextStyle(fontSize: 11.5, color: T.muted),
                  ),
                ],
              ),
            ),
            if (!widget.embedded)
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: Icon(Icons.close_rounded, color: T.muted),
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (_submitted)
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF10B981).withOpacity(0.1),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: const Color(0xFF10B981).withOpacity(0.35),
              ),
            ),
            child: Column(
              children: <Widget>[
                const Icon(Icons.check_circle_rounded,
                    color: Color(0xFF10B981), size: 38),
                const SizedBox(height: 8),
                Text(
                  'تم استلام طلب التواصل بنجاح!',
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 14,
                    color: T.text,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'تم إشعار فريق خدمة العملاء، وسيتواصل معك الموظف على رقمك عبر الواتساب.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: T.muted),
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: _openDirectWhatsApp,
                  icon: const Icon(Icons.chat_rounded, size: 18),
                  label: const Text('فتح واتساب الدعم مباشرة'),
                ),
                const SizedBox(height: 6),
                TextButton(
                  onPressed: () {
                    setState(() {
                      _submitted = false;
                      _msgCtrl.clear();
                    });
                  },
                  child: const Text('إرسال طلب آخر'),
                ),
              ],
            ),
          )
        else ...<Widget>[
          TextField(
            controller: _nameCtrl,
            decoration: const InputDecoration(
              labelText: 'الاسم الكامل',
              prefixIcon: Icon(Icons.person_outline_rounded),
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _phoneCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
              labelText: 'رقم الواتساب / الهاتف',
              hintText: '77xxxxxxx',
              prefixIcon: Icon(Icons.phone_outlined),
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _msgCtrl,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'وصف الاستفسار أو المشكلة',
              hintText: 'اكتب تفاصيل طلبك أو رقم الطلب إن وجد…',
              alignLabelWithHint: true,
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 14),
          ElevatedButton.icon(
            onPressed: _sending ? null : _submit,
            style: ElevatedButton.styleFrom(
              backgroundColor: T.primary,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 13),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            icon: _sending
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : Icon(_isSignedIn ? Icons.send_rounded : Icons.chat_rounded),
            label: Text(
              _sending
                  ? 'جارٍ الإرسال…'
                  : (_isSignedIn ? 'إرسال طلب التواصل' : 'التواصل عبر واتساب مباشرة'),
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
          if (_isSignedIn) ...<Widget>[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: _openDirectWhatsApp,
              icon: const Icon(Icons.open_in_new_rounded, size: 16),
              label: const Text('أو فتح واتساب الدعم مباشرة'),
            ),
          ],
        ],
      ],
    );

    if (widget.embedded) {
      return Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: T.border),
        ),
        child: content,
      );
    }

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 22),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
          border: Border.all(color: T.border),
        ),
        child: SingleChildScrollView(child: content),
      ),
    );
  }
}

/// شاشة مستقلة لتبويب «الدعم» تجمع زر وطلب التواصل + واتساب مباشر (بدون دردشة حية).
class ContactSupportView extends StatelessWidget {
  const ContactSupportView({super.key});

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          const ContactSupportSheet(embedded: true),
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
                  'معلومات التواصل السريع',
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 13.5,
                    color: T.text,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'يصل إشعار فوري لفريق خدمة العملاء فور إرسال طلبك، ويتم الرد والمتابعة عبر الواتساب الرسمي لمنصة يمن سيلو.',
                  style: TextStyle(fontSize: 12, color: T.muted, height: 1.5),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
