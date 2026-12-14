import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:hive/hive.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/widgets/seloo_barcode_scanner.dart';
import '../services/financial_calculator_service.dart';
import '../services/offline_shipment_sync_service.dart';
import '../services/public_tracking_service.dart';
import '../services/r2_upload_service.dart';
import '../services/smart_splitter_engine.dart';
import 'collector_order_screen.dart';
import '../services/contextual_guide_service.dart';
import '../services/coupon_screenshot_parser_service.dart';
import '../services/cart_screenshot_price_sync_service.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../widgets/contextual_guide_widgets.dart';
import '../services/local_inventory_and_whatsapp.dart';
import 'smart_sorter_camera_screen.dart';
import 'work_guide_screen.dart';
import 'shein_probe_screen.dart';
import '../../admin/presentation/system_limits_screen.dart';
import '../../support/presentation/pricing_requests_queue.dart';

class V3OperationsHubScreen extends StatefulWidget {
  const V3OperationsHubScreen({super.key});

  @override
  State<V3OperationsHubScreen> createState() => _V3OperationsHubScreenState();
}

class _V3OperationsHubScreenState extends State<V3OperationsHubScreen> {
  final SmartSplitterFirestoreService _splitterService =
      SmartSplitterFirestoreService();
  final OfflineShipmentSyncService _shipmentSyncService =
      OfflineShipmentSyncService();
  final FinancialCalculatorService _finService = FinancialCalculatorService();
  final PublicTrackingService _trackingService = PublicTrackingService();
  final R2UploadService _r2Service = R2UploadService();
  final CouponScreenshotParserService _couponParser =
      CouponScreenshotParserService();
  final CartScreenshotPriceSyncService _screenshotPriceSync =
      CartScreenshotPriceSyncService();
  final LocalInventoryService _localInvService = LocalInventoryService();
  final ImagePicker _imagePicker = ImagePicker();
  final ContextualGuideService _guideService = ContextualGuideService();

  int _tabIndex = 0;

  int _versionTapCount = 0;
  DateTime? _versionWindowStart;

  void _onVersionTap() {
    final bool isAdmin = Get.isRegistered<AuthService>() &&
        Get.find<AuthService>().isManager;
    if (!isAdmin) return;
    final DateTime now = DateTime.now();
    if (_versionWindowStart == null ||
        now.difference(_versionWindowStart!) > const Duration(seconds: 3)) {
      _versionWindowStart = now;
      _versionTapCount = 1;
      return;
    }
    _versionTapCount++;
    if (_versionTapCount >= 7) {
      _versionTapCount = 0;
      _versionWindowStart = null;
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => const SheinProbeScreen(),
        ),
      );
    }
  }

  // 1) Smart Splitter State
  List<VirtualCoupon> _coupons = <VirtualCoupon>[];
  List<SplittableCartItem> _cartItems = <SplittableCartItem>[];
  SplitPlanResult? _splitPlan;
  String _splitMode = 'max_savings';
  bool _loadingCoupons = false;
  bool _matchingScreenshotPrices = false;

  // 2) Offline Sorter State
  List<Map<String, dynamic>> _shipments = <Map<String, dynamic>>[];
  int _pendingScans = 0;
  bool _syncingShipments = false;
  final TextEditingController _manualSkuCtrl = TextEditingController();

  // 3) Collector & Master Shipments State
  List<Map<String, dynamic>> _orders = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> _masters = <Map<String, dynamic>>[];
  final TextEditingController _masterOfficeCtrl = TextEditingController();
  final TextEditingController _masterCostCtrl = TextEditingController();

  // 4) Financial Vault & Local Inventory State
  final TextEditingController _finOrderIdCtrl = TextEditingController();
  final TextEditingController _netSheinSarCtrl = TextEditingController(text: '240');
  final TextEditingController _shipSarCtrl = TextEditingController(text: '18');
  final TextEditingController _rateOrderCtrl = TextEditingController(text: '413');
  final TextEditingController _ratePurchaseCtrl = TextEditingController(text: '420');
  final TextEditingController _codYerCtrl = TextEditingController(text: '125000');
  final TextEditingController _driverCommCtrl = TextEditingController(text: '2500');
  bool _lockOnSave = false;
  OrderFinancialSummary? _lastFinSummary;
  List<Map<String, dynamic>> _localInventory = <Map<String, dynamic>>[];
  List<Map<String, dynamic>> _settlements = <Map<String, dynamic>>[];

  // 5) Remote Config (shein_bridge & R2 Worker URL)
  final TextEditingController _r2UrlCtrl = TextEditingController();
  final TextEditingController _fcmUrlCtrl = TextEditingController();
  final TextEditingController _priceMatchUrlCtrl = TextEditingController();
  String _lastProofUrl = '';

  @override
  void initState() {
    super.initState();
    _bootstrapInitialData();
  }

  @override
  void dispose() {
    _manualSkuCtrl.dispose();
    _masterOfficeCtrl.dispose();
    _masterCostCtrl.dispose();
    _finOrderIdCtrl.dispose();
    _netSheinSarCtrl.dispose();
    _shipSarCtrl.dispose();
    _rateOrderCtrl.dispose();
    _ratePurchaseCtrl.dispose();
    _codYerCtrl.dispose();
    _driverCommCtrl.dispose();
    _r2UrlCtrl.dispose();
    _fcmUrlCtrl.dispose();
    _priceMatchUrlCtrl.dispose();
    super.dispose();
  }

  String get _currentUserRole {
    if (!Get.isRegistered<AuthService>()) return 'customer';
    final appUser = Get.find<AuthService>().user.value;
    if (appUser == null) return 'customer';
    return appUser.role;
  }

  String get _activeTabGuideKey => switch (_tabIndex) {
        0 => 'screen_splitter',
        1 => 'screen_sorter_camera',
        2 => 'screen_collector',
        3 => 'btn_settle_cash',
        _ => 'screen_dispatch_manager',
      };

  Future<void> _bootstrapInitialData() async {
    await _guideService.initAndSyncForRole(_currentUserRole);
    await Future.wait([
      _loadCachedCouponsAndCart(),
      _loadCachedShipmentsAndQueue(),
      _loadConfig(),
    ]);
  }

  Future<void> _loadConfig() async {
    final cfg = await _trackingService.getSheinBridgeConfigCached();
    if (!mounted) return;
    _r2UrlCtrl.text = (cfg['r2WorkerUrl'] ?? '').toString();
    _fcmUrlCtrl.text = (cfg['fcmWorkerUrl'] ?? '').toString();
    _priceMatchUrlCtrl.text = (cfg['priceMatchWorkerUrl'] ?? '').toString();
  }

  Future<void> _loadCachedCouponsAndCart() async {
    final cached = await _splitterService.getCachedCoupons();
    final box = await Hive.openBox<dynamic>('ys_v3_config');
    final rawLive = box.get('last_live_cart');
    final imported = <SplittableCartItem>[];
    if (rawLive is Map && rawLive['items'] is List) {
      for (final e in (rawLive['items'] as List)) {
        if (e is Map) {
          imported.add(
            SplittableCartItem(
              sku: (e['sku'] ?? '').toString(),
              title: (e['title'] ?? 'منتج شي إن').toString(),
              unitPriceSar: (e['cartPriceSar'] as num?)?.toDouble() ?? 0,
              qty: (e['qty'] as num?)?.toInt() ?? 1,
              size: (e['size'] ?? '').toString(),
              isCouponEligible: e['isCouponEligible'] != false,
            ),
          );
        }
      }
    }
    if (!mounted) return;
    setState(() {
      _coupons = cached;
      if (imported.isNotEmpty) _cartItems = imported;
    });
  }

  Future<void> _matchAppScreenshotPrices() async {
    if (_cartItems.isEmpty) {
      await _loadCachedCouponsAndCart();
    }
    if (_cartItems.isEmpty) {
      final stored = SelooCartService().loadItems();
      if (stored.isNotEmpty && mounted) {
        setState(() {
          _cartItems = stored
              .map(
                (e) => SplittableCartItem(
                  sku: e.sku.isNotEmpty ? e.sku : e.goodsId,
                  title: e.title,
                  unitPriceSar: e.sourcePrice,
                  qty: e.quantity,
                  size: e.size,
                  isCouponEligible: e.options['_isCouponEligible'] != 'false',
                ),
              )
              .toList();
        });
      }
    }
    if (_cartItems.isEmpty) {
      Get.snackbar('السلة فارغة', 'استورد السلة الحية أولاً ثم طابق بلقطة الشاشة');
      return;
    }
    setState(() => _matchingScreenshotPrices = true);
    try {
      final List<ScreenshotSyncTargetItem> targets = <ScreenshotSyncTargetItem>[
        for (int i = 0; i < _cartItems.length; i++)
          ScreenshotSyncTargetItem.fromSplittable(_cartItems[i], index: i),
      ];
      final CartScreenshotPriceSyncResult res =
          await _screenshotPriceSync.pickAndSyncFromScreenshots(
        targets: targets,
        autoApplyWhenVerified: true,
      );
      if (!mounted || res.cancelled) return;
      if (!res.success) {
        Get.snackbar('تعذّرت المطابقة', res.message);
        return;
      }
      if (!res.totalVerified && res.matchedItems.isNotEmpty) {
        final bool? confirmApply = await showDialog<bool>(
          context: context,
          builder: (BuildContext ctx) => Directionality(
            textDirection: TextDirection.rtl,
            child: AlertDialog(
              title: const Text('فارق عن إجمالي السلة بالصورة'),
              content: Text(
                '${res.message}\n\nهل تريد اعتماد الأسعار المستخرجة وإعادة التقسيم؟',
              ),
              actions: <Widget>[
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(false),
                  child: const Text('إلغاء'),
                ),
                FilledButton(
                  onPressed: () => Navigator.of(ctx).pop(true),
                  child: const Text('اعتماد الأسعار'),
                ),
              ],
            ),
          ),
        );
        if (confirmApply != true) return;
        await _screenshotPriceSync.applyMatchedPricesToStorage(res);
      }
      final Map<String, CartScreenshotMatchedItem> byLine =
          <String, CartScreenshotMatchedItem>{
        for (final m in res.matchedItems)
          if (m.lineId.isNotEmpty) m.lineId: m,
      };
      final Map<String, CartScreenshotMatchedItem> bySku =
          <String, CartScreenshotMatchedItem>{
        for (final m in res.matchedItems)
          if (m.sku.isNotEmpty) m.sku.trim().toLowerCase(): m,
      };
      setState(() {
        _cartItems = <SplittableCartItem>[
          for (int i = 0; i < _cartItems.length; i++)
            (() {
              final cur = _cartItems[i];
              final hit = byLine['split_${i}_${cur.sku}'] ??
                  bySku[cur.sku.trim().toLowerCase()];
              if (hit == null || hit.unitPriceSar <= 0) return cur;
              return SplittableCartItem(
                sku: cur.sku,
                title: cur.title,
                unitPriceSar: hit.unitPriceSar,
                qty: hit.qty > 0 ? hit.qty : cur.qty,
                size: cur.size,
                isCouponEligible: hit.isCouponEligible,
              );
            })(),
        ];
      });
      _recomputeSplitPlan();
      Get.snackbar('تمت المطابقة ✅', res.message);
    } catch (e) {
      Get.snackbar('تعذّر تحليل الصورة', '$e');
    } finally {
      if (mounted) setState(() => _matchingScreenshotPrices = false);
    }
  }

  Future<void> _scanCouponScreenshotAi() async {
    final file = await _imagePicker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 90,
    );
    if (file == null) return;

    setState(() => _loadingCoupons = true);
    List<ParsedCouponDraft> drafts = <ParsedCouponDraft>[];
    String sourceNote = 'Gemini 2.5 Flash (Spark Free)';
    try {
      final bytes = await file.readAsBytes();
      drafts = await _couponParser.parseWithGeminiVision(bytes);
    } catch (_) {
      try {
        final fallback = await _couponParser.parseOfflineFallback(file.path);
        drafts = <ParsedCouponDraft>[fallback];
        sourceNote = 'ML Kit OCR (أوفلاين)';
      } catch (e) {
        Get.snackbar('تعذّر تحليل الصورة', '$e');
      }
    } finally {
      if (mounted) setState(() => _loadingCoupons = false);
    }

    if (!mounted || drafts.isEmpty) {
      if (mounted && drafts.isEmpty) {
        Get.snackbar('لم يُستخرج كوبون', 'تأكد من وضوح لقطة الشاشة وحاول مجدداً');
      }
      return;
    }

    final first = drafts.first;
    final accountCtrl = TextEditingController(text: 'حساب شي إن 1');
    final codeCtrl = TextEditingController(text: first.code);
    final valCtrl = TextEditingController(text: first.value.toStringAsFixed(0));
    final minCtrl = TextEditingController(
      text: first.minSpendSar.toStringAsFixed(0),
    );
    final capCtrl = TextEditingController(
      text: (first.maxDiscountSar ?? 0).toStringAsFixed(0),
    );

    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: Text('كوبون مستخرج ($sourceNote)'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (first.notes.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(
                      first.notes,
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                TextField(
                  controller: accountCtrl,
                  decoration: const InputDecoration(labelText: 'اسم حساب شي إن'),
                ),
                TextField(
                  controller: codeCtrl,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(labelText: 'كود الكوبون'),
                ),
                TextField(
                  controller: valCtrl,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: first.discountType == 'fixed'
                        ? 'قيمة الخصم (ر.س)'
                        : 'نسبة الخصم (%)',
                  ),
                ),
                TextField(
                  controller: minCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'الحد الأدنى (ر.س)'),
                ),
                TextField(
                  controller: capCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'سقف الخصم (ر.س)'),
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
                final uid = Get.find<AuthService>().uid ?? 'staff';
                final capVal = double.tryParse(capCtrl.text.trim()) ?? 0;
                final draft = ParsedCouponDraft(
                  code: codeCtrl.text.trim().isEmpty
                      ? 'AUTO'
                      : codeCtrl.text.trim().toUpperCase(),
                  discountType: first.discountType,
                  value: double.tryParse(valCtrl.text.trim()) ?? first.value,
                  minSpendSar:
                      double.tryParse(minCtrl.text.trim()) ?? first.minSpendSar,
                  maxDiscountSar: capVal > 0 ? capVal : null,
                  notes: first.notes,
                );
                await _couponParser.saveVirtualCoupon(
                  sheinAccountName: accountCtrl.text.trim().isEmpty
                      ? 'حساب شي إن 1'
                      : accountCtrl.text.trim(),
                  draft: draft,
                  createdByUid: uid,
                );
                if (ctx.mounted) Navigator.of(ctx).pop();
                await _fetchCouponsFromFirestore();
              },
              child: const Text('اعتماد وحفظ الكوبون'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showWhatsappTemplatesDialog() async {
    final phoneCtrl = TextEditingController(text: '967');
    final nameCtrl = TextEditingController(text: 'عميلنا الكريم');
    final orderCtrl = TextEditingController(
      text: _orders.isNotEmpty
          ? (_orders.first['orderNo'] ?? _orders.first['id'] ?? 'YS-101').toString()
          : 'YS-101',
    );
    final trackCtrl = TextEditingController(
      text: 'https://yemenseloo.app/?track=${orderCtrl.text}',
    );
    bool customItems = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final preview = WhatsappTemplateService.buildCustomerTrackingMessage(
            customerName: nameCtrl.text.trim(),
            orderId: orderCtrl.text.trim(),
            trackingUrl: trackCtrl.text.trim(),
            hasCustomItems: customItems,
          );
          return Directionality(
            textDirection: TextDirection.rtl,
            child: AlertDialog(
              title: const Text('قالب واتساب الآمن للعميل (V3.2)'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextField(
                      controller: phoneCtrl,
                      keyboardType: TextInputType.phone,
                      textDirection: TextDirection.ltr,
                      decoration: const InputDecoration(
                        labelText: 'رقم الجوال الدولي (967...)',
                        isDense: true,
                      ),
                    ),
                    TextField(
                      controller: nameCtrl,
                      onChanged: (_) => setDialogState(() {}),
                      decoration: const InputDecoration(
                        labelText: 'اسم العميل',
                        isDense: true,
                      ),
                    ),
                    TextField(
                      controller: orderCtrl,
                      onChanged: (_) => setDialogState(() {}),
                      decoration: const InputDecoration(
                        labelText: 'رقم الطلب',
                        isDense: true,
                      ),
                    ),
                    TextField(
                      controller: trackCtrl,
                      onChanged: (_) => setDialogState(() {}),
                      textDirection: TextDirection.ltr,
                      decoration: const InputDecoration(
                        labelText: 'رابط التتبع العام المشفر',
                        isDense: true,
                      ),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text(
                        'يحتوي على قطعة تفصيل خاص',
                        style: TextStyle(fontSize: 12),
                      ),
                      value: customItems,
                      onChanged: (v) =>
                          setDialogState(() => customItems = v ?? false),
                    ),
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: Colors.grey.shade100,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: SelectableText(
                        preview,
                        style: const TextStyle(fontSize: 11.5),
                      ),
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: preview));
                    Get.snackbar('تم النسخ ✓', 'تم نسخ نص الرسالة');
                  },
                  child: const Text('نسخ'),
                ),
                ElevatedButton.icon(
                  onPressed: () async {
                    await WhatsappTemplateService.openWhatsappChat(
                      phoneInternational: phoneCtrl.text.trim(),
                      message: preview,
                    );
                    if (ctx.mounted) Navigator.of(ctx).pop();
                  },
                  icon: const Icon(Icons.send_outlined, size: 16),
                  label: const Text('فتح واتساب'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _fetchCouponsFromFirestore() async {
    setState(() => _loadingCoupons = true);
    try {
      final list = await _splitterService.fetchCoupons(limit: 50);
      if (!mounted) return;
      setState(() => _coupons = list);
      _recomputeSplitPlan();
      Get.snackbar('تم التحديث ✓', 'تم جلب ${list.length} كوبون (حد 50)');
    } catch (e) {
      Get.snackbar('تعذّر الجلب', '$e');
    } finally {
      if (mounted) setState(() => _loadingCoupons = false);
    }
  }

  void _recomputeSplitPlan() {
    setState(() {
      _splitPlan = SmartSplitterEngine.optimizeSplitting(
        items: _cartItems,
        coupons: _coupons,
        mode: _splitMode,
      );
    });
  }

  Future<void> _addCouponDialog() async {
    final codeCtrl = TextEditingController();
    final aliasCtrl = TextEditingController(text: 'حساب شي إن 1');
    final rateCtrl = TextEditingController(text: '20');
    final minCtrl = TextEditingController(text: '150');
    final capCtrl = TextEditingController(text: '60');
    await showDialog<void>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('إضافة كوبون لبنك V3.1'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: codeCtrl,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(labelText: 'كود الكوبون'),
                ),
                TextField(
                  controller: aliasCtrl,
                  decoration: const InputDecoration(labelText: 'اسم الحساب'),
                ),
                TextField(
                  controller: rateCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'نسبة الخصم (%)'),
                ),
                TextField(
                  controller: minCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'الحد الأدنى (ر.س)'),
                ),
                TextField(
                  controller: capCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'سقف الخصم (ر.س)'),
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
                final code = codeCtrl.text.trim().toUpperCase();
                if (code.isEmpty) return;
                final c = VirtualCoupon(
                  id: code,
                  code: code,
                  accountAlias: aliasCtrl.text.trim(),
                  discountRate:
                      (double.tryParse(rateCtrl.text.trim()) ?? 0) / 100.0,
                  minSpendSar: double.tryParse(minCtrl.text.trim()) ?? 0,
                  maxDiscountCapSar: double.tryParse(capCtrl.text.trim()) ?? 0,
                );
                await _splitterService.saveCoupon(c);
                if (ctx.mounted) Navigator.of(ctx).pop();
                await _fetchCouponsFromFirestore();
              },
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _addSampleItemDialog() async {
    final titleCtrl = TextEditingController();
    final skuCtrl = TextEditingController();
    final priceCtrl = TextEditingController(text: '65');
    final qtyCtrl = TextEditingController(text: '1');
    bool eligible = true;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('إضافة قطعة للتقسيم'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(
                    controller: titleCtrl,
                    decoration: const InputDecoration(labelText: 'اسم القطعة'),
                  ),
                  TextField(
                    controller: skuCtrl,
                    decoration: const InputDecoration(labelText: 'SKU'),
                  ),
                  TextField(
                    controller: priceCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'السعر (ر.س)'),
                  ),
                  TextField(
                    controller: qtyCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'الكمية'),
                  ),
                  SwitchListTile(
                    title: const Text('مؤهلة للكوبون؟'),
                    value: eligible,
                    onChanged: (v) => setLocal(() => eligible = v),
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
                onPressed: () {
                  final title = titleCtrl.text.trim();
                  final price = double.tryParse(priceCtrl.text.trim()) ?? 0;
                  final qty = int.tryParse(qtyCtrl.text.trim()) ?? 1;
                  if (title.isEmpty || price <= 0) return;
                  setState(() {
                    _cartItems = [
                      ..._cartItems,
                      SplittableCartItem(
                        sku: skuCtrl.text.trim().isEmpty
                            ? 'SKU-${DateTime.now().millisecondsSinceEpoch % 10000}'
                            : skuCtrl.text.trim(),
                        title: title,
                        unitPriceSar: price,
                        qty: qty.clamp(1, 99),
                        isCouponEligible: eligible,
                      ),
                    ];
                  });
                  _recomputeSplitPlan();
                  Navigator.of(ctx).pop();
                },
                child: const Text('إضافة'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _loadCachedShipmentsAndQueue() async {
    final list = await _shipmentSyncService.getCachedShipments();
    final pending = await _shipmentSyncService.pendingScansCount();
    if (!mounted) return;
    setState(() {
      _shipments = list;
      _pendingScans = pending;
    });
  }

  Future<void> _syncShipmentsFromServer() async {
    setState(() => _syncingShipments = true);
    try {
      final auth = Get.find<AuthService>();
      final sorterUid = auth.isManager ? '' : (auth.uid ?? '');
      final synced = await _shipmentSyncService.syncPendingScans();
      final list = await _shipmentSyncService.fetchAndCacheAssignedShipments(
        sorterUid,
        limit: 50,
      );
      final pending = await _shipmentSyncService.pendingScansCount();
      if (!mounted) return;
      setState(() {
        _shipments = list;
        _pendingScans = pending;
      });
      Get.snackbar(
        'تمت المزامنة ✓',
        'تم ترحيل $synced مسحة وتحديث ${list.length} شحنة محلياً للعمل أوفلاين',
      );
    } catch (e) {
      Get.snackbar('تنبيه المزامنة', '$e');
    } finally {
      if (mounted) setState(() => _syncingShipments = false);
    }
  }

  Future<void> _handleBarcodeScan(String rawCode) async {
    final code = rawCode.trim().toLowerCase();
    if (code.isEmpty) return;
    final uid = Get.find<AuthService>().uid ?? 'offline_sorter';

    for (final s in _shipments) {
      final shipmentId = (s['shipmentId'] ?? '').toString();
      final items = s['items'];
      if (items is Map) {
        for (final entry in items.entries) {
          if (entry.value is! Map) continue;
          final item = Map<String, dynamic>.from(entry.value as Map);
          final sku = (item['sku'] ?? '').toString().toLowerCase();
          final last4 = (item['skuLast4'] ?? '').toString().toLowerCase();
          final ordered = (item['orderedQty'] as num?)?.toInt() ?? 1;
          final scanned = (item['scannedQty'] as num?)?.toInt() ?? 0;
          if (scanned >= ordered) continue;

          if (sku == code ||
              last4 == code ||
              (code.length >= 4 && sku.endsWith(code))) {
            await _shipmentSyncService.recordScanOffline(
              shipmentId: shipmentId,
              itemKey: entry.key.toString(),
              sku: (item['sku'] ?? '').toString(),
              scannedByUid: uid,
            );
            await _loadCachedShipmentsAndQueue();
            HapticFeedback.mediumImpact();
            Get.snackbar(
              'تم فرز القطعة أوفلاين ✓',
              'الشحنة $shipmentId · ${item['sku']} (بانتظار المزامنة: $_pendingScans)',
            );
            return;
          }
        }
      }
    }
    Get.snackbar(
      'لم يُطابق أي قطعة متبقية',
      'الكود $rawCode غير موجود أو اكتمل فرزه في الشحنات المخزنة',
    );
  }

  Future<void> _loadOrdersAndMasters() async {
    final db = FirebaseFirestore.instance;
    try {
      final ordSnap = await db.collection('orders').limit(50).get();
      final masters = await _trackingService.fetchMasterShipments(limit: 50);
      if (!mounted) return;
      setState(() {
        _orders = ordSnap.docs
            .map((d) => <String, dynamic>{'id': d.id, ...d.data()})
            .toList();
        _masters = masters;
      });
    } catch (e) {
      Get.snackbar('تعذّر تحميل الطلبات', '$e');
    }
  }

  Future<void> _loadFinanceAndInventory() async {
    try {
      final inv = await _finService.fetchLocalInventory(limit: 50);
      final setts = await _finService.fetchCashSettlements(limit: 50);
      if (!mounted) return;
      setState(() {
        _localInventory = inv;
        _settlements = setts;
      });
    } catch (e) {
      Get.snackbar('تعذّر تحميل المالية', '$e');
    }
  }

  void _runFinancialCalculation() {
    final summary = FinancialCalculatorService.calculate(
      orderId: _finOrderIdCtrl.text.trim().isEmpty
          ? 'YS-ORD-SAMPLE'
          : _finOrderIdCtrl.text.trim(),
      netSheinCostSar: double.tryParse(_netSheinSarCtrl.text.trim()) ?? 0,
      shippingCostSar: double.tryParse(_shipSarCtrl.text.trim()) ?? 0,
      exchangeRateAtOrder: double.tryParse(_rateOrderCtrl.text.trim()) ?? 413,
      exchangeRateAtPurchase:
          double.tryParse(_ratePurchaseCtrl.text.trim()) ?? 420,
      codRevenueYer: double.tryParse(_codYerCtrl.text.trim()) ?? 0,
      driverCommissionYer: double.tryParse(_driverCommCtrl.text.trim()) ?? 0,
      lockOnSave: _lockOnSave,
    );
    setState(() => _lastFinSummary = summary);
  }

  @override
  Widget build(BuildContext context) {
    final tabs = <({String label, IconData icon})>[
      (label: 'المقسّم الذكي', icon: Icons.auto_awesome_mosaic_outlined),
      (label: 'الفرز أوفلاين', icon: Icons.qr_code_scanner),
      (label: 'المجمّع والتتبع', icon: Icons.inventory_2_outlined),
      (label: 'الخزينة والمخزون', icon: Icons.account_balance_outlined),
      (label: 'الدليل وإعدادات R2', icon: Icons.menu_book_outlined),
    ];

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: Theme.of(context).cardColor,
              border: Border(
                bottom: BorderSide(color: Colors.grey.shade300, width: 0.7),
              ),
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: List.generate(tabs.length, (i) {
                  final selected = _tabIndex == i;
                  return Padding(
                    padding: const EdgeInsets.only(left: 8),
                    child: ChoiceChip(
                      avatar: Icon(tabs[i].icon, size: 16),
                      label: Text(
                        tabs[i].label,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight:
                              selected ? FontWeight.w900 : FontWeight.w600,
                        ),
                      ),
                      selected: selected,
                      onSelected: (_) {
                        setState(() => _tabIndex = i);
                        if (i == 2 && _orders.isEmpty) _loadOrdersAndMasters();
                        if (i == 3 && _localInventory.isEmpty) {
                          _loadFinanceAndInventory();
                        }
                      },
                    ),
                  );
                }),
              ),
            ),
          ),
          RoleGuideBanner(
            userRole: _currentUserRole,
            screenGuideKey: _activeTabGuideKey,
            guideService: _guideService,
            onCoachModeChanged: () {
              if (mounted) setState(() {});
            },
          ),
          Expanded(
            child: switch (_tabIndex) {
              0 => _buildSplitterTab(),
              1 => _buildOfflineSorterTab(),
              2 => _buildCollectorMasterTab(),
              3 => _buildFinanceInventoryTab(),
              _ => _buildGuideConfigTab(),
            },
          ),
        ],
      ),
    );
  }

  Widget _buildSplitterTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ElevatedButton.icon(
              onPressed: _loadingCoupons ? null : _fetchCouponsFromFirestore,
              icon: const Icon(Icons.sync, size: 17),
              label: Text(
                _loadingCoupons
                    ? 'جارٍ الجلب...'
                    : 'جلب الكوبونات (${_coupons.length})',
              ),
            ),
            OutlinedButton.icon(
              onPressed: _addCouponDialog,
              icon: const Icon(Icons.confirmation_number_outlined, size: 17),
              label: const Text('كوبون جديد'),
            ),
            GuidedActionButton(
              userRole: _currentUserRole,
              actionKey: 'btn_scan_coupon_ocr',
              guideService: _guideService,
              onConfirmedAction:
                  _loadingCoupons ? null : _scanCouponScreenshotAi,
              child: OutlinedButton.icon(
                onPressed: _loadingCoupons ? null : () {},
                icon: const Icon(Icons.auto_awesome, size: 17),
                label: const Text('استخراج كوبون (AI / OCR)'),
              ),
            ),
            OutlinedButton.icon(
              onPressed: _addSampleItemDialog,
              icon: const Icon(Icons.add_shopping_cart, size: 17),
              label: const Text('إضافة قطعة'),
            ),
            GuidedActionButton(
              userRole: _currentUserRole,
              actionKey: 'btn_import_live_cart',
              guideService: _guideService,
              onConfirmedAction: _loadCachedCouponsAndCart,
              child: OutlinedButton.icon(
                onPressed: () {},
                icon: const Icon(Icons.download_for_offline_outlined, size: 17),
                label: const Text('استيراد آخر سلة حية'),
              ),
            ),
            FilledButton.tonalIcon(
              onPressed:
                  _matchingScreenshotPrices ? null : _matchAppScreenshotPrices,
              icon: _matchingScreenshotPrices
                  ? const SizedBox(
                      width: 15,
                      height: 15,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.photo_camera_outlined, size: 17),
              label: Text(
                _matchingScreenshotPrices
                    ? 'جارٍ المطابقة...'
                    : 'مطابقة أسعار التطبيق بلقطة شاشة 📷',
              ),
            ),
            FilledButton.icon(
              onPressed: _recomputeSplitPlan,
              icon: const Icon(Icons.calculate_outlined, size: 17),
              label: const Text('تشغيل التقسيم الذكي'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            const Text('نمط التوزيع: ',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
            ChoiceChip(
              label: const Text('أعلى توفير'),
              selected: _splitMode == 'max_savings',
              onSelected: (_) {
                setState(() => _splitMode = 'max_savings');
                _recomputeSplitPlan();
              },
            ),
            const SizedBox(width: 8),
            ChoiceChip(
              label: const Text('أولوية الحسابات'),
              selected: _splitMode == 'priority',
              onSelected: (_) {
                setState(() => _splitMode = 'priority');
                _recomputeSplitPlan();
              },
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (_splitPlan != null) ...[
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'الإجمالي قبل الخصم: ${_splitPlan!.grossSar.toStringAsFixed(2)} ر.س · التوفير: ${_splitPlan!.totalDiscountSar.toStringAsFixed(2)} ر.س · الصافي: ${_splitPlan!.netSar.toStringAsFixed(2)} ر.س',
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 13,
                    ),
                  ),
                  const SizedBox(height: 8),
                  ..._splitPlan!.buckets.map((b) {
                    return Card(
                      elevation: 0,
                      color: b.meetsMinSpend
                          ? const Color(0xFFF5F3FF)
                          : const Color(0xFFFFF7ED),
                      child: ListTile(
                        title: Text(
                          '${b.accountAlias} · كود ${b.couponCode}',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        subtitle: Text(
                          'القطع: ${b.totalQty} · المجموع: ${b.subtotalSar.toStringAsFixed(2)} · الخصم: ${b.discountSar.toStringAsFixed(2)} · الصافي: ${b.netSar.toStringAsFixed(2)}'
                          '${b.meetsMinSpend ? "" : " (ينقص ${b.minSpendShortfallSar.toStringAsFixed(2)} للحد الأدنى)"}',
                          style: const TextStyle(fontSize: 12),
                        ),
                        trailing: IconButton(
                          tooltip: 'حفظ دفعة شراء',
                          icon: const Icon(Icons.save_outlined),
                          onPressed: () async {
                            final id =
                                await _splitterService.createBuyingBatch(
                              bucket: b,
                              orderIds: b.items
                                  .map((e) => e.orderId)
                                  .where((e) => e.isNotEmpty)
                                  .toList(),
                            );
                            Get.snackbar('تم الحفظ ✓', 'رقم الدفعة: $id');
                          },
                        ),
                      ),
                    );
                  }),
                  if (_splitPlan!.excludedItems.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        'قطع معزولة غير مؤهلة للكوبون (عناصر أخرى): ${_splitPlan!.excludedItems.length}',
                        style: const TextStyle(
                          color: Color(0xFFB45309),
                          fontWeight: FontWeight.w800,
                          fontSize: 12,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 8),
        Text(
          'القطع المحمّلة (${_cartItems.length})',
          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
        ),
        ..._cartItems.map(
          (item) => Card(
            child: ListTile(
              title: Text(item.title,
                  maxLines: 1, overflow: TextOverflow.ellipsis),
              subtitle: Text(
                'SKU: ${item.sku} · ${item.unitPriceSar} ر.س × ${item.qty} · ${item.isCouponEligible ? "مؤهل" : "عناصر أخرى"}',
                style: const TextStyle(fontSize: 11.5),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildOfflineSorterTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'شحنات محفوظة أوفلاين: ${_shipments.length}',
                        style: const TextStyle(fontWeight: FontWeight.w900),
                      ),
                      Text(
                        'عمليات مسح بانتظار المزامنة: $_pendingScans',
                        style: TextStyle(
                          fontSize: 12,
                          color: _pendingScans > 0
                              ? const Color(0xFFD97706)
                              : Colors.green,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
                GuidedActionButton(
                  userRole: _currentUserRole,
                  actionKey: 'btn_sync_offline',
                  guideService: _guideService,
                  onConfirmedAction:
                      _syncingShipments ? null : _syncShipmentsFromServer,
                  child: ElevatedButton.icon(
                    onPressed: _syncingShipments ? null : () {},
                    icon: const Icon(Icons.cloud_sync_outlined, size: 17),
                    label: Text(_syncingShipments ? 'جارٍ...' : 'مزامنة'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _manualSkuCtrl,
                decoration: const InputDecoration(
                  labelText: 'أدخل SKU أو آخر 4 أرقام للباركود',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
                onSubmitted: (v) async {
                  await _handleBarcodeScan(v);
                  _manualSkuCtrl.clear();
                },
              ),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              onPressed: () async {
                final uid = Get.find<AuthService>().uid ?? 'offline_sorter';
                await Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => SmartSorterCameraScreen(
                      sorterUid: Get.find<AuthService>().isManager ? '' : uid,
                      syncService: _shipmentSyncService,
                      userRole: _currentUserRole,
                      guideService: _guideService,
                    ),
                  ),
                );
                await _loadCachedShipmentsAndQueue();
              },
              icon: const Icon(Icons.document_scanner_outlined),
              label: const Text('كاميرا ذكية + OCR'),
            ),
            const SizedBox(width: 6),
            IconButton(
              tooltip: 'مسح سريع أحادي',
              onPressed: () async {
                final scanned = await SelooBarcodeScannerSheet.scanSingle(
                  context,
                  title: '📷 مسح باركود الفرز الموزع (Offline)',
                );
                if (scanned != null && scanned.isNotEmpty) {
                  await _handleBarcodeScan(scanned);
                }
              },
              icon: const Icon(Icons.qr_code_scanner),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (_shipments.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'لا توجد شحنات مخزنة محلياً — اضغط "مزامنة" لجلب الشحنات المسندة (.limit(50)) للعمل أوفلاين.',
                style: TextStyle(fontSize: 12.5),
              ),
            ),
          )
        else
          ..._shipments.map((s) {
            final totalOrd = (s['totalOrderedQty'] as num?)?.toInt() ?? 0;
            final totalScan = (s['totalScannedQty'] as num?)?.toInt() ?? 0;
            return Card(
              child: ListTile(
                title: Text(
                  '${s['gshNumber'] ?? s['shipmentId']} · تتبع ${s['trackingNumber'] ?? '—'}',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                subtitle: Text(
                  'الحالة: ${s['status'] ?? '—'} · الممسوح: $totalScan / $totalOrd',
                  style: const TextStyle(fontSize: 12),
                ),
              ),
            );
          }),
      ],
    );
  }

  Widget _buildCollectorMasterTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            ElevatedButton.icon(
              onPressed: _loadOrdersAndMasters,
              icon: const Icon(Icons.refresh),
              label: const Text('تحديث الطلبات والشحنات الرئيسية (حد 50)'),
            ),
            OutlinedButton.icon(
              onPressed: _showWhatsappTemplatesDialog,
              icon: const Icon(Icons.chat_outlined),
              label: const Text('قوالب واتساب (V3.2)'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'إنشاء رحلة شحن رئيسية (Master Shipment)',
                  style: TextStyle(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _masterOfficeCtrl,
                  decoration: const InputDecoration(
                    labelText: 'اسم مكتب الشحن / السائق في السعودية',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _masterCostCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'إجمالي تكلفة الشحن (ر.س)',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                ElevatedButton.icon(
                  onPressed: () async {
                    if (_masterOfficeCtrl.text.trim().isEmpty) return;
                    final id = await _trackingService.createMasterShipment(
                      ksaOfficeName: _masterOfficeCtrl.text.trim(),
                      totalShippingCostSar:
                          double.tryParse(_masterCostCtrl.text.trim()) ?? 0,
                      childShipmentIds: _shipments
                          .map((e) => (e['shipmentId'] ?? '').toString())
                          .take(10)
                          .toList(),
                    );
                    _masterOfficeCtrl.clear();
                    _masterCostCtrl.clear();
                    await _loadOrdersAndMasters();
                    Get.snackbar('تمت الإضافة ✓', 'رحلة رئيسية: $id');
                  },
                  icon: const Icon(Icons.local_shipping_outlined),
                  label: const Text('تسجيل رحلة رئيسية'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Text(
          'الرحلات الرئيسية (${_masters.length})',
          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
        ),
        ..._masters.map((m) {
          final id = (m['id'] ?? '').toString();
          return Card(
            child: ListTile(
              title: Text('${m['ksaOfficeName'] ?? 'مكتب'} · ${m['status'] ?? ''}'),
              subtitle: Text(
                'التكلفة: ${m['totalShippingCostSar'] ?? 0} ر.س · شحنات: ${((m['childShipmentIds'] as List?) ?? const []).length}',
                style: const TextStyle(fontSize: 12),
              ),
              trailing: m['status'] == 'arrived_hq'
                  ? const Icon(Icons.verified, color: Colors.green)
                  : TextButton(
                      onPressed: () async {
                        await _trackingService.markMasterArrivedHq(id);
                        await _loadOrdersAndMasters();
                      },
                      child: const Text('وصول للمقر'),
                    ),
            ),
          );
        }),
        const SizedBox(height: 10),
        Text(
          'الطلبات المتاحة لشاشة المجمّع والتتبع (${_orders.length})',
          style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
        ),
        ..._orders.map((o) {
          final oid = (o['id'] ?? '').toString();
          return Card(
            child: ListTile(
              title: Text(
                '${o['orderNo'] ?? oid} · ${o['customerName'] ?? ''}',
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
              subtitle: Text(
                'المدينة: ${o['city'] ?? '—'} · الحالة: ${o['status'] ?? '—'} · الكيس: ${o['bagCode'] ?? 'غير مختوم'}',
                style: const TextStyle(fontSize: 11.5),
              ),
              trailing: IconButton(
                icon: const Icon(Icons.open_in_new),
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => CollectorOrderScreen(
                        orderId: oid,
                        userRole: _currentUserRole,
                        guideService: _guideService,
                      ),
                    ),
                  );
                },
              ),
            ),
          );
        }),
      ],
    );
  }

  Widget _buildFinanceInventoryTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'حاسبة الأرباح وفروق الصرف (FX Variance)',
                  style: TextStyle(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _finOrderIdCtrl,
                  decoration: const InputDecoration(
                    labelText: 'رقم الطلب (Order ID)',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _netSheinSarCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'صافي شي إن (ر.س)',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _shipSarCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'تكلفة الشحن (ر.س)',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _rateOrderCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'صرف عند الطلب',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _ratePurchaseCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'صرف عند الشراء',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _codYerCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'التحصيل باليمني',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: _driverCommCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'عمولة المندوب',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                SwitchListTile(
                  title: const Text('قفل السجل المالي بعد الحفظ (isFinancialLocked)'),
                  value: _lockOnSave,
                  onChanged: (v) => setState(() => _lockOnSave = v),
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    ElevatedButton.icon(
                      onPressed: _runFinancialCalculation,
                      icon: const Icon(Icons.calculate_outlined),
                      label: const Text('احسب الصافي'),
                    ),
                    if (_lastFinSummary != null)
                      FilledButton.icon(
                        onPressed: () async {
                          await _finService.saveOrderFinancials(_lastFinSummary!);
                          Get.snackbar('تم الحفظ ✓', 'تم ترحيل البيانات إلى order_financials');
                        },
                        icon: const Icon(Icons.save_outlined),
                        label: const Text('حفظ في الخزينة'),
                      ),
                  ],
                ),
                if (_lastFinSummary != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    'فرق الصرف (FX): ${_lastFinSummary!.fxVarianceYer.toStringAsFixed(2)} ر.ي · صافي الربح: ${_lastFinSummary!.netProfitYer.toStringAsFixed(2)} ر.ي',
                    style: TextStyle(
                      fontWeight: FontWeight.w900,
                      color: _lastFinSummary!.netProfitYer >= 0
                          ? Colors.green.shade800
                          : Colors.red.shade800,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'تسليم العهدة + إثبات الكاميرا (Cloudflare R2 <=150KB)',
                  style: TextStyle(fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 8),
                ElevatedButton.icon(
                  onPressed: () async {
                    try {
                      final oid = _finOrderIdCtrl.text.trim().isEmpty
                          ? 'ORD-${DateTime.now().millisecondsSinceEpoch % 100000}'
                          : _finOrderIdCtrl.text.trim();
                      final r = await _r2Service.captureAndUploadProof(
                        folder: 'proof',
                        docId: oid,
                      );
                      setState(() => _lastProofUrl = r.url);
                      Get.snackbar(
                        'تم الرفع إلى R2 ✓',
                        'الحجم ${(r.byteLength / 1024).toStringAsFixed(0)} KB بدون Base64 في Firestore',
                      );
                    } catch (e) {
                      Get.snackbar('تعذّر الرفع إلى R2', '$e');
                    }
                  },
                  icon: const Icon(Icons.camera_alt_outlined),
                  label: const Text('التقاط إثبات تسليم بالكاميرا ورفعه إلى R2'),
                ),
                if (_lastProofUrl.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: SelectableText(
                      'رابط R2: $_lastProofUrl',
                      style: const TextStyle(fontSize: 11),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'المخزون المحلي (${_localInventory.length}) · تسويات (${_settlements.length})',
              style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 13),
            ),
            TextButton.icon(
              onPressed: _loadFinanceAndInventory,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('تحديث'),
            ),
          ],
        ),
        ..._localInventory.map(
          (item) => Card(
            child: ListTile(
              title: Text((item['title'] ?? 'منتج محلي').toString()),
              subtitle: Text(
                'SKU: ${item['sku'] ?? '—'} · المتاح: ${item['availableQty'] ?? 1} · سعر البيع: ${item['sellPriceYer'] ?? item['resalePriceYer'] ?? 0} ر.ي',
                style: const TextStyle(fontSize: 12),
              ),
              trailing: TextButton(
                onPressed: () async {
                  try {
                    await _localInvService.sellLocalItem(
                      inventoryDocId: (item['id'] ?? '').toString(),
                      soldQty: 1,
                    );
                    await _loadFinanceAndInventory();
                    Get.snackbar('تم البيع محلياً ✓', 'تم خصم الكمية بذرية (Transaction)');
                  } catch (e) {
                    Get.snackbar('تنبيه المخزون', '$e');
                  }
                },
                child: const Text('بيع قطعة (ذري)'),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildGuideConfigTab() {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 0),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'إعدادات السحابة الحرة (app_config/shein_bridge & Cloudflare R2)',
                    style: TextStyle(fontWeight: FontWeight.w900, fontSize: 12.5),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _r2UrlCtrl,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'Cloudflare R2 Worker URL',
                      hintText: 'https://yemen-seloo-r2-proofs.your-subdomain.workers.dev',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _fcmUrlCtrl,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'Cloudflare FCM Push Worker URL (V3.2)',
                      hintText: 'https://yemen-seloo-fcm.your-subdomain.workers.dev',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _priceMatchUrlCtrl,
                    textDirection: TextDirection.ltr,
                    decoration: const InputDecoration(
                      labelText: 'خادم مطابقة أسعار التطبيق المجاني (Price-Match Worker)',
                      hintText: 'https://yemen-seloo-price-match.your-subdomain.workers.dev',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  ElevatedButton.icon(
                    onPressed: () async {
                      await _trackingService.saveSheinBridgeConfig(<String, dynamic>{
                        'r2WorkerUrl': _r2UrlCtrl.text.trim(),
                        'fcmWorkerUrl': _fcmUrlCtrl.text.trim(),
                        'priceMatchWorkerUrl': _priceMatchUrlCtrl.text.trim(),
                      });
                      Get.snackbar(
                        'تم الحفظ ✓',
                        'حُفظ الإعداد في app_config/shein_bridge مع كاش 24 ساعة',
                      );
                    },
                    icon: const Icon(Icons.cloud_done_outlined),
                    label: const Text('حفظ إعدادات R2 والجسر'),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => const PricingRequestsQueueScreen(),
                            ),
                          ),
                          icon: const Icon(Icons.price_check_outlined, size: 17),
                          label: const Text('غرفة تسعير العملاء'),
                        ),
                      ),
                      if (Get.isRegistered<AuthService>() &&
                          Get.find<AuthService>().isManager) ...<Widget>[
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () => Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) => const SystemLimitsScreen(),
                              ),
                            ),
                            icon: const Icon(Icons.tune_rounded, size: 17),
                            label: const Text('حدود النظام والماسح'),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 8),
                  Center(
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: _onVersionTap,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 4,
                        ),
                        child: Text(
                          'الإصدار: 1.0 · V3.2',
                          style: TextStyle(
                            fontSize: 11,
                            color: Colors.grey.shade500,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        const Expanded(child: WorkGuideScreen()),
      ],
    );
  }
}
