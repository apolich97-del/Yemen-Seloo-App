import 'package:flutter/material.dart';
import '../../cart/domain/cart_item.dart';

/// شريط علوي فائق الاختصار بارتفاعه الطبيعي فقط (`MainAxisSize.min`)
/// يؤكد تفعيل متجر السعودية (`ar.shein.com · SAR`) دون ضغط مساحة المتصفح.
class SaudiSharedCartWebViewBanner extends StatelessWidget {
  const SaudiSharedCartWebViewBanner({
    super.key,
    this.isSaudiStore = true,
  });

  final bool isSaudiStore;

  @override
  Widget build(BuildContext context) {
    return Container(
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
          const Icon(Icons.verified_outlined, size: 15, color: Color(0xFF047857)),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              isSaudiStore
                  ? 'متجر السعودية مُفعّل (ar.shein.com · SAR)'
                  : 'جارٍ فرض متجر السعودية (SA · SAR)…',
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
    this.isBusy = false,
  });

  final VoidCallback onTransferAndExtract;
  final VoidCallback onOpenSaudiCart;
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
