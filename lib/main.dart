import 'dart:async';
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:receive_sharing_intent/receive_sharing_intent.dart';

import 'core/config/seloo_config.dart';
import 'core/controllers/checkout_controller.dart';
import 'core/routes/app_routes.dart';
import 'core/l10n/app_translations.dart';
import 'core/services/audit_service.dart';
import 'core/services/notification_service.dart';
import 'core/services/saved_accounts_service.dart';
import 'core/services/settings_service.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/theme_controller.dart';
import 'features/cart/application/cart_counter.dart';
import 'features/cart/data/seloo_cart_link.dart';
import 'features/cart/data/seloo_cart_service.dart';
import 'features/shein/domain/shein_draft.dart';
import 'features/cart/presentation/cart_screen.dart';
import 'features/checkout/presentation/checkout_screen.dart';
import 'features/home/presentation/main_shell.dart';
import 'features/home/presentation/main_tab_controller.dart'; // ⭐ المسار الصحيح
import 'features/shein/application/saudi_shared_cart_webview_helper.dart';
import 'features/shein/data/shein_link_resolver.dart';
import 'features/shein/presentation/shein_web_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // ⭐ أي خطأ في البناء يظهر كنص على الشاشة بدل شاشة رمادية فارغة
  ErrorWidget.builder = (FlutterErrorDetails details) =>
      _ErrorScreen('خطأ في الواجهة', details.exceptionAsString());

  // 1) تهيئة التخزين المحلي
  await GetStorage.init();
  debugPrint('[Seloo] GetStorage OK ✓');
  await Hive.initFlutter();
  debugPrint('[Seloo] Hive OK ✓');

  // 2) Firebase أولاً وبانتظار: كل الخدمات (Auth/Firestore/Functions) تُنشأ
  //    بعد التهيئة، وإلا انهار التطبيق بشاشة رمادية.
  final String? firebaseError = await _initFirebase();
  if (firebaseError != null) {
    debugPrint('[Seloo] Firebase FAILED → شاشة خطأ');
    runApp(_ErrorScreen('تعذر تشغيل Firebase', firebaseError));
    return;
  }

  // 2.5) سجّل SettingsService و ThemeController قبل CartCounter
  Get.put<SavedAccountsService>(SavedAccountsService(), permanent: true);
  Get.put<SettingsService>(SettingsService(), permanent: true);
  Get.put<NotificationService>(NotificationService(), permanent: true);
  Get.put<AuditService>(AuditService(), permanent: true);
  Get.put<ThemeController>(ThemeController(), permanent: true);

  // 3) سجّل CartCounter قبل أي شاشة
  Get.put<CartCounter>(CartCounter(), permanent: true);
  debugPrint('[Seloo] CartCounter registered ✓');

  // ⭐ 3.1) سجّل MainTabController (للتحكم في التبويب من WebView)
  Get.put<MainTabController>(MainTabController(), permanent: true);
  debugPrint('[Seloo] MainTabController registered ✓');

  // 4) استقبال روابط المشاركة من شي إن (مشاركة ← يمن سيلو)
  _listenForSharedLinks();
  _listenForDeepLinks();

  // 5) افتح التطبيق
  runApp(const SelooApp());
}

// ═══ استقبال رابط السلة المشترك من شي إن عبر "مشاركة" ═══

void _listenForSharedLinks() {
  try {
    ReceiveSharingIntent.instance.getInitialMedia().then((List<SharedMediaFile> items) {
      _handleShared(items);
      ReceiveSharingIntent.instance.reset();
    }).catchError((Object e) {
      debugPrint('[Seloo] share initial error: $e');
    });

    ReceiveSharingIntent.instance.getMediaStream().listen(
      _handleShared,
      onError: (Object e) => debugPrint('[Seloo] share stream error: $e'),
    );
  } catch (e) {
    debugPrint('[Seloo] share init failed: $e');
  }
}

/// يستخرج رابط سلة شي إن من نص المشاركة:
/// 1) رابط https مباشر.
/// 2) رابط sheinlink://applink/share_receiver/?data=<JSON> (مشاركة تطبيق شي إن).
String _extractSheinUrl(String text) {
  final RegExpMatch? direct = RegExp(r'https?://[^\s]+').firstMatch(text);
  if (direct != null && direct.group(0)!.toLowerCase().contains('shein')) {
    return direct.group(0)!;
  }

  if (!text.toLowerCase().contains('sheinlink') && !text.contains('group_id')) {
    return '';
  }

  final RegExpMatch? dataMatch = RegExp(r'data=([^&\s]+)').firstMatch(text);
  if (dataMatch != null) {
    try {
      final String decoded = Uri.decodeComponent(dataMatch.group(1)!);
      final Object? parsed = jsonDecode(decoded);
      if (parsed is Map) {
        final Object? gid = parsed['group_id'] ?? parsed['groupId'];
        final Object? shc = parsed['shc'];
        if (gid != null) {
          return SheinLinkResolver.landingUrl('$gid', shc: shc?.toString());
        }
      }
    } catch (e) {
      debugPrint('[Seloo] sheinlink parse failed: $e');
    }
  }

  final RegExpMatch? gidMatch =
      RegExp(r'group_?id[^0-9]{0,3}(\d{5,})', caseSensitive: false).firstMatch(text);
  if (gidMatch != null) {
    return SheinLinkResolver.landingUrl(gidMatch.group(1)!);
  }

  return '';
}

// ═══ روابط شي إن القادمة من أندرويد (فتح بواسطة يمن سيلو) ═══
const MethodChannel _deeplinkChannel = MethodChannel('seloo/deeplink');

void _listenForDeepLinks() {
  _deeplinkChannel.setMethodCallHandler((MethodCall call) async {
    if (call.method == 'onLink') {
      final Object? arg = call.arguments;
      if (arg is String && arg.isNotEmpty) _openLink(arg);
    }
  });

  _deeplinkChannel.invokeMethod<String>('getInitialLink').then((String? raw) {
    if (raw != null && raw.isNotEmpty) _openLink(raw);
  }).catchError((Object e) {
    debugPrint('[Seloo] initial link error: $e');
  });
}

void _openLink(String raw) {
  if (raw.isEmpty) return;
  final String lower = raw.toLowerCase();

  // رابط سلة يمن سيلو الكاملة (مباشر أو عبر seloo-cart.vercel.app أو مختصر)
  if (raw.startsWith('yemenseloo://') ||
      lower.contains('seloo-cart.vercel.app') ||
      lower.contains('tinyurl.com/') ||
      lower.contains('is.gd/') ||
      raw.contains('#d=') ||
      raw.contains('?d=')) {
    _importCartFromLink(raw);
    return;
  }

  final bool isSharedCart = SaudiSharedCartWebViewHelper.isSheinSharedCartLink(raw);
  if (!lower.contains('shein') && !isSharedCart) return;

  debugPrint('[Seloo] link: $raw');
  WidgetsBinding.instance.addPostFrameCallback((_) async {
    await Future<void>.delayed(const Duration(milliseconds: 400));
    try {
      Get.toNamed('/shein', arguments: <String, dynamic>{
        'shareCartUrl': raw,
        'autoSaudiLiveCart': isSharedCart,
      });
    } catch (e) {
      debugPrint('[Seloo] link navigate failed: $e');
    }
  });
}

/// يستورد سلة يمن سيلو كاملة من رابط
Future<void> _importCartFromLink(String raw) async {
  final String resolved = await SelooCartLink.resolveUrl(raw);
  final List<SheinDraft> drafts = SelooCartLink.draftsFromLink(resolved);
  if (drafts.isEmpty) {
    Get.snackbar('رابط غير صالح', 'لم أجد منتجات في هذا الرابط',
        snackPosition: SnackPosition.BOTTOM);
    return;
  }

  final SelooCartService service = SelooCartService();
  int added = 0;
  for (final SheinDraft draft in drafts) {
    try {
      final BridgeResult result = await service.addToCart(draft);
      if (result.status == 'ok') added++;
    } catch (e) {
      debugPrint('[Seloo] cart link item failed: $e');
    }
  }

  try {
    await Get.find<CartCounter>().onItemAdded();
  } catch (_) {}

  Get.snackbar(
    added > 0 ? '✓ تم فتح السلة' : 'لم تُضف منتجات',
    added > 0 ? 'أُضيف $added منتج إلى سلة يمن سيلو' : 'المنتجات موجودة مسبقاً',
    snackPosition: SnackPosition.BOTTOM,
    duration: const Duration(seconds: 4),
  );

  try {
    Get.toNamed('/cartScreen');
  } catch (_) {}
}

void _handleShared(List<SharedMediaFile> items) {
  for (final SharedMediaFile item in items) {
    if (item.type == SharedMediaType.image) {
      // صورة مشاركة → البحث بالصورة داخل شي إن
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        await Future<void>.delayed(const Duration(milliseconds: 400));
        try {
          Get.toNamed('/shein', arguments: <String, dynamic>{'imageSearch': true});
          Get.snackbar(
            '🔍 البحث بالصورة',
            'اضغط أيقونة البحث بالصورة داخل شي إن ثم اختر الصورة',
            snackPosition: SnackPosition.BOTTOM,
            duration: const Duration(seconds: 6),
          );
        } catch (e) {
          debugPrint('[Seloo] image share failed: $e');
        }
      });
      continue;
    }

    final String url = _extractSheinUrl(item.path);
    if (url.isEmpty) continue;

    debugPrint('[Seloo] shared shein link: $url');
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await Future<void>.delayed(const Duration(milliseconds: 600));
      try {
        Get.toNamed('/shein', arguments: <String, dynamic>{'shareCartUrl': url});
      } catch (e) {
        debugPrint('[Seloo] share navigate failed: $e');
      }
    });
    break;
  }
}

Future<String?> _initFirebase() async {
  try {
    await Firebase.initializeApp().timeout(const Duration(seconds: 20));
    try {
      FirebaseFirestore.instance.settings = const Settings(
        persistenceEnabled: true,
        cacheSizeBytes: Settings.CACHE_SIZE_UNLIMITED,
      );
    } catch (_) {}
    debugPrint('[Seloo] Firebase OK ✓');
    return null;
  } catch (e) {
    debugPrint('[Seloo] Firebase FAILED: $e');
    return '$e';
  }
}

/// شاشة خطأ واضحة (بدل الشاشة الرمادية) — تُظهر الرسالة ليصلحها المطوّر.
class _ErrorScreen extends StatelessWidget {
  const _ErrorScreen(this.title, this.message);

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      home: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          backgroundColor: const Color(0xFF111827),
          body: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    title,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'أرسل صورة هذه الشاشة للمطوّر:',
                    style: TextStyle(color: Colors.white70, fontSize: 13),
                  ),
                  const SizedBox(height: 10),
                  SelectableText(
                    message,
                    style: const TextStyle(
                      color: Color(0xFFFCA5A5),
                      fontSize: 11.5,
                      height: 1.6,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class SelooApp extends StatelessWidget {
  const SelooApp({super.key});

  @override
  Widget build(BuildContext context) {
    Widget buildApp(ThemeMode mode, Locale loc) => GetMaterialApp(
      title: SelooConfig.appName,
      debugShowCheckedModeBanner: false,
      localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      supportedLocales: const <Locale>[
        Locale('ar'),
        Locale('en'),
      ],
      translations: AppTranslations(),
      locale: loc,
      fallbackLocale: const Locale('en'),
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: mode,
      initialRoute: '/main',
      initialBinding: InitialBinding(),
      getPages: <GetPage<dynamic>>[
        GetPage(name: '/main', page: () => const MainShell()),
        GetPage(name: '/shein', page: () => const SheinWebScreen()),
        GetPage(name: '/cartScreen', page: () => const CartScreen()),
        // اسمان لنفس الشاشة: زر السلة القديم يستخدم '/checkoutScreen'،
        // والمسار الجديد '/checkout'.
        GetPage(
          name: '/checkoutScreen',
          page: () => const CheckoutScreen(),
          binding: BindingsBuilder(
            () => Get.lazyPut<CheckoutController>(() => CheckoutController()),
          ),
        ),
        ...AppPages.pages,
      ],
    );
    if (Get.isRegistered<ThemeController>()) {
      final tc = Get.find<ThemeController>();
      return Obx(() {
        final lang = Get.isRegistered<SettingsService>()
            ? Get.find<SettingsService>().languageCode.value
            : 'ar';
        return buildApp(tc.mode, Locale(lang));
      });
    }
    return buildApp(ThemeMode.light, const Locale('ar'));
  }
}
