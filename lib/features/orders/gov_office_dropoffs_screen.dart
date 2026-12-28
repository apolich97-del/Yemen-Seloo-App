import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';

/// IMP-ORDER-V14.9.4D.1b: مهام تسليم طرود المحافظات لمكتب الشحن (بلا أجر توصيل للمندوب — مجاني للشركة)
/// + تبديل جاهزية المندوب لاستلام مهام اليوم (isAvailableForDispatch).
class GovOfficeDropoffsScreen extends StatefulWidget {
  const GovOfficeDropoffsScreen({super.key});

  @override
  State<GovOfficeDropoffsScreen> createState() => _GovOfficeDropoffsScreenState();
}

class _GovOfficeDropoffsScreenState extends State<GovOfficeDropoffsScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  bool _loading = true;
  bool _available = true;
  bool _togglingAvail = false;
  String _error = '';
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _schedules = const [];

  String get _uid =>
      Get.isRegistered<AuthService>() ? (Get.find<AuthService>().user.value?.uid ?? '') : '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final uid = _uid;
    if (uid.isEmpty) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = 'يرجى تسجيل الدخول أولاً.';
        });
      }
      return;
    }
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      final userSnap = await _db.collection('users').doc(uid).get();
      final userData = userSnap.data() ?? const <String, dynamic>{};
      final schedSnap = await _db
          .collection('gov_dispatch_schedules')
          .where('assignedCityDriverUid', isEqualTo: uid)
          .limit(30)
          .get();
      final docs = [...schedSnap.docs];
      docs.sort((a, b) => (a.data()['dispatchDate'] ?? '').toString().compareTo(
            (b.data()['dispatchDate'] ?? '').toString(),
          ));
      if (!mounted) return;
      setState(() {
        _available = userData['isAvailableForDispatch'] != false;
        _schedules = docs;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل مهام مكتب الشحن: $e';
        _loading = false;
      });
    }
  }

  Future<void> _toggleAvailability(bool nextVal) async {
    final uid = _uid;
    if (uid.isEmpty || _togglingAvail) return;
    setState(() => _togglingAvail = true);
    try {
      await _db.collection('users').doc(uid).update({
        'isAvailableForDispatch': nextVal,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      if (!mounted) return;
      setState(() => _available = nextVal);
      Get.snackbar(
        'تم التحديث',
        nextVal ? 'أنت الآن متاح لاستلام مهام اليوم' : 'تم إيقاف استقبال مهام التوزيع مؤقتاً',
        snackPosition: SnackPosition.BOTTOM,
      );
    } catch (e) {
      if (!mounted) return;
      Get.snackbar('خطأ', 'تعذر تحديث الجاهزية: $e', snackPosition: SnackPosition.BOTTOM);
    } finally {
      if (mounted) setState(() => _togglingAvail = false);
    }
  }

  Future<void> _submitDropoffDialog(QueryDocumentSnapshot<Map<String, dynamic>> docSnap) async {
    final m = docSnap.data();
    final officeCtrl = TextEditingController(text: (m['shippingOfficeName'] ?? '').toString());
    final waybillCtrl = TextEditingController(text: (m['waybillNo'] ?? '').toString());
    final feeCtrl = TextEditingController(
      text: ((m['waybillFeeYer'] as num?)?.toDouble() ?? 0) > 0
          ? ((m['waybillFeeYer'] as num).toDouble()).toStringAsFixed(0)
          : '',
    );
    final proofCtrl = TextEditingController(text: (m['waybillProofUrl'] ?? '').toString());

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text(
            'تأكيد التسليم لمكتب الشحن',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: Colors.amber.withOpacity(0.15),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Text(
                    'أجر التوصيل لمكتب الشحن: 0 ر.ي (مجاني للشركة) — تُراجع البوليصة من المحاسب وتُخصم من الأرباح.',
                    style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: officeCtrl,
                  decoration: const InputDecoration(labelText: 'اسم مكتب الشحن'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: waybillCtrl,
                  decoration: const InputDecoration(labelText: 'رقم البوليصة'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: feeCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'قيمة البوليصة (ر.ي)'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: proofCtrl,
                  decoration: const InputDecoration(labelText: 'رابط صورة البوليصة (إن وجد)'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('إرسال للمراجعة')),
          ],
        ),
      ),
    );

    if (ok != true) {
      officeCtrl.dispose();
      waybillCtrl.dispose();
      feeCtrl.dispose();
      proofCtrl.dispose();
      return;
    }

    final office = officeCtrl.text.trim();
    final waybill = waybillCtrl.text.trim();
    final fee = double.tryParse(feeCtrl.text.trim()) ?? -1;
    final proof = proofCtrl.text.trim();
    officeCtrl.dispose();
    waybillCtrl.dispose();
    feeCtrl.dispose();
    proofCtrl.dispose();

    if (office.isEmpty || waybill.isEmpty || fee < 0) {
      Get.snackbar('بيانات ناقصة', 'أدخل اسم المكتب ورقم البوليصة وقيمة صحيحة.', snackPosition: SnackPosition.BOTTOM);
      return;
    }

    try {
      await _db.collection('gov_dispatch_schedules').doc(docSnap.id).update({
        'status': 'dropped_at_office',
        'shippingOfficeName': office,
        'waybillNo': waybill,
        'waybillFeeYer': fee,
        'waybillProofUrl': proof,
        'waybillApprovalStatus': 'pending_waybill_approval',
        'updatedAt': FieldValue.serverTimestamp(),
      });
      Get.snackbar('تم الإرسال', 'رُفعت البوليصة وهي بانتظار اعتماد المحاسب.', snackPosition: SnackPosition.BOTTOM);
      await _load();
    } catch (e) {
      Get.snackbar('خطأ', 'تعذر تحديث الرحلة: $e', snackPosition: SnackPosition.BOTTOM);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('مهام مكتب الشحن وجاهزيتي', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          actions: [
            IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
          ],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error.isNotEmpty
                ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error)))
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        Card(
                          child: SwitchListTile(
                            value: _available,
                            onChanged: _togglingAvail ? null : _toggleAvailability,
                            title: const Text(
                              'متاح لاستلام مهام التوزيع اليوم',
                              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900),
                            ),
                            subtitle: Text(
                              _available
                                  ? 'تدخل حالياً ضمن خوارزمية التوزيع العادل'
                                  : 'تم إيقاف استقبال طلبات جديدة مؤقتاً',
                              style: const TextStyle(fontSize: 11.5),
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withOpacity(0.08),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: const Text(
                            'توصيل لمكتب الشحن (بلا أجر توصيل — مجاني للشركة). ارفع رقم وصورة وقيمة البوليصة ليراجعها المحاسب.',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                          ),
                        ),
                        const SizedBox(height: 12),
                        ..._schedules.map((docSnap) {
                          final m = docSnap.data();
                          final status = (m['status'] ?? 'scheduled').toString();
                          final canDrop = status == 'scheduled' || status == 'assigned';
                          final orderIds = (m['orderIds'] as List?) ?? const [];
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        '${m['targetGovernorate'] ?? 'محافظة'} — ${m['dispatchDate'] ?? ''}',
                                        style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900),
                                      ),
                                      Text(
                                        status,
                                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'عدد الطرود: ${orderIds.length} · أجر التوصيل للمكتب: 0 ر.ي',
                                    style: const TextStyle(fontSize: 12),
                                  ),
                                  if ((m['waybillNo'] ?? '').toString().isNotEmpty) ...[
                                    const SizedBox(height: 4),
                                    Text(
                                      'بوليصة: ${m['waybillNo']} · ${m['waybillFeeYer'] ?? 0} ر.ي · ${m['waybillApprovalStatus'] ?? ''}',
                                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                                    ),
                                  ],
                                  if (canDrop) ...[
                                    const SizedBox(height: 8),
                                    ElevatedButton.icon(
                                      onPressed: () => _submitDropoffDialog(docSnap),
                                      icon: const Icon(Icons.upload_file),
                                      label: const Text('تسليم لمكتب الشحن ورفع البوليصة'),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          );
                        }),
                        if (_schedules.isEmpty)
                          const Padding(
                            padding: EdgeInsets.all(24),
                            child: Center(
                              child: Text('لا توجد رحلات مكاتب شحن مسندة إليك حالياً.'),
                            ),
                          ),
                      ],
                    ),
                  ),
      ),
    );
  }
}
