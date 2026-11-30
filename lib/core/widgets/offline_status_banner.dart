import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../services/connectivity_service.dart';
import '../theme/app_theme.dart';

/// شريط تنبيه واضح لحالة الاتصال بالإنترنت مع خيار «إعادة المحاولة».
class OfflineStatusBanner extends StatelessWidget {
  const OfflineStatusBanner({super.key});

  @override
  Widget build(BuildContext context) {
    if (!Get.isRegistered<ConnectivityService>()) {
      return const SizedBox.shrink();
    }
    final ConnectivityService svc = Get.find<ConnectivityService>();
    return Obx(() {
      final bool online = svc.isOnline.value;
      final bool wasOffline = svc.wasOffline.value;
      final bool retrying = svc.retrying.value;
      final String pendingLabel = svc.pendingRetryLabel.value;

      if (online && !wasOffline) {
        return const SizedBox.shrink();
      }

      if (!online) {
        return Container(
          width: double.infinity,
          margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: T.dark ? const Color(0xFF3F1D24) : const Color(0xFFFEF2F2),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: T.dark ? const Color(0xFF991B1B) : const Color(0xFFFECACA),
            ),
          ),
          child: Row(
            children: <Widget>[
              Icon(Icons.wifi_off_rounded, color: T.danger, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      'تم فقدان الاتصال بالإنترنت',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        color: T.danger,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      pendingLabel.isNotEmpty
                          ? 'تم إيقاف «$pendingLabel» والأزرار المعتمدة على الخادم حتى يعود الاتصال.'
                          : 'تم تعطيل الأزرار التي تتطلب خادم مؤقتاً لحين عودة الشبكة.',
                      style: TextStyle(fontSize: 11, color: T.text, height: 1.35),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: retrying ? null : svc.retryConnectionAndAction,
                style: FilledButton.styleFrom(
                  backgroundColor: T.danger,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  visualDensity: VisualDensity.compact,
                ),
                icon: retrying
                    ? const SizedBox(
                        width: 13,
                        height: 13,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : const Icon(Icons.refresh_rounded, size: 15),
                label: const Text('إعادة المحاولة',
                    style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        );
      }

      // عاد الاتصال بعد انقطاع
      return Container(
        width: double.infinity,
        margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: T.dark ? const Color(0xFF064E3B) : const Color(0xFFECFDF5),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: T.dark ? const Color(0xFF059669) : const Color(0xFFA7F3D0),
          ),
        ),
        child: Row(
          children: <Widget>[
            Icon(Icons.wifi_rounded, color: T.success, size: 21),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text(
                    'تمت استعادة الاتصال بالإنترنت',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w900,
                      color: T.success,
                    ),
                  ),
                  Text(
                    pendingLabel.isNotEmpty
                        ? 'يمكنك الآن إكمال «$pendingLabel» بالضغط على إعادة المحاولة.'
                        : 'جميع الأزرار المرتبطة بالخادم متاحة الآن.',
                    style: TextStyle(fontSize: 11, color: T.text),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 6),
            FilledButton.icon(
              onPressed: retrying ? null : svc.retryConnectionAndAction,
              style: FilledButton.styleFrom(
                backgroundColor: T.success,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
                visualDensity: VisualDensity.compact,
              ),
              icon: retrying
                  ? const SizedBox(
                      width: 13,
                      height: 13,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Icon(Icons.refresh_rounded, size: 15),
              label: const Text('إعادة المحاولة',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
            ),
            IconButton(
              icon: Icon(Icons.close, size: 16, color: T.muted),
              visualDensity: VisualDensity.compact,
              onPressed: svc.dismissReconnectedBanner,
            ),
          ],
        ),
      );
    });
  }
}
