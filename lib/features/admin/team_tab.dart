import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../core/services/auth_service.dart';
import '../../core/theme/app_theme.dart';

/// توزيع أدوار الفريق ديناميكياً — للمدير الرئيسي فقط.
/// يدعم الـ 11 وظيفة التشغيلية مع إمكانية دمج أكثر من دور لنفس الموظف.
class TeamTab extends StatelessWidget {
  const TeamTab({super.key});

  static const List<MapEntry<String, String>> _roles = <MapEntry<String, String>>[
    MapEntry('manager', 'مدير عام'),
    MapEntry('support', 'دعم العملاء'),
    MapEntry('marketer', 'مسوّق الكتالوج'),
    MapEntry('couponer', 'مسؤول الكوبونات'),
    MapEntry('divider', 'المقسّم'),
    MapEntry('uploader', 'مسؤول الرفع'),
    MapEntry('shipping', 'مسؤول الشحن واللوجستيات'),
    MapEntry('sorter', 'المفرز'),
    MapEntry('consolidator', 'المجمّع'),
    MapEntry('gov_shipping', 'مسؤول شحن المحافظات'),
    MapEntry('courier', 'مندوب التوصيل'),
    MapEntry('accounting', 'محاسب'),
    MapEntry('customer', 'عميل (بلا صلاحيات)'),
  ];

  static String labelFor(String key) => AuthService.labelForRole(key);

  @override
  Widget build(BuildContext context) {
    final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    if (auth == null || !auth.isMainManager) {
      return Scaffold(
        appBar: AppBar(title: const Text('توزيع أدوار الفريق')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.lock_outline, size: 48, color: T.muted),
                const SizedBox(height: 12),
                Text(
                  'توزيع الأدوار متاح للمدير الرئيسي فقط',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: T.text),
                ),
                const SizedBox(height: 4),
                Text(
                  'راجع المدير الرئيسي لتغيير دورك أو صلاحياتك.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11, color: T.muted),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('توزيع أدوار الفريق'),
        actions: [
          IconButton(
            tooltip: 'إضافة موظف',
            icon: Icon(Icons.person_add_alt_1, color: T.primary),
            onPressed: () => _openAddOrEditDialog(auth),
          ),
        ],
      ),
      body: StreamBuilder<QuerySnapshot>(
        stream: FirebaseFirestore.instance.collection('staff_invites').snapshots(),
        builder: (context, snap) {
          if (snap.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Text('تعذر تحميل الفريق\n${snap.error}',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 11.5, color: T.muted)),
              ),
            );
          }
          final docs = snap.data?.docs ?? const [];
          final staff = docs
              .map((d) => d.data() as Map<String, dynamic>)
              .where((m) => (m['email'] ?? '') != '')
              .toList()
            ..sort((a, b) => (a['name'] ?? '')
                .toString()
                .compareTo((b['name'] ?? '').toString()));

          return ListView(
            padding: const EdgeInsets.all(12),
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: T.soft,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: T.softBorder),
                ),
                child: Row(
                  children: [
                    Icon(Icons.info_outline, size: 15, color: T.primary),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'أضف الموظف ببريده واختر وظيفته الأساسية مع إمكانية دمج أدوار إضافية. عند دخوله يُمنح الصلاحيات تلقائياً.',
                        style: TextStyle(fontSize: 10.5, height: 1.6, color: T.text),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              ...AuthService.mainManagerEmails.map((email) => _memberCard(
                    auth: auth,
                    name: 'مدير رئيسي',
                    email: email,
                    role: 'manager',
                    extraRoles: const [],
                    protectedMember: true,
                  )),
              const SizedBox(height: 4),
              Text('الموظفون (${staff.length})',
                  style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w900,
                      color: T.muted)),
              const SizedBox(height: 8),
              if (staff.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 24),
                  child: Center(
                    child: Text('لا يوجد موظفون مضافون بعد',
                        style: TextStyle(fontSize: 12, color: T.muted)),
                  ),
                )
              else
                ...staff.map((m) {
                  final primary = (m['role'] ?? 'customer').toString();
                  final rawRoles = m['roles'] is List
                      ? (m['roles'] as List)
                          .map((e) => e.toString())
                          .where((r) => r != primary && r != 'customer' && r.isNotEmpty)
                          .toList()
                      : const <String>[];
                  return _memberCard(
                    auth: auth,
                    name: (m['name'] ?? '').toString(),
                    email: (m['email'] ?? '').toString(),
                    role: primary,
                    extraRoles: rawRoles,
                    protectedMember: false,
                  );
                }),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () => _openAddOrEditDialog(auth),
                  icon: const Icon(Icons.person_add_alt_1, size: 16),
                  label: const Text('إضافة موظف بالبريد'),
                ),
              ),
              const SizedBox(height: 24),
            ],
          );
        },
      ),
    );
  }

  Widget _memberCard({
    required AuthService auth,
    required String name,
    required String email,
    required String role,
    required List<String> extraRoles,
    required bool protectedMember,
  }) =>
      Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: protectedMember ? T.softBorder : T.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  radius: 16,
                  backgroundColor: T.soft,
                  child: Text(
                    name.trim().isEmpty ? '؟' : name.trim().characters.first,
                    style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w900,
                        color: T.primary),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name.isEmpty ? 'بدون اسم' : name,
                          style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w800,
                              color: T.text)),
                      Text(email,
                          style: TextStyle(fontSize: 10.5, color: T.muted)),
                    ],
                  ),
                ),
                if (protectedMember)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: T.soft,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: T.softBorder),
                    ),
                    child: Text('محمي',
                        style: TextStyle(
                            fontSize: 9.5,
                            fontWeight: FontWeight.w800,
                            color: T.primary)),
                  )
                else ...[
                  IconButton(
                    tooltip: 'تعديل الأدوار',
                    icon: Icon(Icons.edit_outlined, size: 18, color: T.primary),
                    onPressed: () => _openAddOrEditDialog(
                      auth,
                      initName: name,
                      initEmail: email,
                      initRole: role,
                      initExtraRoles: extraRoles,
                      isEdit: true,
                    ),
                  ),
                  IconButton(
                    tooltip: 'إزالة من الفريق',
                    icon: Icon(Icons.person_remove_outlined,
                        size: 18, color: AppColors.danger),
                    onPressed: () => _confirmRemove(email),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 8),
            if (protectedMember)
              Text('المدير الرئيسي يملك كل الصلاحيات دائماً.',
                  style: TextStyle(fontSize: 10, color: T.muted))
            else ...[
              DropdownButtonFormField<String>(
                value: _roles.any((e) => e.key == role) ? role : 'customer',
                isExpanded: true,
                decoration: const InputDecoration(
                    labelText: 'الدور الرئيسي', isDense: true),
                items: _roles
                    .map((e) => DropdownMenuItem(
                          value: e.key,
                          child: Text(e.value,
                              style: TextStyle(fontSize: 11.5, color: T.text)),
                        ))
                    .toList(),
                onChanged: (v) async {
                  if (v == null) return;
                  try {
                    if (v == 'customer') {
                      await auth.removeStaff(email);
                      Get.snackbar('تم', 'أُزيل $email من الفريق');
                    } else {
                      await auth.upsertStaff(
                        name: name,
                        email: email,
                        role: v,
                        extraRoles: extraRoles,
                      );
                      Get.snackbar('تم', 'دور $email أصبح: ${labelFor(v)}');
                    }
                  } catch (e) {
                    Get.snackbar('تعذر الحفظ', '$e');
                  }
                },
              ),
              if (extraRoles.isNotEmpty) ...[
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: extraRoles
                      .map((r) => Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: T.soft,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text('+ ${labelFor(r)}',
                                style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    color: T.primary)),
                          ))
                      .toList(),
                ),
              ],
            ],
          ],
        ),
      );

  Future<void> _confirmRemove(String email) async {
    final ok = await Get.dialog<bool>(
      AlertDialog(
        title: const Text('إزالة من الفريق؟'),
        content: Text(
            'سيُحذف $email من قائمة الفريق ويُعاد إلى دور عميل عادي فوراً.',
            style: const TextStyle(fontSize: 12)),
        actions: [
          TextButton(
              onPressed: () => Get.back(result: false),
              child: const Text('إلغاء')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Get.back(result: true),
            child: const Text('إزالة'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await Get.find<AuthService>().removeStaff(email);
      Get.snackbar('تمت الإزالة', 'سُحبت صلاحيات $email');
    } catch (e) {
      Get.snackbar('تعذر الإزالة', '$e');
    }
  }

  Future<void> _openAddOrEditDialog(
    AuthService auth, {
    String initName = '',
    String initEmail = '',
    String initRole = 'support',
    List<String> initExtraRoles = const [],
    bool isEdit = false,
  }) async {
    final name = TextEditingController(text: initName);
    final email = TextEditingController(text: initEmail);
    var role = _roles.any((e) => e.key == initRole && e.key != 'customer')
        ? initRole
        : 'support';
    final extra = initExtraRoles.toSet();

    final ok = await Get.dialog<bool>(
      StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(isEdit ? 'تعديل صلاحيات الموظف' : 'إضافة موظف',
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          content: SizedBox(
            width: 420,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: name,
                    decoration: const InputDecoration(
                        labelText: 'اسم الموظف', isDense: true),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: email,
                    readOnly: isEdit,
                    keyboardType: TextInputType.emailAddress,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                        labelText: 'البريد الإلكتروني', isDense: true),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    value: role,
                    isExpanded: true,
                    decoration: const InputDecoration(
                        labelText: 'الدور الأساسي', isDense: true),
                    items: _roles
                        .where((e) => e.key != 'customer')
                        .map((e) => DropdownMenuItem(
                              value: e.key,
                              child: Text(e.value,
                                  style: TextStyle(fontSize: 11.5, color: T.text)),
                            ))
                        .toList(),
                    onChanged: (v) => setLocal(() {
                      if (v != null) {
                        role = v;
                        extra.remove(v);
                      }
                    }),
                  ),
                  const SizedBox(height: 10),
                  Text('أدوار إضافية (اختياري — لدمج أكثر من مهمة):',
                      style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: T.muted)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: _roles
                        .where((e) => e.key != 'customer' && e.key != role)
                        .map((e) {
                      final selected = extra.contains(e.key);
                      return FilterChip(
                        selected: selected,
                        label: Text(e.value, style: const TextStyle(fontSize: 10.5)),
                        onSelected: (v) => setLocal(() {
                          if (v) {
                            extra.add(e.key);
                          } else {
                            extra.remove(e.key);
                          }
                        }),
                      );
                    }).toList(),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Get.back(result: false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Get.back(result: true),
                child: Text(isEdit ? 'حفظ التغييرات' : 'إضافة')),
          ],
        ),
      ),
    );
    if (ok != true) return;

    final e = email.text.trim().toLowerCase();
    if (e.isEmpty || !e.contains('@')) {
      Get.snackbar('بريد غير صحيح', 'أدخل بريداً إلكترونياً صالحاً');
      return;
    }
    try {
      await auth.upsertStaff(
        name: name.text,
        email: e,
        role: role,
        extraRoles: extra.toList(),
      );
      Get.snackbar(isEdit ? 'تم التحديث' : 'تمت الإضافة',
          'سيحصل $e على صلاحيات «${labelFor(role)}»');
    } catch (err) {
      Get.snackbar('تعذر الحفظ', '$err');
    }
  }
}
