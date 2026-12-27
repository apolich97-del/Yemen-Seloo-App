import 'dart:typed_data';
import 'package:flutter/services.dart' show rootBundle;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

class OrderInvoiceItem {
  final String name;
  final int quantity;
  final double unitPriceSar;

  const OrderInvoiceItem({
    required this.name,
    required this.quantity,
    required this.unitPriceSar,
  });

  double get lineTotalSar => quantity * unitPriceSar;
}

class OrderInvoiceData {
  final String orderNo;
  final DateTime approvedAt;
  final String customerName;
  final String customerPhone;
  final String? customerCity;
  final List<OrderInvoiceItem> items;
  final double totalSar;
  final String currency;
  final double totalLocal;
  final double paidTotalLocal;
  final double remainingLocal;
  final bool isHalfDeferred;
  final String? sheinUrl;
  final String trackingToken;

  const OrderInvoiceData({
    required this.orderNo,
    required this.approvedAt,
    required this.customerName,
    required this.customerPhone,
    this.customerCity,
    required this.items,
    required this.totalSar,
    required this.currency,
    required this.totalLocal,
    required this.paidTotalLocal,
    required this.remainingLocal,
    this.isHalfDeferred = false,
    this.sheinUrl,
    required this.trackingToken,
  });

  String get trackingUrl =>
      'https://yemen-seloo-app.web.app/?track=${Uri.encodeComponent(trackingToken)}';
}

class OrderInvoicePdfService {
  const OrderInvoicePdfService();

  Future<Uint8List> generateInvoicePdf(
    OrderInvoiceData data, {
    pw.Font? regularFont,
    pw.Font? boldFont,
    Uint8List? logoBytes,
  }) async {
    pw.Font reg = regularFont ?? pw.Font.helvetica();
    pw.Font bold = boldFont ?? pw.Font.helveticaBold();
    pw.MemoryImage? logo;

    if (regularFont == null || boldFont == null) {
      try {
        reg = pw.Font.ttf(
            await rootBundle.load('assets/fonts/Tajawal-Regular.ttf'));
        bold =
            pw.Font.ttf(await rootBundle.load('assets/fonts/Tajawal-Bold.ttf'));
      } catch (_) {
        // Fallback to default PDF fonts in headless/test environments
      }
    }

    if (logoBytes != null) {
      logo = pw.MemoryImage(logoBytes);
    } else {
      try {
        final loaded = await rootBundle.load('assets/images/logo.png');
        logo = pw.MemoryImage(loaded.buffer.asUint8List());
      } catch (_) {
        // Optional logo in headless/test environments
      }
    }

    final doc = pw.Document();
    final dateStr =
        '${data.approvedAt.year}-${data.approvedAt.month.toString().padLeft(2, '0')}-${data.approvedAt.day.toString().padLeft(2, '0')}';

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        textDirection: pw.TextDirection.rtl,
        theme: pw.ThemeData.withFont(base: reg, bold: bold),
        build: (context) => [
          // Header
          pw.Container(
            padding: const pw.EdgeInsets.all(14),
            decoration: pw.BoxDecoration(
              color: PdfColors.blueGrey900,
              borderRadius: pw.BorderRadius.circular(8),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text(
                      'يمن سيلو — فاتورة طلب رسمية',
                      style: pw.TextStyle(
                        font: bold,
                        fontSize: 16,
                        color: PdfColors.white,
                      ),
                    ),
                    pw.SizedBox(height: 4),
                    pw.Text(
                      'رقم الطلب: #${data.orderNo}   |   تاريخ الاعتماد: $dateStr',
                      style: pw.TextStyle(
                        font: reg,
                        fontSize: 10,
                        color: PdfColors.grey300,
                      ),
                    ),
                  ],
                ),
                if (logo != null)
                  pw.Container(
                    width: 44,
                    height: 44,
                    child: pw.Image(logo),
                  ),
              ],
            ),
          ),
          pw.SizedBox(height: 14),

          // Customer & Payment Status
          pw.Container(
            padding: const pw.EdgeInsets.all(12),
            decoration: pw.BoxDecoration(
              border: pw.Border.all(color: PdfColors.grey300),
              borderRadius: pw.BorderRadius.circular(6),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text('العميل: ${data.customerName}',
                        style: pw.TextStyle(font: bold, fontSize: 11)),
                    pw.Text('الهاتف: ${data.customerPhone}',
                        style: pw.TextStyle(font: reg, fontSize: 10)),
                    if (data.customerCity != null &&
                        data.customerCity!.isNotEmpty)
                      pw.Text('المدينة: ${data.customerCity}',
                          style: pw.TextStyle(font: reg, fontSize: 10)),
                  ],
                ),
                pw.Container(
                  padding: const pw.EdgeInsets.symmetric(
                      horizontal: 10, vertical: 5),
                  decoration: pw.BoxDecoration(
                    color: data.isHalfDeferred
                        ? PdfColors.amber100
                        : PdfColors.green100,
                    borderRadius: pw.BorderRadius.circular(4),
                  ),
                  child: pw.Text(
                    data.isHalfDeferred
                        ? 'دفع جزئي (half_deferred)'
                        : 'مدفوع بالكامل',
                    style: pw.TextStyle(
                      font: bold,
                      fontSize: 10,
                      color: data.isHalfDeferred
                          ? PdfColors.amber900
                          : PdfColors.green900,
                    ),
                  ),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 14),

          // Items Table
          pw.TableHelper.fromTextArray(
            headers: ['الإجمالي (ر.س)', 'سعر الوحدة', 'الكمية', 'الصنف'],
            headerStyle: pw.TextStyle(
                font: bold, fontSize: 10, color: PdfColors.white),
            headerDecoration:
                const pw.BoxDecoration(color: PdfColors.blueGrey800),
            cellStyle: pw.TextStyle(font: reg, fontSize: 10),
            cellAlignment: pw.Alignment.centerRight,
            data: data.items
                .map((item) => [
                      item.lineTotalSar.toStringAsFixed(2),
                      item.unitPriceSar.toStringAsFixed(2),
                      item.quantity.toString(),
                      item.name,
                    ])
                .toList(),
          ),
          pw.SizedBox(height: 14),

          // Totals Summary
          pw.Container(
            padding: const pw.EdgeInsets.all(12),
            decoration: pw.BoxDecoration(
              color: PdfColors.grey100,
              borderRadius: pw.BorderRadius.circular(6),
            ),
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Text(
                  'الإجمالي بالريال السعودي: ${data.totalSar.toStringAsFixed(2)} ر.س',
                  style: pw.TextStyle(font: bold, fontSize: 12),
                ),
                pw.SizedBox(height: 4),
                pw.Text(
                  'الإجمالي بالعملة المحلية (${data.currency}): ${data.totalLocal.toStringAsFixed(2)} ${data.currency}',
                  style: pw.TextStyle(font: reg, fontSize: 10),
                ),
                pw.Text(
                  'المدفوع: ${data.paidTotalLocal.toStringAsFixed(2)} ${data.currency}   |   المتبقي: ${data.remainingLocal.toStringAsFixed(2)} ${data.currency}',
                  style: pw.TextStyle(
                    font: bold,
                    fontSize: 10,
                    color: data.remainingLocal > 0
                        ? PdfColors.red800
                        : PdfColors.green800,
                  ),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 14),

          // Links & QR Code
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            crossAxisAlignment: pw.CrossAxisAlignment.start,
            children: [
              pw.Expanded(
                child: pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text('رابط التتبع المباشر:',
                        style: pw.TextStyle(font: bold, fontSize: 10)),
                    pw.Text(data.trackingUrl,
                        style: pw.TextStyle(
                            font: reg, fontSize: 9, color: PdfColors.blue800)),
                    if (data.sheinUrl != null && data.sheinUrl!.isNotEmpty) ...[
                      pw.SizedBox(height: 6),
                      pw.Text('رابط SHEIN:',
                          style: pw.TextStyle(font: bold, fontSize: 10)),
                      pw.Text(data.sheinUrl!,
                          style: pw.TextStyle(
                              font: reg,
                              fontSize: 8,
                              color: PdfColors.grey700)),
                    ],
                  ],
                ),
              ),
              pw.SizedBox(width: 12),
              pw.BarcodeWidget(
                barcode: pw.Barcode.qrCode(),
                data: data.trackingUrl,
                width: 72,
                height: 72,
              ),
            ],
          ),
          pw.SizedBox(height: 16),

          // Terms
          pw.Container(
            padding: const pw.EdgeInsets.all(10),
            decoration: pw.BoxDecoration(
              border: pw.Border(
                  top: pw.BorderSide(color: PdfColors.grey400, width: 0.8)),
            ),
            child: pw.Text(
              'شروط الخدمة: تخضع الطلبات لسياسة الاستبدال والاسترجاع المعتمدة في منصة يمن سيلو. في حال الدفع الجزئي (half_deferred)، يستحق المبلغ المتبقي عند التسليم.',
              style: pw.TextStyle(
                  font: reg, fontSize: 8.5, color: PdfColors.grey700),
            ),
          ),
        ],
      ),
    );

    return doc.save();
  }
}
