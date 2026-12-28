class InvoiceShareInput {
  final String customerName;
  final String orderNo;
  final double totalSar;
  final String currency;
  final double totalLocal;
  final double paidTotalLocal;
  final double remainingLocal;
  final String trackingToken;
  final String? invoicePdfUrl;

  const InvoiceShareInput({
    required this.customerName,
    required this.orderNo,
    required this.totalSar,
    required this.currency,
    required this.totalLocal,
    required this.paidTotalLocal,
    required this.remainingLocal,
    required this.trackingToken,
    this.invoicePdfUrl,
  });
}

class InvoiceShareHelpers {
  const InvoiceShareHelpers();

  String buildTrackingUrl(String trackingToken) {
    return 'https://yemen-seloo-app.web.app/?track=${Uri.encodeComponent(trackingToken)}';
  }

  String normalizeYemeniPhone(String phone) {
    var digits = phone.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.startsWith('00')) {
      digits = digits.substring(2);
    }
    if (digits.startsWith('967')) {
      return digits;
    }
    if (digits.startsWith('0') && digits.length >= 9) {
      digits = digits.substring(1);
    }
    return '967$digits';
  }

  String buildInvoiceWhatsAppMessage(InvoiceShareInput input) {
    final trackUrl = buildTrackingUrl(input.trackingToken);
    final lines = <String>[
      'مرحباً ${input.customerName}،',
      'تم إصدار فاتورة طلبك رقم #${input.orderNo} من منصة يمن سيلو:',
      '• الإجمالي: ${input.totalSar.toStringAsFixed(2)} ر.س (${input.totalLocal.toStringAsFixed(2)} ${input.currency})',
      '• المدفوع: ${input.paidTotalLocal.toStringAsFixed(2)} ${input.currency} | المتبقي: ${input.remainingLocal.toStringAsFixed(2)} ${input.currency}',
      if (input.invoicePdfUrl != null && input.invoicePdfUrl!.trim().isNotEmpty)
        '• تحميل الفاتورة (PDF): ${input.invoicePdfUrl!.trim()}',
      '• تتبع الطلب مباشرة: $trackUrl',
    ];
    return lines.join('\n');
  }

  String buildInvoiceWhatsAppUrl(String phone, String message) {
    final normalized = normalizeYemeniPhone(phone);
    return 'https://wa.me/$normalized?text=${Uri.encodeComponent(message)}';
  }

  Map<String, dynamic> buildInvoiceEmailPayload({
    required String toEmail,
    required String orderId,
    required String orderNo,
    required String customerName,
    required String invoiceUrl,
    String? message,
  }) {
    return {
      'toEmail': toEmail.trim(),
      'toName': customerName,
      'templateId': 'order_invoice_ready',
      'dedupeKey': '${orderId}_order_invoice_ready',
      'data': {
        'orderId': orderId,
        'orderNumber': orderNo,
        'customerName': customerName,
        'invoiceUrl': invoiceUrl,
        if (message != null && message.trim().isNotEmpty) 'message': message.trim(),
      },
    };
  }
}
