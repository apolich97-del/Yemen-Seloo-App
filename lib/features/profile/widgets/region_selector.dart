import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/currency_service.dart';
import '../../../core/theme/app_theme.dart';

/// مكون اختيار المنطقة (north / south) لتحديد سعر الصرف في الكتالوج والسلة.
/// يحدّث الحقل `users/{uid}.region` فقط للمسجلين، أو محلياً للضيف.
class RegionSelector extends StatefulWidget {
  const RegionSelector({super.key, this.onChanged});

  final ValueChanged<String>? onChanged;

  @override
  State<RegionSelector> createState() => _RegionSelectorState();
}

class _RegionSelectorState extends State<RegionSelector> {
  final _currencyService = CurrencyService();
  bool _saving = false;
  String _region = 'north';
  CurrencyRates _rates = CurrencyService.cachedOrDefault;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    final String initialRegion = auth?.isSignedIn == true
        ? CurrencyService.normalizeRegion(auth!.user.value?.region)
        : CurrencyService.readGuestRegion();
    final rates = await _currencyService.fetchRates();
    if (!mounted) return;
    setState(() {
      _region = initialRegion;
      _rates = rates;
    });
  }

  Future<void> _select(String nextRegion) async {
    final String clean = CurrencyService.normalizeRegion(nextRegion);
    if (clean == _region || _saving) return;
    setState(() => _saving = true);
    try {
      final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
      if (auth != null && auth.isSignedIn && (auth.uid ?? '').isNotEmpty) {
        await FirebaseFirestore.instance
            .collection('users')
            .doc(auth.uid)
            .update(<String, dynamic>{'region': clean});
        await auth.refreshProfile();
      } else {
        await CurrencyService.saveGuestRegion(clean);
      }
      if (!mounted) return;
      setState(() {
        _region = clean;
        _saving = false;
      });
      widget.onChanged?.call(clean);
      Get.snackbar(
        'تم تحديث المنطقة',
        'سيتم عرض الأسعار حسب ${CurrencyService.regionLabelAr(clean)}.',
        duration: const Duration(seconds: 2),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      Get.snackbar('تعذر التحديث', 'حاول مجدداً بعد قليل.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: T.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(Icons.currency_exchange_rounded, size: 18, color: T.primary),
              const SizedBox(width: 8),
              Text(
                'منطقة التسعير وسعر الصرف',
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w900,
                  color: T.text,
                ),
              ),
              if (_saving) ...<Widget>[
                const Spacer(),
                const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ],
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: <Widget>[
              Expanded(
                child: _RegionOption(
                  label: 'الشمال (صنعاء)',
                  sub: '1 ر.س = ${_rates.northRate.toStringAsFixed(0)} ر.ي',
                  selected: _region == 'north',
                  onTap: () => _select('north'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _RegionOption(
                  label: 'الجنوب (عدن)',
                  sub: '1 ر.س = ${_rates.southRate.toStringAsFixed(0)} ر.ي',
                  selected: _region == 'south',
                  onTap: () => _select('south'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _RegionOption extends StatelessWidget {
  const _RegionOption({
    required this.label,
    required this.sub,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final String sub;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
        decoration: BoxDecoration(
          color: selected ? T.primary.withOpacity(0.1) : T.bg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? T.primary : T.border,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Column(
          children: <Widget>[
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w900,
                color: selected ? T.primary : T.text,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              sub,
              style: TextStyle(fontSize: 10.5, color: T.muted),
            ),
          ],
        ),
      ),
    );
  }
}
