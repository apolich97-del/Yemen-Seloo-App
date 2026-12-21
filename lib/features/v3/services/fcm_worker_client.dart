import 'dart:convert';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

import 'public_tracking_service.dart';

/// عميل إشعارات FCM عبر Cloudflare Worker (بدون أي كشف لتوكنات الموظفين للعميل).
class FcmWorkerClient {
  static const String defaultWorkerUrl =
      'https://yemen-seloo-fcm.yemen-seloo.workers.dev';

  final PublicTrackingService _configService;

  FcmWorkerClient({PublicTrackingService? configService})
      : _configService = configService ?? PublicTrackingService();

  Future<String> _resolveBaseUrl() async {
    try {
      final cfg = await _configService.getSheinBridgeConfigCached();
      final configured = (cfg['fcmWorkerUrl'] ?? '').toString().trim();
      if (configured.isNotEmpty) {
        return configured.replaceAll(RegExp(r'/+$'), '');
      }
    } catch (_) {}
    return defaultWorkerUrl;
  }

  Future<bool> _post(String path, Map<String, dynamic> payload) async {
    final user = FirebaseAuth.instance.currentUser;
    final idToken = await user?.getIdToken();
    if (idToken == null || idToken.isEmpty) return false;
    final base = await _resolveBaseUrl();
    try {
      final res = await http.post(
        Uri.parse('$base$path'),
        headers: <String, String>{
          'Authorization': 'Bearer $idToken',
          'Content-Type': 'application/json',
        },
        body: jsonEncode(payload),
      );
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      return false;
    }
  }

  /// إرسال إشعار FCM فوري لتوكن مباشر (توافق مع الاستدعاءات السابقة).
  Future<bool> sendPush({
    required String fcmToken,
    required String title,
    required String body,
    Map<String, String>? data,
  }) async {
    if (fcmToken.trim().isEmpty || title.trim().isEmpty || body.trim().isEmpty) {
      return false;
    }
    return _post('', <String, dynamic>{
      'fcmToken': fcmToken.trim(),
      'title': title.trim(),
      'body': body.trim(),
      'data': data ?? <String, String>{},
    });
  }

  /// إشعار أدوار الموظفين عبر السيرفر دون قراءة أو كشف توكناتهم للعميل.
  Future<bool> notifyStaffRole({
    required List<String> roles,
    required String title,
    required String body,
    Map<String, String>? data,
  }) async {
    final cleanRoles =
        roles.map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    if (cleanRoles.isEmpty || title.trim().isEmpty || body.trim().isEmpty) {
      return false;
    }
    return _post('/notify-staff-role', <String, dynamic>{
      'roles': cleanRoles,
      'title': title.trim(),
      'body': body.trim(),
      'data': data ?? <String, String>{},
    });
  }

  /// إشعار عميل محدد عبر السيرفر (يتطلب صلاحية موظف مصرح له).
  Future<bool> notifyCustomer({
    required String customerId,
    required String title,
    required String body,
    Map<String, String>? data,
  }) async {
    if (customerId.trim().isEmpty || title.trim().isEmpty || body.trim().isEmpty) {
      return false;
    }
    return _post('/notify-customer', <String, dynamic>{
      'customerId': customerId.trim(),
      'title': title.trim(),
      'body': body.trim(),
      'data': data ?? <String, String>{},
    });
  }

  Future<bool> notifySupportTeam({
    required String requestId,
    required String customerName,
    required String whatsappUrl,
  }) {
    return notifyStaffRole(
      roles: const <String>['cs', 'admin'],
      title: 'طلب تواصل جديد من عميل',
      body: customerName.trim().isEmpty
          ? 'طلب تواصل جديد بانتظار الرد عبر الواتساب'
          : 'طلب تواصل جديد من $customerName',
      data: <String, String>{
        'type': 'support_request',
        'requestId': requestId,
        'whatsappUrl': whatsappUrl,
      },
    );
  }

  Future<bool> notifySorterAssigned({
    required String shipmentCode,
    String orderId = '',
  }) {
    return notifyStaffRole(
      roles: const <String>['sorter'],
      title: 'شحنة جديدة مُسندة للفرز',
      body: 'تم إسناد الشحنة $shipmentCode لقسم الفرز.',
      data: <String, String>{
        'type': 'shipment_sorter',
        'shipmentCode': shipmentCode,
        'orderId': orderId,
      },
    );
  }

  Future<bool> notifyCollectorReady({
    required String sectionCode,
    String orderId = '',
  }) {
    return notifyStaffRole(
      roles: const <String>['collector'],
      title: 'أقسام جاهزة للتجميع',
      body: 'القسم $sectionCode جاهز للتجميع الآن.',
      data: <String, String>{
        'type': 'shipment_collector',
        'sectionCode': sectionCode,
        'orderId': orderId,
      },
    );
  }

  Future<bool> notifyAccountantTransfer({
    required String orderNo,
    required String orderId,
  }) {
    return notifyStaffRole(
      roles: const <String>['accountant'],
      title: 'حوالة مالية جديدة للمراجعة',
      body: 'تم رفع حوالة جديدة للطلب $orderNo.',
      data: <String, String>{
        'type': 'new_transfer',
        'orderNo': orderNo,
        'orderId': orderId,
      },
    );
  }

  Future<bool> notifyDriverDelivery({
    required String orderNo,
    required String orderId,
  }) {
    return notifyStaffRole(
      roles: const <String>['driver'],
      title: 'طلب توصيل جديد مُسند إليك',
      body: 'تم إسناد توصيل الطلب $orderNo.',
      data: <String, String>{
        'type': 'shipment_driver',
        'orderNo': orderNo,
        'orderId': orderId,
      },
    );
  }

  Future<bool> notifyExpediteRequest({
    required String orderId,
    required String orderNo,
    required String customerName,
  }) {
    final displayNo = orderNo.trim().isNotEmpty ? orderNo.trim() : orderId;
    final cleanName = customerName.trim();
    return notifyStaffRole(
      roles: const <String>['admin', 'cs', 'support', 'dispatch_manager'],
      title: 'طلب تسريع شحن #$displayNo',
      body: cleanName.isEmpty
          ? 'طلب العميل تسريع شحن الطلب $displayNo.'
          : 'طلب العميل $cleanName تسريع شحن الطلب $displayNo.',
      data: <String, String>{
        'type': 'expedite',
        'orderId': orderId,
        'orderNo': displayNo,
        'customerName': cleanName,
      },
    );
  }

  Future<bool> notifyAdminDelayAlert({
    required String title,
    required String body,
    String orderId = '',
  }) {
    return notifyStaffRole(
      roles: const <String>['admin'],
      title: title,
      body: body,
      data: <String, String>{
        'type': 'delay_alert',
        'orderId': orderId,
      },
    );
  }
}
