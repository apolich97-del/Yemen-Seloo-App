export interface UnifiedShipmentSyncInput {
  sheinShipmentId: string;
  buyingBatchId: string;
  batchData?: Record<string, unknown> | null;
  gshNumber: string;
  sheinOrderNo: string;
  uploadAccountCode: string;
  orderedQty: number;
  invoiceImageUrl?: string;
  uploadedByUid: string;
  uploadedAt?: unknown;
}

export interface UnifiedShipmentPayload {
  sheinShipmentId: string;
  buyingBatchId: string;
  batchId: string;
  gshNumber: string;
  sheinOrderNo: string;
  sheinOrderRefs: string[];
  orderIds: string[];
  items: unknown[];
  totalOrderedQty: number;
  totalQty: number;
  totalScannedQty: number;
  status: string;
  milestone: string;
  uploadAccountCode: string;
  accountAlias: string;
  invoiceImageUrl: string;
  uploadedByUid: string;
  uploadedAt?: unknown;
}

function uniqueNonEmptyStrings(values: unknown[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    const s = String(v ?? "").trim();
    if (s) out.add(s);
  }
  return Array.from(out);
}

export function buildUnifiedShipmentPayload(
  input: UnifiedShipmentSyncInput,
): UnifiedShipmentPayload {
  const batch = input.batchData ?? {};
  const cleanGsh = input.gshNumber.trim().toUpperCase();
  const cleanSheinNo = input.sheinOrderNo.trim();
  const batchId = String(batch.batchId ?? input.buyingBatchId).trim() || input.buyingBatchId;

  const existingRefs: unknown[] = [
    ...(Array.isArray(batch.sheinOrderRefs) ? batch.sheinOrderRefs : []),
    ...(Array.isArray(batch.gshNumbers) ? batch.gshNumbers : []),
    cleanGsh,
    cleanSheinNo,
  ];

  const existingOrders: unknown[] = [
    ...(Array.isArray(batch.orderIds) ? batch.orderIds : []),
    batch.orderId ?? "",
  ];

  const items = Array.isArray(batch.items)
    ? batch.items
    : batch.items && typeof batch.items === "object"
      ? Object.values(batch.items as Record<string, unknown>)
      : [];

  const qty = Math.max(0, Math.floor(Number(input.orderedQty) || Number(batch.totalQty) || 0));
  const accountCode = input.uploadAccountCode.trim() || String(batch.accountAlias ?? "").trim();

  return {
    sheinShipmentId: input.sheinShipmentId,
    buyingBatchId: input.buyingBatchId,
    batchId,
    gshNumber: cleanGsh,
    sheinOrderNo: cleanSheinNo,
    sheinOrderRefs: uniqueNonEmptyStrings(existingRefs),
    orderIds: uniqueNonEmptyStrings(existingOrders),
    items,
    totalOrderedQty: qty,
    totalQty: qty,
    totalScannedQty: 0,
    status: "ordered",
    milestone: "purchased_from_shein",
    uploadAccountCode: accountCode,
    accountAlias: String(batch.accountAlias ?? accountCode).trim(),
    invoiceImageUrl: String(input.invoiceImageUrl ?? "").trim(),
    uploadedByUid: input.uploadedByUid,
    ...(input.uploadedAt !== undefined ? { uploadedAt: input.uploadedAt } : {}),
  };
}
