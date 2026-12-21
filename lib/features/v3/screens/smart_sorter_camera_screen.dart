import 'package:flutter/material.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../services/contextual_guide_service.dart';
import '../services/offline_shipment_sync_service.dart';
import '../../historical_orders/data/historical_order_service.dart';
import '../widgets/contextual_guide_widgets.dart';

class MatchedShipmentItem {
  final String shipmentId;
  final String itemKey;
  final Map<String, dynamic> item;

  MatchedShipmentItem({
    required this.shipmentId,
    required this.itemKey,
    required this.item,
  });
}

class SmartSorterCameraScreen extends StatefulWidget {
  final String sorterUid;
  final OfflineShipmentSyncService syncService;
  final String userRole;
  final ContextualGuideService? guideService;

  const SmartSorterCameraScreen({
    super.key,
    required this.sorterUid,
    required this.syncService,
    this.userRole = 'sorter',
    this.guideService,
  });

  /// استخراج رقم الـ SKU أو آخر 4 أرقام من النص المقروء
  static List<String> extractCandidateCodes(String rawText) {
    final normalized = rawText.toUpperCase().replaceAll(RegExp(r'\s+'), ' ');
    final candidates = <String>{};

    // 1. نمط SKU شي إن (حرفان + أرقام طويلة)
    for (final m in RegExp(r'[A-Z]{2}\d{6,16}').allMatches(normalized)) {
      final full = m.group(0)!;
      candidates.add(full);
      candidates.add(full.substring(full.length - 4));
    }

    // 2. أي سلسلة من 4 أرقام متتالية كخيار احتياطي عند تلف جزء من الملصق
    for (final m in RegExp(r'\b\d{4,}\b').allMatches(normalized)) {
      final digits = m.group(0)!;
      candidates.add(digits.substring(digits.length - 4));
    }
    return candidates.toList();
  }

  @override
  State<SmartSorterCameraScreen> createState() =>
      _SmartSorterCameraScreenState();
}

class _SmartSorterCameraScreenState extends State<SmartSorterCameraScreen> {
  final MobileScannerController _scannerController = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
  );
  final ImagePicker _picker = ImagePicker();
  bool _isProcessing = false;
  String? _lastFeedback;
  late final ContextualGuideService _guideService;

  @override
  void initState() {
    super.initState();
    _guideService = widget.guideService ?? ContextualGuideService();
    _guideService.initAndSyncForRole(widget.userRole);
  }

  @override
  void dispose() {
    _scannerController.dispose();
    super.dispose();
  }

  Future<List<MatchedShipmentItem>> _findMatchesInAssignedShipments(
    List<String> codes,
  ) async {
    final shipments =
        await widget.syncService.getCachedShipments(widget.sorterUid);
    final matches = <MatchedShipmentItem>[];
    final normalizedCodes = codes.map((c) => c.toUpperCase()).toSet();

    for (final shipment in shipments) {
      final shipmentId = (shipment['shipmentId'] ?? '').toString();
      final items = Map<String, dynamic>.from(
        (shipment['items'] is Map) ? shipment['items'] as Map : const {},
      );

      items.forEach((itemKey, rawItem) {
        if (rawItem is! Map) return;
        final item = Map<String, dynamic>.from(rawItem);
        final int qty = ((item['orderedQty'] ?? item['qty'] ?? 1) as num).toInt();
        final int scanned = ((item['scannedQty'] ?? 0) as num).toInt();
        if (scanned >= qty) return;

        final sku = (item['sku'] ?? '').toString().toUpperCase();
        final rawLast4 = (item['skuLast4'] ?? '').toString().toUpperCase();
        final last4 = rawLast4.isNotEmpty
            ? rawLast4
            : (sku.length >= 4 ? sku.substring(sku.length - 4) : sku);

        final matchedFull = sku.isNotEmpty && normalizedCodes.contains(sku);
        final matchedLast4 =
            last4.isNotEmpty && normalizedCodes.contains(last4);

        if (matchedFull || matchedLast4) {
          matches.add(MatchedShipmentItem(
            shipmentId: shipmentId,
            itemKey: itemKey,
            item: item,
          ));
        }
      });
    }
    return matches;
  }

  Future<void> _handleCodeInput(List<String> candidateCodes) async {
    if (_isProcessing || candidateCodes.isEmpty) return;
    setState(() => _isProcessing = true);

    try {
      final matches = await _findMatchesInAssignedShipments(candidateCodes);
      if (!mounted) return;
      if (matches.isEmpty) {
        try {
          final historicalMatches =
              await HistoricalOrderService().findHistoricalBySkuLast4(candidateCodes);
          if (!mounted) return;
          if (historicalMatches.isNotEmpty) {
            await _showHistoricalMatchesDialog(historicalMatches);
            return;
          }
        } catch (_) {
          // عدم تعطيل الفرز عند غياب الإنترنت أو تعذر قراءة الطلبات التاريخية
        }
        _showMessage(
          'لم يتم العثور على قطعة مطابقة في شحناتك المسندة',
          isError: true,
        );
        return;
      }

      if (matches.length == 1) {
        await _confirmAndRecordScan(matches.first);
      } else {
        // حل تشابه آخر 4 أرقام باختيار المفرز الدقيق
        final chosen = await _showDisambiguationSheet(matches);
        if (chosen != null) {
          await _confirmAndRecordScan(chosen);
        }
      }
    } finally {
      if (mounted) setState(() => _isProcessing = false);
    }
  }

  Future<void> _confirmAndRecordScan(MatchedShipmentItem target) async {
    try {
      await widget.syncService.recordScanOffline(
        sorterUid: widget.sorterUid,
        shipmentId: target.shipmentId,
        itemKey: target.itemKey,
        sku: (target.item['sku'] ?? '').toString(),
      );
      final title = (target.item['title'] ?? target.item['sku'] ?? 'قطعة').toString();
      final newQty = ((target.item['scannedQty'] ?? 0) as num).toInt() + 1;
      final totalQty =
          ((target.item['orderedQty'] ?? target.item['qty'] ?? 1) as num).toInt();
      _showMessage(
        '✅ تم فرز: $title ($newQty / $totalQty) - قسم ${target.item['splitGroup'] ?? '-'}',
      );
    } catch (e) {
      _showMessage(e.toString().replaceFirst('Exception: ', ''), isError: true);
    }
  }

  Future<MatchedShipmentItem?> _showDisambiguationSheet(
    List<MatchedShipmentItem> matches,
  ) {
    return showModalBottomSheet<MatchedShipmentItem>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'تشابه آخر 4 أرقام — اختر القطعة الصحيحة:',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  children: matches.map((m) {
                    final it = m.item;
                    final qty = (it['orderedQty'] ?? it['qty'] ?? 1);
                    return Card(
                      child: ListTile(
                        title: Text((it['title'] ?? it['sku'] ?? 'قطعة').toString()),
                        subtitle: Text(
                          'شحنة: ${m.shipmentId} | المقاس: ${it['size'] ?? '-'} | '
                          'قسم: ${it['splitGroup'] ?? '-'} | طلب: ${it['orderId'] ?? '-'}',
                        ),
                        trailing: Text('${it['scannedQty'] ?? 0}/$qty'),
                        onTap: () => Navigator.pop(ctx, m),
                      ),
                    );
                  }).toList(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// قراءة الملصق التالف عبر ML Kit OCR محلياً بدون إنترنت
  Future<void> _scanDamagedBarcodeWithOcr() async {
    await _scannerController.stop();
    try {
      final photo =
          await _picker.pickImage(source: ImageSource.camera, imageQuality: 90);
      if (photo == null) return;

      final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
      try {
        final recognized =
            await recognizer.processImage(InputImage.fromFilePath(photo.path));
        final codes =
            SmartSorterCameraScreen.extractCandidateCodes(recognized.text);
        if (codes.isEmpty) {
          _showMessage(
            'لم يتمكن الـ OCR من قراءة أرقام واضحة، حاول تقريب الكاميرا',
            isError: true,
          );
        } else {
          await _handleCodeInput(codes);
        }
      } finally {
        await recognizer.close();
      }
    } finally {
      if (mounted) {
        await _scannerController.start();
      }
    }
  }

  Future<void> _showHistoricalMatchesDialog(
    List<HistoricalBarcodeMatch> matches,
  ) {
    final first = matches.first;
    _showMessage(first.cardMessage);
    return showDialog<void>(
      context: context,
      builder: (ctx) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تعرّف على طلب سابق'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: matches.map((m) {
                return Card(
                  color: Colors.amber.shade50,
                  margin: const EdgeInsets.only(bottom: 8),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          m.cardMessage,
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 13.5,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'رقم المرجع: ${m.previousOrderRef} · SKU ****${m.matchedSkuLast4}',
                          style: TextStyle(
                            fontSize: 11.5,
                            color: Colors.grey.shade700,
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('إغلاق'),
            ),
          ],
        ),
      ),
    );
  }

  void _showMessage(String msg, {bool isError = false}) {
    if (!mounted) return;
    setState(() => _lastFeedback = msg);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        backgroundColor: isError ? Colors.red.shade700 : Colors.green.shade700,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('فرز الشحنة بالكاميرا الذكية')),
        body: Column(
          children: [
            RoleGuideBanner(
              userRole: widget.userRole,
              screenGuideKey: 'screen_sorter_camera',
              guideService: _guideService,
              onCoachModeChanged: () {
                if (mounted) setState(() {});
              },
            ),
            Expanded(
              flex: 3,
              child: MobileScanner(
                controller: _scannerController,
                onDetect: (capture) {
                  final raw = capture.barcodes.firstOrNull?.rawValue;
                  if (raw != null && raw.isNotEmpty) {
                    _handleCodeInput(
                      SmartSorterCameraScreen.extractCandidateCodes(raw),
                    );
                  }
                },
              ),
            ),
            if (_lastFeedback != null)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                color: Colors.grey.shade100,
                child: Text(_lastFeedback!, textAlign: TextAlign.center),
              ),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: GuidedActionButton(
                      userRole: widget.userRole,
                      actionKey: 'btn_ocr_damaged',
                      guideService: _guideService,
                      onConfirmedAction:
                          _isProcessing ? null : _scanDamagedBarcodeWithOcr,
                      child: SizedBox(
                        width: double.infinity,
                        child: ElevatedButton.icon(
                          onPressed: _isProcessing ? null : () {},
                          icon: const Icon(Icons.document_scanner),
                          label: const Text('باركود تالف (قراءة OCR)'),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
