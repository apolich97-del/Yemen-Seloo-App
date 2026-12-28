import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/models/order.dart' as model;
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';

/// IMP-ORDER-V14.9.4D.1a: نظام تقييم NPS المعتمد 100% على deliveredAt الرسمي من الخادم.
class NpsReviewService {
  NpsReviewService._();

  static final FirebaseFirestore _db = FirebaseFirestore.instance;

  static Future<int> readDelayMinutes() async {
    try {
      final snap = await _db.collection('app_config').doc('nps_settings').get();
      final val = snap.data()?['delayMinutes'];
      if (val is num && val >= 0) return val.toInt();
    } catch (_) {}
    return 60;
  }

  /// يفحص وجود طلب مستحق لتقييم NPS اعتماداً على deliveredAt من الخادم فقط.
  static Future<model.Order?> findEligibleNpsOrder(String uid) async {
    if (uid.trim().isEmpty) return null;
    try {
      final delayMinutes = await readDelayMinutes();
      final cutoff = Timestamp.fromDate(
        DateTime.now().subtract(Duration(minutes: delayMinutes)),
      );
      final snap = await _db
          .collection('orders')
          .where('userId', isEqualTo: uid)
          .where('npsPending', isEqualTo: true)
          .where('status', isEqualTo: 'delivered')
          .where('deliveredAt', isLessThanOrEqualTo: cutoff)
          .limit(1)
          .get();
      if (snap.docs.isEmpty) return null;
      final doc = snap.docs.first;
      return model.Order.fromDoc(doc.id, doc.data());
    } catch (_) {
      return null;
    }
  }

  static Future<void> submitNpsReview({
    required model.Order order,
    required String uid,
    required int stars,
    required List<String> tags,
    required bool isComplete,
    required String note,
  }) async {
    final safeStars = stars.clamp(1, 5);
    final batch = _db.batch();
    final reviewRef = _db.collection('order_reviews').doc();

    batch.set(reviewRef, <String, dynamic>{
      'orderId': order.id,
      'userId': uid,
      'orderNo': order.orderNo,
      'stars': safeStars,
      'tags': tags,
      'isComplete': isComplete,
      'note': note.trim(),
      'driverUid': order.assignedDriverId,
      'createdAt': FieldValue.serverTimestamp(),
    });

    batch.update(_db.collection('orders').doc(order.id), <String, dynamic>{
      'npsPending': false,
      'npsSubmittedAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });

    // شكوى تلقائية عند تقييم <= 2 متوافقة تماماً مع قواعد 4B-1a.
    if (safeStars <= 2) {
      final ticketRef = _db.collection('support_requests').doc();
      batch.set(ticketRef, <String, dynamic>{
        'customerId': uid,
        'claimedByUid': '',
        'status': 'pending',
        'category': 'complaint',
        'priority': 'high',
        'source': 'nps_auto',
        'orderId': order.id,
        'orderNo': order.orderNo,
        'subject': 'تقييم منخفض ($safeStars/5) للطلب #${order.orderNo}',
        'message': note.trim().isNotEmpty
            ? note.trim()
            : 'أُرسلت شكوى تلقائية بعد تقييم NPS ($safeStars من 5 نجوم).',
        'createdAt': FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();
  }
}

Future<void> showNpsReviewSheet(model.Order order) async {
  final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
  final uid = auth?.user.value?.uid ?? '';
  if (uid.isEmpty) return;

  int stars = 5;
  bool isComplete = true;
  final selectedTags = <String>{};
  final noteCtrl = TextEditingController();
  bool submitting = false;

  const quickTags = <String>[
    'توصيل سريع',
    'مندوب متعاون',
    'تغليف ممتاز',
    'مطابق للطلب',
    'تأخر التوصيل',
    'نقص في القطع',
  ];

  await Get.bottomSheet<void>(
    StatefulBuilder(
      builder: (context, setLocal) => Directionality(
        textDirection: TextDirection.rtl,
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          decoration: BoxDecoration(
            color: Theme.of(context).scaffoldBackgroundColor,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'قيّم تجربتك — طلب #${order.orderNo}',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: List.generate(5, (idx) {
                    final value = idx + 1;
                    return IconButton(
                      onPressed: () => setLocal(() => stars = value),
                      icon: Icon(
                        value <= stars ? Icons.star : Icons.star_border,
                        color: Colors.amber,
                        size: 34,
                      ),
                    );
                  }),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: quickTags.map((tag) {
                    final active = selectedTags.contains(tag);
                    return FilterChip(
                      label: Text(tag, style: const TextStyle(fontSize: 11.5)),
                      selected: active,
                      selectedColor: AppColors.primary.withOpacity(.16),
                      onSelected: (v) => setLocal(() {
                        if (v) {
                          selectedTags.add(tag);
                        } else {
                          selectedTags.remove(tag);
                        }
                      }),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 8),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('هل وصل الطلب كاملاً دون نقص؟', style: TextStyle(fontSize: 13)),
                  value: isComplete,
                  onChanged: (v) => setLocal(() => isComplete = v),
                ),
                TextField(
                  controller: noteCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'ملاحظتك (اختياري)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                if (stars <= 2) ...[
                  const SizedBox(height: 8),
                  Text(
                    'سيتم فتح شكوى متابعة تلقائية لخدمة العملاء لمعالجة تجربتك.',
                    style: TextStyle(fontSize: 11.5, color: Colors.red.shade700, fontWeight: FontWeight.w700),
                  ),
                ],
                const SizedBox(height: 12),
                ElevatedButton(
                  onPressed: submitting
                      ? null
                      : () async {
                          setLocal(() => submitting = true);
                          try {
                            await NpsReviewService.submitNpsReview(
                              order: order,
                              uid: uid,
                              stars: stars,
                              tags: selectedTags.toList(),
                              isComplete: isComplete,
                              note: noteCtrl.text,
                            );
                            Get.back<void>();
                            Get.snackbar(
                              'شكراً لتقييمك',
                              stars <= 2
                                  ? 'تم تسجيل تقييمك وفتح تذكرة متابعة عاجلة.'
                                  : 'تم حفظ تقييمك بنجاح.',
                            );
                          } catch (e) {
                            setLocal(() => submitting = false);
                            Get.snackbar('تعذّر الحفظ', '$e');
                          }
                        },
                  child: Text(submitting ? 'جارٍ الإرسال...' : 'إرسال التقييم'),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
    isScrollControlled: true,
  );
  noteCtrl.dispose();
}
