import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:url_launcher/url_launcher.dart';

/// بانر شي إن أعلى الكتالوج: «تصفح آلاف المنتجات من شي إن».
/// Android: يستخدم قناة shein_launcher الحالية دون تعديل منطقها.
/// Web: نافذة لصق رابط السلة أو توجيه لتحميل التطبيق.
class SheinBannerCard extends StatelessWidget {
  const SheinBannerCard({super.key, this.onWebLinkPasted});

  static const MethodChannel _sheinChannel = MethodChannel('shein_launcher');
  static const String _sheinWebUrl = 'https://m.shein.com/ar/';
  final ValueChanged<String>? onWebLinkPasted;

  Future<void> _handleTap(BuildContext context) async {
    if (kIsWeb) {
      await _showWebPasteDialog(context);
      return;
    }
    if (defaultTargetPlatform == TargetPlatform.android) {
      try {
        final dynamic opened = await _sheinChannel.invokeMethod('openShein');
        if (opened == true) return;
      } catch (_) {}
    }
    final Uri uri = Uri.parse(_sheinWebUrl);
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _showWebPasteDialog(BuildContext context) async {
    final ctrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('استيراد سلة شي إن'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const Text(
                'الصق رابط مشاركة سلة شي إن هنا، أو حمّل تطبيق يمن سيلو لأندرويد لتجربة الاستيراد السريع.',
                style: TextStyle(fontSize: 12.5, height: 1.5),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: ctrl,
                textDirection: TextDirection.ltr,
                decoration: const InputDecoration(
                  labelText: 'رابط سلة شي إن',
                  hintText: 'https://api-shein.shein.com/...',
                ),
              ),
            ],
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('إغلاق'),
            ),
            ElevatedButton(
              onPressed: () {
                final String link = ctrl.text.trim();
                Navigator.of(ctx).pop();
                if (link.isNotEmpty) {
                  onWebLinkPasted?.call(link);
                  Get.snackbar('تم استلام الرابط', 'يمكنك المتابعة من تبويب السلة.');
                }
              },
              child: const Text('متابعة'),
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: () => _handleTap(context),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: <Color>[Color(0xFF111827), Color(0xFF4C1D95)],
            begin: Alignment.topRight,
            end: Alignment.bottomLeft,
          ),
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
          children: <Widget>[
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: Colors.white.withOpacity(0.14),
                borderRadius: BorderRadius.circular(12),
              ),
              child: const Icon(
                Icons.explore_outlined,
                color: Colors.white,
                size: 24,
              ),
            ),
            const SizedBox(width: 12),
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'تصفح آلاف المنتجات من شي إن',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 14.5,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  SizedBox(height: 3),
                  Text(
                    'افتح شي إن وشارك سلتك معنا لاستلام تسعيرة دقيقة',
                    style: TextStyle(
                      color: Colors.white70,
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(
              Icons.arrow_back_ios_new_rounded,
              color: Colors.white70,
              size: 16,
            ),
          ],
        ),
      ),
    );
  }
}
