import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/auth_worker_service.dart';
import '../../../core/services/currency_service.dart';
import '../../../core/theme/app_theme.dart';

/// شاشة إدارة أسعار الصرف (الشمال 140 / الجنوب 413) — للمدير فقط.
/// الحفظ يتم عبر auth_worker (/admin/update-currency-rates) لتسجيل الحدث في security_logs.
class CurrencyRatesAdminScreen extends StatefulWidget {
  const CurrencyRatesAdminScreen({super.key});

  @override
  State<CurrencyRatesAdminScreen> createState() =>
      _CurrencyRatesAdminScreenState();
}

class _CurrencyRatesAdminScreenState extends State<CurrencyRatesAdminScreen> {
  final _service = CurrencyService();
  final _worker = AuthWorkerService();
  final _northCtrl = TextEditingController();
  final _southCtrl = TextEditingController();

  bool _loading = true;
  bool _saving = false;
  String? _statusMsg;
  bool _isError = false;
  DateTime? _updatedAt;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _northCtrl.dispose();
    _southCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final rates = await _service.fetchRates(forceRefresh: true);
    if (!mounted) return;
    setState(() {
      _northCtrl.text = rates.northRate.toStringAsFixed(0);
      _southCtrl.text = rates.southRate.toStringAsFixed(0);
      _updatedAt = rates.updatedAt;
      _loading = false;
    });
  }

  Future<void> _save() async {
    final double? north = double.tryParse(
      AuthWorkerService.toLatinDigits(_northCtrl.text).trim(),
    );
    final double? south = double.tryParse(
      AuthWorkerService.toLatinDigits(_southCtrl.text).trim(),
    );
    if (north == null || north <= 0 || south == null || south <= 0) {
      setState(() {
        _isError = true;
        _statusMsg = 'أدخل أرقاماً موجبة وصحيحة لسعري الصرف.';
      });
      return;
    }
    setState(() {
      _saving = true;
      _statusMsg = null;
    });
    final res = await _worker.updateCurrencyRates(
      northRate: north,
      southRate: south,
    );
    if (!mounted) return;
    if (res.ok) {
      CurrencyService.clearCache();
      await _service.fetchRates(forceRefresh: true);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _isError = false;
        _updatedAt = DateTime.now();
        _statusMsg = 'تم حفظ أسعار الصرف بنجاح وتسجيل العملية في سجل الأمان ✓';
      });
    } else {
      setState(() {
        _saving = false;
        _isError = true;
        _statusMsg = res.error.isNotEmpty
            ? res.error
            : 'تعذر حفظ أسعار الصرف حالياً.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    final bool isAdmin = auth?.hasAnyRole(const ['admin', 'manager', 'owner']) ?? false;

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(title: const Text('إدارة أسعار الصرف')),
        body: !isAdmin
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Text(
                    'هذه الشاشة مخصصة للإدارة فقط.',
                    style: TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              )
            : _loading
                ? const Center(child: CircularProgressIndicator())
                : ListView(
                    padding: const EdgeInsets.all(16),
                    children: <Widget>[
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            const Text(
                              'أسعار الصرف المعتمدة (مقابل 1 ر.س)',
                              style: TextStyle(
                                  fontSize: 14.5, fontWeight: FontWeight.w900),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'تُقرأ مرة واحدة في جلسة العميل لعرض الأسعار بالريال اليمني والسعودي.',
                              style: TextStyle(fontSize: 12, color: T.muted),
                            ),
                            const SizedBox(height: 16),
                            TextField(
                              controller: _northCtrl,
                              keyboardType: const TextInputType.numberWithOptions(
                                  decimal: true),
                              inputFormatters: <TextInputFormatter>[
                                FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                              ],
                              textDirection: TextDirection.ltr,
                              decoration: const InputDecoration(
                                labelText: 'سعر الشمال (صنعاء) — الافتراضي 140',
                                suffixText: 'ر.ي',
                                prefixIcon: Icon(Icons.location_on_outlined),
                              ),
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _southCtrl,
                              keyboardType: const TextInputType.numberWithOptions(
                                  decimal: true),
                              inputFormatters: <TextInputFormatter>[
                                FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                              ],
                              textDirection: TextDirection.ltr,
                              decoration: const InputDecoration(
                                labelText: 'سعر الجنوب (عدن) — الافتراضي 413',
                                suffixText: 'ر.ي',
                                prefixIcon: Icon(Icons.location_city_outlined),
                              ),
                            ),
                            if (_updatedAt != null) ...<Widget>[
                              const SizedBox(height: 10),
                              Text(
                                'آخر تحديث: ${_updatedAt!.toLocal().toString().substring(0, 16)}',
                                style: TextStyle(fontSize: 11, color: T.muted),
                              ),
                            ],
                            if (_statusMsg != null) ...<Widget>[
                              const SizedBox(height: 12),
                              Text(
                                _statusMsg!,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: _isError
                                      ? const Color(0xFFB91C1C)
                                      : const Color(0xFF059669),
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: _saving ? null : _save,
                              icon: _saving
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                          strokeWidth: 2, color: Colors.white),
                                    )
                                  : const Icon(Icons.save_outlined),
                              label: const Text(
                                'حفظ أسعار الصرف',
                                style: TextStyle(fontWeight: FontWeight.w900),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
      ),
    );
  }
}
