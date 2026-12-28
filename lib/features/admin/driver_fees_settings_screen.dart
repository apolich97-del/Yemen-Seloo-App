import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';

/// IMP-ORDER-V14.9.4D.1a: إعدادات سياسة التوصيل وNPS (للمدير الأعلى فقط).
class DriverFeesSettingsScreen extends StatefulWidget {
  const DriverFeesSettingsScreen({super.key});

  @override
  State<DriverFeesSettingsScreen> createState() => _DriverFeesSettingsScreenState();
}

class _DriverFeesSettingsScreenState extends State<DriverFeesSettingsScreen> {
  final FirebaseFirestore _db = FirebaseFirestore.instance;
  final _baseCtrl = TextEditingController(text: '1000');
  final _freeOwnCtrl = TextEditingController(text: '1000');
  final _freeCompanyCtrl = TextEditingController(text: '0');
  final _maxIncCtrl = TextEditingController(text: '3000');
  final _thresholdCtrl = TextEditingController(text: '300');
  final _npsDelayCtrl = TextEditingController(text: '60');
  bool _enableThreshold = true;
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _baseCtrl.dispose();
    _freeOwnCtrl.dispose();
    _freeCompanyCtrl.dispose();
    _maxIncCtrl.dispose();
    _thresholdCtrl.dispose();
    _npsDelayCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final drvSnap = await _db.collection('app_config').doc('driver_settings').get();
      final fees = (drvSnap.data()?['deliveryFees'] as Map?) ?? const {};
      final npsSnap = await _db.collection('app_config').doc('nps_settings').get();
      setState(() {
        _baseCtrl.text = '${fees['baseDeliveryFeeLocal'] ?? 1000}';
        _freeOwnCtrl.text = '${fees['freeOwnBikeLocal'] ?? 1000}';
        _freeCompanyCtrl.text = '${fees['freeCompanyBikeLocal'] ?? 0}';
        _maxIncCtrl.text = '${fees['maxCsDeliveryIncreaseYer'] ?? 3000}';
        _thresholdCtrl.text = '${fees['freeDeliveryThresholdSar'] ?? 300}';
        _enableThreshold = fees['enableFreeDeliveryThreshold'] != false;
        _npsDelayCtrl.text = '${npsSnap.data()?['delayMinutes'] ?? 60}';
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final batch = _db.batch();
      batch.set(
        _db.collection('app_config').doc('driver_settings'),
        <String, dynamic>{
          'deliveryFees': <String, dynamic>{
            'baseDeliveryFeeLocal': num.tryParse(_baseCtrl.text.trim()) ?? 1000,
            'freeOwnBikeLocal': num.tryParse(_freeOwnCtrl.text.trim()) ?? 1000,
            'freeCompanyBikeLocal': num.tryParse(_freeCompanyCtrl.text.trim()) ?? 0,
            'maxCsDeliveryIncreaseYer': num.tryParse(_maxIncCtrl.text.trim()) ?? 3000,
            'freeDeliveryThresholdSar': num.tryParse(_thresholdCtrl.text.trim()) ?? 300,
            'enableFreeDeliveryThreshold': _enableThreshold,
          },
          'updatedAt': FieldValue.serverTimestamp(),
        },
        SetOptions(merge: true),
      );
      batch.set(
        _db.collection('app_config').doc('nps_settings'),
        <String, dynamic>{
          'delayMinutes': int.tryParse(_npsDelayCtrl.text.trim()) ?? 60,
          'updatedAt': FieldValue.serverTimestamp(),
        },
        SetOptions(merge: true),
      );
      await batch.commit();
      Get.snackbar('تم الحفظ', 'حُفظت سياسة التوصيل ومهلة NPS بنجاح.');
    } catch (e) {
      Get.snackbar('تعذّر الحفظ', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isManager = Get.isRegistered<AuthService>() && Get.find<AuthService>().isManager;
    if (!isManager) {
      return const Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          body: Center(child: Text('هذه الشاشة محصورة بالمدير الأعلى فقط.')),
        ),
      );
    }
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('سياسة التوصيل وNPS')),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  TextField(
                    controller: _baseCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'رسوم التوصيل الأساسية الموحدة (ر.ي)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _freeOwnCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'أجر المندوب للطلب المجاني — دراجة خاصة (ر.ي)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _freeCompanyCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'أجر المندوب للطلب المجاني — دراجة الشركة (ر.ي)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _maxIncCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'الحد الأقصى لزيادة خدمة العملاء (ر.ي)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _thresholdCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'حد التوصيل المجاني التلقائي للمحلي ومندوب المحافظة (ر.س)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('تفعيل التوصيل المجاني التلقائي (لا يشمل مكاتب الشحن)'),
                    value: _enableThreshold,
                    onChanged: (v) => setState(() => _enableThreshold = v),
                  ),
                  const Divider(height: 24),
                  TextField(
                    controller: _npsDelayCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'مهلة ظهور تقييم NPS بعد التسليم (بالدقائق)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 20),
                  ElevatedButton.icon(
                    onPressed: _saving ? null : _save,
                    icon: const Icon(Icons.save_outlined),
                    label: Text(_saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'),
                  ),
                ],
              ),
      ),
    );
  }
}
