import 'package:flutter/material.dart';

import '../../support_requests/presentation/contact_support_sheet.dart';

/// تبويب «الدعم» في التطبيق: طلب التواصل والرد عبر الواتساب (بديل الدردشة الحية).
class SupportTab extends StatelessWidget {
  const SupportTab({super.key});

  @override
  Widget build(BuildContext context) => const ContactSupportView();
}
