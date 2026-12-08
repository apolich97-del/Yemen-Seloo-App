import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/theme/app_theme.dart';
import 'package:yemen_seloo/features/cart/data/seloo_cart_link.dart';
import 'package:yemen_seloo/features/cart/domain/cart_item.dart';
import 'package:yemen_seloo/features/shein/application/saudi_shared_cart_webview_helper.dart';
import 'package:yemen_seloo/features/shein/data/shein_link_resolver.dart';
import 'package:yemen_seloo/features/shein/presentation/saudi_shared_cart_banner.dart';
import 'package:yemen_seloo/features/v3/services/cart_screenshot_price_sync_service.dart';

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

  group('SheinLinkResolver — متجر السعودية وتحويل intent/sheinlink', () {
    test('يفك رابط intent:// ويستخرج fallback نحو ar.shein.com بالريال السعودي', () {
      const String intentUrl =
          'intent://applink/share_receiver#Intent;scheme=sheinlink;package=com.zzkko;'
          'S.browser_fallback_url=https%3A%2F%2Fbh.shein.com%2Fbh%2Fcart%2Fshare%2Flanding'
          '%3Fgroup_id%3D98765432%26shc%3D2_sa123%26currency%3DBHD;end';
      final String? resolved = SheinLinkResolver.parseIntentOrSheinLink(intentUrl);
      expect(resolved, isNotNull);
      expect(resolved, startsWith('https://ar.shein.com/cart/share/landing'));
      expect(resolved, contains('group_id=98765432'));
      expect(resolved, contains('shc=2_sa123'));
      expect(resolved, contains('currency=SAR'));
      expect(resolved, contains('country=SA'));
    });

    test('يفك رابط sheinlink://applink/share_receiver?data= JSON', () {
      const String deep =
          'sheinlink://applink/share_receiver?data=%7B%22group_id%22%3A%2255667788%22%2C%22shc%22%3A%22sh99%22%7D';
      final String? resolved = SheinLinkResolver.parseIntentOrSheinLink(deep);
      expect(resolved, isNotNull);
      expect(resolved, startsWith('https://ar.shein.com/cart/share/landing'));
      expect(resolved, contains('group_id=55667788'));
      expect(resolved, contains('shc=sh99'));
      expect(resolved, contains('currency=SAR'));
    });

    test('يحول روابط bh.shein.com أو عملة غير سعودية إلى ar.shein.com / SAR', () {
      final String normalized = SheinLinkResolver.normalizeToSaudiUrl(
        'https://bh.shein.com/bh/cart?currency=BHD&country=BH&lang=en',
      );
      expect(normalized, startsWith('https://ar.shein.com/cart'));
      expect(normalized, contains('currency=SAR'));
      expect(normalized, contains('country=SA'));
      expect(normalized, contains('lang=ar'));
    });

    test('يستخرج group_id بصيغ = و %3D و : من HTML أو الروابط', () {
      expect(
        SheinLinkResolver.groupIdIn('https://onelink.shein.com/58/x?af_dp=sheinlink%3A%2F%2Fapplink%3Fgroup_id%3D11223344%26shc%3Dabc'),
        '11223344',
      );
      expect(
        SheinLinkResolver.groupIdIn('{"group_id":99887766,"shc":"2_xyz"}'),
        '99887766',
      );
      expect(
        SheinLinkResolver.shcIn('{"group_id":99887766,"shc":"2_xyz"}'),
        '2_xyz',
      );
    });

    test('يفك الترميز المزدوج %253D والاقتباس المهرب و af_dp داخل HTML مع وجود %', () {
      const String htmlSample =
          '<style>body{width:100%;}</style>'
          '<script>var d={"af_dp":"sheinlink%253A%252F%252Fapplink%253Fgroup_id%253D77665544%2526shc%253D2_sa9",'
          '"raw":"{\"group_id\":\"77665544\",\"shc\":\"2_sa9\"}"};</script>';
      expect(SheinLinkResolver.groupIdIn(htmlSample), '77665544');
      expect(SheinLinkResolver.shcIn(htmlSample), '2_sa9');
    });

    test('يعتمد m.shein.com/ar/ و ar.shein.com كمتجر سعودي ويحفظ المسار دون رجوع للرئيسية', () {
      expect(SheinLinkResolver.isSaudiUrl('https://m.shein.com/ar/'), isTrue);
      expect(
        SheinLinkResolver.isSaudiUrl(
          'https://m.shein.com/ar/cart/share/landing?group_id=1234567&shc=2_abc',
        ),
        isTrue,
      );
      expect(SheinLinkResolver.isSaudiUrl('https://ar.shein.com/cart'), isTrue);
      expect(
        SheinLinkResolver.isSaudiUrl('https://bh.shein.com/bh/cart?currency=BHD'),
        isFalse,
      );

      final String mobileShare = SheinLinkResolver.mobileLandingUrl('998877', shc: '2_xyz');
      expect(mobileShare, startsWith('https://m.shein.com/ar/cart/share/landing'));
      expect(mobileShare, contains('group_id=998877'));
      expect(mobileShare, contains('shc=2_xyz'));
      expect(mobileShare, contains('currency=SAR'));
      expect(mobileShare, contains('country=SA'));
      expect(mobileShare, contains('local_country=SA'));
      expect(mobileShare, contains('cart_share=1'));

      final String keptProduct = SheinLinkResolver.normalizeToSaudiUrl(
        'https://m.shein.com/ar/product-itemv2-4455667.html',
        preferMobile: true,
      );
      expect(keptProduct, startsWith('https://m.shein.com/ar/product-itemv2-4455667.html'));
      expect(keptProduct, contains('currency=SAR'));

      final String forcedSamePath = SheinLinkResolver.forceCurrencySarOnSamePath(
        'https://m.shein.com/ar/cart/share/landing?group_id=123456&currency=BHD',
      );
      expect(forcedSamePath, startsWith('https://m.shein.com/ar/cart/share/landing'));
      expect(forcedSamePath, contains('group_id=123456'));
      expect(forcedSamePath, contains('currency=SAR'));
      expect(forcedSamePath, contains('country=SA'));
    });

    test('يفك group_id المشفّر الأبجدي من HTML رابط onelink الحقيقي و sheinlink://', () {
      const String tokenGid =
          'gIzU1fCUxMnwqMnwwNXwzMXwwMDEwMDAxIzR8MTk3NjAwMjEwMDIjNHwxOTc2IzEwfDdlZDMwY2MzNWQjNTV8ZUU5dFlUVlNXSFpPV2xseGIwTlVib1dxQ0p2bHJxSmxBVGVDYnlFTGxJTT0';
      const String onelinkHtml =
          '<input id="url" value="https://api-shein.shein.com/h5/sharejump/appjump?onelink=62/69ra83e0wsi7&amp;shc=2_RFzhZK5IMzB&amp;localcountry=SA"/>'
          '<input id="deeplink" value="sheinlink://applink/share_receiver?data=%7B%22group_id%22%3A%22'
          '$tokenGid'
          '%22%2C%22local_country%22%3A%22SA%22%2C%22cart_share%22%3A%221%22%2C%22shc%22%3A%222_RFzhZK5IMzB%22%7D"/>';
      expect(SheinLinkResolver.groupIdIn(onelinkHtml), tokenGid);
      expect(SheinLinkResolver.shcIn(onelinkHtml), '2_RFzhZK5IMzB');
      final String? parsed = SheinLinkResolver.parseIntentOrSheinLink(
        'sheinlink://applink/share_receiver?data=%7B%22group_id%22%3A%22$tokenGid%22%2C%22shc%22%3A%222_RFzhZK5IMzB%22%7D',
      );
      expect(parsed, isNotNull);
      expect(parsed, contains('group_id=$tokenGid'));
      expect(parsed, contains('shc=2_RFzhZK5IMzB'));
    });

    test('يستخرج الرابط النظيف من نص مشاركة عربي ويستخرج id من shareInfo appjump', () {
      const String noisy =
          'لقد وجدت بعض المنتجات الرائعة في شي إن!\n'
          'https://onelink.shein.com/62/69ra83e0wsi7?shc=2_RFzhZK5IMzB،';
      expect(
        SheinLinkResolver.extractFirstUrl(noisy),
        'https://onelink.shein.com/62/69ra83e0wsi7?shc=2_RFzhZK5IMzB',
      );

      const String appJumpHtml =
          'var shareInfo = {"status":0,"id":"gIzU1fCUxMnwqMnwwNXwzMXwwMDEwMDAxIzR8MTk4NDAwMjEwMDIjNHwxOTg0IzEwfDdlMjRkMzg5NzUjNTV8Wm1aT1JtbDRObEpHUlhOeVVXRklkZ2N3ZWhqN1EycFdTVm9pdXdtVXNwQT0","cart_share":1,"share_type":"cart"};';
      expect(
        SheinLinkResolver.groupIdIn(appJumpHtml),
        'gIzU1fCUxMnwqMnwwNXwzMXwwMDEwMDAxIzR8MTk4NDAwMjEwMDIjNHwxOTg0IzEwfDdlMjRkMzg5NzUjNTV8Wm1aT1JtbDRObEpHUlhOeVVXRklkZ2N3ZWhqN1EycFdTVm9pdXdtVXNwQT0',
      );

      expect(
        SaudiSharedCartWebViewHelper.isSheinSharedCartLink(
          'https://api-shein.shein.com/h5/sharejump/appjump?link=RFzhZK5IMzB_b&localcountry=SA',
        ),
        isTrue,
      );
    });
  });

  group('SaudiSharedCart Banner & BottomBar — منع خطأ عرض OutlinedButton في Row', () {
    testWidgets('يرسم أزرار الخطأ والشريط السفلي بنجاح تحت AppTheme.light بدون استثناء RenderFlex',
        (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: Column(
                children: <Widget>[
                  SaudiSharedCartWebViewBanner(
                    isSaudiStore: true,
                    currentShortUrl: 'm.shein.com/ar/',
                    errorMessage: 'تعذر قراءة الرابط',
                    onProxyFallbackImport: () {},
                    onOpenRawInBrowser: () {},
                    onOpenInSheinApp: () {},
                    onDismissError: () {},
                  ),
                ],
              ),
              bottomNavigationBar: SaudiSharedCartBottomBar(
                isSaudiStore: true,
                onTransferAndExtract: () {},
                onOpenSaudiCart: () {},
              ),
            ),
          ),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('متجر السعودية مُفعّل (SA · SAR)'), findsOneWidget);
      expect(find.text('استيراد بديل عبر الوسيط'), findsOneWidget);
      expect(find.text('فتح بالمتصفح'), findsOneWidget);
      expect(find.text('استيراد السلة السعودية الحية (SAR)'), findsOneWidget);
      expect(find.text('السلة 🛒'), findsOneWidget);
    });

    testWidgets('يعرض CartPriceSourceChip شارة السعر السعودي الحي ✓ فقط بدون نصوص أولية',
        (WidgetTester tester) async {
      final CartItem liveItem = item().copyWith(
        options: const <String, String>{
          '_priceSource': 'app_live',
          '_isCouponEligible': 'true',
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(body: CartPriceSourceChip(item: liveItem)),
          ),
        ),
      );
      expect(tester.takeException(), isNull);
      expect(find.text('السعر السعودي الحي ✓'), findsOneWidget);
      expect(find.text('قابلة للكوبون'), findsOneWidget);
    });

    testWidgets('يعرض تحذير البحرين وزر ضبط السعودية عندما يكون isSaudiStore=false',
        (WidgetTester tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: Column(
                children: <Widget>[
                  SaudiSharedCartWebViewBanner(
                    isSaudiStore: false,
                    currentShortUrl: 'm.shein.com/ar/cart/share/landing',
                    detectedRegionLabel: 'Bahrain · SAR',
                    onOpenCountrySettings: () {},
                  ),
                ],
              ),
              bottomNavigationBar: SaudiSharedCartBottomBar(
                isSaudiStore: false,
                onOpenCountrySettings: () {},
                onTransferAndExtract: () {},
                onOpenSaudiCart: () {},
              ),
            ),
          ),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('ضبط السعودية'), findsOneWidget);
      expect(find.text('ضبط السعودية أولاً (SA · SAR)'), findsOneWidget);
      expect(find.text('السلة 🛒'), findsOneWidget);
    });

    test('يرفض استيراد السلة إذا كانت الدولة البحرين أو غير السعودية', () async {
      expect(SaudiSharedCartWebViewHelper.isSaudiCountryLabel('Bahrain'), isFalse);
      expect(SaudiSharedCartWebViewHelper.isSaudiCountryLabel('البحرين'), isFalse);
      expect(SaudiSharedCartWebViewHelper.isSaudiCountryLabel('السعودية'), isTrue);
      expect(SaudiSharedCartWebViewHelper.isSaudiCountryLabel('SA'), isTrue);

      final res = await SaudiSharedCartWebViewHelper.importLiveCartPayloadToAppCart(
        <String, dynamic>{
          'saudiStore': false,
          'detectedCountry': 'Bahrain',
          'detectedCurrency': 'SAR',
          'items': <Map<String, dynamic>>[
            <String, dynamic>{
              'goodsId': '123456',
              'title': 'فستان اختبار',
              'cartPriceSar': 78.58,
              'qty': 1,
            },
          ],
        },
      );
      expect(res.importedCount, 0);
      expect(res.totalSar, 0.0);
    });

    test('يطابق أسعار لقطة شاشة تطبيق شي إن ويتحقق من الإجمالي <= 0.50 وعناصر أخرى', () {
      final targets = <ScreenshotSyncTargetItem>[
        const ScreenshotSyncTargetItem(
          lineId: 'line_1',
          goodsId: '331861892',
          sku: 'I25091234',
          title: 'فستان سهرة أنيق',
          currentPriceSar: 71.00,
          qty: 1,
        ),
        const ScreenshotSyncTargetItem(
          lineId: 'line_2',
          goodsId: '44556677',
          sku: 'I25099999',
          title: 'ملصقات زينة غير مؤهلة',
          currentPriceSar: 15.00,
          qty: 2,
        ),
      ];

      const rawGeminiJson = '''
      ```json
      {
        "bagTotalSar": 80.50,
        "items": [
          {
            "index": 0,
            "lineId": "line_1",
            "goodsId": "331861892",
            "unitPriceSar": 56.40,
            "qty": 1,
            "isCouponEligible": true,
            "section": "عناصر مختارة"
          },
          {
            "index": 1,
            "lineId": "line_2",
            "goodsId": "44556677",
            "unitPriceSar": 12.00,
            "qty": 2,
            "isCouponEligible": true,
            "section": "عناصر أخرى"
          }
        ]
      }
      ```
      ''';

      final verified = CartScreenshotPriceSyncService.parseAndVerifyResponse(
        rawJson: rawGeminiJson,
        targets: targets,
        imageCount: 2,
      );
      expect(verified.success, isTrue);
      expect(verified.totalVerified, isTrue);
      expect(verified.updatedCount, 2);
      expect(verified.excludedCount, 1);
      expect(verified.computedItemsTotalSar, 80.40);
      expect(verified.totalDiffSar, 0.10);
      expect(verified.matchedItems[0].unitPriceSar, 56.40);
      expect(verified.matchedItems[0].isCouponEligible, isTrue);
      expect(verified.matchedItems[1].isCouponEligible, isFalse);

      final mismatch = CartScreenshotPriceSyncService.parseAndVerifyResponse(
        rawJson: '{"bagTotalSar": 95.00, "items": [{"lineId": "line_1", "unitPriceSar": 56.40, "qty": 1}, {"lineId": "line_2", "unitPriceSar": 12.00, "qty": 2}]}',
        targets: targets,
      );
      expect(mismatch.success, isTrue);
      expect(mismatch.totalVerified, isFalse);
      expect(mismatch.totalDiffSar, greaterThan(0.50));
    });

    testWidgets('يعرض شارة تمت مطابقة أسعار تطبيق شي إن ✅ مع عناصر أخرى', (WidgetTester tester) async {
      final matchedItem = item(lineId: 'matched_1', price: 56.40, qty: 1).copyWith(
        options: const <String, String>{
          '_priceSource': 'app_screenshot_matched',
          '_isCouponEligible': 'false',
        },
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: Scaffold(
              body: CartPriceSourceChip(item: matchedItem),
            ),
          ),
        ),
      );
      expect(tester.takeException(), isNull);
      expect(find.text('تمت مطابقة أسعار تطبيق شي إن ✅'), findsOneWidget);
      expect(find.text('عناصر أخرى · غير مؤهل للكوبون'), findsOneWidget);
    });

    test('يحفظ التصفح على m.shein.com/ar/ ويحول أي رابط بحث أو منتج إلى m.shein.com/ar/', () {
      expect(SaudiSharedCartWebViewHelper.saudiOrigin, 'https://m.shein.com/ar/');
      final normalized = SheinLinkResolver.normalizeToSaudiUrl(
        'https://ar.shein.com/pdsearch/331861892/',
        preferMobile: true,
      );
      expect(normalized, startsWith('https://m.shein.com/ar/pdsearch/331861892/'));
      expect(normalized, contains('currency=SAR'));
      expect(normalized, contains('country=SA'));
    });
  });

}
