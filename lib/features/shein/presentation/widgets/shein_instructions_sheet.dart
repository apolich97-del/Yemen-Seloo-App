import 'package:flutter/material.dart';

import '../../../../core/theme/app_theme.dart';

/// نافذة إرشادية إلزامية قبل الانتقال إلى تطبيق SHEIN (لمندوبي VIP والعملاء وفريق CS).
Future<bool> showPreSheinInstructionsSheet(
  BuildContext context, {
  bool isStaff = false,
}) async {
  final bool? proceed = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
    ),
    builder: (BuildContext ctx) {
      return Directionality(
        textDirection: TextDirection.rtl,
        child: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Icon(Icons.tips_and_updates_outlined,
                        color: T.primary, size: 22),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        isStaff
                            ? 'تعليمات تسعير السلة داخل SHEIN (فريق الدعم)'
                            : 'خطوات سريعة قبل فتح تطبيق SHEIN',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w900,
                          color: T.text,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _stepRow(
                  '1',
                  'أفرغ سلة SHEIN الحالية أولاً',
                  'إذا كانت حقيبتك في تطبيق شي إن تحتوي قطعاً قديمة، احذفها حتى لا تختلط بالسلة المطلوبة.',
                ),
                const SizedBox(height: 8),
                _stepRow(
                  '2',
                  'اضغط على «إضافة الكل إلى عربة التسوق»',
                  'فور فتح الرابط المشترك داخل تطبيق شي إن، أضف كل القطع إلى العربة.',
                ),
                const SizedBox(height: 8),
                _stepRow(
                  '3',
                  'ادخل إلى حقيبة التسوق والتقط اللقطات',
                  isStaff
                      ? 'تحقق من أسعار التطبيق بالريال السعودي ثم ارجع لإدخال التسعيرة النهائية للعميل.'
                      : 'ادخل إلى العربة ثم اضغط على الفقاعة العائمة أو التقط لقطات الشاشة (1-5 صور).',
                ),
                const SizedBox(height: 16),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => Navigator.of(ctx).pop(false),
                        child: const Text('إلغاء'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      flex: 2,
                      child: FilledButton.icon(
                        onPressed: () => Navigator.of(ctx).pop(true),
                        icon: const Icon(Icons.open_in_new, size: 18),
                        label: const Text(
                          'فهمت — فتح تطبيق SHEIN',
                          style: TextStyle(fontWeight: FontWeight.w900),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
  return proceed == true;
}

Widget _stepRow(String numStr, String title, String subtitle) {
  return Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: T.soft,
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: T.softBorder),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        CircleAvatar(
          radius: 13,
          backgroundColor: T.primary,
          child: Text(
            numStr,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 12,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                title,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w900,
                  color: T.text,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: TextStyle(fontSize: 11.5, color: T.muted, height: 1.4),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}
