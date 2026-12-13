import 'package:flutter/material.dart';

import '../../../core/theme/app_theme.dart';
import '../application/shein_floating_scanner_service.dart';

/// شاشة إعدادات الفقاعة العائمة للماسح الذكي (محفوظة في GetStorage).
class ScannerSettingsScreen extends StatefulWidget {
  const ScannerSettingsScreen({super.key});

  @override
  State<ScannerSettingsScreen> createState() => _ScannerSettingsScreenState();
}

class _ScannerSettingsScreenState extends State<ScannerSettingsScreen> {
  late ScannerBubbleSettings _settings;

  @override
  void initState() {
    super.initState();
    _settings = ScannerBubbleSettings.load();
  }

  Future<void> _update(ScannerBubbleSettings next) async {
    final ScannerBubbleSettings clamped = next.clamped();
    setState(() => _settings = clamped);
    await clamped.save();
  }

  @override
  Widget build(BuildContext context) {
    final int opacityPct = (_settings.bubbleOpacity * 100).round();
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('إعدادات الماسح الذكي'),
          centerTitle: true,
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: <Widget>[
            // معاينة حية للفقاعة
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: T.border),
              ),
              child: Column(
                children: <Widget>[
                  Text(
                    'معاينة الفقاعة العائمة',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w900,
                      color: T.text,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Opacity(
                    opacity: _settings.bubbleOpacity,
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: <Widget>[
                        Container(
                          width: _settings.bubbleSizeDp.toDouble(),
                          height: _settings.bubbleSizeDp.toDouble(),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: T.primary,
                            shape: BoxShape.circle,
                            border: Border.all(color: Colors.white, width: 2),
                            boxShadow: <BoxShadow>[
                              BoxShadow(
                                color: T.primary.withOpacity(0.3),
                                blurRadius: 8,
                              ),
                            ],
                          ),
                          child: const Text(
                            '0/5',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                              fontSize: 12,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        const CircleAvatar(
                          radius: 17,
                          backgroundColor: Color(0xFF059669),
                          child: Text(
                            '✓',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        const CircleAvatar(
                          radius: 17,
                          backgroundColor: Color(0xFFDC2626),
                          child: Text(
                            '×',
                            style: TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: T.card,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: T.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'شفافية الفقاعة: $opacityPct%',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                      color: T.text,
                    ),
                  ),
                  Slider(
                    min: 0.20,
                    max: 0.90,
                    divisions: 14,
                    value: _settings.bubbleOpacity,
                    label: '$opacityPct%',
                    onChanged: (double v) =>
                        _update(_settings.copyWith(bubbleOpacity: v)),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'حجم الفقاعة: ${_settings.bubbleSizeDp} dp',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                      color: T.text,
                    ),
                  ),
                  Slider(
                    min: 40,
                    max: 80,
                    divisions: 8,
                    value: _settings.bubbleSizeDp.toDouble(),
                    label: '${_settings.bubbleSizeDp} dp',
                    onChanged: (double v) =>
                        _update(_settings.copyWith(bubbleSizeDp: v.round())),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'زمن التجهيز عند فتح شي إن: ${_settings.waitTimeSec} ثوانٍ',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                      color: T.text,
                    ),
                  ),
                  Slider(
                    min: 1,
                    max: 5,
                    divisions: 4,
                    value: _settings.waitTimeSec.toDouble(),
                    label: '${_settings.waitTimeSec} ث',
                    onChanged: (double v) =>
                        _update(_settings.copyWith(waitTimeSec: v.round())),
                  ),
                  const Divider(height: 20),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text(
                      'التصاق تلقائي بحافة الشاشة',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                    ),
                    subtitle: const Text(
                      'تثبيت الفقاعة على يمين أو يسار الشاشة بعد السحب',
                      style: TextStyle(fontSize: 11.5),
                    ),
                    value: _settings.edgeSnap,
                    onChanged: (bool val) =>
                        _update(_settings.copyWith(edgeSnap: val)),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text(
                      'إخفاء / خفت تلقائي عند عدم الاستخدام',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                    ),
                    subtitle: const Text(
                      'تقليل وضوح الفقاعة تلقائياً أثناء التمرير في السلة',
                      style: TextStyle(fontSize: 11.5),
                    ),
                    value: _settings.autoHide,
                    onChanged: (bool val) =>
                        _update(_settings.copyWith(autoHide: val)),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: T.soft,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: T.softBorder),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'دليل إيماءات الفقاعة العائمة',
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w900,
                      color: T.primary,
                    ),
                  ),
                  const SizedBox(height: 10),
                  _gestureRow(Icons.touch_app, 'نقرة واحدة', 'التقاط لقطة شاشة للسلة (بحد أقصى 5 لقطات).'),
                  _gestureRow(Icons.ads_click, 'نقرة مزدوجة', 'إلغاء جلسة المسح والعودة للتطبيق.'),
                  _gestureRow(Icons.pan_tool_alt_outlined, 'ضغط مطوّل', 'إغلاق الفقاعة العائمة وإنهاء الخدمة فوراً.'),
                  _gestureRow(Icons.check_circle_outline, 'زر (✓)', 'اعتماد اللقطات وإرسالها للمطابقة النهائية فوراً.'),
                  _gestureRow(Icons.cancel_outlined, 'زر (×)', 'إلغاء المسح والعودة للرفع اليدوي.'),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _gestureRow(IconData icon, String title, String desc) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Icon(icon, size: 18, color: T.primary),
            const SizedBox(width: 8),
            Expanded(
              child: RichText(
                text: TextSpan(
                  style: TextStyle(fontSize: 12, color: T.text, height: 1.4),
                  children: <InlineSpan>[
                    TextSpan(
                      text: '$title: ',
                      style: const TextStyle(fontWeight: FontWeight.w900),
                    ),
                    TextSpan(text: desc),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
}
