import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart' hide Order;
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image_picker/image_picker.dart';

import '../../features/cart/application/cart_counter.dart';
import '../config/payment_accounts.dart';
import '../models/currency.dart';
import '../../features/orders/order_confirmed_screen.dart';
import '../../features/auth/forgot_pin_screen.dart';
import '../services/auth_service.dart';
import '../services/auth_worker_service.dart';
import '../models/cart.dart';
import '../models/order.dart';
import '../routes/app_routes.dart';
import '../services/order_documents.dart';
import '../services/order_service.dart';
import 'checkout_controller.dart';

/// بيانات الحوالة كما يدخلها العميل في نافذة «بيانات الحوالة».
class TransferDraft {
  final double amount;
  final String senderName;
  final String refNo;
  final String note;
  final String proofUrl;

  const TransferDraft({
    required this.amount,
    required this.senderName,
    required this.refNo,
    this.note = '',
    required this.proofUrl,
  });
}

class PaymentController extends GetxController {
  final _orders = Get.find<OrderService>();
  final _auth = Get.find<AuthService>();
  final _authWorker = AuthWorkerService();
  final _cart = Get.find<CartRepository>();
  final _cartCounter = Get.find<CartCounter>();

  late final CheckoutPayload payload;
  final accounts = <PaymentAccount>[].obs;
  final selected = Rxn<PaymentAccount>();
  final transfer = Rxn<TransferDraft>();
  final deliveryAddress = Rxn<Address>();
  final busy = false.obs;
  final uploading = false.obs;
  final acceptedTerms = false.obs;

  final amountCtrl = TextEditingController();
  final senderCtrl = TextEditingController();
  final refCtrl = TextEditingController();
  final noteCtrl = TextEditingController();

  @override
  void onInit() {
    super.onInit();
    payload = Get.arguments as CheckoutPayload;
    deliveryAddress.value = payload.address;
    accounts.assignAll(accountsForCurrency(payload.currency));
    amountCtrl.text = requiredDueLocal
        .toStringAsFixed(payload.currency.decimals == 0 ? 0 : 2);
    if (accounts.length == 1) selected.value = accounts.first;
  }

  @override
  void onClose() {
    amountCtrl.dispose();
    senderCtrl.dispose();
    refCtrl.dispose();
    noteCtrl.dispose();
    super.onClose();
  }

  AppCurrency get currency => payload.currency;
  bool get isDeferred => payload.paymentPlan == 'half_deferred';
  double get walletUsedSar =>
      payload.walletUseSar.clamp(0.0, payload.estimate.totalSar);
  double get walletUsedLocal => walletUsedSar > 0
      ? roundMoney(walletUsedSar * payload.estimate.rate, currency)
          .clamp(0.0, payload.estimate.totalLocal)
      : 0.0;
  double get netTotalLocal =>
      (payload.estimate.totalLocal - walletUsedLocal).clamp(0.0, double.infinity);
  double get requiredDueLocal => isDeferred
      ? roundMoney(netTotalLocal * (payload.upfrontPercent / 100), currency)
      : netTotalLocal;
  bool get isFullyCoveredByWallet =>
      requiredDueLocal <= 0.01 && walletUsedSar > 0;
  String get totalLabel => formatMoney(requiredDueLocal, currency);
  bool get proofAttached => proofImage.value.isNotEmpty;

  /// تحذير فوري عند اكتشاف رقم مرجع حوالة مكرر في طلب سابق.
  final duplicateRefWarning = ''.obs;

  Future<void> checkDuplicateRef(String raw) async {
    final clean = raw.trim();
    if (clean.length < 4) {
      duplicateRefWarning.value = '';
      return;
    }
    final dupOrderNo = await _orders.findDuplicateTransferRef(clean);
    duplicateRefWarning.value = dupOrderNo == null
        ? ''
        : 'تنبيه: رقم المرجع هذا استُخدم سابقاً في الطلب $dupOrderNo — تأكد من عدم تكرار الحوالة.';
  }

  /// صورة الحوالة كـ data URI لعرضها للمستخدم قبل الإرسال.
  String get proofDataUri => proofImage.value;

  bool get canConfirm =>
      acceptedTerms.value &&
      (isFullyCoveredByWallet ||
          (transfer.value != null &&
              transfer.value!.proofUrl.isNotEmpty &&
              transfer.value!.amount + 0.01 >= requiredDueLocal)) &&
      !busy.value;

  void select(PaymentAccount a) => selected.value = a;

  final proofImage = ''.obs;
  final ocrDone = false.obs;
  final ocrAmountOk = false.obs;
  final ocrRefOk = false.obs;
  final ocrDateOk = false.obs;
  final ocrNameOk = false.obs;
  String _ocrRaw = '';
  TextRecognizer? _recognizer;

  /// تطبيع الأرقام العربية-الهندية إلى لاتينية ثم إزالة الفواصل.
  String _normDigits(String t) {
    const ar = '٠١٢٣٤٥٦٧٨٩';
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    final b = StringBuffer();
    for (final ch in t.split('')) {
      final i = ar.indexOf(ch);
      final j = fa.indexOf(ch);
      if (i >= 0) {
        b.write(i);
      } else if (j >= 0) {
        b.write(j);
      } else {
        b.write(ch);
      }
    }
    return b.toString().replaceAll(RegExp(r'[\s,_\-\u200f\u200e]'), '');
  }

  /// قراءة الصورة ومقارنة المبلغ ورقم العملية والتاريخ ببيانات الحوالة.
  Future<void> _runOcr(String path) async {
    ocrDone.value = false;
    ocrAmountOk.value = false;
    ocrRefOk.value = false;
    ocrDateOk.value = false;
    try {
      _recognizer ??= TextRecognizer(script: TextRecognitionScript.latin);
      final res = await _recognizer!
          .processImage(InputImage.fromFilePath(path));
      _ocrRaw = res.text;
      final text = _normDigits(_ocrRaw);

      final amount = amountCtrl.text.replaceAll(RegExp(r'[^0-9.]'), '');
      final whole = amount.split('.').first;
      ocrAmountOk.value = whole.isNotEmpty && text.contains(whole);

      final ref = refCtrl.text.replaceAll(RegExp(r'\D'), '');
      ocrRefOk.value = ref.length >= 4 && text.contains(ref);

      // مطابقة اسم المودع: يكفي تطابق كلمتين من اسم المرسل.
      final name = _normDigits(senderCtrl.text.trim());
      final words = name.split(RegExp(r'\s+')).where((w) => w.length > 2);
      final hits = words.where(text.contains).length;
      ocrNameOk.value = words.isNotEmpty && hits >= (words.length > 1 ? 2 : 1);

      final now = DateTime.now();
      final dmy = ['${now.day}${now.month}', '${now.month}${now.day}',
        '${now.day}${now.month}${now.year}', '${now.year}${now.month}${now.day}'];
      ocrDateOk.value = dmy.any(text.contains);

      ocrDone.value = _ocrRaw.trim().isNotEmpty;
      debugPrint('OCR text: ${_ocrRaw.replaceAll(RegExp(r'\s+'), ' ')}');
    } catch (e) {
      debugPrint('OCR FAILED: $e');
      ocrDone.value = false;
    }
  }

  Future<void> pickProof() async {
    try {
      final x = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        imageQuality: 25,
        maxWidth: 720,
        maxHeight: 720,
      );
      if (x == null) return;
      uploading.value = true;
      final bytes = await x.readAsBytes();
      final mime = (x.path.toLowerCase().endsWith('.png')) ? 'image/png' : 'image/jpeg';
      if (bytes.length > 260 * 1024) {
        final uid = _auth.uid ?? 'anon';
        final ext = mime == 'image/png' ? 'png' : 'jpg';
        try {
          final ref = FirebaseStorage.instance
              .ref('proofs/$uid/proof_${DateTime.now().millisecondsSinceEpoch}.$ext');
          await ref.putData(bytes, SettableMetadata(contentType: mime));
          proofImage.value = await ref.getDownloadURL();
        } catch (_) {
          Get.snackbar('الصورة كبيرة',
              'تعذر رفع الصورة الكبيرة — اختر صورة أصغر أو قصّها');
          return;
        }
      } else {
        proofImage.value = 'data:$mime;base64,${base64Encode(bytes)}';
      }
      await _runOcr(x.path);
      if (!ocrDone.value) {
        Get.snackbar('تم الإرفاق', 'تعذر قراءة نص الصورة — ستُراجع يدوياً',
            duration: const Duration(seconds: 4));
      } else if (ocrAmountOk.value && ocrRefOk.value) {
        Get.snackbar('تم', 'الصورة مطابقة للمبلغ ورقم العملية');
      } else {
        Get.snackbar('تحقق من الصورة',
            'لم تتطابق ${!ocrAmountOk.value ? 'المبلغ ' : ''}${!ocrRefOk.value ? 'رقم العملية' : ''}',
            duration: const Duration(seconds: 5));
      }
    } catch (e) {
      debugPrint('PROOF ATTACH FAILED: $e');
      Get.snackbar('تعذر إرفاق الصورة', 'أعد المحاولة');
    } finally {
      uploading.value = false;
    }
  }


  /// تُفتح عند الضغط على «إدخال بيانات الحوالة».
  void saveTransfer() {
    final sender = senderCtrl.text.trim();
    final refNo = refCtrl.text.trim();
    if (sender.length < 3) {
      Get.snackbar('بيانات ناقصة', 'أدخل اسم المرسل كما في الحوالة');
      return;
    }
    // رقم العملية اختياري: بعض الحوالات تُعرف باسم المودع فقط.
    final amount = double.tryParse(amountCtrl.text.replaceAll(',', '').trim());
    if (amount == null || amount <= 0) {
      Get.snackbar('المبلغ مطلوب', 'أدخل المبلغ الذي حوّلته فعلاً');
      return;
    }
    final required = requiredDueLocal;
    if (amount + 0.01 < required) {
      Get.snackbar(
        'المبلغ أقل من المطلوب',
        'إجمالي الطلب ${formatMoney(required, currency)} — لا يُقبل مبلغ أقل منه',
        duration: const Duration(seconds: 4),
      );
      return;
    }
    if (proofImage.value.isEmpty) {
      Get.snackbar('صورة الحوالة مطلوبة', 'أرفق صورة الإيداع أو الحوالة قبل الإرسال');
      return;
    }
    // نتائج القراءة إرشادية: المحاسبة تراجع الصورة، فلا نمنع العميل
    // بسبب صورة غير واضحة أو حوالة مكتوبة بخط لا يقرأه المحرك.
    transfer.value = TransferDraft(
      amount: amount,
      senderName: sender,
      refNo: refNo,
      note: noteCtrl.text.trim(),
      proofUrl: proofImage.value,
    );
    Get.back();
  }

  Future<void> editDeliveryAddress() async {
    final res = await Get.toNamed<Address>(
      AppRoutes.addressForm,
      arguments: deliveryAddress.value ?? (deliveryAddress.value ?? payload.address),
    );
    if (res != null) {
      deliveryAddress.value = res;
    }
  }

  Future<Map<String, String>?> _promptWalletAuthorization() async {
    final BiometricAvailability avail =
        await _authWorker.checkBiometricAvailability();
    final bool bioActive = avail.available &&
        avail.hasSavedSecret &&
        (_auth.user.value?.biometricEnabled ?? false);
    if (bioActive) {
      final bool ok = await _authWorker.authenticateLocally(
        'تحقق بالبصمة لتأكيد خصم ${walletUsedSar.toStringAsFixed(2)} ر.س من المحفظة',
      );
      if (ok) {
        final String? secret = await _authWorker.readStoredBiometricSecret();
        if (secret != null && secret.isNotEmpty) {
          return <String, String>{'biometricSecret': secret};
        }
      }
      Get.snackbar('لم يتم التحقق', 'تم إلغاء البصمة أو تعذر قراءتها.');
      return null;
    }

    final pinCtrl = TextEditingController();
    final String? result = await Get.dialog<String>(
      Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تأكيد خصم المحفظة'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'أدخل الرمز السري (PIN — 4 أرقام) لتأكيد خصم ${walletUsedSar.toStringAsFixed(2)} ر.س من رصيد محفظتك.',
                style: const TextStyle(fontSize: 12.5, height: 1.5),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: pinCtrl,
                autofocus: true,
                obscureText: true,
                maxLength: 4,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(
                  labelText: 'الرمز السري (PIN)',
                  hintText: '••••',
                  counterText: '',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                alignment: WrapAlignment.spaceBetween,
                children: [
                  TextButton(
                    onPressed: () {
                      Get.back<String>();
                      Get.back();
                    },
                    child: const Text('الدفع بطريقة أخرى',
                        style: TextStyle(fontSize: 11.5)),
                  ),
                  TextButton(
                    onPressed: () {
                      Get.back<String>();
                      Get.to(() => const ForgotPinScreen());
                    },
                    child: const Text('نسيان الرمز',
                        style: TextStyle(fontSize: 11.5)),
                  ),
                ],
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Get.back<String>(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              onPressed: () {
                final v = AuthWorkerService.toLatinDigits(pinCtrl.text).trim();
                if (!RegExp(r'^\d{4}$').hasMatch(v)) {
                  Get.snackbar('رمز غير صحيح', 'أدخل 4 أرقام.');
                  return;
                }
                Get.back<String>(result: v);
              },
              child: const Text('تأكيد الخصم'),
            ),
          ],
        ),
      ),
      barrierDismissible: false,
    );
    pinCtrl.dispose();
    if (result == null || result.isEmpty) return null;
    return <String, String>{'pin': result};
  }

  Future<void> confirmPayment() async {
    if (!acceptedTerms.value) {
      Get.snackbar('موافقة مطلوبة', 'يرجى الموافقة على سياسة يمن سيلو للمتابعة.');
      return;
    }
    final bool byWalletOnly = isFullyCoveredByWallet;
    final t = transfer.value;
    final acc = selected.value;
    if (!byWalletOnly && (t == null || acc == null)) return;

    // V14.9.1: البصمة أو PIN تُطلب فقط عند الخصم من المحفظة (وليس للدفع عند الاستلام أو حوالة الكريمي).
    String? walletPin;
    String? walletBioSecret;
    String? checkoutReqId;
    if (walletUsedSar > 0) {
      final authCred = await _promptWalletAuthorization();
      if (authCred == null) return;
      walletPin = authCred['pin'];
      walletBioSecret = authCred['biometricSecret'];
      final String uidTag = (_auth.uid ?? 'u');
      checkoutReqId = 'w_${DateTime.now().millisecondsSinceEpoch}_${uidTag.substring(0, uidTag.length > 6 ? 6 : uidTag.length)}';
    }

    busy.value = true;
    try {
      final cc = _cartCounter;
      final String termsIso = DateTime.now().toUtc().toIso8601String();
      final SubmittedOrderRef sub = await _orders.submitOrder(
        lines: payload.lines,
        currency: currency,
        address: (deliveryAddress.value ?? payload.address),
        couponCode: payload.estimate.couponCode,
        estimate: payload.estimate,
        paymentPlan: payload.paymentPlan,
        upfrontPercent: payload.upfrontPercent,
        walletUseSar: walletUsedSar,
        shipping: payload.shipping,
        termsAcceptedAt: termsIso,
        checkoutRequestId: checkoutReqId,
        walletPin: walletPin,
        walletBiometricSecret: walletBioSecret,
        payment: byWalletOnly
            ? null
            : <String, dynamic>{
                'accountId': acc!.id,
                'accountTitleAr': acc.titleAr,
                'accountNumber': acc.primaryNumber,
                'amount': t!.amount,
                'requiredAmount': requiredDueLocal,
                'proofVerified':
                    ocrDone.value && ocrAmountOk.value && ocrRefOk.value,
                'ocrChecks': <String, dynamic>{
                  'read': ocrDone.value,
                  'amount': ocrAmountOk.value,
                  'ref': ocrRefOk.value,
                  'date': ocrDateOk.value,
                  'raw': _ocrRaw.length > 300
                      ? _ocrRaw.substring(0, 300)
                      : _ocrRaw,
                },
                'currency': currency.key,
                'senderName': t.senderName,
                'refNo': t.refNo,
                'note': t.note,
                'proofUrl': t.proofUrl,
                'creditLocal': t.amount > netTotalLocal
                    ? (t.amount - netTotalLocal)
                    : 0.0,
              },
        commission: <String, dynamic>{
          'perPieceSar': cc.commissionPerPiece.value,
          'approved': cc.commissionApproved.value,
        },
      );
      await _cart.clear();
      final sm = payload.shipping;
      final shippingText = sm['mode'] == 'governorate'
          ? 'مكتب نقل — ${sm['governorate']} — ${(sm['office'] as String? ?? '').isEmpty ? 'يمن سيلو يختار أنسب مكتب' : sm['office']}'
          : sm['mode'] == 'driver'
              ? 'سائق خاص: ${sm['driverName'] ?? ''} — ${sm['driverPhone'] ?? ''} — التقاء: ${sm['meetPoint'] ?? ''}'
              : 'توصيل محلي للمنزل';
      final double transferPaid = byWalletOnly ? 0.0 : t!.amount;
      final double totalPaid = walletUsedLocal + transferPaid;
      final double remainingLocal =
          (payload.estimate.totalLocal - totalPaid).clamp(0.0, double.infinity);

      final form = await OrderDocuments.officialWhatsAppFormAsync(
        orderNo: sub.orderNo,
        customerName: (deliveryAddress.value ?? payload.address).receiverName,
        customerPhone: (deliveryAddress.value ?? payload.address).phone,
        addressAr: (deliveryAddress.value ?? payload.address).fullAr,
        shippingSummary: shippingText,
        lines: payload.lines,
        currency: currency,
        totalLocal: payload.estimate.totalLocal,
        paymentPlan: payload.paymentPlan,
        upfrontDueLocal: requiredDueLocal,
        paidLocal: totalPaid,
        remainingLocal: remainingLocal,
        accountTitleAr: byWalletOnly ? 'المحفظة الإلكترونية' : acc!.titleAr,
        refNo: byWalletOnly ? 'WALLET' : t!.refNo,
      );

      if (walletUsedSar > 0 && sub.remainingWalletSar != null) {
        Get.snackbar(
          'تم الخصم من المحفظة',
          'الرصيد المتبقي في محفظتك: ${sub.remainingWalletSar!.toStringAsFixed(2)} ر.س',
          duration: const Duration(seconds: 4),
        );
      }
      final pieces = payload.lines.fold<int>(0, (s, l) => s + l.qty);
      Get.offAll(() => OrderConfirmedScreen(
            orderNo: sub.orderNo,
            orderId: sub.id,
            summary: form,
            totalLocal: payload.estimate.totalLocal,
            currencyKey: currency.key,
            paymentPlan: payload.paymentPlan,
            upfrontDueLocal: requiredDueLocal,
            paidLocal: totalPaid,
            remainingLocal: remainingLocal,
            customerName: (deliveryAddress.value ?? payload.address).receiverName,
            customerPhone: (deliveryAddress.value ?? payload.address).phone,
            addressAr: (deliveryAddress.value ?? payload.address).fullAr,
            itemsCount: pieces,
            thumbnails: payload.lines
                .map((l) => l.imageUrl)
                .where((u) => u.isNotEmpty)
                .take(6)
                .toList(),
            proofUrl: byWalletOnly ? '' : t!.proofUrl,
          ));
    } catch (e) {
      final msg = '$e';
      final hint = msg.contains('permission')
          ? 'قواعد Firestore المحدّثة لم تُنشر بعد — انشرها من الكونسول ثم أعد المحاولة.'
          : msg.contains('maximum') || msg.contains('longer than')
              ? 'صورة الحوالة كبيرة على الحفظ — التقط صورة أوضح وأصغر.'
              : msg;
      Get.snackbar('تعذر إرسال الطلب', hint,
          duration: const Duration(seconds: 6));
    } finally {
      busy.value = false;
    }
  }

  void copyNumber(String value) {
    Clipboard.setData(ClipboardData(text: value));
    Get.snackbar('تم النسخ', value);
  }

  /// معاينة المبلغ المتوقّع (يُعاد حسابه على السيرفر).
  Map<String, dynamic> debugPayload() => {
        'currency': currency.key,
        'totalLocal': payload.estimate.totalLocal,
        'rate': payload.estimate.rate,
        'server_timestamp_placeholder': FieldValue.serverTimestamp(),
      };
}
