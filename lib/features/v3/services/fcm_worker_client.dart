import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;
import 'public_tracking_service.dart';

class FcmWorkerClient {
  final PublicTrackingService _configService;

  FcmWorkerClient({PublicTrackingService? configService})
      : _configService = configService ?? PublicTrackingService();

  /// إرسال إشعار FCM فوري عبر Cloudflare Worker باستخدام Firebase ID Token للمصادقة.
  Future<bool> sendPush({
    required String fcmToken,
    required String title,
    required String body,
    Map<String, String>? data,
  }) async {
    final cfg = await _configService.getSheinBridgeConfigCached();
    final workerUrl = (cfg['fcmWorkerUrl'] ?? '').toString().trim();
    if (workerUrl.isEmpty || fcmToken.trim().isEmpty) return false;

    final user = FirebaseAuth.instance.currentUser;
    final idToken = await user?.getIdToken();
    if (idToken == null || idToken.isEmpty) return false;

    final res = await http.post(
      Uri.parse(workerUrl),
      headers: <String, String>{
        'Authorization': 'Bearer $idToken',
        'Content-Type': 'application/json',
      },
      body: jsonEncode(<String, dynamic>{
        'fcmToken': fcmToken.trim(),
        'title': title.trim(),
        'body': body.trim(),
        'data': data ?? <String, String>{},
      }),
    );

    return res.statusCode >= 200 && res.statusCode < 300;
  }
}
