import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart'
    show FirebaseFirestore, SetOptions;
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:get/get.dart';

import '../models/order.dart';
import '../routes/app_routes.dart';

/// إشعارات تغيير حالة الطلب والتنبيهات الفورية على الخطة المجانية (Firestore + FCM).
class PushService extends GetxService {
  static const int maxDeviceTokens = 5;

  final _fm = FirebaseMessaging.instance;
  final RxString pendingOrderId = ''.obs;
  final RxString token = ''.obs;

  StreamSubscription? _authSub;
  StreamSubscription? _ordersSub;
  StreamSubscription? _tokenRefreshSub;
  final Map<String, String> _knownStatuses = <String, String>{};
  final Map<String, String> _knownSync = <String, String>{};
  bool _seeded = false;

  /// دمج وتنقية قائمة توكنات الجهاز (إزالة المكرر والقصير وبحد أقصى 5 أجهزة).
  static List<String> mergeDeviceTokens(
    Iterable<dynamic>? existing,
    String newToken, {
    int max = maxDeviceTokens,
  }) {
    final cleanNew = newToken.trim();
    final seen = <String>{};
    final out = <String>[];
    if (cleanNew.length >= 16) {
      seen.add(cleanNew);
      out.add(cleanNew);
    }
    if (existing != null) {
      for (final item in existing) {
        final t = '$item'.trim();
        if (t.length < 16 || seen.contains(t)) continue;
        seen.add(t);
        out.add(t);
        if (out.length >= max) break;
      }
    }
    return out.take(max).toList();
  }

  Future<void> syncTokenForUser(String uid, String rawToken) async {
    final clean = rawToken.trim();
    if (uid.trim().isEmpty || clean.length < 16) return;
    try {
      final ref = FirebaseFirestore.instance.collection('users').doc(uid);
      final snap = await ref.get();
      final existing = snap.data()?['deviceTokens'];
      final merged = mergeDeviceTokens(
        existing is Iterable ? existing : null,
        clean,
      );
      await ref.set(<String, dynamic>{
        'fcmToken': clean,
        'deviceTokens': merged,
        'fcmUpdatedAt': DateTime.now().toIso8601String(),
      }, SetOptions(merge: true));
    } catch (e) {
      debugPrint('push token sync: $e');
    }
  }

  void _handleNotificationTap(Map<String, dynamic> data) {
    final type = '${data['type'] ?? ''}'.trim();
    final orderId = '${data['orderId'] ?? ''}'.trim();
    final requestId = '${data['requestId'] ?? ''}'.trim();

    if (type == 'support_request' || requestId.isNotEmpty) {
      Get.toNamed(AppRoutes.supportRequests, arguments: requestId);
      return;
    }
    if (type == 'new_transfer' || type == 'transfer') {
      if (orderId.isNotEmpty) {
        Get.toNamed(AppRoutes.orderDetail, arguments: orderId);
      } else {
        Get.toNamed(AppRoutes.admin);
      }
      return;
    }
    if (orderId.isNotEmpty) {
      pendingOrderId.value = orderId;
      Get.toNamed(AppRoutes.orderDetail, arguments: orderId);
      return;
    }
    Get.toNamed(AppRoutes.notifications);
  }

  Future<void> init() async {
    try {
      final settings = await _fm.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      if (settings.authorizationStatus != AuthorizationStatus.denied) {
        final t = await _fm.getToken();
        if (t != null && t.trim().isNotEmpty) {
          token.value = t.trim();
          final uid = FirebaseAuth.instance.currentUser?.uid;
          if (uid != null) {
            await syncTokenForUser(uid, token.value);
          }
        }
        _tokenRefreshSub?.cancel();
        _tokenRefreshSub = _fm.onTokenRefresh.listen((t) {
          final clean = t.trim();
          if (clean.isEmpty) return;
          token.value = clean;
          final uid = FirebaseAuth.instance.currentUser?.uid;
          if (uid != null) {
            syncTokenForUser(uid, clean);
          }
        });
      }

      FirebaseMessaging.onMessage.listen((m) {
        final id = '${m.data['orderId'] ?? ''}'.trim();
        if (id.isNotEmpty) pendingOrderId.value = id;
        final title = m.notification?.title ?? '${m.data['title'] ?? ''}'.trim();
        final body = m.notification?.body ?? '${m.data['body'] ?? ''}'.trim();
        if (title.isNotEmpty || body.isNotEmpty) {
          Get.snackbar(
            title.isEmpty ? 'إشعار جديد' : title,
            body,
            duration: const Duration(seconds: 5),
            onTap: (_) => _handleNotificationTap(m.data),
          );
        }
      });

      FirebaseMessaging.onMessageOpenedApp.listen((m) {
        _handleNotificationTap(m.data);
      });

      final initial = await _fm.getInitialMessage();
      if (initial != null) {
        Future<void>.delayed(
          const Duration(milliseconds: 500),
          () => _handleNotificationTap(initial.data),
        );
      }
    } catch (e) {
      debugPrint('push init: $e');
    }

    _authSub?.cancel();
    _authSub = FirebaseAuth.instance.authStateChanges().listen((u) {
      if (u == null) {
        _stopWatcher();
      } else {
        startOrderWatcher(u.uid);
        if (token.value.isNotEmpty) {
          syncTokenForUser(u.uid, token.value);
        }
      }
    });
  }

  void _stopWatcher() {
    _ordersSub?.cancel();
    _ordersSub = null;
    _knownStatuses.clear();
    _knownSync.clear();
    _seeded = false;
  }

  /// يراقب طلبات العميل لحظياً ويُشعره داخل التطبيق فور انتقال أي مرحلة أو وصول تعديل سعر.
  void startOrderWatcher(String uid) {
    _stopWatcher();
    _ordersSub = FirebaseFirestore.instance
        .collection('orders')
        .where('userId', isEqualTo: uid)
        .limit(50)
        .snapshots()
        .listen((snap) {
      if (!_seeded) {
        for (final doc in snap.docs) {
          final d = doc.data();
          _knownStatuses[doc.id] = (d['status'] ?? '') as String;
          _knownSync[doc.id] = (d['priceSyncStatus'] ?? '') as String;
        }
        _seeded = true;
        return;
      }
      for (final doc in snap.docs) {
        final d = doc.data();
        final orderNo = (d['orderNo'] ?? doc.id).toString();
        final st = (d['status'] ?? '').toString();
        final sync = (d['priceSyncStatus'] ?? '').toString();
        final prevSt = _knownStatuses[doc.id];
        final prevSync = _knownSync[doc.id];
        if (prevSt != null && prevSt != st && st.isNotEmpty) {
          final label = OrderStatusX.fromKey(st).labelAr;
          Get.snackbar(
            'تحديث مرحلة الطلب $orderNo',
            'انتقل طلبك الآن إلى مرحلة: $label',
            duration: const Duration(seconds: 5),
            onTap: (_) => Get.toNamed(AppRoutes.orderDetail, arguments: doc.id),
          );
        }
        if (prevSync != sync && sync == 'pending_customer') {
          Get.snackbar(
            'تحديث سعر/توفر للطلب $orderNo',
            'يرجى مراجعة التعديل المقترح من الإدارة والموافقة عليه',
            duration: const Duration(seconds: 6),
            onTap: (_) => Get.toNamed(AppRoutes.orderDetail, arguments: doc.id),
          );
        }
        _knownStatuses[doc.id] = st;
        _knownSync[doc.id] = sync;
      }
    }, onError: (_) {});
  }

  @override
  void onClose() {
    _authSub?.cancel();
    _tokenRefreshSub?.cancel();
    _stopWatcher();
    super.onClose();
  }
}
