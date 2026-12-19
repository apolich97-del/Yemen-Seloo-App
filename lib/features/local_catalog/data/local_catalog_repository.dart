import 'package:cloud_firestore/cloud_firestore.dart';

import '../../../core/services/currency_service.dart';

/// عنصر من المخزون المحلي (`local_inventory`) بالحقول الفعلية المعتمدة في المشروع:
/// status ('available'), availableQty, createdAt, sellPriceYer / resalePriceYer, sku, size, title, imageUrl.
class LocalCatalogItem {
  final String id;
  final String title;
  final String sku;
  final String size;
  final String imageUrl;
  final int availableQty;
  final double sellPriceYer;
  final double? explicitPriceSar;
  final String status;
  final bool lowStockFlag;
  final DateTime? createdAt;

  const LocalCatalogItem({
    required this.id,
    required this.title,
    this.sku = '',
    this.size = '',
    this.imageUrl = '',
    this.availableQty = 1,
    this.sellPriceYer = 0,
    this.explicitPriceSar,
    this.status = 'available',
    this.lowStockFlag = false,
    this.createdAt,
  });

  bool get isLastPiece => availableQty == 1;
  bool get isLowStock => availableQty > 1 && (availableQty <= 3 || lowStockFlag);

  /// يحسب السعر بالريال السعودي: إن وُجد priceSar صريح يُستخدم، وإلا يُشتق من sellPriceYer عبر CurrencyService.
  double priceSarFor(String region, {CurrencyRates? rates}) {
    if (explicitPriceSar != null && explicitPriceSar! > 0) {
      return explicitPriceSar!;
    }
    return CurrencyService.yerToSar(sellPriceYer, region, rates: rates);
  }

  /// يحسب السعر بالريال اليمني ديناميكياً عبر CurrencyService (دون تخزين القيمة المحسوبة).
  double priceYerFor(String region, {CurrencyRates? rates}) {
    if (explicitPriceSar != null && explicitPriceSar! > 0) {
      return CurrencyService.sarToYer(explicitPriceSar!, region, rates: rates);
    }
    return sellPriceYer > 0 ? sellPriceYer : 0.0;
  }

  factory LocalCatalogItem.fromDoc(String id, Map<String, dynamic> d) {
    final double yer = ((d['sellPriceYer'] ?? d['resalePriceYer']) as num?)
            ?.toDouble() ??
        0.0;
    final double? sarRaw = (d['priceSar'] as num?)?.toDouble();
    final int qty = (d['availableQty'] as num?)?.toInt() ?? 1;
    DateTime? at;
    final dynamic rawAt = d['createdAt'];
    if (rawAt is Timestamp) {
      at = rawAt.toDate();
    } else if (rawAt is String) {
      at = DateTime.tryParse(rawAt);
    }
    return LocalCatalogItem(
      id: id,
      title: (d['title'] ?? 'منتج محلي').toString().trim(),
      sku: (d['sku'] ?? '').toString().trim(),
      size: (d['size'] ?? '').toString().trim(),
      imageUrl: (d['imageUrl'] ?? '').toString().trim(),
      availableQty: qty < 0 ? 0 : qty,
      sellPriceYer: yer < 0 ? 0 : yer,
      explicitPriceSar: (sarRaw != null && sarRaw > 0) ? sarRaw : null,
      status: (d['status'] ?? 'available').toString().trim(),
      lowStockFlag: d['lowStock'] == true || d['isLowStock'] == true,
      createdAt: at,
    );
  }
}

class LocalCatalogPage {
  final List<LocalCatalogItem> items;
  final DocumentSnapshot<Map<String, dynamic>>? lastDoc;
  final bool hasMore;

  const LocalCatalogPage({
    required this.items,
    this.lastDoc,
    this.hasMore = false,
  });
}

/// مستودع الكتالوج المحلي — استعلامات مرقّمة بـ limit(10) وstartAfterDocument بدون onSnapshot دائم.
class LocalCatalogRepository {
  LocalCatalogRepository({FirebaseFirestore? firestore})
      : _firestore = firestore;

  static const int pageSize = 10;
  final FirebaseFirestore? _firestore;

  Future<LocalCatalogPage> fetchPage({
    DocumentSnapshot<Map<String, dynamic>>? startAfter,
  }) async {
    final db = _firestore ?? FirebaseFirestore.instance;
    Query<Map<String, dynamic>> q = db
        .collection('local_inventory')
        .where('status', isEqualTo: 'available')
        .orderBy('createdAt', descending: true)
        .limit(pageSize);
    if (startAfter != null) {
      q = q.startAfterDocument(startAfter);
    }
    final snap = await q.get();
    final items = snap.docs
        .map((doc) => LocalCatalogItem.fromDoc(doc.id, doc.data()))
        .where((item) => item.availableQty > 0)
        .toList();
    return LocalCatalogPage(
      items: items,
      lastDoc: snap.docs.isNotEmpty ? snap.docs.last : startAfter,
      hasMore: snap.docs.length == pageSize,
    );
  }

  /// بحث وفلترة محلية (client-side) ضمن العناصر المحمّلة فقط بدون أي استعلام إضافي.
  static List<LocalCatalogItem> filterItems(
    List<LocalCatalogItem> loaded,
    String query, {
    bool lowStockOnly = false,
  }) {
    final String q = query.trim().toLowerCase();
    return loaded.where((item) {
      if (lowStockOnly && !item.isLastPiece && !item.isLowStock) {
        return false;
      }
      if (q.isEmpty) return true;
      return item.title.toLowerCase().contains(q) ||
          item.sku.toLowerCase().contains(q) ||
          item.size.toLowerCase().contains(q);
    }).toList();
  }
}
