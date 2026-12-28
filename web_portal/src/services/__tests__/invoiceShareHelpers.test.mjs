import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceEmailPayload,
  buildInvoiceWhatsAppMessage,
  buildInvoiceWhatsAppUrl,
  normalizeYemeniPhone,
} from '../invoiceShareHelpers.ts';

test('normalizeYemeniPhone normalizes local and international formats to 967...', () => {
  assert.equal(normalizeYemeniPhone('777123456'), '967777123456');
  assert.equal(normalizeYemeniPhone('0777123456'), '967777123456');
  assert.equal(normalizeYemeniPhone('+967 777-123-456'), '967777123456');
  assert.equal(normalizeYemeniPhone('00967777123456'), '967777123456');
});

test('buildInvoiceWhatsAppMessage & buildInvoiceWhatsAppUrl format Arabic message and wa.me link', () => {
  const msg = buildInvoiceWhatsAppMessage({
    customerName: 'أحمد',
    orderNo: 'YS-500',
    totalSar: 200,
    currency: 'YER',
    totalLocal: 28000,
    paidTotalLocal: 14000,
    remainingLocal: 14000,
    trackingToken: 'tok-500',
    invoicePdfUrl: 'https://r2.example.com/invoice/YS-500.pdf',
  });
  assert.ok(msg.includes('#YS-500'));
  assert.ok(msg.includes('200.00 ر.س'));
  assert.ok(msg.includes('https://r2.example.com/invoice/YS-500.pdf'));
  assert.ok(msg.includes('https://yemen-seloo-app.web.app/?track=tok-500'));

  const url = buildInvoiceWhatsAppUrl('0777123456', msg);
  assert.ok(url.startsWith('https://wa.me/967777123456?text='));
});

test('buildInvoiceEmailPayload builds order_invoice_ready payload for email_worker.js', () => {
  const payload = buildInvoiceEmailPayload({
    toEmail: 'client@example.com',
    orderId: 'ord-500',
    orderNo: 'YS-500',
    customerName: 'أحمد',
    invoiceUrl: 'https://r2.example.com/invoice/YS-500.pdf',
  });
  assert.equal(payload.templateId, 'order_invoice_ready');
  assert.equal(payload.dedupeKey, 'ord-500_order_invoice_ready');
  assert.equal(payload.data.orderNumber, 'YS-500');
});
