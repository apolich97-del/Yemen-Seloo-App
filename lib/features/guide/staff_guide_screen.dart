import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import '../admin/role_guard.dart';

/// الدليل الإرشادي المصوّر للموظفين (staff_guides على R2 — محظور على العملاء).
/// يحافظ على نفس التوقيع الافتراضي لتوافق admin_shell.dart دون تعديله،
/// ويدعم الفتح المستقل عبر standalone: true من AppRoutes.staffGuides.
class StaffGuideScreen extends StatefulWidget {
  const StaffGuideScreen({super.key, this.standalone = false});

  final bool standalone;

  /// كل أدوار الفريق المصرح لها بفتح شاشة الدليل.
  static const List<String> staffRoles = <String>[
    'admin',
    'manager',
    'owner',
    'cs_manager',
    'cs',
    'support',
    'marketer',
    'couponer',
    'divider',
    'splitter',
    'uploader',
    'shipping',
    'dispatch_manager',
    'sorter',
    'consolidator',
    'collector',
    'gov_shipping',
    'courier',
    'driver',
    'accounting',
    'accountant',
  ];

  @override
  State<StaffGuideScreen> createState() => _StaffGuideScreenState();
}

class _StaffGuideScreenState extends State<StaffGuideScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final Map<String, Set<int>> _progress = <String, Set<int>>{};
  bool _loadingProgress = true;
  bool _loadingGuides = true;
  String _error = '';
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _guides =
      <QueryDocumentSnapshot<Map<String, dynamic>>>[];

  String get _uid => FirebaseAuth.instance.currentUser?.uid ?? '';

  @override
  void initState() {
    super.initState();
    _loadProgress();
    _loadGuides();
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
                .map((Object? e) =>
                    e is num ? e.toInt() : int.tryParse('$e') ?? -1)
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

  Future<void> _loadGuides() async {
    if (mounted) {
      setState(() {
        _loadingGuides = true;
        _error = '';
      });
    }
    try {
      final AuthService auth = Get.find<AuthService>();
      final String currentUserRole = auth.role.trim().toLowerCase();
      // الاستعلام الإلزامي المتوافق مع firestore.rules
      final QuerySnapshot<Map<String, dynamic>> snap = await _db
          .collection('staff_guides')
          .where('visibleForRoles', arrayContains: currentUserRole)
          .where('isActive', isEqualTo: true)
          .orderBy('updatedAt', descending: true)
          .limit(25)
          .get();
      if (!mounted) return;
      setState(() {
        _guides = snap.docs;
        _loadingGuides = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل الدليل الإرشادي حالياً.';
        _loadingGuides = false;
      });
      debugPrint('[staff_guide] تعذر تحميل الأدلة: $e');
    }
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

  bool _isSafeHttpsUrl(String raw) {
    final String u = raw.trim();
    return u.startsWith('https://') && !u.startsWith('data:');
  }

  Widget _buildBody(BuildContext context) {
    if (_loadingGuides) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error.isNotEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(Icons.error_outline, size: 40, color: T.danger),
              const SizedBox(height: 8),
              Text(_error, style: TextStyle(color: T.muted, fontSize: 13)),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: _loadGuides,
                icon: const Icon(Icons.refresh),
                label: const Text('إعادة المحاولة'),
              ),
            ],
          ),
        ),
      );
    }
    if (_guides.isEmpty) {
      final AuthService auth = Get.find<AuthService>();
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            'لا توجد أدلة إرشادية مصوّرة مخصصة لدورك (${auth.roleLabelAr}) حالياً.',
            textAlign: TextAlign.center,
            style: TextStyle(color: T.muted, fontSize: 13),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadGuides,
      child: ListView.builder(
        padding: const EdgeInsets.all(12),
        itemCount: _guides.length,
        itemBuilder: (BuildContext context, int idx) {
          final QueryDocumentSnapshot<Map<String, dynamic>> doc = _guides[idx];
          final Map<String, dynamic> data = doc.data();
          final String title = '${data['title'] ?? 'دليل عمل'}'.trim();
          final Object? rawSteps = data['steps'];
          final List<Map<String, dynamic>> steps = rawSteps is List
              ? rawSteps
                  .whereType<Map>()
                  .map((Map<dynamic, dynamic> m) =>
                      m.map((dynamic k, dynamic v) => MapEntry('$k', v)))
                  .toList()
              : <Map<String, dynamic>>[];
          final Set<int> doneSteps = _progress[doc.id] ?? <int>{};
          final double ratio =
              steps.isEmpty ? 0 : (doneSteps.length / steps.length).clamp(0, 1);

          return Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: ExpansionTile(
              initiallyExpanded: idx == 0,
              tilePadding:
                  const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
              title: Text(
                title,
                style:
                    const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
              ),
              subtitle: steps.isEmpty
                  ? null
                  : Padding(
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
                            style: TextStyle(fontSize: 11, color: T.muted),
                          ),
                        ],
                      ),
                    ),
              children: <Widget>[
                for (int i = 0; i < steps.length; i++)
                  Container(
                    margin: const EdgeInsets.only(top: 10),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: T.soft,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: T.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        CheckboxListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: doneSteps.contains(i),
                          onChanged: (bool? v) =>
                              _toggle(doc.id, i, v ?? false),
                          title: Text(
                            '${i + 1}. ${steps[i]['title'] ?? 'الخطوة ${i + 1}'}',
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if ('${steps[i]['body'] ?? ''}'.trim().isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              '${steps[i]['body']}'.trim(),
                              style: const TextStyle(
                                fontSize: 12.5,
                                height: 1.5,
                              ),
                            ),
                          ),
                        if (_isSafeHttpsUrl('${steps[i]['imageUrl'] ?? ''}'))
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.network(
                              '${steps[i]['imageUrl']}'.trim(),
                              fit: BoxFit.contain,
                              cacheWidth: 960,
                              loadingBuilder: (BuildContext ctx, Widget child,
                                  ImageChunkEvent? progress) {
                                if (progress == null) return child;
                                return Container(
                                  height: 150,
                                  alignment: Alignment.center,
                                  child: const CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                );
                              },
                              errorBuilder: (BuildContext ctx, Object err,
                                  StackTrace? st) {
                                return Container(
                                  height: 80,
                                  alignment: Alignment.center,
                                  child: Text(
                                    'تعذر تحميل لقطة الشاشة',
                                    style: TextStyle(
                                      color: T.muted,
                                      fontSize: 11.5,
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final Widget guarded = RoleGuard(
      allow: StaffGuideScreen.staffRoles,
      child: _buildBody(context),
    );
    if (!widget.standalone) return guarded;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('الدليل الإرشادي المصوّر'),
          actions: <Widget>[
            IconButton(
              onPressed: _loadGuides,
              icon: const Icon(Icons.refresh),
              tooltip: 'تحديث',
            ),
          ],
        ),
        body: guarded,
      ),
    );
  }
}
