import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:hive/hive.dart';

import '../../../core/services/auth_service.dart';

class WorkGuideScreen extends StatefulWidget {
  const WorkGuideScreen({super.key, this.initialRole});

  final String? initialRole;

  @override
  State<WorkGuideScreen> createState() => _WorkGuideScreenState();
}

class _WorkGuideScreenState extends State<WorkGuideScreen> {
  static const String _guideBoxName = 'ys_v3_work_guides';
  static const Map<String, Map<String, dynamic>> _defaultGuides = {
    'splitter': {
      'title': 'دليل المقسّم ورافع الطلبات',
      'steps': [
        'استورد سلة العميل الحية من متجر شي إن عبر الجسر الذكي (ysExtractLiveCart).',
        'راجع القطع المستثناة (عناصر أخرى) واعزلها قبل توزيع الكوبونات.',
        'شغّل المحرك لاختيار أعلى توفير، واحفظ دفعة الشراء مع رقم GSH.',
      ],
      'warnings': 'يُمنع تعديل إجمالي العميل أو سعر الصرف المُثبّت (rateAtOrder).',
    },
    'sorter': {
      'title': 'دليل المفرز الميداني (Offline-First)',
      'steps': [
        'اضغط مزامنة الشحنات المسندة قبل بدء الفرز (تعمل أوفلاين بالكامل).',
        'امسح باركود الكيس بآخر 4 أرقام أو SKU للتحقق الفوري بدون أخطاء.',
        'عند توفر الإنترنت اضغط مزامنة الطابور لترحيل الجرد إلى Firestore.',
      ],
      'warnings': 'لا يُسمح بفرز شحنات لم تُسند لحسابك عبر مدير الشحن.',
    },
    'collector': {
      'title': 'دليل المجمّع وتغليف الطلبات',
      'steps': [
        'افتح الطلب وتأكد من اكتمال مسح جميع قطعه عبر الشحنات المرتبطة.',
        'انتبه لشارة (تفصيل خاص / isCustom) البرتقالية قبل التغليف.',
        'أدخل Bag Code وأصدر رابط التتبع العام الآمن للعميل.',
      ],
      'warnings': 'رابط التتبع العام معقّم تماماً ولا يظهر فيه أي هاتف أو عنوان أو سعر.',
    },
    'driver': {
      'title': 'دليل مندوب التوصيل والتسليم',
      'steps': [
        'التقط صورة إثبات التسليم بالكاميرا مباشرة (بدون وجوه وبدون المعرض).',
        'يُضغط الإثبات محلياً تحت 150KB ويُرفع عبر Cloudflare R2.',
        'سلّم التحصيل النقدي للمحاسب مع صورة السند لاعتماد التسوية.',
      ],
      'warnings': 'لن تكتمل حالة التسليم قبل إرفاق صورة الإثبات الفعلية.',
    },
    'accountant': {
      'title': 'دليل المحاسب والخزينة المالية',
      'steps': [
        'راجع صافي الربح وفرق الصرف (FX Variance) بين الطلب والشراء الفعلي.',
        'اعتمد تسويات المناديب لتحديث إحصائيات daily_stats تلقائياً.',
        'اقفل السجل المالي (isFinancialLocked) لمنع أي تعديل لاحق.',
      ],
      'warnings': 'السجلات المقفلة لا يمكن تعديلها نهائياً بعد المراجعة.',
    },
    'admin': {
      'title': 'دليل المدير العام وغرفة العمليات V3.1',
      'steps': [
        'راقب دفعات الشراء والرحلات المجمّعة من السعودية إلى مقر اليمن.',
        'حدث محددات جسر شي إن ورابط R2 Worker من doc app_config/shein_bridge.',
        'تابع القطع المرتجعة في المخزون المحلي (local_inventory) لتصفيتها.',
      ],
      'warnings': 'لا تفصح عن كلمة مرور التوقيع أو مفاتيح الخدمة لأي طرف.',
    },
  };

  late String _selectedRole;
  Map<String, dynamic>? _guideData;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    final auth = Get.find<AuthService>();
    final raw = (widget.initialRole ?? auth.role).trim();
    _selectedRole = _normalizeRole(raw);
    _loadGuide();
  }

  String _normalizeRole(String r) {
    return switch (r) {
      'manager' || 'owner' || 'admin' => 'admin',
      'divider' || 'uploader' || 'couponer' || 'splitter' => 'splitter',
      'consolidator' || 'collector' => 'collector',
      'courier' || 'driver' => 'driver',
      'accounting' || 'accountant' => 'accountant',
      'sorter' => 'sorter',
      _ => 'admin',
    };
  }

  Future<void> _loadGuide() async {
    setState(() => _loading = true);
    final box = await Hive.openBox<dynamic>(_guideBoxName);
    final cached = box.get(_selectedRole);
    if (cached is Map) {
      _guideData = Map<String, dynamic>.from(cached);
    }

    try {
      final snap = await FirebaseFirestore.instance
          .collection('work_guides')
          .doc(_selectedRole)
          .get();
      if (snap.exists && snap.data() != null) {
        final data = Map<String, dynamic>.from(snap.data()!);
        _guideData = data;
        await box.put(_selectedRole, data);
      } else {
        _guideData ??= _defaultGuides[_selectedRole] ?? _defaultGuides['admin'];
      }
    } catch (_) {
      _guideData ??= _defaultGuides[_selectedRole] ?? _defaultGuides['admin'];
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _editGuideDialog() async {
    final titleCtrl = TextEditingController(
      text: (_guideData?['title'] ?? '').toString(),
    );
    final stepsCtrl = TextEditingController(
      text: ((_guideData?['steps'] as List?) ?? const []).join('\n'),
    );
    final warnCtrl = TextEditingController(
      text: (_guideData?['warnings'] ?? '').toString(),
    );
    await showDialog<void>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('تحديث دليل ($_selectedRole)'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(labelText: 'العنوان'),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: stepsCtrl,
                  maxLines: 5,
                  decoration: const InputDecoration(
                    labelText: 'الخطوات (سطر لكل خطوة)',
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: warnCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(labelText: 'التنبيه الأمني'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              onPressed: () async {
                final steps = stepsCtrl.text
                    .split('\n')
                    .map((e) => e.trim())
                    .where((e) => e.isNotEmpty)
                    .toList();
                final payload = <String, dynamic>{
                  'roleId': _selectedRole,
                  'title': titleCtrl.text.trim(),
                  'steps': steps,
                  'warnings': warnCtrl.text.trim(),
                  'updatedAt': FieldValue.serverTimestamp(),
                };
                await FirebaseFirestore.instance
                    .collection('work_guides')
                    .doc(_selectedRole)
                    .set(payload, SetOptions(merge: true));
                if (ctx.mounted) Navigator.of(ctx).pop();
                await _loadGuide();
              },
              child: const Text('حفظ ونشر'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = Get.find<AuthService>();
    if (!auth.isStaff) {
      return const Center(
        child: Text('دليل العمل الداخلي مخصص لفريق يمن سيلو فقط.'),
      );
    }

    final guide = _guideData ?? _defaultGuides[_selectedRole] ?? const {};
    final steps = ((guide['steps'] as List?) ?? const [])
        .map((e) => e.toString())
        .toList();
    final warnings = (guide['warnings'] ?? '').toString();

    return Directionality(
      textDirection: TextDirection.rtl,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: _defaultGuides.keys.map((r) {
              final active = _selectedRole == r;
              return ChoiceChip(
                label: Text(r),
                selected: active,
                onSelected: (_) {
                  setState(() => _selectedRole = r);
                  _loadGuide();
                },
              );
            }).toList(),
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Center(child: Padding(
              padding: EdgeInsets.all(24),
              child: CircularProgressIndicator(),
            ))
          else
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (guide['title'] ?? 'دليل العمل').toString(),
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                        if (auth.isManager || auth.hasRole('support'))
                          IconButton(
                            onPressed: _editGuideDialog,
                            icon: const Icon(Icons.edit_note),
                            tooltip: 'تعديل الدليل',
                          ),
                      ],
                    ),
                    const Divider(),
                    ...List.generate(steps.length, (i) {
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            CircleAvatar(
                              radius: 12,
                              child: Text(
                                '${i + 1}',
                                style: const TextStyle(fontSize: 11),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                steps[i],
                                style: const TextStyle(
                                  fontSize: 13.5,
                                  height: 1.5,
                                ),
                              ),
                            ),
                          ],
                        ),
                      );
                    }),
                    if (warnings.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          border: Border.all(color: const Color(0xFFEF4444)),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Text(
                          'تنبيه مهم: $warnings',
                          style: const TextStyle(
                            color: Color(0xFF991B1B),
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
