import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'default_role_guides.dart';

class ActionGuideItem {
  final String actionKey;
  final String title;
  final String whatItDoes;
  final String checkBeforeTap;
  final String commonMistake;
  final bool alwaysConfirm; // للعمليات المالية أو الإغلاق الحساس

  ActionGuideItem({
    required this.actionKey,
    required this.title,
    required this.whatItDoes,
    required this.checkBeforeTap,
    required this.commonMistake,
    this.alwaysConfirm = false,
  });

  factory ActionGuideItem.fromMap(String key, Map<dynamic, dynamic> map) {
    return ActionGuideItem(
      actionKey: key,
      title: (map['title'] ?? '').toString(),
      whatItDoes: (map['whatItDoes'] ?? '').toString(),
      checkBeforeTap: (map['checkBeforeTap'] ?? '').toString(),
      commonMistake: (map['commonMistake'] ?? '').toString(),
      alwaysConfirm: (map['alwaysConfirm'] ?? false) == true,
    );
  }
}

class ContextualGuideService {
  static const String _guidesBox = 'work_guides_cache';
  static const String _prefsBox = 'work_guide_prefs';

  static const Set<String> staffRoles = {
    'admin',
    'manager',
    'owner',
    'dispatch_manager',
    'shipping',
    'gov_shipping',
    'splitter',
    'divider',
    'couponer',
    'uploader',
    'sorter',
    'collector',
    'consolidator',
    'driver',
    'courier',
    'cs',
    'support',
    'accountant',
    'accounting',
  };

  bool isStaffRole(String? role, {bool isActive = true}) {
    if (!isActive || role == null) return false;
    final clean = role.trim().toLowerCase();
    if (clean.isEmpty || clean == 'customer') return false;
    return staffRoles.contains(clean);
  }

  Future<void> initAndSyncForRole(String? role, {bool isActive = true}) async {
    if (!isStaffRole(role, isActive: isActive)) return;
    final canonical = DefaultRoleGuides.normalizeRole(role);
    if (canonical == null) return;

    final cacheBox = await Hive.openBox<Map>(_guidesBox);
    await Hive.openBox(_prefsBox);

    // حفظ القاموس المدمج مبدئياً لضمان العمل الفوري أوفلاين
    if (!cacheBox.containsKey(canonical)) {
      final fallback = DefaultRoleGuides.forRole(canonical);
      if (fallback != null) {
        await cacheBox.put(canonical, fallback);
      }
    }

    // مزامنة التحديثات من Firestore (قراءة واحدة فقط عند الدخول)
    try {
      final doc = await FirebaseFirestore.instance
          .collection('work_guides')
          .doc(canonical)
          .get();
      if (doc.exists && doc.data() != null) {
        await cacheBox.put(canonical, doc.data()!);
      }
    } catch (_) {
      // يعمل أوفلاين بالكاش المحلي بدون توقف
    }
  }

  bool get coachModeEnabled {
    if (!Hive.isBoxOpen(_prefsBox)) return true;
    return Hive.box(_prefsBox).get('coach_mode_enabled', defaultValue: true)
        as bool;
  }

  Future<void> setCoachMode(bool enabled) async {
    final box = await Hive.openBox(_prefsBox);
    await box.put('coach_mode_enabled', enabled);
  }

  bool hasSeenAction(String actionKey) {
    if (!Hive.isBoxOpen(_prefsBox)) return false;
    return Hive.box(_prefsBox).get('seen_$actionKey', defaultValue: false)
        as bool;
  }

  Future<void> markActionSeen(String actionKey) async {
    final box = await Hive.openBox(_prefsBox);
    await box.put('seen_$actionKey', true);
  }

  ActionGuideItem? getGuideForAction(
    String? role,
    String actionKey, {
    bool isActive = true,
  }) {
    if (!isStaffRole(role, isActive: isActive)) return null;
    final canonical = DefaultRoleGuides.normalizeRole(role);
    if (canonical == null) return null;

    Map<dynamic, dynamic>? roleDoc;
    if (Hive.isBoxOpen(_guidesBox)) {
      roleDoc = Hive.box<Map>(_guidesBox).get(canonical);
    }
    roleDoc ??= DefaultRoleGuides.forRole(canonical);
    if (roleDoc == null) return null;

    final actions = roleDoc['actions'];
    if (actions is! Map || !actions.containsKey(actionKey)) return null;
    final rawItem = actions[actionKey];
    if (rawItem is! Map) return null;
    return ActionGuideItem.fromMap(actionKey, rawItem);
  }
}
