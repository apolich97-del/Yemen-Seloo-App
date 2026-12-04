export interface V3OrderFinancialInput {
  orderId: string;
  netSheinCostSar: number;
  shippingCostSar: number;
  exchangeRateAtOrder: number;
  exchangeRateAtPurchase: number;
  codRevenueYer: number;
  driverCommissionYer: number;
  isFinancialLocked?: boolean;
}

export interface V3OrderFinancialSummary extends V3OrderFinancialInput {
  fxVarianceYer: number;
  netProfitYer: number;
  isFinancialLocked: boolean;
}

export function calculateOrderFinancials(
  input: V3OrderFinancialInput,
): V3OrderFinancialSummary {
  const netSheinCostSar = Number(input.netSheinCostSar.toFixed(2));
  const shippingCostSar = Number(input.shippingCostSar.toFixed(2));
  const fxVarianceYer = Number(
    (
      netSheinCostSar *
      (input.exchangeRateAtPurchase - input.exchangeRateAtOrder)
    ).toFixed(2),
  );
  const baseCostYer =
    (netSheinCostSar + shippingCostSar) * input.exchangeRateAtOrder;
  const netProfitYer = Number(
    (
      input.codRevenueYer -
      baseCostYer -
      input.driverCommissionYer -
      fxVarianceYer
    ).toFixed(2),
  );

  return {
    orderId: input.orderId.trim(),
    netSheinCostSar,
    shippingCostSar,
    exchangeRateAtOrder: input.exchangeRateAtOrder,
    exchangeRateAtPurchase: input.exchangeRateAtPurchase,
    fxVarianceYer,
    codRevenueYer: input.codRevenueYer,
    driverCommissionYer: input.driverCommissionYer,
    netProfitYer,
    isFinancialLocked: Boolean(input.isFinancialLocked),
  };
}
