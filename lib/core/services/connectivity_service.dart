import 'dart:async';
import 'dart:io';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

/// خدمة مراقبة الاتصال بالإنترنت، تعطيل العمليات المعتمدة على الخادم عند الانقطاع،
/// وتسجيل آخر عملية لإعادة محاولتها فور عودة الشبكة.
class ConnectivityService extends GetxService {
  final Connectivity _connectivity = Connectivity();
  StreamSubscription<List<ConnectivityResult>>? _sub;

  final RxBool isOnline = true.obs;
  final RxBool wasOffline = false.obs;
  final RxBool retrying = false.obs;
  final RxString pendingRetryLabel = ''.obs;

  Future<void> Function()? _pendingAction;

  static bool get online =>
      Get.isRegistered<ConnectivityService>()
          ? Get.find<ConnectivityService>().isOnline.value
          : true;

  @override
  void onInit() {
    super.onInit();
    checkConnectivity();
    _sub = _connectivity.onConnectivityChanged.listen((List<ConnectivityResult> results) {
      _handleResults(results);
    });
  }

  @override
  void onClose() {
    _sub?.cancel();
    super.onClose();
  }

  Future<bool> _hasNetworkPath(List<ConnectivityResult> results) async {
    final bool anyInterface = results.any((ConnectivityResult r) => r != ConnectivityResult.none);
    if (!anyInterface) return false;
    try {
      final List<InternetAddress> lookup = await InternetAddress.lookup('google.com')
          .timeout(const Duration(seconds: 4));
      return lookup.isNotEmpty && lookup.first.rawAddress.isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  Future<void> _handleResults(List<ConnectivityResult> results) async {
    final bool ok = await _hasNetworkPath(results);
    if (!ok) {
      isOnline.value = false;
      wasOffline.value = true;
    } else {
      if (!isOnline.value) {
        wasOffline.value = true;
      }
      isOnline.value = true;
    }
  }

  Future<bool> checkConnectivity() async {
    try {
      final List<ConnectivityResult> results = await _connectivity.checkConnectivity();
      final bool ok = await _hasNetworkPath(results);
      if (!ok) {
        isOnline.value = false;
        wasOffline.value = true;
      } else {
        if (!isOnline.value) {
          wasOffline.value = true;
        }
        isOnline.value = true;
      }
      return ok;
    } catch (_) {
      return isOnline.value;
    }
  }

  void registerRetry(String label, Future<void> Function() action) {
    pendingRetryLabel.value = label;
    _pendingAction = action;
  }

  void dismissReconnectedBanner() {
    wasOffline.value = false;
    pendingRetryLabel.value = '';
    _pendingAction = null;
  }

  Future<void> retryConnectionAndAction() async {
    if (retrying.value) return;
    retrying.value = true;
    try {
      final bool ok = await checkConnectivity();
      if (!ok) {
        Get.snackbar(
          'لا يزال الاتصال منقطعاً',
          'تحقق من الواي فاي أو بيانات الهاتف ثم اضغط «إعادة المحاولة».',
          snackPosition: SnackPosition.TOP,
          backgroundColor: const Color(0xFF991B1B),
          colorText: Colors.white,
          duration: const Duration(seconds: 3),
        );
        return;
      }
      final Future<void> Function()? fn = _pendingAction;
      pendingRetryLabel.value = '';
      _pendingAction = null;
      wasOffline.value = false;
      if (fn != null) {
        await fn();
      } else {
        Get.snackbar(
          'تمت استعادة الاتصال ✓',
          'أصبح التطبيق متصلاً بالخادم الآن.',
          snackPosition: SnackPosition.TOP,
          backgroundColor: const Color(0xFF065F46),
          colorText: Colors.white,
          duration: const Duration(seconds: 2),
        );
      }
    } finally {
      retrying.value = false;
    }
  }
}
