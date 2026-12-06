import 'package:flutter/material.dart';

import '../../cart/domain/cart_item.dart';

/// شريط مستقل في أعلى متصفح شي إن عند فتح رابط سلة مشتركة (`onelink.shein.com` / `shc=`)
/// يوضح تفعيل متجر السعودية (`ar.shein.com · SAR`) ويوفر زراً مباشراً لنقل القطع واستيراد الأسعار الحية.
class SaudiSharedCartWebViewBanner extends StatelessWidget {
  const SaudiSharedCartWebViewBanner({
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
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFECFDF5),
        border: Border(
          bottom: BorderSide(color: const Color(0xFF10B981).withOpacity(0.35)),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: const <Widget>[
              Icon(Icons.verified_outlined, size: 16, color: Color(0xFF047857)),
              SizedBox(width: 6),
              Expanded(
                child: Text(
                  'متجر السعودية مُفعّل (ar.shein.com · SAR) — الأسعار من هنا هي الحية الفعلية',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: Color(0xFF065F46),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: <Widget>[
              Expanded(
                child: FilledButton.icon(
                  onPressed: isBusy ? null : onTransferAndExtract,
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF059669),
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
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
                    'نقل للسلة السعودية وسحب الأسعار الحية',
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
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  visualDensity: VisualDensity.compact,
                ),
                child: const Text(
                  'السلة 🛒',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ),
        ],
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
