import 'dart:async';
import 'dart:convert';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/config/seloo_config.dart';
import '../../../core/services/connectivity_service.dart';
import '../../shein/application/saudi_shared_cart_webview_helper.dart';
import '../../shein/application/shein_cart_importer.dart';
import '../../shein/presentation/saudi_shared_cart_banner.dart';
import '../../v3/services/cart_screenshot_price_sync_service.dart';
import '../../shein/presentation/app_price_match_screen.dart';
import '../../shein/domain/shein_draft.dart';
import '../../shein/data/shein_image_resolver.dart';
import '../../shein/data/shein_share_api.dart';
import '../application/cart_counter.dart';
import '../data/seloo_cart_link.dart';
import '../data/seloo_cart_service.dart';
import '../../../core/services/catalog_service.dart';
import '../../catalog/data/catalog_repository.dart';
import '../../../core/services/cart_share.dart';
import '../../guide/interactive_guide.dart';
import '../domain/cart_item.dart';
import '../../../core/models/currency.dart';
import '../../../core/services/settings_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../support_requests/presentation/contact_support_sheet.dart';
import '../../../core/widgets/seloo_cached_image.dart';
import '../../home/presentation/main_tab_controller.dart';
import '../../../core/widgets/brand_header.dart';

const Color _purple = Color(0xFF7C3AED);
const Color _border = Color(0xFFE9D5FF);
const Color _green = Color(0xFF25D366);
const Color _orange = Color(0xFFF97316);

const String _primaryWhatsApp = '967770518757';
const String _primaryPhone = '770518757';
const String _backupWhatsApp = '967737383637';
const String _backupPhone = '737383637';

class CartScreen extends StatefulWidget {
  const CartScreen({super.key});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  final CartCounter _cart = Get.find<CartCounter>();
  final TextEditingController _shareCartController =
      TextEditingController();

  bool _importing = false;
  bool _matchingScreenshot = false;
  final CartScreenshotPriceSyncService _screenshotSync =
      CartScreenshotPriceSyncService();

  Set<String> get _selected => _cart.selected;

  bool _isSelected(CartItem item) => _selected.contains(item.lineId);

  void _toggleSelect(CartItem item) {
    if (!_cart.selected.add(item.lineId)) {
      _cart.selected.remove(item.lineId);
    }
  }

  void _toggleSelectAll() {
    setState(() {
      if (_selected.length == _cart.items.length) {
        _selected.clear();
      } else {
        _selected
          ..clear()
          ..addAll(_cart.items.map((CartItem e) => e.lineId));
      }
    });
  }

  List<CartItem> get _selectedItems => _cart.selectedItems;

  List<String> _decodeOptList(CartItem item, String key) {
    final raw = item.options[key];
    if (raw == null || raw.trim().isEmpty) return const <String>[];
    try {
      final dec = jsonDecode(raw);
      if (dec is List) {
        return dec.map((e) => '$e'.trim()).where((e) => e.isNotEmpty).toList();
      }
    } catch (_) {}
    return const <String>[];
  }

  Map<String, double> _decodeSizePrices(CartItem item) {
    final raw = item.options['_sizePrices'];
    final out = <String, double>{};
    if (raw == null || raw.trim().isEmpty) return out;
    try {
      final dec = jsonDecode(raw);
      if (dec is Map) {
        dec.forEach((k, v) {
          final p = double.tryParse('$v');
          if (p != null && p > 0) out['$k'.trim()] = p;
        });
      }
    } catch (_) {}
    return out;
  }

  /// نافذة بصرية لاختيار اللون والمقاس على طريقة SHEIN مع مزامنة سعر المقاس.
  Future<void> _editVariant(CartItem item) async {
    final colorCtrl = TextEditingController(text: item.color);
    final sizeCtrl = TextEditingController(text: item.size);
    final presetColors = <String>[
      ..._decodeOptList(item, '_colors'),
      if (item.color.trim().isNotEmpty) item.color.trim(),
      'أسود', 'أبيض', 'أحمر', 'أزرق', 'كحلي', 'وردي', 'بيج', 'بني', 'رمادي', 'أخضر',
    ].toSet().toList();
    final presetSizes = <String>[
      ..._decodeOptList(item, '_sizes'),
      if (item.size.trim().isNotEmpty) item.size.trim(),
      'XS', 'S', 'M', 'L', 'XL', 'XXL',
    ].toSet().toList();
    final sizePrices = _decodeSizePrices(item);
    double? selectedPrice;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          backgroundColor: T.card,
          title: Text('تعديل اللون والمقاس',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: T.text)),
          content: SizedBox(
            width: 340,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text('اللون',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: T.text)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: presetColors.map((c) {
                      final active = colorCtrl.text.trim() == c;
                      final dot = _cartColorFromName(c);
                      return ChoiceChip(
                        selected: active,
                        selectedColor: _purple.withOpacity(0.16),
                        label: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            if (dot != null) ...[
                              Container(
                                width: 11,
                                height: 11,
                                decoration: BoxDecoration(
                                  color: dot,
                                  shape: BoxShape.circle,
                                  border: Border.all(color: Colors.black26, width: 0.8),
                                ),
                              ),
                              const SizedBox(width: 5),
                            ],
                            Text(c, style: TextStyle(fontSize: 11, color: T.text)),
                          ],
                        ),
                        onSelected: (_) => setLocal(() => colorCtrl.text = c),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: colorCtrl,
                    style: TextStyle(fontSize: 12.5, color: T.text),
                    onChanged: (_) => setLocal(() {}),
                    decoration: const InputDecoration(
                      labelText: 'أو اكتب اللون يدوياً',
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text('المقاس',
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: T.text)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: presetSizes.map((s) {
                      final active = sizeCtrl.text.trim() == s;
                      final sp = sizePrices[s];
                      return ChoiceChip(
                        selected: active,
                        selectedColor: _orange.withOpacity(0.16),
                        label: Text(
                          sp != null ? '$s · ${sp.toStringAsFixed(1)} ر.س' : s,
                          style: TextStyle(fontSize: 11, color: T.text),
                        ),
                        onSelected: (_) => setLocal(() {
                          sizeCtrl.text = s;
                          if (sp != null) selectedPrice = sp;
                        }),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: sizeCtrl,
                    style: TextStyle(fontSize: 12.5, color: T.text),
                    onChanged: (v) => setLocal(() {
                      selectedPrice = sizePrices[v.trim()];
                    }),
                    decoration: const InputDecoration(
                      labelText: 'أو اكتب المقاس يدوياً',
                      isDense: true,
                    ),
                  ),
                  if (selectedPrice != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      'سعر المقاس المحدد: ${selectedPrice!.toStringAsFixed(2)} ر.س',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: Color(0xFF059669),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('حفظ التعديل'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final nextColor = colorCtrl.text.trim();
    final nextSize = sizeCtrl.text.trim();
    final nextPrice = sizePrices[nextSize] ?? selectedPrice;
    await _cart.updateVariant(
      item,
      color: nextColor,
      size: nextSize,
      sourcePrice: nextPrice,
    );
    _snack(nextPrice != null
        ? 'تم تحديث اللون والمقاس ومزامنة السعر'
        : 'تم تحديث اللون والمقاس');
  }

  /// منتجات مقاربة من كتالوج يمن سيلو + بحث مباشر في SHEIN.
  Future<void> _showSimilar(CartItem item) async {
    final words = item.title
        .split(RegExp(r'\s+'))
        .where((w) => w.length > 2)
        .take(4)
        .toList();
    final query = words.join(' ');
    final items = await Get.put(CatalogRepository(), permanent: false)
        .activeItems()
        .first;
    final scored = items
        .where((c) => words.any((w) => c.title.contains(w)))
        .take(8)
        .toList();
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: T.card,
        title: Text('منتجات مشابهة',
            style: TextStyle(fontSize: 14, color: T.text)),
        content: SizedBox(
          width: 340,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (scored.isEmpty)
                Text('لا توجد قطع مقاربة في الكتالوج المحلي بعد',
                    style: TextStyle(fontSize: 11.5, color: T.muted)),
              for (final c in scored)
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: ClipRRect(
                    borderRadius: BorderRadius.circular(8),
                    child: SelooCachedImage(
                        url: c.imageUrl,
                        width: 42,
                        height: 42,
                        fit: BoxFit.cover,
                        errorWidget: Icon(
                            Icons.image_not_supported_outlined,
                            size: 20,
                            color: T.muted)),
                  ),
                  title: Text(c.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11.5, color: T.text)),
                  subtitle: Text('${c.basePriceSar.toStringAsFixed(0)} ر.س',
                      style: TextStyle(fontSize: 10.5, color: T.primary)),
                ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () => launchUrl(
                    Uri.parse(
                        'https://m.shein.com/ar/pdsearch/${Uri.encodeComponent(query)}/'),
                    mode: LaunchMode.externalApplication,
                  ),
                  icon: const Icon(Icons.search, size: 16),
                  label: const Text('ابحث عن مشابه في SHEIN',
                      style: TextStyle(fontSize: 11.5)),
                ),
              ),
            ],
          ),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('إغلاق'),
          ),
        ],
      ),
    );
  }

  @override
  void initState() {
    super.initState();
    _cart.onItemAdded();
    _cart.refreshQuote();
    // لا نستبدل الأسعار الحية المؤكدة أو روابط onelink/shc بتقديرات الـ API
    final String link =
        (GetStorage().read<String>('seloo_last_share_url') ?? '').trim();
    final bool hasLiveAppPrices = _cart.items.any(
      (CartItem e) => e.options['_priceSource'] == 'app_live',
    );
    if (link.isNotEmpty &&
        !hasLiveAppPrices &&
        !SaudiSharedCartWebViewHelper.isSheinSharedCartLink(link)) {
      Future<void>.delayed(
        const Duration(seconds: 2),
        () => _refreshPrices(silent: true),
      );
    }
  }

  @override
  void dispose() {
    _shareCartController.dispose();
    super.dispose();
  }

  Future<void> _run(Future<String?> Function() action) async {
    final String? error = await action();
    if (!mounted) return;

    if (error != null) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(error)));
    }
  }

  // استيراد سلة SHEIN المشتركة عبر واجهة المستورد الحالية.
  bool _refreshing = false;

  /// إعادة قراءة السلة من التخزين وإعادة حساب الأسعار
  Future<void> _refreshCart() async {
    if (_refreshing) return;
    _refreshing = true;
    _snack('جارٍ التحديث…');
    try {
      await _cart.onItemAdded();
      final int synced = await _cart.syncCartWithCatalog();
      await _cart.refreshQuote();
      await _resyncImages(force: true);

      _snack(synced > 0
          ? 'تم تحديث السلة ومزامنة $synced قطعة من الكتالوج ✓'
          : 'تم تحديث السلة');
    } catch (_) {
      _snack('تعذّر تحديث السلة');
    } finally {
      _refreshing = false;
    }
  }

    /// صورة غير صالحة: فارغة، أو شعار/أيقونة، أو ليست من مسار صور المنتجات.
  static bool _badImage(String url) {
    if (url.trim().isEmpty) return true;
    if (!url.contains('/images')) return true;
    final String low = url.toLowerCase();
    return low.contains('logo') || low.contains('avatar') || low.contains('brand') ||
        low.contains('placeholder') || low.contains('noimage') ||
        low.contains('no_image') || low.contains('icon');
  }

  Future<void> _resyncImages({bool force = false}) async {
    final List<CartItem> lines = _cart.items
        .where((CartItem e) =>
            e.goodsId.trim().isNotEmpty && (force || _badImage(e.imageUrl)))
        .toList();
    if (lines.isEmpty) return;

    int fixed = 0;
    await Future.wait(lines.map((CartItem item) async {
      try {
        final String? real = await SheinImageResolver.byGoodsId(item.goodsId);
        if (real == null || real.isEmpty) return;
        if (_badImage(real)) return;
        if (real == item.imageUrl) return;
        if (await _cart.patchImage(item.goodsId, real)) fixed++;
      } catch (_) {}
    }));

    if (fixed > 0 && mounted) _snack('تم تصحيح $fixed صورة');
  }

  /// حذف كل أسطر السلة بعد تأكيد — للحالات التي تُضاف فيها أسطر خاطئة
  Future<void> _clearCart() async {
    if (_cart.items.isEmpty) return;
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('حذف كل السلة؟'),
          content: Text('سيتم حذف ${_cart.items.length} سطراً من السلة.'),
          actions: <Widget>[
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('إلغاء')),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              style: FilledButton.styleFrom(backgroundColor: const Color(0xFFEF4444)),
              child: const Text('حذف الكل'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;
    final String? error = await _cart.clear();
    if (!mounted) return;
    _snack(error ?? 'تم حذف كل الأسطر');
  }

  /// يسحب أسعار شي إن الحالية (بعد الخصم) ويحدّث أسطر السلة.
  Future<void> _refreshPrices({bool silent = false}) async {
    final String link =
        (GetStorage().read<String>('seloo_last_share_url') ?? '').trim();
    if (link.isEmpty) {
      _snack('استورد رابط سلة شي إن أولاً لتحديث الأسعار');
      return;
    }
    if (SaudiSharedCartWebViewHelper.isSheinSharedCartLink(link)) {
      if (silent) return;
      await Get.toNamed('/shein', arguments: <String, dynamic>{
        'shareCartUrl': link,
        'autoSaudiLiveCart': true,
      });
      await _cart.onItemAdded();
      return;
    }
    setState(() => _importing = true);
    try {
      final List<Map<String, dynamic>> products =
          await SheinShareApi().fetchSharedCart(link);
      final Map<String, ({double price, double retail})> prices =
          <String, ({double price, double retail})>{};
      for (final Map<String, dynamic> p in products) {
        final String id = '${p['goodsId'] ?? ''}';
        final double price = (p['sourcePrice'] as num?)?.toDouble() ?? 0;
        final double retail = (p['retailPriceSar'] as num?)?.toDouble() ?? 0;
        if (id.isNotEmpty && price > 0) {
          prices[id] = (price: price, retail: retail);
        }
      }
      final int changed = await _cart.refreshPrices(prices);
      if (!mounted || silent) return;
      _snack(changed > 0
          ? 'تم تحديث أسعار $changed قطعة بسعر شي إن الحالي'
          : 'أسعار السلة مطابقة لشي إن بالفعل');
    } catch (_) {
      if (!mounted || silent) return;
      _snack('تعذر تحديث الأسعار — تحقق من الاتصال ثم أعد المحاولة');
    } finally {
      if (mounted) setState(() => _importing = false);
    }
  }

  Future<void> _matchAppScreenshotPrices() async {
    if (_cart.items.isEmpty) {
      _snack('السلة فارغة — استورد القطع أولاً ثم طابق بلقطة الشاشة');
      return;
    }
    setState(() => _matchingScreenshot = true);
    try {
      final bool mandatory =
          CartScreenshotPriceSyncService.hasUnmatchedSheinItems(_cart.items);
      await Get.to(() => AppPriceMatchScreen(mandatoryPostImport: mandatory));
      await _cart.onItemAdded();
      await _cart.refreshQuote();
    } finally {
      if (mounted) setState(() => _matchingScreenshot = false);
    }
  }

  Future<void> _confirmItemPrice(CartItem item) async {
    final bool ok =
        await _screenshotSync.confirmPendingItemPrice(lineId: item.lineId);
    if (!ok || !mounted) return;
    await _cart.onItemAdded();
    await _cart.refreshQuote();
    _snack('تم تأكيد السعر بضغطة ✓');
  }

  Future<void> _importSharedCart() async {
    if (Get.isRegistered<InteractiveGuideController>()) {
      Get.find<InteractiveGuideController>().showIfFirst(
        'action_import',
        title: 'استيراد رابط SHEIN',
        body: 'الصق رابط منتج أو سلة شي إن، أو رابط «السلة كاملة» من يمن سيلو '
            'لاستعادة كل المنتجات دفعة واحدة.',
        steps: <String>[
          'انسخ الرابط من تطبيق شي إن أو من رسالة واتساب.',
          'الصقه في الحقل ثم اضغط استيراد.',
          'ستظهر المنتجات في السلة بأسعارها بالريال السعودي.',
        ],
      );
    }
    if (_importing) return;

    final String text = _shareCartController.text.trim();

    if (text.isEmpty) {
      _snack('الصق رابط السلة المشتركة أولاً');
      return;
    }

    // رابط «السلة كاملة» (طويل أو مختصر مثل tinyurl) الصادر من يمن سيلو
    if (CartShare.isCartLink(text)) {
      setState(() => _importing = true);
      try {
        final String resolved = await SelooCartLink.resolveUrl(text);
        final List<CartItem>? restored = CartShare.parse(resolved,
            exchangeRate: _cart.quote.value?.exchangeRate ?? 140);
        if (restored != null && restored.isNotEmpty) {
          final service = SelooCartService();
          int added = 0;
          for (final item in restored) {
            final res = await service.addToCart(SheinDraft(
              goodsId: item.goodsId,
              productUrl: item.sourceUrl.isNotEmpty
                  ? item.sourceUrl
                  : 'https://ar.shein.com/-p-${item.goodsId}.html',
              title: item.title,
              imageUrl: item.imageUrl,
              sourcePrice: item.sourcePrice > 0 ? item.sourcePrice : 0.01,
              sourceCurrency: 'SAR',
              quantity: item.quantity,
              color: item.color,
              size: item.size,
              options: const <String, String>{},
              sourceStore: 'SHEIN',
              sku: item.sku,
              variantId: '',
              source: 'shared-cart-link',
              clientTs: DateTime.now().toUtc(),
            ));
            if (res.isOk) added++;
          }
          await _cart.onItemAdded();
          await _cart.refreshQuote();
          _shareCartController.clear();
          _cart.editingLineId.value = null;
          if (!mounted) return;
          setState(() => _importing = false);
          _snack('تمت استعادة ${added > 0 ? added : restored.length} منتجاً من رابط السلة كاملة');
          return;
        }
      } catch (_) {}
      if (mounted) setState(() => _importing = false);
      // إن كان الرابط المختصر يقود في النهاية لرابط SHEIN، نكمل مسار شي إن أدناه
      final String resolvedFallback = await SelooCartLink.resolveUrl(text);
      if (!resolvedFallback.toLowerCase().contains('shein')) {
        _snack('تعذّر استخراج منتجات من هذا الرابط');
        return;
      }
    }

    // توجيه رابط سلة شي إن (onelink.shein.com أو shc=) مباشرة إلى WebView متجر السعودية الحي
    // بدون الاعتماد على أسعار الوسيط
    if (SaudiSharedCartWebViewHelper.isSheinSharedCartLink(text)) {
      try {
        GetStorage().write('seloo_last_share_url', text);
      } catch (_) {}
      _shareCartController.clear();
      _snack('جارٍ فتح السلة في متجر شي إن السعودي (SA · SAR) لسحب الأسعار الحية…');
      await Get.toNamed('/shein', arguments: <String, dynamic>{
        'shareCartUrl': text,
        'autoSaudiLiveCart': true,
      });
      await _cart.onItemAdded();
      await _cart.refreshQuote();
      return;
    }

    setState(() => _importing = true);

    try {
      final SheinCartImportResult result =
          await SheinCartImporter().importSharedCart(text);

      if (!mounted) return;

      setState(() => _importing = false);

      if (!result.success) {
        _snack(result.message);
        // المسار المضمون: فتح الرابط داخل متصفح التطبيق (زر الزحف الأخضر)
        await Get.toNamed('/shein', arguments: {'shareCartUrl': text});
        await _cart.onItemAdded();
        return;
      }

      // نحفظ رابط السلة المشترك لتُرفَق به رسالة واتساب لاحقاً
      try {
        GetStorage().write('seloo_last_share_url', text);
        // نحفظ أسطر هذه السلة ليُرفَق الرابط فقط إن طابق محتوى السلة الحالي
        final List<String> ids =
            _cart.items.map((CartItem e) => e.lineId).toList();
        GetStorage().write('seloo_share_link_lines', jsonEncode(ids));
      } catch (_) {}

      _shareCartController.clear();
      await _cart.onItemAdded();

      // تسجيل منتجات شي إن في كتالوج السيرفر حتى يستطيع الدفع تسعيرها
      unawaited(CatalogService().registerImported(_cart.items.toList()));

      _snack(result.message);
      await Get.to(() => const AppPriceMatchScreen(mandatoryPostImport: true));
      await _cart.onItemAdded();
      await _cart.refreshQuote();
    } catch (_) {
      if (!mounted) return;

      setState(() => _importing = false);
      _snack(
        'فشل استيراد السلة. تحقق من الرابط والاتصال ثم أعد المحاولة.',
      );
    }
  }

  Future<void> _deleteSelected() async {
    final List<CartItem> lines = _selectedItems;
    if (lines.isEmpty) return;
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('حذف المحدد؟'),
          content: Text('سيتم حذف ${lines.length} سطراً من السلة.'),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFFEF4444),
              ),
              child: const Text('حذف'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) return;

    for (final CartItem item in lines) {
      await _cart.remove(item);
    }
    setState(() => _selected.clear());
    await _cart.refreshQuote();
    _snack('تم حذف ${lines.length} سطراً');
  }

  Future<void> _shareSelected() async {
    final List<CartItem> lines = _selectedItems;
    if (lines.isEmpty) return;

    final StringBuffer b = StringBuffer();
    b.writeln('🛍️ *طلب من يمن سيلو*');
    b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
    double localTotal = 0;
    double sarTotal = 0;
    int pieces = 0;
    for (int i = 0; i < lines.length; i++) {
      final CartItem item = lines[i];
      localTotal += item.lineTotalLocal;
      sarTotal += item.sourcePrice * item.quantity;
      pieces += item.quantity;
      b.writeln('${i + 1}. ${item.title}');
      if (item.color.isNotEmpty) b.writeln('   اللون: ${item.color}');
      if (item.size.isNotEmpty) b.writeln('   المقاس: ${item.size}');
      b.writeln('   الكمية: ${item.quantity}');
      b.writeln(
        '   السعر: ${item.sourcePrice.toStringAsFixed(2)} SAR',
      );
      b.writeln('');
    }
    final double rate =
        (localTotal / (sarTotal == 0 ? 1 : sarTotal));
    final String regionName = _cart.region.value == 'south'
        ? 'الجنوب'
        : (_cart.region.value == 'saudi' ? 'سعودي' : 'الشمال');
    b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
    b.writeln('📦 عدد الأسطر: ${lines.length}');
    b.writeln('🔢 عدد القطع: $pieces');
    b.writeln('💵 قيمة المنتجات: ${sarTotal.toStringAsFixed(2)} SAR');
    b.writeln(
      rate <= 1.0
          ? '💰 الإجمالي: ${localTotal.toStringAsFixed(2)} SAR'
          : '🇾🇪 الإجمالي: ${localTotal.toStringAsFixed(0)} ريال',
    );
    b.writeln('📍 المنطقة: $regionName');
    try {
      b.writeln('🛒 رابط السلة:');
      b.writeln(await SelooCartLink.shortWebLink(lines, sheinCartUrl: SelooCartLink.lastSheinLink()));
    } catch (_) {}
    b.writeln('📞 للتواصل: $_primaryPhone');
    await _sendWhatsApp(b.toString());
  }

  Future<void> _shareCartToWhatsApp() async {
    if (_cart.items.isEmpty) {
      _snack('السلة فارغة');
      return;
    }

    await _cart.refreshQuote();
    final CartQuote? q = _cart.quote.value;

    if (q == null) {
      _snack('تعذّر حساب الإجمالي، حاول مرة أخرى.');
      return;
    }

    final String cartLink = await SelooCartLink.shortWebLink(_cart.items, sheinCartUrl: SelooCartLink.lastSheinLink());
    final String message = _buildWhatsAppMessage(
      q: q,
      includeCommission: false,
      cartLink: cartLink,
    );

    await _sendWhatsApp(message);
  }

  Future<void> _shareCartWithCommission() async {
    if (_cart.items.isEmpty) {
      _snack('السلة فارغة');
      return;
    }

    if (!_cart.hasCommission) {
      _snack('أدخل مبلغ العمولة أولاً');
      return;
    }

    await _cart.refreshQuote();
    final CartQuote? q = _cart.quote.value;

    if (q == null) {
      _snack('تعذّر حساب الإجمالي.');
      return;
    }

    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) {
        final double commissionSar = _cart.commissionTotalSar;
        final double commissionYer = _cart.commissionTotalYer;
        final double rate = q.exchangeRate;
        final double totalSar =
            (q.grandTotalLocal / rate) + commissionSar;
        final double totalYer =
            q.grandTotalLocal + commissionYer;

        return Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
            title: const Text('⚠️ تأكيد مشاركة العمولة'),
            content: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  const Text(
                    'سيتم إرسال السلة مع العمولة للشركة، وسيدفع العميل:',
                    style: TextStyle(fontSize: 13),
                  ),
                  const SizedBox(height: 12),
                  _summaryRow(
                    '💵 قيمة السلة',
                    '${(q.itemsSubtotalLocal / rate).toStringAsFixed(2)} SAR',
                  ),
                  _summaryRow(
                    '🛠️ رسوم الخدمة',
                    '${(q.serviceFeeLocal / rate).toStringAsFixed(2)} SAR',
                  ),
                  _summaryRow(
                    '🚚 الشحن',
                    '${(q.shippingLocal / rate).toStringAsFixed(2)} SAR',
                  ),
                  _summaryRow(
                    '🎁 العمولة (${_cart.commissionPerPiece.value.toStringAsFixed(2)} × ${_cart.items.length})',
                    '${commissionSar.toStringAsFixed(2)} SAR',
                  ),
                  const Divider(height: 20),
                  _summaryRow(
                    '💰 الإجمالي المطلوب',
                    '${totalSar.toStringAsFixed(2)} SAR',
                    emphasize: true,
                  ),
                  _summaryRow(
                    '🇾🇪 بالريال اليمني',
                    '${totalYer.toStringAsFixed(0)} ريال',
                    emphasize: true,
                  ),
                  const Divider(height: 20),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: T.soft,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: _border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        const Text(
                          '🎁 *المستحق لك* (بعد خصم قيمة السلة):',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: _purple,
                            fontSize: 12.5,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'العمولة = ${commissionYer.toStringAsFixed(0)} ريال يمني',
                          style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            color: _purple,
                            fontSize: 14,
                          ),
                        ),
                        Text(
                          '(${commissionSar.toStringAsFixed(2)} SAR × $rate)',
                          style: TextStyle(
                            fontSize: 11,
                            color: T.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            actions: <Widget>[
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: Text(
                  'إلغاء',
                  style: TextStyle(color: T.muted),
                ),
              ),
              FilledButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: _green,
                ),
                child: const Text('موافق ✓'),
              ),
            ],
          ),
        );
      },
    );

    if (confirmed != true) return;

    _cart.approveCommission();

    final String cartLink = await SelooCartLink.shortWebLink(_cart.items, sheinCartUrl: SelooCartLink.lastSheinLink());
    final String message = _buildWhatsAppMessage(
      q: q,
      includeCommission: true,
      cartLink: cartLink,
    );

    await _sendWhatsApp(message);
  }

  String _buildWhatsAppMessage({
    required CartQuote q,
    required bool includeCommission,
    String? cartLink,
  }) {
    final StringBuffer b = StringBuffer();

    b.writeln('🛍️ *طلب جديد من يمن سيلو*');
    b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
    b.writeln('');

    for (int i = 0; i < _cart.items.length; i++) {
      final CartItem item = _cart.items[i];

      b.writeln('${i + 1}. ${item.title}');

      if (item.color.isNotEmpty) {
        b.writeln('   اللون: ${item.color}');
      }

      if (item.size.isNotEmpty) {
        b.writeln('   المقاس: ${item.size}');
      }

      if (item.options.isNotEmpty) {
        item.options.forEach((String k, String v) {
          b.writeln('   $k: $v');
        });
      }

      b.writeln('   الكمية: ${item.quantity}');
      b.writeln(
        '   السعر: ${item.sourcePrice.toStringAsFixed(2)} SAR',
      );

      if (item.goodsId.isNotEmpty) {
        // شي إن تحجب الفتح المباشر لصفحات المنتجات من خارج جلسة المتصفح،
        // فيُرسَل رمز المنتج نصًّا بدل رابط لا يعمل.
        b.writeln('   🆔 رمز المنتج: ${item.goodsId}');
        b.writeln('   🔗 https://m.shein.com/ar/pdsearch/${item.goodsId}/');
      } else if (item.sourceUrl.isNotEmpty) {
        b.writeln('   الرابط: ${item.sourceUrl}');
      }

      b.writeln('');
    }

    b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
    b.writeln('📦 عدد الأسطر: ${q.linesCount}');
    b.writeln('🔢 عدد القطع: ${q.unitsCount}');
    b.writeln('');

    final double rate = q.exchangeRate;
    final double subtotalSar = q.itemsSubtotalLocal / rate;
    final double serviceFeeSar = q.serviceFeeLocal / rate;
    final double shippingSar = q.shippingLocal / rate;

    b.writeln(
      '💵 قيمة السلة: ${subtotalSar.toStringAsFixed(2)} SAR',
    );
    b.writeln(
      '🛠️ رسوم الخدمة: ${serviceFeeSar.toStringAsFixed(2)} SAR',
    );
    b.writeln(
      '🚚 الشحن: ${shippingSar.toStringAsFixed(2)} SAR',
    );

    if (includeCommission) {
      final double commissionSar = _cart.commissionTotalSar;
      final double commissionYer = _cart.commissionTotalYer;

      final double totalSar =
          subtotalSar + serviceFeeSar + shippingSar + commissionSar;

      final double totalYer = q.grandTotalLocal + commissionYer;

      b.writeln(
        '🎁 عمولة المندوب: ${commissionSar.toStringAsFixed(2)} SAR',
      );
      b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
      b.writeln(
        '💰 الإجمالي المطلوب: ${totalSar.toStringAsFixed(2)} SAR',
      );
      b.writeln(
        rate <= 1.0
            ? '💰 الإجمالي: ${totalSar.toStringAsFixed(2)} SAR'
            : '🇾🇪 بالريال اليمني: ${totalYer.toStringAsFixed(0)} ريال',
      );
      b.writeln('📊 سعر الصرف: ${rate.toStringAsFixed(0)}');

      final String regionName =
          _cart.region.value == 'south' ? 'الجنوب' : 'الشمال';

      b.writeln('📍 المنطقة: $regionName');
      b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
      b.writeln('🎁 *المستحق للمندوب* (بعد خصم قيمة السلة):');
      b.writeln(
        '   العمولة = *${commissionYer.toStringAsFixed(0)} ريال يمني*',
      );
    } else {
      b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
      b.writeln(
        '💰 الإجمالي: ${(subtotalSar + serviceFeeSar + shippingSar).toStringAsFixed(2)} SAR',
      );
      b.writeln(
        rate <= 1.0
            ? '💰 الإجمالي: ${q.grandTotalLocal.toStringAsFixed(2)} SAR'
            : '🇾🇪 بالريال اليمني: ${q.grandTotalLocal.toStringAsFixed(0)} ريال',
      );
      b.writeln('📊 سعر الصرف: ${rate.toStringAsFixed(0)}');

      final String regionName =
          _cart.region.value == 'south' ? 'الجنوب' : 'الشمال';

      b.writeln('📍 المنطقة: $regionName');
    }

    b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');

    // رابط السلة كما وصلت من شي إن (يُفتح كاملاً بدل روابط متفرقة)
    try {
      final String? lastShareUrl =
          GetStorage().read<String>('seloo_last_share_url');
      if (lastShareUrl != null &&
          lastShareUrl.trim().isNotEmpty &&
          _cartMatchesLink()) {
        b.writeln('🛒 رابط السلة كاملة في شي إن:');
        b.writeln(lastShareUrl.trim());
        b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
      }
    } catch (_) {}

    // رابط سلة يمن سيلو الكاملة (كل المنتجات في رابط واحد)
    try {
      if (_cart.items.isNotEmpty) {
        final String resolvedCartLink =
            (cartLink != null && cartLink.trim().isNotEmpty)
                ? cartLink.trim()
                : SelooCartLink.webLink(_cart.items, sheinCartUrl: SelooCartLink.lastSheinLink());
        b.writeln('🛒 رابط السلة كاملة:');
        b.writeln(resolvedCartLink);
        b.writeln('━━━━━━━━━━━━━━━━━━━━━━━');
      }
    } catch (_) {}

    b.writeln('📞 للتواصل: $_primaryPhone');
    b.writeln('📞 البديل: $_backupPhone');
    b.writeln('');
    b.writeln('خدمتكم غايتنا وثقتكم هدفنا');

    return b.toString();
  }

  /// هل السلة الحالية هي نفس السلة المستوردة من الرابط؟ (وإلا فالرابط مضلِّل)
  bool _cartMatchesLink() {
    try {
      final String? raw = GetStorage().read<String>('seloo_share_link_lines');
      if (raw == null || raw.isEmpty) return false;
      final Object? parsed = jsonDecode(raw);
      if (parsed is! List) return false;
      final Set<String> saved = parsed.map((Object? e) => '$e').toSet();
      if (saved.isEmpty) return false;
      // كل سطر في السلة يجب أن يكون من تلك السلة المستوردة
      return _cart.items.every((CartItem e) => saved.contains(e.lineId));
    } catch (_) {
      return false;
    }
  }

  Future<void> _sendWhatsApp(String message) async {
    final Uri url = Uri.parse(
      'https://wa.me/$_primaryWhatsApp?text=${Uri.encodeComponent(message)}',
    );

    try {
      final bool ok = await launchUrl(
        url,
        mode: LaunchMode.externalApplication,
      );

      if (!ok) _snack('تعذّر فتح الواتساب');
    } catch (e) {
      _snack('تعذّر فتح الواتساب: $e');
    }
  }

  /// فتح المنتج في متصفح التطبيق للتصفح (ضغط الصورة) بلا وضع تعديل
  void _browseProduct(CartItem item) {
    // الرابط المخزّن من صفحة المنتج نفسها هو الأدق
    final String stored = item.sourceUrl.trim();
    // رابط بلا slug (‎/-p-ID.html) سبب صفحة 404 في شي إن — نستبدله بالبحث بالمعرّف
    final bool bareId = RegExp(r'^https?://[^/]+/+(?:[a-z]{2}/)?-p-\d+\.html$')
        .hasMatch(stored);
    final String url = (stored.startsWith('http') && !bareId)
        ? stored
        : (item.goodsId.isNotEmpty
            ? 'https://m.shein.com/ar/pdsearch/${item.goodsId}/'
            : stored);
    if (url.isEmpty) {
      _snack('لا يوجد رابط لهذا المنتج');
      return;
    }
    Get.toNamed('/shein', arguments: <String, dynamic>{'editUrl': url})?.then((_) => _cart.onItemAdded());
  }

  Future<void> _openCommissionCalculator() async {
    if (_cart.items.isEmpty) {
      _snack('السلة فارغة');
      return;
    }

    final TextEditingController controller = TextEditingController(
      text: _cart.commissionPerPiece.value > 0
          ? _cart.commissionPerPiece.value.toStringAsFixed(2)
          : '',
    );

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(20),
        ),
      ),
      builder: (BuildContext ctx) {
        return Directionality(
          textDirection: TextDirection.rtl,
          child: StatefulBuilder(
            builder: (BuildContext ctx, StateSetter setSheetState) {
              return Padding(
                padding: EdgeInsets.only(
                  bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
                  top: 20,
                  left: 20,
                  right: 20,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    const Row(
                      children: <Widget>[
                        Icon(Icons.calculate, color: _purple, size: 24),
                        SizedBox(width: 8),
                        Text(
                          '🧮 آلة حساب عمولة المندوب',
                          style: TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 16,
                            color: _purple,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: controller,
                      keyboardType:
                          const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      inputFormatters: <TextInputFormatter>[
                        FilteringTextInputFormatter.allow(
                          RegExp(r'^\d*\.?\d{0,2}'),
                        ),
                      ],
                      decoration: InputDecoration(
                        labelText: 'مبلغ العمولة لكل قطعة',
                        hintText: 'مثال: 5.00',
                        prefixIcon: const Icon(
                          Icons.attach_money,
                          color: _purple,
                        ),
                        suffixText: 'SAR',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: const BorderSide(
                            color: _purple,
                            width: 2,
                          ),
                        ),
                      ),
                      onChanged: (String v) {
                        final double value = double.tryParse(v) ?? 0;
                        _cart.setCommission(value);
                        setSheetState(() {});
                      },
                    ),
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: T.soft,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: _border),
                      ),
                      child: Obx(() {
                        final double perPiece =
                            _cart.commissionPerPiece.value;
                        final double totalSar = _cart.commissionTotalSar;
                        final double totalYer = _cart.commissionTotalYer;
                        final int count = _cart.items.length;

                        final double rate = totalSar > 0
                            ? totalYer / totalSar
                            : _cart.quote.value?.exchangeRate ?? 140;

                        return Column(
                          children: <Widget>[
                            _summaryRow('📦 عدد القطع', '$count'),
                            const SizedBox(height: 6),
                            _summaryRow(
                              '🎁 العمولة لكل قطعة',
                              '${perPiece.toStringAsFixed(2)} SAR',
                            ),
                            const Divider(height: 16),
                            _summaryRow(
                              '💰 إجمالي العمولة',
                              '${totalSar.toStringAsFixed(2)} SAR',
                              emphasize: true,
                            ),
                            const SizedBox(height: 6),
                            _summaryRow(
                              '🇾🇪 بالريال اليمني',
                              '${totalYer.toStringAsFixed(0)} ريال',
                              emphasize: true,
                            ),
                            const SizedBox(height: 6),
                            _summaryRow(
                              '📊 سعر الصرف',
                              rate.toStringAsFixed(0),
                            ),
                          ],
                        );
                      }),
                    ),
                    const SizedBox(height: 16),
                    Obx(() {
                      final bool hasCom = _cart.hasCommission;

                      return Column(
                        children: <Widget>[
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: hasCom
                                  ? () async {
                                      Navigator.of(ctx).pop();
                                      await _shareCartWithCommission();
                                    }
                                  : null,
                              style: FilledButton.styleFrom(
                                backgroundColor: _green,
                                padding: const EdgeInsets.symmetric(
                                  vertical: 13,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              icon: const Icon(Icons.share),
                              label: const Text(
                                'مشاركة مع الشركة',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          SizedBox(
                            width: double.infinity,
                            child: OutlinedButton.icon(
                              onPressed: () async {
                                Navigator.of(ctx).pop();
                                await _shareCartToWhatsApp();
                              },
                              style: OutlinedButton.styleFrom(
                                foregroundColor: _purple,
                                side: const BorderSide(color: _purple),
                                padding: const EdgeInsets.symmetric(
                                  vertical: 13,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              icon: const Icon(Icons.share),
                              label: const Text(
                                'مشاركة عادية (بدون عمولة)',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 13,
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    }),
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('إغلاق'),
                    ),
                  ],
                ),
              );
            },
          ),
        );
      },
    );

    controller.dispose();
  }

  Widget _summaryRow(
    String label,
    String value, {
    bool emphasize = false,
  }) {
    return Row(
      children: <Widget>[
        Expanded(
          child: Text(
            label,
            style: TextStyle(
              color: emphasize ? _purple : T.text,
              fontWeight:
                  emphasize ? FontWeight.w900 : FontWeight.w500,
              fontSize: emphasize ? 14 : 13,
            ),
          ),
        ),
        Text(
          value,
          style: TextStyle(
            color: emphasize ? _purple : T.text,
            fontWeight:
                emphasize ? FontWeight.w900 : FontWeight.w600,
            fontSize: emphasize ? 14 : 13,
          ),
        ),
      ],
    );
  }

  void _snack(String message) {
    if (!mounted) return;

    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  Widget _buildImportSheinCartButton() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: T.soft,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: _orange.withOpacity(0.5),
            width: 1.5,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            const Row(
              children: <Widget>[
                Icon(Icons.download_outlined, color: _orange, size: 20),
                SizedBox(width: 8),
                Text(
                  'استيراد سلة شي ان',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                    color: _orange,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'الصق رابط السلة المشتركة من شي إن (أو نص المشاركة الكامل):',
              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _shareCartController,
              style: const TextStyle(fontSize: 12),
              decoration: InputDecoration(
                hintText: 'https://m.shein.com/ar/cart/share/landing?...',
                isDense: true,
                filled: true,
                fillColor: T.elevated,
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            Obx(() {
              final bool online = ConnectivityService.online;
              return SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: (_importing || !online) ? null : _importSharedCart,
                style: FilledButton.styleFrom(
                  backgroundColor: _orange,
                ),
                child: _importing
                    ? SizedBox(
                        height: 18,
                        width: 18,
                        child: const CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        online ? 'بدء الاستيراد' : 'متوقف — لا يوجد إنترنت',
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
              ),
            );
            }),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        body: SafeArea(
          child: Obx(() {
            if (_cart.items.isEmpty) {
              return Column(
                children: <Widget>[
                  _Header(
                  count: _cart.items.length,
                  onRefresh: _refreshCart,
                  onClear: _clearCart,
                  onSelectAll: _toggleSelectAll,
                  allSelected: _selected.isNotEmpty &&
                      _selected.length == _cart.items.length,
                ),
                  const SizedBox(height: 8),
                  ShippingProgressBar(
                    subtotalSar: _cart.items
                        .where((e) => _selected.contains(e.lineId))
                        .fold<double>(0,
                            (a, e) => a + e.sourcePrice * e.quantity),
                    thresholdSar: Get.isRegistered<SettingsService>()
                        ? Get.find<SettingsService>()
                            .settings
                            .value
                            .freeShippingThresholdSar
                        : 300,
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 2),
                    child: BrandHeader(
                      title: 'سلة التسوق',
                      subtitle: '${_cart.items.length} عنصر · يمن سيلو',
                      compact: true,
                    ),
                  ),
                  _buildImportSheinCartButton(),
                  const Expanded(child: _EmptyCart()),
                ],
              );
            }

            return Column(
              children: <Widget>[
                _Header(
                  count: _cart.items.length,
                  onRefresh: _refreshCart,
                  onClear: _clearCart,
                  onSelectAll: _toggleSelectAll,
                  allSelected: _selected.isNotEmpty &&
                      _selected.length == _cart.items.length,
                ),
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                    children: <Widget>[
                      BrandHeader(
                        title: 'سلة التسوق',
                        subtitle:
                            '${_cart.items.length} عنصر · اختر منطقة التسعير ثم أكّد طلبك',
                        compact: true,
                      ),
                      const SizedBox(height: 12),
                      _SelectedSummary(cart: _cart),
                      const SizedBox(height: 10),
                      _buildImportSheinCartButton(),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: _importing ? null : _refreshPrices,
                          icon: const Icon(Icons.price_change_outlined, size: 17),
                          label: const Text('تحديث الأسعار من SHEIN',
                              style: TextStyle(fontSize: 11.5)),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: T.primary,
                            side: BorderSide(color: T.primary.withOpacity(.45)),
                            padding: const EdgeInsets.symmetric(vertical: 9),
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.tonalIcon(
                          onPressed: (_importing || _matchingScreenshot)
                              ? null
                              : _matchAppScreenshotPrices,
                          icon: _matchingScreenshot
                              ? const SizedBox(
                                  width: 15,
                                  height: 15,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.photo_camera_outlined, size: 17),
                          label: Text(
                            _matchingScreenshot
                                ? 'جارٍ مطابقة أسعار تطبيق شي إن...'
                                : 'مطابقة أسعار التطبيق بلقطة شاشة 📷',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFFECFDF5),
                            foregroundColor: const Color(0xFF065F46),
                            padding: const EdgeInsets.symmetric(vertical: 10),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      ..._cart.items.map(
                        (CartItem item) => Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: _CartLineTile(
                            item: item,
                            onQuantity: (int v) =>
                                _run(() => _cart.updateQuantity(item, v)),
                            onRemove: () => _run(() => _cart.remove(item)),
                            onEdit: () => _cart.startEditing(item),
                            onBrowse: () => _browseProduct(item),
                            onVariant: () => _editVariant(item),
                            onSimilar: () => _showSimilar(item),
                            selected: _isSelected(item),
                            onSelect: () => _toggleSelect(item),
                            onConfirmPrice: item.isAwaitingPriceConfirmation
                                ? () => _confirmItemPrice(item)
                                : null,
                          ),
                        ),
                      ),
                      const SizedBox(height: 6),
                      _RegionSelector(cart: _cart),
                      const SizedBox(height: 10),
                      _QuoteSummary(cart: _cart),
                      const SizedBox(height: 12),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: _openCommissionCalculator,
                          style: OutlinedButton.styleFrom(
                            foregroundColor: _purple,
                            side: const BorderSide(
                              color: _purple,
                              width: 1.5,
                            ),
                            padding: const EdgeInsets.symmetric(
                              vertical: 13,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          icon: const Icon(Icons.calculate, size: 20),
                          label: const Text(
                            '🧮 آلة حساب عمولة المندوب',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 14,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _shareCartToWhatsApp,
                          style: FilledButton.styleFrom(
                            backgroundColor: _green,
                            padding: const EdgeInsets.symmetric(
                              vertical: 13,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          icon: const Icon(Icons.share),
                          label: const Text(
                            'مشاركة السلة عبر واتساب',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 14,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      if (_selected.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Column(
                            children: <Widget>[
                              Row(
                                children: <Widget>[
                                  Expanded(
                                    child: OutlinedButton.icon(
                                      onPressed: _shareSelected,
                                      icon: const Icon(Icons.share, size: 18),
                                      label: Text(
                                        'مشاركة المحدد (${_selected.length})',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 13,
                                        ),
                                      ),
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: _green,
                                        side: const BorderSide(
                                          color: _green,
                                          width: 1.5,
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 12,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: OutlinedButton.icon(
                                      onPressed: _deleteSelected,
                                      icon: const Icon(
                                        Icons.delete_outline,
                                        size: 18,
                                      ),
                                      label: Text(
                                        'حذف المحدد (${_selected.length})',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.bold,
                                          fontSize: 13,
                                        ),
                                      ),
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: const Color(
                                          0xFFEF4444,
                                        ),
                                        side: const BorderSide(
                                          color: Color(0xFFEF4444),
                                          width: 1.5,
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 12,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      _CheckoutButton(cart: _cart),
                      const SizedBox(height: 8),
                      Text(
                        SelooConfig.priceDisclaimer,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 11,
                          color: Color(0xFF9CA3AF),
                          height: 1.5,
                        ),
                      ),
                      const SizedBox(height: 10),
                      _ContactBox(),
                    ],
                  ),
                ),
              ],
            );
          }),
        ),
      ),
    );
  }
}

// Header
class _Header extends StatelessWidget {
  const _Header({
    required this.count,
    required this.onRefresh,
    this.onClear,
    this.onSelectAll,
    this.allSelected = false,
  });

  final int count;
  final VoidCallback onRefresh;
  final VoidCallback? onClear;
  final VoidCallback? onSelectAll;
  final bool allSelected;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: T.card,
        border: Border(
          bottom: BorderSide(color: T.border),
        ),
      ),
      child: Row(
        children: <Widget>[
          Stack(
            clipBehavior: Clip.none,
            children: <Widget>[
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: T.soft,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.shopping_cart_outlined,
                  color: _purple,
                  size: 22,
                ),
              ),
              if (count > 0)
                Positioned(
                  top: -6,
                  right: -6,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFEF4444),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      '$count',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          if (onSelectAll != null && count > 0)
            IconButton(
              onPressed: onSelectAll,
              tooltip: allSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل',
              icon: Icon(
                allSelected
                    ? Icons.check_box
                    : Icons.check_box_outline_blank,
                color: _purple,
                size: 22,
              ),
            ),
          if (onClear != null && count > 0)
            IconButton(
              onPressed: onClear,
              tooltip: 'حذف كل السلة',
              icon: const Icon(
                Icons.delete_sweep_outlined,
                color: Color(0xFFEF4444),
                size: 22,
              ),
            ),
          IconButton(
            onPressed: onRefresh,
            tooltip: 'تحديث السلة',
            icon: const Icon(Icons.refresh, color: _purple, size: 22),
          ),
          const Spacer(),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: const <Widget>[
              Text(
                'يمن سيلو',
                style: TextStyle(
                  fontWeight: FontWeight.w900,
                  fontSize: 15,
                  color: _purple,
                ),
              ),
              Text(
                'YEMEN SELOO',
                style: TextStyle(
                  fontSize: 8,
                  letterSpacing: 2,
                  color: _purple,
                ),
              ),
            ],
          ),
          const SizedBox(width: 8),
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
              color: T.soft,
              borderRadius: BorderRadius.circular(8),
            ),
            child: const Icon(
              Icons.storefront,
              color: _purple,
              size: 20,
            ),
          ),
        ],
      ),
    );
  }
}

// Cart line
class _CartLineTile extends StatelessWidget {
  const _CartLineTile({
    required this.item,
    required this.onQuantity,
    required this.onRemove,
    required this.onEdit,
    required this.onBrowse,
    required this.selected,
    required this.onSelect,
    required this.onVariant,
    required this.onSimilar,
    this.onConfirmPrice,
  });

  final CartItem item;
  final ValueChanged<int> onQuantity;
  final VoidCallback onRemove;
  final VoidCallback onEdit;
  final VoidCallback onBrowse;
  final bool selected;
  final VoidCallback onSelect;
  final VoidCallback onVariant;
  final VoidCallback onSimilar;
  final VoidCallback? onConfirmPrice;

  /// سعر المنتج بعملة المنطقة المختارة — يتغير تلقائياً مع تغيير المنطقة
  String _localPrice(CartItem item) {
    if (item.exchangeRate <= 1.0) {
      return 'SAR ${item.sourcePrice.toStringAsFixed(2)}';
    }
    return '${item.unitPriceLocal.toStringAsFixed(0)} ر.ي';
  }

  /// ضغطة طويلة على الصورة تكشف رابطها — للتشخيص فقط
  void _showImageDebug(BuildContext context) {
    showDialog<void>(
      context: context,
      builder: (BuildContext ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('رابط صورة المنتج'),
          content: SingleChildScrollView(
            child: SelectableText(
              item.imageUrl.isEmpty ? '(فارغ)' : item.imageUrl,
              style: const TextStyle(fontSize: 12),
            ),
          ),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('إغلاق'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: _border, width: 1.2),
      ),
      child: Column(
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(top: 26, left: 2),
                child: Checkbox(
                  value: selected,
                  activeColor: _purple,
                  onChanged: (_) => onSelect(),
                ),
              ),
              GestureDetector(
                onTap: onBrowse,
                onLongPress: () => _showImageDebug(context),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: SizedBox(
                    width: 76,
                    height: 76,
                    child: _ProductImage(url: item.imageUrl),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        IconButton(
                          onPressed: onRemove,
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(),
                          icon: const Icon(
                            Icons.delete_outline,
                            color: Color(0xFFEF4444),
                            size: 20,
                          ),
                        ),
                        const Spacer(),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: <Widget>[
                            Text(
                              _localPrice(item),
                              style: const TextStyle(
                                color: _purple,
                                fontWeight: FontWeight.bold,
                                fontSize: 14,
                              ),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                if (item.hasDiscount) ...[
                                  Text(
                                    'SAR ${item.retailPriceSar.toStringAsFixed(2)}',
                                    style: TextStyle(
                                      color: T.muted,
                                      fontSize: 10,
                                      decoration: TextDecoration.lineThrough,
                                    ),
                                  ),
                                  const SizedBox(width: 4),
                                ],
                                Text(
                                  'SAR ${item.sourcePrice.toStringAsFixed(2)}',
                                  style: TextStyle(
                                    color: T.muted,
                                    fontSize: 10,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      item.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 13.5,
                        color: T.text,
                        height: 1.4,
                      ),
                    ),
                    CartPriceSourceChip(item: item, onConfirmPriceTap: onConfirmPrice),
                    if (item.isLimitedStock)
                      Padding(
                        padding: const EdgeInsets.only(top: 5),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: T.danger.withOpacity(0.12),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: T.danger.withOpacity(0.55)),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.local_fire_department_rounded,
                                  size: 13, color: T.danger),
                              const SizedBox(width: 4),
                              Text(
                                'الكمية محدودة / أوشكت على النفاد',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w900,
                                  color: T.danger,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    if (item.isNonRefundable)
                      Padding(
                        padding: const EdgeInsets.only(top: 5),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: T.warning.withOpacity(0.12),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: T.warning.withOpacity(0.45)),
                          ),
                          child: Text(
                            'غير قابل للاسترداد (${item.effectiveNonRefundableReason})',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              color: T.warning,
                            ),
                          ),
                        ),
                      ),
                    if (item.color.isNotEmpty || item.size.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 5),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: <Widget>[
                            if (item.color.isNotEmpty)
                              InkWell(
                                onTap: onVariant,
                                borderRadius: BorderRadius.circular(20),
                                child: _InfoChip(
                                  label: 'اللون',
                                  value: item.color,
                                  color: _purple,
                                  swatchColor: _cartColorFromName(item.color),
                                ),
                              ),
                            if (item.size.isNotEmpty)
                              InkWell(
                                onTap: onVariant,
                                borderRadius: BorderRadius.circular(20),
                                child: _InfoChip(
                                  label: 'المقاس',
                                  value: item.size,
                                  color: _orange,
                                ),
                              ),
                            InkWell(
                              onTap: onVariant,
                              borderRadius: BorderRadius.circular(20),
                              child: _InfoChip(
                                label: 'تعديل',
                                value: 'اللون/المقاس',
                                color: T.primary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    if (item.options.entries.any((e) => !e.key.startsWith('_')))
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: item.options.entries
                              .where((MapEntry<String, String> e) => !e.key.startsWith('_'))
                              .map(
                                (MapEntry<String, String> e) => _InfoChip(
                                  label: e.key,
                                  value: e.value,
                                  color: const Color(0xFF10B981),
                                ),
                              )
                              .toList(),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: <Widget>[
              _QuantityButton(
                icon: Icons.remove,
                enabled: item.quantity > 1,
                onTap: () => onQuantity(item.quantity - 1),
              ),
              const SizedBox(width: 12),
              Text(
                '${item.quantity}',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 16,
                ),
              ),
              const SizedBox(width: 12),
              _QuantityButton(
                icon: Icons.add,
                enabled:
                    item.quantity < SelooConfig.maxQuantityPerLine,
                onTap: () => onQuantity(item.quantity + 1),
              ),
              const Spacer(),
              TextButton.icon(
                onPressed: onSimilar,
                style: TextButton.styleFrom(
                  foregroundColor: T.primary,
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  minimumSize: const Size(0, 32),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                icon: const Icon(Icons.auto_awesome_outlined, size: 15),
                label: const Text('منتجات مشابهة',
                    style: TextStyle(fontSize: 10.5)),
              ),
              IconButton(
                onPressed: onEdit,
                icon: const Icon(
                  Icons.edit_outlined,
                  color: _orange,
                  size: 20,
                ),
                tooltip: 'تعديل',
              ),
            ],
          ),
        ],
      ),
    );
  }
}

Color? _cartColorFromName(String raw) {
  final s = raw.trim().toLowerCase();
  if (s.isEmpty) return null;
  if (s.contains('أسود') || s.contains('اسود') || s.contains('black')) return const Color(0xFF111827);
  if (s.contains('أبيض') || s.contains('ابيض') || s.contains('white')) return const Color(0xFFF9FAFB);
  if (s.contains('أحمر') || s.contains('احمر') || s.contains('red')) return const Color(0xFFDC2626);
  if (s.contains('عنابي') || s.contains('burgundy') || s.contains('maroon')) return const Color(0xFF881337);
  if (s.contains('أزرق') || s.contains('ازرق') || s.contains('blue')) return const Color(0xFF2563EB);
  if (s.contains('كحلي') || s.contains('navy')) return const Color(0xFF1E3A8A);
  if (s.contains('سماوي') || s.contains('sky')) return const Color(0xFF38BDF8);
  if (s.contains('أخضر') || s.contains('اخضر') || s.contains('green')) return const Color(0xFF16A34A);
  if (s.contains('زيتي') || s.contains('olive') || s.contains('khaki')) return const Color(0xFF65A30D);
  if (s.contains('أصفر') || s.contains('اصفر') || s.contains('yellow')) return const Color(0xFFEAB308);
  if (s.contains('برتقالي') || s.contains('orange')) return const Color(0xFFF97316);
  if (s.contains('وردي') || s.contains('زهري') || s.contains('pink')) return const Color(0xFFEC4899);
  if (s.contains('بنفسجي') || s.contains('موف') || s.contains('purple')) return const Color(0xFF7C3AED);
  if (s.contains('بيج') || s.contains('كريمي') || s.contains('beige') || s.contains('cream')) return const Color(0xFFD6C29F);
  if (s.contains('بني') || s.contains('brown') || s.contains('coffee')) return const Color(0xFF78350F);
  if (s.contains('رمادي') || s.contains('رصاصي') || s.contains('grey') || s.contains('gray')) return const Color(0xFF6B7280);
  if (s.contains('ذهبي') || s.contains('gold')) return const Color(0xFFD4AF37);
  if (s.contains('فضي') || s.contains('silver')) return const Color(0xFFCBD5E1);
  return null;
}

class _InfoChip extends StatelessWidget {
  const _InfoChip({
    required this.label,
    required this.value,
    required this.color,
    this.swatchColor,
  });

  final String label;
  final String value;
  final Color color;
  final Color? swatchColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withOpacity(0.10),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withOpacity(0.3)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (swatchColor != null) ...[
            Container(
              width: 10,
              height: 10,
              decoration: BoxDecoration(
                color: swatchColor,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.black26, width: 0.7),
              ),
            ),
            const SizedBox(width: 4),
          ],
          Text(
            '$label: ',
            style: TextStyle(
              fontSize: 10.5,
              color: color,
              fontWeight: FontWeight.w600,
            ),
          ),
          Text(
            value,
            style: TextStyle(
              fontSize: 11,
              color: color,
              fontWeight: FontWeight.bold,
            ),
          ),
        ],
      ),
    );
  }
}

class _ProductImage extends StatefulWidget {
  const _ProductImage({required this.url});

  final String url;

  /// يصلح الروابط القديمة المخزّنة بصيغة نسبية (بلا https) فلا تظهر صورتها
  static String _absolute(String raw) {
    String u = raw.trim().replaceAll(' ', '');
    if (u.isEmpty) return '';

    final int lastScheme = u.lastIndexOf('http');
    if (lastScheme > 0) u = u.substring(lastScheme);

    if (u.startsWith('//')) u = 'https:$u';
    if (!u.startsWith('http')) {
      u = u.startsWith('/')
          ? 'https://img.ltwebstatic.com$u'
          : 'https://img.ltwebstatic.com/$u';
    }
    return u;
  }

  /// البديل: لو فشلت الصورة نجرّب النسخة الكبيرة ثم المصغّرة
  static String _variant(String src, int step) {
    if (step == 0) return src;
    if (step == 1) {
      // نزيل لاحقة التصغير => الصورة الكبيرة
      return src
          .replaceAllMapped(
            RegExp(r'_thumbnail_\d+x\d+(?=\.(?:jpg|jpeg|png|webp))',
                caseSensitive: false),
            (Match _) => '',
          )
          .replaceAllMapped(
            RegExp(r'_thumbnail(?=\.(?:jpg|jpeg|png|webp))', caseSensitive: false),
            (Match _) => '',
          );
    }
    // الخطوة الثانية: نعيد المصغّرة (أخف وأسرع)
    if (src.contains('_thumbnail')) return src;
    return src.replaceAllMapped(
      RegExp(r'\.(jpg|jpeg|png|webp)$', caseSensitive: false),
      (Match m) => '_thumbnail_405x552.${m.group(1)}',
    );
  }

  @override
  State<_ProductImage> createState() => _ProductImageState();
}

class _ProductImageState extends State<_ProductImage> {
  int _step = 0;

  /// الصورة الكبيرة تُطلب دائماً؛ وفي الوقت نفسه تُعرض المصغّرة فوراً
  /// حتى لا يبقى المربّع فارغاً على الشبكة الضعيفة.
  static const Map<String, String> _headers = <String, String>{
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13; SM-G991B) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/120.0.0.0 Mobile Safari/537.36',
    'Referer': 'https://m.shein.com/',
    'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  };

  @override
  void didUpdateWidget(covariant _ProductImage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url) _step = 0;
  }

  void _next() {
    if (_step >= 2) return;
    if (!mounted) return;
    setState(() => _step += 1);
  }

  /// نسخة مصغّرة تُحمّل بسرعة (نفس المسار + لاحقة التصغير)
  String _thumbOf(String src) {
    if (src.contains('_thumbnail')) return src;
    return src.replaceAllMapped(
      RegExp(r'\.(jpg|jpeg|png|webp)$', caseSensitive: false),
      (Match m) => '_thumbnail_405x552.${m.group(1)}',
    );
  }

  Widget _spinner() => Container(
        color: T.soft,
        child: const Center(
          child: SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2, color: _purple),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final String base = _ProductImage._absolute(widget.url);
    if (base.isEmpty) return _placeholder();

    final String src = _ProductImage._variant(base, _step);
    final String thumb = _thumbOf(src);
    final bool hasThumb = thumb != src;

    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        // 1) المصغّرة أولاً: تظهر خلال أجزاء من الثانية
        if (hasThumb)
          CachedNetworkImage(
            imageUrl: thumb,
            fit: BoxFit.cover,
            httpHeaders: _headers,
            fadeInDuration: const Duration(milliseconds: 120),
            memCacheWidth: 200,
            placeholder: (_, __) => _spinner(),
            errorWidget: (_, __, ___) => Container(color: T.soft),
          ),
        // 2) الكبيرة فوقها وتحل مكانها عند الجاهزية
        CachedNetworkImage(
          key: ValueKey<String>(src),
          imageUrl: src,
          fit: BoxFit.cover,
          httpHeaders: _headers,
          fadeInDuration: const Duration(milliseconds: 180),
          placeholder: (_, __) => const SizedBox.shrink(),
          errorWidget: (_, __, ___) {
            if (_step < 2) {
              WidgetsBinding.instance.addPostFrameCallback((_) => _next());
            }
            return const SizedBox.shrink();
          },
        ),
      ],
    );
  }

  Widget _placeholder() => Container(
        color: T.soft,
        child: const Icon(
          Icons.image_outlined,
          color: _purple,
          size: 32,
        ),
      );
}

class _QuantityButton extends StatelessWidget {
  const _QuantityButton({
    required this.icon,
    required this.enabled,
    required this.onTap,
  });

  final IconData icon;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: enabled ? onTap : null,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(
          color: enabled ? T.soft : T.border,
          shape: BoxShape.circle,
        ),
        child: Icon(
          icon,
          size: 18,
          color: enabled ? _purple : const Color(0xFFD1D5DB),
        ),
      ),
    );
  }
}

class _RegionSelector extends StatelessWidget {
  const _RegionSelector({required this.cart});

  final CartCounter cart;

  void _pick(String r, AppCurrency curr) {
    cart.setRegion(r);
    if (Get.isRegistered<SettingsService>()) {
      Get.find<SettingsService>().setCurrency(curr);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final String current = cart.region.value;
      final sf = Get.isRegistered<SettingsService>()
          ? Get.find<SettingsService>().settings.value
          : null;
      final rN = (sf?.rateNorth ?? 140).toStringAsFixed(0);
      final rS = (sf?.rateSouth ?? 413).toStringAsFixed(0);
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: T.soft,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: T.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(Icons.currency_exchange, color: T.primary, size: 18),
                const SizedBox(width: 6),
                Text(
                  'عملة العرض ومنطقة التسعير',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: T.primary,
                    fontSize: 13,
                  ),
                ),
                const Spacer(),
                InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () async {
                    final n = await cart.syncCartWithCatalog();
                    Get.snackbar(
                      'مزامنة الأسعار',
                      n > 0 ? 'تم تحديث أسعار $n قطعة ✓' : 'كل الأسعار محدثة ✓',
                      snackPosition: SnackPosition.BOTTOM,
                    );
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: T.primary.withOpacity(.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.sync, size: 13, color: T.primary),
                        const SizedBox(width: 4),
                        Text('مزامنة الأسعار',
                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: T.primary)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: <Widget>[
                Expanded(
                  child: _RegionButton(
                    label: 'سعودي\nSAR',
                    active: current == 'saudi',
                    onTap: () => _pick('saudi', AppCurrency.sar),
                  ),
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: _RegionButton(
                    label: 'دولار\nUSD',
                    active: current == 'usd',
                    onTap: () => _pick('usd', AppCurrency.usd),
                  ),
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: _RegionButton(
                    label: 'شمال\n$rN',
                    active: current == 'north',
                    onTap: () => _pick('north', AppCurrency.north),
                  ),
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: _RegionButton(
                    label: 'جنوب\n$rS',
                    active: current == 'south',
                    onTap: () => _pick('south', AppCurrency.south),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    });
  }
}

class _RegionButton extends StatelessWidget {
  const _RegionButton({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        padding: const EdgeInsets.symmetric(vertical: 9),
        decoration: BoxDecoration(
          color: active ? _purple : T.card,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: active ? _purple : T.border),
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          style: TextStyle(
            color: active ? Colors.white : T.text,
            fontWeight: FontWeight.bold,
            fontSize: 11.5,
            height: 1.3,
          ),
        ),
      ),
    );
  }
}

class _QuoteSummary extends StatelessWidget {
  const _QuoteSummary({required this.cart});

  final CartCounter cart;

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final CartQuote? q = cart.quote.value;

      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: T.soft,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: _border),
        ),
        child: q == null
            ? const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: LinearProgressIndicator(color: _purple),
              )
            : Column(
                children: <Widget>[
                  _row('📦 عدد الأسطر', '${q.linesCount}'),
                  const SizedBox(height: 8),
                  _row('🔢 عدد القطع', '${q.unitsCount}'),
                  const Divider(height: 20),
                  _row(
                    'إجمالي المنتجات',
                    'SAR ${(q.itemsSubtotalLocal / q.exchangeRate).toStringAsFixed(2)}',
                  ),
                  const SizedBox(height: 8),
                  _row(
                    'رسوم الخدمة',
                    'SAR ${(q.serviceFeeLocal / q.exchangeRate).toStringAsFixed(2)}',
                  ),
                  const SizedBox(height: 8),
                  _row(
                    'الشحن',
                    'SAR ${(q.shippingLocal / q.exchangeRate).toStringAsFixed(2)}',
                  ),
                  const Divider(height: 20),
                  _row(
                    'العملة',
                    cart.region.value == 'usd'
                        ? 'دولار أمريكي USD (1 USD = 3.75 ر.س)'
                        : (q.exchangeRate <= 1.0
                            ? 'ريال سعودي SAR'
                            : '${q.exchangeRate.toStringAsFixed(0)} ر.ي لكل SAR'),
                  ),
                  const SizedBox(height: 8),
                  _row(
                    cart.region.value == 'usd'
                        ? 'الإجمالي (دولار)'
                        : (q.exchangeRate <= 1.0
                            ? 'الإجمالي (سعودي)'
                            : 'الإجمالي بالريال اليمني'),
                    cart.region.value == 'usd'
                        ? '${q.grandTotalLocal.toStringAsFixed(2)} USD'
                        : (q.exchangeRate <= 1.0
                            ? 'SAR ${q.grandTotalLocal.toStringAsFixed(2)}'
                            : '${q.grandTotalLocal.toStringAsFixed(0)} ر.ي'),
                    emphasize: true,
                  ),
                  if (Get.isRegistered<SettingsService>()) ...[
                    const Divider(height: 20),
                    Builder(builder: (_) {
                      final totalSar = q.exchangeRate > 0 ? q.grandTotalLocal / q.exchangeRate : 0.0;
                      final m = Get.find<SettingsService>().matrix(totalSar);
                      return Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: T.card,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: T.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'مصفوفة التسعير (سعودي / دولار ← شمال / جنوب)',
                              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: T.primary),
                            ),
                            const SizedBox(height: 6),
                            _row('🇸🇦 سعودي', '${m.sar.toStringAsFixed(2)} ر.س'),
                            _row('🇺🇸 دولار (÷ 3.75)', '${m.usd.toStringAsFixed(2)} USD'),
                            const SizedBox(height: 4),
                            _row('شمال × سعر السعودي (${m.rateNorth.toStringAsFixed(0)})', '${m.northFromSar.toStringAsFixed(0)} ر.ي'),
                            _row('شمال × سعر الدولار (${m.usdRateNorth.toStringAsFixed(0)})', '${m.northFromUsd.toStringAsFixed(0)} ر.ي'),
                            const SizedBox(height: 4),
                            _row('جنوب × سعر السعودي (${m.rateSouth.toStringAsFixed(0)})', '${m.southFromSar.toStringAsFixed(0)} ر.ي'),
                            _row('جنوب × سعر الدولار (${m.usdRateSouth.toStringAsFixed(0)})', '${m.southFromUsd.toStringAsFixed(0)} ر.ي'),
                          ],
                        ),
                      );
                    }),
                  ],
                  if (cart.items.any((e) => e.nonRefundable)) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(9),
                      decoration: BoxDecoration(
                        color: T.warning.withOpacity(.14),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: T.warning.withOpacity(.45)),
                      ),
                      child: Row(
                        children: [
                          Icon(Icons.warning_amber_rounded, size: 16, color: T.warning),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              'تنبيه: تحتوي السلة على ${cart.items.where((e) => e.nonRefundable).length} قطعة غير قابلة للاسترداد.',
                              style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: T.text),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                ],
              ),
      );
    });
  }

  Widget _row(
    String label,
    String value, {
    bool emphasize = false,
  }) {
    return Row(
      children: <Widget>[
        Expanded(
          child: Text(
            label,
            style: TextStyle(
              color: emphasize ? _purple : T.text,
              fontWeight:
                  emphasize ? FontWeight.w900 : FontWeight.w500,
              fontSize: emphasize ? 15 : 13,
            ),
          ),
        ),
        Text(
          value,
          style: TextStyle(
            color: emphasize ? _purple : T.text,
            fontWeight:
                emphasize ? FontWeight.w900 : FontWeight.w600,
            fontSize: emphasize ? 15 : 13,
          ),
        ),
      ],
    );
  }
}

class _CheckoutButton extends StatelessWidget {
  const _CheckoutButton({required this.cart});

  final CartCounter cart;

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final bool hasItems = cart.quote.value != null && cart.items.isNotEmpty;
      final bool needsMatch =
          CartScreenshotPriceSyncService.hasUnmatchedSheinItems(cart.items);

      return SizedBox(
        width: double.infinity,
        child: FilledButton(
          onPressed: !hasItems
              ? null
              : () async {
                  if (needsMatch) {
                    Get.snackbar(
                      'خطوة إلزامية',
                      'يجب رفع 1 إلى 5 لقطات شاشة من تطبيق SHEIN قبل إتمام الطلب',
                    );
                    await Get.to(
                      () => const AppPriceMatchScreen(mandatoryPostImport: true),
                    );
                    await cart.onItemAdded();
                    await cart.refreshQuote();
                    return;
                  }
                  Get.toNamed('/checkoutScreen');
                },
          style: FilledButton.styleFrom(
            backgroundColor: needsMatch ? const Color(0xFFD97706) : _purple,
            padding: const EdgeInsets.symmetric(vertical: 15),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
          child: Text(
            needsMatch
                ? 'مطابقة أسعار التطبيق أولاً (إلزامي)'
                : 'الانتقال لتأكيد الطلب',
            style: const TextStyle(
              fontWeight: FontWeight.bold,
              fontSize: 15,
            ),
          ),
        ),
      );
    });
  }
}

class _ContactBox extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: T.soft,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: _border),
      ),
      child: Column(
        children: <Widget>[
          const Text(
            '📞 للتواصل معنا',
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.bold,
              color: _purple,
            ),
          ),
          SizedBox(height: 6),
          Text(
            'الأساسي: $_primaryPhone',
            style: TextStyle(
              fontSize: 12.5,
              color: T.text,
              fontWeight: FontWeight.w600,
            ),
          ),
          SizedBox(height: 2),
          Text(
            'البديل: $_backupPhone',
            style: TextStyle(
              fontSize: 12,
              color: T.muted,
            ),
          ),
        ],
      ),
    );
  }
}

class _EmptyCart extends StatelessWidget {
  const _EmptyCart();

  @override
  Widget build(BuildContext context) {
    return Obx(() => Container(
          margin: const EdgeInsets.all(12),
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            color: T.card,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: T.border),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Container(
                width: 76,
                height: 76,
                decoration: BoxDecoration(
                  color: T.soft,
                  shape: BoxShape.circle,
                  border: Border.all(color: T.softBorder),
                ),
                child: Icon(
                  Icons.shopping_bag_outlined,
                  size: 38,
                  color: T.primary,
                ),
              ),
              const SizedBox(height: 12),
              Text(
                'سلتك فارغة. تصفّح SHEIN وأضف ما يعجبك.',
                textAlign: TextAlign.center,
                style: TextStyle(
                    fontSize: 12.5, height: 1.6, color: T.text),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: T.primary,
                    foregroundColor: T.dark ? const Color(0xFF1B1035) : Colors.white,
                  ),
                  onPressed: () => Get.find<MainTabController>().goToShein(),
                  icon: const Icon(Icons.storefront_outlined, size: 18),
                  label: const Text('تصفّح SHEIN'),
                ),
              ),
            ],
          ),
        ));
  }
}

/// شريط تقدم الشحن المجاني المتدرج.
class ShippingProgressBar extends StatelessWidget {
  const ShippingProgressBar({super.key, required this.subtotalSar, required this.thresholdSar});

  final double subtotalSar;
  final double thresholdSar;

  @override
  Widget build(BuildContext context) {
    final double target = thresholdSar <= 0 ? 0 : thresholdSar;
    final double ratio =
        target <= 0 ? 1 : (subtotalSar / target).clamp(0.0, 1.0);
    final bool done = target <= 0 || subtotalSar >= target;
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 10, 12, 4),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: T.soft,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: T.softBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(done ? Icons.local_shipping : Icons.local_shipping_outlined,
                  size: 16, color: done ? AppColors.success : T.primary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  done
                      ? 'مبروك! شحن طلبك مجاني'
                      : 'أضف ${(target - subtotalSar).toStringAsFixed(2)} ر.س للشحن المجاني',
                  style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w800,
                      color: T.text),
                ),
              ),
              Text('${(ratio * 100).round()}%',
                  style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w900,
                      color: T.primary)),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(20),
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 7,
              backgroundColor: T.border,
              valueColor: AlwaysStoppedAnimation<Color>(
                done ? AppColors.success : T.primary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}


/// ملخص القطع المحددة فقط: الإجمالي الصافي وشريط التقدم نحو الشحن المجاني.
class _SelectedSummary extends StatelessWidget {
  const _SelectedSummary({required this.cart});

  final CartCounter cart;

  @override
  Widget build(BuildContext context) {
    return Obx(() {
      final sel = cart.selectedItems;
      final sar = sel.fold<double>(0, (a, e) => a + e.sourcePrice * e.quantity);
      final local =
          sel.fold<double>(0, (a, e) => a + e.unitPriceLocal * e.quantity);
      final threshold = Get.isRegistered<SettingsService>()
          ? Get.find<SettingsService>().settings.value.freeShippingThresholdSar
          : 300;
      final progress = threshold <= 0 ? 1.0 : (sar / threshold).clamp(0.0, 1.0);
      final remaining = (threshold - sar).clamp(0.0, threshold);
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: T.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: T.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(Icons.check_circle_outline, size: 16, color: T.primary),
                const SizedBox(width: 6),
                Text('المحدد للفاتورة: ${sel.length} قطعة',
                    style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: T.text)),
                const Spacer(),
                Text('${sar.toStringAsFixed(2)} ر.س',
                    style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        color: T.primary)),
              ],
            ),
            if (local > 0) ...[
              const SizedBox(height: 2),
              Text('ما يعادلها: ${local.toStringAsFixed(0)}',
                  style: TextStyle(fontSize: 10.5, color: T.muted)),
            ],
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 7,
                backgroundColor: T.border,
                color: T.primary,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              remaining <= 0
                  ? 'أهلية الشحن المجاني والدفع الآجل 50% مؤكدة لهذه القطع'
                  : 'أضف ${remaining.toStringAsFixed(0)} ر.س من المحدد للشحن المجاني',
              style: TextStyle(
                  fontSize: 10.5,
                  color: remaining <= 0 ? T.success : T.muted),
            ),
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  minimumSize: const Size(0, 28),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: () => ContactSupportSheet.show(
                  context,
                  initialMessage: 'أحتاج مساعدة بخصوص السلة الحالية',
                ),
                icon: Icon(Icons.support_agent_rounded, size: 15, color: T.primary),
                label: Text(
                  '💬 تواصل مع الدعم',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: T.primary),
                ),
              ),
            ),
          ],
        ),
      );
    });
  }
}
