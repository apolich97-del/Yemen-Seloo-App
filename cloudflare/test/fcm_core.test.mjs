import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsappUrl,
  currentMonthKey,
  dedupeTokens,
  evaluateWhatsappQuota,
  expandTargetRoles,
  isAuthorizedCustomerNotifier,
  evaluateNotifyStaffUid,
  isAuthorizedStaff,
  isCustomerAllowedStaffNotification,
  normalizeYemenPhoneDigits,
  stringifyDataMap,
  userHasAnyRole,
} from '../fcm_core.mjs';

test('dedupeTokens cleans, dedupes, prioritizes singleToken, caps at 5', () => {
  const t1 = 'tok_aaaaaaaaaaaaaaaa1';
  const t2 = 'tok_bbbbbbbbbbbbbbbb2';
  const t3 = 'tok_cccccccccccccccc3';
  const t4 = 'tok_dddddddddddddddd4';
  const t5 = 'tok_eeeeeeeeeeeeeeee5';
  const t6 = 'tok_ffffffffffffffff6';
  const out = dedupeTokens([t1, t2, t2, 'short', '', t3, t4, t5, t6], t6);
  assert.equal(out.length, 5);
  assert.equal(out[0], t6);
  assert.ok(!out.includes('short'));
  assert.equal(new Set(out).size, 5);
});

test('expandTargetRoles maps aliases correctly', () => {
  assert.deepEqual(expandTargetRoles(['cs']), ['cs', 'support']);
  assert.ok(expandTargetRoles(['admin']).includes('manager'));
  assert.ok(expandTargetRoles(['collector']).includes('consolidator'));
  assert.ok(expandTargetRoles(['accountant']).includes('accounting'));
  assert.ok(expandTargetRoles(['driver']).includes('courier'));
});

test('userHasAnyRole checks active status, role string, and roles array', () => {
  assert.equal(userHasAnyRole({ role: 'support', isActive: true }, ['cs']), true);
  assert.equal(userHasAnyRole({ role: 'customer', roles: ['driver'], isActive: true }, ['driver']), true);
  assert.equal(userHasAnyRole({ role: 'admin', isActive: false }, ['admin']), false);
  assert.equal(userHasAnyRole({ role: 'customer', isActive: true }, ['admin']), false);
});

test('isAuthorizedCustomerNotifier and isAuthorizedStaff enforce role boundaries', () => {
  assert.equal(isAuthorizedCustomerNotifier({ role: 'cs', isActive: true }), true);
  assert.equal(isAuthorizedCustomerNotifier({ role: 'driver', isActive: true }), true);
  assert.equal(isAuthorizedCustomerNotifier({ role: 'sorter', isActive: true }), false);
  assert.equal(isAuthorizedStaff({ role: 'sorter', isActive: true }), true);
  assert.equal(isAuthorizedStaff({ role: 'customer', isActive: true }), false);
  assert.equal(isAuthorizedCustomerNotifier(null, 'apolich97@gmail.com'), true);
});

test('normalizeYemenPhoneDigits and buildWhatsappUrl normalize local numbers', () => {
  assert.equal(normalizeYemenPhoneDigits('771234567'), '967771234567');
  assert.equal(normalizeYemenPhoneDigits('0771234567'), '967771234567');
  assert.equal(normalizeYemenPhoneDigits('+967 771 234 567'), '967771234567');
  const url = buildWhatsappUrl('771234567', 'مرحباً بكم');
  assert.ok(url.startsWith('https://wa.me/967771234567?text='));
  assert.ok(url.includes(encodeURIComponent('مرحباً بكم')));
});

test('evaluateWhatsappQuota enforces off-by-default toggles, 1000 cap, and YYYY-MM rollover', () => {
  const now = new Date('2026-05-10T12:00:00Z');
  assert.equal(currentMonthKey(now), '2026-05');

  const off = evaluateWhatsappQuota({}, 'auto_reset_pin_enabled', now);
  assert.equal(off.allowed, false);
  assert.equal(off.fallbackReason, 'disabled');
  assert.equal(off.limit, 1000);

  const ok = evaluateWhatsappQuota({
    auto_order_status_enabled: true,
    monthlyAutoWhatsappCount: 250,
    monthlyAutoWhatsappLimit: 1000,
    currentMonth: '2026-05',
  }, 'auto_order_status_enabled', now);
  assert.equal(ok.allowed, true);
  assert.equal(ok.count, 250);
  assert.equal(ok.rolledOver, false);

  const capped = evaluateWhatsappQuota({
    auto_staff_alerts_enabled: true,
    monthlyAutoWhatsappCount: 1000,
    monthlyAutoWhatsappLimit: 1000,
    currentMonth: '2026-05',
  }, 'auto_staff_alerts_enabled', now);
  assert.equal(capped.allowed, false);
  assert.equal(capped.fallbackReason, 'quota_exceeded');

  const rolled = evaluateWhatsappQuota({
    auto_staff_alerts_enabled: true,
    monthlyAutoWhatsappCount: 1000,
    monthlyAutoWhatsappLimit: 1000,
    currentMonth: '2026-04',
  }, 'auto_staff_alerts_enabled', now);
  assert.equal(rolled.allowed, true);
  assert.equal(rolled.count, 0);
  assert.equal(rolled.rolledOver, true);
});

test('stringifyDataMap converts non-strings and drops nulls', () => {
  assert.deepEqual(
    stringifyDataMap({ type: 'support_request', count: 3, ok: true, empty: null, undef: undefined }),
    { type: 'support_request', count: '3', ok: 'true' }
  );
});

test('isCustomerAllowedStaffNotification permits support_request and expedite only for allowed roles', () => {
  assert.equal(isCustomerAllowedStaffNotification('support_request', ['cs', 'support', 'admin']), true);
  assert.equal(isCustomerAllowedStaffNotification('support_request', ['driver']), false);
  assert.equal(isCustomerAllowedStaffNotification('expedite', ['admin', 'cs', 'support', 'dispatch_manager', 'shipping']), true);
  assert.equal(isCustomerAllowedStaffNotification('expedite', ['accountant']), false);
  assert.equal(isCustomerAllowedStaffNotification('delay_alert', ['admin']), false);
});

test('evaluateNotifyStaffUid enforces cs_manager/admin, staff-only target, and length caps', () => {
  const csMgr = { role: 'cs_manager', isActive: true, isTemporarilySuspended: false };
  const csTarget = { role: 'cs', isActive: true };
  const custTarget = { role: 'customer', isActive: true };

  assert.equal(evaluateNotifyStaffUid({ callerDoc: csTarget, targetDoc: csTarget, title: 'تنبيه', body: 'رسالة' }).status, 403);
  assert.equal(evaluateNotifyStaffUid({ callerDoc: csMgr, targetDoc: custTarget, title: 'تنبيه', body: 'رسالة' }).status, 403);
  assert.equal(evaluateNotifyStaffUid({ callerDoc: csMgr, targetDoc: csTarget, title: 'ا'.repeat(81), body: 'رسالة' }).status, 400);
  assert.equal(evaluateNotifyStaffUid({ callerDoc: csMgr, targetDoc: csTarget, title: 'تنبيه', body: 'ا'.repeat(301) }).status, 400);
  assert.equal(evaluateNotifyStaffUid({ callerDoc: { ...csMgr, isTemporarilySuspended: true }, targetDoc: csTarget, title: 'تنبيه', body: 'رسالة' }).status, 403);
  assert.equal(evaluateNotifyStaffUid({ callerDoc: csMgr, targetDoc: csTarget, title: 'تذكرة جديدة', body: 'يرجى متابعة التذكرة الآن' }).ok, true);
});
