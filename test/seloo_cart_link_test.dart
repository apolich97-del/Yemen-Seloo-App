import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/features/cart/data/seloo_cart_link.dart';
import 'package:yemen_seloo/features/cart/domain/cart_item.dart';

CartItem item({
  String lineId = 'l1',
  String goodsId = '4455667',
  String title = 'قطعة قطنية',
  double price = 50,
  String currency = 'SAR',
  int qty = 2,
  String sku = 'sk2509ABC',
  String size = 'M',
  String color = 'أحمر',
}) =>
    CartItem(
      lineId: lineId,
      goodsId: goodsId,
      title: title,
      imageUrl: 'https://img.shein.com/$goodsId.jpg',
      sourceUrl: 'https://ar.shein.com/product-p-$goodsId.html',
      sourcePrice: price,
      sourceCurrency: currency,
      exchangeRate: 1,
      quantity: qty,
      sku: sku,
      size: size,
      color: color,
    );

void main() {
  group('SelooCartLink — حمولة v=2', () {
    test('الترميز ثم الفك يعيد نفس القطع والحقول', () {
      final List<CartItem> items = <CartItem>[
        item(),
        item(lineId: 'l2', goodsId: '7788991', price: 120, qty: 1, sku: 'sk2510XYZ'),
      ];

      final String long = SelooCartLink.webLink(items);
      final List<dynamic> drafts = SelooCartLink.draftsFromLink(long);

      expect(drafts.length, 2);
      expect(drafts[0].goodsId, '4455667');
      expect(drafts[0].quantity, 2);
      expect(drafts[0].sourcePrice, 50);
      expect(drafts[1].goodsId, '7788991');
      expect(drafts[1].sku, 'sk2510XYZ');
    });

    test('رابط سلة SHEIN الحقيقي يُستخرج من الرابط', () {
      const String shein = 'https://onelink.shein.com/cart?code=ABC';
      final String long = SelooCartLink.webLink(
        <CartItem>[item()],
        sheinCartUrl: shein,
      );

      expect(SelooCartLink.sheinCartUrlOf(long), contains('onelink.shein.com'));
    });

    test('العملة السائدة تُحفظ في الحمولة', () {
      final String long = SelooCartLink.webLink(<CartItem>[
        item(currency: 'USD', price: 10),
        item(lineId: 'l2', currency: 'USD', price: 12),
        item(lineId: 'l3', currency: 'SAR', price: 30),
      ]);
      final List<dynamic> drafts = SelooCartLink.draftsFromLink(long);

      expect(drafts.length, 3);
      expect(drafts[0].sourceCurrency, 'USD');
    });

    test('رابط غير صالح لا يرمي استثناء', () {
      expect(SelooCartLink.draftsFromLink('https://example.com/none'), isEmpty);
    });
  });
}
