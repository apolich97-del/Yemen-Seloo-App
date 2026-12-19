import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/services/auth_worker_service.dart';
import 'verify_phone_screen.dart';

/// نافذة إضافة/تعديل رقم الهاتف لمستخدمي Google عبر auth_worker (/set-phone).
Future<void> showEditPhoneDialog(BuildContext context) async {
  final auth = Get.find<AuthService>();
  final worker = AuthWorkerService();
  final current = (auth.user.value?.phone ?? '').trim();
  final ctrl = TextEditingController(text: current.isNotEmpty ? current : '+967');
  bool busy = false;
  String? errText;

  await showDialog<void>(
    context: context,
    barrierDismissible: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setLocal) {
        Future<void> save() async {
          final normalized = AuthWorkerService.normalizePhone(ctrl.text);
          if (normalized.replaceAll('+', '').length < 9) {
            setLocal(() => errText = 'أدخل رقم هاتف يمني صحيحاً.');
            return;
          }
          setLocal(() {
            busy = true;
            errText = null;
          });
          final res = await worker.setPhone(normalized);
          if (!ctx.mounted) return;
          if (!res.ok) {
            setLocal(() {
              busy = false;
              errText = res.error.isNotEmpty
                  ? res.error
                  : 'تعذر حفظ رقم الهاتف، حاول مجدداً.';
            });
            return;
          }
          await auth.refreshProfile();
          if (!ctx.mounted) return;
          Navigator.of(ctx).pop();
          Get.to(() => const VerifyPhoneScreen());
        }

        return Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('إضافة / تعديل رقم الهاتف'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                const Text(
                  'عند تحديث رقم الهاتف سيتم إصدار كود توثيق جديد وإعادة توجيهك لشاشة التوثيق عبر واتساب.',
                  style: TextStyle(fontSize: 12, height: 1.5),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: ctrl,
                  keyboardType: TextInputType.phone,
                  textDirection: TextDirection.ltr,
                  decoration: const InputDecoration(
                    labelText: 'رقم الهاتف / واتساب',
                    hintText: '+9677xxxxxxxx',
                    prefixIcon: Icon(Icons.phone_outlined),
                  ),
                ),
                if (errText != null) ...<Widget>[
                  const SizedBox(height: 8),
                  Text(
                    errText!,
                    style: const TextStyle(
                      fontSize: 12,
                      color: Color(0xFFB91C1C),
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ],
            ),
            actions: <Widget>[
              TextButton(
                onPressed: busy ? null : () => Navigator.of(ctx).pop(),
                child: const Text('إلغاء'),
              ),
              ElevatedButton(
                onPressed: busy ? null : save,
                child: busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('حفظ ومتابعة التوثيق'),
              ),
            ],
          ),
        );
      },
    ),
  );
  ctrl.dispose();
}
