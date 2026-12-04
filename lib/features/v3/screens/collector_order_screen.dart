import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';

import '../../../core/services/auth_service.dart';
import '../services/contextual_guide_service.dart';
import '../services/public_tracking_service.dart';
import '../widgets/contextual_guide_widgets.dart';

class CollectorOrderScreen extends StatefulWidget {
  const CollectorOrderScreen({
    super.key,
    required this.orderId,
    this.userRole,
    this.guideService,
  });

  final String orderId;
  final String? userRole;
  final ContextualGuideService? guideService;

  @override
  State<CollectorOrderScreen> createState() => _CollectorOrderScreenState();
}

class _CollectorOrderScreenState extends State<CollectorOrderScreen> {
  final TextEditingController _bagCtrl = TextEditingController();
  final TextEditingController _driverCtrl = TextEditingController();
  final PublicTrackingService _trackingService = PublicTrackingService();
  late final ContextualGuideService _guideService;
  late final String _userRole;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _guideService = widget.guideService ?? ContextualGuideService();
    _userRole = widget.userRole ??
        (Get.isRegistered<AuthService>()
            ? (Get.find<AuthService>().user.value?.role ?? 'customer')
            : 'customer');
    _guideService.initAndSyncForRole(_userRole);
  }

  @override
  void dispose() {
    _bagCtrl.dispose();
    _driverCtrl.dispose();
    super.dispose();
  }

  Future<void> _sealAndPublish({
    required Map<String, dynamic> orderData,
    required bool allScanned,
  }) async {
    final bagCode = _bagCtrl.text.trim();
    if (bagCode.isEmpty) {
      Get.snackbar('مطلوب', 'أدخل رقم الكيس / التغليف (Bag Code) قبل الختم');
      return;
    }
    if (!allScanned) {
      Get.snackbar(
        'الفرز غير مكتمل',
        'تأكد من مسح جميع القطع المرتبطة بالطلب داخل الشحنات أولاً',
      );
      return;
    }

    setState(() => _saving = true);
    try {
      final auth = Get.find<AuthService>();
      final uid = auth.uid ?? '';
      final customerName = (orderData['customerName'] ??
              (orderData['address'] is Map
                  ? (orderData['address'] as Map)['receiverName']
                  : null) ??
              'عميل يمن سيلو')
          .toString();
      final city = (orderData['city'] ??
              (orderData['address'] is Map
                  ? (orderData['address'] as Map)['city']
                  : null) ??
              '')
          .toString();
      final gshNumbers = ((orderData['gshNumbers'] as List?) ?? const [])
          .map((e) => e.toString())
          .toList();
      final totalItems = (orderData['totalItemsCount'] as num?)?.toInt() ??
          (orderData['items'] is Map
              ? (orderData['items'] as Map).length
              : (orderData['items'] is List
                  ? (orderData['items'] as List).length
                  : 0));
      final driverId = _driverCtrl.text.trim();
      final nextStatus =
          driverId.isNotEmpty ? 'out_for_delivery' : 'collected_bag';

      final token = await _trackingService.publishSanitizedTracking(
        orderId: widget.orderId,
        customerName: customerName,
        city: city,
        status: nextStatus,
        totalItemsCount: totalItems,
        gshNumbers: gshNumbers,
        existingToken: orderData['publicTrackingToken']?.toString(),
      );

      await FirebaseFirestore.instance
          .collection('orders')
          .doc(widget.orderId)
          .update(<String, dynamic>{
        'bagCode': bagCode,
        'collectorId': uid,
        if (driverId.isNotEmpty) 'assignedDriverId': driverId,
        'status': nextStatus,
        'publicTrackingToken': token,
        'updatedAt': FieldValue.serverTimestamp(),
      });

      final msg = PublicTrackingService.buildWhatsAppTrackingMessage(
        customerName: customerName,
        orderId: widget.orderId,
        trackingToken: token,
        status: nextStatus,
      );
      await Clipboard.setData(ClipboardData(text: msg));

      Get.snackbar(
        'تم ختم الكيس ✓',
        'تم حفظ الكيس $bagCode ونسخ رسالة التتبع العام الآمن للعميل',
      );
    } catch (e) {
      Get.snackbar('تعذّر الختم', '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final db = FirebaseFirestore.instance;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: Text('شاشة المجمّع · ${widget.orderId}'),
        ),
        body: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
          stream: db.collection('orders').doc(widget.orderId).snapshots(),
          builder: (context, orderSnap) {
            if (orderSnap.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }
            if (!orderSnap.hasData || !orderSnap.data!.exists) {
              return const Center(child: Text('الطلب غير موجود'));
            }
            final orderData = orderSnap.data!.data() ?? <String, dynamic>{};
            if (_bagCtrl.text.isEmpty &&
                (orderData['bagCode'] ?? '').toString().isNotEmpty) {
              _bagCtrl.text = orderData['bagCode'].toString();
            }
            if (_driverCtrl.text.isEmpty &&
                (orderData['assignedDriverId'] ?? '').toString().isNotEmpty) {
              _driverCtrl.text = orderData['assignedDriverId'].toString();
            }

            final rawItems = orderData['items'];
            final orderItems = <Map<String, dynamic>>[];
            if (rawItems is Map) {
              rawItems.forEach((k, v) {
                if (v is Map) {
                  orderItems.add(<String, dynamic>{
                    'itemKey': k.toString(),
                    ...Map<String, dynamic>.from(v),
                  });
                }
              });
            } else if (rawItems is List) {
              for (int i = 0; i < rawItems.length; i++) {
                final v = rawItems[i];
                if (v is Map) {
                  orderItems.add(<String, dynamic>{
                    'itemKey': 'item_$i',
                    ...Map<String, dynamic>.from(v),
                  });
                }
              }
            }

            return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: db
                  .collection('shipments')
                  .where('orderIds', arrayContains: widget.orderId)
                  .limit(25)
                  .snapshots(),
              builder: (context, shipSnap) {
                final shipDocs = shipSnap.data?.docs ?? const [];
                final scannedBySku = <String, int>{};
                final orderedBySku = <String, int>{};

                for (final doc in shipDocs) {
                  final sData = doc.data();
                  final items = sData['items'];
                  if (items is Map) {
                    items.forEach((_, v) {
                      if (v is Map &&
                          (v['orderId']?.toString() ?? '') == widget.orderId) {
                        final sku = (v['sku'] ?? '').toString();
                        final oq = (v['orderedQty'] as num?)?.toInt() ?? 1;
                        final sq = (v['scannedQty'] as num?)?.toInt() ?? 0;
                        orderedBySku[sku] = (orderedBySku[sku] ?? 0) + oq;
                        scannedBySku[sku] = (scannedBySku[sku] ?? 0) + sq;
                      }
                    });
                  }
                }

                final hasShipments = shipDocs.isNotEmpty;
                final allScanned = !hasShipments ||
                    orderedBySku.entries.every(
                      (e) => (scannedBySku[e.key] ?? 0) >= e.value,
                    );

                final hasCustom = orderData['hasCustomItems'] == true ||
                    orderItems.any((e) => e['isCustom'] == true);

                return ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'العميل: ${orderData['customerName'] ?? orderData['userId'] ?? '—'}',
                              style: const TextStyle(
                                fontWeight: FontWeight.w900,
                                fontSize: 15,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'المدينة: ${orderData['city'] ?? '—'} · الحالة: ${orderData['status'] ?? '—'}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            if (hasCustom) ...[
                              const SizedBox(height: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFFF7ED),
                                  border: Border.all(
                                    color: const Color(0xFFF97316),
                                  ),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: const Text(
                                  '⚠️ يحتوي الطلب على قطع بمقاس/تفصيل خاص (isCustom) — راجع التطابق بدقة قبل الختم',
                                  style: TextStyle(
                                    color: Color(0xFFC2410C),
                                    fontWeight: FontWeight.w800,
                                    fontSize: 12,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'الشحنات المرتبطة (${shipDocs.length})',
                      style: const TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 6),
                    if (shipDocs.isEmpty)
                      const Card(
                        child: Padding(
                          padding: EdgeInsets.all(12),
                          child: Text(
                            'لا توجد شحنات V3.1 مربوطة بهذا الطلب بعد — يمكنك المراجعة من القائمة أدناه.',
                            style: TextStyle(fontSize: 12),
                          ),
                        ),
                      )
                    else
                      ...shipDocs.map((d) {
                        final m = d.data();
                        return Card(
                          child: ListTile(
                            leading: Icon(
                              m['status'] == 'sorted_complete'
                                  ? Icons.check_circle
                                  : Icons.inventory_2_outlined,
                              color: m['status'] == 'sorted_complete'
                                  ? Colors.green
                                  : Colors.deepPurple,
                            ),
                            title: Text('شحنة ${m['gshNumber'] ?? d.id}'),
                            subtitle: Text(
                              'التتبع: ${m['trackingNumber'] ?? '—'} · الممسوح: ${m['totalScannedQty'] ?? 0}/${m['totalOrderedQty'] ?? 0}',
                              style: const TextStyle(fontSize: 12),
                            ),
                          ),
                        );
                      }),
                    const SizedBox(height: 12),
                    Text(
                      'قطع الطلب (${orderItems.length})',
                      style: const TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 6),
                    ...orderItems.map((item) {
                      final sku = (item['sku'] ?? item['goodsId'] ?? '').toString();
                      final isCustom = item['isCustom'] == true;
                      final qty = (item['qty'] as num?)?.toInt() ?? 1;
                      final scanned = scannedBySku[sku] ?? 0;
                      return Card(
                        child: ListTile(
                          title: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  (item['title'] ?? 'منتج').toString(),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                              if (isCustom)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.orange.shade100,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: const Text(
                                    'تفصيل خاص',
                                    style: TextStyle(
                                      color: Color(0xFF9A3412),
                                      fontSize: 10,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          subtitle: Text(
                            'SKU: $sku · المقاس: ${item['size'] ?? '—'} · الكمية: $qty · مفروز: $scanned',
                            style: const TextStyle(fontSize: 11.5),
                          ),
                        ),
                      );
                    }),
                    const SizedBox(height: 16),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            TextField(
                              controller: _bagCtrl,
                              decoration: const InputDecoration(
                                labelText: 'رقم الكيس / التغليف النهائي (Bag Code)',
                                hintText: 'مثال: BAG-SAN-042',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              controller: _driverCtrl,
                              decoration: const InputDecoration(
                                labelText: 'معرّف المندوب المُعيّن (اختياري)',
                                hintText: 'UID الخاص بالمندوب',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 12),
                            GuidedActionButton(
                              userRole: _userRole,
                              actionKey: 'btn_close_bag',
                              guideService: _guideService,
                              onConfirmedAction: _saving
                                  ? null
                                  : () => _sealAndPublish(
                                        orderData: orderData,
                                        allScanned: allScanned,
                                      ),
                              child: SizedBox(
                                width: double.infinity,
                                child: ElevatedButton.icon(
                                  onPressed: _saving ? null : () {},
                                  icon: const Icon(Icons.lock_outline),
                                  label: Text(
                                    _saving
                                        ? 'جارٍ الختم...'
                                        : 'ختم الكيس وإصدار التتبع العام الآمن',
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                );
              },
            );
          },
        ),
      ),
    );
  }
}
