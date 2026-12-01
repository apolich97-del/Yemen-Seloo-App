import 'package:flutter/material.dart';

import '../services/product_scan_resolver.dart';
import 'item_thumb.dart';
import '../theme/app_theme.dart';

/// يعرض نتيجة مسح باركود المنتج: القطعة لمن؟ وأي شحنة وأي كوبون؟
/// معلومات فقط، والقرار يبقى للموظف.
class ProductScanMatchesSheet {
  ProductScanMatchesSheet._();

  static Future<ProductScanMatch?> show(
    BuildContext context, {
    required String rawCode,
    required List<ProductScanMatch> matches,
    bool allowSort = false,
  }) {
    return showModalBottomSheet<ProductScanMatch>(
      context: context,
      isScrollControlled: true,
      backgroundColor: T.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (BuildContext ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * 0.62,
          child: Column(
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 6),
                child: Row(
                  children: <Widget>[
                    const Icon(Icons.qr_code_2, size: 18, color: AppColors.primary),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'باركود ${ProductScanResolver.normalize(rawCode)}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w900),
                      ),
                    ),
                    Text('${matches.length} مطابقة',
                        style: TextStyle(fontSize: 11, color: T.muted)),
                  ],
                ),
              ),
              const Divider(height: 1),
              Expanded(
                child: ListView.separated(
                  padding: const EdgeInsets.all(10),
                  itemCount: matches.length,
                  separatorBuilder: (BuildContext _, int __) =>
                      const SizedBox(height: 6),
                  itemBuilder: (BuildContext _, int i) {
                    final ProductScanMatch m = matches[i];
                    return Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: T.card,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: T.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              ItemThumb(
                                url: m.item.imageUrl,
                                goodsId: m.item.goodsId,
                                size: 46,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  m.item.title,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 12, fontWeight: FontWeight.w900),
                                ),
                              ),
                              const SizedBox(width: 6),
                              Text('×${m.item.qty}',
                                  style: TextStyle(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w900,
                                      color: AppColors.primary)),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'العميل: ${m.customerLabel.isEmpty ? "—" : m.customerLabel}',
                            style: const TextStyle(fontSize: 11),
                          ),
                          Text(
                            'الشحنة: ${m.shipmentCode.isEmpty ? "بلا رمز" : m.shipmentCode}'
                            '${m.couponLabel.isEmpty ? "" : " · كوبون ${m.couponLabel}"}',
                            style: TextStyle(fontSize: 11, color: T.muted),
                          ),
                          Text(
                            'طابقت بـ${m.matchedByAr}'
                            '${m.item.sku.isEmpty ? "" : " · ${m.item.sku}"}',
                            style: TextStyle(fontSize: 10.5, color: T.muted),
                          ),
                          if (m.matchedByAr.contains('آخر') || matches.length > 1)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 8, vertical: 4),
                                decoration: BoxDecoration(
                                  color: Colors.orange.withOpacity(0.18),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: const Text(
                                  'مطابقة بآخر 4 أرقام — يرجى التحقق من الصورة',
                                  style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w800),
                                ),
                              ),
                            ),
                          if (allowSort) ...[
                            const SizedBox(height: 6),
                            Align(
                              alignment: AlignmentDirectional.centerEnd,
                              child: FilledButton.tonalIcon(
                                onPressed: () => Navigator.of(ctx).pop(m),
                                icon: const Icon(Icons.inventory_2_outlined,
                                    size: 15),
                                label: const Text('فرز هذه القطعة',
                                    style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w800)),
                              ),
                            ),
                          ],
                        ],
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
