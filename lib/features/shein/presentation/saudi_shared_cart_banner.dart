import 'package:flutter/material.dart';
import '../../cart/domain/cart_item.dart';

/// شريط علوي فائق الاختصار بارتفاعه الطبيعي فقط (`MainAxisSize.min`)
/// يؤكد تفعيل متجر السعودية (`ar.shein.com · SAR`) ويعرض عند الحاجة خطأ القراءة
/// مع خيار الفتح المباشر أو الاستيراد البديل عبر الوسيط دون تغطية المتصفح.
class SaudiSharedCartWebViewBanner extends StatelessWidget {
  const SaudiSharedCartWebViewBanner({
    super.key,
    this.isSaudiStore = true,
    this.isResolving = false,
    this.errorMessage,
    this.isProxyBusy = false,
    this.onOpenRawInBrowser,
    this.onProxyFallbackImport,
    this.onDismissError,
  });

  final bool isSaudiStore;
  final bool isResolving;
  final String? errorMessage;
  final bool isProxyBusy;
  final VoidCallback? onOpenRawInBrowser;
  final VoidCallback? onProxyFallbackImport;
  final VoidCallback? onDismissError;

  @override
  Widget build(BuildContext context) {
    final String statusText = isResolving
        ? 'جارٍ قراءة رابط السلة وتوجيهها لمتجر السعودية (SAR)…'
        : (isSaudiStore
            ? 'متجر السعودية مُفعّل (ar.shein.com · SAR)'
            : 'جارٍ فرض متجر السعودية (SA · SAR)…');

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: const Color(0xFFECFDF5),
            border: Border(
              bottom: BorderSide(color: const Color(0xFF10B981).withOpacity(0.35)),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                isResolving ? Icons.sync : Icons.verified_outlined,
                size: 15,
                color: const Color(0xFF047857),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  statusText,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF065F46),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (errorMessage != null && errorMessage!.trim().isNotEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              border: Border(
                bottom: BorderSide(color: const Color(0xFFEF4444).withOpacity(0.35)),
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    const Icon(Icons.error_outline, size: 15, color: Color(0xFFB91C1C)),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        errorMessage!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF991B1B),
                        ),
                      ),
                    ),
                    if (onDismissError != null)
                      InkWell(
                        onTap: onDismissError,
                        child: const Padding(
                          padding: EdgeInsets.all(2),
                          child: Icon(Icons.close, size: 15, color: Color(0xFF991B1B)),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  children: <Widget>[
                    if (onProxyFallbackImport != null)
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: isProxyBusy ? null : onProxyFallbackImport,
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFFD97706),
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                            visualDensity: VisualDensity.compact,
                          ),
                          icon: isProxyBusy
                              ? const SizedBox(
                                  width: 12,
                                  height: 12,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                )
                              : const Icon(Icons.cloud_download_outlined, size: 14),
                          label: const Text(
                            'استيراد بديل عبر الوسيط',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
                    if (onProxyFallbackImport != null && onOpenRawInBrowser != null)
                      const SizedBox(width: 6),
                    if (onOpenRawInBrowser != null)
                      OutlinedButton(
                        onPressed: onOpenRawInBrowser,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF7C3AED),
                          side: const BorderSide(color: Color(0xFF7C3AED)),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          visualDensity: VisualDensity.compact,
                        ),
                        child: const Text(
                          'فتح بالمتصفح',
                          style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// شريط إجراءات سفلي مدمج يوضع في `Scaffold.bottomNavigationBar`
/// حتى لا يغطي صفحة شي إن أو يضغط مساحة العرض.
class SaudiSharedCartBottomBar extends StatelessWidget {
  const SaudiSharedCartBottomBar({
    super.key,
    required this.onTransferAndExtract,
    required this.onOpenSaudiCart,
    this.onProxyFallbackImport,
    this.isBusy = false,
  });

  final VoidCallback onTransferAndExtract;
  final VoidCallback onOpenSaudiCart;
  final VoidCallback? onProxyFallbackImport;
  final bool isBusy;

  @override
  Widget build(BuildContext context) {
    return Material(
      elevation: 4,
      color: const Color(0xFFECFDF5),
      child: SafeArea(
        top: false,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            border: Border(
              top: BorderSide(color: const Color(0xFF10B981).withOpacity(0.35)),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.max,
            children: <Widget>[
              Expanded(
                child: FilledButton.icon(
                  onPressed: isBusy ? null : onTransferAndExtract,
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF059669),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    visualDensity: VisualDensity.compact,
                  ),
                  icon: isBusy
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                        )
                      : const Icon(Icons.shopping_cart_checkout, size: 16),
                  label: const Text(
                    'استيراد الأسعار السعودية الحية (SAR)',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              OutlinedButton(
                onPressed: isBusy ? null : onOpenSaudiCart,
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF047857),
                  side: const BorderSide(color: Color(0xFF10B981)),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                  visualDensity: VisualDensity.compact,
                ),
                child: const Text(
                  'السلة 🛒',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// شارة صغيرة لتمييز مصدر السعر في بطاقة السلة داخل التطبيق.
class CartPriceSourceChip extends StatelessWidget {
  const CartPriceSourceChip({super.key, required this.item});

  final CartItem item;

  @override
  Widget build(BuildContext context) {
    final String source = (item.options['_priceSource'] ?? '').trim();
    final String couponEligible = (item.options['_isCouponEligible'] ?? '').trim();
    if (source.isEmpty && couponEligible.isEmpty) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Wrap(
        spacing: 6,
        runSpacing: 4,
        children: <Widget>[
          if (source == 'app_live')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF10B981).withOpacity(0.45)),
              ),
              child: const Text(
                'السعر الحي المؤكد عبر التطبيق',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF047857),
                ),
              ),
            )
          else if (source == 'web_estimated')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFF59E0B).withOpacity(0.45)),
              ),
              child: const Text(
                'سعر تقديري من الرابط',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFFB45309),
                ),
              ),
            ),
          if (couponEligible == 'false')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF7ED),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFF97316).withOpacity(0.45)),
              ),
              child: const Text(
                'غير مؤهل للكوبون',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFFC2410C),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
