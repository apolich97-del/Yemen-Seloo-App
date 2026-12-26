export const MAX_DEVICE_TOKENS = 5;
export const DEFAULT_MONTHLY_WHATSAPP_LIMIT = 1000;

export const MAIN_MANAGER_EMAIL = 'apolich97@gmail.com';

export const ROLE_GROUPS = {
  cs: ['cs', 'support'],
  cs_manager: ['cs_manager'],
  support: ['cs', 'support'],
  sorter: ['sorter'],
  collector: ['collector', 'consolidator'],
  consolidator: ['collector', 'consolidator'],
  accountant: ['accountant', 'accounting'],
  accounting: ['accountant', 'accounting'],
  driver: ['driver', 'courier'],
  courier: ['driver', 'courier'],
  dispatch_manager: ['dispatch_manager', 'shipping', 'gov_shipping'],
  admin: ['admin', 'manager', 'owner'],
  manager: ['admin', 'manager', 'owner'],
  owner: ['admin', 'manager', 'owner'],
};

export const CUSTOMER_NOTIFIER_ROLES = new Set([
  'admin',
  'manager',
  'owner',
  'cs_manager',
  'cs',
  'support',
  'accountant',
  'accounting',
  'driver',
  'courier',
  'dispatch_manager',
  'shipping',
  'gov_shipping',
]);

export const ALL_STAFF_ROLES = new Set([
  ...CUSTOMER_NOTIFIER_ROLES,
  'sorter',
  'collector',
  'consolidator',
  'splitter',
  'divider',
  'couponer',
  'uploader',
  'marketer',
]);

export function expandTargetRoles(inputRoles) {
  const list = Array.isArray(inputRoles) ? inputRoles : [inputRoles];
  const out = new Set();
  for (const raw of list) {
    const key = String(raw || '').trim().toLowerCase();
    if (!key) continue;
    const mapped = ROLE_GROUPS[key];
    if (mapped) {
      for (const m of mapped) out.add(m);
    }
  }
  return Array.from(out);
}

export function dedupeTokens(tokens, singleToken = '', max = MAX_DEVICE_TOKENS) {
  const seen = new Set();
  const out = [];
  const add = (t) => {
    const clean = String(t || '').trim();
    if (!clean || clean.length < 16 || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  if (singleToken) add(singleToken);
  if (Array.isArray(tokens)) {
    for (const t of tokens) add(t);
  }
  return out.slice(0, max);
}

export function extractUserRoles(userDoc) {
  const out = new Set();
  if (!userDoc || typeof userDoc !== 'object') return [];
  const r = String(userDoc.role || '').trim().toLowerCase();
  if (r) out.add(r);
  if (Array.isArray(userDoc.roles)) {
    for (const item of userDoc.roles) {
      const s = String(item || '').trim().toLowerCase();
      if (s) out.add(s);
    }
  }
  return Array.from(out);
}

export function userHasAnyRole(userDoc, targetRoles) {
  if (!userDoc || userDoc.isActive === false || userDoc.isTemporarilySuspended === true) return false;
  const targets = new Set(expandTargetRoles(targetRoles));
  if (targets.size === 0) return false;
  const userRoles = extractUserRoles(userDoc);
  return userRoles.some((r) => targets.has(r));
}

export function isAuthorizedStaff(userDoc, callerEmail = '') {
  if (String(callerEmail || '').trim().toLowerCase() === MAIN_MANAGER_EMAIL) {
    return true;
  }
  if (!userDoc || userDoc.isActive === false || userDoc.isTemporarilySuspended === true) return false;
  return extractUserRoles(userDoc).some((r) => ALL_STAFF_ROLES.has(r));
}

export function isAuthorizedCustomerNotifier(userDoc, callerEmail = '') {
  if (String(callerEmail || '').trim().toLowerCase() === MAIN_MANAGER_EMAIL) {
    return true;
  }
  if (!userDoc || userDoc.isActive === false || userDoc.isTemporarilySuspended === true) return false;
  return extractUserRoles(userDoc).some((r) => CUSTOMER_NOTIFIER_ROLES.has(r));
}

export function stringifyDataMap(data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined || v === null) continue;
    out[String(k)] = typeof v === 'string' ? v : String(v);
  }
  return out;
}

export function normalizeYemenPhoneDigits(rawPhone) {
  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('967')) return digits;
  if (digits.startsWith('0') && digits.length >= 9) {
    return '967' + digits.slice(1);
  }
  if (digits.length === 9 && digits.startsWith('7')) {
    return '967' + digits;
  }
  return digits;
}

export function buildWhatsappUrl(rawPhone, message = '') {
  const digits = normalizeYemenPhoneDigits(rawPhone);
  if (!digits) return '';
  const text = String(message || '').trim();
  if (!text) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function currentMonthKey(nowDate = new Date()) {
  const y = nowDate.getUTCFullYear();
  const m = String(nowDate.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function evaluateWhatsappQuota(settings, toggleKey, nowDate = new Date()) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const month = currentMonthKey(nowDate);
  const storedMonth = String(s.currentMonth || '').trim();
  const rolledOver = storedMonth !== month;
  const rawCount = Number(s.monthlyAutoWhatsappCount ?? 0);
  const count = rolledOver || !Number.isFinite(rawCount) || rawCount < 0 ? 0 : Math.floor(rawCount);
  const rawLimit = Number(s.monthlyAutoWhatsappLimit ?? DEFAULT_MONTHLY_WHATSAPP_LIMIT);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : DEFAULT_MONTHLY_WHATSAPP_LIMIT;
  const enabled = s[toggleKey] === true;

  if (!enabled) {
    return {
      enabled: false,
      allowed: false,
      count,
      limit,
      currentMonth: month,
      rolledOver,
      fallbackReason: 'disabled',
    };
  }
  if (count >= limit) {
    return {
      enabled: true,
      allowed: false,
      count,
      limit,
      currentMonth: month,
      rolledOver,
      fallbackReason: 'quota_exceeded',
    };
  }
  return {
    enabled: true,
    allowed: true,
    count,
    limit,
    currentMonth: month,
    rolledOver,
    fallbackReason: '',
  };
}

export function isCustomerAllowedStaffNotification(dataType, expandedRoles) {
  const t = String(dataType || '').trim();
  const roles = Array.isArray(expandedRoles) ? expandedRoles : [];
  if (roles.length === 0) return false;
  if (t === 'support_request') {
    return roles.every((r) => ['cs', 'support', 'admin', 'manager', 'owner'].includes(r));
  }
  if (t === 'expedite') {
    return roles.every((r) => [
      'cs', 'support', 'admin', 'manager', 'owner',
      'dispatch_manager', 'shipping', 'gov_shipping',
    ].includes(r));
  }
  if (t === 'new_transfer') {
    return true;
  }
  return false;
}

export const CS_MANAGER_OR_ADMIN_ROLES = new Set(['admin', 'manager', 'owner', 'cs_manager']);

export function isCsManagerOrAdmin(userDoc, callerEmail = '') {
  if (String(callerEmail || '').trim().toLowerCase() === MAIN_MANAGER_EMAIL) {
    return true;
  }
  if (!userDoc || userDoc.isActive === false || userDoc.isTemporarilySuspended === true) {
    return false;
  }
  return extractUserRoles(userDoc).some((r) => CS_MANAGER_OR_ADMIN_ROLES.has(r));
}

export function evaluateNotifyStaffUid({ callerDoc, callerEmail = '', targetDoc, title, body }) {
  if (!isCsManagerOrAdmin(callerDoc, callerEmail)) {
    return { ok: false, status: 403, error: 'صلاحية مشرف خدمة العملاء أو الإدارة مطلوبة.' };
  }
  const cleanTitle = String(title ?? '').trim();
  const cleanBody = String(body ?? '').trim();
  if (!cleanTitle || !cleanBody) {
    return { ok: false, status: 400, error: 'العنوان ونص الإشعار مطلوبان.' };
  }
  if (cleanTitle.length > 80) {
    return { ok: false, status: 400, error: 'عنوان الإشعار يجب ألا يتجاوز 80 حرفاً.' };
  }
  if (cleanBody.length > 300) {
    return { ok: false, status: 400, error: 'نص الإشعار يجب ألا يتجاوز 300 حرف.' };
  }
  if (!targetDoc || typeof targetDoc !== 'object') {
    return { ok: false, status: 404, error: 'الموظف المستهدف غير موجود.' };
  }
  const targetRoles = extractUserRoles(targetDoc);
  const targetIsStaff = targetRoles.some((r) => ALL_STAFF_ROLES.has(r));
  if (!targetIsStaff) {
    return { ok: false, status: 403, error: 'ممنوع إرسال إشعارات الطاقم إلى حساب عميل.' };
  }
  return { ok: true, title: cleanTitle, body: cleanBody };
}
