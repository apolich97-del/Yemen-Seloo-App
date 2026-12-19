import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getSparkFirebase } from '../features/v3/firebaseSparkClient';

export const DEFAULT_MONTHLY_AUTO_WHATSAPP_LIMIT = 1000;

export interface NotificationSettings {
  auto_reset_pin_enabled: boolean;
  auto_order_status_enabled: boolean;
  auto_staff_alerts_enabled: boolean;
  monthlyAutoWhatsappCount: number;
  monthlyAutoWhatsappLimit: number;
  currentMonth: string; // YYYY-MM
}

export function currentMonthKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function defaultNotificationSettings(now = new Date()): NotificationSettings {
  return {
    auto_reset_pin_enabled: false,
    auto_order_status_enabled: false,
    auto_staff_alerts_enabled: false,
    monthlyAutoWhatsappCount: 0,
    monthlyAutoWhatsappLimit: DEFAULT_MONTHLY_AUTO_WHATSAPP_LIMIT,
    currentMonth: currentMonthKey(now),
  };
}

export function normalizeNotificationSettings(
  raw: Record<string, unknown> | null | undefined,
  now = new Date()
): NotificationSettings {
  const base = defaultNotificationSettings(now);
  if (!raw) return base;
  const thisMonth = currentMonthKey(now);
  const storedMonth = String(raw.currentMonth || '').trim();
  const rolledOver = storedMonth !== thisMonth;
  const rawCount = Number(raw.monthlyAutoWhatsappCount ?? 0);
  const rawLimit = Number(raw.monthlyAutoWhatsappLimit ?? DEFAULT_MONTHLY_AUTO_WHATSAPP_LIMIT);
  return {
    auto_reset_pin_enabled: raw.auto_reset_pin_enabled === true,
    auto_order_status_enabled: raw.auto_order_status_enabled === true,
    auto_staff_alerts_enabled: raw.auto_staff_alerts_enabled === true,
    monthlyAutoWhatsappCount:
      rolledOver || !Number.isFinite(rawCount) || rawCount < 0 ? 0 : Math.floor(rawCount),
    monthlyAutoWhatsappLimit:
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.floor(rawLimit)
        : DEFAULT_MONTHLY_AUTO_WHATSAPP_LIMIT,
    currentMonth: thisMonth,
  };
}

export function canSendAutoWhatsapp(
  settings: NotificationSettings,
  key: 'auto_reset_pin_enabled' | 'auto_order_status_enabled' | 'auto_staff_alerts_enabled'
): { allowed: boolean; reason: '' | 'disabled' | 'quota_exceeded' } {
  if (!settings[key]) return { allowed: false, reason: 'disabled' };
  if (settings.monthlyAutoWhatsappCount >= settings.monthlyAutoWhatsappLimit) {
    return { allowed: false, reason: 'quota_exceeded' };
  }
  return { allowed: true, reason: '' };
}

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  const spark = getSparkFirebase();
  if (!spark) return defaultNotificationSettings();
  try {
    const snap = await getDoc(doc(spark.db, 'system_settings', 'notifications'));
    return normalizeNotificationSettings(snap.data() as Record<string, unknown> | undefined);
  } catch {
    return defaultNotificationSettings();
  }
}

export async function saveNotificationSettings(next: NotificationSettings): Promise<void> {
  const spark = getSparkFirebase();
  if (!spark) throw new Error('Firebase غير مهيّأ.');
  const normalized = normalizeNotificationSettings(next as unknown as Record<string, unknown>);
  await setDoc(
    doc(spark.db, 'system_settings', 'notifications'),
    {
      ...normalized,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}
