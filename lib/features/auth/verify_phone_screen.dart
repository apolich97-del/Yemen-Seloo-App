import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/services/auth_service.dart';
import '../../core/services/auth_worker_service.dart';
import '../../core/theme/app_theme.dart';

/// شاشة توثيق رقم الهاتف (يدوي عبر واتساب + آلي عبر Cloud API إذا كان مفعلاً فقط).
class VerifyPhoneScreen extends StatefulWidget {
  const VerifyPhoneScreen({super.key});

  @override
  State<VerifyPhoneScreen> createState() => _VerifyPhoneScreenState();
}

class _VerifyPhoneScreenState extends State<VerifyPhoneScreen> {
  final _auth = Get.find<AuthService>();
  final _worker = AuthWorkerService();
  final _otpCtrl = TextEditingController();

  PhoneVerificationConfig _cfg = PhoneVerificationConfig.defaults;
  bool _loadingCfg = true;
  bool _busy = false;
  bool _otpSent = false;
  String? _statusMessage;

  static const String _supportWhatsApp = '967770000000';

  @override
  void initState() {
    super.initState();
    _loadConfig();
  }

  @override
  void dispose() {
    _otpCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadConfig() async {
    await _auth.refreshProfile();
    final PhoneVerificationConfig cfg =
        await _worker.fetchPhoneVerificationConfig();
    if (!mounted) return;
    setState(() {
      _cfg = cfg;
      _loadingCfg = false;
    });
  }

  Future<void> _openWhatsAppManual() async {
    final AppUser? u = _auth.user.value;
    final String name = (u?.displayName ?? '').isNotEmpty
        ? u!.displayName
        : 'عميل يمن سيلو';
    final String phone = (u?.phone ?? '').trim();
    final String code = (u?.verifyCode ?? '').trim().isNotEmpty
        ? u!.verifyCode
        : '----';
    final String text =
        'مرحباً يمن سيلو، أرغب بتوثيق رقم هاتفي:\nالاسم: $name\nالرقم: $phone\nكود التوثيق: $code';
    final Uri uri = Uri.parse(
      'https://wa.me/$_supportWhatsApp?text=${Uri.encodeComponent(text)}',
    );
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _requestOtp() async {
    setState(() {
      _busy = true;
      _statusMessage = null;
    });
    final AuthWorkerResponse res = await _worker.requestPhoneOtp();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (res.ok) {
        _otpSent = true;
        _statusMessage = 'تم إرسال رمز التحقق عبر واتساب (صالح 5 دقائق).';
      } else {
        _statusMessage = res.error;
      }
    });
  }

  Future<void> _verifyOtp() async {
    final String code = AuthWorkerService.toLatinDigits(_otpCtrl.text).trim();
    if (code.length < 4) {
      setState(() => _statusMessage = 'أدخل رمز التحقق كاملاً.');
      return;
    }
    setState(() {
      _busy = true;
      _statusMessage = null;
    });
    final AuthWorkerResponse res = await _worker.verifyPhoneOtp(code);
    if (!mounted) return;
    if (res.ok) {
      await _auth.refreshProfile();
      if (!mounted) return;
      setState(() {
        _busy = false;
        _statusMessage = 'تم توثيق رقمك بنجاح ✓ وتفعيل هدية الانطلاق (48 ساعة)!';
      });
    } else {
      setState(() {
        _busy = false;
        _statusMessage = res.error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(title: const Text('توثيق رقم الهاتف')),
        body: Obx(() {
          final AppUser? u = _auth.user.value;
          final bool verified = u?.phoneVerified == true;
          final String verifyCode = (u?.verifyCode ?? '').trim();

          return ListView(
            padding: const EdgeInsets.all(16),
            children: <Widget>[
              if (verified)
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: const Color(0xFF6EE7B7)),
                  ),
                  child: const Row(
                    children: <Widget>[
                      Icon(Icons.verified_rounded,
                          color: Color(0xFF059669), size: 28),
                      SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          'رقم هاتفك موثق بنجاح — يمكنك استخدام الماسح الذكي والمحفظة وهدية الانطلاق والدفع الآجل.',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF065F46),
                          ),
                        ),
                      ),
                    ],
                  ),
                )
              else ...<Widget>[
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: T.card,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: T.border),
                  ),
                  child: Column(
                    children: <Widget>[
                      const Icon(Icons.mark_chat_read_outlined,
                          size: 40, color: AppColors.primary),
                      const SizedBox(height: 10),
                      const Text(
                        'كود التوثيق الخاص بك',
                        style: TextStyle(
                            fontSize: 14, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 26, vertical: 12),
                        decoration: BoxDecoration(
                          color: AppColors.primary.withOpacity(0.08),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                              color: AppColors.primary.withOpacity(0.3)),
                        ),
                        child: SelectableText(
                          verifyCode.isEmpty ? 'قيد الإصدار' : verifyCode,
                          style: const TextStyle(
                            fontSize: 28,
                            letterSpacing: 6,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'يمكنك التصفح والطلب بحوالة الكريمي الآن، وبعد توثيق الرقم تُفتح المحفظة والماسح الذكي وهدية الانطلاق لمدة 48 ساعة.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                            fontSize: 12, height: 1.6, color: T.muted),
                      ),
                      const SizedBox(height: 16),
                      if (_cfg.manualVerificationEnabled)
                        SizedBox(
                          width: double.infinity,
                          height: 48,
                          child: ElevatedButton.icon(
                            onPressed: _openWhatsAppManual,
                            icon: const Icon(Icons.chat_rounded),
                            label: const Text('توثيق عبر واتساب'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF16A34A),
                              foregroundColor: Colors.white,
                            ),
                          ),
                        ),
                      if (!_loadingCfg && _cfg.autoPhoneOtpEnabled) ...<Widget>[
                        const SizedBox(height: 12),
                        const Divider(),
                        const SizedBox(height: 8),
                        SizedBox(
                          width: double.infinity,
                          height: 46,
                          child: OutlinedButton.icon(
                            onPressed: _busy ? null : _requestOtp,
                            icon: const Icon(Icons.sms_outlined),
                            label: const Text('إرسال رمز التحقق عبر واتساب'),
                          ),
                        ),
                        if (_otpSent) ...<Widget>[
                          const SizedBox(height: 12),
                          TextField(
                            controller: _otpCtrl,
                            keyboardType: TextInputType.number,
                            inputFormatters: <TextInputFormatter>[
                              FilteringTextInputFormatter.digitsOnly,
                              LengthLimitingTextInputFormatter(6),
                            ],
                            decoration: const InputDecoration(
                              labelText: 'أدخل رمز التحقق',
                              prefixIcon: Icon(Icons.lock_clock_outlined),
                            ),
                          ),
                          const SizedBox(height: 10),
                          SizedBox(
                            width: double.infinity,
                            height: 46,
                            child: ElevatedButton(
                              onPressed: _busy ? null : _verifyOtp,
                              child: const Text('تأكيد الرمز'),
                            ),
                          ),
                        ],
                      ],
                      if (_statusMessage != null) ...<Widget>[
                        const SizedBox(height: 12),
                        Text(
                          _statusMessage!,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                            color: _statusMessage!.contains('بنجاح')
                                ? const Color(0xFF059669)
                                : const Color(0xFFB91C1C),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                TextButton.icon(
                  onPressed: _loadConfig,
                  icon: const Icon(Icons.refresh),
                  label: const Text('تحديث حالة التوثيق'),
                ),
              ],
            ],
          );
        }),
      ),
    );
  }
}
