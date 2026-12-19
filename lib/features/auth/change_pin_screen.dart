import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/services/auth_worker_service.dart';
import '../../core/theme/app_theme.dart';

/// شاشة تغيير الرمز السري (PIN) أو إنشائه لأول مرة لمستخدمي Google.
class ChangePinScreen extends StatefulWidget {
  const ChangePinScreen({super.key});

  @override
  State<ChangePinScreen> createState() => _ChangePinScreenState();
}

class _ChangePinScreenState extends State<ChangePinScreen> {
  final _auth = Get.find<AuthService>();
  final _worker = AuthWorkerService();
  final _phoneCtrl = TextEditingController();
  final _oldPinCtrl = TextEditingController();
  final _newPinCtrl = TextEditingController();
  final _confirmPinCtrl = TextEditingController();

  bool _busy = false;
  String? _message;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    final String phone = (_auth.user.value?.phone ?? '').trim();
    if (phone.isNotEmpty) _phoneCtrl.text = phone;
  }

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _oldPinCtrl.dispose();
    _newPinCtrl.dispose();
    _confirmPinCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit(bool hasExistingPin) async {
    final String phone = AuthWorkerService.normalizePhone(_phoneCtrl.text);
    final String oldPin =
        AuthWorkerService.toLatinDigits(_oldPinCtrl.text).trim();
    final String newPin =
        AuthWorkerService.toLatinDigits(_newPinCtrl.text).trim();
    final String confirm =
        AuthWorkerService.toLatinDigits(_confirmPinCtrl.text).trim();

    if (phone.length < 9) {
      setState(() {
        _isError = true;
        _message = 'أدخل رقم هاتف صالح لحسابك أولاً.';
      });
      return;
    }
    if (hasExistingPin && !RegExp(r'^\d{4}$').hasMatch(oldPin)) {
      setState(() {
        _isError = true;
        _message = 'أدخل الرمز السري الحالي (4 أرقام).';
      });
      return;
    }
    if (!RegExp(r'^\d{4}$').hasMatch(newPin) || newPin != confirm) {
      setState(() {
        _isError = true;
        _message = 'الرمز الجديد يجب أن يكون 4 أرقام ومتطابقاً.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _message = null;
    });
    final AuthWorkerResponse res = hasExistingPin
        ? await _worker.changePin(
            oldPin: oldPin,
            newPin: newPin,
            confirmPin: confirm,
            phone: phone,
          )
        : await _worker.setNewPin(
            newPin: newPin,
            confirmPin: confirm,
            phone: phone,
            useSignedInSession: true,
          );
    if (!mounted) return;
    if (res.ok) {
      await _auth.refreshProfile();
      if (!mounted) return;
      setState(() {
        _busy = false;
        _isError = false;
        _message =
            'تم تحديث الرمز السري بنجاح ✓ وتم إبطال مفاتيح البصمة السابقة للأمان — يمكنك إعادة تفعيلها من الإعدادات.';
      });
    } else {
      setState(() {
        _busy = false;
        _isError = true;
        _message = res.error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool hasPin = _auth.user.value?.hasPin == true;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: Text(hasPin ? 'تغيير الرمز السري (PIN)' : 'إنشاء رمز سري (PIN)'),
        ),
        body: ListView(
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
                  TextField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'رقم الجوال المرتبط بالحساب',
                      prefixIcon: Icon(Icons.phone_outlined),
                    ),
                  ),
                  if (hasPin) ...<Widget>[
                    const SizedBox(height: 10),
                    TextField(
                      controller: _oldPinCtrl,
                      keyboardType: TextInputType.number,
                      obscureText: true,
                      inputFormatters: <TextInputFormatter>[
                        FilteringTextInputFormatter.digitsOnly,
                        LengthLimitingTextInputFormatter(4),
                      ],
                      decoration: const InputDecoration(
                        labelText: 'الرمز السري الحالي (4 أرقام)',
                        prefixIcon: Icon(Icons.lock_outline),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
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
                  const SizedBox(height: 10),
                  TextField(
                    controller: _confirmPinCtrl,
                    keyboardType: TextInputType.number,
                    obscureText: true,
                    inputFormatters: <TextInputFormatter>[
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(4),
                    ],
                    decoration: const InputDecoration(
                      labelText: 'تأكيد الرمز السري الجديد',
                      prefixIcon: Icon(Icons.verified_user_outlined),
                    ),
                  ),
                  if (_message != null) ...<Widget>[
                    const SizedBox(height: 12),
                    Text(
                      _message!,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: _isError
                            ? const Color(0xFFB91C1C)
                            : const Color(0xFF059669),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: _busy ? null : () => _submit(hasPin),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      minimumSize: const Size.fromHeight(48),
                    ),
                    child: _busy
                        ? const CircularProgressIndicator(
                            strokeWidth: 2, color: Colors.white)
                        : Text(hasPin ? 'تحديث الرمز السري' : 'حفظ الرمز السري'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
