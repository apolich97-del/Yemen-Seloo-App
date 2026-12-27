export interface DriverFeesSettings {
  paidDeliveryStandardFee: number;
  paidDeliveryExtendedFee: number;
  freeDeliveryOwnBikeFee: number;
  freeDeliveryCompanyBikeFee: number;
}

export const DEFAULT_DRIVER_FEES_SETTINGS: DriverFeesSettings = {
  paidDeliveryStandardFee: 1000,
  paidDeliveryExtendedFee: 1500,
  freeDeliveryOwnBikeFee: 1000,
  freeDeliveryCompanyBikeFee: 500,
};

export const SAR_PER_PIECE = 4;

/**
 * 4E Simplified Commission: 4 SAR per piece only (no >10 orders bonus).
 */
export function calculateStaffCommissionSar(piecesCount: number): number {
  if (!Number.isFinite(piecesCount) || piecesCount <= 0) return 0;
  return Math.floor(piecesCount) * SAR_PER_PIECE;
}

export interface DriverFeeInput {
  isFreeDelivery: boolean;
  bikeOwnership: 'own' | 'company' | string;
  isExtendedZone?: boolean;
  isDeferred?: boolean;
  lostFreeDelivery?: boolean;
  settings?: Partial<DriverFeesSettings>;
}

export interface DriverFeeResult {
  feeLocal: number;
  isDeferred: boolean;
  lostFreeDelivery: boolean;
}

/**
 * 4D.1 Driver Fee Calculator.
 */
export function calculateDriverFee(input: DriverFeeInput): DriverFeeResult {
  const settings: DriverFeesSettings = {
    ...DEFAULT_DRIVER_FEES_SETTINGS,
    ...(input.settings || {}),
  };

  if (input.isDeferred) {
    return {
      feeLocal: 0,
      isDeferred: true,
      lostFreeDelivery: Boolean(input.lostFreeDelivery),
    };
  }

  if (!input.isFreeDelivery || input.lostFreeDelivery) {
    return {
      feeLocal: input.isExtendedZone
          ? settings.paidDeliveryExtendedFee
          : settings.paidDeliveryStandardFee,
      isDeferred: false,
      lostFreeDelivery: Boolean(input.lostFreeDelivery),
    };
  }

  const normalizedBike = String(input.bikeOwnership || '').trim().toLowerCase();
  const feeLocal =
    normalizedBike === 'own'
      ? settings.freeDeliveryOwnBikeFee
      : settings.freeDeliveryCompanyBikeFee;

  return {
    feeLocal,
    isDeferred: false,
    lostFreeDelivery: false,
  };
}
