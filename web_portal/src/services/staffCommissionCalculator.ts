/**
 * IMP-ORDER-V14.9.4E: حاسبة عمولة موظفي الفرز المبسّطة فقط (4 ر.س/قطعة).
 * - المندوب يتقاضى حق التوصيل باليمني فقط وفق إعدادات 4D.1a (`app_config/driver_settings`):
 *   `baseDeliveryFeeLocal: 1000`, `freeOwnBikeLocal: 1000`, `freeCompanyBikeLocal: 0`, مكتب الشحن `0`.
 * - حقل تأجيل التوصيل المعتمد هو `deliveryDeferred` (وليس `isDeferred`).
 * - لا يوجد بونص (>10) ولا Voice Notes.
 */
export const SAR_PER_PIECE = 4;

export function calculateStaffCommissionSar(piecesCount: number): number {
  if (!Number.isFinite(piecesCount) || piecesCount <= 0) return 0;
  return Math.floor(piecesCount) * SAR_PER_PIECE;
}

export function calculateSortingPoints(piecesCount: number): number {
  if (!Number.isFinite(piecesCount) || piecesCount <= 0) return 0;
  return Math.floor(piecesCount) * 10;
}

export function determineSortingBadge(
  piecesCount: number,
): 'gold' | 'silver' | 'bronze' | 'none' {
  const pieces = Math.max(0, Math.floor(Number(piecesCount) || 0));
  if (pieces >= 100) return 'gold';
  if (pieces >= 50) return 'silver';
  if (pieces >= 20) return 'bronze';
  return 'none';
}
