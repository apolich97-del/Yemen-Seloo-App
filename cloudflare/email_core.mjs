/**
 * Core email logic, 6 Arabic RTL HTML templates, HTML escaping,
 * Brevo REST API integration, deduplication via notification_logs,
 * and HMAC-SHA256 NPS token signing/verification.
 */

export const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
export const DEFAULT_SENDER_EMAIL = 'noreply@yemenseloo.com';
export const DEFAULT_SENDER_NAME = 'يمن سيلو';

export const ALLOWED_TEMPLATES = new Set([
  'order_confirmed',
  'shipping_milestone',
  'ready_for_delivery',
  'nps_review_request',
  'order_cancelled_refund',
  'order_invoice_ready',
  'deferral_notice',
  'office_ready',
]);

/**
 * Escapes HTML special characters to prevent HTML/XSS injection in email templates.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates an email address format.
 * @param {unknown} email
 * @returns {boolean}
 */
export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/**
 * Wraps body content in a responsive Arabic RTL Yemen Seloo email shell.
 * @param {string} title
 * @param {string} bodyHtml
 * @returns {string}
 */
function wrapRtlShell(title, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;text-align:right;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);padding:24px 28px;text-align:center;">
              <div style="font-size:22px;font-weight:700;color:#ffffff;letter-spacing:0.5px;">يمن سيلو</div>
              <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">وسيطك الموثوق للتسوق العالمي</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f1f5f9;padding:16px 28px;text-align:center;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;">
              هذه رسالة آلية من منصة <strong>يمن سيلو</strong>. يرجى عدم الرد مباشرة على هذا البريد.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Renders one of the 6 supported Arabic RTL email templates.
 * All dynamic variables are HTML-escaped.
 *
 * @param {string} templateId
 * @param {Record<string, unknown>} data
 * @returns {{ subject: string, htmlContent: string }}
 */
export function renderEmailTemplate(templateId, data = {}) {
  if (!ALLOWED_TEMPLATES.has(templateId)) {
    throw new Error(`Unsupported email template: ${templateId}`);
  }

  const customerName = escapeHtml(data.customerName || 'عميلنا العزيز');
  const orderNumber = escapeHtml(data.orderNumber || data.orderId || '');
  const trackingUrl = escapeHtml(data.trackingUrl || '');

  switch (templateId) {
    case 'order_confirmed': {
      const totalSar = escapeHtml(data.totalSar ?? '0');
      const subject = `تأكيد استلام الطلب #${orderNumber} — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          تم استلام طلبك رقم <strong>#${orderNumber}</strong> وتأكيد الدفع بنجاح.
        </p>
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
          <div style="font-size:14px;color:#475569;">رقم الطلب: <strong style="color:#0f172a;">#${orderNumber}</strong></div>
          <div style="font-size:14px;color:#475569;margin-top:6px;">الإجمالي: <strong style="color:#059669;">${totalSar} ر.س</strong></div>
        </div>
        ${trackingUrl ? `<a href="${trackingUrl}" style="display:inline-block;background-color:#0f172a;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">تتبع حالة الطلب</a>` : ''}
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'shipping_milestone': {
      const milestoneLabel = escapeHtml(data.milestoneLabel || 'تحديث جديد على الشحنة');
      const milestoneNote = escapeHtml(data.milestoneNote || '');
      const subject = `تحديث الشحن للطلب #${orderNumber}: ${milestoneLabel}`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          وصل طلبك رقم <strong>#${orderNumber}</strong> إلى مرحلة جديدة:
        </p>
        <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:16px;margin-bottom:20px;">
          <div style="font-size:16px;font-weight:700;color:#1d4ed8;">${milestoneLabel}</div>
          ${milestoneNote ? `<div style="font-size:14px;color:#334155;margin-top:6px;">${milestoneNote}</div>` : ''}
        </div>
        ${trackingUrl ? `<a href="${trackingUrl}" style="display:inline-block;background-color:#1d4ed8;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">عرض مسار الشحنة</a>` : ''}
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'ready_for_delivery': {
      const branchName = escapeHtml(data.branchName || 'مركز التسليم');
      const subject = `طلبك #${orderNumber} جاهز للتسليم — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          يسعدنا إبلاغك بأن طلبك رقم <strong>#${orderNumber}</strong> أصبح جاهزاً للتسليم في <strong>${branchName}</strong>.
        </p>
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:16px;margin-bottom:20px;">
          <div style="font-size:15px;font-weight:700;color:#047857;">جاهز للاستلام / التوصيل</div>
          <div style="font-size:13px;color:#065f46;margin-top:4px;">يرجى إبراز رقم الطلب عند الاستلام أو التنسيق مع المندوب.</div>
        </div>
        ${trackingUrl ? `<a href="${trackingUrl}" style="display:inline-block;background-color:#059669;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">تفاصيل الطلب</a>` : ''}
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'nps_review_request': {
      const reviewUrl = escapeHtml(data.reviewUrl || '#');
      const subject = `كيف كانت تجربتك مع طلب #${orderNumber}؟ — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          شكراً لتسوقك عبر <strong>يمن سيلو</strong>! يهمنا جداً معرفة رأيك حول تجربتك مع الطلب رقم <strong>#${orderNumber}</strong>.
        </p>
        <p style="margin:0 0 20px;font-size:14px;color:#475569;">
          تقييمك يستغرق أقل من 30 ثانية ويساعدنا على تحسين جودة الخدمة.
        </p>
        <a href="${reviewUrl}" style="display:inline-block;background-color:#f59e0b;color:#0f172a;text-decoration:none;padding:12px 26px;border-radius:10px;font-size:15px;font-weight:700;">قيّم تجربتك الآن</a>
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'order_cancelled_refund': {
      const refundAmount = escapeHtml(data.refundAmountSar ?? '0');
      const reason = escapeHtml(data.reason || 'بناءً على طلبك أو تعذر التوفير');
      const subject = `إشعار إلغاء واسترداد للطلب #${orderNumber} — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          نود إعلامك بأنه تم إلغاء الطلب رقم <strong>#${orderNumber}</strong> ومعالجة الاسترداد المالي.
        </p>
        <div style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:16px;margin-bottom:20px;">
          <div style="font-size:14px;color:#991b1b;">المبلغ المسترد: <strong>${refundAmount} ر.س</strong></div>
          <div style="font-size:13px;color:#7f1d1d;margin-top:6px;">السبب: ${reason}</div>
        </div>
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'deferral_notice': {
      const deferredUntil = escapeHtml(data.deferredUntil || 'موعد لاحق');
      const feeNote = data.lostFreeDelivery
        ? `<p style="margin:0 0 12px;font-size:14px;color:#b91c1c;font-weight:bold;">تنبيه: بسبب التأجيل أو عدم التواجد بعد خروج المندوب، أُضيفت رسوم التوصيل (${escapeHtml(String(data.feeYer || 1000))} ر.ي) للتحصيل عند التسليم.</p>`
        : `<p style="margin:0 0 12px;font-size:14px;color:#047857;">التأجيل مجاني ولا توجد رسوم إضافية.</p>`;
      const reason = escapeHtml(data.reason || 'طلب العميل تأجيل التوصيل');
      const subject = `تحديث موعد توصيل الطلب #${orderNumber} — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:#334155;">
          تم تأجيل توصيل طلبك رقم <strong>#${orderNumber}</strong> إلى: <strong>${deferredUntil}</strong>.
        </p>
        <p style="margin:0 0 12px;font-size:14px;color:#475569;">السبب: ${reason}</p>
        ${feeNote}
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'office_ready': {
      const officeName = escapeHtml(data.shippingOffice || 'مكتب الشحن');
      const waybill = escapeHtml(data.shippingWaybill || '—');
      const governorate = escapeHtml(data.governorate || '');
      const subject = `شحنة الطلب #${orderNumber} سُلِّمت لمكتب الشحن — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:#334155;">
          تم تسليم طلبك رقم <strong>#${orderNumber}</strong> إلى مكتب الشحن <strong>${officeName}</strong>${governorate ? ` (${governorate})` : ''}.
        </p>
        <p style="margin:0 0 12px;font-size:14px;color:#0f172a;">
          رقم البوليصة: <strong style="font-family:monospace;">${waybill}</strong>
        </p>
        <p style="margin:0;font-size:13px;color:#64748b;">يرجى الاحتفاظ برقم البوليصة عند الاستلام من المكتب.</p>
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }

    case 'order_invoice_ready': {
      const invoiceUrl = escapeHtml(data.invoiceUrl || '#');
      const messageText = escapeHtml(data.message || 'فاتورتك جاهزة للعرض والتحميل.');
      const subject = `فاتورة الطلب #${orderNumber} جاهزة — يمن سيلو`;
      const body = `
        <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">مرحباً ${customerName}،</h2>
        <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#334155;">
          ${messageText}
        </p>
        <a href="${invoiceUrl}" style="display:inline-block;background-color:#0f172a;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:14px;font-weight:600;">تحميل الفاتورة (PDF)</a>
      `;
      return { subject, htmlContent: wrapRtlShell(subject, body) };
    }
  }
}

/**
 * Generates an HMAC-SHA256 signature for NPS review links.
 * @param {string} orderId
 * @param {string} customerId
 * @param {number} expEpochSec
 * @param {string} secret
 * @returns {Promise<string>}
 */
export async function signNpsToken(orderId, customerId, expEpochSec, secret) {
  if (!secret) throw new Error('NPS_HMAC_SECRET is required');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const payload = `${orderId}:${customerId}:${expEpochSec}`;
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verifies an HMAC-SHA256 signature and expiration for NPS review submission.
 * @param {string} orderId
 * @param {string} customerId
 * @param {number} expEpochSec
 * @param {string} signatureHex
 * @param {string} secret
 * @param {number} [nowEpochSec]
 * @returns {Promise<{ valid: boolean, reason?: string }>}
 */
export async function verifyNpsToken(
  orderId,
  customerId,
  expEpochSec,
  signatureHex,
  secret,
  nowEpochSec = Math.floor(Date.now() / 1000)
) {
  if (!orderId || !customerId || !expEpochSec || !signatureHex || !secret) {
    return { valid: false, reason: 'missing_parameters' };
  }
  if (Number(expEpochSec) < nowEpochSec) {
    return { valid: false, reason: 'token_expired' };
  }
  const expected = await signNpsToken(orderId, customerId, Number(expEpochSec), secret);
  if (expected.length !== signatureHex.length) {
    return { valid: false, reason: 'invalid_signature' };
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signatureHex.charCodeAt(i);
  }
  return diff === 0 ? { valid: true } : { valid: false, reason: 'invalid_signature' };
}

/**
 * Sends an email via Brevo REST API with deduplication support.
 * Gracefully handles missing BREVO_API_KEY in test/sandbox environments.
 *
 * @param {object} params
 * @param {string} params.toEmail
 * @param {string} [params.toName]
 * @param {string} params.templateId
 * @param {Record<string, unknown>} [params.data]
 * @param {string} [params.dedupeKey]
 * @param {object} env
 * @param {object} [deps]
 * @param {typeof fetch} [deps.fetchFn]
 * @param {(key: string) => Promise<boolean>} [deps.checkDuplicateFn]
 * @param {(key: string, meta: object) => Promise<void>} [deps.recordLogFn]
 * @returns {Promise<{ sent: boolean, skipped?: boolean, reason?: string, messageId?: string }>}
 */
export async function sendBrevoEmail(
  { toEmail, toName = '', templateId, data = {}, dedupeKey = '' },
  env = {},
  deps = {}
) {
  const effectiveDedupeKeyEarly = dedupeKey || (data.orderId ? `${data.orderId}_${templateId}` : '');
  if (!String(toEmail || '').trim()) {
    if (effectiveDedupeKeyEarly && typeof deps.recordLogFn === 'function') {
      await deps.recordLogFn(effectiveDedupeKeyEarly, {
        templateId,
        skipped: true,
        reason: 'no_email',
        loggedAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return { sent: false, skipped: true, reason: 'no_email' };
  }
  if (!isValidEmail(toEmail)) {
    throw new Error('Invalid recipient email address');
  }

  const effectiveDedupeKey = dedupeKey || (data.orderId ? `${data.orderId}_${templateId}` : '');
  if (effectiveDedupeKey && typeof deps.checkDuplicateFn === 'function') {
    const alreadySent = await deps.checkDuplicateFn(effectiveDedupeKey);
    if (alreadySent) {
      return { sent: false, skipped: true, reason: 'duplicate_notification_log' };
    }
  }

  const { subject, htmlContent } = renderEmailTemplate(templateId, data);

  if (!env.BREVO_API_KEY) {
    if (effectiveDedupeKey && typeof deps.recordLogFn === 'function') {
      await deps.recordLogFn(effectiveDedupeKey, {
        toEmail: toEmail.trim(),
        templateId,
        skipped: true,
        reason: 'brevo_not_configured',
        loggedAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return {
      sent: false,
      skipped: true,
      reason: 'brevo_not_configured',
    };
  }

  const senderEmail = env.SENDER_EMAIL || DEFAULT_SENDER_EMAIL;
  const senderName = env.SENDER_NAME || DEFAULT_SENDER_NAME;
  const fetchFn = deps.fetchFn || fetch;

  const res = await fetchFn(BREVO_API_URL, {
    method: 'POST',
    headers: {
      'api-key': env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail.trim(), name: toName || undefined }],
      subject,
      htmlContent,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo API error (${res.status}): ${errText}`);
  }

  const result = await res.json().catch(() => ({}));
  if (effectiveDedupeKey && typeof deps.recordLogFn === 'function') {
    await deps.recordLogFn(effectiveDedupeKey, {
      toEmail: toEmail.trim(),
      templateId,
      messageId: result?.messageId || null,
      sentAt: new Date().toISOString(),
    });
  }

  return {
    sent: true,
    messageId: result?.messageId || undefined,
  };
}
