import 'dart:io';
import 'package:get/get.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/models/currency.dart';
import '../../core/models/order.dart';
import '../../core/services/invoice_share_helpers.dart';
import '../../core/services/order_invoice_pdf_service.dart';

/// إجراءات الفاتورة الرسمية (PDF + QR + واتساب) مع Fallback محلي فوري عند غياب رابط R2.
class OrderInvoiceActions {
  static const _pdfService = OrderInvoicePdfService();
  static const _shareHelpers = InvoiceShareHelpers();

  static String _trackingTokenFor(Order o) {
    final token = o.publicTrackingToken.trim();
    return token.isNotEmpty ? token : o.orderNo;
  }

  static Future<void> downloadOrGenerateInvoice(Order o) async {
    final remoteUrl = o.invoicePdfUrl.trim();
    if (remoteUrl.startsWith('https://')) {
      final uri = Uri.tryParse(remoteUrl);
      if (uri != null &&
          await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        return;
      }
    }

    try {
      final bytes = await _pdfService.generateInvoicePdf(
        OrderInvoiceData(
          orderNo: o.orderNo,
          approvedAt: o.approvedAt ?? o.createdAt,
          customerName: o.address.receiverName.trim().isNotEmpty
              ? o.address.receiverName.trim()
              : 'عميل يمن سيلو',
          customerPhone: o.address.phone.trim(),
          customerCity: o.address.city.trim().isNotEmpty
              ? o.address.city.trim()
              : null,
          items: o.items
              .map(
                (it) => OrderInvoiceItem(
                  name: it.title,
                  quantity: it.qty,
                  unitPriceSar: it.unitPriceSar,
                ),
              )
              .toList(),
          totalSar: o.totalSar,
          currency: o.currency.shortAr,
          totalLocal: o.totalLocal,
          paidTotalLocal: o.paidTotalLocal,
          remainingLocal: o.remainingLocal,
          isHalfDeferred: o.isDeferred,
          sheinUrl: o.items.isNotEmpty && o.items.first.productUrl.isNotEmpty
              ? o.items.first.productUrl
              : null,
          trackingToken: _trackingTokenFor(o),
        ),
      );
      final dir = await getTemporaryDirectory();
      final safeNo = o.orderNo.replaceAll(RegExp(r'[^a-zA-Z0-9_-]'), '_');
      final file = File('${dir.path}/yemen_seloo_invoice_$safeNo.pdf');
      await file.writeAsBytes(bytes, flush: true);
      await Share.shareXFiles(
        [XFile(file.path)],
        text: 'الفاتورة الرسمية للطلب #${o.orderNo} — يمن سيلو',
      );
    } catch (e) {
      Get.snackbar('تعذر تحميل الفاتورة', '$e');
    }
  }

  static Future<void> shareInvoiceWhatsApp(Order o) async {
    final message = _shareHelpers.buildInvoiceWhatsAppMessage(
      InvoiceShareInput(
        customerName: o.address.receiverName.trim().isNotEmpty
            ? o.address.receiverName.trim()
            : 'عميلنا العزيز',
        orderNo: o.orderNo,
        totalSar: o.totalSar,
        currency: o.currency.shortAr,
        totalLocal: o.totalLocal,
        paidTotalLocal: o.paidTotalLocal,
        remainingLocal: o.remainingLocal,
        trackingToken: _trackingTokenFor(o),
        invoicePdfUrl: o.invoicePdfUrl.trim().isNotEmpty
            ? o.invoicePdfUrl.trim()
            : null,
      ),
    );
    final phone = o.address.phone.trim();
    if (phone.isNotEmpty) {
      final url = _shareHelpers.buildInvoiceWhatsAppUrl(phone, message);
      final uri = Uri.tryParse(url);
      if (uri != null &&
          await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        return;
      }
    }
    await Share.share(message);
  }
}
