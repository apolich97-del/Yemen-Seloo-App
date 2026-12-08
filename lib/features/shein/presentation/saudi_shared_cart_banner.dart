import 'package:flutter/material.dart';
import '../../cart/domain/cart_item.dart';

/// شريط علوي مدمج بارتفاعه الطبيعي فقط (`MainAxisSize.min`)
/// يعرض عنوان الرابط الحالي المختصر وحالة المتجر (السعودية SA · SAR أم متجر آخر)
/// مع تنبيه ضبط السعودية وزر فتح إعدادات الدولة في شي إن، وعرض أخطاء القراءة دون تغطية المتصفح.
class SaudiSharedCartWebViewBanner extends StatelessWidget {
  const SaudiSharedCartWebViewBanner({
    super.key,
    this.isSaudiStore = true,
    this.isResolving = false,
    this.currentShortUrl = '',
    this.detectedRegionLabel = '',
    this.errorMessage,
    this.isProxyBusy = false,
    this.onOpenCountrySettings,
    this.onOpenRawInBrowser,
    this.onProxyFallbackImport,
    this.onDismissError,
    this.onOpenInSheinApp,
  });

  final bool isSaudiStore;
  final bool isResolving;
  final String currentShortUrl;
  final String detectedRegionLabel;
  final String? errorMessage;
  final bool isProxyBusy;
  final VoidCallback? onOpenCountrySettings;
  final VoidCallback? onOpenRawInBrowser;
  final VoidCallback? onProxyFallbackImport;
  final VoidCallback? onDismissError;
  final VoidCallback? onOpenInSheinApp;

  @override
  Widget build(BuildContext context) {
    final String shortUrl = currentShortUrl.trim();
    final String region = detectedRegionLabel.trim();

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (isResolving || isSaudiStore)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: isResolving
                  ? const Color(0xFFF5F3FF)
                  : const Color(0xFFECFDF5),
              border: Border(
                bottom: BorderSide(
                  color: (isResolving
                          ? const Color(0xFF7C3AED)
                          : const Color(0xFF10B981))
                      .withOpacity(0.35),
                ),
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.max,
              children: <Widget>[
                Icon(
                  isResolving ? Icons.sync : Icons.verified_outlined,
                  size: 15,
                  color: isResolving
                      ? const Color(0xFF6D28D9)
                      : const Color(0xFF047857),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    isResolving
                        ? 'جارٍ مزامنة السلة مع متجر السعودية (SA · SAR)…'
                        : 'متجر السعودية مُفعّل (SA · SAR)',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: isResolving
                          ? const Color(0xFF5B21B6)
                          : const Color(0xFF065F46),
                    ),
                  ),
                ),
                if (shortUrl.isNotEmpty) ...<Widget>[
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      shortUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textDirection: TextDirection.ltr,
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: isResolving
                            ? const Color(0xFF6D28D9)
                            : const Color(0xFF047857),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          )
        else
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: const Color(0xFFF5F3FF),
              border: Border(
                bottom: BorderSide(
                  color: const Color(0xFF7C3AED).withOpacity(0.28),
                ),
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.max,
              children: <Widget>[
                const Icon(
                  Icons.currency_exchange,
                  size: 15,
                  color: Color(0xFF6D28D9),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    region.isNotEmpty
                        ? 'المتجر مضبوط على ($region) وليس السعودية — حوّل للسعودية (SA · SAR)'
                        : 'التحقق من متجر السعودية (SA · SAR)…',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF5B21B6),
                    ),
                  ),
                ),
                if (onOpenCountrySettings != null) ...<Widget>[
                  const SizedBox(width: 6),
                  TextButton(
                    onPressed: onOpenCountrySettings,
                    style: TextButton.styleFrom(
                      foregroundColor: const Color(0xFF6D28D9),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 2,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: const Text(
                      'ضبط السعودية',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                ],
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
                bottom: BorderSide(
                  color: const Color(0xFFEF4444).withOpacity(0.35),
                ),
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    const Icon(
                      Icons.error_outline,
                      size: 15,
                      color: Color(0xFFB91C1C),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        errorMessage!,
                        maxLines: 3,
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
                          child: Icon(
                            Icons.close,
                            size: 15,
                            color: Color(0xFF991B1B),
                          ),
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
                          onPressed:
                              isProxyBusy ? null : onProxyFallbackImport,
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFFD97706),
                            foregroundColor: Colors.white,
                            minimumSize: const Size(0, 34),
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 6,
                            ),
                            visualDensity: VisualDensity.compact,
                          ),
                          icon: isProxyBusy
                              ? const SizedBox(
                                  width: 12,
                                  height: 12,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : const Icon(
                                  Icons.cloud_download_outlined,
                                  size: 14,
                                ),
                          label: const Text(
                            'استيراد بديل عبر الوسيط',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                    if (onProxyFallbackImport != null &&
                        onOpenRawInBrowser != null)
                      const SizedBox(width: 6),
                    if (onOpenRawInBrowser != null)
                      OutlinedButton(
                        onPressed: onOpenRawInBrowser,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: const Color(0xFF7C3AED),
                          side: const BorderSide(color: Color(0xFF7C3AED)),
                          minimumSize: const Size(0, 34),
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          visualDensity: VisualDensity.compact,
                        ),
                        child: const Text(
                          'فتح بالمتصفح',
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                          ),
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
/// حتى لا يغطي صفحة شي إن، ويبقي حفظ/استيراد الأسعار السعودية الحية (SAR) متاحاً دائماً دون أقفال كاذبة.
class SaudiSharedCartBottomBar extends StatelessWidget {
  const SaudiSharedCartBottomBar({
    super.key,
    required this.onTransferAndExtract,
    required this.onOpenSaudiCart,
    this.onOpenCountrySettings,
    this.onProxyFallbackImport,
    this.isSaudiStore = true,
    this.isBusy = false,
  });

  final VoidCallback onTransferAndExtract;
  final VoidCallback onOpenSaudiCart;
  final VoidCallback? onOpenCountrySettings;
  final VoidCallback? onProxyFallbackImport;
  final bool isSaudiStore;
  final bool isBusy;

  @override
  Widget build(BuildContext context) {
    const Color bg = Color(0xFFECFDF5);
    const Color borderColor = Color(0xFF10B981);

    return Material(
      elevation: 4,
      color: bg,
      child: SafeArea(
        top: false,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            border: Border(
              top: BorderSide(color: borderColor.withOpacity(0.4)),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.max,
            children: <Widget>[
              Expanded(
                child: FilledButton.icon(
                  onPressed: isBusy
                      ? null
                      : (!isSaudiStore && onOpenCountrySettings != null
                          ? onOpenCountrySettings
                          : onTransferAndExtract),
                  style: FilledButton.styleFrom(
                    backgroundColor: isSaudiStore
                        ? const Color(0xFF059669)
                        : const Color(0xFFD97706),
                    foregroundColor: Colors.white,
                    minimumSize: const Size(0, 38),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 9,
                    ),
                    visualDensity: VisualDensity.compact,
                  ),
                  icon: isBusy
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : Icon(
                          isSaudiStore
                              ? Icons.shopping_cart_checkout
                              : Icons.public,
                          size: 16,
                        ),
                  label: Text(
                    isSaudiStore
                        ? 'استيراد السلة السعودية الحية (SAR)'
                        : 'ضبط السعودية أولاً (SA · SAR)',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              OutlinedButton(
                onPressed: isBusy ? null : onOpenSaudiCart,
                style: OutlinedButton.styleFrom(
                  foregroundColor: const Color(0xFF047857),
                  side: const BorderSide(color: Color(0xFF10B981)),
                  minimumSize: const Size(0, 38),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 9,
                  ),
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
  const CartPriceSourceChip({
    super.key,
    required this.item,
    this.onConfirmPriceTap,
  });

  final CartItem item;
  final VoidCallback? onConfirmPriceTap;

  @override
  Widget build(BuildContext context) {
    final String source = (item.options['_priceSource'] ?? '').trim();
    final String matchStatus = item.priceMatchStatus;
    final String couponEligible = (item.options['_isCouponEligible'] ?? '').trim();
    if (source.isEmpty && matchStatus == 'none' && couponEligible.isEmpty) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Wrap(
        spacing: 6,
        runSpacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          if (item.isPriceMatched || source == 'app_screenshot_matched')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF059669).withOpacity(0.5)),
              ),
              child: const Text(
                'تمت مطابقة أسعار التطبيق',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w900,
                  color: Color(0xFF065F46),
                ),
              ),
            )
          else if (item.isAwaitingPriceConfirmation || source == 'web_pending_confirmation') ...<Widget>[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFD97706).withOpacity(0.5)),
              ),
              child: const Text(
                'بانتظار تأكيد السعر',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w900,
                  color: Color(0xFF92400E),
                ),
              ),
            ),
            if (onConfirmPriceTap != null)
              InkWell(
                onTap: onConfirmPriceTap,
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: const Color(0xFF7C3AED),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: const Text(
                    'تأكيد بضغطة',
                    style: TextStyle(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w900,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
          ] else if (source == 'app_live')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF10B981).withOpacity(0.45)),
              ),
              child: const Text(
                'السعر السعودي الحي ✓',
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
          if (couponEligible == 'true')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFF0FDF4),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF22C55E).withOpacity(0.4)),
              ),
              child: const Text(
                'قابلة للكوبون',
                style: TextStyle(
                  fontSize: 9.5,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF15803D),
                ),
              ),
            )
          else if (couponEligible == 'false')
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF7ED),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFFF97316).withOpacity(0.45)),
              ),
              child: const Text(
                'عناصر أخرى · غير مؤهل للكوبون',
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
