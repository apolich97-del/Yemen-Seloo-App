import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:local_auth/local_auth.dart';

const String kDefaultAuthWorkerUrl =
    'https://yemen-seloo-auth.yemen-seloo.workers.dev';

/// إعدادات التحقق من رقم الهاتف المقروءة من app_config/phone_verification.
class PhoneVerificationConfig {
  const PhoneVerificationConfig({
    this.autoPhoneOtpEnabled = false,
    this.manualVerificationEnabled = true,
  });

  final bool autoPhoneOtpEnabled;
  final bool manualVerificationEnabled;

  static const PhoneVerificationConfig defaults = PhoneVerificationConfig();
}

/// نتيجة موحّدة لعمليات auth_worker.
class AuthWorkerResponse {
  const AuthWorkerResponse({
    required this.ok,
    required this.statusCode,
    required this.data,
    this.error = '',
    this.code = '',
  });

  final bool ok;
  final int statusCode;
  final Map<String, dynamic> data;
  final String error;
  final String code;
}

/// حالة توفر البصمة وقفل الشاشة على الجهاز.
class BiometricAvailability {
  const BiometricAvailability({
    required this.available,
    this.reason = '',
    this.hasSavedSecret = false,
    this.savedUid = '',
  });

  final bool available;
  final String reason;
  final bool hasSavedSecret;
  final String savedUid;
}

/// عميل موحد لجميع نقاط نهاية auth_worker وإدارة البصمة الآمنة عبر local_auth + flutter_secure_storage.
class AuthWorkerService {
  AuthWorkerService({
    http.Client? httpClient,
    FirebaseAuth? firebaseAuth,
    FlutterSecureStorage? secureStorage,
    LocalAuthentication? localAuth,
    String? workerUrlOverride,
  })  : _http = httpClient ?? http.Client(),
        _authOverride = firebaseAuth,
        _storage = secureStorage ?? const FlutterSecureStorage(),
        _localAuth = localAuth ?? LocalAuthentication(),
        _workerUrlOverride = workerUrlOverride;

  final http.Client _http;
  final FirebaseAuth? _authOverride;
  final FlutterSecureStorage _storage;
  final LocalAuthentication _localAuth;
  final String? _workerUrlOverride;

  static const String _keyBioSecret = 'ys_biometric_secret_v1';
  static const String _keyBioUid = 'ys_biometric_uid_v1';

  FirebaseAuth get _auth => _authOverride ?? FirebaseAuth.instance;

  /// تطبيع الأرقام العربية-الهندية إلى لاتينية.
  static String toLatinDigits(String input) {
    return input
        .replaceAllMapped(
          RegExp(r'[٠-٩]'),
          (Match m) => '${m.group(0)!.codeUnitAt(0) - 0x0660}',
        )
        .replaceAllMapped(
          RegExp(r'[۰-۹]'),
          (Match m) => '${m.group(0)!.codeUnitAt(0) - 0x06F0}',
        );
  }

  static String normalizePhone(String raw) {
    String digits = toLatinDigits(raw).replaceAll(RegExp(r'\D'), '');
    if (digits.startsWith('00')) digits = digits.substring(2);
    if (digits.length == 9 && digits.startsWith('7')) {
      digits = '967$digits';
    } else if (digits.length == 10 && digits.startsWith('07')) {
      digits = '967${digits.substring(1)}';
    }
    return digits;
  }

  Future<String> resolveWorkerUrl() async {
    final String ov = (_workerUrlOverride ?? '').trim();
    if (ov.isNotEmpty) return ov.replaceAll(RegExp(r'/+$'), '');
    try {
      final DocumentSnapshot<Map<String, dynamic>> doc =
          await FirebaseFirestore.instance
              .collection('app_config')
              .doc('auth_bridge')
              .get();
      final String url = (doc.data()?['authWorkerUrl'] ?? '').toString().trim();
      if (url.isNotEmpty) return url.replaceAll(RegExp(r'/+$'), '');
    } catch (_) {}
    return kDefaultAuthWorkerUrl;
  }

  Future<PhoneVerificationConfig> fetchPhoneVerificationConfig() async {
    try {
      if (_auth.currentUser == null) {
        return PhoneVerificationConfig.defaults;
      }
      final DocumentSnapshot<Map<String, dynamic>> doc =
          await FirebaseFirestore.instance
              .collection('app_config')
              .doc('phone_verification')
              .get();
      final Map<String, dynamic>? d = doc.data();
      if (d == null) return PhoneVerificationConfig.defaults;
      return PhoneVerificationConfig(
        autoPhoneOtpEnabled: d['auto_phone_otp_enabled'] == true,
        manualVerificationEnabled: d['manual_verification_enabled'] != false,
      );
    } catch (_) {
      return PhoneVerificationConfig.defaults;
    }
  }

  Future<AuthWorkerResponse> _post(
    String path,
    Map<String, dynamic> body, {
    bool requireAuth = false,
  }) async {
    final String base = await resolveWorkerUrl();
    final Map<String, String> headers = <String, String>{
      'Content-Type': 'application/json',
    };
    if (requireAuth) {
      final String? token = await _auth.currentUser?.getIdToken();
      if (token == null || token.isEmpty) {
        return const AuthWorkerResponse(
          ok: false,
          statusCode: 401,
          data: <String, dynamic>{},
          error: 'يجب تسجيل الدخول أولاً.',
        );
      }
      headers['Authorization'] = 'Bearer $token';
    }
    try {
      final http.Response res = await _http
          .post(
            Uri.parse('$base$path'),
            headers: headers,
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 25));
      Map<String, dynamic> decoded = <String, dynamic>{};
      try {
        final dynamic raw = jsonDecode(utf8.decode(res.bodyBytes));
        if (raw is Map) decoded = Map<String, dynamic>.from(raw);
      } catch (_) {}
      final bool ok = res.statusCode >= 200 && res.statusCode < 300;
      return AuthWorkerResponse(
        ok: ok,
        statusCode: res.statusCode,
        data: decoded,
        error: ok ? '' : (decoded['error'] ?? 'تعذر إتمام العملية').toString(),
        code: (decoded['code'] ?? '').toString(),
      );
    } catch (e) {
      return AuthWorkerResponse(
        ok: false,
        statusCode: 0,
        data: const <String, dynamic>{},
        error: 'تعذر الاتصال بخادم المصادقة — تحقق من الإنترنت وحاول مجدداً.',
      );
    }
  }

  // ── 1) مسارات التسجيل والدخول ──────────────────────────────────────────────
  Future<AuthWorkerResponse> signupPhone({
    required String fullName,
    required String phone,
    required String city,
    required String addressLine,
    required String pin,
    required String confirmPin,
  }) =>
      _post('/signup-phone', <String, dynamic>{
        'fullName': fullName.trim(),
        'phone': normalizePhone(phone),
        'city': city.trim(),
        'addressLine': addressLine.trim(),
        'pin': toLatinDigits(pin).trim(),
        'confirmPin': toLatinDigits(confirmPin).trim(),
      });

  Future<AuthWorkerResponse> signinPhone({
    required String phone,
    required String pin,
  }) =>
      _post('/signin-phone', <String, dynamic>{
        'phone': normalizePhone(phone),
        'pin': toLatinDigits(pin).trim(),
      });

  // ── 2) توثيق الهاتف ────────────────────────────────────────────────────────
  Future<AuthWorkerResponse> requestPhoneOtp({String? phone}) =>
      _post(
        '/request-phone-otp',
        <String, dynamic>{if (phone != null) 'phone': normalizePhone(phone)},
        requireAuth: true,
      );

  Future<AuthWorkerResponse> verifyPhoneOtp(String code) =>
      _post(
        '/verify-phone-otp',
        <String, dynamic>{'code': toLatinDigits(code).trim()},
        requireAuth: true,
      );

  Future<AuthWorkerResponse> setPhone(String phone) => _post(
        '/set-phone',
        <String, dynamic>{'phone': normalizePhone(phone)},
        requireAuth: true,
      );

  Future<AuthWorkerResponse> ensureVerifyCode() => _post(
        '/ensure-verify-code',
        const <String, dynamic>{},
        requireAuth: true,
      );

  Future<AuthWorkerResponse> updateCurrencyRates({
    required double northRate,
    required double southRate,
  }) =>
      _post(
        '/admin/update-currency-rates',
        <String, dynamic>{
          'northRate': northRate,
          'southRate': southRate,
        },
        requireAuth: true,
      );

  Future<AuthWorkerResponse> verifyPhoneManual(String targetUid) =>
      _post(
        '/verify-phone-manual',
        <String, dynamic>{'targetUid': targetUid.trim()},
        requireAuth: true,
      );

  // ── 3) البصمة والتخزين الآمن ───────────────────────────────────────────────
  Future<BiometricAvailability> checkBiometricAvailability() async {
    String savedSecret = '';
    String savedUid = '';
    try {
      savedSecret = (await _storage.read(key: _keyBioSecret)) ?? '';
      savedUid = (await _storage.read(key: _keyBioUid)) ?? '';
    } catch (_) {}

    try {
      final bool supported = await _localAuth.isDeviceSupported();
      if (!supported) {
        return BiometricAvailability(
          available: false,
          reason: 'هذا الجهاز لا يدعم البصمة أو قفل الشاشة الآمن.',
          hasSavedSecret: savedSecret.isNotEmpty,
          savedUid: savedUid,
        );
      }
      final bool canCheck = await _localAuth.canCheckBiometrics;
      final List<BiometricType> enrolled =
          await _localAuth.getAvailableBiometrics();
      if (!canCheck && enrolled.isEmpty) {
        return BiometricAvailability(
          available: false,
          reason:
              'يرجى تفعيل البصمة أو قفل الشاشة في إعدادات جهازك أولاً لتشغيل هذه الميزة.',
          hasSavedSecret: savedSecret.isNotEmpty,
          savedUid: savedUid,
        );
      }
      return BiometricAvailability(
        available: true,
        hasSavedSecret: savedSecret.isNotEmpty,
        savedUid: savedUid,
      );
    } on PlatformException catch (_) {
      return BiometricAvailability(
        available: false,
        reason: 'تعذر الوصول إلى مستشعر البصمة على هذا الجهاز.',
        hasSavedSecret: savedSecret.isNotEmpty,
        savedUid: savedUid,
      );
    } catch (_) {
      return BiometricAvailability(
        available: false,
        reason: 'ميزة البصمة غير متوفرة حالياً.',
        hasSavedSecret: savedSecret.isNotEmpty,
        savedUid: savedUid,
      );
    }
  }

  Future<bool> authenticateLocally(String reason) async {
    try {
      return await _localAuth.authenticate(
        localizedReason: reason,
        options: const AuthenticationOptions(
          biometricOnly: false,
          stickyAuth: true,
        ),
      );
    } on PlatformException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<String?> readStoredBiometricSecret() async {
    try {
      return await _storage.read(key: _keyBioSecret);
    } catch (_) {
      return null;
    }
  }

  Future<String?> readStoredBiometricUid() async {
    try {
      return await _storage.read(key: _keyBioUid);
    } catch (_) {
      return null;
    }
  }

  Future<AuthWorkerResponse> enableBiometric({
    required String pin,
    String deviceId = '',
  }) async {
    final AuthWorkerResponse res = await _post(
      '/biometric-enable',
      <String, dynamic>{
        'pin': toLatinDigits(pin).trim(),
        'deviceId': deviceId,
      },
      requireAuth: true,
    );
    if (res.ok) {
      final String secret = (res.data['biometricSecret'] ?? '').toString();
      final String uid = _auth.currentUser?.uid ?? '';
      if (secret.isNotEmpty && uid.isNotEmpty) {
        await _storage.write(key: _keyBioSecret, value: secret);
        await _storage.write(key: _keyBioUid, value: uid);
      }
    }
    return res;
  }

  Future<AuthWorkerResponse> signinWithBiometric() async {
    final String? uid = await readStoredBiometricUid();
    final String? secret = await readStoredBiometricSecret();
    if (uid == null || uid.isEmpty || secret == null || secret.isEmpty) {
      return const AuthWorkerResponse(
        ok: false,
        statusCode: 400,
        data: <String, dynamic>{},
        error: 'لم يتم تفعيل الدخول بالبصمة لهذا الحساب على هذا الجهاز.',
      );
    }
    final bool verified = await authenticateLocally(
      'تحقق من هويتك بالبصمة للدخول إلى يمن سيلو',
    );
    if (!verified) {
      return const AuthWorkerResponse(
        ok: false,
        statusCode: 401,
        data: <String, dynamic>{},
        error: 'تم إلغاء التحقق بالبصمة.',
      );
    }
    return _post('/biometric-signin', <String, dynamic>{
      'uid': uid,
      'biometricSecret': secret,
    });
  }

  Future<AuthWorkerResponse> revokeBiometric({String? targetUid}) async {
    final AuthWorkerResponse res = await _post(
      '/biometric-revoke',
      <String, dynamic>{
        if (targetUid != null && targetUid.trim().isNotEmpty)
          'targetUid': targetUid.trim(),
      },
      requireAuth: true,
    );
    if (targetUid == null || targetUid == _auth.currentUser?.uid) {
      await clearLocalBiometricSecret();
    }
    return res;
  }

  Future<void> clearLocalBiometricSecret() async {
    try {
      await _storage.delete(key: _keyBioSecret);
      await _storage.delete(key: _keyBioUid);
    } catch (_) {}
  }

  // ── 4) استعادة وتغيير PIN ──────────────────────────────────────────────────
  Future<AuthWorkerResponse> smartResetVerify({
    required String phone,
    required String fullName,
    required String city,
    required String address,
    String lastOrderNo = '',
    String lastOrderAmountSar = '',
  }) =>
      _post('/smart-reset-verify', <String, dynamic>{
        'phone': normalizePhone(phone),
        'fullName': fullName.trim(),
        'city': city.trim(),
        'address': address.trim(),
        if (lastOrderNo.trim().isNotEmpty) 'lastOrderNo': lastOrderNo.trim(),
        if (lastOrderAmountSar.trim().isNotEmpty)
          'lastOrderAmountSar': toLatinDigits(lastOrderAmountSar).trim(),
      });

  Future<AuthWorkerResponse> setNewPin({
    required String newPin,
    required String confirmPin,
    String? phone,
    String? tempPin,
    bool useSignedInSession = false,
  }) =>
      _post(
        '/set-new-pin',
        <String, dynamic>{
          'newPin': toLatinDigits(newPin).trim(),
          'confirmPin': toLatinDigits(confirmPin).trim(),
          if (phone != null && phone.trim().isNotEmpty)
            'phone': normalizePhone(phone),
          if (tempPin != null && tempPin.trim().isNotEmpty)
            'tempPin': toLatinDigits(tempPin).trim(),
        },
        requireAuth: useSignedInSession,
      );

  Future<AuthWorkerResponse> changePin({
    required String oldPin,
    required String newPin,
    required String confirmPin,
    String? phone,
  }) async {
    final AuthWorkerResponse res = await _post(
      '/change-pin',
      <String, dynamic>{
        'oldPin': toLatinDigits(oldPin).trim(),
        'newPin': toLatinDigits(newPin).trim(),
        'confirmPin': toLatinDigits(confirmPin).trim(),
        if (phone != null && phone.trim().isNotEmpty)
          'phone': normalizePhone(phone),
      },
      requireAuth: true,
    );
    if (res.ok) {
      await clearLocalBiometricSecret();
    }
    return res;
  }

  Future<AuthWorkerResponse> adminCreateTempPin({
    required String targetUid,
    String? phone,
  }) =>
      _post(
        '/admin/create-temp-pin',
        <String, dynamic>{
          'targetUid': targetUid.trim(),
          if (phone != null && phone.trim().isNotEmpty)
            'phone': normalizePhone(phone),
        },
        requireAuth: true,
      );

  // ── 5) الدفع من المحفظة عبر Worker ─────────────────────────────────────────
  Future<AuthWorkerResponse> walletCheckout({
    required String checkoutRequestId,
    required double amountSar,
    required String orderId,
    String? pin,
    String? biometricSecret,
    Map<String, dynamic>? orderData,
  }) =>
      _post(
        '/wallet-checkout',
        <String, dynamic>{
          'checkoutRequestId': checkoutRequestId,
          'amountSar': amountSar,
          'orderId': orderId,
          if (pin != null && pin.isNotEmpty) 'pin': toLatinDigits(pin).trim(),
          if (biometricSecret != null && biometricSecret.isNotEmpty)
            'biometricSecret': biometricSecret,
          if (orderData != null) 'orderData': orderData,
        },
        requireAuth: true,
      );

  // ── 6) استرداد قيمة قطعة نافدة (OOS) للمحفظة عبر Worker ──────────────────
  Future<AuthWorkerResponse> walletOosRefund({
    required String orderId,
  }) =>
      _post(
        '/wallet-oos-refund',
        <String, dynamic>{
          'orderId': orderId.trim(),
        },
        requireAuth: true,
      );

  // ── 7) إلغاء طلب processing ذاتياً خلال 24 ساعة من confirmedAt ────────────
  Future<AuthWorkerResponse> cancelOrder({
    required String orderId,
    required String refundMethod,
    required String reason,
    String reasonNote = '',
    String bankOrWalletName = '',
    String payoutAccountNumber = '',
    String payoutAccountHolder = '',
  }) =>
      _post(
        '/cancel-order',
        <String, dynamic>{
          'orderId': orderId.trim(),
          'refundMethod': refundMethod.trim(),
          'reason': reason.trim(),
          if (reasonNote.trim().isNotEmpty) 'reasonNote': reasonNote.trim(),
          if (refundMethod.trim() == 'bank')
            'bankDetails': <String, dynamic>{
              'bankOrWalletName': bankOrWalletName.trim(),
              'payoutAccountNumber': payoutAccountNumber.trim(),
              'payoutAccountHolder': payoutAccountHolder.trim(),
            },
        },
        requireAuth: true,
      );

  // ── 8) إرسال بيانات حساب الاسترداد البنكي إلى refund_requests المعزولة ────
  Future<AuthWorkerResponse> setPayoutAccount({
    required String orderId,
    required String refundRefNo,
    required String bankOrWalletName,
    required String payoutAccountNumber,
    required String payoutAccountHolder,
  }) =>
      _post(
        '/set-payout-account',
        <String, dynamic>{
          'orderId': orderId.trim(),
          'refundRefNo': refundRefNo.trim(),
          'bankOrWalletName': bankOrWalletName.trim(),
          'payoutAccountNumber': payoutAccountNumber.trim(),
          'payoutAccountHolder': payoutAccountHolder.trim(),
        },
        requireAuth: true,
      );

  // ── 9) استرداد مبلغ طلب إلى المحفظة ذرياً ({orderId}_refund) ──────────────
  Future<AuthWorkerResponse> walletRefund({
    required String orderId,
  }) =>
      _post(
        '/wallet-refund',
        <String, dynamic>{
          'orderId': orderId.trim(),
        },
        requireAuth: true,
      );
}
