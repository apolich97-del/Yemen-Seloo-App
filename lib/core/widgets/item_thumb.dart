import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../../features/shein/data/shein_image_resolver.dart';
import '../theme/app_theme.dart';

/// طابور صور واحد لكل معرّف قطعة: يمنع تكرار الطلب نفسه لعشرات الصفوف،
/// ويستفيد من ذاكرة SheinImageResolver بعد أول نجاح.
class ItemImageCache {
  ItemImageCache._();

  static final Map<String, Future<String?>> _inFlight =
      <String, Future<String?>>{};

  static Future<String?> resolve(String goodsId) {
    final String id = goodsId.trim();
    if (id.isEmpty) return Future<String?>.value(null);
    return _inFlight.putIfAbsent(
      id,
      () => SheinImageResolver.byGoodsId(id).catchError((Object _) => null),
    );
  }
}

/// مصغّر صورة القطعة: يجعل الموظف يتأكد بالعين أن القطعة المطابقة صحيحة.
/// لو غابت الصورة في البيانات يحاول جلبها من معرّف شي إن، ثم يعرض بديلًا أنيقًا.
class ItemThumb extends StatelessWidget {
  const ItemThumb({
    super.key,
    required this.url,
    this.goodsId = '',
    this.size = 40,
  });

  final String url;
  final String goodsId;
  final double size;

  Widget _placeholder() => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: T.soft,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: T.border),
        ),
        child: Icon(
          Icons.checkroom_outlined,
          size: size * 0.45,
          color: T.muted,
        ),
      );

  Widget _image(String u) {
    final Widget placeholder = _placeholder();
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: CachedNetworkImage(
        imageUrl: u,
        width: size,
        height: size,
        fit: BoxFit.cover,
        placeholder: (BuildContext _, String __) => placeholder,
        errorWidget: (BuildContext _, String __, Object ___) => placeholder,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final String direct = url.trim();
    if (direct.isNotEmpty) return _image(direct);

    final String id = goodsId.trim();
    if (id.isEmpty || !RegExp(r'^\d+$').hasMatch(id)) return _placeholder();

    return FutureBuilder<String?>(
      future: ItemImageCache.resolve(id),
      builder: (BuildContext context, AsyncSnapshot<String?> snap) {
        final String? resolved = snap.data;
        if (resolved != null && resolved.isNotEmpty) return _image(resolved);
        return _placeholder();
      },
    );
  }
}
