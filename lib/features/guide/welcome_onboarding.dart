import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';

import '../../core/theme/app_theme.dart';

const String kWelcomeOnboardingStorageKey = 'seloo_welcome_onboarding_seen_v1';

/// جولة تعريفية للمستخدمين الجدد عند فتح التطبيق لأول مرة.
class WelcomeOnboarding {
  static final GetStorage _box = GetStorage();

  static bool hasSeen() => _box.read<bool>(kWelcomeOnboardingStorageKey) == true;

  static void markSeen() => _box.write(kWelcomeOnboardingStorageKey, true);

  static void showIfFirstLaunch() {
    if (hasSeen()) return;
    Future<void>.delayed(const Duration(milliseconds: 350), () {
      if (Get.isDialogOpen == true) return;
      show(force: false);
    });
  }

  static void show({bool force = true}) {
    if (!force && hasSeen()) return;
    Get.dialog<void>(
      const WelcomeOnboardingDialog(),
      barrierDismissible: false,
    );
  }
}

class _SlideData {
  const _SlideData({
    required this.icon,
    required this.badge,
    required this.title,
    required this.description,
    required this.highlights,
    required this.accent,
  });

  final IconData icon;
  final String badge;
  final String title;
  final String description;
  final List<String> highlights;
  final Color accent;
}

class WelcomeOnboardingDialog extends StatefulWidget {
  const WelcomeOnboardingDialog({super.key});

  @override
  State<WelcomeOnboardingDialog> createState() => _WelcomeOnboardingDialogState();
}

class _WelcomeOnboardingDialogState extends State<WelcomeOnboardingDialog> {
  final PageController _pageCtrl = PageController();
  int _index = 0;

  static const List<_SlideData> _slides = <_SlideData>[
    _SlideData(
      icon: Icons.shopping_bag_outlined,
      badge: 'مرحباً بك في يمن سيلو',
      title: 'تسوّق من SHEIN وكتالوج يمن سيلو بضغطة زر',
      description:
          'تصفح متجر شي إن مباشرة من داخل التطبيق أو ألصق رابط السلة المشتركة لتصل منتجاتك تلقائياً إلى سلة يمن سيلو.',
      highlights: <String>[
        'مزامنة الأسعار الحقيقية حسب اللون والمقاس',
        'استيراد السلال المشتركة حتى 99 قطعة',
      ],
      accent: Color(0xFF7C3AED),
    ),
    _SlideData(
      icon: Icons.currency_exchange_rounded,
      badge: 'تسعير شفاف و4 عملات',
      title: 'اختر عملتك واعرف التكلفة النهائية مسبقاً',
      description:
          'اعرض الأسعار وكشوفات الحساب بالريال السعودي أو الدولار أو الريال اليمني (صنعاء / عدن) بوضوح تام.',
      highlights: <String>[
        'تحويل فوري دقيق بين العملات الأربع',
        'كشف حساب مبسّط يوضح ما لك وما عليك',
      ],
      accent: Color(0xFF059669),
    ),
    _SlideData(
      icon: Icons.local_shipping_outlined,
      badge: 'شحن متكامل وتتبع حي',
      title: 'رحلة شحنتك من الصين حتى بابك في اليمن',
      description:
          'راقب طلبك خطوة بخطوة: مستودعات شي إن ← المطار ← الإمارات ← جمارك السعودية ← الرياض/جدة ← مقر الشركة في تعز.',
      highlights: <String>[
        'خريطة تتبع تفاعلية وتنبيهات لكل مرحلة',
        'توثيق بالصور في كل نقطة فحص وفرز',
      ],
      accent: Color(0xFF2563EB),
    ),
    _SlideData(
      icon: Icons.verified_user_outlined,
      badge: 'دفع مرن وتوثيق رسمي',
      title: 'ادفع كاملاً أو 50% آجلاً مع لقطة استمارة فورية',
      description:
          'أرفق صورة الحوالة البنكية للتأكد منها وأرسل استمارة تأكيد الطلب مع لقطة شاشة حقيقية عبر واتساب خلال ثوانٍ.',
      highlights: <String>[
        'دعم الدفع الكامل أو الآجل 50%',
        'حفظ الإيصالات الرسمية وتصدير PDF',
      ],
      accent: Color(0xFFD97706),
    ),
  ];

  @override
  void dispose() {
    _pageCtrl.dispose();
    super.dispose();
  }

  void _finish() {
    WelcomeOnboarding.markSeen();
    Get.back<void>();
  }

  void _next() {
    if (_index >= _slides.length - 1) {
      _finish();
      return;
    }
    _pageCtrl.nextPage(
      duration: const Duration(milliseconds: 280),
      curve: Curves.easeOutCubic,
    );
  }

  void _prev() {
    if (_index <= 0) return;
    _pageCtrl.previousPage(
      duration: const Duration(milliseconds: 250),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    final _SlideData current = _slides[_index];
    final bool isLast = _index == _slides.length - 1;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Dialog(
        backgroundColor: T.card,
        insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: current.accent.withOpacity(.14),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        '${_index + 1} / ${_slides.length}',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w900,
                          color: current.accent,
                        ),
                      ),
                    ),
                    const Spacer(),
                    TextButton(
                      onPressed: _finish,
                      child: Text(
                        'تخطي التجربة',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                          color: T.muted,
                        ),
                      ),
                    ),
                  ],
                ),
                SizedBox(
                  height: 315,
                  child: PageView.builder(
                    controller: _pageCtrl,
                    itemCount: _slides.length,
                    onPageChanged: (int i) => setState(() => _index = i),
                    itemBuilder: (_, int i) {
                      final _SlideData s = _slides[i];
                      return SingleChildScrollView(
                        child: Column(
                          children: <Widget>[
                            const SizedBox(height: 6),
                            Container(
                              width: 70,
                              height: 70,
                              decoration: BoxDecoration(
                                color: s.accent.withOpacity(.14),
                                shape: BoxShape.circle,
                                border: Border.all(color: s.accent.withOpacity(.35)),
                              ),
                              child: Icon(s.icon, size: 34, color: s.accent),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              s.badge,
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w900,
                                color: s.accent,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              s.title,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w900,
                                color: T.text,
                                height: 1.35,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              s.description,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 12.2,
                                color: T.muted,
                                height: 1.5,
                              ),
                            ),
                            const SizedBox(height: 12),
                            ...s.highlights.map(
                              (String h) => Container(
                                width: double.infinity,
                                margin: const EdgeInsets.only(bottom: 6),
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 10, vertical: 8),
                                decoration: BoxDecoration(
                                  color: T.soft,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: T.softBorder),
                                ),
                                child: Row(
                                  children: <Widget>[
                                    Icon(Icons.check_circle_rounded,
                                        size: 16, color: s.accent),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        h,
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w700,
                                          color: T.text,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: List<Widget>.generate(
                    _slides.length,
                    (int i) => AnimatedContainer(
                      duration: const Duration(milliseconds: 220),
                      margin: const EdgeInsets.symmetric(horizontal: 3),
                      width: i == _index ? 22 : 7,
                      height: 7,
                      decoration: BoxDecoration(
                        color: i == _index ? current.accent : T.border,
                        borderRadius: BorderRadius.circular(99),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: <Widget>[
                    if (_index > 0)
                      OutlinedButton(
                        onPressed: _prev,
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 14, vertical: 12),
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12)),
                        ),
                        child: const Text('السابق'),
                      )
                    else
                      const SizedBox.shrink(),
                    if (_index > 0) const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _next,
                        style: FilledButton.styleFrom(
                          backgroundColor: current.accent,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12)),
                        ),
                        icon: Icon(
                          isLast
                              ? Icons.rocket_launch_outlined
                              : Icons.arrow_back_rounded,
                          size: 18,
                        ),
                        label: Text(
                          isLast ? 'ابدأ التسوق في يمن سيلو' : 'التالي',
                          style: const TextStyle(fontWeight: FontWeight.w900),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
