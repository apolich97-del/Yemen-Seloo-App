import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';

export type PortalKey = 'admin' | 'accountant' | 'cs_manager' | 'cs' | 'ops' | 'couponer' | 'splitter' | 'uploader' | 'marketer';

export type RolePortalScreenKey =
  | 'adminStats'
  | 'users'
  | 'currencyRates'
  | 'systemLimits'
  | 'notificationSettings'
  | 'phoneVerification'
  | 'receiptsApproval'
  | 'cashSettlements'
  | 'customerDebts'
  | 'bankRefunds'
  | 'accountingExpenses'
  | 'orderProfitability'
  | 'csManagerDashboard'
  | 'csWorkspace'
  | 'myWarnings'
  | 'staffGuides'
  | 'orderJourney'
  | 'supportRequests'
  | 'historicalOrders'
  | 'masterShipments'
  | 'sortingAssignment'
  | 'collectorPortal'
  | 'couponerWorkspace'
  | 'splitterWorkspace'
  | 'uploaderWorkspace'
  | 'marketerWorkspace'
  | 'catalogApproval'
  | 'driverFeesSettings'
  | 'deliveryTasksTabs'
  | 'dispatchControl'
  | 'sortingGamification'
  | 'adminAlerts'
  | 'shippingEnrichment'
  | 'v3ops';

export interface VerifiedStaffProfile {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  roles: string[];
  isActive: boolean;
  allowedPortals: PortalKey[];
  isAdmin: boolean;
  isAccountant: boolean;
  isCsManager: boolean;
  isCs: boolean;
  isOps: boolean;
  isCouponer: boolean;
  isSplitter: boolean;
  isUploader: boolean;
  isMarketer: boolean;
}

export const DEFAULT_AUTH_WORKER_URL = 'https://yemen-seloo-auth.yemen-seloo.workers.dev';

const ADMIN_ROLES = new Set(['admin', 'manager', 'owner']);
const ACCOUNTANT_ROLES = new Set(['accountant', 'accounting']);
const CS_MANAGER_ROLES = new Set(['cs_manager']);
const CS_ROLES = new Set(['cs', 'support', 'cs_manager']);
const OPS_ROLES = new Set(['dispatch_manager', 'shipping', 'gov_shipping', 'collector', 'consolidator', 'sorter', 'courier', 'driver']);
const COUPONER_ROLES = new Set(['couponer']);
const SPLITTER_ROLES = new Set(['splitter', 'divider']);
const UPLOADER_ROLES = new Set(['uploader']);
const MARKETER_ROLES = new Set(['marketer']);

export function resolveStaffProfile(
  uid: string,
  fallbackEmail: string,
  data: Record<string, unknown> | undefined | null,
): VerifiedStaffProfile {
  const role = String(data?.role ?? 'customer').trim().toLowerCase();
  const rolesRaw = Array.isArray(data?.roles) ? data.roles : [];
  const roles = Array.from(
    new Set(
      [role, ...rolesRaw.map((r) => String(r).trim().toLowerCase())].filter(Boolean),
    ),
  );
  const isActive = data?.isActive !== false && data?.isTemporarilySuspended !== true;
  const isAdmin = isActive && roles.some((r) => ADMIN_ROLES.has(r));
  const isAccountant = isActive && (isAdmin || roles.some((r) => ACCOUNTANT_ROLES.has(r)));
  const isCsManager = isActive && (isAdmin || roles.some((r) => CS_MANAGER_ROLES.has(r)));
  const isCs = isActive && (isAdmin || roles.some((r) => CS_ROLES.has(r)));
  const isOps = isActive && (isAdmin || roles.some((r) => OPS_ROLES.has(r)));
  const isCouponer = isActive && (isAdmin || roles.some((r) => COUPONER_ROLES.has(r)));
  const isSplitter = isActive && (isAdmin || roles.some((r) => SPLITTER_ROLES.has(r)));
  const isUploader = isActive && (isAdmin || roles.some((r) => UPLOADER_ROLES.has(r)));
  const isMarketer = isActive && (isAdmin || roles.some((r) => MARKETER_ROLES.has(r)));

  const allowedPortals: PortalKey[] = [];
  if (isAdmin) {
    allowedPortals.push('admin', 'accountant', 'cs_manager', 'cs', 'ops', 'couponer', 'splitter', 'uploader', 'marketer');
  } else {
    if (isAccountant) allowedPortals.push('accountant');
    if (isCsManager) allowedPortals.push('cs_manager');
    if (isCs) allowedPortals.push('cs');
    if (isOps) allowedPortals.push('ops');
    if (isCouponer) allowedPortals.push('couponer');
    if (isSplitter) allowedPortals.push('splitter');
    if (isUploader) allowedPortals.push('uploader');
    if (isMarketer) allowedPortals.push('marketer');
  }

  return {
    uid,
    email: String(data?.email ?? fallbackEmail ?? '').trim(),
    displayName: String(data?.displayName ?? data?.name ?? fallbackEmail ?? 'موظف').trim(),
    role,
    roles,
    isActive,
    allowedPortals,
    isAdmin,
    isAccountant,
    isCsManager,
    isCs,
    isOps,
    isCouponer,
    isSplitter,
    isUploader,
    isMarketer,
  };
}

export function defaultScreenForPortal(portal: PortalKey): RolePortalScreenKey {
  switch (portal) {
    case 'admin':
      return 'adminStats';
    case 'accountant':
      return 'receiptsApproval';
    case 'cs_manager':
      return 'csManagerDashboard';
    case 'cs':
      return 'csWorkspace';
    case 'ops':
      return 'masterShipments';
    case 'couponer':
      return 'couponerWorkspace';
    case 'splitter':
      return 'splitterWorkspace';
    case 'uploader':
      return 'uploaderWorkspace';
    case 'marketer':
      return 'marketerWorkspace';
  }
}

export function portalForScreen(screen: RolePortalScreenKey): PortalKey {
  switch (screen) {
    case 'adminStats':
    case 'users':
    case 'currencyRates':
    case 'systemLimits':
    case 'notificationSettings':
    case 'phoneVerification':
    case 'orderProfitability':
    case 'catalogApproval':
    case 'driverFeesSettings':
    case 'v3ops':
      return 'admin';
    case 'receiptsApproval':
    case 'cashSettlements':
    case 'customerDebts':
    case 'bankRefunds':
    case 'accountingExpenses':
      return 'accountant';
    case 'csManagerDashboard':
      return 'cs_manager';
    case 'csWorkspace':
    case 'myWarnings':
    case 'supportRequests':
    case 'historicalOrders':
      return 'cs';
    case 'staffGuides':
    case 'orderJourney':
      return 'cs';
    case 'masterShipments':
    case 'sortingAssignment':
    case 'collectorPortal':
    case 'deliveryTasksTabs':
    case 'dispatchControl':
    case 'sortingGamification':
    case 'shippingEnrichment':
      return 'ops';
    case 'adminAlerts':
      return 'cs';
    case 'couponerWorkspace':
      return 'couponer';
    case 'splitterWorkspace':
      return 'splitter';
    case 'uploaderWorkspace':
      return 'uploader';
    case 'marketerWorkspace':
      return 'marketer';
  }
}

export function canAccessScreen(
  profile: VerifiedStaffProfile | null,
  screen: RolePortalScreenKey,
): boolean {
  if (!profile || !profile.isActive) return false;
  if (profile.isAdmin) return true;
  if (screen === 'orderProfitability' || screen === 'catalogApproval' || screen === 'driverFeesSettings' || screen === 'v3ops') {
    return false;
  }
  if (screen === 'staffGuides') {
    return profile.allowedPortals.length > 0;
  }
  if (screen === 'myWarnings' || screen === 'orderJourney') {
    return profile.isCs || profile.isCsManager;
  }
  if (screen === 'shippingEnrichment') {
    const allowed = ['dispatch_manager', 'shipping', 'gov_shipping', 'collector', 'consolidator', 'cs_manager', 'cs', 'support', 'admin', 'manager', 'owner'];
    return allowed.includes(profile.role) || profile.roles.some((r) => allowed.includes(r));
  }
  if (screen === 'sortingGamification') {
    const allowed = ['sorter', 'collector', 'consolidator', 'shipping', 'dispatch_manager', 'admin', 'manager', 'owner'];
    return allowed.includes(profile.role) || profile.roles.some((r) => allowed.includes(r));
  }
  if (screen === 'adminAlerts') {
    const allowed = ['admin', 'owner', 'manager', 'cs_manager', 'cs', 'support'];
    return allowed.includes(profile.role) || profile.roles.some((r) => allowed.includes(r));
  }
  const hasAny = (allowed: string[]) =>
    allowed.includes(profile.role) || profile.roles.some((r) => allowed.includes(r));
  if (screen === 'masterShipments' || screen === 'sortingAssignment' || screen === 'dispatchControl') {
    return hasAny(['dispatch_manager', 'shipping', 'gov_shipping', 'admin', 'manager', 'owner']);
  }
  if (screen === 'collectorPortal') {
    return hasAny(['dispatch_manager', 'shipping', 'collector', 'consolidator', 'admin', 'manager', 'owner']);
  }
  if (screen === 'deliveryTasksTabs') {
    return hasAny(['dispatch_manager', 'shipping', 'gov_shipping', 'courier', 'driver', 'admin', 'manager', 'owner']);
  }
  if (screen === 'phoneVerification' || screen === 'historicalOrders') {
    return profile.isCs;
  }
  const p = portalForScreen(screen);
  return profile.allowedPortals.includes(p);
}

const ORDERED_FALLBACK_SCREENS: RolePortalScreenKey[] = [
  'adminStats',
  'receiptsApproval',
  'csManagerDashboard',
  'csWorkspace',
  'masterShipments',
  'collectorPortal',
  'sortingGamification',
  'deliveryTasksTabs',
  'couponerWorkspace',
  'splitterWorkspace',
  'uploaderWorkspace',
  'marketerWorkspace',
  'staffGuides',
];

export function firstAccessibleScreen(profile: VerifiedStaffProfile): RolePortalScreenKey {
  const firstPortal = profile.allowedPortals[0];
  if (firstPortal) {
    const def = defaultScreenForPortal(firstPortal);
    if (canAccessScreen(profile, def)) return def;
  }
  for (const s of ORDERED_FALLBACK_SCREENS) {
    if (canAccessScreen(profile, s)) return s;
  }
  return 'staffGuides';
}

export async function resolveAuthWorkerUrl(db: Firestore): Promise<string> {
  try {
    const snap = await getDoc(doc(db, 'app_config', 'auth_bridge'));
    const url = String(snap.data()?.authWorkerUrl ?? '').trim();
    if (url) return url.replace(/\/+$/, '');
  } catch {
    // Fallback to default deployed worker URL
  }
  return DEFAULT_AUTH_WORKER_URL;
}

export async function writeSecurityLog(
  db: Firestore,
  event: {
    type: string;
    actorUid: string;
    uid?: string;
    status?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await addDoc(collection(db, 'security_logs'), {
      type: event.type,
      actorUid: event.actorUid,
      ...(event.uid ? { uid: event.uid } : {}),
      status: event.status ?? 'success',
      ...(event.details ?? {}),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Do not block business operations if log write is rejected by older rules
  }
}

export function isSafeProofImageUrl(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
  if (/^https?:\/\/.+/i.test(s)) return true;
  return false;
}

export function formatDateKeyUtc(d = new Date()): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTimestampAr(val: unknown): string {
  if (!val) return '—';
  let date: Date | null = null;
  if (val instanceof Date) {
    date = val;
  } else if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      date = (val as { toDate: () => Date }).toDate();
    } catch {
      date = null;
    }
  } else if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return '—';
  try {
    return date.toLocaleString('ar-YE', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toISOString();
  }
}

export function phoneSearchCandidates(raw: string): string[] {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return [];
  const set = new Set<string>([digits]);
  let core = digits;
  if (core.startsWith('00967')) core = core.slice(5);
  else if (core.startsWith('967') && core.length >= 12) core = core.slice(3);
  else if (core.startsWith('0') && core.length >= 10) core = core.slice(1);
  if (core.length >= 9) {
    set.add(core);
    set.add(`967${core}`);
    set.add(`0${core}`);
  }
  return Array.from(set);
}

export function formatNumber(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals === 0 ? 0 : 0,
    maximumFractionDigits: decimals,
  });
}

export const SECURITY_EVENT_LABELS: Record<string, string> = {
  admin_create_temp_pin: 'إصدار PIN مؤقت',
  update_currency_rates: 'تعديل أسعار الصرف',
  wallet_checkout: 'دفع من المحفظة',
  admin_toggle_user_active: 'تغيير حالة حساب',
  admin_toggle_vip_delegate: 'تحديث مندوب VIP',
  admin_manual_phone_verify: 'توثيق هاتف يدوياً',
  receipt_approved: 'اعتماد إيصال سداد',
  receipt_rejected: 'رفض إيصال سداد',
  cash_settlement_settled: 'تأكيد تسوية نقدية',
  login_failed: 'محاولة دخول فاشلة',
  pin_reset: 'إعادة تعيين PIN',
  order_cancelled: 'إلغاء طلب',
  wallet_refund_completed: 'استرداد للمحفظة',
  bank_payout_submitted: 'إرسال بيانات حساب بنكي للاسترداد',
  bank_refund_ready: 'اعتماد استرداد بنكي للتحويل',
  bank_refund_completed: 'إتمام تحويل استرداد بنكي',
  bank_refund_rejected: 'رفض استرداد بنكي',
  staff_created: 'إنشاء حساب موظف جديد',
  staff_suspended: 'إيقاف مؤقت لموظف',
  staff_reactivated: 'إعادة تفعيل موظف',
  ticket_reassigned: 'إعادة إسناد تذكرة',
  ticket_unassigned: 'فك إسناد تذكرة',
  staff_warning_issued: 'إصدار إنذار إداري لموظف',
  staff_directive_sent: 'إرسال تعميم إداري',
  order_soft_deleted: 'حذف ناعم لطلب (إلغاء)',
  order_correction_assigned: 'إسناد مهمة تصحيح طلب',
  order_correction_unassigned: 'إلغاء إسناد تصحيح طلب',
  order_items_edited: 'تعديل أصناف طلب وإعادة تسعيره',
  financial_locked: 'قفل السجل المالي لطلب',
  financial_unlocked: 'فك قفل السجل المالي لطلب',
  accounting_expense_created: 'إضافة مصروف محاسبي',
  accounting_expense_updated: 'تعديل مصروف محاسبي',
  bike_ownership_updated: 'تحديث ملكية دراجة المندوب',
  bike_plate_updated: 'تحديث رقم لوحة دراجة المندوب',
  coupon_updated: 'تحديث كوبون افتراضي',
  account_coupon_updated: 'تحديث كوبون حساب شي إن',
  batch_claimed: 'استلام دفعة شراء من المقسّم',
  batch_ready_for_upload: 'تحويل دفعة شراء إلى جاهز للرفع',
  batch_ordered: 'رفع دفعة شراء وإدخال GSH',
  catalog_approved: 'اعتماد منتج في الكتالوج وتحديد الهامش',
  marketer_commission_claimed: 'تحويل أرباح مسوّق للمحفظة بعد 24 ساعة',
  waybill_approved: 'اعتماد بوليصة مكتب شحن وخصمها من الأرباح',
  waybill_rejected: 'رفض بوليصة مكتب شحن',
  free_delivery_override: 'منح توصيل مجاني استثنائي',
  nps_auto_complaint: 'شكوى تلقائية من تقييم NPS منخفض',
  dispatch_assigned: 'إسناد طلب لمندوب عبر التوزيع العادل',
  zone_updated: 'إنشاء/تحديث خط أو مربع سكني',
  gov_schedule_created: 'جدولة رحلة محافظات / مكتب شحن',
  red_flag_acknowledged: 'تأكيد الاطلاع على تنبيه أحمر',
  red_flag_resolved: 'حل تنبيه أحمر',
  end_of_shift_report: 'تقرير نهاية الوردية',
};

export const CANCELLATION_CHANNEL_LABELS: Record<string, string> = {
  customer: 'إلغاء ذاتي من العميل',
  admin: 'إلغاء من الإدارة',
  cs_manager: 'ملغي من إدارة خدمة العملاء',
};

export const CORRECTION_STATUS_LABELS: Record<string, string> = {
  none: 'لا يوجد',
  assigned: 'مُسند لموظف',
  in_progress: 'قيد المراجعة والتصحيح',
  submitted: 'تم إرسال المقترح للمشرف',
  customer_declined: 'رفض العميل التعديل',
  completed: 'مكتمل',
};

export const WARNING_SEVERITY_LABELS: Record<string, string> = {
  notice: 'تنبيه',
  warning: 'إنذار',
  final_warning: 'إنذار نهائي',
};

export const WARNING_STATUS_LABELS: Record<string, string> = {
  active: 'نشط',
  acknowledged: 'مُقرَّر به',
  appealed: 'مُعترض عليه',
  revoked_by_admin: 'مُلغى من الإدارة',
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  pending: 'بانتظار الاستلام',
  open: 'مفتوحة',
  pending_review: 'بانتظار المراجعة',
  in_review: 'قيد المراجعة',
  in_progress: 'قيد المتابعة',
  priced_waiting_customer: 'بانتظار تأكيد العميل',
  resolved: 'تم الحل',
  closed: 'مغلقة',
  cancelled: 'ملغية',
  confirmed: 'مؤكدة',
};

export const SUPPORT_CATEGORY_LABELS: Record<string, string> = {
  general: 'استفسار عام',
  order: 'متابعة طلب',
  payment: 'دفع أو إيصال',
  shipping: 'شحن وتوصيل',
  refund: 'استرداد أو إلغاء',
  technical: 'مشكلة تقنية',
};

export const ROLE_LABELS_AR: Record<string, string> = {
  admin: 'مدير النظام',
  manager: 'مدير',
  owner: 'مالك',
  cs_manager: 'مشرف خدمة العملاء',
  cs: 'خدمة العملاء',
  support: 'الدعم الفني',
  accountant: 'محاسب',
  accounting: 'المحاسبة',
  dispatch_manager: 'مدير الشحن',
  shipping: 'الشحن',
  collector: 'المجمّع',
  couponer: 'موظف الكوبونات',
  splitter: 'المقسّم',
  divider: 'المقسّم',
  uploader: 'رافع الطلبات',
  marketer: 'المسوّق ومدير الكتالوج',
  gov_shipping: 'مسؤول شحن المحافظات',
  consolidator: 'المجمّع',
  sorter: 'المفرز',
  courier: 'مندوب التوصيل',
  driver: 'مندوب توصيل',
  customer: 'عميل',
};
