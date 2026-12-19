import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/currency_service.dart';
import 'package:yemen_seloo/features/local_catalog/data/local_catalog_repository.dart';

void main() {
  group('CurrencyService', () {
    setUp(() {
      CurrencyService.setCacheForTesting(
        const CurrencyRates(northRate: 140.0, southRate: 413.0),
      );
    });

    tearDown(() {
      CurrencyService.clearCache();
    });

    test('defaults missing/invalid region to north (140)', () {
      expect(CurrencyService.normalizeRegion(null), 'north');
      expect(CurrencyService.normalizeRegion(''), 'north');
      expect(CurrencyService.normalizeRegion('unknown'), 'north');
      expect(CurrencyService.normalizeRegion('SOUTH'), 'south');
    });

    test('converts SAR to YER for north and south dynamically', () {
      expect(CurrencyService.sarToYer(10, 'north'), 1400.0);
      expect(CurrencyService.sarToYer(10, 'south'), 4130.0);
      expect(CurrencyService.sarToYer(10, null), 1400.0);
    });

    test('converts YER to SAR and formats prices cleanly', () {
      expect(CurrencyService.yerToSar(1400, 'north'), closeTo(10.0, 0.001));
      expect(CurrencyService.yerToSar(4130, 'south'), closeTo(10.0, 0.001));
      expect(CurrencyService.formatSar(12.5), '12.50 ر.س');
      expect(CurrencyService.formatYer(4130), '4,130 ر.ي');
    });
  });

  group('LocalCatalogItem & client-side filtering', () {
    const rates = CurrencyRates(northRate: 140.0, southRate: 413.0);

    test('parses actual local_inventory fields (status, availableQty, sellPriceYer)', () {
      final item = LocalCatalogItem.fromDoc('INV-1', <String, dynamic>{
        'title': 'فستان سهرة أنيق',
        'sku': 'SW1234',
        'size': 'M',
        'availableQty': 1,
        'sellPriceYer': 14000,
        'status': 'available',
        'imageUrl': 'https://example.com/a.jpg',
      });
      expect(item.id, 'INV-1');
      expect(item.isLastPiece, true);
      expect(item.isLowStock, false);
      expect(item.priceSarFor('north', rates: rates), closeTo(100.0, 0.01));
      expect(item.priceYerFor('north', rates: rates), 14000.0);
    });

    test('guest can compute prices and filter loaded items without auth', () {
      final items = <LocalCatalogItem>[
        LocalCatalogItem.fromDoc('1', <String, dynamic>{
          'title': 'قميص أبيض',
          'sku': 'A1',
          'size': 'L',
          'availableQty': 1,
          'resalePriceYer': 4130,
          'status': 'available',
        }),
        LocalCatalogItem.fromDoc('2', <String, dynamic>{
          'title': 'بنطلون جينز',
          'sku': 'B2',
          'size': '32',
          'availableQty': 3,
          'sellPriceYer': 8260,
          'status': 'available',
        }),
        LocalCatalogItem.fromDoc('3', <String, dynamic>{
          'title': 'حذاء رياضي',
          'sku': 'C3',
          'size': '42',
          'availableQty': 8,
          'sellPriceYer': 12000,
          'status': 'available',
        }),
      ];

      expect(LocalCatalogRepository.filterItems(items, 'قميص').length, 1);
      expect(LocalCatalogRepository.filterItems(items, 'b2').length, 1);
      expect(
        LocalCatalogRepository.filterItems(items, '', lowStockOnly: true).length,
        2,
      );
      expect(items[0].priceSarFor('south', rates: rates), closeTo(10.0, 0.01));
      expect(items[1].isLowStock, true);
      expect(items[2].isLastPiece, false);
      expect(items[2].isLowStock, false);
    });
  });
}
