import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';
import '../admin/role_guard.dart';
import 'staff_guide_screen.dart';

/// شاشة «إنذاراتي وتعاميمي» للموظفين (مستقلة خارج admin_shell.dart).
class MyWarningsDirectivesScreen extends StatefulWidget {
  const MyWarningsDirectivesScreen({super.key});

  @override
  State<MyWarningsDirectivesScreen> createState() =>
      _MyWarningsDirectivesScreenState();
}

class _MyWarningsDirectivesScreenState
    extends State<MyWarningsDirectivesScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final Map<String, TextEditingController> _replyControllers =
      <String, TextEditingController>{};

  bool _loading = true;
  String _busyId = '';
  String _error = '';
  List<QueryDocumentSnapshot<Map<String, dynamic>>> _warnings =
      <QueryDocumentSnapshot<Map<String, dynamic>>>[];
  List<Map<String, dynamic>> _directives = <Map<String, dynamic>>[];

  String get _uid => FirebaseAuth.instance.currentUser?.uid ?? '';

  bool get _canReadDirectives {
    final AuthService auth = Get.find<AuthService>();
    return auth.hasAnyRole(<String>[
      'admin',
      'manager',
      'owner',
      'cs_manager',
      'cs',
      'support',
    ]);
  }

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    for (final TextEditingController c in _replyControllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _ctrlFor(String id) {
    return _replyControllers.putIfAbsent(id, TextEditingController.new);
  }

  int _toMillis(Object? val) {
    if (val is Timestamp) return val.millisecondsSinceEpoch;
    if (val is String) {
      return DateTime.tryParse(val)?.millisecondsSinceEpoch ?? 0;
    }
    return 0;
  }

  Future<void> _loadAll() async {
    if (_uid.isEmpty) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (mounted) {
      setState(() {
        _loading = true;
        _error = '';
      });
    }
    try {
      final QuerySnapshot<Map<String, dynamic>> warnSnap = await _db
          .collection('staff_warnings')
          .where('targetUid', isEqualTo: _uid)
          .orderBy('createdAt', descending: true)
          .limit(20)
          .get();

      final List<Map<String, dynamic>> mergedDirectives =
          <Map<String, dynamic>>[];
      if (_canReadDirectives) {
        // استعلامان منفصلان مقيّدان بـ limit(10) لتوافق قواعد Firestore
        final List<QuerySnapshot<Map<String, dynamic>>> snaps =
            await Future.wait<QuerySnapshot<Map<String, dynamic>>>(<Future<
                QuerySnapshot<Map<String, dynamic>>>>[
          _db
              .collection('staff_directives')
              .where('isActive', isEqualTo: true)
              .where('targetScope', isEqualTo: 'all_cs')
              .orderBy('createdAt', descending: true)
              .limit(10)
              .get(),
          _db
              .collection('staff_directives')
              .where('isActive', isEqualTo: true)
              .where('targetUid', isEqualTo: _uid)
              .orderBy('createdAt', descending: true)
              .limit(10)
              .get(),
        ]);
        final Map<String, Map<String, dynamic>> byId =
            <String, Map<String, dynamic>>{};
        for (final QuerySnapshot<Map<String, dynamic>> s in snaps) {
          for (final QueryDocumentSnapshot<Map<String, dynamic>> d in s.docs) {
            final Map<String, dynamic> data =
                Map<String, dynamic>.from(d.data());
            data['id'] = d.id;
            byId[d.id] = data;
          }
        }
        mergedDirectives.addAll(byId.values);
        mergedDirectives.sort((Map<String, dynamic> a, Map<String, dynamic> b) =>
            _toMillis(b['createdAt']).compareTo(_toMillis(a['createdAt'])));
      }

      if (!mounted) return;
      setState(() {
        _warnings = warnSnap.docs;
        _directives = mergedDirectives;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذر تحميل الإنذارات والتعاميم حالياً.';
        _loading = false;
      });
      debugPrint('[my_warnings] $e');
    }
  }

  Future<void> _respondWarning(String id, String status) async {
    final String reply = _ctrlFor(id).text.trim();
    if (status == 'appealed' && (reply.length < 3 || reply.length > 500)) {
      Get.snackbar('توضيح مطلوب', 'عند الاعتراض يجب كتابة توضيح من 3 إلى 500 حرف.');
      return;
    }
    setState(() => _busyId = id);
    try {
      await _db.collection('staff_warnings').doc(id).update(<String, Object?>{
        'acknowledgedAt': FieldValue.serverTimestamp(),
        'status': status,
        'employeeReply': reply.isEmpty ? null : reply,
        'updatedAt': FieldValue.serverTimestamp(),
      });
      if (!mounted) return;
      Get.snackbar(
        'تم الحفظ',
        status == 'appealed'
            ? 'تم إرسال اعتراضك وتوضيحك.'
            : 'تم تسجيل إقرارك بالاطلاع.',
      );
      await _loadAll();
    } catch (e) {
      if (mounted) {
        Get.snackbar('تعذر الحفظ', 'قد يكون تم الإقرار سابقاً أو لا توجد صلاحية.');
      }
    } finally {
      if (mounted) setState(() => _busyId = '');
    }
  }

  Future<void> _ackDirective(String id) async {
    if (_uid.isEmpty) return;
    setState(() => _busyId = 'dir_$id');
    try {
      await _db.collection('staff_directives').doc(id).update(<String, Object?>{
        'readByUids': FieldValue.arrayUnion(<String>[_uid]),
      });
      if (!mounted) return;
      Get.snackbar('تم التأكيد', 'تم تأكيد قراءة التعميم.');
      await _loadAll();
    } catch (e) {
      if (mounted) {
        Get.snackbar('تعذر التأكيد', 'لم يُحفظ تأكيد القراءة.');
      }
    } finally {
      if (mounted) setState(() => _busyId = '');
    }
  }

  String _severityAr(String s) => switch (s) {
        'notice' => 'تنبيه',
        'final_warning' => 'إنذار نهائي',
        _ => 'إنذار',
      };

  String _statusAr(String s) => switch (s) {
        'acknowledged' => 'مُقرَّر به',
        'appealed' => 'مُعترض عليه',
        'revoked_by_admin' => 'مُلغى من الإدارة',
        _ => 'نشط',
      };

  @override
  Widget build(BuildContext context) {
    QueryDocumentSnapshot<Map<String, dynamic>>? urgent;
    for (final QueryDocumentSnapshot<Map<String, dynamic>> w in _warnings) {
      final Map<String, dynamic> d = w.data();
      if (d['status'] == 'active' &&
          d['severity'] == 'final_warning' &&
          d['acknowledgedAt'] == null) {
        urgent = w;
        break;
      }
    }

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('إنذاراتي وتعاميمي'),
          actions: <Widget>[
            IconButton(
              onPressed: _loadAll,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        body: RoleGuard(
          allow: StaffGuideScreen.staffRoles,
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _loadAll,
                  child: ListView(
                    padding: const EdgeInsets.all(12),
                    children: <Widget>[
                      if (_error.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Text(
                            _error,
                            style: TextStyle(color: T.danger, fontSize: 12.5),
                          ),
                        ),
                      if (urgent != null)
                        Card(
                          color: T.danger.withValues(alpha: 0.1),
                          margin: const EdgeInsets.only(bottom: 12),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Row(
                                  children: <Widget>[
                                    Icon(Icons.warning_amber_rounded,
                                        color: T.danger),
                                    const SizedBox(width: 6),
                                    Expanded(
                                      child: Text(
                                        'تنبيه حرج: لديك إنذار نهائي بانتظار الإقرار',
                                        style: TextStyle(
                                          color: T.danger,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  '${urgent.data()['reason'] ?? ''}',
                                  style: const TextStyle(fontSize: 12.5),
                                ),
                              ],
                            ),
                          ),
                        ),
                      Text(
                        'الإنذارات والتنبيهات (${_warnings.length})',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14,
                        ),
                      ),
                      const SizedBox(height: 8),
                      if (_warnings.isEmpty)
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text(
                              'لا توجد لديك أي إنذارات أو تنبيهات.',
                              style: TextStyle(color: T.muted, fontSize: 12.5),
                            ),
                          ),
                        ),
                      for (final QueryDocumentSnapshot<Map<String, dynamic>> w
                          in _warnings)
                        _buildWarningCard(w),
                      const SizedBox(height: 16),
                      Text(
                        'التعاميم الإدارية (${_directives.length})',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14,
                        ),
                      ),
                      const SizedBox(height: 8),
                      if (!_canReadDirectives)
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text(
                              'التعاميم مخصصة حالياً لفريق خدمة العملاء.',
                              style: TextStyle(color: T.muted, fontSize: 12.5),
                            ),
                          ),
                        )
                      else if (_directives.isEmpty)
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text(
                              'لا توجد تعاميم نشطة حالياً.',
                              style: TextStyle(color: T.muted, fontSize: 12.5),
                            ),
                          ),
                        )
                      else
                        for (final Map<String, dynamic> d in _directives)
                          _buildDirectiveCard(d),
                    ],
                  ),
                ),
        ),
      ),
    );
  }

  Widget _buildWarningCard(QueryDocumentSnapshot<Map<String, dynamic>> w) {
    final Map<String, dynamic> d = w.data();
    final String status = '${d['status'] ?? 'active'}';
    final String severity = '${d['severity'] ?? 'warning'}';
    final bool locked =
        d['acknowledgedAt'] != null || status == 'revoked_by_admin';
    final String reply = '${d['employeeReply'] ?? ''}'.trim();

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: (severity == 'final_warning' ? T.danger : T.warning)
                        .withValues(alpha: 0.15),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    _severityAr(severity),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color:
                          severity == 'final_warning' ? T.danger : T.warning,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  _statusAr(status),
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              '${d['reason'] ?? ''}',
              style: const TextStyle(fontSize: 13, height: 1.45),
            ),
            const SizedBox(height: 4),
            Text(
              'صادر من: ${d['issuedByName'] ?? 'مشرف'}',
              style: TextStyle(fontSize: 11, color: T.muted),
            ),
            const SizedBox(height: 8),
            if (locked)
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: T.soft,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  reply.isNotEmpty
                      ? 'ردّك المسجل: $reply'
                      : 'تم تسجيل الإقرار بالاطلاع.',
                  style: const TextStyle(fontSize: 12),
                ),
              )
            else ...<Widget>[
              TextField(
                controller: _ctrlFor(w.id),
                maxLength: 500,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'توضيح أو اعتراض (إلزامي للاعتراض: 3–500 حرف)',
                  isDense: true,
                ),
              ),
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: <Widget>[
                  ElevatedButton(
                    onPressed: _busyId == w.id
                        ? null
                        : () => _respondWarning(w.id, 'acknowledged'),
                    child: const Text('تم الاطلاع والإقرار'),
                  ),
                  OutlinedButton(
                    onPressed: _busyId == w.id
                        ? null
                        : () => _respondWarning(w.id, 'appealed'),
                    child: const Text('إرسال اعتراض وتوضيح'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildDirectiveCard(Map<String, dynamic> d) {
    final String id = '${d['id'] ?? ''}';
    final List<String> reads = d['readByUids'] is List
        ? (d['readByUids'] as List<dynamic>).map((dynamic e) => '$e').toList()
        : <String>[];
    final bool isRead = reads.contains(_uid);

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              '${d['title'] ?? ''}',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
            ),
            const SizedBox(height: 6),
            Text(
              '${d['body'] ?? ''}',
              style: const TextStyle(fontSize: 12.5, height: 1.5),
            ),
            const SizedBox(height: 8),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: <Widget>[
                Text(
                  'من: ${d['issuedByName'] ?? 'مشرف'}',
                  style: TextStyle(fontSize: 11, color: T.muted),
                ),
                if (isRead)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(Icons.check_circle, size: 16, color: T.success),
                      const SizedBox(width: 4),
                      Text(
                        'تم تأكيد القراءة',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                          color: T.success,
                        ),
                      ),
                    ],
                  )
                else
                  ElevatedButton(
                    onPressed:
                        _busyId == 'dir_$id' ? null : () => _ackDirective(id),
                    child: const Text('تأكيد القراءة'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
