import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/services/auth_worker_service.dart';
import '../../core/theme/app_theme.dart';

/// شاشة تفعيل/إلغاء الدخول والدفع بالبصمة عبر مفتاح مشفّر في flutter_secure_storage.
class BiometricSettingsScreen extends StatefulWidget {
  const BiometricSettingsScreen({super.key});

  @override
  State<BiometricSettingsScreen> createState() =>
      _BiometricSettingsScreenState();
}

class _BiometricSettingsScreenState extends State<BiometricSettingsScreen> {
  final _worker = AuthWorkerService();
  final _auth = Get.find<AuthService>();
  final _pinCtrl = TextEditingController();

  BiometricAvailability? _availability;
  bool _loading = true;
  bool _busy = false;
  String? _message;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _pinCtrl.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    final BiometricAvailability avail =
        await _worker.checkBiometricAvailability();
    if (!mounted) return;
    setState(() {
      _availability = avail;
      _loading = false;
    });
  }

  Future<void> _enable() async {
    final String pin = AuthWorkerService.toLatinDigits(_pinCtrl.text).trim();
    if (!RegExp(r'^\d{4}$').hasMatch(pin)) {
      setState(() {
        _isError = true;
        _message = 'أدخل الرمز السري (PIN) من 4 أرقام لتفعيل البصمة.';
      });
      return;
    }
    setState(() {
      _busy = true;
      _message = null;
    });
    final bool okLocal = await _worker.authenticateLocally(
      'تحقق بالبصمة لتفعيل الدخول الآمن في يمن سيلو',
    );
    if (!okLocal) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _isError = true;
        _message = 'تعذر التحقق بالبصمة على الجهاز.';
      });
      return;
    }
    final AuthWorkerResponse res = await _worker.enableBiometric(pin: pin);
    if (!mounted) return;
    if (res.ok) {
      _pinCtrl.clear();
      await _auth.refreshProfile();
      await _refresh();
      if (!mounted) return;
      setState(() {
        _busy = false;
        _isError = false;
        _message = 'تم تفعيل البصمة بنجاح ✓ (لا تُرسل بصمتك للسيرفر أبداً).';
      });
    } else {
      setState(() {
        _busy = false;
        _isError = true;
        _message = res.error;
      });
    }
  }

  Future<void> _disable() async {
    setState(() {
      _busy = true;
      _message = null;
    });
    final AuthWorkerResponse res = await _worker.revokeBiometric();
    if (!mounted) return;
    await _auth.refreshProfile();
    await _refresh();
    if (!mounted) return;
    setState(() {
      _busy = false;
      _isError = !res.ok;
      _message = res.ok
          ? 'تم تعطيل وإبطال مفتاح البصمة من الخادم والجهاز.'
          : res.error;
    });
  }

  @override
  Widget build(BuildContext context) {
    final BiometricAvailability? avail = _availability;
    final bool enabled = avail?.hasSavedSecret == true;

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(title: const Text('إعدادات البصمة والأمان')),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: const EdgeInsets.all(16),
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: T.card,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: T.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        const Icon(Icons.fingerprint_rounded,
                            size: 48, color: AppColors.primary),
                        const SizedBox(height: 10),
                        const Text(
                          'حماية الدخول والمحفظة بالبصمة',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w900),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'تعمل البصمة محلياً على جهازك فقط لفتح مفتاح تشفير عشوائي محفوظ داخل التخزين الآمن — لا تُغادر بيانات بصمتك هاتفك أبداً.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                              fontSize: 12, height: 1.6, color: T.muted),
                        ),
                        const SizedBox(height: 16),
                        if (avail != null && !avail.available)
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFFBEB),
                              borderRadius: BorderRadius.circular(12),
                              border:
                                  Border.all(color: const Color(0xFFFCD34D)),
                            ),
                            child: Text(
                              avail.reason,
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFF92400E),
                              ),
                            ),
                          )
                        else if (enabled) ...<Widget>[
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFECFDF5),
                              borderRadius: BorderRadius.circular(12),
                              border:
                                  Border.all(color: const Color(0xFF6EE7B7)),
                            ),
                            child: const Text(
                              'البصمة مفعّلة حالياً على هذا الجهاز ✓',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                color: Color(0xFF065F46),
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),
                          OutlinedButton.icon(
                            onPressed: _busy ? null : _disable,
                            icon: const Icon(Icons.link_off_rounded,
                                color: Color(0xFFB91C1C)),
                            label: const Text(
                              'تعطيل وإبطال البصمة',
                              style: TextStyle(color: Color(0xFFB91C1C)),
                            ),
                          ),
                        ] else ...<Widget>[
                          TextField(
                            controller: _pinCtrl,
                            keyboardType: TextInputType.number,
                            obscureText: true,
                            inputFormatters: <TextInputFormatter>[
                              FilteringTextInputFormatter.digitsOnly,
                              LengthLimitingTextInputFormatter(4),
                            ],
                            decoration: const InputDecoration(
                              labelText: 'تأكيد PIN (4 أرقام) أو إنشاء PIN جديد',
                              prefixIcon: Icon(Icons.pin_outlined),
                            ),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton.icon(
                            onPressed: _busy ? null : _enable,
                            icon: const Icon(Icons.fingerprint_rounded),
                            label: const Text('تفعيل البصمة الآن'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              foregroundColor: Colors.white,
                              minimumSize: const Size.fromHeight(48),
                            ),
                          ),
                        ],
                        if (_message != null) ...<Widget>[
                          const SizedBox(height: 12),
                          Text(
                            _message!,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                              color: _isError
                                  ? const Color(0xFFB91C1C)
                                  : const Color(0xFF059669),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}
