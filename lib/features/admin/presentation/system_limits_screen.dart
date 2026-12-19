import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../../core/services/system_limits_service.dart';
import '../../../core/theme/app_theme.dart';
import 'currency_rates_admin_screen.dart';
import '../role_guard.dart';

/// شاشة إدارة الحدود المركزية والماسح الذكي (`app_config/system_limits`) — للمدير فقط.
class SystemLimitsScreen extends StatefulWidget {
  const SystemLimitsScreen({super.key});

  @override
  State<SystemLimitsScreen> createState() => _SystemLimitsScreenState();
}

class _SystemLimitsScreenState extends State<SystemLimitsScreen> {
  final SystemLimitsService _service = SystemLimitsService();
  bool _loading = true;
  bool _saving = false;

  final TextEditingController _guestChecksCtrl = TextEditingController();
  final TextEditingController _guestItemsCtrl = TextEditingController();
  final TextEditingController _guestSarCtrl = TextEditingController();

  final TextEditingController _newChecksCtrl = TextEditingController();
  final TextEditingController _newItemsCtrl = TextEditingController();
  final TextEditingController _newSarCtrl = TextEditingController();

  final TextEditingController _activeChecksCtrl = TextEditingController();
  final TextEditingController _activeItemsCtrl = TextEditingController();
  final TextEditingController _activeSarCtrl = TextEditingController();

  final TextEditingController _trialHoursCtrl = TextEditingController();
  final TextEditingController _trialUsesCtrl = TextEditingController();

  final TextEditingController _bubbleSizeCtrl = TextEditingController();
  final TextEditingController _bubbleOpacityCtrl = TextEditingController();

  final TextEditingController _walletRefundHoursCtrl = TextEditingController();
  final TextEditingController _walletMinUseCtrl = TextEditingController();
  final TextEditingController _vipThresholdCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _guestChecksCtrl.dispose();
    _guestItemsCtrl.dispose();
    _guestSarCtrl.dispose();
    _newChecksCtrl.dispose();
    _newItemsCtrl.dispose();
    _newSarCtrl.dispose();
    _activeChecksCtrl.dispose();
    _activeItemsCtrl.dispose();
    _activeSarCtrl.dispose();
    _trialHoursCtrl.dispose();
    _trialUsesCtrl.dispose();
    _bubbleSizeCtrl.dispose();
    _bubbleOpacityCtrl.dispose();
    _walletRefundHoursCtrl.dispose();
    _walletMinUseCtrl.dispose();
    _vipThresholdCtrl.dispose();
    super.dispose();
  }

  void _fill(SystemLimitsConfig c) {
    _guestChecksCtrl.text = '${c.guestMaxChecksPer24h}';
    _guestItemsCtrl.text = '${c.guestMaxItems}';
    _guestSarCtrl.text = c.guestMaxTotalSar.toStringAsFixed(0);

    _newChecksCtrl.text = '${c.newCustomerMaxChecksPerDay}';
    _newItemsCtrl.text = '${c.newCustomerMaxItems}';
    _newSarCtrl.text = c.newCustomerMaxTotalSar.toStringAsFixed(0);

    _activeChecksCtrl.text = '${c.activeCustomerMaxChecksPerDay}';
    _activeItemsCtrl.text = '${c.activeCustomerMaxItems}';
    _activeSarCtrl.text = c.activeCustomerMaxTotalSar.toStringAsFixed(0);

    _trialHoursCtrl.text = '${c.goldenTrialHours}';
    _trialUsesCtrl.text = '${c.goldenTrialMaxUses}';

    _bubbleSizeCtrl.text = '${c.defaultBubbleSizeDp}';
    _bubbleOpacityCtrl.text = c.defaultBubbleOpacity.toStringAsFixed(2);

    _walletRefundHoursCtrl.text = '${c.walletAutoRefundHours}';
    _walletMinUseCtrl.text = c.walletMinUseSar.toStringAsFixed(0);
    _vipThresholdCtrl.text = c.vipScannerThresholdSar.toStringAsFixed(0);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final SystemLimitsConfig cfg =
          await _service.getLimitsCached(forceRefresh: true);
      if (!mounted) return;
      _fill(cfg);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      final SystemLimitsConfig next = SystemLimitsConfig.fromMap(<String, dynamic>{
        'guestMaxChecksPer24h': _guestChecksCtrl.text.trim(),
        'guestMaxItems': _guestItemsCtrl.text.trim(),
        'guestMaxTotalSar': _guestSarCtrl.text.trim(),
        'newCustomerMaxChecksPerDay': _newChecksCtrl.text.trim(),
        'newCustomerMaxItems': _newItemsCtrl.text.trim(),
        'newCustomerMaxTotalSar': _newSarCtrl.text.trim(),
        'activeCustomerMaxChecksPerDay': _activeChecksCtrl.text.trim(),
        'activeCustomerMaxItems': _activeItemsCtrl.text.trim(),
        'activeCustomerMaxTotalSar': _activeSarCtrl.text.trim(),
        'goldenTrialHours': _trialHoursCtrl.text.trim(),
        'goldenTrialMaxUses': _trialUsesCtrl.text.trim(),
        'defaultBubbleSizeDp': _bubbleSizeCtrl.text.trim(),
        'defaultBubbleOpacity': _bubbleOpacityCtrl.text.trim(),
        'walletAutoRefundHours': _walletRefundHoursCtrl.text.trim(),
        'walletMinUseSar': _walletMinUseCtrl.text.trim(),
        'vipScannerThresholdSar': _vipThresholdCtrl.text.trim(),
      });
      await _service.saveLimits(next);
      if (!mounted) return;
      _fill(next);
      Get.snackbar('تم الحفظ ✓', 'تم تحديث حدود النظام في app_config/system_limits');
    } catch (e) {
      Get.snackbar('خطأ', 'تعذر حفظ الحدود: $e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _numField(TextEditingController ctrl, String label, {bool decimal = false}) {
    return TextField(
      controller: ctrl,
      keyboardType: TextInputType.numberWithOptions(decimal: decimal),
      decoration: InputDecoration(
        labelText: label,
        isDense: true,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('إدارة الحدود والماسح (Admin)'),
          centerTitle: true,
        ),
        body: RoleGuard(
          allow: const <String>['manager'],
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: <Widget>[
                    SectionCard(
                      title: 'حصة الزائر (Guest / بدون حساب)',
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: _numField(_guestChecksCtrl, 'فحوصات / 24س'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_guestItemsCtrl, 'أقصى قطع'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_guestSarCtrl, 'سقف (ر.س)', decimal: true),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SectionCard(
                      title: 'حصة المسجل الجديد (برقم هاتف)',
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: _numField(_newChecksCtrl, 'فحوصات / يوم'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_newItemsCtrl, 'أقصى قطع'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_newSarCtrl, 'سقف (ر.س)', decimal: true),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SectionCard(
                      title: 'حصة العميل النشط (أتمّ طلباً مدفوعاً)',
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: _numField(_activeChecksCtrl, 'فحوصات / يوم'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_activeItemsCtrl, 'أقصى قطع'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_activeSarCtrl, 'سقف (ر.س)', decimal: true),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SectionCard(
                      title: 'التجربة الذهبية للماسح العائم',
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: _numField(_trialHoursCtrl, 'المدة (ساعة)'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_trialUsesCtrl, 'عدد المحاولات'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SectionCard(
                      title: 'الإعدادات الافتراضية للفقاعة العائمة',
                      child: Row(
                        children: <Widget>[
                          Expanded(
                            child: _numField(_bubbleSizeCtrl, 'الحجم (40-80 dp)'),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: _numField(_bubbleOpacityCtrl, 'الشفافية (0.2-0.9)', decimal: true),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SectionCard(
                      title: 'إعدادات المحفظة وبوابة VIP',
                      child: Column(
                        children: <Widget>[
                          Row(
                            children: <Widget>[
                              Expanded(
                                child: _numField(
                                  _walletRefundHoursCtrl,
                                  'مهلة بديل النفاد (ساعة)',
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _numField(
                                  _walletMinUseCtrl,
                                  'أدنى خصم محفظة (ر.س)',
                                  decimal: true,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          _numField(
                            _vipThresholdCtrl,
                            'حد ترقية مندوب VIP الداخلي (ر.س)',
                            decimal: true,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 18),
                    FilledButton.icon(
                      onPressed: _saving ? null : _save,
                      icon: _saving
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.save_outlined),
                      label: const Text(
                        'حفظ الحدود المركزية',
                        style: TextStyle(fontWeight: FontWeight.w900),
                      ),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: () =>
                          Get.to(() => const CurrencyRatesAdminScreen()),
                      icon: const Icon(Icons.currency_exchange_rounded),
                      label: const Text('إدارة أسعار الصرف (الشمال / الجنوب)'),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}
