import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../core/services/auth_service.dart';

/// IMP-ORDER-V14.9.4F: شاشة التنبيهات المبكرة الحمراء (Red Flags — تنبيه فقط بلا أي تجميد تلقائي).
class AdminAlertsScreen extends StatefulWidget {
  const AdminAlertsScreen({super.key});

  @override
  State<AdminAlertsScreen> createState() => _AdminAlertsScreenState();
}

class _AdminAlertsScreenState extends State<AdminAlertsScreen> {
  String _selectedType = 'all';
  bool _loading = true;
  String _error = '';
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _docs = const [];

  String get _uid =>
      Get.isRegistered<AuthService>() ? (Get.find<AuthService>().user.value?.uid ?? '') : '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = '';
    });
    try {
      Query<Map<String, dynamic>> q = FirebaseFirestore.instance
          .collection('admin_alerts')
          .orderBy('createdAt', descending: true)
          .limit(40);
      if (_selectedType != 'all') {
        q = FirebaseFirestore.instance
            .collection('admin_alerts')
            .where('type', isEqualTo: _selectedType)
            .orderBy('createdAt', descending: true)
            .limit(40);
      }
      final snap = await q.get();
      if (!mounted) return;
      setState(() {
        _docs = snap.docs;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل التنبيهات الحمراء: $e';
        _loading = false;
      });
    }
  }

  Future<void> _updateAlert(String alertId, String nextStatus) async {
    final uid = _uid;
    if (uid.isEmpty) return;
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text(nextStatus == 'resolved' ? 'تسجيل الحل' : 'تأكيد الاطلاع'),
          content: TextField(
            controller: noteCtrl,
            decoration: const InputDecoration(labelText: 'ملاحظة المتابعة (اختياري)'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('إلغاء')),
            ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('حفظ')),
          ],
        ),
      ),
    );
    final note = noteCtrl.text.trim();
    noteCtrl.dispose();
    if (ok != true) return;
    try {
      await FirebaseFirestore.instance.collection('admin_alerts').doc(alertId).update({
        'status': nextStatus,
        'acknowledgedByUid': uid,
        'acknowledgedAt': FieldValue.serverTimestamp(),
        'resolutionNote': note,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      await _load();
    } catch (e) {
      Get.snackbar('خطأ', 'تعذر تحديث التنبيه: $e', snackPosition: SnackPosition.BOTTOM);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('التنبيهات الحمراء (Red Flags)', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          actions: [IconButton(onPressed: _load, icon: const Icon(Icons.refresh))],
        ),
        body: Column(
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  for (final entry in const [
                    ('all', 'الكل'),
                    ('sorting_delay_24h', 'تأخر فرز'),
                    ('courier_custody_5000', 'عهدة مندوب'),
                    ('order_delay_3d', 'تأخر طلب'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: ChoiceChip(
                        label: Text(entry.$2, style: const TextStyle(fontSize: 12)),
                        selected: _selectedType == entry.$1,
                        onSelected: (_) {
                          setState(() => _selectedType = entry.$1);
                          _load();
                        },
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error.isNotEmpty
                      ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error)))
                      : _docs.isEmpty
                          ? const Center(child: Text('لا توجد تنبيهات حمراء حالياً.'))
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.builder(
                                padding: const EdgeInsets.all(12),
                                itemCount: _docs.length,
                                itemBuilder: (_, i) {
                                  final d = _docs[i];
                                  final m = d.data();
                                  final status = (m['status'] ?? 'open').toString();
                                  return Card(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    child: Padding(
                                      padding: const EdgeInsets.all(12),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.stretch,
                                        children: [
                                          Text(
                                            (m['titleAr'] ?? m['title'] ?? 'تنبيه أحمر').toString(),
                                            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900),
                                          ),
                                          const SizedBox(height: 4),
                                          Text((m['messageAr'] ?? m['message'] ?? '').toString(), style: const TextStyle(fontSize: 12)),
                                          const SizedBox(height: 6),
                                          Text('الحالة: $status · تجميد تلقائي: لا', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                                          if (status != 'resolved') ...[
                                            const SizedBox(height: 8),
                                            Wrap(
                                              spacing: 8,
                                              children: [
                                                if (status == 'open')
                                                  OutlinedButton(
                                                    onPressed: () => _updateAlert(d.id, 'acknowledged'),
                                                    child: const Text('تأكيد الاطلاع'),
                                                  ),
                                                ElevatedButton(
                                                  onPressed: () => _updateAlert(d.id, 'resolved'),
                                                  child: const Text('تم الحل'),
                                                ),
                                              ],
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              ),
                            ),
            ),
          ],
        ),
      ),
    );
  }
}
