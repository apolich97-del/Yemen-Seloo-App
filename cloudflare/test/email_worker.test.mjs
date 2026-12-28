import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_TEMPLATES,
  escapeHtml,
  isValidEmail,
  renderEmailTemplate,
  sendBrevoEmail,
  signNpsToken,
  verifyNpsToken,
} from '../email_core.mjs';

test('escapeHtml prevents HTML/XSS injection', () => {
  const dirty = `<script>alert("xss")</script> & 'test'`;
  const clean = escapeHtml(dirty);
  assert.equal(clean.includes('<script>'), false);
  assert.equal(clean.includes('&lt;script&gt;'), true);
  assert.equal(clean.includes('&amp;'), true);
  assert.equal(clean.includes('&#39;test&#39;'), true);
});

test('isValidEmail validates email addresses', () => {
  assert.equal(isValidEmail('user@example.com'), true);
  assert.equal(isValidEmail('  customer+1@yemenseloo.com  '), true);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail(null), false);
});

test('renderEmailTemplate renders all 6 Arabic RTL templates and escapes variables', () => {
  assert.equal(ALLOWED_TEMPLATES.size, 8);
  for (const templateId of ALLOWED_TEMPLATES) {
    const { subject, htmlContent } = renderEmailTemplate(templateId, {
      orderId: 'ORD-100',
      orderNumber: '100',
      customerName: '<b>أحمد</b>',
      totalSar: '250',
      milestoneLabel: 'وصلت إلى صنعاء',
      branchName: 'فرع صنعاء',
      reviewUrl: 'https://yemen-seloo-app.web.app/?nps=1',
      refundAmountSar: '120',
      reason: 'نفاد الكمية',
      invoiceUrl: 'https://yemen-seloo-app.web.app/invoice.pdf',
    });
    assert.ok(subject.length > 0);
    assert.ok(htmlContent.includes('dir="rtl"'));
    assert.ok(htmlContent.includes('يمن سيلو'));
    assert.equal(htmlContent.includes('<b>أحمد</b>'), false);
    assert.ok(htmlContent.includes('&lt;b&gt;أحمد&lt;/b&gt;'));
  }
});

test('signNpsToken and verifyNpsToken validate authentic tokens and reject tampered/expired ones', async () => {
  const secret = 'test-hmac-secret-123';
  const now = 1_700_000_000;
  const exp = now + 3600;
  const sig = await signNpsToken('ORD-1', 'CUST-1', exp, secret);

  const ok = await verifyNpsToken('ORD-1', 'CUST-1', exp, sig, secret, now);
  assert.equal(ok.valid, true);

  const tampered = await verifyNpsToken('ORD-2', 'CUST-1', exp, sig, secret, now);
  assert.equal(tampered.valid, false);
  assert.equal(tampered.reason, 'invalid_signature');

  const expired = await verifyNpsToken('ORD-1', 'CUST-1', exp, sig, secret, exp + 10);
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'token_expired');
});

test('sendBrevoEmail skips gracefully when BREVO_API_KEY is missing', async () => {
  const res = await sendBrevoEmail(
    {
      toEmail: 'client@example.com',
      templateId: 'order_confirmed',
      data: { orderId: 'ORD-55', orderNumber: '55', totalSar: 100 },
    },
    {}
  );
  assert.equal(res.sent, false);
  assert.equal(res.skipped, true);
  assert.equal(res.reason, 'brevo_not_configured');
});

test('sendBrevoEmail prevents duplicate sends via notification_logs and sends via Brevo when key is present', async () => {
  const sentKeys = new Set();
  let fetchCalls = 0;

  const deps = {
    checkDuplicateFn: async (key) => sentKeys.has(key),
    recordLogFn: async (key) => {
      sentKeys.add(key);
    },
    fetchFn: async () => {
      fetchCalls++;
      return new Response(JSON.stringify({ messageId: 'msg-123' }), { status: 201 });
    },
  };

  const env = { BREVO_API_KEY: 'xkeysib-test' };
  const payload = {
    toEmail: 'client@example.com',
    templateId: 'order_confirmed',
    data: { orderId: 'ORD-99', orderNumber: '99', totalSar: 300 },
  };

  const first = await sendBrevoEmail(payload, env, deps);
  assert.equal(first.sent, true);
  assert.equal(first.messageId, 'msg-123');
  assert.equal(fetchCalls, 1);

  const second = await sendBrevoEmail(payload, env, deps);
  assert.equal(second.sent, false);
  assert.equal(second.skipped, true);
  assert.equal(second.reason, 'duplicate_notification_log');
  assert.equal(fetchCalls, 1);
});


test('IMP-ORDER-V14.9.4D.1a: deferral_notice, office_ready templates & no_email silent skip', async () => {
  const def = renderEmailTemplate('deferral_notice', {
    orderNumber: 'YS-440',
    customerName: 'سارة',
    deferredUntil: '2026-12-30',
    lostFreeDelivery: true,
    feeYer: 1000,
  });
  assert.equal(def.subject.includes('YS-440'), true);
  assert.equal(def.htmlContent.includes('1000'), true);

  const off = renderEmailTemplate('office_ready', {
    orderNumber: 'YS-441',
    customerName: 'خالد',
    shippingOffice: 'البركة إكسبرس',
    shippingWaybill: 'WB-9988',
    governorate: 'تعز',
  });
  assert.equal(off.subject.includes('YS-441'), true);
  assert.equal(off.htmlContent.includes('WB-9988'), true);

  let logged = null;
  const skipNoEmail = await sendBrevoEmail(
    { toEmail: '', templateId: 'order_confirmed', data: { orderId: 'o_empty' } },
    { BREVO_API_KEY: 'test-key' },
    { recordLogFn: async (k, v) => { logged = { k, v }; } },
  );
  assert.equal(skipNoEmail.skipped, true);
  assert.equal(skipNoEmail.reason, 'no_email');
  assert.equal(logged?.v?.reason, 'no_email');

  const skipNoKey = await sendBrevoEmail(
    { toEmail: 'u@example.com', templateId: 'office_ready', data: { orderId: 'o_nokey' } },
    {},
    { recordLogFn: async (k, v) => { logged = { k, v }; } },
  );
  assert.equal(skipNoKey.skipped, true);
  assert.equal(skipNoKey.reason, 'brevo_not_configured');
});
