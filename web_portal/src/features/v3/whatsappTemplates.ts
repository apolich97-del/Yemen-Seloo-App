export function buildCustomerTrackingMessage(params: {
  customerName: string;
  orderId: string;
  trackingUrl: string;
  hasCustomItems?: boolean;
}): string {
  const customNote = params.hasCustomItems
    ? '\nملاحظة: طلبك يحتوي على قطعة تفصيل خاص قد تصل بشحنة لاحقة.'
    : '';
  return `أهلاً ${params.customerName}،\nتم تحديث حالة طلبك رقم (${params.orderId}) لدى يمن سيلو.${customNote}\nيمكنك متابعة طلبك والتحقق من القطع عبر الرابط:\n${params.trackingUrl}`;
}

export function buildPriceOrStockAlertMessage(params: {
  customerName: string;
  itemTitle: string;
  isOutOfStock: boolean;
  priceDifferenceYer?: number;
}): string {
  if (params.isOutOfStock) {
    return `مرحباً ${params.customerName}،\nنود إشعارك بأن القطعة (${params.itemTitle}) قد نفدت من شي إن لحظة الشراء.\nهل ترغب باستبدالها بقطعة أخرى أم خصم قيمتها من الفاتورة؟`;
  }
  return `مرحباً ${params.customerName}،\nارتفع سعر القطعة (${params.itemTitle}) في سلة شي إن بمقدار ${params.priceDifferenceYer ?? 0} ريال يمني عن وقت التسعير.\nهل نعتمد الشراء بالسعر الجديد أم نلغي هذه القطعة؟`;
}

export function buildMasterShipmentTemplate(params: {
  masterTrackingNumber: string;
  gshNumbers: string[];
  orderIds: string[];
  totalPieces: number;
}): string {
  return `حزمة شحن مشتركة\nرقم التتبع الموحد: ${params.masterTrackingNumber}\nأرقام GSH: ${params.gshNumbers.join(' , ')}\nالطلبات المرتبطة: ${params.orderIds.join(' , ')}\nإجمالي القطع: ${params.totalPieces}`;
}

export function buildWhatsappChatUrl(
  phoneInternational: string,
  message: string,
): string {
  const cleanPhone = phoneInternational.replace(/[^\d]/g, '');
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
