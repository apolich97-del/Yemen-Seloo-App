import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../../../core/services/currency_service.dart';
import '../../../../core/theme/app_theme.dart';
import '../../data/local_catalog_repository.dart';

/// بطاقة منتج من الكتالوج المحلي (`local_inventory`).
class LocalCatalogItemCard extends StatelessWidget {
  const LocalCatalogItemCard({
    super.key,
    required this.item,
    required this.region,
    required this.rates,
    required this.onAddToCart,
  });

  final LocalCatalogItem item;
  final String region;
  final CurrencyRates rates;
  final VoidCallback onAddToCart;

  @override
  Widget build(BuildContext context) {
    final double sar = item.priceSarFor(region, rates: rates);
    final double yer = item.priceYerFor(region, rates: rates);

    return Container(
      decoration: BoxDecoration(
        color: T.card,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: T.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Expanded(
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                if (item.imageUrl.isNotEmpty)
                  CachedNetworkImage(
                    imageUrl: item.imageUrl,
                    fit: BoxFit.cover,
                    memCacheWidth: 480,
                    placeholder: (_, __) => Container(
                      color: T.bg,
                      alignment: Alignment.center,
                      child: const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                    errorWidget: (_, __, ___) => _placeholder(),
                  )
                else
                  _placeholder(),
                if (item.isLastPiece || item.isLowStock)
                  Positioned(
                    top: 8,
                    right: 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: item.isLastPiece
                            ? const Color(0xFFDC2626)
                            : const Color(0xFFD97706),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        item.isLastPiece ? 'آخر قطعة!' : 'الكمية محدودة',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  item.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: T.text,
                    height: 1.3,
                  ),
                ),
                if (item.size.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 2),
                  Text(
                    'المقاس: ${item.size}',
                    style: TextStyle(fontSize: 10.5, color: T.muted),
                  ),
                ],
                const SizedBox(height: 6),
                Text(
                  CurrencyService.formatSar(sar),
                  style: const TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w900,
                    color: AppColors.primary,
                  ),
                ),
                Text(
                  CurrencyService.formatYer(yer),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: T.muted,
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  height: 36,
                  child: FilledButton.icon(
                    onPressed: item.availableQty > 0 ? onAddToCart : null,
                    icon: const Icon(Icons.add_shopping_cart_rounded, size: 15),
                    label: const Text(
                      'أضف للسلة',
                      style:
                          TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _placeholder() => Container(
        color: T.bg,
        alignment: Alignment.center,
        child: Icon(
          Icons.inventory_2_outlined,
          color: T.muted,
          size: 36,
        ),
      );
}
