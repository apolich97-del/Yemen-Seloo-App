import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// مصغّر صورة القطعة: يجعل الموظف يتأكد بالعين أن القطعة المطابقة صحيحة،
/// بدل الاعتماد على الاسم وحده. يعرض بديلًا أنيقًا حين تغيب الصورة أو تفشل.
class ItemThumb extends StatelessWidget {
  const ItemThumb({super.key, required this.url, this.size = 40});

  final String url;
  final double size;

  @override
  Widget build(BuildContext context) {
    final String u = url.trim();
    final Widget placeholder = Container(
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
    if (u.isEmpty) return placeholder;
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
}
