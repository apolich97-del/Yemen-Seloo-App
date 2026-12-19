import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/currency_service.dart';
import '../../../core/theme/app_theme.dart';
import '../../cart/application/cart_counter.dart';
import '../../cart/data/seloo_cart_service.dart';
import '../../shein/domain/shein_draft.dart';
import '../data/local_catalog_repository.dart';
import 'widgets/local_catalog_item_card.dart';
import 'widgets/shein_banner_card.dart';

/// شاشة الكتالوج المحلي المتاح للتسليم الفوري في اليمن (`local_inventory`).
/// تعمل للضيف والمسجّل، مع Pagination بحد limit(10) وبحث/فلترة client-side فقط.
class LocalCatalogScreen extends StatefulWidget {
  const LocalCatalogScreen({super.key, this.repository, this.currencyService});

  final LocalCatalogRepository? repository;
  final CurrencyService? currencyService;

  @override
  State<LocalCatalogScreen> createState() => _LocalCatalogScreenState();
}

class _LocalCatalogScreenState extends State<LocalCatalogScreen> {
  late final LocalCatalogRepository _repo =
      widget.repository ?? LocalCatalogRepository();
  late final CurrencyService _currencyService =
      widget.currencyService ?? CurrencyService();
  final SelooCartService _cart = SelooCartService();
  final TextEditingController _searchCtrl = TextEditingController();

  final List<LocalCatalogItem> _items = <LocalCatalogItem>[];
  DocumentSnapshot<Map<String, dynamic>>? _lastDoc;
  CurrencyRates _rates = CurrencyService.cachedOrDefault;
  String _region = 'north';
  bool _loading = true;
  bool _loadingMore = false;
  bool _hasMore = false;
  bool _lowStockOnly = false;
  String? _errorMsg;

  @override
  void initState() {
    super.initState();
    _initialLoad();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _resolveRegion() {
    final auth = Get.isRegistered<AuthService>() ? Get.find<AuthService>() : null;
    if (auth != null && auth.isSignedIn) {
      return CurrencyService.normalizeRegion(auth.user.value?.region);
    }
    return CurrencyService.readGuestRegion();
  }

  Future<void> _initialLoad() async {
    setState(() {
      _loading = true;
      _errorMsg = null;
    });
    try {
      final rates = await _currencyService.fetchRates();
      final page = await _repo.fetchPage();
      if (!mounted) return;
      setState(() {
        _rates = rates;
        _region = _resolveRegion();
        _items
          ..clear()
          ..addAll(page.items);
        _lastDoc = page.lastDoc;
        _hasMore = page.hasMore;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _errorMsg = 'تعذر تحميل الكتالوج المحلي حالياً، اسحب للتحديث.';
      });
    }
  }

  Future<void> _loadMore() async {
    if (_loadingMore || !_hasMore || _lastDoc == null) return;
    setState(() => _loadingMore = true);
    try {
      final page = await _repo.fetchPage(startAfter: _lastDoc);
      if (!mounted) return;
      setState(() {
        _items.addAll(page.items);
        _lastDoc = page.lastDoc;
        _hasMore = page.hasMore;
        _loadingMore = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingMore = false);
      Get.snackbar('تعذر التحميل', 'حاول تحميل المزيد مرة أخرى.');
    }
  }

  Future<void> _addToCart(LocalCatalogItem item) async {
    final double priceSar = double.parse(
      item.priceSarFor(_region, rates: _rates).toStringAsFixed(2),
    );
    final SheinDraft draft = SheinDraft(
      goodsId: item.id,
      productUrl: '',
      title: item.title,
      imageUrl: item.imageUrl,
      sourcePrice: priceSar,
      sourceCurrency: 'SAR',
      quantity: 1,
      color: '',
      size: item.size,
      options: const <String, String>{},
      sourceStore: 'LOCAL',
      sku: item.sku.isNotEmpty ? item.sku : item.id,
      variantId: '${item.id}_${item.size}',
      source: 'local_catalog',
      clientTs: DateTime.now().millisecondsSinceEpoch,
    );
    final BridgeResult res = await _cart.addToCart(draft);
    if (!mounted) return;
    if (res.isOk) {
      if (Get.isRegistered<CartCounter>()) {
        Get.find<CartCounter>().refresh();
      }
      Get.snackbar(
        'تمت الإضافة للسلة ✓',
        item.title,
        duration: const Duration(seconds: 2),
      );
    } else {
      Get.snackbar('تعذر الإضافة', res.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final List<LocalCatalogItem> visible = LocalCatalogRepository.filterItems(
      _items,
      _searchCtrl.text,
      lowStockOnly: _lowStockOnly,
    );

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('الكتالوج المحلي الجاهز'),
          actions: <Widget>[
            IconButton(
              tooltip: 'تحديث',
              icon: const Icon(Icons.refresh),
              onPressed: _initialLoad,
            ),
          ],
        ),
        body: RefreshIndicator(
          onRefresh: _initialLoad,
          child: CustomScrollView(
            slivers: <Widget>[
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
                sliver: SliverToBoxAdapter(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      const SheinBannerCard(),
                      const SizedBox(height: 12),
                      Row(
                        children: <Widget>[
                          Expanded(
                            child: TextField(
                              controller: _searchCtrl,
                              onChanged: (_) => setState(() {}),
                              decoration: InputDecoration(
                                hintText: 'ابحث ضمن المعروض...',
                                prefixIcon: const Icon(Icons.search, size: 20),
                                isDense: true,
                                contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 12, vertical: 10),
                                suffixIcon: _searchCtrl.text.isNotEmpty
                                    ? IconButton(
                                        icon: const Icon(Icons.clear, size: 18),
                                        onPressed: () {
                                          _searchCtrl.clear();
                                          setState(() {});
                                        },
                                      )
                                    : null,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          FilterChip(
                            selected: _lowStockOnly,
                            label: const Text('محدودة فقط',
                                style: TextStyle(fontSize: 11.5)),
                            onSelected: (v) => setState(() => _lowStockOnly = v),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'الأسعار حسب ${CurrencyService.regionLabelAr(_region)} · (1 ر.س = ${_rates.rateFor(_region).toStringAsFixed(0)} ر.ي)',
                        style: TextStyle(fontSize: 11, color: T.muted),
                      ),
                    ],
                  ),
                ),
              ),
              if (_loading)
                const SliverFillRemaining(
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_errorMsg != null)
                SliverFillRemaining(
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Icon(Icons.cloud_off_outlined,
                              size: 42, color: T.muted),
                          const SizedBox(height: 8),
                          Text(
                            _errorMsg!,
                            textAlign: TextAlign.center,
                            style: TextStyle(color: T.muted),
                          ),
                          const SizedBox(height: 12),
                          OutlinedButton(
                            onPressed: _initialLoad,
                            child: const Text('إعادة المحاولة'),
                          ),
                        ],
                      ),
                    ),
                  ),
                )
              else if (visible.isEmpty)
                SliverFillRemaining(
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        _items.isEmpty
                            ? 'لا توجد قطع متوفرة في المخزون المحلي حالياً.'
                            : 'لا توجد نتائج مطابقة للبحث في العناصر المحمّلة.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: T.muted),
                      ),
                    ),
                  ),
                )
              else ...<Widget>[
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
                  sliver: SliverGrid(
                    gridDelegate:
                        const SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: 2,
                      crossAxisSpacing: 10,
                      mainAxisSpacing: 10,
                      childAspectRatio: 0.62,
                    ),
                    delegate: SliverChildBuilderDelegate(
                      (context, i) => LocalCatalogItemCard(
                        item: visible[i],
                        region: _region,
                        rates: _rates,
                        onAddToCart: () => _addToCart(visible[i]),
                      ),
                      childCount: visible.length,
                    ),
                  ),
                ),
                if (_hasMore)
                  SliverPadding(
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
                    sliver: SliverToBoxAdapter(
                      child: OutlinedButton.icon(
                        onPressed: _loadingMore ? null : _loadMore,
                        icon: _loadingMore
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.expand_more_rounded),
                        label: Text(
                          _loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد',
                        ),
                      ),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
