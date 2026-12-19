import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/services/auth_worker_service.dart';
import '../../../core/theme/app_theme.dart';

/// شاشة إدارة «توثيق الأرقام» وتذاكر استعادة الرمز السري (`pin_reset_tickets`).
class PhoneVerificationAdminScreen extends StatefulWidget {
  const PhoneVerificationAdminScreen({super.key});

  @override
  State<PhoneVerificationAdminScreen> createState() =>
      _PhoneVerificationAdminScreenState();
}

class _PhoneVerificationAdminScreenState
    extends State<PhoneVerificationAdminScreen> {
  final _worker = AuthWorkerService();
  final Set<String> _busyIds = <String>{};

  Future<void> _confirmPhone(String uid, String name) async {
    setState(() => _busyIds.add(uid));
    final AuthWorkerResponse res = await _worker.verifyPhoneManual(uid);
    if (!mounted) return;
    setState(() => _busyIds.remove(uid));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          res.ok
              ? 'تم تأكيد رقم $name بنجاح وتفعيل هدية الانطلاق.'
              : res.error,
        ),
      ),
    );
  }

  Future<void> _issueTempPin(String uid, String phone) async {
    setState(() => _busyIds.add('pin_$uid'));
    final AuthWorkerResponse res =
        await _worker.adminCreateTempPin(targetUid: uid, phone: phone);
    if (!mounted) return;
    setState(() => _busyIds.remove('pin_$uid'));
    if (!res.ok) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.error)),
      );
      return;
    }
    final String tempPin = (res.data['tempPin'] ?? '').toString();
    final String cleanPhone =
        AuthWorkerService.normalizePhone((res.data['phone'] ?? phone).toString());
    final String msg =
        'مرحباً، رمز استعادة الدخول المؤقت في يمن سيلو هو: $tempPin (صالح لمدة 3 دقائق فقط).';
    final Uri wa = Uri.parse(
      'https://wa.me/$cleanPhone?text=${Uri.encodeComponent(msg)}',
    );
    await launchUrl(wa, mode: LaunchMode.externalApplication);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('تم إصدار الرمز المؤقت ($tempPin) وفتح واتساب.')),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: DefaultTabController(
        length: 2,
        child: Scaffold(
          backgroundColor: T.bg,
          appBar: AppBar(
            title: const Text('توثيق الأرقام واستعادة الرموز'),
            bottom: const TabBar(
              tabs: <Tab>[
                Tab(text: 'غير الموثقين'),
                Tab(text: 'تذاكر استعادة PIN'),
              ],
            ),
          ),
          body: TabBarView(
            children: <Widget>[
              StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: FirebaseFirestore.instance
                    .collection('users')
                    .where('phoneVerified', isEqualTo: false)
                    .orderBy('createdAt', descending: true)
                    .limit(100)
                    .snapshots(),
                builder: (
                  BuildContext context,
                  AsyncSnapshot<QuerySnapshot<Map<String, dynamic>>> snap,
                ) {
                  if (snap.hasError) {
                    return Center(child: Text('تعذر التحميل: ${snap.error}'));
                  }
                  if (!snap.hasData) {
                    return const Center(child: CircularProgressIndicator());
                  }
                  final docs = snap.data!.docs;
                  if (docs.isEmpty) {
                    return const Center(
                      child: Text('لا توجد أرقام بانتظار التوثيق حالياً ✓'),
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.all(14),
                    itemCount: docs.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (BuildContext context, int i) {
                      final d = docs[i].data();
                      final String uid = docs[i].id;
                      final String name = (d['fullName'] ??
                              '${d['firstName'] ?? ''} ${d['lastName'] ?? ''}')
                          .toString()
                          .trim();
                      final String phone = (d['phone'] ?? '').toString();
                      final String code = (d['verifyCode'] ?? '').toString();
                      final bool busy = _busyIds.contains(uid);
                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              name.isEmpty ? 'عميل' : name,
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text('الجوال: $phone · كود التوثيق: $code',
                                style: TextStyle(fontSize: 12, color: T.muted)),
                            const SizedBox(height: 10),
                            ElevatedButton.icon(
                              onPressed:
                                  busy ? null : () => _confirmPhone(uid, name),
                              icon: const Icon(Icons.verified_outlined),
                              label: Text(
                                busy ? 'جارٍ التأكيد...' : 'تأكيد الرقم',
                              ),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF16A34A),
                                foregroundColor: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
              StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: FirebaseFirestore.instance
                    .collection('pin_reset_tickets')
                    .limit(100)
                    .snapshots(),
                builder: (
                  BuildContext context,
                  AsyncSnapshot<QuerySnapshot<Map<String, dynamic>>> snap,
                ) {
                  if (snap.hasError) {
                    return Center(child: Text('تعذر التحميل: ${snap.error}'));
                  }
                  if (!snap.hasData) {
                    return const Center(child: CircularProgressIndicator());
                  }
                  final docs = snap.data!.docs;
                  if (docs.isEmpty) {
                    return const Center(
                      child: Text('لا توجد تذاكر استعادة PIN حالياً.'),
                    );
                  }
                  return ListView.separated(
                    padding: const EdgeInsets.all(14),
                    itemCount: docs.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (BuildContext context, int i) {
                      final d = docs[i].data();
                      final String uid = docs[i].id;
                      final String phone = (d['phone'] ?? '').toString();
                      final String name = (d['inputFullName'] ?? '').toString();
                      final String status = (d['status'] ?? '').toString();
                      final bool busy = _busyIds.contains('pin_$uid');
                      return Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text('$name · $phone',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w800)),
                            const SizedBox(height: 4),
                            Text('الحالة: $status',
                                style: TextStyle(fontSize: 12, color: T.muted)),
                            const SizedBox(height: 10),
                            ElevatedButton.icon(
                              onPressed: busy
                                  ? null
                                  : () => _issueTempPin(uid, phone),
                              icon: const Icon(Icons.vpn_key_outlined),
                              label: const Text(
                                  'إنشاء رمز مؤقت (3 دقائق) + واتساب'),
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}
