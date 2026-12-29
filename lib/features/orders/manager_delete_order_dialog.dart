import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/models/currency.dart';
import '../../core/models/order.dart';
import '../../core/services/auth_service.dart';
import '../../core/services/order_service.dart';
import '../../core/theme/app_theme.dart';

/// التحقق الصارم من صلاحية الحذف النهائي: المدير الأعلى فقط (admin / owner / manager).
bool canManagerDeleteOrders() {
  if (!Get.isRegistered<AuthService>()) return false;
  final auth = Get.find<AuthService>();
  if (auth.isManager) return true;
  final u = auth.user.value;
  if (u == null) return false;
  return u.role == 'admin' || u.roles.contains('admin');
}

enum _DeleteChoice { cancel, deleteDirect, refundThenDelete }

/// حوار موحّد لأرشفة وحذف الطلب (بما فيها الطلبات المدفوعة) للمدير الأعلى فقط.
/// يعرض خيارين للطلبات المدفوعة:
/// 1) حذف مباشر مع الأرشفة
/// 2) استرداد المبلغ لمحفظة العميل أولاً ثم الحذف (عند وجود مدفوعات محلية قابلة للاسترداد).
Future<bool> showManagerDeleteOrderDialog(Order o) async {
  if (!canManagerDeleteOrders()) {
    Get.snackbar('غير مصرح', 'هذا الإجراء متاح للمدير الأعلى فقط.');
    return false;
  }

  final bool isPaid = o.paidTotalLocal > 0.009 || o.walletUsedSar > 0.009;
  final bool canWalletRefund = o.paidTotalLocal > 0.009 &&
      !o.userId.startsWith('external_') &&
      o.refundStatus != 'completed' &&
      o.refundStatus != 'ready_to_transfer';

  final reasonCtrl = TextEditingController();
  final _DeleteChoice? choice = await Get.dialog<_DeleteChoice>(
    AlertDialog(
      title: Text(
        isPaid ? 'تحذير: حذف طلب مدفوع' : 'أرشفة وحذف الطلب؟',
        style: TextStyle(
          fontWeight: FontWeight.bold,
          color: isPaid ? AppColors.danger : null,
        ),
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'سيُؤرشف الطلب ${o.orderNo} في سجل المحذوفات والتدقيق قبل إزالته نهائياً مع الاحتفاظ برقم الطلب محجوزاً.',
              style: const TextStyle(fontSize: 12),
            ),
            if (isPaid) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.danger.withOpacity(0.08),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: AppColors.danger.withOpacity(0.35),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'هذا الطلب يحتوي على مبالغ مدفوعة — سيُسجَّل الحذف في سجل الأمان (security_logs).',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.bold,
                        color: AppColors.danger,
                      ),
                    ),
                    const SizedBox(height: 4),
                    if (o.paidTotalLocal > 0.009)
                      Text(
                        'المدفوع المحلي: ${o.paidTotalLocal.toStringAsFixed(2)} ${o.currency.shortAr}',
                        style: const TextStyle(fontSize: 11.5),
                      ),
                    if (o.walletUsedSar > 0.009)
                      Text(
                        'مستخدم من المحفظة: ${o.walletUsedSar.toStringAsFixed(2)} ر.س',
                        style: const TextStyle(fontSize: 11.5),
                      ),
                    if (!canWalletRefund && o.paidTotalLocal > 0.009)
                      const Padding(
                        padding: EdgeInsets.only(top: 4),
                        child: Text(
                          'ملاحظة: الاسترداد التلقائي للمحفظة غير متاح (عميل خارجي أو تم الاسترداد مسبقاً).',
                          style: TextStyle(fontSize: 11),
                        ),
                      ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 10),
            TextField(
              controller: reasonCtrl,
              decoration: const InputDecoration(
                labelText: 'سبب الحذف (اختياري)',
                isDense: true,
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Get.back(result: _DeleteChoice.cancel),
          child: const Text('إلغاء'),
        ),
        if (isPaid && canWalletRefund)
          ElevatedButton(
            onPressed: () => Get.back(result: _DeleteChoice.refundThenDelete),
            child: const Text('استرداد للمحفظة ثم الحذف'),
          ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: AppColors.danger,
            foregroundColor: Colors.white,
          ),
          onPressed: () => Get.back(result: _DeleteChoice.deleteDirect),
          child: Text(isPaid ? 'حذف مباشر مع الأرشفة' : 'حذف وأرشفة'),
        ),
      ],
    ),
  );

  final String reason = reasonCtrl.text.trim();
  reasonCtrl.dispose();

  if (choice == null || choice == _DeleteChoice.cancel) return false;

  try {
    await Get.find<OrderService>().managerArchiveAndDeleteOrder(
      o,
      reason: reason,
      refundToWalletFirst: choice == _DeleteChoice.refundThenDelete,
    );
    Get.snackbar(
      'تم الحذف والأرشفة',
      choice == _DeleteChoice.refundThenDelete
          ? 'تم استرداد المبلغ لمحفظة العميل ثم أرشفة وحذف الطلب ${o.orderNo}'
          : 'أُزيل الطلب ${o.orderNo} وحُفظت نسخته في الأرشيف',
    );
    return true;
  } catch (e) {
    Get.snackbar('تعذر الحذف', '$e');
    return false;
  }
}
