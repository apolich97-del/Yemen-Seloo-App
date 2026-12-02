import 'package:get_storage/get_storage.dart';
import '../models/manager_ops.dart';

/// مخزن الكاش المحلي وطابور الفرز الأوفلاين (Offline-First Sorter).
/// يعمل بلا إنترنت ويحفظ الشحنات والفرز وطابور المزامنة داخل GetStorage.
class OfflineSortingCache {
  static const String shipmentsKey = 'seloo_offline_shipments_v1';
  static const String recordsKey = 'seloo_offline_sorting_records_v1';
  static const String sortQueueKey = 'seloo_offline_sort_queue_v1';

  /// تشفير وفك تشفير قائمة شحنات بشكل نقي (مفيد أيضاً للاختبارات الأوفلاين).
  static List<Map<String, dynamic>> encodeShipments(List<SheinShipment> list) =>
      list.map((s) => s.toCacheJson()).toList();

  static List<SheinShipment> decodeShipments(dynamic raw) {
    if (raw is! List) return const <SheinShipment>[];
    final out = <SheinShipment>[];
    for (final item in raw) {
      if (item is Map) {
        try {
          out.add(SheinShipment.fromCacheJson(Map<String, dynamic>.from(item)));
        } catch (_) {}
      }
    }
    return out;
  }

  static List<Map<String, dynamic>> encodeSortingRecords(List<SortingRecord> list) =>
      list.map((r) => r.toCacheJson()).toList();

  static List<SortingRecord> decodeSortingRecords(dynamic raw) {
    if (raw is! List) return const <SortingRecord>[];
    final out = <SortingRecord>[];
    for (final item in raw) {
      if (item is Map) {
        try {
          out.add(SortingRecord.fromCacheJson(Map<String, dynamic>.from(item)));
        } catch (_) {}
      }
    }
    return out;
  }

  static void saveShipmentsSnapshot(List<SheinShipment> list, {GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      b.write(shipmentsKey, encodeShipments(list));
    } catch (_) {}
  }

  static List<SheinShipment> loadShipmentsSnapshot({GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      return decodeShipments(b.read(shipmentsKey));
    } catch (_) {
      return const <SheinShipment>[];
    }
  }

  static void saveRecordsSnapshot(List<SortingRecord> list, {GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      b.write(recordsKey, encodeSortingRecords(list));
    } catch (_) {}
  }

  static List<SortingRecord> loadRecordsSnapshot({GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      return decodeSortingRecords(b.read(recordsKey));
    } catch (_) {
      return const <SortingRecord>[];
    }
  }

  static List<SortingRecord> loadSortQueue({GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      return decodeSortingRecords(b.read(sortQueueKey));
    } catch (_) {
      return const <SortingRecord>[];
    }
  }

  static void saveSortQueue(List<SortingRecord> queue, {GetStorage? box}) {
    try {
      final b = box ?? GetStorage();
      b.write(sortQueueKey, encodeSortingRecords(queue));
    } catch (_) {}
  }

  static List<SortingRecord> enqueueSortAction(
    SortingRecord rec, {
    GetStorage? box,
  }) {
    final current = loadSortQueue(box: box).toList();
    final queuedRec = SortingRecord(
      id: rec.id,
      shipmentId: rec.shipmentId,
      sheinOrderNo: rec.sheinOrderNo,
      trackingNo: rec.trackingNo,
      trackingLast4: rec.trackingLast4,
      accountCode: rec.accountCode,
      couponCode: rec.couponCode,
      orderId: rec.orderId,
      orderNo: rec.orderNo,
      customerName: rec.customerName,
      customerPhone: rec.customerPhone,
      userId: rec.userId,
      divisionLabel: rec.divisionLabel,
      itemIndex: rec.itemIndex,
      qty: rec.qty,
      unitPriceSar: rec.unitPriceSar,
      productCode: rec.productCode,
      skuLast4: rec.skuLast4,
      size: rec.size,
      ageLabel: rec.ageLabel,
      color: rec.color,
      description: rec.description,
      itemNotes: rec.itemNotes,
      imageUrl: rec.imageUrl,
      sorterName: rec.sorterName,
      sorterUid: rec.sorterUid,
      scanMethod: rec.scanMethod,
      scannedBarcode: rec.scannedBarcode,
      auditLogId: rec.auditLogId.isNotEmpty
          ? rec.auditLogId
          : 'audit_${DateTime.now().millisecondsSinceEpoch}_${rec.itemIndex}',
      offlineQueued: true,
      sortedAt: rec.sortedAt ?? DateTime.now(),
      status: rec.status,
      missingPhotoUrl: rec.missingPhotoUrl,
      missingReason: rec.missingReason,
      missingRefundedSar: rec.missingRefundedSar,
      customerNotified: rec.customerNotified,
      createdAt: rec.createdAt,
      updatedAt: DateTime.now(),
    );
    final idx = current.indexWhere((e) =>
        e.auditLogId.isNotEmpty && e.auditLogId == queuedRec.auditLogId);
    if (idx >= 0) {
      current[idx] = queuedRec;
    } else {
      current.add(queuedRec);
    }
    saveSortQueue(current, box: box);
    return current;
  }
}
