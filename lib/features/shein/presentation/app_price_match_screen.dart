import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/dev/shein_probe_flag.dart';
import '../../../core/routes/app_routes.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/services/vip_delegate_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import '../../v3/screens/shein_probe_screen.dart';
import '../../v3/services/cart_screenshot_price_sync_service.dart';
import '../application/shein_floating_scanner_service.dart';
import 'scanner_settings_screen.dart';

/// الشاشة الإجبارية بعد استيراد سلة SHEIN لمطابقة أسعار تطبيق شي إن الحقيقية
/// عبر رفع 1 إلى 5 لقطات شاشة مصغّرة (1080px) أو عبر الماسح الذكي السريع للمخولين.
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
  final SheinFloatingScannerService _scanner =
      SheinFloatingScannerService.instance;
  final List<({XFile file, Uint8List bytes})> _selectedImages =
      <({XFile file, Uint8List bytes})>[];
  List<CartItem> _cartItems = <CartItem>[];

  StreamSubscription<SheinScannerEvent>? _scannerSub;
  bool _picking = false;
  bool _analyzing = false;
  bool _scannerSessionActive = false;
  bool? _lastScannerEligible;
  String _stageMessage = '';
  String _errorMessage = '';
  CartScreenshotPriceSyncResult? _result;

  bool get _hasCompletedServerMatch {
    if (_result != null && _result!.matchedItems.isNotEmpty) return true;
    return _cartItems.isNotEmpty &&
        !CartScreenshotPriceSyncService.hasUnmatchedSheinItems(_cartItems);
  }

  ({String pricingStage, List<String> rejectionReasons}) _resolvedStageInfo() {
    if (_result != null) {
      return (
        pricingStage: _result!.pricingStage,
        rejectionReasons: _result!.rejectionReasons,
      );
    }
    try {
      final dynamic raw = GetStorage().read('seloo_last_price_match_summary');
      if (raw is String && raw.trim().isNotEmpty) {
        final dynamic decoded = jsonDecode(raw);
        if (decoded is Map) {
          final String stage =
              '${decoded['pricingStage'] ?? 'initial_shared'}'.trim();
          final List<String> reasons =
              ((decoded['rejectionReasons'] as List?) ?? const <dynamic>[])
                  .map((dynamic e) => '$e'.trim())
                  .where((String s) => s.isNotEmpty)
                  .toList();
          return (
            pricingStage: stage.isEmpty ? 'initial_shared' : stage,
            rejectionReasons: reasons,
          );
        }
      }
    } catch (_) {}
    return (
      pricingStage: 'initial_shared',
      rejectionReasons: const <String>[],
    );
  }

  @override
  void initState() {
    super.initState();
    _syncService = widget.service ?? CartScreenshotPriceSyncService();
    _reloadCart();
    if (_scanner.isSupportedAndroid) {
      _scannerSub = _scanner.events.listen(_handleScannerEvent);
    }
  }

  @override
  void dispose() {
    _scannerSub?.cancel();
    if (_scannerSessionActive) {
      _scanner.cancelScan();
    }
    super.dispose();
  }

  void _reloadCart() {
    final List<CartItem> loaded = SelooCartService().loadItems();
    if (!mounted) return;
    setState(() {
      _cartItems = loaded;
    });
  }

  String _resolveSheinShareUrl() {
    String url = '';
    try {
      url = (GetStorage().read('seloo_last_share_url') ?? '').toString().trim();
    } catch (_) {}
    return url.isEmpty ? 'https://m.shein.com/ar/' : url;
  }

  Future<void> _openInNativeSheinApp() async {
    final String url = _resolveSheinShareUrl();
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

  Future<bool> _ensureSignedIn() async {
    if (FirebaseAuth.instance.currentUser != null) return true;
    await Get.toNamed(AppRoutes.login);
    if (FirebaseAuth.instance.currentUser != null) return true;
    if (mounted) {
      setState(() {
        _errorMessage = 'يجب تسجيل الدخول لإرسال اللقطات وإكمال المطابقة.';
      });
    }
    return false;
  }

  Future<void> _runServerMatch({String stage = 'initial_shared'}) async {
    if (_analyzing) return;
    if (_selectedImages.isEmpty) {
      setState(() {
        _errorMessage = 'اختر من 1 إلى 5 لقطات شاشة لسلة تطبيق SHEIN أولاً.';
      });
      return;
    }

    if (!await _ensureSignedIn()) return;

    final List<ScreenshotSyncTargetItem> targets =
        _cartItems.map(ScreenshotSyncTargetItem.fromCartItem).toList();
    if (targets.isEmpty) {
      setState(() {
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    setState(() {
      _analyzing = true;
      _errorMessage = '';
      _stageMessage = stage == 'final_approved'
          ? 'جارٍ التحقق النهائي من داخل السلة ومطابقة الأسعار...'
          : 'جارٍ تجهيز ورفع لقطات الشاشة إلى الخادم...';
    });

    try {
      final CartScreenshotPriceSyncResult res =
          await _syncService.uploadAndMatchFiles(
        files: _selectedImages.map((e) => e.file).toList(),
        targets: targets,
        stage: stage,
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

  Future<void> _runFinalApprovalFromCart() async {
    if (_analyzing) return;
    if (_selectedImages.isEmpty) {
      await _pickImages();
      if (_selectedImages.isEmpty || !mounted) return;
    }
    await _runServerMatch(stage: 'final_approved');
  }

  Future<void> _startSmartFloatingScan() async {
    if (_analyzing || _scannerSessionActive) return;
    if (!await _ensureSignedIn()) return;

    final List<ScreenshotSyncTargetItem> targets =
        _cartItems.map(ScreenshotSyncTargetItem.fromCartItem).toList();
    if (targets.isEmpty) {
      setState(() {
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    final bool hasOverlay = await _scanner.hasOverlayPermission();
    if (!hasOverlay) {
      if (!mounted) return;
      final bool? goSettings = await showDialog<bool>(
        context: context,
        builder: (BuildContext ctx) => Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('إذن الظهور فوق التطبيقات'),
            content: const Text(
              'يحتاج الماسح الذكي (سريع) إلى إذن الظهور فوق التطبيقات لعرض الفقاعة العائمة أثناء تصفحك لسلة شي إن.',
            ),
            actions: <Widget>[
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('إلغاء'),
              ),
              FilledButton(
                onPressed: () => Navigator.of(ctx).pop(true),
                child: const Text('تفعيل الإذن'),
              ),
            ],
          ),
        ),
      );
      if (goSettings == true) {
        await _scanner.requestOverlayPermission();
      }
      return;
    }

    setState(() {
      _errorMessage = '';
      _stageMessage = 'جارٍ تشغيل الماسح الذكي وفتح شي إن...';
      _scannerSessionActive = true;
    });

    try {
      final bool started = await _scanner.startScan(
        link: _resolveSheinShareUrl(),
        settings: ScannerBubbleSettings.load(),
      );
      if (!started && mounted) {
        setState(() {
          _scannerSessionActive = false;
          _stageMessage = '';
          _errorMessage =
              'تعذر تشغيل الماسح الذكي — يمكنك استخدام الرفع اليدوي بالأسفل.';
        });
      }
    } on PlatformException catch (e) {
      if (!mounted) return;
      setState(() {
        _scannerSessionActive = false;
        _stageMessage = '';
        _errorMessage = e.message ??
            'تعذر تشغيل الماسح الذكي — يمكنك المتابعة بالرفع اليدوي.';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _scannerSessionActive = false;
        _stageMessage = '';
        _errorMessage =
            'تعذر تشغيل الماسح الذكي — يمكنك المتابعة بالرفع اليدوي.';
      });
    }
  }

  Future<void> _handleScannerEvent(SheinScannerEvent event) async {
    if (!mounted) return;
    switch (event.type) {
      case SheinScannerEventType.scanProgress:
        setState(() {
          _scannerSessionActive = true;
          _stageMessage =
              'الماسح الذكي: تم التقاط ${event.count} من ${CartScreenshotPriceSyncService.maxImages} لقطات...';
        });
        break;
      case SheinScannerEventType.scanCancelled:
        await _scanner.clearCaptures();
        if (!mounted) return;
        setState(() {
          _scannerSessionActive = false;
          _stageMessage = '';
          _errorMessage =
              'تم إلغاء جلسة المسح الذكي — يمكنك رفع لقطات الشاشة يدوياً.';
        });
        break;
      case SheinScannerEventType.scanError:
        await _scanner.clearCaptures();
        if (!mounted) return;
        setState(() {
          _scannerSessionActive = false;
          _stageMessage = '';
          _errorMessage = event.message.isNotEmpty
              ? '${event.message} — يمكنك استخدام الرفع اليدوي.'
              : 'حدث خطأ في الماسح الذكي — يمكنك استخدام الرفع اليدوي.';
        });
        break;
      case SheinScannerEventType.scanComplete:
        await _scanner.clearCaptures();
        if (!mounted) return;
        if (event.images.isEmpty) {
          setState(() {
            _scannerSessionActive = false;
            _stageMessage = '';
            _errorMessage =
                'لم يتم التقاط أي لقطات صالحة — يمكنك رفع الصور يدوياً.';
          });
          return;
        }
        await _submitInMemoryScanImages(event.images);
        break;
    }
  }

  Future<void> _submitInMemoryScanImages(List<Uint8List> rawImages) async {
    final List<ScreenshotSyncTargetItem> targets =
        _cartItems.map(ScreenshotSyncTargetItem.fromCartItem).toList();
    if (targets.isEmpty) {
      setState(() {
        _scannerSessionActive = false;
        _stageMessage = '';
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    final List<XFile> memoryFiles = <XFile>[
      for (int i = 0;
          i < rawImages.length && i < CartScreenshotPriceSyncService.maxImages;
          i++)
        XFile.fromData(
          rawImages[i],
          mimeType: 'image/jpeg',
          name: 'smart_scan_${i + 1}.jpg',
        ),
    ];

    setState(() {
      _scannerSessionActive = false;
      _analyzing = true;
      _errorMessage = '';
      _stageMessage =
          'تم استلام ${memoryFiles.length} لقطات — جارٍ المطابقة النهائية على الخادم...';
    });

    try {
      final CartScreenshotPriceSyncResult res =
          await _syncService.uploadAndMatchFiles(
        files: memoryFiles,
        targets: targets,
        stage: 'final_approved',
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
        _errorMessage =
            'فشلت مطابقة لقطات الماسح على الخادم: $e — يمكنك الرفع يدوياً.';
      });
    } finally {
      await _scanner.clearCaptures();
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

  Widget _buildPricingStageBanner(
    String pricingStage,
    List<String> rejectionReasons,
  ) {
    final bool isFinal = pricingStage == 'final_approved';
    final bool isNeedsReview = pricingStage == 'needs_review';

    final Color bg = isFinal
        ? const Color(0xFFECFDF5)
        : (isNeedsReview
            ? const Color(0xFFFEF2F2)
            : const Color(0xFFFFFBEB));
    final Color border = isFinal
        ? const Color(0xFF059669)
        : (isNeedsReview
            ? const Color(0xFFDC2626)
            : const Color(0xFFD97706));
    final Color fg = isFinal
        ? const Color(0xFF065F46)
        : (isNeedsReview
            ? const Color(0xFF991B1B)
            : const Color(0xFF92400E));
    final IconData icon = isFinal
        ? Icons.verified
        : (isNeedsReview
            ? Icons.error_outline
            : Icons.hourglass_top_rounded);
    final String title = isFinal
        ? 'سعر معتمد نهائياً — وضع الزائر السعودية'
        : (isNeedsReview
            ? 'يتطلب مراجعة — تعذّر الاعتماد النهائي'
            : 'تسعير مبدئي — بانتظار اعتماد السلة');

    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: border.withOpacity(0.6)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 18, color: fg),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w900,
                    color: fg,
                  ),
                ),
              ),
            ],
          ),
          if (isNeedsReview && rejectionReasons.isNotEmpty) ...<Widget>[
            const SizedBox(height: 6),
            for (final String reason in rejectionReasons)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(
                  '• $reason',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: fg,
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _buildBody({
    required bool canUseSmartScanner,
    required bool showVipBadge,
  }) {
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
    final stageInfo = _resolvedStageInfo();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 110),
      children: <Widget>[
        if (showVipBadge)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBEB),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: const Color(0xFFF59E0B).withOpacity(0.7),
              ),
            ),
            child: const Row(
              children: <Widget>[
                Icon(Icons.workspace_premium, color: Color(0xFFD49B1A), size: 20),
                SizedBox(width: 8),
                Text(
                  '🏅 مندوب يمن سيلو',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w900,
                    color: Color(0xFFB47800),
                  ),
                ),
                Spacer(),
                Text(
                  'الماسح الذكي مفعّل',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFFB47800),
                  ),
                ),
              ],
            ),
          ),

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

        // قسم اختيار الصور (1 إلى 5) + زر الماسح الذكي للأندرويد فقط عند الأهلية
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
                                  insetPadding: const EdgeInsets.all(8),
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
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
              if (_scanner.isSupportedAndroid && canUseSmartScanner) ...<Widget>[
                const SizedBox(height: 10),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: (_analyzing || _scannerSessionActive)
                            ? null
                            : _startSmartFloatingScan,
                        style: FilledButton.styleFrom(
                          backgroundColor: const Color(0xFFD49B1A),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 13),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        icon: const Icon(Icons.bolt_rounded),
                        label: const Text(
                          'المسح الذكي (سريع)',
                          style: TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 14,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.outlined(
                      tooltip: 'إعدادات الماسح الذكي',
                      onPressed: () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const ScannerSettingsScreen(),
                        ),
                      ),
                      icon: const Icon(Icons.tune),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: (_analyzing || _selectedImages.isEmpty)
                      ? null
                      : () => _runServerMatch(stage: 'initial_shared'),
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
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _analyzing ? null : _runFinalApprovalFromCart,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF065F46),
                    side: BorderSide(
                      color: const Color(0xFF059669).withOpacity(0.65),
                    ),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.verified_outlined, size: 18),
                  label: const Text(
                    'اعتماد نهائي من داخل السلة',
                    style: TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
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
                _buildPricingStageBanner(
                  stageInfo.pricingStage,
                  stageInfo.rejectionReasons,
                ),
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
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool canProceed = _hasCompletedServerMatch;
    final String? uid = FirebaseAuth.instance.currentUser?.uid;
    final AuthService? auth =
        Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    final String fallbackRole = auth?.role ?? 'customer';
    final List<String> fallbackRoles = auth?.roles ?? const <String>[];

    Widget scaffoldFor({
      required bool canUseSmartScanner,
      required bool showVipBadge,
    }) {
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
              automaticallyImplyLeading:
                  !widget.mandatoryPostImport || canProceed,
              title: const Text('مطابقة أسعار تطبيق SHEIN'),
              centerTitle: true,
            ),
            body: _buildBody(
              canUseSmartScanner: canUseSmartScanner,
              showVipBadge: showVipBadge,
            ),
            bottomNavigationBar: SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: FilledButton(
                  onPressed:
                      (canProceed && !_analyzing) ? _finishAndContinue : null,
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

    if (uid == null || uid.trim().isEmpty) {
      final bool staffEligible = VipDelegateService.isStaffRoleEligible(
        role: fallbackRole,
        roles: fallbackRoles,
      );
      return scaffoldFor(
        canUseSmartScanner: staffEligible,
        showVipBadge: false,
      );
    }

    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream:
          FirebaseFirestore.instance.collection('users').doc(uid).snapshots(),
      builder: (
        BuildContext context,
        AsyncSnapshot<DocumentSnapshot<Map<String, dynamic>>> snap,
      ) {
        final Map<String, dynamic>? userData = snap.data?.data();
        final bool staffEligible = VipDelegateService.isStaffRoleEligible(
              role: fallbackRole,
              roles: fallbackRoles,
            ) ||
            VipDelegateService.isStaffRoleEligible(
              role: '${userData?['role'] ?? 'customer'}',
              roles: userData?['roles'] is List
                  ? (userData!['roles'] as List)
                      .map((dynamic e) => '$e')
                      .toList()
                  : const <String>[],
            );
        final bool canUseScanner = staffEligible ||
            VipDelegateService.canAccessScannerFromUserData(
              userData,
              fallbackRole: fallbackRole,
              fallbackRoles: fallbackRoles,
            );
        final bool showVipBadge = !staffEligible &&
            VipDelegateService.isApprovedDelegateFromUserData(userData);

        if (_lastScannerEligible == true && !canUseScanner) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            _scanner.cancelScan();
            if (mounted && _scannerSessionActive) {
              setState(() {
                _scannerSessionActive = false;
                _stageMessage = '';
                _errorMessage =
                    'تم إلغاء صلاحية الماسح الذكي لهذا الحساب — يمكنك المتابعة بالرفع اليدوي.';
              });
            }
          });
        }
        _lastScannerEligible = canUseScanner;

        return scaffoldFor(
          canUseSmartScanner: canUseScanner,
          showVipBadge: showVipBadge,
        );
      },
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
