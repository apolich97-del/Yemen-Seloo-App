import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/routes/app_routes.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../admin/role_guard.dart';
import '../data/support_requests_service.dart';

/// شاشة الموظفين لمعالجة طلبات التواصل (`support_requests`) والرد عبر الواتساب.
class SupportRequestsScreen extends StatefulWidget {
  const SupportRequestsScreen({super.key});

  @override
  State<SupportRequestsScreen> createState() => _SupportRequestsScreenState();
}

class _SupportRequestsScreenState extends State<SupportRequestsScreen> {
  final _service = SupportRequestsService();
  bool _cleaning = false;

  bool get _isAdmin {
    if (!Get.isRegistered<AuthService>()) return false;
    final auth = Get.find<AuthService>();
    final role = auth.user.value?.role ?? '';
    return role == 'admin' || role == 'manager' || role == 'owner';
  }

  Future<void> _replyWhatsApp(SupportRequest req) async {
    final msg = SupportRequestsService.buildStaffReplyMessage(req);
    final url = SupportRequestsService.buildWhatsappUrl(req.phone, message: msg);
    final uri = Uri.tryParse(url);
    if (req.isPending) {
      try {
        await _service.markInProgress(req.id);
      } catch (_) {}
    }
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else {
      Get.snackbar('رقم غير صالح', 'تعذر إنشاء رابط واتساب لهذا الرقم: ${req.phone}');
    }
  }

  Future<void> _resolve(SupportRequest req) async {
    try {
      await _service.markResolved(req.id);
      Get.snackbar('تم التحديث', 'تم تعليم الطلب كـ «تم الحل».');
    } catch (e) {
      Get.snackbar('تعذر التحديث', '$e');
    }
  }

  Future<void> _deleteOne(SupportRequest req) async {
    try {
      await _service.deleteRequest(req.id);
      Get.snackbar('تم الحذف', 'تم حذف الطلب بنجاح.');
    } catch (e) {
      Get.snackbar('تعذر الحذف', '$e');
    }
  }

  Future<void> _cleanOldResolved() async {
    setState(() => _cleaning = true);
    try {
      final deleted = await _service.deleteOldResolved(olderThanDays: 30);
      Get.snackbar('تم التنظيف', 'تم حذف $deleted طلب محلول أقدم من 30 يوماً.');
    } catch (e) {
      Get.snackbar('تعذر التنظيف', '$e');
    } finally {
      if (mounted) setState(() => _cleaning = false);
    }
  }

  Widget _buildCard(SupportRequest req, {required bool isResolvedTab}) {
    final badgeColor = req.isResolved
        ? const Color(0xFF10B981)
        : req.isInProgress
            ? const Color(0xFFF59E0B)
            : T.primary;

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    req.name.isEmpty ? 'عميل' : req.name,
                    style: TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 14,
                      color: T.text,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: badgeColor.withOpacity(0.14),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    req.statusLabelAr,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: badgeColor,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              req.phone,
              style: TextStyle(fontSize: 12.5, color: T.muted, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            if (req.orderNo.isNotEmpty || req.orderId.isNotEmpty) ...<Widget>[
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: T.primary.withOpacity(0.1),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'طلب: ${req.orderNo.isNotEmpty ? req.orderNo : req.orderId}',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: T.primary,
                      ),
                    ),
                  ),
                  if (req.orderId.isNotEmpty)
                    TextButton.icon(
                      onPressed: () => Get.toNamed(
                        AppRoutes.orderDetail,
                        arguments: req.orderId,
                      ),
                      icon: const Icon(Icons.open_in_new_rounded, size: 15),
                      label: const Text('فتح تفاصيل الطلب', style: TextStyle(fontSize: 11.5)),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: T.bg,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                req.message,
                style: TextStyle(fontSize: 13, color: T.text, height: 1.4),
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: <Widget>[
                ElevatedButton.icon(
                  onPressed: () => _replyWhatsApp(req),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF16A34A),
                    foregroundColor: Colors.white,
                  ),
                  icon: const Icon(Icons.chat_rounded, size: 16),
                  label: const Text('رد عبر الواتساب'),
                ),
                if (!isResolvedTab)
                  OutlinedButton.icon(
                    onPressed: () => _resolve(req),
                    icon: const Icon(Icons.check_circle_outline_rounded, size: 16),
                    label: const Text('تم الحل'),
                  ),
                if (_isAdmin && isResolvedTab)
                  TextButton.icon(
                    onPressed: () => _deleteOne(req),
                    style: TextButton.styleFrom(foregroundColor: Colors.red),
                    icon: const Icon(Icons.delete_outline_rounded, size: 16),
                    label: const Text('حذف'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildList(Stream<List<SupportRequest>> stream, {required bool resolved}) {
    return StreamBuilder<List<SupportRequest>>(
      stream: stream,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snap.hasError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text('تعذر تحميل الطلبات: ${snap.error}', textAlign: TextAlign.center),
            ),
          );
        }
        final items = snap.data ?? const <SupportRequest>[];
        if (items.isEmpty) {
          return Center(
            child: Text(
              resolved ? 'لا توجد طلبات محلولة حالياً.' : 'لا توجد طلبات تواصل مفتوحة الآن.',
              style: TextStyle(color: T.muted, fontWeight: FontWeight.w600),
            ),
          );
        }
        return ListView.builder(
          padding: const EdgeInsets.all(14),
          itemCount: items.length,
          itemBuilder: (_, i) => _buildCard(items[i], isResolvedTab: resolved),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return RoleGuard(
      allow: const <String>['admin', 'manager', 'owner', 'cs', 'support'],
      child: DefaultTabController(
        length: 2,
        child: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            backgroundColor: T.bg,
            appBar: AppBar(
              title: const Text('طلبات التواصل مع الدعم'),
              actions: <Widget>[
                if (_isAdmin)
                  IconButton(
                    tooltip: 'حذف المحلولة القديمة (+30 يوم)',
                    onPressed: _cleaning ? null : _cleanOldResolved,
                    icon: _cleaning
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.cleaning_services_outlined),
                  ),
              ],
              bottom: const TabBar(
                tabs: <Tab>[
                  Tab(text: 'مفتوحة'),
                  Tab(text: 'تم الحل'),
                ],
              ),
            ),
            body: TabBarView(
              children: <Widget>[
                _buildList(_service.watchOpenRequests(limit: 50), resolved: false),
                _buildList(_service.watchResolvedRequests(limit: 50), resolved: true),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
