import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/models/app_settings.dart';
import '../../../core/models/currency.dart';
import '../../../core/services/settings_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../admin/role_guard.dart';
import '../data/historical_order_service.dart';

/// شاشة مستقلة لإدخال الطلبات التاريخية (السابقة) مع حماية فرق السعر واستخراج SKU واختبار الباركود.
class HistoricalOrderScreen extends StatefulWidget {
  const HistoricalOrderScreen({super.key});

  @override
  State<HistoricalOrderScreen> createState() => _HistoricalOrderScreenState();
}

class _HistoricalOrderScreenState extends State<HistoricalOrderScreen> {
  static const String _lastCurrencyKey = 'ys_hist_last_currency';
  final _service = HistoricalOrderService();

  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _cityCtrl = TextEditingController(text: 'تعز');
  final _addressCtrl = TextEditingController();
  final _prevRefCtrl = TextEditingController();
  final _linksCtrl = TextEditingController();
  final _totalSarCtrl = TextEditingController();
  final _paidLocalCtrl = TextEditingController(text: '0');
  final _manualLocalCtrl = TextEditingController();
  final _methodCtrl = TextEditingController();
  final _channelCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  final _snapshotCtrl = TextEditingController();

  DateTime _historicalDate = DateTime.now().subtract(const Duration(days: 7));
  AppCurrency _currency = AppCurrency.north;
  String _status = 'verifying';
  List<String> _extractedLast4 = <String>[];
  bool _extracting = false;
  bool _generatingLegacy = false;
  bool _saving = false;
  bool _confirmDiff = false;
  String? _barcodeTestResult;
  bool _barcodeTestOk = false;

  AppSettings get _settings => Get.isRegistered<SettingsService>()
      ? Get.find<SettingsService>().settings.value
      : const AppSettings();

  @override
  void initState() {
    super.initState();
    try {
      final saved = GetStorage().read<String>(_lastCurrencyKey);
      if (saved != null && saved.isNotEmpty) {
        _currency = AppCurrencyX.fromKey(saved);
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _cityCtrl.dispose();
    _addressCtrl.dispose();
    _prevRefCtrl.dispose();
    _linksCtrl.dispose();
    _totalSarCtrl.dispose();
    _paidLocalCtrl.dispose();
    _manualLocalCtrl.dispose();
    _methodCtrl.dispose();
    _channelCtrl.dispose();
    _notesCtrl.dispose();
    _snapshotCtrl.dispose();
    super.dispose();
  }

  HistoricalTotalsResult get _previewTotals {
    final totalSar = double.tryParse(_totalSarCtrl.text.trim()) ?? 0;
    final paidLocal = double.tryParse(_paidLocalCtrl.text.trim()) ?? 0;
    final manualText = _manualLocalCtrl.text.trim();
    final manualLocal = manualText.isNotEmpty ? double.tryParse(manualText) : null;
    return HistoricalOrderService.computeTotals(
      totalSar: totalSar,
      paidTotalLocal: paidLocal,
      currency: _currency,
      settings: _settings,
      manualTotalLocal: manualLocal,
    );
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _historicalDate,
      firstDate: DateTime(2022),
      lastDate: DateTime.now(),
    );
    if (picked != null && mounted) {
      setState(() => _historicalDate = picked);
    }
  }

  Future<void> _generateLegacy() async {
    setState(() => _generatingLegacy = true);
    try {
      final ref = await _service.generateLegacyRef();
      if (!mounted) return;
      setState(() => _prevRefCtrl.text = ref);
    } catch (e) {
      Get.snackbar('تعذر التوليد', '$e');
    } finally {
      if (mounted) setState(() => _generatingLegacy = false);
    }
  }

  Future<void> _extractSkus() async {
    final links = _linksCtrl.text
        .split(RegExp(r'[\n\r]+'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();
    if (links.isEmpty) {
      Get.snackbar('تنبيه', 'الصق رابط شي إن واحداً على الأقل');
      return;
    }
    setState(() => _extracting = true);
    try {
      final extracted = await _service.extractSkuLast4FromLinks(links);
      if (!mounted) return;
      setState(() {
        _extractedLast4 = extracted;
        _barcodeTestResult = null;
      });
      if (extracted.isEmpty) {
        Get.snackbar(
          'فشل استخراج SKU',
          'لم يتم العثور على SKU فعلي في الروابط. لا يُستخدم goodsId.',
        );
      } else {
        Get.snackbar('تم الاستخراج', 'تم استخراج ${extracted.length} رمز skuLast4');
      }
    } finally {
      if (mounted) setState(() => _extracting = false);
    }
  }

  Future<void> _openBarcodeTester() async {
    if (_extractedLast4.isEmpty) {
      await _extractSkus();
      if (_extractedLast4.isEmpty || !mounted) return;
    }
    final scanned = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SizedBox(
        height: 420,
        child: Directionality(
          textDirection: TextDirection.rtl,
          child: Column(
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: <Widget>[
                    const Expanded(
                      child: Text(
                        'اختبار مطابقة الباركود مع SKU الروابط',
                        style: TextStyle(fontWeight: FontWeight.w900),
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(ctx),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: MobileScanner(
                  onDetect: (capture) {
                    for (final b in capture.barcodes) {
                      final val = (b.rawValue ?? '').trim();
                      if (val.isNotEmpty) {
                        Navigator.pop(ctx, val);
                        break;
                      }
                    }
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (scanned == null || scanned.isEmpty || !mounted) return;
    final last4 = HistoricalOrderService.last4FromSku(scanned);
    final ok = last4.isNotEmpty && _extractedLast4.contains(last4);
    setState(() {
      _barcodeTestOk = ok;
      _barcodeTestResult = ok
          ? '✅ تطابق مؤكد: آخر 4 أرقام ($last4) مطابقة لقائمة skuLast4'
          : '❌ عدم تطابق: الباركود الممسوح ($last4) غير موجود ضمن ${_extractedLast4.join(', ')}';
    });
  }

  Future<void> _save() async {
    final totalSar = double.tryParse(_totalSarCtrl.text.trim()) ?? 0;
    final paidLocal = double.tryParse(_paidLocalCtrl.text.trim()) ?? 0;
    final manualText = _manualLocalCtrl.text.trim();
    final manualLocal = manualText.isNotEmpty ? double.tryParse(manualText) : null;
    final links = _linksCtrl.text
        .split(RegExp(r'[\n\r]+'))
        .map((e) => e.trim())
        .where((e) => e.isNotEmpty)
        .toList();

    setState(() => _saving = true);
    try {
      var skuList = _extractedLast4;
      if (skuList.isEmpty && links.isNotEmpty) {
        skuList = await _service.extractSkuLast4FromLinks(links);
        if (mounted) setState(() => _extractedLast4 = skuList);
      }
      final ref = await _service.submitHistoricalOrder(
        customerName: _nameCtrl.text,
        customerPhone: _phoneCtrl.text,
        city: _cityCtrl.text,
        addressLine: _addressCtrl.text,
        previousOrderRef: _prevRefCtrl.text,
        historicalDate: _historicalDate,
        sheinLinks: links,
        preExtractedSkuLast4: skuList,
        totalSar: totalSar,
        paidTotalLocal: paidLocal,
        currency: _currency,
        manualTotalLocal: manualLocal,
        confirmLargePriceDiff: _confirmDiff,
        status: _status,
        paymentMethodInitial: _methodCtrl.text,
        sourceChannel: _channelCtrl.text,
        historicalNotes: _notesCtrl.text,
        cartSnapshotUrl: _snapshotCtrl.text,
      );
      try {
        await GetStorage().write(_lastCurrencyKey, _currency.key);
      } catch (_) {}
      if (!mounted) return;
      Get.snackbar('تم الحفظ ✓', 'تم تسجيل الطلب السابق ${ref.orderNo}');
      Navigator.of(context).pop(ref.id);
    } catch (e) {
      Get.snackbar('تعذر الحفظ', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final preview = _previewTotals;
    final pct = (preview.diffRatio * 100).toStringAsFixed(1);
    final normRef = HistoricalOrderService.normalizePreviousOrderRef(_prevRefCtrl.text);

    return RoleGuard(
      allow: const <String>['admin', 'manager', 'owner', 'accountant', 'accounting', 'cs', 'support'],
      child: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          backgroundColor: T.bg,
          appBar: AppBar(title: const Text('إدخال طلب سابق (تاريخي)')),
          body: ListView(
            padding: const EdgeInsets.all(16),
            children: <Widget>[
              TextField(
                controller: _nameCtrl,
                decoration: const InputDecoration(labelText: 'اسم العميل *', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(labelText: 'جوال العميل *', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: TextField(
                      controller: _cityCtrl,
                      decoration: const InputDecoration(labelText: 'المدينة *', border: OutlineInputBorder()),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _addressCtrl,
                      decoration: const InputDecoration(labelText: 'العنوان *', border: OutlineInputBorder()),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: TextField(
                      controller: _prevRefCtrl,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        labelText: 'رقم الطلب السابق *',
                        helperText: normRef.isNotEmpty ? 'المطبَّع: $normRef' : 'فريد (لا يتكرر)',
                        border: const OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    height: 54,
                    child: OutlinedButton(
                      onPressed: _generatingLegacy ? null : _generateLegacy,
                      child: _generatingLegacy
                          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Text('توليد\nLEGACY-XXX', textAlign: TextAlign.center, style: TextStyle(fontSize: 11)),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: _pickDate,
                icon: const Icon(Icons.calendar_today_outlined, size: 17),
                label: Text(
                  'تاريخ الطلب الأصلي: ${_historicalDate.year}-${_historicalDate.month.toString().padLeft(2, '0')}-${_historicalDate.day.toString().padLeft(2, '0')}',
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: _status,
                decoration: const InputDecoration(
                  labelText: 'حالة الطلب الحالية (ممنوع delivered)',
                  border: OutlineInputBorder(),
                ),
                items: const <DropdownMenuItem<String>>[
                  DropdownMenuItem(value: 'verifying', child: Text('قيد المراجعة (verifying)')),
                  DropdownMenuItem(value: 'processing', child: Text('جاري التجهيز (processing)')),
                  DropdownMenuItem(value: 'shipped', child: Text('تم الشحن (shipped)')),
                  DropdownMenuItem(value: 'outForDelivery', child: Text('جاري التوصيل (outForDelivery)')),
                ],
                onChanged: (v) => setState(() => _status = v ?? 'verifying'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<AppCurrency>(
                value: _currency,
                decoration: const InputDecoration(
                  labelText: 'العملة / المنطقة',
                  border: OutlineInputBorder(),
                ),
                items: AppCurrency.values
                    .map((c) => DropdownMenuItem(value: c, child: Text('${c.labelAr} (${c.key})')))
                    .toList(),
                onChanged: (v) => setState(() {
                  _currency = v ?? AppCurrency.north;
                  _confirmDiff = false;
                }),
              ),
              const SizedBox(height: 10),
              Row(
                children: <Widget>[
                  Expanded(
                    child: TextField(
                      controller: _totalSarCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      onChanged: (_) => setState(() => _confirmDiff = false),
                      decoration: const InputDecoration(labelText: 'الإجمالي (SAR) *', border: OutlineInputBorder()),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _paidLocalCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        labelText: 'المدفوع (${_currency.shortAr}) *',
                        border: const OutlineInputBorder(),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _manualLocalCtrl,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                onChanged: (_) => setState(() => _confirmDiff = false),
                decoration: InputDecoration(
                  labelText: 'الإجمالي بالعملة المحلية — يدوي (اختياري)',
                  helperText: 'المحسوب تلقائياً: ${formatMoney(preview.autoTotalLocal, _currency)} (سعر الصرف: ${preview.exchangeRate})',
                  border: const OutlineInputBorder(),
                ),
              ),
              if (preview.requiresDiffConfirmation) ...<Widget>[
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: Colors.amber.withOpacity(0.14),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: Colors.amber.shade700),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        'القيمة المدخلة تختلف كثيراً عن سعر الصرف الحالي (الفرق: $pct%). تأكد أنها سعر الطلب الأصلي وليس خطأ إدخال.',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                      ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        value: _confirmDiff,
                        onChanged: (v) => setState(() => _confirmDiff = v ?? false),
                        title: const Text(
                          'أؤكد أن هذا هو السعر الفعلي للطلب وقت اعتماده.',
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 8),
              Text(
                'المتبقي المحسوب: ${formatMoney(preview.remainingLocal, _currency)} · الخطة: ${preview.paymentPlan}',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: T.primary),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _linksCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'روابط شي إن (onelink / shc=) — رابط في كل سطر *',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: <Widget>[
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _extracting ? null : _extractSkus,
                      icon: const Icon(Icons.qr_code_2, size: 17),
                      label: Text(_extracting ? 'جارٍ الاستخراج…' : 'استخراج SKU'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _openBarcodeTester,
                      icon: const Icon(Icons.camera_alt_outlined, size: 17),
                      label: const Text('اختبر الباركود'),
                    ),
                  ),
                ],
              ),
              if (_extractedLast4.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'skuLast4 المستخرجة: ${_extractedLast4.join(', ')}',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.success),
                  ),
                ),
              if (_barcodeTestResult != null)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    _barcodeTestResult!,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: _barcodeTestOk ? AppColors.success : AppColors.danger,
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _methodCtrl,
                decoration: const InputDecoration(labelText: 'طريقة الدفع المبدئية (كريمي / كاش / محفظة)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _channelCtrl,
                decoration: const InputDecoration(labelText: 'قناة المصدر (اختياري)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _snapshotCtrl,
                decoration: const InputDecoration(labelText: 'رابط لقطة سلة شي إن (اختياري)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _notesCtrl,
                maxLines: 2,
                decoration: const InputDecoration(labelText: 'ملاحظات تاريخية (اختياري)', border: OutlineInputBorder()),
              ),
              const SizedBox(height: 16),
              ElevatedButton.icon(
                onPressed: (_saving || (preview.requiresDiffConfirmation && !_confirmDiff)) ? null : _save,
                icon: _saving
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Icon(Icons.save_outlined),
                label: Text(_saving ? 'جارٍ الحفظ الذرّي…' : 'حفظ الطلب السابق'),
                style: ElevatedButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 14)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
