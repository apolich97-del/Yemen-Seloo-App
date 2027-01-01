import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:get_storage/get_storage.dart';
import 'saved_accounts_service.dart';
import 'package:get/get.dart';
import 'package:google_sign_in/google_sign_in.dart';

import 'customer_accounting_service.dart';
import 'system_limits_service.dart';

DateTime? _parseAuthDate(dynamic v) {
  if (v == null) return null;
  if (v is DateTime) return v;
  if (v is Timestamp) return v.toDate();
  if (v is String) return DateTime.tryParse(v);
  try {
    return (v as dynamic).toDate() as DateTime;
  } catch (_) {
    return null;
  }
}

/// مستخدم التطبيق + دوره + بيانات قاعدة عملاء يمن سيلو.
class AppUser {
  final String uid;
  final String? email;
  final String? phone;
  final String firstName;
  final String lastName;
  final String role; // الدور الأساسي
  final List<String> roles; // أدوار متعددة للموظف عند دمجه بأكثر من مهمة
  final List<String> addressesCount;
  final String customerCode;
  final String city;
  final String district;
  final String addressLine;
  final String preferredCurrency;
  final String staffNotes;
  final String customerTier;
  final double totalPurchasedSar;
  final bool isScannerUnlocked;
  final String delegateBadgeApprovedBy;
  final DateTime? trialStartedAt;
  final int goldenTrialUsesLeft;
  final bool hasPaidOrder;
  final double? deferredCreditLimitSar;
  final String authProvider;
  final bool emailVerified;
  final bool googleLinked;
  final bool phoneVerified;
  final String verifyCode;
  final String region;
  final DateTime? goldenTrialExpiry;
  final bool hasPin;
  final bool biometricEnabled;
  final String? bikeOwnership; // 'own' | 'company' | null (courier/driver)
  final DateTime? lastOrderAt;
  final DateTime? createdAt;

  const AppUser({
    required this.uid,
    this.email,
    this.phone,
    this.firstName = '',
    this.lastName = '',
    this.role = 'customer',
    this.roles = const [],
    this.addressesCount = const [],
    this.customerCode = '',
    this.city = '',
    this.district = '',
    this.addressLine = '',
    this.preferredCurrency = 'south',
    this.staffNotes = '',
    this.customerTier = 'regular',
    this.totalPurchasedSar = 0.0,
    this.isScannerUnlocked = false,
    this.delegateBadgeApprovedBy = '',
    this.trialStartedAt,
    this.goldenTrialUsesLeft = 3,
    this.hasPaidOrder = false,
    this.deferredCreditLimitSar,
    this.authProvider = 'google',
    this.emailVerified = false,
    this.googleLinked = false,
    this.phoneVerified = false,
    this.verifyCode = '',
    this.region = 'north',
    this.goldenTrialExpiry,
    this.hasPin = false,
    this.biometricEnabled = false,
    this.bikeOwnership,
    this.lastOrderAt,
    this.createdAt,
  });

  static String? parseBikeOwnership(dynamic raw) {
    final s = raw?.toString().trim().toLowerCase();
    if (s == 'own' || s == 'company') return s;
    return null;
  }

  String get bikeOwnershipLabelAr => switch (bikeOwnership) {
        'own' => 'دراجة خاصة بالمندوب',
        'company' => 'دراجة تابعة للشركة',
        _ => 'غير محددة',
      };

  Map<String, dynamic> toMap() => <String, dynamic>{
        'uid': uid,
        if (email != null) 'email': email,
        if (phone != null) 'phone': phone,
        'firstName': firstName,
        'lastName': lastName,
        'role': role,
        'roles': roles,
        'customerCode': customerCode,
        'city': city,
        'district': district,
        'addressLine': addressLine,
        'preferredCurrency': preferredCurrency,
        'staffNotes': staffNotes,
        'customerTier': customerTier,
        'totalPurchasedSar': totalPurchasedSar,
        'isScannerUnlocked': isScannerUnlocked,
        'delegateBadgeApprovedBy': delegateBadgeApprovedBy,
        'goldenTrialUsesLeft': goldenTrialUsesLeft,
        'hasPaidOrder': hasPaidOrder,
        if (deferredCreditLimitSar != null)
          'deferredCreditLimitSar': deferredCreditLimitSar,
        'authProvider': authProvider,
        'emailVerified': emailVerified,
        'googleLinked': googleLinked,
        'phoneVerified': phoneVerified,
        'region': region,
        'hasPin': hasPin,
        'biometricEnabled': biometricEnabled,
        if (bikeOwnership != null) 'bikeOwnership': bikeOwnership,
      };

  factory AppUser.fromMap(String uid, Map<String, dynamic> d) => AppUser(
        uid: uid,
        email: d['email']?.toString(),
        phone: d['phone']?.toString(),
        firstName: (d['firstName'] ?? '').toString(),
        lastName: (d['lastName'] ?? '').toString(),
        role: (d['role'] ?? 'customer').toString(),
        roles: ((d['roles'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList(),
        customerCode: (d['customerCode'] ?? '').toString(),
        city: (d['city'] ?? '').toString(),
        district: (d['district'] ?? '').toString(),
        addressLine: (d['addressLine'] ?? '').toString(),
        preferredCurrency: (d['preferredCurrency'] ?? 'south').toString(),
        staffNotes: (d['staffNotes'] ?? '').toString(),
        customerTier: (d['customerTier'] ?? 'regular').toString(),
        totalPurchasedSar: (d['totalPurchasedSar'] as num?)?.toDouble() ?? 0.0,
        isScannerUnlocked: d['isScannerUnlocked'] == true,
        delegateBadgeApprovedBy:
            (d['delegateBadgeApprovedBy'] ?? '').toString(),
        goldenTrialUsesLeft: (d['goldenTrialUsesLeft'] as num?)?.toInt() ?? 0,
        hasPaidOrder: d['hasPaidOrder'] == true,
        deferredCreditLimitSar:
            (d['deferredCreditLimitSar'] as num?)?.toDouble(),
        authProvider: (d['authProvider'] ?? 'google').toString(),
        emailVerified: d['emailVerified'] == true,
        googleLinked: d['googleLinked'] == true,
        phoneVerified: d['phoneVerified'] == true,
        verifyCode: (d['verifyCode'] ?? '').toString(),
        region:
            (d['region'] ?? 'north').toString() == 'south' ? 'south' : 'north',
        hasPin: d['hasPin'] == true,
        biometricEnabled: d['biometricEnabled'] == true,
        bikeOwnership: parseBikeOwnership(d['bikeOwnership']),
      );

  String get displayName =>
      [firstName, lastName].where((e) => e.trim().isNotEmpty).join(' ').trim();

  String get effectiveCode =>
      customerCode.isNotEmpty
          ? customerCode
          : 'YS-C-${uid.substring(0, uid.length >= 4 ? 4 : uid.length).toUpperCase()}';

  String get fullAddressAr =>
      [city, district, addressLine].where((e) => e.trim().isNotEmpty).join(' — ');

  CustomerTier get tier => CustomerTierX.fromKey(customerTier);

  bool get isVipDelegate =>
      customerTier == 'vip_delegate' || isScannerUnlocked;

  double get effectiveCreditLimitSar =>
      deferredCreditLimitSar ?? tier.defaultCreditLimitSar;

  bool get hasCompleteCustomerProfile =>
      firstName.trim().isNotEmpty &&
      (phone ?? '').replaceAll(RegExp(r'\D'), '').length >= 9 &&
      city.trim().isNotEmpty &&
      addressLine.trim().isNotEmpty;

  /// واتساب يحتاج الرقم بصيغة دولية بلا رموز.
  String get whatsappNumber {
    var p = (phone ?? '').replaceAll(RegExp(r'[^0-9+]'), '');
    if (p.startsWith('+')) p = p.substring(1);
    if (p.startsWith('00')) p = p.substring(2);
    return p;
  }

  List<String> get effectiveRoles {
    final out = <String>[];
    if (role.trim().isNotEmpty && role != 'customer') out.add(role.trim());
    for (final r in roles) {
      final t = r.trim();
      if (t.isNotEmpty && t != 'customer' && !out.contains(t)) out.add(t);
    }
    if (out.isEmpty) out.add(role.trim().isEmpty ? 'customer' : role.trim());
    return out;
  }

  bool get isStaff =>
      role != 'customer' || roles.any((r) => r.trim().isNotEmpty && r != 'customer');

  bool get isManager =>
      AuthService.mainManagerEmails.contains((email ?? '').trim().toLowerCase()) ||
      role == 'admin' ||
      role == 'manager' ||
      role == 'owner' ||
      roles.contains('admin') ||
      roles.contains('manager') ||
      roles.contains('owner');

  bool hasRole(String r) => isManager || role == r || effectiveRoles.contains(r);
  bool hasAnyRole(Iterable<String> allowed) => isManager || allowed.any(hasRole);

  static String labelForRole(String r) => switch (r) {
        'admin' => 'مدير النظام',
        'manager' => 'مدير',
        'owner' => 'مالك',
        'cs_manager' => 'مشرف خدمة العملاء',
        'cs' => 'خدمة العملاء',
        'support' => 'دعم العملاء',
        'dispatch_manager' => 'مدير الشحن',
        'splitter' => 'المقسّم',
        'collector' => 'المجمّع',
        'driver' => 'مندوب التوصيل',
        'accountant' => 'محاسب',
        'marketer' => 'مسوّق الكتالوج',
        'couponer' => 'مسؤول الكوبونات',
        'divider' => 'المقسّم',
        'uploader' => 'مسؤول الرفع',
        'shipping' => 'مسؤول الشحن واللوجستيات',
        'sorter' => 'المفرز',
        'consolidator' => 'المجمّع',
        'gov_shipping' => 'مسؤول شحن المحافظات',
        'courier' => 'مندوب التوصيل',
        'accounting' => 'محاسب',
        _ => 'عميل',
      };

  String get roleLabelAr {
    final list = effectiveRoles;
    if (list.length == 1 && list.first == 'customer') return 'عميل';
    return list.map(labelForRole).join(' · ');
  }

  AppUser copyWith({
    String? firstName,
    String? lastName,
    String? phone,
    String? city,
    String? district,
    String? addressLine,
    String? preferredCurrency,
    String? staffNotes,
    String? customerTier,
    double? totalPurchasedSar,
    bool? isScannerUnlocked,
    String? delegateBadgeApprovedBy,
    DateTime? trialStartedAt,
    int? goldenTrialUsesLeft,
    bool? hasPaidOrder,
    double? deferredCreditLimitSar,
    String? authProvider,
    bool? emailVerified,
    bool? googleLinked,
    bool? phoneVerified,
    String? verifyCode,
    String? region,
    DateTime? goldenTrialExpiry,
    bool? hasPin,
    bool? biometricEnabled,
    String? bikeOwnership,
  }) =>
      AppUser(
        uid: uid,
        email: email,
        phone: phone ?? this.phone,
        firstName: firstName ?? this.firstName,
        lastName: lastName ?? this.lastName,
        role: role,
        roles: roles,
        addressesCount: addressesCount,
        customerCode: customerCode,
        city: city ?? this.city,
        district: district ?? this.district,
        addressLine: addressLine ?? this.addressLine,
        preferredCurrency: preferredCurrency ?? this.preferredCurrency,
        staffNotes: staffNotes ?? this.staffNotes,
        customerTier: customerTier ?? this.customerTier,
        totalPurchasedSar: totalPurchasedSar ?? this.totalPurchasedSar,
        isScannerUnlocked: isScannerUnlocked ?? this.isScannerUnlocked,
        delegateBadgeApprovedBy:
            delegateBadgeApprovedBy ?? this.delegateBadgeApprovedBy,
        trialStartedAt: trialStartedAt ?? this.trialStartedAt,
        goldenTrialUsesLeft: goldenTrialUsesLeft ?? this.goldenTrialUsesLeft,
        hasPaidOrder: hasPaidOrder ?? this.hasPaidOrder,
        deferredCreditLimitSar: deferredCreditLimitSar ?? this.deferredCreditLimitSar,
        authProvider: authProvider ?? this.authProvider,
        emailVerified: emailVerified ?? this.emailVerified,
        googleLinked: googleLinked ?? this.googleLinked,
        phoneVerified: phoneVerified ?? this.phoneVerified,
        verifyCode: verifyCode ?? this.verifyCode,
        region: region ?? this.region,
        goldenTrialExpiry: goldenTrialExpiry ?? this.goldenTrialExpiry,
        hasPin: hasPin ?? this.hasPin,
        biometricEnabled: biometricEnabled ?? this.biometricEnabled,
        bikeOwnership: bikeOwnership ?? this.bikeOwnership,
        lastOrderAt: lastOrderAt,
        createdAt: createdAt,
      );
}

class AuthService extends GetxService {
  final _auth = FirebaseAuth.instance;
  final _db = FirebaseFirestore.instance;
  final _fn = FirebaseFunctions.instanceFor(region: 'europe-west1');

  final Rxn<AppUser> user = Rxn<AppUser>();
  final RxBool loading = false.obs;
  final RxString error = ''.obs;

  bool get isSignedIn => _auth.currentUser != null;
  String? get uid => _auth.currentUser?.uid;
  String get role => user.value?.role ?? 'customer';
  List<String> get roles => user.value?.effectiveRoles ?? const ['customer'];
  bool get isStaff => user.value?.isStaff ?? false;
  bool get isPhoneVerified => isStaff || (user.value?.phoneVerified == true);

  /// تسجيل الدخول عبر Custom Token صادر من auth_worker (هاتف+PIN أو بصمة).
  Future<void> signInWithCustomTokenFromWorker(String customToken) async {
    loading.value = true;
    error.value = '';
    try {
      await _auth.signInWithCustomToken(customToken);
      await refreshProfile();
    } on FirebaseAuthException catch (e) {
      error.value = _ar(e.code);
      rethrow;
    } finally {
      loading.value = false;
    }
  }
  bool hasRole(String r) => isMainManager || (user.value?.hasRole(r) ?? false);
  bool hasAnyRole(Iterable<String> allow) =>
      isMainManager || (user.value?.hasAnyRole(allow) ?? false);
  static String labelForRole(String r) => AppUser.labelForRole(r);

  /// حسابات المدير الرئيسي — فقط هذان الحسابان يملكان توزيع الأدوار
  /// وتعديل وحذف الطلبات.
  static const Set<String> mainManagerEmails = <String>{
    'apolich97@gmail.com',
    'abode212k@gmail.com',
  };

  /// المدير الرئيسي فقط (وليس الحسابات المشتركة أو باقي الموظفين).
  bool get isMainManager {
    final email = (user.value?.email ?? _auth.currentUser?.email ?? '')
        .trim()
        .toLowerCase();
    final r = role;
    return mainManagerEmails.contains(email) &&
        (r == 'manager' || r == 'owner');
  }

  /// من يملك تعديل بيانات الطلب وحذفه: المدير الرئيسي والمحاسب.
  bool get isManager => isMainManager || (user.value?.isManager ?? false);
  String get roleLabelAr => user.value?.roleLabelAr ?? 'عميل';
  bool get canEditOrders => isMainManager || hasRole('accounting');

  /// الأدوار القابلة للتوزيع من المدير الرئيسي (11 وظيفة + المالك والمحاسب).
  static const Set<String> staffRoles = <String>{
    'admin',
    'manager',
    'owner',
    'cs_manager',
    'cs',
    'support',
    'dispatch_manager',
    'splitter',
    'collector',
    'driver',
    'accountant',
    'marketer',
    'couponer',
    'divider',
    'uploader',
    'shipping',
    'sorter',
    'consolidator',
    'gov_shipping',
    'courier',
    'accounting',
  };

  /// إضافة موظف أو تحديث دوره (أو أدواره المتعددة) في سجل الفريق.
  Future<void> upsertStaff({
    required String name,
    required String email,
    required String role,
    List<String> extraRoles = const [],
  }) async {
    final key = email.trim().toLowerCase();
    final mergedRoles = <String>[
      role,
      ...extraRoles.where((r) => r.trim().isNotEmpty && r != role && r != 'customer'),
    ];
    await FirebaseFirestore.instance.collection('staff_invites').doc(key).set({
      'name': name.trim(),
      'email': key,
      'role': role,
      'roles': mergedRoles,
      'active': true,
      'updatedAt': FieldValue.serverTimestamp(),
      'addedBy': user.value?.email ?? '',
    }, SetOptions(merge: true));

    final snap = await FirebaseFirestore.instance
        .collection('users')
        .where('email', isEqualTo: key)
        .limit(5)
        .get();
    for (final d in snap.docs) {
      await d.reference.set({'role': role, 'roles': mergedRoles, 'email': key}, SetOptions(merge: true));
    }
    if (snap.docs.isEmpty && email.trim() != key) {
      final snapRaw = await FirebaseFirestore.instance
          .collection('users')
          .where('email', isEqualTo: email.trim())
          .limit(5)
          .get();
      for (final d in snapRaw.docs) {
        await d.reference.set({'role': role, 'roles': mergedRoles, 'email': key}, SetOptions(merge: true));
      }
    }
  }

  /// إزالة الموظف: حذف السجل وإعادة دوره إلى عميل.
  Future<void> removeStaff(String email) async {
    final key = email.trim().toLowerCase();
    if (mainManagerEmails.contains(key)) {
      throw 'لا يمكن إزالة مدير رئيسي';
    }
    final db = FirebaseFirestore.instance;
    await db.collection('staff_invites').doc(key).delete();
    final snap =
        await db.collection('users').where('email', isEqualTo: key).limit(5).get();
    for (final d in snap.docs) {
      await d.reference.set({'role': 'customer', 'roles': <String>[]}, SetOptions(merge: true));
    }
  }

  StreamSubscription? _userDocSub;
  StreamSubscription? _inviteDocSub;
  StreamSubscription? _authStateSub;

  @override
  void onInit() {
    super.onInit();
    _authStateSub = _auth.authStateChanges().listen(_onAuthChanged);
  }

  @override
  void onClose() {
    _authStateSub?.cancel();
    _userDocSub?.cancel();
    _inviteDocSub?.cancel();
    super.onClose();
  }

  Future<void> _onAuthChanged(User? u) async {
    _userDocSub?.cancel();
    _inviteDocSub?.cancel();
    if (u == null) {
      user.value = null;
      return;
    }
    // استرجاع فوري من الكاش لمنع اختفاء الدور أو الاسم أثناء التحميل
    String cachedRole = 'customer';
    List<String> cachedRoles = <String>[];
    String cachedFirst = '';
    String cachedLast = '';
    String cachedPhone = u.phoneNumber ?? '';
    try {
      final raw = GetStorage().read('seloo_customer_profile_${u.uid}');
      if (raw is Map) {
        cachedRole = (raw['role'] ?? 'customer').toString();
        if (raw['roles'] is List) {
          cachedRoles = (raw['roles'] as List).map((e) => e.toString()).toList();
        }
        cachedFirst = (raw['firstName'] ?? '').toString();
        cachedLast = (raw['lastName'] ?? '').toString();
        if ((raw['phone'] ?? '').toString().isNotEmpty) {
          cachedPhone = raw['phone'].toString();
        }
      }
    } catch (_) {}
    final emailLower = (u.email ?? '').trim().toLowerCase();
    if (cachedRole == 'customer' && mainManagerEmails.contains(emailLower)) {
      cachedRole = 'manager';
    }
    user.value = AppUser(
      uid: u.uid,
      email: u.email,
      phone: cachedPhone,
      firstName: cachedFirst,
      lastName: cachedLast,
      role: cachedRole,
      roles: cachedRoles,
    );
    _userDocSub = _db.collection('users').doc(u.uid).snapshots().listen(
      (_) => refreshProfile(),
      onError: (_) {},
    );
    if (emailLower.isNotEmpty) {
      _inviteDocSub = _db.collection('staff_invites').doc(emailLower).snapshots().listen(
        (_) => refreshProfile(),
        onError: (_) {},
      );
    }
    await refreshProfile();
  }

  Future<void> refreshProfile() async {
    final u = _auth.currentUser;
    if (u == null) return;
    try {
      final snap = await _db.collection('users').doc(u.uid).get();
      final d = snap.data() ?? <String, dynamic>{};
      // الدور الرسمي يأتي من claims (لا يمكن للعميل تعديله بنفسه).
      String role = 'customer';
      List<String> resolvedRoles = <String>[];
      String? claimRole;
      List<String> claimRoles = <String>[];
      try {
        final token = await u.getIdTokenResult(false);
        final rawClaim = token.claims?['role'];
        if (rawClaim is String && rawClaim.isNotEmpty) claimRole = rawClaim;
        final rawClaimsList = token.claims?['roles'];
        if (rawClaimsList is List) {
          claimRoles = rawClaimsList.map((e) => e.toString()).where((e) => staffRoles.contains(e)).toList();
        }
      } catch (_) {}

      final email = (u.email ?? '').toLowerCase().trim();
      final docRole = (d['role'] as String?) ?? '';
      final docRoles = d['roles'] is List
          ? (d['roles'] as List).map((e) => e.toString()).where((e) => staffRoles.contains(e)).toList()
          : <String>[];

      if (claimRole != null && claimRole.isNotEmpty) {
        role = claimRole;
        resolvedRoles = claimRoles;
      } else if (docRole.isNotEmpty && docRole != 'customer') {
        role = docRole;
        resolvedRoles = docRoles;
      }

      if (mainManagerEmails.contains(email)) {
        role = 'manager';
        resolvedRoles = ['manager'];
        if (docRole != 'manager') {
          try {
            await FirebaseFirestore.instance
                .collection('users')
                .doc(u.uid)
                .set({'role': 'manager', 'roles': ['manager'], 'email': email}, SetOptions(merge: true));
          } catch (_) {}
        }
      } else if (email.isNotEmpty) {
        try {
          final inv = await FirebaseFirestore.instance
              .collection('staff_invites')
              .doc(email)
              .get();
          if (inv.exists && inv.data() != null) {
            final invData = inv.data()!;
            final invActive = (invData['active'] ?? true) == true;
            final invRole = (invData['role'] ?? '').toString();
            final invRolesList = invData['roles'] is List
                ? (invData['roles'] as List).map((e) => e.toString()).where((e) => staffRoles.contains(e)).toList()
                : <String>[];
            if (invActive && staffRoles.contains(invRole)) {
              role = invRole;
              resolvedRoles = <String>{invRole, ...invRolesList}.toList();
              if (docRole != invRole || docRoles.join(',') != resolvedRoles.join(',')) {
                try {
                  await FirebaseFirestore.instance
                      .collection('users')
                      .doc(u.uid)
                      .set({'role': invRole, 'roles': resolvedRoles, 'email': email}, SetOptions(merge: true));
                } catch (_) {}
              }
            } else {
              role = 'customer';
              resolvedRoles = <String>[];
            }
          }
        } catch (_) {}
      }
      if (role != 'customer' && !resolvedRoles.contains(role)) {
        resolvedRoles = [role, ...resolvedRoles];
      }
      // قراءة النسخة المحلية المخزنة لهذا الحساب (لكل Google UID سجل مستقل)
      Map<String, dynamic> cached = <String, dynamic>{};
      try {
        final rawCache = GetStorage().read('seloo_customer_profile_${u.uid}');
        if (rawCache is Map) {
          cached = Map<String, dynamic>.from(rawCache);
        }
      } catch (_) {}

      String fName = ((d['firstName'] as String?) ?? '').trim();
      String lName = ((d['lastName'] as String?) ?? '').trim();
      String rawPhone = ((d['phone'] as String?) ?? '').trim();
      String city = ((d['city'] as String?) ?? '').trim();
      String district = ((d['district'] as String?) ?? '').trim();
      String addrLine = ((d['addressLine'] as String?) ?? '').trim();

      if (fName.isEmpty) fName = ((cached['firstName'] as String?) ?? '').trim();
      if (lName.isEmpty) lName = ((cached['lastName'] as String?) ?? '').trim();
      if (rawPhone.isEmpty) rawPhone = ((cached['phone'] as String?) ?? '').trim();
      if (city.isEmpty) city = ((cached['city'] as String?) ?? '').trim();
      if (district.isEmpty) district = ((cached['district'] as String?) ?? '').trim();
      if (addrLine.isEmpty) addrLine = ((cached['addressLine'] as String?) ?? '').trim();

      // احتياط: إن كان العنوان محفوظاً في addresses دون الحقول الجذرية
      if (city.isEmpty || addrLine.isEmpty) {
        try {
          final aSnap = await _db
              .collection('users')
              .doc(u.uid)
              .collection('addresses')
              .limit(1)
              .get();
          if (aSnap.docs.isNotEmpty) {
            final ad = aSnap.docs.first.data();
            if (city.isEmpty) city = ((ad['city'] as String?) ?? '').trim();
            if (district.isEmpty) district = ((ad['district'] as String?) ?? '').trim();
            if (addrLine.isEmpty) addrLine = ((ad['line'] as String?) ?? '').trim();
            if (rawPhone.isEmpty) rawPhone = ((ad['phone'] as String?) ?? '').trim();
            if (fName.isEmpty) {
              final rName = ((ad['receiverName'] as String?) ?? '').trim();
              if (rName.isNotEmpty) {
                final parts = rName.split(RegExp(r'\s+'));
                fName = parts.first;
                if (lName.isEmpty && parts.length > 1) {
                  lName = parts.sublist(1).join(' ');
                }
              }
            }
          }
        } catch (_) {}
      }

      final resolvedPhone = rawPhone.isNotEmpty ? rawPhone : (u.phoneNumber ?? '');
      final rawCode = ((d['customerCode'] as String?) ?? '').trim();
      final resolvedCode = rawCode.isNotEmpty
          ? rawCode
          : ((cached['customerCode'] as String?)?.isNotEmpty == true
              ? cached['customerCode'] as String
              : 'YS-C-${u.uid.substring(0, u.uid.length >= 4 ? 4 : u.uid.length).toUpperCase()}');

      final profile = AppUser(
        uid: u.uid,
        email: u.email ?? (d['email'] as String?),
        phone: resolvedPhone,
        firstName: fName,
        lastName: lName,
        role: role,
        roles: resolvedRoles,
        customerCode: resolvedCode,
        city: city,
        district: district,
        addressLine: addrLine,
        preferredCurrency: (d['preferredCurrency'] ?? 'south') as String,
        staffNotes: (d['staffNotes'] ?? '') as String,
        customerTier: (d['customerTier'] ?? 'regular') as String,
        totalPurchasedSar:
            (d['totalPurchasedSar'] as num?)?.toDouble() ?? 0.0,
        isScannerUnlocked: (d['isScannerUnlocked'] as bool?) ?? false,
        delegateBadgeApprovedBy:
            (d['delegateBadgeApprovedBy'] ?? '').toString(),
        trialStartedAt: _parseAuthDate(d['trialStartedAt']),
        goldenTrialUsesLeft:
            (d['goldenTrialUsesLeft'] as num?)?.toInt() ?? 0,
        hasPaidOrder: d['hasPaidOrder'] == true,
        deferredCreditLimitSar:
            (d['deferredCreditLimitSar'] as num?)?.toDouble(),
        authProvider: (d['authProvider'] ?? 'google').toString(),
        emailVerified: d['emailVerified'] == true || u.emailVerified,
        googleLinked: d['googleLinked'] == true,
        phoneVerified: d['phoneVerified'] == true,
        verifyCode: (d['verifyCode'] ?? '').toString(),
        region: (d['region'] ?? 'north').toString() == 'south' ? 'south' : 'north',
        goldenTrialExpiry: _parseAuthDate(d['goldenTrialExpiry']),
        hasPin: d['hasPin'] == true,
        biometricEnabled: d['biometricEnabled'] == true,
        bikeOwnership: AppUser.parseBikeOwnership(d['bikeOwnership']),
        lastOrderAt: _parseAuthDate(d['lastOrderAt']),
        createdAt: _parseAuthDate(d['createdAt']),
      );
      user.value = profile;
      try {
        GetStorage().write('seloo_customer_profile_${u.uid}', {
          'firstName': fName,
          'lastName': lName,
          'phone': resolvedPhone,
          'city': city,
          'district': district,
          'addressLine': addrLine,
          'customerCode': resolvedCode,
          'role': role,
          'roles': resolvedRoles,
        });
      } catch (_) {}
      final normPhone = _normalizePhone(resolvedPhone);
      if (normPhone.length >= 9) {
        if ((d['phoneNormalized'] ?? '') != normPhone) {
          try {
            await _db.collection('users').doc(u.uid).set(
              {'phoneNormalized': normPhone},
              SetOptions(merge: true),
            );
          } catch (_) {}
        }
        unawaited(_claimExternalOrders(u.uid, resolvedPhone, profile.email ?? ''));
      }
      if (Get.isRegistered<SavedAccountsService>()) {
        Get.find<SavedAccountsService>().record(
          uid: u.uid,
          email: profile.email ?? '',
          name: profile.displayName.isNotEmpty ? profile.displayName : (u.displayName ?? ''),
          phone: resolvedPhone,
          role: role,
        );
      }
    } catch (e) {
      debugPrint('refreshProfile: $e');
    }
  }

  Map<String, dynamic> _newCustomerDefaults() {
    final int maxTrialUses =
        SystemLimitsService.loadCachedSync().goldenTrialMaxUses.clamp(1, 3);
    return <String, dynamic>{
      'role': 'customer',
      'isActive': true,
      'customerTier': 'regular',
      'totalPurchasedSar': 0.0,
      'isScannerUnlocked': false,
      'delegateBadgeApprovedBy': '',
      'trialStartedAt': FieldValue.serverTimestamp(),
      'goldenTrialUsesLeft': maxTrialUses,
      'hasPaidOrder': false,
    };
  }

  Future<void> _ensureNewCustomerDefaultsIfMissing() async {
    final u = _auth.currentUser;
    if (u == null) return;
    try {
      final ref = _db.collection('users').doc(u.uid);
      final snap = await ref.get();
      if (!snap.exists) {
        await ref.set({
          ..._newCustomerDefaults(),
          if ((u.phoneNumber ?? '').isNotEmpty) 'phone': u.phoneNumber,
          if ((u.email ?? '').isNotEmpty)
            'email': u.email!.trim().toLowerCase(),
          'customerCode': _codeFor(u.uid),
          'createdAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        }, SetOptions(merge: true));
      }
    } catch (_) {}
  }

  String _codeFor(String uid) =>
      'YS-C-${uid.substring(0, uid.length >= 4 ? 4 : uid.length).toUpperCase()}';

  static String _normalizePhone(String raw) {
    var d = raw.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('00967')) d = d.substring(5);
    if (d.startsWith('967') && d.length >= 12) d = d.substring(3);
    if (d.startsWith('0') && d.length >= 10 && d.substring(1).startsWith('7')) {
      d = d.substring(1);
    }
    return d;
  }

  Future<void> _claimExternalOrders(String uid, String rawPhone, String email) async {
    final norm = _normalizePhone(rawPhone);
    if (norm.length < 9) return;
    try {
      final snap = await _db
          .collection('orders')
          .where('isExternalOrder', isEqualTo: true)
          .where('customerPhoneNormalized', isEqualTo: norm)
          .limit(20)
          .get();
      for (final doc in snap.docs) {
        final currentOwner = (doc.data()['userId'] ?? '').toString();
        if (!currentOwner.startsWith('external_')) continue;
        await doc.reference.update({
          'userId': uid,
          'customerEmail': email.trim().toLowerCase(),
          'claimedAt': FieldValue.serverTimestamp(),
          'updatedAt': FieldValue.serverTimestamp(),
        });
      }
    } catch (_) {}
  }

  Future<void> saveProfile({
    required String firstName,
    required String lastName,
    String? phone,
    String? city,
    String? district,
    String? addressLine,
    String? preferredCurrency,
  }) async {
    final u = _auth.currentUser;
    if (u == null) throw 'غير مسجل الدخول';
    final docRef = _db.collection('users').doc(u.uid);
    final existingSnap = await docRef.get();
    final payload = <String, dynamic>{
      if (!existingSnap.exists) ..._newCustomerDefaults(),
      'firstName': firstName.trim(),
      'lastName': lastName.trim(),
      'phone': (phone ?? '').trim(),
      if (_normalizePhone(phone ?? '').length >= 9)
        'phoneNormalized': _normalizePhone(phone ?? ''),
      'customerCode': user.value?.customerCode.isNotEmpty == true
          ? user.value!.customerCode
          : _codeFor(u.uid),
      'updatedAt': FieldValue.serverTimestamp(),
    };
    if (city != null) payload['city'] = city.trim();
    if (district != null) payload['district'] = district.trim();
    if (addressLine != null) payload['addressLine'] = addressLine.trim();
    if (preferredCurrency != null) {
      payload['preferredCurrency'] = preferredCurrency.trim();
    }
    await docRef.set(payload, SetOptions(merge: true));
    await refreshProfile();
  }

  /// مزامنة بيانات التسجيل الإلزامية في قاعدة عملاء يمن سيلو + إنشاء عنوان افتراضي عند عدم وجود عنوان.
  Future<void> syncCustomerRegistration({
    required String firstName,
    required String lastName,
    required String phone,
    required String city,
    required String district,
    required String addressLine,
  }) async {
    final u = _auth.currentUser;
    if (u == null) return;
    final cleanFirst = firstName.trim();
    final cleanLast = lastName.trim();
    final cleanPhone = phone.trim();
    final cleanCity = city.trim();
    final cleanDistrict = district.trim();
    final cleanLine = addressLine.trim();

    final ref = _db.collection('users').doc(u.uid);
    final existing = await ref.get();
    final data = existing.data() ?? <String, dynamic>{};

    final resolvedCode = ((data['customerCode'] as String?) ?? '').isNotEmpty
        ? data['customerCode']
        : _codeFor(u.uid);

    await ref.set({
      if (!existing.exists) ..._newCustomerDefaults(),
      'firstName': cleanFirst,
      'lastName': cleanLast,
      'phone': cleanPhone,
      if (_normalizePhone(cleanPhone).length >= 9)
        'phoneNormalized': _normalizePhone(cleanPhone),
      'city': cleanCity,
      'district': cleanDistrict,
      'addressLine': cleanLine,
      'email': (u.email ?? (data['email'] ?? '')).toString().trim().toLowerCase(),
      'customerCode': resolvedCode,
      if (!existing.exists || data['createdAt'] == null)
        'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));

    try {
      GetStorage().write('seloo_customer_profile_${u.uid}', {
        'firstName': cleanFirst,
        'lastName': cleanLast,
        'phone': cleanPhone,
        'city': cleanCity,
        'district': cleanDistrict,
        'addressLine': cleanLine,
        'customerCode': resolvedCode,
        'role': user.value?.role ?? (data['role'] as String?) ?? 'customer',
      });
    } catch (_) {}
    // إنشاء عنوان افتراضي للعميل إن لم يكن لديه عنوان محفوظ
    try {
      final addrCol = ref.collection('addresses');
      final addrSnap = await addrCol.limit(1).get();
      if (addrSnap.docs.isEmpty && cleanCity.isNotEmpty) {
        final fullName = '$cleanFirst $cleanLast'.trim();
        await addrCol.add({
          'label': 'المنزل',
          'city': cleanCity,
          'district': cleanDistrict,
          'line': cleanLine,
          'phone': cleanPhone,
          'receiverName': fullName.isEmpty ? 'العميل' : fullName,
          'isDefault': true,
          'createdAt': FieldValue.serverTimestamp(),
        });
      }
    } catch (_) {}

    await refreshProfile();
  }

  /// تحديث فئة العميل والحد الائتماني الآجل (من لوحة العملاء للإدارة).
  Future<void> updateCustomerCreditSettings({
    required String targetUid,
    required CustomerTier tier,
    required double creditLimitSar,
  }) async {
    await _db.collection('users').doc(targetUid).set({
      'customerTier': tier.key,
      'deferredCreditLimitSar': creditLimitSar < 0 ? 0.0 : creditLimitSar,
      'notesUpdatedAt': FieldValue.serverTimestamp(),
      'notesUpdatedBy': user.value?.displayName.isNotEmpty == true
          ? user.value!.displayName
          : (user.value?.email ?? 'staff'),
    }, SetOptions(merge: true));
  }

  Future<void> updateCustomerStaffNotes({
    required String targetUid,
    required String notes,
  }) async {
    await _db.collection('users').doc(targetUid).set({
      'staffNotes': notes.trim(),
      'notesUpdatedAt': FieldValue.serverTimestamp(),
      'notesUpdatedBy': user.value?.displayName.isNotEmpty == true
          ? user.value!.displayName
          : (user.value?.email ?? 'staff'),
    }, SetOptions(merge: true));
  }

  /// تبديل الحساب المسجل بجوجل: يفتح منتقي حسابات جوجل مباشرة مع حفظ بيانات كل حساب.
  Future<void> switchGoogleAccount() async {
    try {
      await GoogleSignIn().signOut();
    } catch (_) {}
    await signInWithGoogle();
  }

  Future<void> signInWithGoogle() async {
    loading.value = true;
    error.value = '';
    try {
      final g = GoogleSignIn(scopes: const ['email', 'profile']);
      final account = await g.signIn();
      if (account == null) return;
      final auth = await account.authentication;
      final cred = GoogleAuthProvider.credential(
        accessToken: auth.accessToken,
        idToken: auth.idToken,
      );
      await _auth.signInWithCredential(cred);
      final User fbUser = _auth.currentUser!;
      final uRef = _db.collection('users').doc(fbUser.uid);
      final uSnap = await uRef.get();
      final Map<String, dynamic> existing = uSnap.data() ?? <String, dynamic>{};
      final String display = (account.displayName ?? fbUser.displayName ?? '').trim();
      final List<String> parts = display.isEmpty ? <String>[] : display.split(RegExp(r'\s+'));
      final String first = parts.isNotEmpty ? parts.first : '';
      final String last = parts.length > 1 ? parts.sublist(1).join(' ') : '';
      await uRef.set({
        if (!uSnap.exists) ..._newCustomerDefaults(),
        if (!uSnap.exists) 'phoneVerified': false,
        if (first.isNotEmpty && ((existing['firstName'] ?? '').toString().trim().isEmpty))
          'firstName': first,
        if (last.isNotEmpty && ((existing['lastName'] ?? '').toString().trim().isEmpty))
          'lastName': last,
        if (display.isNotEmpty && ((existing['fullName'] ?? '').toString().trim().isEmpty))
          'fullName': display,
        if ((account.photoUrl ?? fbUser.photoURL ?? '').isNotEmpty)
          'photoUrl': account.photoUrl ?? fbUser.photoURL,
        'authProvider': 'google',
        'emailVerified': true,
        'googleLinked': true,
        'email': account.email.trim().toLowerCase(),
        'updatedAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      await refreshProfile();
    } on FirebaseAuthException catch (e) {
      error.value = _ar(e.code);
    } catch (e) {
      error.value = 'تعذر تسجيل الدخول بجوجل';
    } finally {
      loading.value = false;
    }
  }

  /// 1) إرسال رمز عبر Firebase Phone Auth (رسالة SMS من جوجل).
  Future<String?> sendSmsOtp(String e164Phone) async {
    loading.value = true;
    error.value = '';
    try {
      final completer = Completer<String?>();
      await _auth.verifyPhoneNumber(
        phoneNumber: e164Phone,
        timeout: const Duration(seconds: 60),
        verificationCompleted: (c) async => await _auth.signInWithCredential(c),
        verificationFailed: (e) {
          error.value = _ar(e.code);
          if (!completer.isCompleted) completer.completeError(e);
        },
        codeSent: (verificationId, _) {
          if (!completer.isCompleted) completer.complete(verificationId);
        },
        codeAutoRetrievalTimeout: (_) {},
      );
      return await completer.future;
    } catch (_) {
      return null;
    } finally {
      loading.value = false;
    }
  }

  Future<bool> confirmSmsOtp(String verificationId, String code) async {
    loading.value = true;
    try {
      await _auth.signInWithCredential(
        PhoneAuthProvider.credential(verificationId: verificationId, smsCode: code),
      );
      await _ensureNewCustomerDefaultsIfMissing();
      await refreshProfile();
      return true;
    } on FirebaseAuthException catch (e) {
      error.value = 'رمز غير صحيح (${_ar(e.code)})';
      return false;
    } finally {
      loading.value = false;
    }
  }

  /// 2) واتساب OTP — Firebase لا يرسل واتساب.
  /// السيرفر يرسل الرمز عبر مزود (Twilio/Meta) ثم يُصدر customToken.
  /// هكذا لا نحتاج كلمة سر في التطبيق.
  Future<bool> requestWhatsAppOtp(String e164Phone) async {
    loading.value = true;
    error.value = '';
    try {
      final res = await _fn.httpsCallable('whatsappOtpRequest').call({'phone': e164Phone});
      return (res.data['sent'] as bool?) ?? false;
    } on FirebaseFunctionsException catch (e) {
      error.value = e.message ?? 'تعذر إرسال رمز واتساب';
      return false;
    } finally {
      loading.value = false;
    }
  }

  Future<bool> confirmWhatsAppOtp(String e164Phone, String code) async {
    loading.value = true;
    error.value = '';
    try {
      final res = await _fn
          .httpsCallable('whatsappOtpVerify')
          .call({'phone': e164Phone, 'code': code});
      final token = res.data['customToken'] as String?;
      if (token == null || token.isEmpty) {
        error.value = 'تعذر إنشاء جلسة الدخول';
        return false;
      }
      await _auth.signInWithCustomToken(token);
      final uRef = _db.collection('users').doc(_auth.currentUser!.uid);
      final uSnap = await uRef.get();
      await uRef.set({
        if (!uSnap.exists) ..._newCustomerDefaults(),
        'phone': e164Phone,
        if (!uSnap.exists) 'createdAt': FieldValue.serverTimestamp(),
      }, SetOptions(merge: true));
      await refreshProfile();
      return true;
    } on FirebaseFunctionsException catch (e) {
      error.value = e.message ?? 'رمز غير صحيح';
      return false;
    } finally {
      loading.value = false;
    }
  }

  Future<void> signOut() async {
    try {
      await GoogleSignIn().signOut();
    } catch (_) {}
    await _auth.signOut();
    user.value = null;
  }

  String _ar(String code) => switch (code) {
        'invalid-phone-number' => 'رقم الهاتف غير صحيح',
        'too-many-requests' => 'محاولات كثيرة، حاول لاحقاً',
        'invalid-verification-code' => 'الرمز غير صحيح',
        'quota-exceeded' => 'تم تجاوز الحد المسموح للإرسال',
        'network-request-failed' => 'تحقق من الاتصال بالإنترنت',
        _ => 'تعذر إكمال العملية',
      };
}
