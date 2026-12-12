import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../core/dev/shein_probe_flag.dart';
import '../../v3/screens/shein_probe_screen.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/routes/app_routes.dart';
import '../../../core/theme/app_theme.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import '../../v3/services/cart_screenshot_price_sync_service.dart';

/// الشاشة الإجبارية بعد استيراد سلة SHEIN لمطابقة أسعار تطبيق شي إن الحقيقية
/// عبر رفع 1 إلى 5 لقطات شاشة مصغّرة (1080px) إلى الخادم.
class AppPriceMatchScreen extends StatefulWidget {
  const AppPriceMatchScreen({
    super.key,
    this.mandatoryPostImport = true,
    this.service,
  });

  final bool mandatoryPostImport;
  final CartScreenshotPriceSyncService? service;

  @override
  State<AppPriceMatchScreen> createState() => _AppPriceMatchScreenState();
}

class _AppPriceMatchScreenState extends State<AppPriceMatchScreen> {
  static const MethodChannel _sheinProbeChannel =
      MethodChannel('shein_probe');

  late final CartScreenshotPriceSyncService _syncService;
  final List<({XFile file, Uint8List bytes})> _selectedImages =
      <({XFile file, Uint8List bytes})>[];
  List<CartItem> _cartItems = <CartItem>[];

  bool _picking = false;
  bool _analyzing = false;
  String _stageMessage = '';
  String _errorMessage = '';
  CartScreenshotPriceSyncResult? _result;

  bool get _hasCompletedServerMatch {
    if (_result != null && _result!.matchedItems.isNotEmpty) return true;
    return _cartItems.isNotEmpty &&
        !CartScreenshotPriceSyncService.hasUnmatchedSheinItems(_cartItems);
  }

  @override
  void initState() {
    super.initState();
    _syncService = widget.service ?? CartScreenshotPriceSyncService();
    _reloadCart();
  }

  void _reloadCart() {
    final List<CartItem> loaded = SelooCartService().loadItems();
    if (!mounted) return;
    setState(() {
      _cartItems = loaded;
    });
  }

  Future<void> _openInNativeSheinApp() async {
    String url = '';
    try {
      url = (GetStorage().read('seloo_last_share_url') ?? '').toString().trim();
    } catch (_) {}
    if (url.isEmpty) url = 'https://m.shein.com/ar/';
    final Uri? uri = Uri.tryParse(url);
    if (uri == null) return;
    // أولوية لتطبيق SHEIN الحقيقي، فسعر التطبيق يختلف عن سعر الويب.
    try {
      final bool opened = await _sheinProbeChannel.invokeMethod<bool>(
            'openSheinWithLink',
            <String, dynamic>{'url': url},
          ) ??
          false;
      if (opened) return;
    } catch (_) {}
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      Get.snackbar('تنبيه', 'افتح تطبيق SHEIN يدوياً والتقط لقطات شاشة للسلة');
    }
  }

  Future<void> _pickImages() async {
    if (_picking || _analyzing) return;
    setState(() {
      _picking = true;
      _errorMessage = '';
    });
    try {
      final int remainingSlots =
          (CartScreenshotPriceSyncService.maxImages - _selectedImages.length)
              .clamp(1, CartScreenshotPriceSyncService.maxImages);
      final List<XFile> picked =
          await _syncService.pickResizedScreenshots(maxCount: remainingSlots);
      if (picked.isEmpty) return;
      final List<({XFile file, Uint8List bytes})> added =
          <({XFile file, Uint8List bytes})>[];
      for (final XFile f in picked) {
        final Uint8List b = await f.readAsBytes();
        added.add((file: f, bytes: b));
      }
      if (!mounted) return;
      setState(() {
        _selectedImages.addAll(added);
        if (_selectedImages.length > CartScreenshotPriceSyncService.maxImages) {
          _selectedImages.removeRange(
            CartScreenshotPriceSyncService.maxImages,
            _selectedImages.length,
          );
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _errorMessage = 'تعذر اختيار الصور: $e';
      });
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _runServerMatch() async {
    if (_analyzing) return;
    if (_selectedImages.isEmpty) {
      setState(() {
        _errorMessage = 'اختر من 1 إلى 5 لقطات شاشة لسلة تطبيق SHEIN أولاً.';
      });
      return;
    }

    if (FirebaseAuth.instance.currentUser == null) {
      await Get.toNamed(AppRoutes.login);
      if (FirebaseAuth.instance.currentUser == null) {
        if (!mounted) return;
        setState(() {
          _errorMessage = 'يجب تسجيل الدخول لإرسال اللقطات وإكمال المطابقة.';
        });
        return;
      }
    }

    final List<ScreenshotSyncTargetItem> targets = _cartItems
        .map(ScreenshotSyncTargetItem.fromCartItem)
        .toList();
    if (targets.isEmpty) {
      setState(() {
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    setState(() {
      _analyzing = true;
      _errorMessage = '';
      _stageMessage = 'جارٍ تجهيز ورفع لقطات الشاشة إلى الخادم...';
    });

    try {
      final CartScreenshotPriceSyncResult res =
          await _syncService.uploadAndMatchFiles(
        files: _selectedImages.map((e) => e.file).toList(),
        targets: targets,
        onProgress: (String msg) {
          if (!mounted) return;
          setState(() => _stageMessage = msg);
        },
      );
      if (!mounted) return;
      _reloadCart();
      setState(() {
        _result = res;
        _stageMessage = '';
        if (!res.success) {
          _errorMessage = res.message;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _stageMessage = '';
        _errorMessage = 'فشلت مطابقة الأسعار من الخادم: $e';
      });
    } finally {
      if (mounted) setState(() => _analyzing = false);
    }
  }

  Future<void> _confirmSingleItem(String lineId) async {
    final bool ok = await _syncService.confirmPendingItemPrice(lineId: lineId);
    if (!ok || !mounted) return;
    _reloadCart();
    Get.snackbar('تم التأكيد ✓', 'تم تأكيد السعر وإضافته بشارة المطابقة.');
  }

  Future<void> _confirmAllPending() async {
    final int count = await _syncService.confirmAllPendingItems();
    if (!mounted) return;
    _reloadCart();
    if (count > 0) {
      Get.snackbar('تم التأكيد ✓', 'تم تأكيد أسعار $count قطعة بضغطة واحدة.');
    }
  }

  Future<void> _finishAndContinue() async {
    if (Get.isRegistered<CartCounter>()) {
      await Get.find<CartCounter>().onItemAdded();
      await Get.find<CartCounter>().refreshQuote();
    }
    if (!mounted) return;
    Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final bool canProceed = _hasCompletedServerMatch;
    final double webTotal = _cartItems.fold<double>(
      0,
      (double sum, CartItem it) => sum + it.effectiveWebPrice * it.quantity,
    );
    final double approvedTotal = _cartItems.fold<double>(
      0,
      (double sum, CartItem it) => sum + it.sourcePrice * it.quantity,
    );
    final int pendingCount =
        _cartItems.where((CartItem it) => it.isAwaitingPriceConfirmation).length;

    return PopScope(
      canPop: !widget.mandatoryPostImport || canProceed,
      onPopInvokedWithResult: (bool didPop, dynamic _) {
        if (didPop) return;
        Get.snackbar(
          'خطوة إلزامية',
          'لا يمكن تخطي مطابقة أسعار تطبيق SHEIN — ارفع 1 إلى 5 لقطات شاشة لإتمام الطلب.',
          duration: const Duration(seconds: 4),
        );
      },
      child: Directionality(
        textDirection: TextDirection.rtl,
        child: Scaffold(
          backgroundColor: T.bg,
          appBar: AppBar(
            automaticallyImplyLeading: !widget.mandatoryPostImport || canProceed,
            title: const Text('مطابقة أسعار تطبيق SHEIN'),
            centerTitle: true,
          ),
          body: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 110),
            children: <Widget>[
              // بطاقة التوضيح الإلزامية
              Container(
                padding: const EdgeInsets.all(14),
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
                        Icon(Icons.verified_user_outlined, color: T.primary),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'اعتماد السعر الحقيقي من تطبيق SHEIN (إلزامي)',
                            style: TextStyle(
                              fontWeight: FontWeight.w900,
                              fontSize: 14,
                              color: T.text,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'أسعار صفحة الويب قد تختلف عن أسعار تطبيق SHEIN. '
                      'ارفع من 1 إلى 5 لقطات شاشة لسلّتك داخل تطبيق SHEIN ليقوم الخادم باعتماد السعر الحقيقي لكل قطعة تلقائياً.',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: T.muted,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: _analyzing ? null : _openInNativeSheinApp,
                        icon: const Icon(Icons.open_in_new, size: 17),
                        label: const Text(
                          'فتح السلة في تطبيق SHEIN لأخذ لقطات شاشة',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ),
                    if (kSheinProbeEnabled)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: TextButton.icon(
                          onPressed: () {
                            Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) => const SheinProbeScreen(),
                              ),
                            );
                          },
                          icon: const Icon(Icons.sensors, size: 16),
                          label: const Text(
                            'تشخيص قراءة شاشة شي إن',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // قسم اختيار الصور (1 إلى 5)
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: T.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: T.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: <Widget>[
                        Text(
                          'لقطات شاشة السلة (1 - 5 صور)',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 13.5,
                            color: T.text,
                          ),
                        ),
                        Text(
                          '${_selectedImages.length} / ${CartScreenshotPriceSyncService.maxImages}',
                          style: TextStyle(
                            fontWeight: FontWeight.w900,
                            color: T.primary,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (_selectedImages.isNotEmpty)
                      SizedBox(
                        height: 112,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          itemCount: _selectedImages.length,
                          separatorBuilder: (_, __) => const SizedBox(width: 8),
                          itemBuilder: (BuildContext ctx, int idx) {
                            final item = _selectedImages[idx];
                            return Stack(
                              children: <Widget>[
                                GestureDetector(
                                  onTap: () {
                                    showDialog<void>(
                                      context: ctx,
                                      builder: (BuildContext dctx) => Dialog(
                                        backgroundColor: Colors.black,
                                        insetPadding:
                                            const EdgeInsets.all(8),
                                        child: InteractiveViewer(
                                          minScale: 1,
                                          maxScale: 5,
                                          child: Image.memory(
                                            item.bytes,
                                            fit: BoxFit.contain,
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(10),
                                    child: Image.memory(
                                      item.bytes,
                                      width: 82,
                                      height: 112,
                                      fit: BoxFit.cover,
                                    ),
                                  ),
                                ),
                                Positioned(
                                  top: 4,
                                  left: 4,
                                  child: InkWell(
                                    onTap: _analyzing
                                        ? null
                                        : () => setState(() {
                                              _selectedImages.removeAt(idx);
                                            }),
                                    child: Container(
                                      padding: const EdgeInsets.all(3),
                                      decoration: const BoxDecoration(
                                        color: Colors.black87,
                                        shape: BoxShape.circle,
                                      ),
                                      child: const Icon(
                                        Icons.close,
                                        size: 14,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            );
                          },
                        ),
                      ),
                    if (_selectedImages.isNotEmpty) const SizedBox(height: 10),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: (_picking ||
                                    _analyzing ||
                                    _selectedImages.length >=
                                        CartScreenshotPriceSyncService.maxImages)
                                ? null
                                : _pickImages,
                            icon: const Icon(Icons.photo_library_outlined),
                            label: Text(
                              _selectedImages.isEmpty
                                  ? 'اختيار لقطات الشاشة (1-5)'
                                  : 'إضافة لقطات أخرى',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: (_analyzing || _selectedImages.isEmpty)
                            ? null
                            : _runServerMatch,
                        style: FilledButton.styleFrom(
                          backgroundColor: T.primary,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        icon: _analyzing
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(Icons.cloud_upload_outlined),
                        label: Text(
                          _analyzing
                              ? 'جارٍ التحليل والمطابقة على الخادم...'
                              : 'رفع ومطابقة الأسعار الآن',
                          style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 14,
                          ),
                        ),
                      ),
                    ),
                    if (_stageMessage.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 8),
                      Text(
                        _stageMessage,
                        style: TextStyle(
                          fontSize: 12,
                          color: T.primary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                    if (_errorMessage.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 8),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: T.danger.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: T.danger.withOpacity(0.35)),
                        ),
                        child: Text(
                          _errorMessage,
                          style: TextStyle(
                            fontSize: 12,
                            color: T.danger,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),

              if (canProceed || _result != null) ...<Widget>[
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: T.card,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: T.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: <Widget>[
                          Text(
                            'نتيجة مطابقة الأسعار (${_cartItems.length} قطعة)',
                            style: TextStyle(
                              fontWeight: FontWeight.w900,
                              fontSize: 13.5,
                              color: T.text,
                            ),
                          ),
                          if (pendingCount > 0)
                            TextButton(
                              onPressed: _confirmAllPending,
                              child: const Text(
                                'تأكيد الكل بضغطة',
                                style: TextStyle(fontWeight: FontWeight.w800),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: <Widget>[
                          Text(
                            'سعر الويب (للمقارنة): ${webTotal.toStringAsFixed(2)} ر.س',
                            style: TextStyle(fontSize: 12, color: T.muted),
                          ),
                          Text(
                            'المعتمد: ${approvedTotal.toStringAsFixed(2)} ر.س',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w900,
                              color: T.success,
                            ),
                          ),
                        ],
                      ),
                      const Divider(height: 18),
                      for (final CartItem item in _cartItems)
                        _MatchItemRow(
                          item: item,
                          onConfirmTap: item.isAwaitingPriceConfirmation
                              ? () => _confirmSingleItem(item.lineId)
                              : null,
                        ),
                    ],
                  ),
                ),
              ],
            ],
          ),
          bottomNavigationBar: SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                onPressed: (canProceed && !_analyzing) ? _finishAndContinue : null,
                style: FilledButton.styleFrom(
                  backgroundColor: T.success,
                  padding: const EdgeInsets.symmetric(vertical: 15),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
                child: Text(
                  canProceed
                      ? 'اعتماد والمتابعة لإتمام الطلب'
                      : 'ارفع لقطات الشاشة أولاً للمتابعة',
                  style: const TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 14.5,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MatchItemRow extends StatelessWidget {
  const _MatchItemRow({
    required this.item,
    this.onConfirmTap,
  });

  final CartItem item;
  final VoidCallback? onConfirmTap;

  @override
  Widget build(BuildContext context) {
    final bool matched = item.isPriceMatched;
    final bool awaiting = item.isAwaitingPriceConfirmation;
    final double web = item.effectiveWebPrice;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: T.bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: matched
              ? T.success.withOpacity(0.35)
              : (awaiting ? T.warning.withOpacity(0.45) : T.border),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            item.title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontWeight: FontWeight.w800,
              fontSize: 12.5,
              color: T.text,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: <Widget>[
              Text(
                'المعتمد: ${item.sourcePrice.toStringAsFixed(2)} ر.س',
                style: TextStyle(
                  fontWeight: FontWeight.w900,
                  fontSize: 12.5,
                  color: matched ? T.success : T.primary,
                ),
              ),
              const SizedBox(width: 10),
              if ((web - item.sourcePrice).abs() >= 0.01)
                Text(
                  'الويب: ${web.toStringAsFixed(2)} ر.س',
                  style: TextStyle(
                    fontSize: 11.5,
                    color: T.muted,
                    decoration: TextDecoration.lineThrough,
                  ),
                ),
              const Spacer(),
              if (item.quantity > 1)
                Text(
                  '×${item.quantity}',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: T.muted,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: matched
                      ? const Color(0xFFECFDF5)
                      : const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: matched
                        ? const Color(0xFF059669).withOpacity(0.5)
                        : const Color(0xFFD97706).withOpacity(0.5),
                  ),
                ),
                child: Text(
                  matched
                      ? CartScreenshotPriceSyncResult.matchedBadgeText
                      : CartScreenshotPriceSyncResult.pendingBadgeText,
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w900,
                    color: matched
                        ? const Color(0xFF065F46)
                        : const Color(0xFF92400E),
                  ),
                ),
              ),
              if (awaiting && onConfirmTap != null)
                InkWell(
                  onTap: onConfirmTap,
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: T.primary,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Text(
                      'تأكيد السعر بضغطة',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w900,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          if (item.priceMatchReason.isNotEmpty) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              item.priceMatchReason,
              style: TextStyle(fontSize: 11, color: T.warning),
            ),
          ] else if (item.priceMatchNote.isNotEmpty) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              item.priceMatchNote,
              style: TextStyle(fontSize: 11, color: T.muted),
            ),
          ],
        ],
      ),
    );
  }
}
