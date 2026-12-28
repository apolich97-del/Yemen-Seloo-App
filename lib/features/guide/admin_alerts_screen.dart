import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

class AdminAlertsScreen extends StatefulWidget {
  const AdminAlertsScreen({super.key});

  @override
  State<AdminAlertsScreen> createState() => _AdminAlertsScreenState();
}

class _AdminAlertsScreenState extends State<AdminAlertsScreen> {
  String _selectedType = 'all';

  Future<List<QueryDocumentSnapshot<Map<String, dynamic>>>> _fetchAlerts() {
    Query<Map<String, dynamic>> q = FirebaseFirestore.instance
        .collection('admin_alerts')
        .orderBy('createdAt', descending: true)
        .limit(30);
    if (_selectedType != 'all') {
      q = FirebaseFirestore.instance
          .collection('admin_alerts')
          .where('type', isEqualTo: _selectedType)
          .orderBy('createdAt', descending: true)
          .limit(30);
    }
    return q.get().then((s) => s.docs);
  }

  Future<void> _acknowledgeAlert(String alertId) async {
    await FirebaseFirestore.instance
        .collection('admin_alerts')
        .doc(alertId)
        .update({
      'status': 'acknowledged',
      'acknowledgedAt': FieldValue.serverTimestamp(),
    });
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('التنبيهات المبكرة الحمراء (Red Flags)')),
        body: Column(
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  _filterChip('all', 'الكل'),
                  _filterChip('sorting_delay', 'تأخر فرز (>24h)'),
                  _filterChip('driver_custody', 'عهدة مندوب (>5000)'),
                  _filterChip('customer_delay', 'تأخر طلب (>3 أيام)'),
                ],
              ),
            ),
            Expanded(
              child: FutureBuilder<List<QueryDocumentSnapshot<Map<String, dynamic>>>>(
                future: _fetchAlerts(),
                builder: (context, snapshot) {
                  if (snapshot.connectionState == ConnectionState.waiting) {
                    return const Center(child: CircularProgressIndicator());
                  }
                  final docs = snapshot.data ?? const [];
                  if (docs.isEmpty) {
                    return const Center(child: Text('لا توجد تنبيهات حالياً.'));
                  }
                  return ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: docs.length,
                    itemBuilder: (context, i) {
                      final doc = docs[i];
                      final data = doc.data();
                      final isAck = data['status'] == 'acknowledged';
                      return Card(
                        color: isAck ? null : Colors.red.shade50,
                        child: ListTile(
                          title: Text((data['title'] ?? 'تنبيه إداري').toString()),
                          subtitle: Text((data['message'] ?? '').toString()),
                          trailing: isAck
                              ? const Chip(label: Text('تم الاطلاع'))
                              : ElevatedButton(
                                  onPressed: () => _acknowledgeAlert(doc.id),
                                  child: const Text('تم الاطلاع'),
                                ),
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _filterChip(String type, String label) {
    return Padding(
      padding: const EdgeInsets.only(left: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: _selectedType == type,
        onSelected: (_) => setState(() => _selectedType = type),
      ),
    );
  }
}
