import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import '../../core/services/staff_commission_calculator.dart';

/// IMP-ORDER-V14.9.4E: شاشة «التحفيز وعمولتي للفرز» (4 ر.س/قطعة للفرز فقط — بلا بونص >10 وبلا Voice Notes).
class SortingGamificationScreen extends StatefulWidget {
  final String? currentStaffId;
  const SortingGamificationScreen({super.key, this.currentStaffId});

  @override
  State<SortingGamificationScreen> createState() => _SortingGamificationScreenState();
}

class _SortingGamificationScreenState extends State<SortingGamificationScreen> {
  final StaffCommissionCalculator _calc = const StaffCommissionCalculator();
  bool _loading = true;
  String _error = '';
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _docs = const [];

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
      final snap = await FirebaseFirestore.instance
          .collection('daily_sorting_stats')
          .orderBy('points', descending: true)
          .limit(30)
          .get();
      if (!mounted) return;
      setState(() {
        _docs = snap.docs;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل لوحة تحفيز الفرز: $e';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('التحفيز وعمولتي للفرز', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          actions: [IconButton(onPressed: _load, icon: const Icon(Icons.refresh))],
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error.isNotEmpty
                ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error)))
                : _docs.isEmpty
                    ? const Center(child: Text('لا توجد إحصائيات فرز حالياً.'))
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.builder(
                          padding: const EdgeInsets.all(12),
                          itemCount: _docs.length,
                          itemBuilder: (_, i) {
                            final m = _docs[i].data();
                            final pieces = (m['piecesCount'] as num?)?.toInt() ?? 0;
                            final comm = _calc.calculateStaffCommissionSar(pieces);
                            final pts = (m['points'] as num?)?.toInt() ?? _calc.calculateSortingPoints(pieces);
                            final badge = (m['badge'] ?? _calc.determineSortingBadge(pieces)).toString();
                            final name = (m['sorterName'] ?? m['staffName'] ?? 'موظف فرز').toString();
                            return Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                leading: CircleAvatar(child: Text('${i + 1}')),
                                title: Text(name, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13.5)),
                                subtitle: Text('القطع: $pieces · النقاط: $pts · الشارة: $badge', style: const TextStyle(fontSize: 11.5)),
                                trailing: Text('${comm.toStringAsFixed(0)} ر.س', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13)),
                              ),
                            );
                          },
                        ),
                      ),
      ),
    );
  }
}
