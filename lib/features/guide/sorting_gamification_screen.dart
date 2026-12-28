import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import '../../core/services/staff_commission_calculator.dart';

class SortingGamificationScreen extends StatefulWidget {
  const SortingGamificationScreen({super.key});

  @override
  State<SortingGamificationScreen> createState() =>
      _SortingGamificationScreenState();
}

class _SortingGamificationScreenState extends State<SortingGamificationScreen> {
  final _calc = const StaffCommissionCalculator();
  int _myPieces = 0;

  Future<List<QueryDocumentSnapshot<Map<String, dynamic>>>> _fetchLeaderboard() {
    return FirebaseFirestore.instance
        .collection('daily_sorting_stats')
        .orderBy('piecesCount', descending: true)
        .limit(25)
        .get()
        .then((s) => s.docs);
  }

  List<String> _badgesFor(int pieces, num accuracy) {
    final badges = <String>[];
    if (pieces >= 20) badges.add('مفرز نشيط');
    if (accuracy >= 98) badges.add('بطل الدقة');
    if (pieces >= 100) badges.add('نجم اليوم');
    return badges;
  }

  @override
  Widget build(BuildContext context) {
    final commissionSar = _calc.calculateStaffCommissionSar(_myPieces);

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('لوحة الصدارة والتحفيز للفرز')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              color: Colors.emerald.shade50,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'مستحقاتي للفرز (4 ر.س لكل قطعة فقط)',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: 'عدد القطع المفروزة',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            onChanged: (val) {
                              setState(() {
                                _myPieces = int.tryParse(val) ?? 0;
                              });
                            },
                          ),
                        ),
                        const SizedBox(width: 12),
                        Text(
                          '${commissionSar.toStringAsFixed(2)} ر.س',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 16,
                            color: Colors.emerald.shade800,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              'ترتيب موظفي الفرز اليوم (أعلى 25)',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
            ),
            const SizedBox(height: 8),
            FutureBuilder<List<QueryDocumentSnapshot<Map<String, dynamic>>>>(
              future: _fetchLeaderboard(),
              builder: (context, snapshot) {
                if (snapshot.connectionState == ConnectionState.waiting) {
                  return const Center(child: CircularProgressIndicator());
                }
                final docs = snapshot.data ?? const [];
                if (docs.isEmpty) {
                  return const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: Text('لا توجد إحصائيات فرز لليوم بعد.')),
                  );
                }
                return Column(
                  children: List.generate(docs.length, (i) {
                    final data = docs[i].data();
                    final name = (data['staffName'] ?? 'موظف فرز').toString();
                    final pieces = (data['piecesCount'] as num?)?.toInt() ?? 0;
                    final points = (data['points'] as num?)?.toInt() ?? pieces * 10;
                    final accuracy = (data['accuracyPct'] as num?) ?? 100;
                    final badges = _badgesFor(pieces, accuracy);

                    return Card(
                      child: ListTile(
                        leading: CircleAvatar(child: Text('#${i + 1}')),
                        title: Text(name),
                        subtitle: Text(
                          'القطع: $pieces | النقاط: $points${badges.isNotEmpty ? ' | ${badges.join('، ')}' : ''}',
                        ),
                      ),
                    );
                  }),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
