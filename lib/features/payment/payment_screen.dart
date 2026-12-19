import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/config/payment_accounts.dart';
import '../../core/controllers/payment_controller.dart';
import '../../core/services/connectivity_service.dart';
import '../../core/models/currency.dart';
import '../../core/services/settings_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/seloo_cached_image.dart';
import '../policies/policies_screen.dart';

/// المرحلة 2 — «الدفع»: اختيار الحساب وإثبات الحوالة.
class PaymentScreen extends GetView<PaymentController> {
  const PaymentScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('الدفع')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _notice(),
          const SizedBox(height: 12),
          SectionCard(
            title: 'ملخص الفاتورة والدفع',
            child: Column(
              children: [
                MoneyRow(
                  label: 'الإجمالي',
                  value: formatMoney(
                    controller.payload.estimate.totalLocal,
                    controller.currency,
                  ),
                ),
                if (controller.walletUsedSar > 0)
                  MoneyRow(
                    label: 'خصم المحفظة',
                    value: '- ${formatMoney(controller.walletUsedLocal, controller.currency)}',
                    free: true,
                  ),
                const Divider(height: 16),
                MoneyRow(
                  label: 'المطلوب',
                  value: controller.totalLabel,
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Obx(() {
            final a = controller.deliveryAddress.value ?? controller.payload.address;
            return SectionCard(
              title: 'عنوان التوصيل قبل التأكيد',
              trailing: TextButton.icon(
                onPressed: controller.editDeliveryAddress,
                icon: const Icon(Icons.edit_location_alt_outlined, size: 17),
                label: const Text('تعديل العنوان'),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${a.label} — ${a.city}',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: T.text)),
                  const SizedBox(height: 3),
                  Text(a.fullAr, style: TextStyle(fontSize: 12, color: T.muted)),
                  const SizedBox(height: 2),
                  Text('${a.receiverName} · ${a.phone}',
                      style: TextStyle(fontSize: 11.5, color: T.muted)),
                ],
              ),
            );
          }),
          const SizedBox(height: 12),
          if (controller.isFullyCoveredByWallet)
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: const Color(0xFF059669).withOpacity(0.55),
                ),
              ),
              child: const Row(
                children: [
                  Icon(Icons.verified, color: Color(0xFF059669)),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'المبلغ مغطى بالكامل من رصيد محفظتك — اضغط «تأكيد الدفع» لإتمام الطلب فوراً.',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF065F46),
                      ),
                    ),
                  ),
                ],
              ),
            )
          else ...[
          SectionCard(
            title: 'طرق الدفع المتاحة',
            child: Obx(() => Column(
                  children: controller.accounts
                      .map((a) => _accountTile(a))
                      .toList(growable: false),
                )),
          ),
          const SizedBox(height: 12),
          Obx(() {
            final a = controller.selected.value;
            if (a == null) return const SizedBox.shrink();
            return _accountDetails(a);
          }),
          const SizedBox(height: 12),
          Obx(() {
            final t = controller.transfer.value;
            return SectionCard(
              title: 'بيانات الحوالة',
              trailing: TextButton(
                onPressed: controller.selected.value == null ? null : _openTransferSheet,
                child: Text(t == null ? 'إدخال البيانات' : 'تعديل'),
              ),
              child: t == null
                  ? const Text(
                      'لم تُدخل بيانات الحوالة بعد — سيُطلب منك اسم المرسل ورقم العملية.',
                      style: TextStyle(fontSize: 12, color: AppColors.muted),
                    )
                  : Column(
                      children: [
                        MoneyRow(label: 'اسم المرسل', value: t.senderName),
                        MoneyRow(label: 'رقم العملية', value: t.refNo),
                        if (t.note.isNotEmpty) MoneyRow(label: 'ملاحظة', value: t.note),
                        if (t.proofUrl.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Icon(Icons.verified_outlined, size: 16, color: T.success),
                              const SizedBox(width: 5),
                              Text('معاينة صورة الحوالة قبل التأكيد:',
                                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: T.success)),
                              const Spacer(),
                              TextButton.icon(
                                onPressed: controller.uploading.value ? null : controller.pickProof,
                                icon: const Icon(Icons.refresh, size: 15),
                                label: const Text('تغيير الصورة', style: TextStyle(fontSize: 11)),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          GestureDetector(
                            onTap: () => _zoomProof(context, t.proofUrl),
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(12),
                              child: _proofThumb(t.proofUrl, height: 170),
                            ),
                          ),
                        ],
                      ],
                    ),
            );
          }),
          ],
          const SizedBox(height: 14),
          Obx(() => Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: controller.acceptedTerms.value
                        ? T.primary.withOpacity(.6)
                        : T.border,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      controlAffinity: ListTileControlAffinity.leading,
                      value: controller.acceptedTerms.value,
                      onChanged: (bool? v) =>
                          controller.acceptedTerms.value = v ?? false,
                      title: const Text(
                        'أوافق على سياسة يمن سيلو',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsetsDirectional.only(start: 12, bottom: 4),
                      child: InkWell(
                        onTap: () => Get.to(() => const PoliciesScreen()),
                        child: Text(
                          'قراءة سياسة يمن سيلو وميثاقها كاملة',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: T.primary,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              )),
          const SizedBox(height: 100),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: Obx(() => ElevatedButton(
                onPressed: (controller.canConfirm && ConnectivityService.online)
                    ? controller.confirmPayment
                    : null,
                child: controller.busy.value
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : Text('تأكيد الدفع · ${controller.totalLabel}'),
              )),
        ),
      ),
    );
  }

  Widget _notice() => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppColors.accent.withOpacity(.12),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: AppColors.accent.withOpacity(.4)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.info_outline, color: AppColors.accent),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'الدفع يتم بتحويل يدوي: حوّل المبلغ إلى أحد الحسابات أدناه، ثم أدخل بيانات الحوالة '
                '(اسم المرسل ورقم العملية). تراجع المحاسبة الحوالة وتُفعّل الطلب بعد التأكيد — '
                'عادةً خلال ساعات العمل.',
                style: TextStyle(
                  fontSize: 12.5,
                  height: 1.7,
                  color: T.text.withOpacity(.85),
                ),
              ),
            ),
          ],
        ),
      );

  Widget _accountTile(PaymentAccount a) {
    return Obx(() {
      final active = controller.selected.value?.id == a.id;
      return Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () => controller.select(a),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: active ? AppColors.primary : T.border,
                width: active ? 1.6 : 1,
              ),
              color: active ? AppColors.primary.withOpacity(.05) : T.card,
            ),
            child: Row(
              children: [
                Icon(
                  active ? Icons.radio_button_checked : Icons.radio_button_off,
                  size: 20,
                  color: active ? AppColors.primary : T.muted,
                ),
                const SizedBox(width: 8),
                Container(
                  width: 6,
                  height: 40,
                  decoration: BoxDecoration(
                    color: a.brandColor,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                const SizedBox(width: 8),
                if (a.logoAsset.isEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                    decoration: BoxDecoration(
                      color: a.brandColor.withOpacity(.12),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      a.brandShortAr,
                      style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: a.brandColor),
                    ),
                  )
                else
                  Container(
                    width: 34,
                    height: 34,
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      color: T.card,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: T.border),
                    ),
                    child: ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: Image.asset(
                      a.logoAsset,
                      width: 30,
                      height: 30,
                      fit: BoxFit.contain,
                      errorBuilder: (_, __, ___) => Container(
                        padding:
                            const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                        decoration: BoxDecoration(
                          color: a.brandColor.withOpacity(.12),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          a.brandShortAr,
                          style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                              color: a.brandColor),
                        ),
                      ),
                    ),
                  ),
                  ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(a.titleAr,
                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                      Text(
                        '${a.bankAr} · ${a.primaryNumber}',
                        style: const TextStyle(fontSize: 12, color: AppColors.muted),
                      ),
                      Row(
                        children: <Widget>[
                          Icon(Icons.place_outlined,
                              size: 11, color: a.brandColor),
                          const SizedBox(width: 3),
                          Text(
                            a.regionAr,
                            style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: a.brandColor),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (active)
                  TextButton(
                    onPressed: () => controller.copyNumber(a.primaryNumber),
                    child: const Text('نسخ', style: TextStyle(fontSize: 12)),
                  ),
              ],
            ),
          ),
        ),
      );
    });
  }

  Widget _accountDetails(PaymentAccount a) {
    return SectionCard(
      title: 'تفاصيل الحساب',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ...a.numbers.map((n) => Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: T.soft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.account_balance_wallet_outlined,
                        size: 18, color: AppColors.primary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        n,
                        style: const TextStyle(
                          fontSize: 16,
                          letterSpacing: 1.2,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      onPressed: () => controller.copyNumber(n),
                      icon: const Icon(Icons.copy_rounded, size: 18),
                    ),
                  ],
                ),
              )),
          Text(
            a.noteAr +
                (a.id.contains('usd')
                    ? '\nسعر الدولار الآن: 1 دولار = '
                        '${Get.find<SettingsService>().settings.value.usdRateNorth.toStringAsFixed(0)} ريال (شمال) · '
                        '${Get.find<SettingsService>().settings.value.usdRateSouth.toStringAsFixed(0)} ريال (جنوب)'
                    : ''),
            style: const TextStyle(fontSize: 11.5, color: AppColors.muted),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Text('المبلغ المطلوب: ${controller.totalLabel}',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
            ],
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _openTransferSheet,
            icon: const Icon(Icons.receipt_long_outlined),
            label: const Text('إدخال بيانات الحوالة'),
          ),
        ],
      ),
    );
  }

  static Widget _proofThumb(String uri, {double height = 160}) {
    if (uri.startsWith('http')) {
      return SelooCachedImage(
        url: uri,
        height: height,
        width: double.infinity,
        fit: BoxFit.cover,
        errorWidget: Text('تعذر عرض الصورة',
            style: TextStyle(fontSize: 11, color: T.danger)),
      );
    }
    final comma = uri.indexOf(',');
    final b64 = comma >= 0 ? uri.substring(comma + 1) : uri;
    return Image.memory(
      base64Decode(b64),
      height: height,
      width: double.infinity,
      fit: BoxFit.cover,
      errorBuilder: (_, __, ___) => Text('تعذر عرض الصورة',
          style: TextStyle(fontSize: 11, color: T.danger)),
    );
  }

  void _zoomProof(BuildContext context, String uri) {
    Get.dialog(
      Dialog(
        backgroundColor: Colors.black,
        insetPadding: const EdgeInsets.all(12),
        child: Stack(
          children: [
            InteractiveViewer(
              child: Center(child: _proofThumb(uri, height: 480)),
            ),
            Positioned(
              top: 8,
              left: 8,
              child: IconButton(
                onPressed: () => Get.back(),
                icon: const Icon(Icons.close, color: Colors.white),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _openTransferSheet() {
    Get.bottomSheet(
      _TransferSheet(controller: controller),
      isScrollControlled: true,
      backgroundColor: T.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
    );
  }
}

/// نافذة «بيانات الحوالة»: المبلغ، اسم المرسل، رقم العملية، ملاحظة + إرسال.
class _TransferSheet extends StatelessWidget {
  final PaymentController controller;
  const _TransferSheet({required this.controller});

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.of(context).viewInsets.bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: const Color(0xFFDCE3E0),
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 14),
            const Text('بيانات الحوالة',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            const Text('تأكد من مطابقة المبلغ ورقم العملية — تُراجع المحاسبة كل حوالة.',
                style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
            const SizedBox(height: 16),
            TextField(
              controller: controller.amountCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(
                labelText: 'المبلغ المحوّل',
                helperText:
                    'المطلوب ${formatMoney(controller.requiredDueLocal, controller.currency)} — لا يُقبل أقل منه',
                suffixText: controller.currency.shortAr,
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller.senderCtrl,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'اسم المرسل',
                hintText: 'الاسم كما يظهر في الحوالة',
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller.refCtrl,
              textInputAction: TextInputAction.next,
              onChanged: controller.checkDuplicateRef,
              decoration: const InputDecoration(
                labelText: 'رقم العملية (اختياري)',
                hintText: 'إن لم يكن موجوداً اتركه فارغاً',
              ),
            ),
            Obx(() {
              final warn = controller.duplicateRefWarning.value;
              if (warn.isEmpty) return const SizedBox.shrink();
              return Container(
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: T.warning.withOpacity(.14),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: T.warning.withOpacity(.5)),
                ),
                child: Row(
                  children: [
                    Icon(Icons.warning_amber_rounded,
                        size: 18, color: T.warning),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        warn,
                        style: const TextStyle(
                            fontSize: 11, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              );
            }),
            const SizedBox(height: 12),
            TextField(
              controller: controller.noteCtrl,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'ملاحظة (اختياري)',
                hintText: 'اسم الفرع أو وقت التحويل',
              ),
            ),
            const SizedBox(height: 12),
            Obx(() => OutlinedButton.icon(
                  onPressed: controller.uploading.value ? null : controller.pickProof,
                  icon: controller.uploading.value
                      ? const SizedBox(
                          width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.add_photo_alternate_outlined),
                  label: Text(controller.proofAttached
                      ? 'تم إرفاق صورة الحوالة ✓'
                      : 'إرفاق صورة الحوالة (إلزامي)'),
                )),
            Obx(() {
              if (!controller.proofAttached) return const SizedBox.shrink();
              return Padding(
                padding: const EdgeInsets.only(top: 8),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: PaymentScreen._proofThumb(controller.proofDataUri, height: 150),
                ),
              );
            }),
            Obx(() {
              if (!controller.ocrDone.value) return const SizedBox.shrink();
              Widget row(bool ok, String label) => Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Row(
                      children: [
                        Icon(ok ? Icons.check_circle : Icons.cancel,
                            size: 15,
                            color: ok ? AppColors.success : AppColors.danger),
                        const SizedBox(width: 6),
                        Text('$label: ${ok ? 'مطابق' : 'غير مطابق'}',
                            style: TextStyle(
                                fontSize: 11.5,
                                color: ok ? AppColors.success : AppColors.danger)),
                      ],
                    ),
                  );
              return Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('مطابقة الصورة مع البيانات المدخلة',
                        style: TextStyle(
                            fontSize: 12, fontWeight: FontWeight.w700)),
                    row(controller.ocrAmountOk.value, 'المبلغ'),
                    row(controller.ocrNameOk.value, 'اسم المرسل'),
                    if (controller.refCtrl.text.trim().length >= 4)
                      row(controller.ocrRefOk.value, 'رقم العملية'),
                    row(controller.ocrDateOk.value, 'تاريخ اليوم'),
                    const SizedBox(height: 4),
                    const Text('النتائج إرشادية — المحاسبة تراجع الصورة',
                        style: TextStyle(fontSize: 10, color: AppColors.muted)),
                  ],
                ),
              );
            }),
            const SizedBox(height: 16),
            Obx(() => ElevatedButton(
              onPressed: ConnectivityService.online ? controller.saveTransfer : null,
              child: Text(ConnectivityService.online ? 'إرسال' : 'بانتظار الاتصال'),
            )),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  }
}
