/**
 * Core logic for 4E (End-of-Shift Report + Sorting Gamification)
 * and 4F (Red Flags Early Alerts — alert only, never auto-freeze).
 * Designed for Firebase Spark plan (bounded queries, limit <= 50, deterministic dedupe).
 */

export const DEFAULT_RED_FLAG_THRESHOLDS = {
  sortingDelayHours: 24,
  driverCustodySar: 5000,
  customerOrderDelayDays: 3,
};

export const RED_FLAG_QUERY_LIMIT = 50;

export function formatUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

/**
 * Builds deterministic admin_alerts document ID to prevent hourly duplicate alerts.
 */
export function buildRedFlagAlertId(type, entityId, dateKey) {
  const safeType = String(type || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeEntity = String(entityId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '');
  return `redflag_${safeType}_${safeEntity}_${dateKey}`;
}

/**
 * Evaluates Red Flags (4F) — ALERT ONLY, never sets freeze/suspend flags.
 *
 * @param {object} params
 * @param {Array<{ id: string, orderNo?: string, hoursWaiting: number }>} [params.sortingDelays]
 * @param {Array<{ id: string, driverName?: string, custodySar: number }>} [params.driverCustodies]
 * @param {Array<{ id: string, orderNo?: string, daysDelayed: number }>} [params.customerDelays]
 * @param {object} [params.thresholds]
 * @param {Date} [params.now]
 */
export function evaluateRedFlags({
  sortingDelays = [],
  driverCustodies = [],
  customerDelays = [],
  thresholds = DEFAULT_RED_FLAG_THRESHOLDS,
  now = new Date(),
}) {
  const dateKey = formatUtcDateKey(now);
  const alerts = [];

  const sortingLimitHours = Number(thresholds?.sortingDelayHours ?? 24);
  for (const item of sortingDelays.slice(0, RED_FLAG_QUERY_LIMIT)) {
    if (Number(item.hoursWaiting) > sortingLimitHours) {
      alerts.push({
        alertId: buildRedFlagAlertId('sorting_delay', item.id, dateKey),
        type: 'sorting_delay',
        entityId: String(item.id),
        severity: 'high',
        autoFreeze: false,
        title: 'تنبيه أحمر: تأخر فرز',
        message: `الطلب #${item.orderNo || item.id} متأخر في الفرز منذ ${item.hoursWaiting} ساعة (الحد ${sortingLimitHours} ساعة).`,
        targetRoles: ['admin', 'cs', 'cs_manager'],
      });
    }
  }

  const custodyLimitSar = Number(thresholds?.driverCustodySar ?? 5000);
  for (const driver of driverCustodies.slice(0, RED_FLAG_QUERY_LIMIT)) {
    if (Number(driver.custodySar) > custodyLimitSar) {
      alerts.push({
        alertId: buildRedFlagAlertId('driver_custody', driver.id, dateKey),
        type: 'driver_custody',
        entityId: String(driver.id),
        severity: 'high',
        autoFreeze: false,
        title: 'تنبيه أحمر: تجاوز عهدة مندوب',
        message: `عهدة المندوب ${driver.driverName || driver.id} بلغت ${driver.custodySar} ر.س (الحد ${custodyLimitSar} ر.س).`,
        targetRoles: ['admin', 'cs', 'cs_manager'],
      });
    }
  }

  const orderDelayLimitDays = Number(thresholds?.customerOrderDelayDays ?? 3);
  for (const order of customerDelays.slice(0, RED_FLAG_QUERY_LIMIT)) {
    if (Number(order.daysDelayed) > orderDelayLimitDays) {
      alerts.push({
        alertId: buildRedFlagAlertId('customer_delay', order.id, dateKey),
        type: 'customer_delay',
        entityId: String(order.id),
        severity: 'high',
        autoFreeze: false,
        title: 'تنبيه أحمر: تأخر طلب عميل',
        message: `الطلب #${order.orderNo || order.id} متأخر منذ ${order.daysDelayed} أيام (الحد ${orderDelayLimitDays} أيام).`,
        targetRoles: ['admin', 'cs', 'cs_manager'],
      });
    }
  }

  return alerts;
}

/**
 * Builds End-of-Shift (4E) Arabic summary report and notification payload.
 */
export function buildEndOfShiftReport({
  dateKey,
  sortedPieces = 0,
  resolvedTickets = 0,
  deliveredOrders = 0,
}) {
  const dedupeDocId = `end_of_shift_${dateKey}`;
  const title = `تقرير نهاية الوردية (${dateKey})`;
  const body =
    `ملخص اليوم:\n` +
    `• إجمالي القطع المفروزة: ${sortedPieces} قطعة\n` +
    `• التذاكر المحلولة: ${resolvedTickets} تذكرة\n` +
    `• الطلبات المسلّمة: ${deliveredOrders} طلب`;

  return {
    dedupeDocId,
    title,
    body,
    targetRoles: ['admin', 'cs_manager', 'dispatch_manager'],
    stats: {
      dateKey,
      sortedPieces,
      resolvedTickets,
      deliveredOrders,
    },
  };
}

/**
 * 4E Gamification: calculates daily sorting points (10 pts per piece).
 */
export function calculateSortingPoints(piecesCount) {
  const pieces = Math.max(0, Math.floor(Number(piecesCount) || 0));
  return pieces * 10;
}

/**
 * 4E Gamification: determines daily sorting badge.
 */
export function determineSortingBadge(piecesCount) {
  const pieces = Math.max(0, Math.floor(Number(piecesCount) || 0));
  if (pieces >= 100) return 'gold';
  if (pieces >= 50) return 'silver';
  if (pieces >= 20) return 'bronze';
  return 'none';
}

/**
 * 4E Gamification: builds sorted leaderboard from daily_sorting_stats entries.
 */
export function buildSortingLeaderboard(entries = []) {
  return [...entries]
    .map((e) => {
      const pieces = Math.max(0, Math.floor(Number(e.piecesCount) || 0));
      return {
        staffId: String(e.staffId || ''),
        staffName: String(e.staffName || ''),
        piecesCount: pieces,
        points: calculateSortingPoints(pieces),
        badge: determineSortingBadge(pieces),
      };
    })
    .sort((a, b) => b.piecesCount - a.piecesCount);
}
