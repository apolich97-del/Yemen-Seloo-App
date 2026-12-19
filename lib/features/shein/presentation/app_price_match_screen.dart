import 'dart:async';
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:get_storage/get_storage.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/vip_delegate_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/seloo_cached_image.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../cart/domain/cart_item.dart';
import '../../v3/services/cart_screenshot_price_sync_service.dart';
import '../application/shein_floating_scanner_service.dart';
import 'scanner_settings_screen.dart';
import '../../../core/services/pricing_requests_service.dart';
import '../../../core/services/system_limits_service.dart';
import 'widgets/diagonal_quote_watermark.dart';
import 'widgets/price_quote_timer_banner.dart';
import '../../auth/verify_phone_screen.dart';
import 'widgets/shein_instructions_sheet.dart';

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
  static const MethodChannel _sheinLauncherChannel = MethodChannel('shein_launcher');

  late final CartScreenshotPriceSyncService _syncService;
  final SystemLimitsService _limitsService = SystemLimitsService();
  final PricingRequestsService _pricingService = PricingRequestsService();
  final SheinFloatingScannerService _scanner =
      SheinFloatingScannerService.instance;
  final List<({XFile file, Uint8List bytes})> _selectedImages =
      <({XFile file, Uint8List bytes})>[];
  List<CartItem> _cartItems = <CartItem>[];
  SystemLimitsConfig _limits = SystemLimitsService.loadCachedSync();
  UsageQuotaTier _activeTier = UsageQuotaTier.guest;
  GoldenTrialStatus _activeTrial = const GoldenTrialStatus(
    isUnlimited: false,
    isTrialActive: false,
    usesLeft: 0,
    hoursRemaining: 0,
    lockedReason: SystemLimitsService.lockedScannerMessage,
  );
  bool _sendingCsRequest = false;
  bool _confirmingCsRequest = false;
  String? _submittedCsRequestId;

  StreamSubscription<SheinScannerEvent>? _scannerSub;
  Timer? _expiryTimer;

  bool _picking = false;
  bool _analyzing = false;
  bool _scannerSessionActive = false;
  bool? _lastScannerEligible;
  bool _showProductDetails = false;
  bool _snackInFlight = false;
  final Set<String> _shownSnackKeys = <String>{};

  DateTime? _pricedAt;
  Duration _remainingValidity = Duration.zero;
  bool _isExpired = false;
  String _quoteRef = 'YS-QUOTE';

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
    _syncValidityStateFromStorage();
    _startExpiryTimer();
    unawaited(_loadLimits());
    if (_scanner.isSupportedAndroid) {
      _scannerSub = _scanner.events.listen(_handleScannerEvent);
    }
  }

  @override
  void dispose() {
    _expiryTimer?.cancel();
    _scannerSub?.cancel();
    if (_scannerSessionActive) {
      _scanner.cancelScan();
    }
    super.dispose();
  }

  void _syncValidityStateFromStorage({bool fromFreshMatch = false}) {
    final DateTime? matchedAt = fromFreshMatch
        ? DateTime.now()
        : CartScreenshotPriceSyncService.readLastMatchedAt();
    final String ref = (_result != null && _result!.auditId.isNotEmpty)
        ? _result!.auditId
        : CartScreenshotPriceSyncService.readLastQuoteRef();

    final bool storedExpired =
        !fromFreshMatch && CartScreenshotPriceSyncService.isLastMatchExpired();
    final Duration rem = matchedAt != null
        ? PriceQuoteValidity.remaining(matchedAt)
        : Duration.zero;
    final bool expired =
        matchedAt != null && (storedExpired || rem <= Duration.zero);

    if (!mounted) return;
    setState(() {
      _pricedAt = matchedAt;
      _quoteRef = ref;
      _remainingValidity = expired ? Duration.zero : rem;
      _isExpired = expired;
    });
    if (expired) {
      unawaited(CartScreenshotPriceSyncService.markLastMatchExpired());
    }
  }

  void _startExpiryTimer() {
    _expiryTimer?.cancel();
    _expiryTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || _pricedAt == null) return;
      final Duration rem = PriceQuoteValidity.remaining(_pricedAt);
      final bool expired = rem <= Duration.zero;
      if (expired && !_isExpired) {
        unawaited(CartScreenshotPriceSyncService.markLastMatchExpired());
      }
      if (rem != _remainingValidity || expired != _isExpired) {
        setState(() {
          _remainingValidity = rem;
          _isExpired = expired;
        });
      }
    });
  }

  void _showSnackOnce(String key, String title, String message) {
    if (!mounted || _snackInFlight) return;
    if (_shownSnackKeys.contains(key)) return;
    _shownSnackKeys.add(key);
    _snackInFlight = true;
    try {
      Get.snackbar(
        title,
        message,
        duration: const Duration(seconds: 3),
      );
    } catch (_) {}
    Future<void>.delayed(const Duration(seconds: 3), () {
      _snackInFlight = false;
    });
  }

  Future<void> _loadLimits() async {
    final SystemLimitsConfig cfg = await _limitsService.getLimitsCached();
    if (!mounted) return;
    setState(() => _limits = cfg);
  }

  void _reloadCart() {
    final List<CartItem> loaded = SelooCartService().loadItems();
    if (!mounted) return;
    setState(() {
      _cartItems = loaded;
    });
  }

  String? _checkCartQuotaBeforeAction() {
    final int pieces = _cartItems.fold<int>(
      0,
      (int sum, CartItem it) => sum + it.quantity,
    );
    final double webTotal = _cartItems.fold<double>(
      0.0,
      (double sum, CartItem it) => sum + it.effectiveWebPrice * it.quantity,
    );
    return SystemLimitsService.checkCartAgainstLimits(
      tier: _activeTier,
      itemCount: pieces,
      webTotalSar: webTotal,
      limits: _limits,
    );
  }

  ScannerBubbleSettings _resolvedBubbleSettings() {
    try {
      final dynamic raw = GetStorage().read('seloo_scanner_settings_v1');
      if (raw != null) return ScannerBubbleSettings.load();
    } catch (_) {}
    return ScannerBubbleSettings(
      bubbleSizeDp: _limits.defaultBubbleSizeDp,
      bubbleOpacity: _limits.defaultBubbleOpacity,
      edgeSnap: true,
      autoHide: true,
      waitTimeSec: 2,
    ).clamped();
  }

  Future<void> _sendToCsPricingQueue({String note = ''}) async {
    if (_sendingCsRequest) return;
    if (_cartItems.isEmpty) {
      setState(() => _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.');
      return;
    }
    if (FirebaseAuth.instance.currentUser == null) {
      _showSnackOnce(
        'cs_login_required',
        'يلزم تسجيل الدخول',
        'سجّل دخولك أولاً لإرسال طلب التسعير لخدمة العملاء واستلام الإشعار.',
      );
      return;
    }
    setState(() {
      _sendingCsRequest = true;
      _errorMessage = '';
    });
    try {
      final String reqId = await _pricingService.createRequest(
        items: _cartItems,
        shareUrl: _resolveSheinShareUrl(),
        note: note,
      );
      if (!mounted) return;
      setState(() => _submittedCsRequestId = reqId);
      _showSnackOnce(
        'cs_req_$reqId',
        'تم إرسال الطلب ✓',
        'سيتم إشعارك فور اعتماد التسعيرة من خدمة العملاء.',
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _errorMessage = 'تعذر إرسال طلب التسعير: $e');
    } finally {
      if (mounted) setState(() => _sendingCsRequest = false);
    }
  }

  Future<void> _acceptCsPricing(PricingRequest req) async {
    if (_confirmingCsRequest) return;
    if (req.isExpired) {
      _showSnackOnce(
        'cs_expired_${req.id}',
        'انتهت صلاحية السعر',
        'انتهت صلاحية السعر، يرجى إعادة التسعير',
      );
      return;
    }
    if (req.approvedTotalSar <= 0) return;

    setState(() => _confirmingCsRequest = true);
    try {
      final List<CartItem> items = SelooCartService().loadItems();
      if (items.isNotEmpty) {
        final double webTotal = items.fold<double>(
          0.0,
          (double s, CartItem it) => s + it.effectiveWebPrice * it.quantity,
        );
        final double ratio =
            webTotal > 0 ? (req.approvedTotalSar / webTotal) : 1.0;
        final List<CartItem> updated = <CartItem>[];
        double running = 0.0;
        for (int i = 0; i < items.length; i++) {
          final CartItem it = items[i];
          double newUnit;
          if (i == items.length - 1 && it.quantity > 0) {
            final double rem = req.approvedTotalSar - running;
            newUnit = double.parse(
              (rem > 0 ? rem / it.quantity : it.effectiveWebPrice * ratio)
                  .toStringAsFixed(2),
            );
          } else {
            newUnit = double.parse(
              (it.effectiveWebPrice * ratio).toStringAsFixed(2),
            );
            running += newUnit * it.quantity;
          }
          final Map<String, String> nextOpts = Map<String, String>.from(it.options);
          nextOpts['_priceMatchStatus'] = 'matched';
          nextOpts['_priceSource'] = 'cs_pricing_request';
          nextOpts['_pricingRequestId'] = req.id;
          nextOpts['_webPriceBeforeMatchSar'] =
              it.effectiveWebPrice.toStringAsFixed(2);
          updated.add(
            it.copyWith(
              sourcePrice: newUnit,
              webPrice: it.effectiveWebPrice,
              options: nextOpts,
            ),
          );
        }
        await SelooCartService().saveItems(updated);
      }

      final String matchedAtIso = DateTime.now().toIso8601String();
      final GetStorage box = GetStorage();
      await box.write('seloo_active_pricing_request_id', req.id);
      await box.write(
        'seloo_last_price_match_summary',
        jsonEncode(<String, dynamic>{
          'auditId': req.quoteRef.isNotEmpty ? req.quoteRef : req.id,
          'quoteRef': req.quoteRef.isNotEmpty ? req.quoteRef : req.id,
          'pricingRequestId': req.id,
          'status': 'priced',
          'pricingStage': 'final_approved',
          'matchedAt': matchedAtIso,
          'approvedTotalSar': req.approvedTotalSar,
          'webTotalSar': req.webTotalSar,
          'source': 'cs_pricing_queue',
        }),
      );

      if (Get.isRegistered<CartCounter>()) {
        await Get.find<CartCounter>().onItemAdded();
        await Get.find<CartCounter>().refreshQuote();
      }
      if (!mounted) return;
      _reloadCart();
      _syncValidityStateFromStorage(fromFreshMatch: true);
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _errorMessage = 'تعذر تأكيد التسعيرة: $e');
      }
    } finally {
      if (mounted) setState(() => _confirmingCsRequest = false);
    }
  }

  String _resolveSheinShareUrl() {
    String url = '';
    try {
      url = (GetStorage().read('seloo_last_share_url') ?? '').toString().trim();
    } catch (_) {}
    return url.isEmpty ? 'https://m.shein.com/ar/' : url;
  }

  Future<void> _openInNativeSheinApp() async {
    final bool ok = await showPreSheinInstructionsSheet(context);
    if (!ok || !mounted) return;
    final String url = _resolveSheinShareUrl();
    final Uri? uri = Uri.tryParse(url);
    if (uri == null) return;
    try {
      final bool opened = await _sheinLauncherChannel.invokeMethod<bool>(
            'openSheinWithLink',
            <String, dynamic>{'url': url},
          ) ??
          false;
      if (opened) return;
    } catch (_) {}
    try {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      _showSnackOnce(
        'shein_open_fallback',
        'تنبيه',
        'افتح تطبيق SHEIN يدوياً والتقط لقطات شاشة للسلة',
      );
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

  Future<void> _runServerMatch({String stage = 'initial_shared'}) async {
    if (_analyzing) return;
    if (_selectedImages.isEmpty) {
      setState(() {
        _errorMessage = 'اختر من 1 إلى 5 لقطات شاشة لسلة تطبيق SHEIN أولاً.';
      });
      return;
    }

    final List<ScreenshotSyncTargetItem> targets =
        _cartItems.map(ScreenshotSyncTargetItem.fromCartItem).toList();
    if (targets.isEmpty) {
      setState(() {
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    final String? limitErr = _checkCartQuotaBeforeAction();
    if (limitErr != null) {
      setState(() => _errorMessage = limitErr);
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
      final bool isGuestUser = FirebaseAuth.instance.currentUser == null;
      final CartScreenshotPriceSyncResult res =
          await _syncService.uploadAndMatchFiles(
        files: _selectedImages.map((e) => e.file).toList(),
        targets: targets,
        stage: stage,
        allowGuest: isGuestUser,
        deviceId: SystemLimitsService.getOrCreateGuestDeviceId(),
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
      if (res.success && res.matchedItems.isNotEmpty) {
        _syncValidityStateFromStorage(fromFreshMatch: true);
      }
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

    final List<ScreenshotSyncTargetItem> targets =
        _cartItems.map(ScreenshotSyncTargetItem.fromCartItem).toList();
    if (targets.isEmpty) {
      setState(() {
        _errorMessage = 'السلة فارغة — استورد المنتجات أولاً.';
      });
      return;
    }

    if (!_activeTrial.canUseFloatingScanner) {
      setState(() => _errorMessage = SystemLimitsService.lockedScannerMessage);
      return;
    }

    final String? limitErr = _checkCartQuotaBeforeAction();
    if (limitErr != null) {
      setState(() => _errorMessage = limitErr);
      return;
    }

    final bool proceed = await showPreSheinInstructionsSheet(context);
    if (!proceed || !mounted) return;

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
        settings: _resolvedBubbleSettings(),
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
        source: 'floating_scanner',
        allowGuest: FirebaseAuth.instance.currentUser == null,
        deviceId: SystemLimitsService.getOrCreateGuestDeviceId(),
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
      if (res.success && res.matchedItems.isNotEmpty) {
        _syncValidityStateFromStorage(fromFreshMatch: true);
      }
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

  /// متابعة بعد المطابقة دون إنشاء Order داخل هذه الشاشة (يُنشأ الطلب فقط عند التأكيد في الدفع).
  Future<void> _finishAndContinue() async {
    if (_isExpired) {
      _showSnackOnce(
        'quote_expired',
        'انتهت صلاحية السعر',
        'انتهت صلاحية السعر، يرجى إعادة التسعير',
      );
      return;
    }
    if (Get.isRegistered<CartCounter>()) {
      await Get.find<CartCounter>().onItemAdded();
      await Get.find<CartCounter>().refreshQuote();
    }
    if (!mounted) return;
    Navigator.of(context).pop(true);
  }

  Future<void> _cancelAndReturnToCart() async {
    if (_scannerSessionActive) {
      await _scanner.cancelScan();
    }
    if (!mounted) return;
    Navigator.of(context).pop(false);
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

  Widget _buildProgressiveResultCard({
    required double webTotal,
    required double approvedTotal,
    required ({String pricingStage, List<String> rejectionReasons}) stageInfo,
  }) {
    final int totalPieces = _cartItems.fold<int>(
      0,
      (int sum, CartItem it) => sum + it.quantity,
    );

    return Container(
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
          Text(
            'نتيجة مطابقة الأسعار',
            style: TextStyle(
              fontWeight: FontWeight.w900,
              fontSize: 15,
              color: T.text,
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: T.soft,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: T.softBorder),
            ),
            child: Column(
              children: <Widget>[
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: <Widget>[
                    Text(
                      'إجمالي عدد القطع',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: T.muted,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '$totalPieces قطعة (${_cartItems.length} صنف)',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w900,
                        color: T.text,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: <Widget>[
                    Text(
                      'المبلغ الإجمالي المعتمد',
                      style: TextStyle(
                        fontSize: 13,
                        color: T.text,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    Text(
                      '${approvedTotal.toStringAsFixed(2)} ر.س',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                        color: T.success,
                      ),
                    ),
                  ],
                ),
                if ((webTotal - approvedTotal).abs() >= 0.01) ...<Widget>[
                  const SizedBox(height: 4),
                  Align(
                    alignment: Alignment.centerRight,
                    child: Text(
                      'سعر الويب للمقارنة: ${webTotal.toStringAsFixed(2)} ر.س',
                      style: TextStyle(fontSize: 11.5, color: T.muted),
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () =>
                  setState(() => _showProductDetails = !_showProductDetails),
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(vertical: 11),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              child: Text(
                _showProductDetails
                    ? 'إخفاء تفاصيل المنتجات ⬆️'
                    : 'عرض تفاصيل المنتجات ⬇️',
                style: const TextStyle(
                  fontWeight: FontWeight.w900,
                  fontSize: 13,
                ),
              ),
            ),
          ),
          if (_showProductDetails) ...<Widget>[
            const Divider(height: 20),
            for (final CartItem item in _cartItems) _ReadOnlyMatchItemRow(item: item),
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
    final stageInfo = _resolvedStageInfo();

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 130),
      children: <Widget>[
        PriceQuoteTimerBanner(
          pricedAt: _pricedAt,
          remaining: _remainingValidity,
          isExpired: _isExpired,
        ),
        if (FirebaseAuth.instance.currentUser != null)
          StreamBuilder<List<PricingRequest>>(
            stream: _pricingService.watchCustomerRequests(
              FirebaseAuth.instance.currentUser!.uid,
            ),
            builder: (
              BuildContext ctx,
              AsyncSnapshot<List<PricingRequest>> reqSnap,
            ) {
              final List<PricingRequest> reqs =
                  reqSnap.data ?? const <PricingRequest>[];
              PricingRequest? activeReq;
              for (final PricingRequest r in reqs) {
                if (r.status == 'priced_waiting_customer' ||
                    r.status == 'pending_review' ||
                    r.status == 'in_review') {
                  activeReq = r;
                  break;
                }
              }
              if (activeReq == null) return const SizedBox.shrink();
              final bool isPriced =
                  activeReq.status == 'priced_waiting_customer' &&
                  !activeReq.isExpired;
              return Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: isPriced
                      ? const Color(0xFFECFDF5)
                      : const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: isPriced
                        ? const Color(0xFF059669).withOpacity(0.6)
                        : const Color(0xFFD97706).withOpacity(0.55),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      isPriced
                          ? 'تسعيرة معتمدة من خدمة العملاء (${activeReq.quoteRef})'
                          : 'طلب تسعير رقم ${activeReq.quoteRef} قيد المراجعة لدى خدمة العملاء',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                        color: isPriced
                            ? const Color(0xFF065F46)
                            : const Color(0xFF92400E),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isPriced
                          ? 'الإجمالي المعتمد: ${activeReq.approvedTotalSar.toStringAsFixed(2)} ر.س — اضغط للتأكيد والمتابعة للدفع.'
                          : 'سيصلك إشعار فور جاهزية التسعيرة، ولا حاجة لإعادة الإرسال.',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (isPriced) ...<Widget>[
                      const SizedBox(height: 8),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _confirmingCsRequest
                              ? null
                              : () => _acceptCsPricing(activeReq!),
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF059669),
                          ),
                          icon: const Icon(Icons.check_circle_outline, size: 17),
                          label: Text(
                            _confirmingCsRequest
                                ? 'جارٍ اعتماد التسعيرة...'
                                : 'تأكيد التسعيرة والمتابعة للدفع',
                            style: const TextStyle(fontWeight: FontWeight.w900),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              );
            },
          ),
        if (!showVipBadge &&
            !_activeTrial.isUnlimited &&
            _activeTrial.isTrialActive)
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(
              color: const Color(0xFFECFDF5),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: const Color(0xFF059669).withOpacity(0.45),
              ),
            ),
            child: Row(
              children: <Widget>[
                const Icon(Icons.bolt_rounded,
                    color: Color(0xFF059669), size: 19),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'التجربة الذهبية للماسح: متبقي ${_activeTrial.usesLeft} محاولة · ${_activeTrial.hoursRemaining} ساعة',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF065F46),
                    ),
                  ),
                ),
              ],
            ),
          ),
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
                Icon(Icons.workspace_premium,
                    color: Color(0xFFD49B1A), size: 20),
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
              if (_scanner.isSupportedAndroid && !canUseSmartScanner && Get.isRegistered<AuthService>() && !Get.find<AuthService>().isPhoneVerified && !(Get.find<AuthService>().user.value?.isStaff ?? false)) ...<Widget>[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF7ED),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFF59E0B).withOpacity(.55)),
                  ),
                  child: Row(
                    children: <Widget>[
                      const Icon(Icons.lock_outline, size: 17, color: Color(0xFFD97706)),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'الماسح الذكي مقفل حتى توثيق رقم الهاتف (يمكنك المتابعة برفع لقطات الشاشة).',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFF92400E)),
                        ),
                      ),
                      TextButton(
                        onPressed: () => Get.to(() => const VerifyPhoneScreen()),
                        child: const Text('توثيق', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
                      ),
                    ],
                  ),
                ),
              ],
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
              ] else if (_scanner.isSupportedAndroid) ...<Widget>[
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: const Color(0xFFD97706).withOpacity(0.45),
                    ),
                  ),
                  child: const Row(
                    children: <Widget>[
                      Icon(Icons.lock_outline_rounded,
                          size: 18, color: Color(0xFF92400E)),
                      SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          SystemLimitsService.lockedScannerMessage,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            color: Color(0xFF92400E),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: (_sendingCsRequest || _analyzing)
                      ? null
                      : () => _sendToCsPricingQueue(),
                  icon: const Icon(Icons.support_agent_outlined, size: 17),
                  label: Text(
                    _sendingCsRequest
                        ? 'جارٍ إرسال الطلب لخدمة العملاء...'
                        : (_submittedCsRequestId != null
                            ? 'تم الإرسال لخدمة العملاء — إعادة الإرسال'
                            : 'إرسال طلب تسعير لخدمة العملاء'),
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 12.5,
                    ),
                  ),
                ),
              ),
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
                    style:
                        TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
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
          _buildProgressiveResultCard(
            webTotal: webTotal,
            approvedTotal: approvedTotal,
            stageInfo: stageInfo,
          ),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool canProceed = _hasCompletedServerMatch && !_isExpired;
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
          _showSnackOnce(
            'mandatory_step_guard',
            'خطوة إلزامية',
            'استخدم زر «إلغاء والعودة إلى السلة» للرجوع أو ارفع لقطات الشاشة لإتمام الطلب.',
          );
        },
        child: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            backgroundColor: T.bg,
            appBar: AppBar(
              automaticallyImplyLeading: false,
              leading: IconButton(
                icon: const Icon(Icons.arrow_back_ios_new_rounded),
                tooltip: 'العودة إلى السلة',
                onPressed: _cancelAndReturnToCart,
              ),
              title: const Text('مطابقة أسعار تطبيق SHEIN'),
              centerTitle: true,
            ),
            body: Stack(
              children: <Widget>[
                _buildBody(
                  canUseSmartScanner: canUseSmartScanner,
                  showVipBadge: showVipBadge,
                ),
                DiagonalQuoteWatermark(quoteRef: _quoteRef),
              ],
            ),
            bottomNavigationBar: SafeArea(
              child: Container(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                decoration: BoxDecoration(
                  color: T.card,
                  border: Border(top: BorderSide(color: T.border)),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed:
                            (canProceed && !_analyzing) ? _finishAndContinue : null,
                        style: FilledButton.styleFrom(
                          backgroundColor: T.success,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                        child: Text(
                          _isExpired
                              ? 'انتهت صلاحية السعر، يرجى إعادة التسعير'
                              : (canProceed
                                  ? 'تأكيد الطلب والدفع'
                                  : 'ارفع لقطات الشاشة أولاً للمتابعة'),
                          style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 14.5,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton(
                        onPressed: _analyzing ? null : _cancelAndReturnToCart,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: T.muted,
                          backgroundColor: const Color(0xFFF3F4F6),
                          side: BorderSide(color: Colors.grey.shade300),
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        child: const Text(
                          'إلغاء والعودة إلى السلة',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 13.5,
                          ),
                        ),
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

    if (uid == null || uid.trim().isEmpty) {
      final bool staffEligible = VipDelegateService.isStaffEligible(
        role: fallbackRole,
        roles: fallbackRoles,
      );
      _activeTier = staffEligible ? UsageQuotaTier.staff : UsageQuotaTier.guest;
      _activeTrial = SystemLimitsService.evaluateGoldenTrial(
        null,
        isSignedIn: false,
        fallbackRole: fallbackRole,
        fallbackRoles: fallbackRoles,
        limits: _limits,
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
        final String docRole = '${userData?['role'] ?? 'customer'}'.trim();
        final List<String> docRoles = userData?['roles'] is List
            ? (userData!['roles'] as List)
                .map((dynamic e) => '$e'.trim())
                .toList()
            : const <String>[];
        final bool staffEligible = VipDelegateService.isStaffEligible(
              role: fallbackRole,
              roles: fallbackRoles,
            ) ||
            VipDelegateService.isStaffEligible(
              role: docRole,
              roles: docRoles,
            );
        _activeTier = SystemLimitsService.resolveTier(
          userData,
          isSignedIn: true,
          fallbackRole: fallbackRole,
          fallbackRoles: fallbackRoles,
        );
        _activeTrial = SystemLimitsService.evaluateGoldenTrial(
          userData,
          isSignedIn: true,
          fallbackRole: fallbackRole,
          fallbackRoles: fallbackRoles,
          limits: _limits,
        );
        final bool isPhoneVerified = staffEligible ||
            (userData?['phoneVerified'] == true) ||
            (auth?.isPhoneVerified ?? false);
        final bool scannerRoleEligible = staffEligible ||
            VipDelegateService.canAccessScannerFromUserData(
              userData,
              fallbackRole: fallbackRole,
              fallbackRoles: fallbackRoles,
            ) ||
            _activeTrial.canUseFloatingScanner;
        final bool canUseScanner = isPhoneVerified && scannerRoleEligible;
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

/// صف منتج للقراءة فقط (Read-Only) يسحب الصورة مباشرة من عنصر السلة المستورد.
class _ReadOnlyMatchItemRow extends StatelessWidget {
  const _ReadOnlyMatchItemRow({required this.item});

  final CartItem item;

  @override
  Widget build(BuildContext context) {
    final bool matched = item.isPriceMatched;
    final bool awaiting = item.isAwaitingPriceConfirmation;
    final double web = item.effectiveWebPrice;

    final String? diffNote = item.priceMatchNote.isNotEmpty
        ? item.priceMatchNote
        : (matched && web > 0 && (item.sourcePrice - web).abs() >= 0.01
            ? () {
                final double pct = ((item.sourcePrice - web) / web) * 100.0;
                final String sign = pct >= 0 ? '+' : '';
                return 'فرق السعر عن الويب: $sign${pct.toStringAsFixed(1)}%';
              }()
            : null);

    final Widget imagePlaceholder = Container(
      width: 60,
      height: 60,
      decoration: BoxDecoration(
        color: T.soft,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: T.border),
      ),
      child: Icon(Icons.image_outlined, size: 24, color: T.muted),
    );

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
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: item.imageUrl.trim().isNotEmpty
                ? SelooCachedImage(
                    url: item.imageUrl.trim(),
                    width: 60,
                    height: 60,
                    fit: BoxFit.cover,
                    placeholder: imagePlaceholder,
                    errorWidget: imagePlaceholder,
                  )
                : imagePlaceholder,
          ),
          const SizedBox(width: 10),
          Expanded(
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
                const SizedBox(height: 4),
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  children: <Widget>[
                    Text(
                      'الكمية: ${item.quantity}',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: T.muted,
                      ),
                    ),
                    if (item.size.trim().isNotEmpty)
                      Text(
                        'المقاس: ${item.size.trim()}',
                        style: TextStyle(fontSize: 11, color: T.muted),
                      ),
                    if (item.color.trim().isNotEmpty)
                      Text(
                        'اللون: ${item.color.trim()}',
                        style: TextStyle(fontSize: 11, color: T.muted),
                      ),
                  ],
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
                    const SizedBox(width: 8),
                    if ((web - item.sourcePrice).abs() >= 0.01)
                      Text(
                        'الويب: ${web.toStringAsFixed(2)} ر.س',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: T.muted,
                          decoration: TextDecoration.lineThrough,
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 5),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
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
                if (item.priceMatchReason.isNotEmpty && !matched) ...<Widget>[
                  const SizedBox(height: 4),
                  Text(
                    item.priceMatchReason,
                    style: TextStyle(fontSize: 11, color: T.warning),
                  ),
                ] else if (diffNote != null && diffNote.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Text(
                    diffNote,
                    style: TextStyle(fontSize: 11, color: T.muted),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
