import 'package:flutter/material.dart';

import '../../../core/models/order.dart';
import '../../../core/theme/app_theme.dart';
import '../../support_requests/presentation/contact_support_sheet.dart';

/// شاشة «خدمة العملاء والدعم» — تم استبدال الدردشة الحية بنظام طلب التواصل والرد عبر الواتساب.
class SupportScreen extends StatelessWidget {
  final Order? order;

  const SupportScreen({super.key, this.order});

  @override
  Widget build(BuildContext context) {
    final initialMsg = order != null && order!.orderNo.trim().isNotEmpty
        ? 'استفسار بخصوص الطلب رقم ${order!.orderNo}'
        : null;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        backgroundColor: T.bg,
        appBar: AppBar(
          title: const Text('تواصل مع الدعم'),
        ),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: <Widget>[
            ContactSupportSheet(
              embedded: true,
              initialMessage: initialMsg,
              orderId: order?.id ?? '',
              orderNo: order?.orderNo ?? '',
            ),
          ],
        ),
      ),
    );
  }
}
