import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../theme/app_theme.dart';

/// نافذة مسح باركود موحّدة بكاميرا الهاتف (مع الفلاش وتبديل الكاميرا والإدخال اليدوي البديل).
class SelooBarcodeScannerSheet {
  SelooBarcodeScannerSheet._();

  static Future<String?> scanSingle(
    BuildContext context, {
    String title = '📷 مسح الباركود بكاميرا الجوال',
    String subtitle = 'وجّه الكاميرا نحو باركود القطعة أو ملصق الشحنة/الطلب',
    String hint = 'أو أدخل الكود يدوياً (مثل sk... أو GSH... أو F006)',
  }) async {
    final controller = MobileScannerController(
      detectionSpeed: DetectionSpeed.noDuplicates,
    );
    final manualCtrl = TextEditingController();
    bool handled = false;
    bool torchOn = false;

    final result = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.black,
      builder: (sctx) => StatefulBuilder(
        builder: (ctx, setLocal) => SafeArea(
          child: Padding(
            padding: EdgeInsets.only(
              bottom: MediaQuery.of(ctx).viewInsets.bottom,
            ),
            child: SizedBox(
              height: MediaQuery.of(ctx).size.height * 0.74,
              child: Column(
                children: [
                  Padding(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                title,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                subtitle,
                                style: const TextStyle(
                                  color: Colors.white70,
                                  fontSize: 10.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          tooltip: 'الفلاش',
                          icon: Icon(
                            torchOn ? Icons.flash_on : Icons.flash_off,
                            color: Colors.amber,
                          ),
                          onPressed: () {
                            controller.toggleTorch();
                            setLocal(() => torchOn = !torchOn);
                          },
                        ),
                        IconButton(
                          tooltip: 'تبديل الكاميرا',
                          icon: const Icon(
                            Icons.cameraswitch_outlined,
                            color: Colors.white,
                          ),
                          onPressed: controller.switchCamera,
                        ),
                        IconButton(
                          tooltip: 'إغلاق',
                          icon: const Icon(Icons.close, color: Colors.white),
                          onPressed: () => Navigator.of(ctx).pop(),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        MobileScanner(
                          controller: controller,
                          onDetect: (BarcodeCapture cap) {
                            if (handled) return;
                            final raw = cap.barcodes
                                .map((b) => b.rawValue ?? '')
                                .firstWhere(
                                  (v) => v.trim().isNotEmpty,
                                  orElse: () => '',
                                );
                            if (raw.trim().isEmpty) return;
                            handled = true;
                            HapticFeedback.mediumImpact();
                            Navigator.of(ctx).pop(raw.trim());
                          },
                        ),
                        Container(
                          width: 245,
                          height: 145,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: AppColors.primaryLight,
                              width: 2.5,
                            ),
                          ),
                        ),
                        Positioned(
                          bottom: 14,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black87,
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(color: Colors.white24),
                            ),
                            child: const Text(
                              'التقاط تلقائي عند تثبيت الباركود داخل الإطار',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    color: const Color(0xFF141418),
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                    child: Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: manualCtrl,
                            style: const TextStyle(
                                color: Colors.white, fontSize: 12.5),
                            textDirection: TextDirection.ltr,
                            decoration: InputDecoration(
                              hintText: hint,
                              hintStyle: const TextStyle(
                                  color: Colors.white54, fontSize: 11),
                              filled: true,
                              fillColor: Colors.white10,
                              isDense: true,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide:
                                    const BorderSide(color: Colors.white24),
                              ),
                            ),
                            onSubmitted: (v) {
                              final clean = v.trim();
                              if (clean.isNotEmpty && !handled) {
                                handled = true;
                                Navigator.of(ctx).pop(clean);
                              }
                            },
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.icon(
                          onPressed: () {
                            final clean = manualCtrl.text.trim();
                            if (clean.isNotEmpty && !handled) {
                              handled = true;
                              Navigator.of(ctx).pop(clean);
                            }
                          },
                          icon: const Icon(Icons.check, size: 16),
                          label: const Text('بحث'),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    manualCtrl.dispose();
    await controller.dispose();
    return result;
  }
}
