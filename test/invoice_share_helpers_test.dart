import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo_app/core/services/invoice_share_helpers.dart';

void main() {
  const helpers = InvoiceShareHelpers();

  test('normalizeYemeniPhone normalizes to 967...', () {
    expect(helpers.normalizeYemeniPhone('777123456'), '967777123456');
    expect(helpers.normalizeYemeniPhone('0777123456'), '967777123456');
    expect(helpers.normalizeYemeniPhone('+967777123456'), '967777123456');
  });

  test('buildInvoiceWhatsAppMessage and Url include orderNo, R2 PDF, and tracking', () {
    final msg = helpers.buildInvoiceWhatsAppMessage(const InvoiceShareInput(
      customerName: 'أحمد',
      orderNo: 'YS-500',
      totalSar: 200,
      currency: 'YER',
      totalLocal: 28000,
      paidTotalLocal: 14000,
      remainingLocal: 14000,
      trackingToken: 'tok-500',
      invoicePdfUrl: 'https://r2.example.com/invoice/YS-500.pdf',
    ));
    expect(msg, contains('#YS-500'));
    expect(msg, contains('https://r2.example.com/invoice/YS-500.pdf'));
    expect(msg, contains('https://yemen-seloo-app.web.app/?track=tok-500'));

    final url = helpers.buildInvoiceWhatsAppUrl('0777123456', msg);
    expect(url, startsWith('https://wa.me/967777123456?text='));
  });

  test('buildInvoiceEmailPayload builds order_invoice_ready payload', () {
    final payload = helpers.buildInvoiceEmailPayload(
      toEmail: 'client@example.com',
      orderId: 'ord-500',
      orderNo: 'YS-500',
      customerName: 'أحمد',
      invoiceUrl: 'https://r2.example.com/invoice/YS-500.pdf',
    );
    expect(payload['templateId'], 'order_invoice_ready');
    expect(payload['dedupeKey'], 'ord-500_order_invoice_ready');
  });
}
