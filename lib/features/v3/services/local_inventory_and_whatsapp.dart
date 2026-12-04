import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:url_launcher/url_launcher.dart';

class LocalInventoryService {
  final FirebaseFirestore _db;

  LocalInventoryService({FirebaseFirestore? firestore})
      : _db = firestore ?? FirebaseFirestore.instance;

  /// تحويل قطعة مرفوضة أو مرتجعة إلى المخزون المحلي القابل للبيع الفوري في اليمن
  Future<void> moveRejectedItemToLocalInventory({
    required String sourceOrderId,
    required String sku,
    required String title,
    required String size,
    required int qty,
    required int costYer,
    required int sellPriceYer,
    String? imageUrl,
  }) async {
    final cleanSku = sku.trim();
    await _db.collection('local_inventory').add({
      'sourceOrderId': sourceOrderId.trim(),
      'sku': cleanSku,
      'skuLast4': cleanSku.length >= 4
          ? cleanSku.substring(cleanSku.length - 4)
          : cleanSku,
      'title': title.trim(),
      'size': size.trim(),
      'availableQty': qty,
      'costYer': costYer,
      'sellPriceYer': sellPriceYer,
      'resalePriceYer': sellPriceYer,
      'imageUrl': imageUrl ?? '',
      'status': 'available',
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    });
  }

  /// بيع قطعة من المخزون المحلي بذرية تمنع البيع على المكشوف
  Future<void> sellLocalItem({
    required String inventoryDocId,
    required int soldQty,
  }) async {
    if (soldQty <= 0) {
      throw Exception('يجب أن تكون الكمية المباعة أكبر من صفر');
    }
    final ref = _db.collection('local_inventory').doc(inventoryDocId);
    await _db.runTransaction((tx) async {
      final snap = await tx.get(ref);
      if (!snap.exists) throw Exception('العنصر غير موجود');
      final data = snap.data() ?? <String, dynamic>{};
      final int currentQty = ((data['availableQty'] ?? 1) as num).toInt();
      if (currentQty < soldQty) {
        throw Exception('الكمية المتوفرة غير كافية ($currentQty)');
      }
      final remaining = currentQty - soldQty;
      tx.update(ref, {
        'availableQty': remaining,
        'status': remaining == 0 ? 'sold_out' : 'available',
        if (remaining == 0) 'soldAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    });
  }
}

class WhatsappTemplateService {
  /// رسالة قصيرة للعميل برابط تتبع واحد مشفر لتجنب حظر الحساب
  static String buildCustomerTrackingMessage({
    required String customerName,
    required String orderId,
    required String trackingUrl,
    bool hasCustomItems = false,
  }) {
    final customNote = hasCustomItems
        ? '\nملاحظة: طلبك يحتوي على قطعة تفصيل خاص قد تصل بشحنة لاحقة.'
        : '';
    return 'أهلاً $customerName،\n'
        'تم تحديث حالة طلبك رقم ($orderId) لدى يمن سيلو.$customNote\n'
        'يمكنك متابعة طلبك والتحقق من القطع عبر الرابط:\n$trackingUrl';
  }

  /// قالب تغير السعر أو نفاد القطعة للعميل
  static String buildPriceOrStockAlertMessage({
    required String customerName,
    required String itemTitle,
    required bool isOutOfStock,
    int? priceDifferenceYer,
  }) {
    if (isOutOfStock) {
      return 'مرحباً $customerName،\n'
          'نود إشعارك بأن القطعة ($itemTitle) قد نفدت من شي إن لحظة الشراء.\n'
          'هل ترغب باستبدالها بقطعة أخرى أم خصم قيمتها من الفاتورة؟';
    }
    return 'مرحباً $customerName،\n'
        'ارتفع سعر القطعة ($itemTitle) في سلة شي إن بمقدار ${priceDifferenceYer ?? 0} ريال يمني عن وقت التسعير.\n'
        'هل نعتمد الشراء بالسعر الجديد أم نلغي هذه القطعة؟';
  }

  /// قالب الشحنات المشتركة (Master Shipments) لموظف التتبع في اليمن
  static String buildMasterShipmentTemplate({
    required String masterTrackingNumber,
    required List<String> gshNumbers,
    required List<String> orderIds,
    required int totalPieces,
  }) {
    return 'حزمة شحن مشتركة\n'
        'رقم التتبع الموحد: $masterTrackingNumber\n'
        'أرقام GSH: ${gshNumbers.join(' , ')}\n'
        'الطلبات المرتبطة: ${orderIds.join(' , ')}\n'
        'إجمالي القطع: $totalPieces';
  }

  static Future<void> openWhatsappChat({
    required String phoneInternational,
    required String message,
  }) async {
    final cleanPhone = phoneInternational.replaceAll(RegExp(r'[^\d]'), '');
    final encoded = Uri.encodeComponent(message);
    final uri = Uri.parse('https://wa.me/$cleanPhone?text=$encoded');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }
}
