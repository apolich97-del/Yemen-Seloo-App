import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/vip_delegate_service.dart';
import '../../../core/theme/app_theme.dart';

/// شاشة مستقلة لإدارة بوابة مندوبي VIP (VIP Delegate) وفتح/إلغاء الماسح الذكي.
class VipDelegatesScreen extends StatefulWidget {
  const VipDelegatesScreen({super.key});

  @override
  State<VipDelegatesScreen> createState() => _VipDelegatesScreenState();
}

class _VipDelegatesScreenState extends State<VipDelegatesScreen> {
  final VipDelegateService _vipService = VipDelegateService();
  final Set<String> _busyUids = <String>{};
  double _thresholdSar = VipDelegateService.defaultVipScannerThresholdSar;
  bool _loadingThreshold = true;

  static const Color _goldPrimary = Color(0xFFD49B1A);
  static const Color _goldText = Color(0xFFB47800);
  static const Color _goldBg = Color(0xFFFFFBEB);
  static const Color _goldBorder = Color(0xFFF59E0B);

  @override
  void initState() {
    super.initState();
    _loadThreshold();
  }

  Future<void> _loadThreshold() async {
    final double val = await _vipService.getVipScannerThresholdSar();
    if (!mounted) return;
    setState(() {
      _thresholdSar = val;
      _loadingThreshold = false;
    });
  }

  Future<void> _editThresholdDialog() async {
    final AuthService? auth =
        Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    if (!(auth?.isManager ?? false)) return;
    final TextEditingController ctrl = TextEditingController(
      text: _thresholdSar.toStringAsFixed(0),
    );
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تحديد حد الترقية إلى مندوب VIP'),
          content: TextField(
            controller: ctrl,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(
              labelText: 'الحد الأدنى للمشتريات (ر.س)',
              hintText: '500',
            ),
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final double? next = double.tryParse(ctrl.text.trim());
    if (next == null || next <= 0) return;
    await _vipService.saveVipScannerThresholdSar(next);
    if (!mounted) return;
    setState(() => _thresholdSar = next);
    Get.snackbar(
      'تم الحفظ ✓',
      'تم تحديث حد الترقية إلى ${next.toStringAsFixed(0)} ر.س.',
    );
  }

  Future<void> _approveDelegate(String uid, String name) async {
    if (_busyUids.contains(uid)) return;
    final String approverUid = FirebaseAuth.instance.currentUser?.uid ?? '';
    setState(() => _busyUids.add(uid));
    try {
      await _vipService.approveVipDelegate(
        targetUid: uid,
        approvedByUid: approverUid,
      );
      if (!mounted) return;
      Get.snackbar(
        'تم الاعتماد ✓',
        'تم ترقية $name إلى مندوب VIP وفتح الماسح الذكي.',
      );
    } catch (e) {
      if (!mounted) return;
      Get.snackbar('تعذر الاعتماد', '$e');
    } finally {
      if (mounted) setState(() => _busyUids.remove(uid));
    }
  }

  Future<void> _revokeScanner(String uid, String name) async {
    if (_busyUids.contains(uid)) return;
    setState(() => _busyUids.add(uid));
    try {
      await _vipService.revokeScannerAccess(targetUid: uid);
      if (!mounted) return;
      Get.snackbar(
        'تم الإلغاء',
        'تم إيقاف ميزة الماسح الذكي لحساب $name فوراً.',
      );
    } catch (e) {
      if (!mounted) return;
      Get.snackbar('تعذر الإلغاء', '$e');
    } finally {
      if (mounted) setState(() => _busyUids.remove(uid));
    }
  }

  @override
  Widget build(BuildContext context) {
    final AuthService? auth =
        Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    final bool canEditThreshold = auth?.isManager ?? false;

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('بوابة مندوبي VIP والماسح الذكي'),
          centerTitle: true,
          actions: <Widget>[
            if (canEditThreshold)
              IconButton(
                tooltip: 'تعديل حد المشتريات',
                onPressed: _editThresholdDialog,
                icon: const Icon(Icons.tune),
              ),
          ],
        ),
        body: Column(
          children: <Widget>[
            Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(12, 12, 12, 6),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: _goldBg,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: _goldBorder.withOpacity(0.55)),
              ),
              child: Row(
                children: <Widget>[
                  const Icon(
                    Icons.workspace_premium,
                    color: _goldPrimary,
                    size: 24,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      _loadingThreshold
                          ? 'جارٍ قراءة حد الترقية...'
                          : 'حد التأهل للترقية: ${_thresholdSar.toStringAsFixed(0)} ر.س — يُعرض أعلى 50 عميل حسب إجمالي المشتريات المكتملة.',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: _goldText,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                stream: FirebaseFirestore.instance
                    .collection('users')
                    .where('role', isEqualTo: 'customer')
                    .orderBy('totalPurchasedSar', descending: true)
                    .limit(50)
                    .snapshots(),
                builder: (
                  BuildContext context,
                  AsyncSnapshot<QuerySnapshot<Map<String, dynamic>>> snap,
                ) {
                  if (snap.hasError) {
                    return Center(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Text(
                          'تعذر تحميل قائمة المؤهلين: ${snap.error}',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: T.danger, fontSize: 12.5),
                        ),
                      ),
                    );
                  }
                  if (snap.connectionState == ConnectionState.waiting &&
                      !snap.hasData) {
                    return const Center(child: CircularProgressIndicator());
                  }

                  final List<QueryDocumentSnapshot<Map<String, dynamic>>> docs =
                      snap.data?.docs ??
                          const <QueryDocumentSnapshot<Map<String, dynamic>>>[];

                  final List<QueryDocumentSnapshot<Map<String, dynamic>>>
                      qualifiedForUpgrade =
                      <QueryDocumentSnapshot<Map<String, dynamic>>>[];
                  final List<QueryDocumentSnapshot<Map<String, dynamic>>>
                      approvedDelegates =
                      <QueryDocumentSnapshot<Map<String, dynamic>>>[];
                  final List<QueryDocumentSnapshot<Map<String, dynamic>>>
                      others = <QueryDocumentSnapshot<Map<String, dynamic>>>[];

                  for (final d in docs) {
                    final Map<String, dynamic> data = d.data();
                    final double total =
                        (data['totalPurchasedSar'] as num?)?.toDouble() ?? 0.0;
                    final bool unlocked = data['isScannerUnlocked'] == true;
                    if (unlocked) {
                      approvedDelegates.add(d);
                    } else if (total >= _thresholdSar) {
                      qualifiedForUpgrade.add(d);
                    } else {
                      others.add(d);
                    }
                  }

                  if (docs.isEmpty) {
                    return Center(
                      child: Text(
                        'لا توجد حسابات عملاء لعرضها حالياً.',
                        style: TextStyle(color: T.muted, fontSize: 13),
                      ),
                    );
                  }

                  return ListView(
                    padding: const EdgeInsets.fromLTRB(12, 6, 12, 24),
                    children: <Widget>[
                      _sectionHeader(
                        'مؤهلون للترقية (${qualifiedForUpgrade.length})',
                        _goldText,
                      ),
                      if (qualifiedForUpgrade.isEmpty)
                        _emptyHint('لا يوجد عملاء بانتظار الترقية حالياً.')
                      else
                        ...qualifiedForUpgrade
                            .map((d) => _buildCustomerTile(d, isQualified: true)),
                      const SizedBox(height: 12),
                      _sectionHeader(
                        'المندوبون المعتمدون حالياً (${approvedDelegates.length})',
                        T.success,
                      ),
                      if (approvedDelegates.isEmpty)
                        _emptyHint('لم يتم اعتماد مندوبي VIP بعد.')
                      else
                        ...approvedDelegates
                            .map((d) => _buildCustomerTile(d, isQualified: false)),
                      if (others.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 12),
                        _sectionHeader(
                          'عملاء دون الحد (${others.length})',
                          T.muted,
                        ),
                        ...others.map(
                          (d) => _buildCustomerTile(d, isQualified: false),
                        ),
                      ],
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _sectionHeader(String title, Color color) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
        child: Text(
          title,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w900,
            color: color,
          ),
        ),
      );

  Widget _emptyHint(String text) => Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: T.border),
        ),
        child: Text(
          text,
          style: TextStyle(fontSize: 12, color: T.muted),
        ),
      );

  Widget _buildCustomerTile(
    QueryDocumentSnapshot<Map<String, dynamic>> doc, {
    required bool isQualified,
  }) {
    final Map<String, dynamic> d = doc.data();
    final String first = '${d['firstName'] ?? ''}'.trim();
    final String last = '${d['lastName'] ?? ''}'.trim();
    final String fullName =
        [first, last].where((e) => e.isNotEmpty).join(' ').trim();
    final String displayName = fullName.isNotEmpty
        ? fullName
        : ('${d['customerCode'] ?? ''}'.trim().isNotEmpty
            ? '${d['customerCode']}'
            : 'عميل ${doc.id.substring(0, doc.id.length >= 5 ? 5 : doc.id.length)}');
    final String phone = '${d['phone'] ?? ''}'.trim();
    final double totalSar =
        (d['totalPurchasedSar'] as num?)?.toDouble() ?? 0.0;
    final bool unlocked = d['isScannerUnlocked'] == true;
    final String tier = '${d['customerTier'] ?? 'regular'}'.trim();
    final bool hasThreshold = totalSar >= _thresholdSar;
    final bool goldName = hasThreshold || unlocked || tier == 'vip_delegate';
    final bool busy = _busyUids.contains(doc.id);

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isQualified ? _goldBg : T.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: unlocked
              ? T.success.withOpacity(0.55)
              : (isQualified ? _goldBorder.withOpacity(0.75) : T.border),
          width: (isQualified || unlocked) ? 1.4 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  displayName,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                    color: goldName ? _goldText : T.text,
                  ),
                ),
              ),
              if (unlocked)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: _goldBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: _goldBorder),
                  ),
                  child: const Text(
                    '🏅 مندوب يمن سيلو',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w900,
                      color: _goldText,
                    ),
                  ),
                )
              else if (hasThreshold)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: _goldPrimary.withOpacity(0.16),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: _goldBorder),
                  ),
                  child: const Text(
                    'مؤهل للترقية',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w900,
                      color: _goldText,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: <Widget>[
              if (phone.isNotEmpty) ...<Widget>[
                Icon(Icons.phone_outlined, size: 13.5, color: T.muted),
                const SizedBox(width: 4),
                Text(
                  phone,
                  style: TextStyle(fontSize: 11.5, color: T.muted),
                ),
                const SizedBox(width: 12),
              ],
              Icon(Icons.shopping_bag_outlined, size: 13.5, color: T.primary),
              const SizedBox(width: 4),
              Text(
                'إجمالي المشتريات: ${totalSar.toStringAsFixed(2)} ر.س',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                  color: goldName ? _goldText : T.primary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: <Widget>[
              if (!unlocked)
                Expanded(
                  child: FilledButton.icon(
                    onPressed:
                        busy ? null : () => _approveDelegate(doc.id, displayName),
                    style: FilledButton.styleFrom(
                      backgroundColor: _goldPrimary,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: busy
                        ? const SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(Icons.verified_outlined, size: 17),
                    label: const Text(
                      'اعتماد كـ مندوب VIP',
                      style:
                          TextStyle(fontWeight: FontWeight.w900, fontSize: 12.5),
                    ),
                  ),
                )
              else
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed:
                        busy ? null : () => _revokeScanner(doc.id, displayName),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: T.danger,
                      side: BorderSide(color: T.danger.withOpacity(0.6)),
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: busy
                        ? SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: T.danger,
                            ),
                          )
                        : const Icon(Icons.block_outlined, size: 17),
                    label: const Text(
                      'إلغاء ميزة الماسح',
                      style:
                          TextStyle(fontWeight: FontWeight.w900, fontSize: 12.5),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
