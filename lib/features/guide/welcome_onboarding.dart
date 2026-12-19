import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';

/// شاشة الترحيب (3 شرائح) — تُعرض مرة واحدة عند أول تشغيل مع إمكانية إعادة عرضها من «حسابي».
class WelcomeOnboarding {
  WelcomeOnboarding._();

  static const String _seenKey = 'seloo_welcome_onboarding_seen_v2';

  static bool hasSeen() {
    try {
      return GetStorage().read<bool>(_seenKey) == true;
    } catch (_) {
      return false;
    }
  }

  static Future<void> markSeen() async {
    try {
      await GetStorage().write(_seenKey, true);
    } catch (_) {}
  }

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
    required this.secondaryIcon,
    required this.badge,
    required this.body,
    required this.accent,
  });

  final IconData icon;
  final IconData secondaryIcon;
  final String badge;
  final String body;
  final Color accent;
}

class WelcomeOnboardingDialog extends StatefulWidget {
  const WelcomeOnboardingDialog({super.key});

  @override
  State<WelcomeOnboardingDialog> createState() =>
      _WelcomeOnboardingDialogState();
}

class _WelcomeOnboardingDialogState extends State<WelcomeOnboardingDialog> {
  final PageController _pageCtrl = PageController();
  int _index = 0;

  static const List<_SlideData> _slides = <_SlideData>[
    _SlideData(
      icon: Icons.shopping_bag_rounded,
      secondaryIcon: Icons.local_offer_rounded,
      badge: 'تسوق واستيراد فوري',
      body: 'تصفح شي إن واستورد سلتك بضغطة زر. أسعار حقيقية وخصومات ذكية.',
      accent: Color(0xFF7C3AED),
    ),
    _SlideData(
      icon: Icons.currency_exchange_rounded,
      secondaryIcon: Icons.account_balance_wallet_rounded,
      badge: '4 عملات بشفافية تامة',
      body:
          'ادفع بعملتك المفضلة: الريال اليمني (صنعاء وعدن)، السعودي، والدولار بشفافية تامة.',
      accent: Color(0xFF059669),
    ),
    _SlideData(
      icon: Icons.qr_code_scanner_rounded,
      secondaryIcon: Icons.local_shipping_rounded,
      badge: 'تتبع حي ومسح الباركود',
      body:
          'تتبع طلبك لحظة بلحظة. امسح الباركود بنفسك للتأكد أن القطعة لك قبل استلامها.',
      accent: Color(0xFF2563EB),
    ),
  ];

  @override
  void dispose() {
    _pageCtrl.dispose();
    super.dispose();
  }

  Future<void> _finish() async {
    await WelcomeOnboarding.markSeen();
    if (Get.isDialogOpen == true) {
      Get.back<void>();
    }
  }

  void _next() {
    if (_index < _slides.length - 1) {
      _pageCtrl.nextPage(
        duration: const Duration(milliseconds: 280),
        curve: Curves.easeOutCubic,
      );
    } else {
      _finish();
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool isLast = _index == _slides.length - 1;
    final _SlideData current = _slides[_index];

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Dialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 24),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: <Widget>[
                  Text(
                    'يمن سيلو',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: current.accent,
                    ),
                  ),
                  TextButton(
                    onPressed: _finish,
                    child: const Text('تخطي'),
                  ),
                ],
              ),
              SizedBox(
                height: 290,
                child: PageView.builder(
                  controller: _pageCtrl,
                  itemCount: _slides.length,
                  onPageChanged: (int i) => setState(() => _index = i),
                  itemBuilder: (BuildContext context, int i) {
                    final _SlideData s = _slides[i];
                    return Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: <Widget>[
                        Stack(
                          alignment: Alignment.center,
                          children: <Widget>[
                            Container(
                              width: 112,
                              height: 112,
                              decoration: BoxDecoration(
                                color: s.accent.withOpacity(0.11),
                                shape: BoxShape.circle,
                              ),
                            ),
                            Container(
                              width: 82,
                              height: 82,
                              decoration: BoxDecoration(
                                color: s.accent.withOpacity(0.18),
                                borderRadius: BorderRadius.circular(26),
                              ),
                              child: Icon(s.icon, size: 44, color: s.accent),
                            ),
                            Positioned(
                              bottom: 2,
                              left: 2,
                              child: Container(
                                padding: const EdgeInsets.all(6),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  shape: BoxShape.circle,
                                  boxShadow: <BoxShadow>[
                                    BoxShadow(
                                      color: s.accent.withOpacity(0.25),
                                      blurRadius: 8,
                                    ),
                                  ],
                                ),
                                child: Icon(
                                  s.secondaryIcon,
                                  size: 18,
                                  color: s.accent,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 18),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: s.accent.withOpacity(0.12),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            s.badge,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: s.accent,
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          child: Text(
                            s.body,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 15.5,
                              fontWeight: FontWeight.w800,
                              height: 1.65,
                            ),
                          ),
                        ),
                      ],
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
                    margin: const EdgeInsets.symmetric(horizontal: 4),
                    width: i == _index ? 22 : 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: i == _index
                          ? current.accent
                          : Colors.grey.shade300,
                      borderRadius: BorderRadius.circular(99),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: ElevatedButton(
                  onPressed: _next,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: current.accent,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                  child: Text(
                    isLast ? 'تسوق الآن / ابدأ رحلتك' : 'التالي',
                    style: const TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
