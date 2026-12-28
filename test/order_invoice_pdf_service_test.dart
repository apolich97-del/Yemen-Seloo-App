import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:yemen_seloo/core/services/order_invoice_pdf_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const service = OrderInvoicePdfService();

  test('generates valid %PDF- bytes for full payment order', () async {
    final bytes = await service.generateInvoicePdf(
      OrderInvoiceData(
        orderNo: 'YS-1001',
        approvedAt: DateTime(2026, 12, 27),
        customerName: 'Ahmed Ali',
        customerPhone: '777123456',
        customerCity: 'Sanaa',
        items: const [
          OrderInvoiceItem(name: 'Dress', quantity: 2, unitPriceSar: 75.0),
        ],
        totalSar: 150.0,
        currency: 'YER',
        totalLocal: 21000.0,
        paidTotalLocal: 21000.0,
        remainingLocal: 0.0,
        isHalfDeferred: false,
        sheinUrl: 'https://www.shein.com/item-1',
        trackingToken: 'tok-1001',
      ),
    );

    expect(bytes.length, greaterThan(500));
    final header = ascii.decode(bytes.sublist(0, 5));
    expect(header, '%PDF-');
  });

  test('generates valid %PDF- bytes for half_deferred order', () async {
    final bytes = await service.generateInvoicePdf(
      OrderInvoiceData(
        orderNo: 'YS-1002',
        approvedAt: DateTime(2026, 12, 27),
        customerName: 'Sara Mohammed',
        customerPhone: '777654321',
        items: const [
          OrderInvoiceItem(name: 'Shoes', quantity: 1, unitPriceSar: 120.0),
        ],
        totalSar: 120.0,
        currency: 'YER',
        totalLocal: 16800.0,
        paidTotalLocal: 8400.0,
        remainingLocal: 8400.0,
        isHalfDeferred: true,
        trackingToken: 'tok-1002',
      ),
    );

    expect(bytes.length, greaterThan(500));
    final header = ascii.decode(bytes.sublist(0, 5));
    expect(header, '%PDF-');
  });
}
