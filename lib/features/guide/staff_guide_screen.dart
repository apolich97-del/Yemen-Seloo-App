import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import '../admin/role_guard.dart';

/// دليل الموظف: يشرح لكل دور خطوات عمله، ويُحفظ تقدمه في users/{uid}.guideProgress.
/// لا يظهر إلا لأدوار الفريق، وليس للعملاء.
class StaffGuideScreen extends StatefulWidget {
  const StaffGuideScreen({super.key});

  /// كل أدوار الفريق التي يجوز لها رؤية الدليل.
  static const List<String> staffRoles = <String>[
    'manager',
    'owner',
    'support',
    'marketer',
    'couponer',
    'divider',
    'uploader',
    'shipping',
    'sorter',
    'consolidator',
    'gov_shipping',
    'courier',
    'accounting',
  ];

  @override
  State<StaffGuideScreen> createState() => _StaffGuideScreenState();
}

class _StaffGuideScreenState extends State<StaffGuideScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final Map<String, Set<int>> _progress = <String, Set<int>>{};
  bool _loadingProgress = true;

  String get _uid => FirebaseAuth.instance.currentUser?.uid ?? '';

  @override
  void initState() {
    super.initState();
    _loadProgress();
  }

  Future<void> _loadProgress() async {
    if (_uid.isEmpty) {
      if (mounted) setState(() => _loadingProgress = false);
      return;
    }
    try {
      final DocumentSnapshot<Map<String, dynamic>> doc =
          await _db.collection('users').doc(_uid).get();
      final Object? raw = doc.data()?['guideProgress'];
      if (raw is Map) {
        raw.forEach((Object? k, Object? v) {
          if (v is List) {
            _progress['$k'] = v
                .map((Object? e) => e is num ? e.toInt() : int.tryParse('$e') ?? -1)
                .where((int i) => i >= 0)
                .toSet();
          }
        });
      }
    } catch (e) {
      debugPrint('[staff_guide] تعذر تحميل التقدم: $e');
    }
    if (mounted) setState(() => _loadingProgress = false);
  }

  Future<void> _toggle(String guideId, int step, bool done) async {
    final Set<int> steps = _progress[guideId] ?? <int>{};
    setState(() {
      if (done) {
        steps.add(step);
      } else {
        steps.remove(step);
      }
      _progress[guideId] = steps;
    });
    if (_uid.isEmpty) return;
    try {
      await _db.collection('users').doc(_uid).set(
        <String, Object?>{
          'guideProgress': <String, Object?>{
            for (final MapEntry<String, Set<int>> e in _progress.entries)
              e.key: e.value.toList()..sort(),
          },
        },
        SetOptions(merge: true),
      );
    } catch (e) {
      debugPrint('[staff_guide] تعذر حفظ التقدم: $e');
      if (mounted) {
        Get.snackbar('تعذر الحفظ', 'لم يُحفظ تقدمك، تحقق من الاتصال');
      }
    }
  }

  bool _visibleFor(Map<String, dynamic> data, AuthService auth) {
    if (data['active'] == false) return false;
    final String role = '${data['role'] ?? ''}'.trim();
    if (role.isEmpty) return true;
    if (auth.isManager) return true;
    return auth.roles.contains(role);
  }

  @override
  Widget build(BuildContext context) {
    final AuthService auth = Get.find<AuthService>();
    return RoleGuard(
      allow: StaffGuideScreen.staffRoles,
      child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: _db.collection('staff_guide').snapshots(),
        builder: (
          BuildContext context,
          AsyncSnapshot<QuerySnapshot<Map<String, dynamic>>> snap,
        ) {
          if (snap.hasError) {
            return Center(
              child: Text(
                'تعذر تحميل الدليل',
                style: TextStyle(fontSize: 13, color: T.muted),
              ),
            );
          }
          if (!snap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final List<QueryDocumentSnapshot<Map<String, dynamic>>> docs =
              snap.data!.docs
                  .where((QueryDocumentSnapshot<Map<String, dynamic>> d) =>
                      _visibleFor(d.data(), auth))
                  .toList()
                ..sort((
                  QueryDocumentSnapshot<Map<String, dynamic>> a,
                  QueryDocumentSnapshot<Map<String, dynamic>> b,
                ) {
                  final num ao = a.data()['order'] is num
                      ? a.data()['order'] as num
                      : 999;
                  final num bo = b.data()['order'] is num
                      ? b.data()['order'] as num
                      : 999;
                  return ao.compareTo(bo);
                });

          if (docs.isEmpty) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(
                  'لا يوجد محتوى بعد. أضف أدلة من تبويب الإدارة في مجموعة staff_guide.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12.5, color: T.muted),
                ),
              ),
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(12),
            itemCount: docs.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (
              BuildContext context,
              int index,
            ) {
              final QueryDocumentSnapshot<Map<String, dynamic>> doc = docs[index];
              final Map<String, dynamic> data = doc.data();
              final List<String> steps = (data['steps'] is List)
                  ? (data['steps'] as List)
                      .map((Object? e) => '$e'.trim())
                      .where((String s) => s.isNotEmpty)
                      .toList()
                  : <String>[];
              final Set<int> doneSteps = _progress[doc.id] ?? <int>{};
              final double ratio =
                  steps.isEmpty ? 0 : doneSteps.length / steps.length;

              return Container(
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: T.border),
                ),
                child: ExpansionTile(
                  tilePadding: const EdgeInsets.symmetric(horizontal: 14),
                  childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                  title: Text(
                    '${data['title'] ?? 'دليل بلا عنوان'}',
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 13.5,
                    ),
                  ),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      if ('${data['summary'] ?? ''}'.trim().isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            '${data['summary']}',
                            style: TextStyle(fontSize: 11.5, color: T.muted),
                          ),
                        ),
                      if (steps.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Row(
                            children: <Widget>[
                              Expanded(
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(6),
                                  child: LinearProgressIndicator(
                                    value: _loadingProgress ? 0 : ratio,
                                    minHeight: 5,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                '${doneSteps.length}/${steps.length}',
                                style: TextStyle(fontSize: 10.5, color: T.muted),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                  children: <Widget>[
                    for (int i = 0; i < steps.length; i++)
                      CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        value: doneSteps.contains(i),
                        onChanged: (bool? v) => _toggle(doc.id, i, v ?? false),
                        title: Text(
                          steps[i],
                          style: const TextStyle(fontSize: 12.5, height: 1.5),
                        ),
                      ),
                    if (steps.isEmpty)
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: Text(
                          '${data['body'] ?? 'لم تُضف خطوات لهذا الدليل بعد.'}',
                          style: TextStyle(fontSize: 12.5, color: T.muted),
                        ),
                      ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}
