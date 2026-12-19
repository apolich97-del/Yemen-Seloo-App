import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/services/auth_worker_service.dart';
import '../../core/theme/app_theme.dart';
import 'change_pin_screen.dart';

/// شاشة استعادة الرمز السري (PIN) بدون رقم هوية: بصمة / جوجل / مطابقة ذكية / رمز مؤقت 3 دقائق.
class ForgotPinScreen extends StatefulWidget {
  const ForgotPinScreen({super.key});

  @override
  State<ForgotPinScreen> createState() => _ForgotPinScreenState();
}

class _ForgotPinScreenState extends State<ForgotPinScreen> {
  final _worker = AuthWorkerService();
  final _auth = Get.find<AuthService>();

  final _phoneCtrl = TextEditingController(text: '+967');
  final _nameCtrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  final _orderNoCtrl = TextEditingController();
  final _orderAmountCtrl = TextEditingController();
  final _tempPinCtrl = TextEditingController();
  final _newPinCtrl = TextEditingController();
  final _confirmPinCtrl = TextEditingController();

  bool _busy = false;
  bool _tempPinIssued = false;
  String? _status;
  bool _isError = false;

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _nameCtrl.dispose();
    _cityCtrl.dispose();
    _addressCtrl.dispose();
    _orderNoCtrl.dispose();
    _orderAmountCtrl.dispose();
    _tempPinCtrl.dispose();
    _newPinCtrl.dispose();
    _confirmPinCtrl.dispose();
    super.dispose();
  }

  Future<void> _resetByBiometric() async {
    setState(() {
      _busy = true;
      _status = null;
    });
    final AuthWorkerResponse res = await _worker.signinWithBiometric();
    if (!mounted) return;
    if (!res.ok) {
      setState(() {
        _busy = false;
        _isError = true;
        _status = res.error;
      });
      return;
    }
    final String token = (res.data['customToken'] ?? '').toString();
    if (token.isNotEmpty) {
      await _auth.signInWithCustomTokenFromWorker(token);
    }
    if (!mounted) return;
    setState(() => _busy = false);
    Get.off(() => const ChangePinScreen());
  }

  Future<void> _resetByGoogle() async {
    setState(() {
      _busy = true;
      _status = null;
    });
    await _auth.signInWithGoogle();
    if (!mounted) return;
    setState(() => _busy = false);
    if (_auth.isSignedIn) {
      Get.off(() => const ChangePinScreen());
    } else if (_auth.error.value.isNotEmpty) {
      setState(() {
        _isError = true;
        _status = _auth.error.value;
      });
    }
  }

  Future<void> _verifySmartMatch() async {
    setState(() {
      _busy = true;
      _status = null;
    });
    final AuthWorkerResponse res = await _worker.smartResetVerify(
      phone: _phoneCtrl.text,
      fullName: _nameCtrl.text,
      city: _cityCtrl.text,
      address: _addressCtrl.text,
      lastOrderNo: _orderNoCtrl.text,
      lastOrderAmountSar: _orderAmountCtrl.text,
    );
    if (!mounted) return;
    if (!res.ok) {
      setState(() {
        _busy = false;
        _isError = true;
        _status = res.error;
      });
      return;
    }
    if (res.data['autoApproved'] == true) {
      final String tp = (res.data['tempPin'] ?? '').toString();
      _tempPinCtrl.text = tp;
      setState(() {
        _busy = false;
        _tempPinIssued = true;
        _isError = false;
        _status =
            'تم التحقق بنجاح! رمزك المؤقت صالح 3 دقائق — أدخل الرمز الجديد أدناه فوراً.';
      });
    } else {
      setState(() {
        _busy = false;
        _isError = false;
        _status = (res.data['message'] ??
                'تم رفع طلب استعادة الرمز إلى خدمة العملاء للمراجعة.')
            .toString();
      });
    }
  }

  Future<void> _submitNewPin() async {
    final String newPin =
        AuthWorkerService.toLatinDigits(_newPinCtrl.text).trim();
    final String confirm =
        AuthWorkerService.toLatinDigits(_confirmPinCtrl.text).trim();
    if (!RegExp(r'^\d{4}$').hasMatch(newPin) || newPin != confirm) {
      setState(() {
        _isError = true;
        _status = 'يجب أن يكون الرمز الجديد 4 أرقام ومتطابقاً.';
      });
      return;
    }
    setState(() {
      _busy = true;
      _status = null;
    });
    final AuthWorkerResponse res = await _worker.setNewPin(
      phone: _phoneCtrl.text,
      tempPin: _tempPinCtrl.text,
      newPin: newPin,
      confirmPin: confirm,
    );
    if (!mounted) return;
    setState(() {
      _busy = false;
      _isError = !res.ok;
      _status = res.ok
          ? 'تم تعيين الرمز السري الجديد بنجاح ✓ يمكنك الآن تسجيل الدخول.'
          : res.error;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(title: const Text('استعادة الرمز السري (PIN)')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: <Widget>[
            // Quick recovery options
            Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _resetByBiometric,
                    icon: const Icon(Icons.fingerprint_rounded),
                    label: const Text('بالبصمة'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _busy ? null : _resetByGoogle,
                    icon: const Icon(Icons.g_mobiledata_rounded),
                    label: const Text('بحساب جوجل'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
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
                  const Text(
                    'المطابقة الذكية (بدون رقم هوية)',
                    style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w900),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'رقم الجوال *',
                      prefixIcon: Icon(Icons.phone_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'الاسم الكامل *',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _cityCtrl,
                    decoration: const InputDecoration(
                      labelText: 'المدينة',
                      prefixIcon: Icon(Icons.location_city_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _addressCtrl,
                    decoration: const InputDecoration(
                      labelText: 'العنوان',
                      prefixIcon: Icon(Icons.home_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _orderNoCtrl,
                    decoration: const InputDecoration(
                      labelText: 'رقم آخر طلب (إن وُجد)',
                      prefixIcon: Icon(Icons.receipt_long_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _orderAmountCtrl,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'أو مبلغ آخر طلب بالر.س (± 5 ر.س)',
                      prefixIcon: Icon(Icons.payments_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: _busy ? null : _verifySmartMatch,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                    ),
                    child: const Text('التحقق وإرسال الطلب'),
                  ),
                  const Divider(height: 28),
                  const Text(
                    'لدي رمز مؤقت (من التحقق الذكي أو واتساب خدمة العملاء)',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _tempPinCtrl,
                    keyboardType: TextInputType.number,
                    inputFormatters: <TextInputFormatter>[
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(4),
                    ],
                    decoration: InputDecoration(
                      labelText: _tempPinIssued
                          ? 'الرمز المؤقت (صالح 3 دقائق)'
                          : 'الرمز المؤقت (4 أرقام)',
                      prefixIcon: const Icon(Icons.timer_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _newPinCtrl,
                    keyboardType: TextInputType.number,
                    obscureText: true,
                    inputFormatters: <TextInputFormatter>[
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(4),
                    ],
                    decoration: const InputDecoration(
                      labelText: 'الرمز السري الجديد (4 أرقام)',
                      prefixIcon: Icon(Icons.pin_outlined),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _confirmPinCtrl,
                    keyboardType: TextInputType.number,
                    obscureText: true,
                    inputFormatters: <TextInputFormatter>[
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(4),
                    ],
                    decoration: const InputDecoration(
                      labelText: 'تأكيد الرمز الجديد',
                      prefixIcon: Icon(Icons.verified_user_outlined),
                    ),
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: _busy ? null : _submitNewPin,
                    child: const Text('حفظ الرمز السري الجديد'),
                  ),
                  if (_status != null) ...<Widget>[
                    const SizedBox(height: 12),
                    Text(
                      _status!,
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
