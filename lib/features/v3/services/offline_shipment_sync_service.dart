import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:hive/hive.dart';

class OfflineShipmentSyncService {
  static const String _shipmentsBox = 'ys_v3_shipments';
  static const String _pendingScansBox = 'ys_v3_pending_scans';

  final FirebaseFirestore _db;

  OfflineShipmentSyncService({FirebaseFirestore? firestore})
      : _db = firestore ?? FirebaseFirestore.instance;

  Future<List<Map<String, dynamic>>> fetchAndCacheAssignedShipments(
    String sorterId, {
    int limit = 50,
  }) async {
    final safeLimit = limit.clamp(1, 50);
    final QuerySnapshot<Map<String, dynamic>> snap;
    if (sorterId.trim().isEmpty) {
      snap = await _db.collection('shipments').limit(safeLimit).get();
    } else {
      snap = await _db
          .collection('shipments')
          .where('assignedSorterId', isEqualTo: sorterId.trim())
          .limit(safeLimit)
          .get();
    }

    final box = await Hive.openBox<dynamic>(_shipmentsBox);
    final out = <Map<String, dynamic>>[];
    for (final doc in snap.docs) {
      final data = Map<String, dynamic>.from(doc.data());
      data['shipmentId'] = doc.id;
      await box.put(doc.id, _sanitizeForHive(data));
      out.add(data);
    }
    return out;
  }

  /// جلب الشحنات المخزنة محلياً؛ عند تمرير [sorterUid] تُصفّى للشحنات المسندة لهذا المفرز فقط.
  Future<List<Map<String, dynamic>>> getCachedShipments([String? sorterUid]) async {
    final box = await Hive.openBox<dynamic>(_shipmentsBox);
    final filterUid = (sorterUid ?? '').trim();
    final list = <Map<String, dynamic>>[];
    for (final key in box.keys) {
      final v = box.get(key);
      if (v is Map) {
        final m = Map<String, dynamic>.from(v);
        if (filterUid.isNotEmpty) {
          final assigned = (m['assignedSorterId'] ?? '').toString().trim();
          if (assigned.isNotEmpty && assigned != filterUid) continue;
        }
        list.add(m);
      }
    }
    return list;
  }

  Future<int> pendingScansCount() async {
    final box = await Hive.openBox<dynamic>(_pendingScansBox);
    return box.length;
  }

  Future<List<Map<String, dynamic>>> getPendingScans() async {
    final box = await Hive.openBox<dynamic>(_pendingScansBox);
    return box.values
        .whereType<Map>()
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
  }

  /// تسجيل المسح محلياً بدون إنترنت، وتحديث النسخة المخزنة مؤقتاً فوراً.
  Future<void> recordScanOffline({
    required String shipmentId,
    required String itemKey,
    String sku = '',
    String? scannedByUid,
    String? sorterUid,
  }) async {
    final actorUid = (scannedByUid ?? sorterUid ?? 'offline_sorter').trim();
    final shipBox = await Hive.openBox<dynamic>(_shipmentsBox);
    final cached = shipBox.get(shipmentId);
    String resolvedSku = sku.trim();

    if (cached is Map) {
      final map = Map<String, dynamic>.from(cached);
      final items = map['items'] is Map
          ? Map<String, dynamic>.from(map['items'] as Map)
          : <String, dynamic>{};
      if (items[itemKey] is Map) {
        final item = Map<String, dynamic>.from(items[itemKey] as Map);
        final ordered = ((item['orderedQty'] ?? item['qty'] ?? 1) as num).toInt();
        final current = ((item['scannedQty'] ?? 0) as num).toInt();
        if (current >= ordered) {
          throw Exception('اكتمل فرز هذه القطعة مسبقاً ($current/$ordered)');
        }
        if (resolvedSku.isEmpty) {
          resolvedSku = (item['sku'] ?? '').toString();
        }
        item['scannedQty'] = current + 1;
        item['scanStatus'] = (current + 1) >= ordered ? 'completed' : 'partial';
        items[itemKey] = item;
        map['items'] = items;
        map['totalScannedQty'] =
            ((map['totalScannedQty'] as num?)?.toInt() ?? 0) + 1;
        await shipBox.put(shipmentId, map);
      }
    }

    final pendingBox = await Hive.openBox<dynamic>(_pendingScansBox);
    final scanKey =
        '${shipmentId}_${itemKey}_${DateTime.now().millisecondsSinceEpoch}';
    await pendingBox.put(scanKey, <String, dynamic>{
      'scanKey': scanKey,
      'shipmentId': shipmentId,
      'itemKey': itemKey,
      'sku': resolvedSku,
      'scannedByUid': actorUid,
      'scannedAt': DateTime.now().toIso8601String(),
    });
  }

  /// مزامنة طابور المسح إلى Firestore عبر Transaction ذرية تمنع فقدان أي قطعة.
  Future<int> syncPendingScans() async {
    final pendingBox = await Hive.openBox<dynamic>(_pendingScansBox);
    if (pendingBox.isEmpty) return 0;

    final entries = pendingBox.toMap();
    int synced = 0;

    for (final entry in entries.entries) {
      if (entry.value is! Map) {
        await pendingBox.delete(entry.key);
        continue;
      }
      final scan = Map<String, dynamic>.from(entry.value as Map);
      final shipmentId = (scan['shipmentId'] ?? '').toString().trim();
      final itemKey = (scan['itemKey'] ?? '').toString().trim();
      if (shipmentId.isEmpty || itemKey.isEmpty) {
        await pendingBox.delete(entry.key);
        continue;
      }

      final docRef = _db.collection('shipments').doc(shipmentId);
      await _db.runTransaction((tx) async {
        final snap = await tx.get(docRef);
        if (!snap.exists) return;
        final data = snap.data() ?? <String, dynamic>{};
        final items = data['items'] is Map
            ? Map<String, dynamic>.from(data['items'] as Map)
            : <String, dynamic>{};
        final itemRaw = items[itemKey];
        if (itemRaw is Map) {
          final item = Map<String, dynamic>.from(itemRaw);
          final ordered = ((item['orderedQty'] ?? item['qty'] ?? 1) as num).toInt();
          final current = ((item['scannedQty'] ?? 0) as num).toInt();
          if (current < ordered) {
            final next = current + 1;
            item['scannedQty'] = next;
            item['scanStatus'] = next >= ordered ? 'completed' : 'partial';
            items[itemKey] = item;
            final totalOrdered = (data['totalOrderedQty'] as num?)?.toInt() ?? 0;
            final prevTotal = (data['totalScannedQty'] as num?)?.toInt() ?? 0;
            final nextStatus = (totalOrdered > 0 && prevTotal + 1 >= totalOrdered)
                ? 'sorted_complete'
                : 'sorting';
            tx.update(docRef, <String, dynamic>{
              'items': items,
              'totalScannedQty': FieldValue.increment(1),
              'status': nextStatus,
              'updatedAt': FieldValue.serverTimestamp(),
            });
          }
        }
      });

      await pendingBox.delete(entry.key);
      synced++;
    }

    return synced;
  }

  static dynamic _sanitizeForHive(dynamic val) {
    if (val is Timestamp) return val.toDate().toIso8601String();
    if (val is Map) {
      return val.map((k, v) => MapEntry(k.toString(), _sanitizeForHive(v)));
    }
    if (val is List) {
      return val.map(_sanitizeForHive).toList();
    }
    return val;
  }
}
