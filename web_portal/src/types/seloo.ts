export type AppCurrency = 'sar' | 'usd' | 'north' | 'south';
export type AppLanguage = 'ar' | 'en';

export type OrderStatus =
  | 'unpaid'
  | 'verifying'
  | 'processing'
  | 'shipped'
  | 'outForDelivery'
  | 'delivered'
  | 'cancelled';

export type PaymentPlan = 'full' | 'half_deferred';

export type UserRole =
  | 'customer'
  | 'manager'
  | 'marketer'
  | 'accounting'
  | 'shipping'
  | 'support'
  | 'courier';

export interface CartItem {
  lineId: string;
  goodsId: string;
  title: string;
  imageUrl: string;
  sourceUrl: string;
  sourcePrice: number; // SAR unit price
  sourceCurrency: string;
  quantity: number;
  color: string;
  size: string;
  options: Record<string, string>;
  sourceStore: string;
  sku: string;
  variantId: string;
  nonRefundable?: boolean;
  variantPrices?: Record<string, number>;
  originalPriceSar?: number;
  priceSource?: 'app_live' | 'web_estimated';
  isCouponEligible?: boolean;
  lastSyncedAt?: string;
  addedAt?: string;
}

export interface CartQuote {
  itemsSubtotalSar: number;
  serviceFeeSar: number;
  shippingSar: number;
  deliverySar: number;
  itemsSubtotalLocal: number;
  serviceFeeLocal: number;
  shippingLocal: number;
  discountLocal: number;
  deliveryLocal: number;
  grandTotalSar: number;
  grandTotalLocal: number;
  exchangeRate: number;
  linesCount: number;
  unitsCount: number;
}

export interface AppSettings {
  rateNorth: number;
  rateSouth: number;
  usdRateNorth: number;
  usdRateSouth: number;
  sarPerUsd: number;
  shippingFeeSar: number;
  deliveryFeeSar: number;
  deliveryFeeNorthLocal: number;
  deliveryFeeSouthLocal: number;
  deliveryFeeSarLocal: number;
  freeShippingThresholdSar: number;
  supportWhatsApp: string;
  supportPhone: string;
  companyNameAr: string;
  defaultShippingSenderName: string;
  codEnabled: boolean;
  serviceFeeSar: number;
  shippingPerPieceSar: number;
  deliveryMinDays: number;
  deliveryMaxDays: number;
  deferredEnabled: boolean;
  deferredThresholdSar: number;
  deferredUpfrontPercent: number;
}

export interface Coupon {
  code: string;
  type: 'percent' | 'fixedSar';
  value: number;
  minOrderSar: number;
  active: boolean;
  expiresAt?: string | null;
  maxDiscountSar?: number;
  maxUses?: number;
  usedCount?: number;
  maxUsesPerUser?: number;
  maxItems?: number;
  maxQtyPerSku?: number;
  priority?: number;
  excludeDiscountedItems?: boolean;
  excludedKeywords?: string[];
  includedCategories?: string[];
  preferredAccountTag?: string;
}

export interface PriceEstimate {
  subtotalSar: number;
  shippingFeeSar: number;
  serviceFeeSar: number;
  deliveryFeeSar: number;
  deliveryLocal: number;
  discountSar: number;
  totalSar: number;
  totalLocal: number;
  currency: AppCurrency;
  rate: number;
  couponCode: string;
  couponError?: string | null;
  eligibleSubtotalSar?: number;
  excludedItemsCount?: number;
  itemDiscounts?: Record<string, number>;
}

export interface Address {
  id: string;
  label: string;
  city: string;
  district: string;
  line: string;
  phone: string;
  receiverName: string;
  isDefault?: boolean;
}

export interface OrderItem {
  goodsId: string;
  sku: string;
  title: string;
  imageUrl: string;
  size: string;
  color: string;
  qty: number;
  unitPriceSar: number;
  productUrl: string;
  nonRefundable?: boolean;
  isFlashOrExcluded?: boolean;
  variantKey?: string;
  isReplacement?: boolean;
  replacedGoodsId?: string;
}

export interface TransferVerificationResult {
  amountOk: boolean;
  refOk: boolean;
  dateOk: boolean;
  senderOk: boolean;
  extractedAmount: string;
  extractedRefNo: string;
  extractedDate: string;
  extractedSender: string;
  summaryAr: string;
  confidence: string;
  checkedAt: string;
}

export interface PaymentInfo {
  accountId: string;
  accountNumber: string;
  senderName: string;
  refNo: string;
  note: string;
  proofUrl: string;
  amount: number;
  submittedAt?: string;
  termsAcceptedAt?: string;
  verification?: TransferVerificationResult | null;
}

export interface OrderReceipt {
  id: string;
  receiptNo: string;
  orderId: string;
  orderNo: string;
  amountLocal: number;
  amountSar: number;
  refNo: string;
  senderName: string;
  note: string;
  proofUrl: string;
  status: 'pending' | 'approved' | 'rejected';
  source: 'customer' | 'admin';
  verification?: TransferVerificationResult | null;
  remainingAfterLocal: number;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectReason?: string;
}

export type CustomerNotificationType =
  | 'receipt'
  | 'shipping'
  | 'replacement'
  | 'alert'
  | 'order'
  | 'price_drop'
  | 'marketer_discount';

export interface CustomerNotification {
  id: string;
  type?: CustomerNotificationType;
  orderId: string;
  orderNo: string;
  receiptNo: string;
  titleAr: string;
  messageAr: string;
  amountPaidLocal: number;
  remainingAfterLocal: number;
  currency: AppCurrency;
  proofUrl: string;
  note: string;
  createdAt: string;
  read: boolean;
}

export interface TimelineEvent {
  status: OrderStatus;
  at: string;
  note: string;
  byName?: string;
}

export interface CommissionInfo {
  perPieceSar: number;
  totalPieces: number;
  totalSar: number;
  totalLocal: number;
  approved: boolean;
}

export interface ShippingWaybill {
  waybillNo: string;
  senderName: string;
  senderPhone: string;
  receiverName: string;
  receiverPhone: string;
  governorate: string;
  addressLine: string;
  transportCompany: string;
  voucherImageUrl: string;
  notes?: string;
  issuedAt: string;
  issuedBy: string;
}

export interface DeliveryWaybill {
  waybillNo: string;
  dispatchedAt: string;
  courierName: string;
  courierPhone?: string;
  receiverName: string;
  receiverPhone: string;
  city: string;
  addressLine: string;
  codCollectLocal: number;
  deliveredAt?: string;
  deliveredProofUrl?: string;
  recipientSignedName?: string;
  deliverySignatureUrl?: string;
  deliveryPin?: string;
  deliveryNote?: string;
  verifiedByName?: string;
  custodyStatus?: 'in_custody' | 'delivered' | 'settled';
  custodyPhotoUrl?: string;
  custodyAt?: string;
  dropOffType?: 'home_door' | 'grocery_baqala' | 'amana_trust' | 'office';
  dropOffPhotoUrl?: string;
  courierSettled?: boolean;
  settlementVoucherUrl?: string;
  settlementRefNo?: string;
  settledAt?: string;
  settledByName?: string;
  courierCommissionAmount?: number;
  courierCommissionRate?: number;
  netHandoverAmount?: number;
}

export type RefundReason = 'out_of_stock' | 'shipping_unavailable' | 'damaged' | 'other';

export type RefundStatus = 'pending_account' | 'ready_to_transfer' | 'completed' | 'cancelled';

export type RefundSettlementMethod = 'bank_transfer' | 'deduct_remaining';

export interface RefundedItemLine {
  goodsId: string;
  title: string;
  imageUrl: string;
  color: string;
  size: string;
  qty: number;
  unitPriceSar: number;
  lineLocal: number;
}

export interface OrderRefund {
  id: string;
  refundRefNo: string;
  orderId: string;
  orderNo: string;
  reason: RefundReason;
  reasonNote?: string;
  items: RefundedItemLine[];
  amountSar: number;
  amountLocal: number;
  currency: AppCurrency;
  settlementMethod: RefundSettlementMethod;
  bankOrWalletName: string;
  payoutAccountNumber: string;
  payoutAccountHolder: string;
  transferRefNo?: string;
  transferProofUrl?: string;
  status: RefundStatus;
  deductedFromRemainingLocal?: number;
  createdAt: string;
  createdBy: string;
  completedAt?: string;
  completedBy?: string;
}

export type DeliveryMethod = 'local' | 'governorate_office' | 'customer_driver';

export type TransportFeeCollection = 'undecided' | 'pay_office_cod' | 'add_to_order';

export interface ShippingDispatchDetails {
  method: DeliveryMethod;
  governorate?: string;
  transportCompany?: string;
  driverName?: string;
  driverPhone?: string;
  routeNote?: string;
  agreedTransportFeeLocal?: number;
  transportFeeCollection: TransportFeeCollection;
  feeConfirmedAt?: string;
  feeConfirmedBy?: string;
}

export type ReviewModerationStatus = 'pending' | 'approved' | 'rejected';

export interface OrderReview {
  id: string;
  orderId: string;
  orderNo: string;
  customerUid: string;
  customerName: string;
  governorate: string;
  rating: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  comment: string;
  deliveryPhotoUrl: string;
  status: ReviewModerationStatus;
  adminReply?: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface Order {
  id: string;
  orderNo: string;
  userId: string;
  currency: AppCurrency;
  exchangeRate: number;
  items: OrderItem[];
  deliveryMinDays: number;
  deliveryMaxDays: number;
  subtotalSar: number;
  shippingFeeSar: number;
  serviceFeeSar: number;
  deliveryFeeSar: number;
  deliveryLocal: number;
  discountSar: number;
  eligibleSubtotalSar?: number;
  itemDiscounts?: Record<string, number>;
  totalSar: number;
  totalLocal: number;
  couponCode: string;
  address: Address;
  status: OrderStatus;
  paymentPlan: PaymentPlan;
  upfrontDueSar: number;
  upfrontDueLocal: number;
  paidTotalSar: number;
  paidTotalLocal: number;
  remainingSar: number;
  remainingLocal: number;
  receipts: OrderReceipt[];
  refunds?: OrderRefund[];
  timeline: TimelineEvent[];
  payment?: PaymentInfo | null;
  commission?: CommissionInfo | null;
  trackingNo: string;
  courierName: string;
  proofImageUrl: string;
  shippingWaybill?: ShippingWaybill | null;
  deliveryWaybill?: DeliveryWaybill | null;
  createdAt: string;
  updatedAt: string;
  expediteRequestedAt?: string | null;
  revision: number;
  approvedAt?: string | null;
  editingLocked: boolean;
  approvedByName?: string;
  cartShareUrl?: string;
  cancelledAt?: string | null;
  cancelReason?: string;
  cancelledBy?: string;
  shippingDetails?: ShippingDispatchDetails;
  whatsappCopySent?: boolean;
  whatsappCopySentAt?: string;
  review?: OrderReview | null;
  walletDeductedSar?: number;
  walletDeductedLocal?: number;
  shippingStage?: ShippingMilestone;
  trackingUrl?: string;
  trackingImageUrl?: string;
  deliverySigned?: boolean;
  deliverySignatureUrl?: string;
  deliveryPin?: string;
  replacementStatus?: ReplacementStatus;
  replacementOutOfStockNote?: string;
  replacementRequestedAt?: string;
  replacementTargetGoodsId?: string;
  replacementTargetPriceSar?: number;
  replacementProposal?: ReplacementProposal | null;
  source?: 'app' | 'external_whatsapp';
  externalNotes?: string;
  createdByStaffName?: string;
  ksaTripId?: string;
  ksaCarrierName?: string;
  ksaCarrierPhone?: string;
  ksaShippingCostSar?: number;
  ksaCostPerPieceSar?: number;
  ksaShippingStatus?: 'in_transit_to_yemen' | 'hq_received' | '';
  invoicePdfUrl?: string;
  publicTrackingToken?: string;
}

export interface SheinBatchQueueItem {
  goodsId: string;
  title: string;
  qty: number;
  unitPriceSar: number;
  color?: string;
  size?: string;
  productUrl: string;
  imageUrl?: string;
  orderNo?: string;
  addedToShein?: boolean;
}

export type ShippingMilestone =
  | 'preparing'
  | 'china_airport'
  | 'china_warehouse'
  | 'uae_transit'
  | 'saudi_customs'
  | 'riyadh_warehouse'
  | 'jeddah_warehouse'
  | 'yemen_arrival'
  | 'out_for_delivery'
  | 'delivered';

export type ReplacementStatus =
  | 'none'
  | 'requested'
  | 'customer_submitted'
  | 'approved'
  | 'rejected';

export interface ReplacementProposal {
  productUrl: string;
  title: string;
  priceSar: number;
  imageUrl?: string;
  color?: string;
  size?: string;
  note?: string;
  diffSar: number;
  diffLocal: number;
  submittedAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface CheckoutAlert {
  id: string;
  titleAr: string;
  messageAr: string;
  severity: 'info' | 'warning' | 'urgent';
  requiresAck: boolean;
  active: boolean;
  createdAt: string;
  createdBy: string;
  createdByRole: UserRole;
}

export interface SavedAccountEntry {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: UserRole;
  isPrimaryManager?: boolean;
  isSharedAccount?: boolean;
  lastUsedAt: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: 'order' | 'receipt' | 'refund' | 'settings' | 'alert' | 'catalog';
  entityId: string;
  entityLabel: string;
  reason?: string;
  actorName: string;
  actorRole: UserRole;
  createdAt: string;
}

export interface DeletedRecordArchive {
  id: string;
  entityType: 'order' | 'receipt' | 'refund';
  entityId: string;
  entityLabel: string;
  reason: string;
  deletedBy: string;
  deletedAt: string;
  snapshot: unknown;
  parentOrderId?: string;
  restoredAt?: string;
}

export interface PaymentAccount {
  id: string;
  bankAr: string;
  titleAr: string;
  numbers: string[];
  currencies: AppCurrency[];
  noteAr: string;
  brandColor: string;
  brandShortAr: string;
  regionAr: string;
  logoAsset: string;
}

export interface CatalogProduct {
  goodsId: string;
  titleAr: string;
  categoryAr: string;
  priceSar: number;
  imageUrl: string;
  colors: string[];
  sizes: string[];
  productUrl: string;
  isManual?: boolean;
  active: boolean;
  pricingRegion?: AppCurrency;
  exchangeRateUsed?: number;
  publishedLocalPrice?: number;
  marketerMarginSar?: number;
  badgeAr?: string;
  addedByName?: string;
  addedAt?: string;
  nonRefundable?: boolean;
  variantPrices?: Record<string, number>;
  promoHeadlineAr?: string;
  originalPriceSar?: number;
  discountPercent?: number;
  brandName?: string;
}

export interface FollowedProduct {
  goodsId: string;
  titleAr: string;
  imageUrl: string;
  followedPriceSar: number;
  lastNotifiedPriceSar?: number;
  lastNotifiedDiscountPct?: number;
  followedAt: string;
}

export interface TeamMember {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isPrimaryManager?: boolean;
  isSharedAccount?: boolean;
}

export interface UserProfile {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: UserRole;
  isPrimaryManager?: boolean;
  isSharedAccount?: boolean;
  isSignedIn: boolean;
}

export type CustomerTier = 'normal' | 'vip' | 'blocked_deferred';

export interface CustomerRecord {
  uid: string;
  customerCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  city?: string;
  district?: string;
  addressLine?: string;
  preferredCurrency?: AppCurrency;
  tier?: CustomerTier;
  deferredCreditLimitSar?: number;
  staffNotes?: string;
  createdAt: string;
  updatedAt: string;
  lastOrderAt?: string;
}

export type MainTabKey = 'home' | 'catalog' | 'store' | 'cart' | 'orders' | 'me' | 'support';
export type SubViewKey =
  | null
  | 'checkout'
  | 'payment'
  | 'orderConfirm'
  | 'orderDetail'
  | 'receipts'
  | 'statement'
  | 'profile'
  | 'admin'
  | 'v3ops'
  | 'policies'
  | 'supportRequests'
  | 'notificationSettings'
  | 'historicalOrders'
  | 'customerDebts'
  | 'rolePortal';

export type SupportChatMode = 'ai' | 'waiting_agent' | 'live' | 'resolved';
export type SupportSender = 'customer' | 'ai' | 'agent' | 'system';

export interface SupportMessage {
  id: string;
  sender: SupportSender;
  senderName: string;
  text: string;
  imageUrl?: string;
  createdAt: string;
}

export interface SupportThread {
  id: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  orderId?: string | null;
  orderNo?: string | null;
  mode: SupportChatMode;
  aiSummary?: string;
  unreadForAgent: number;
  unreadForCustomer: number;
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
}

export type GuideStageValue =
  | 'shopping'
  | 'pricing'
  | 'checkout'
  | 'receipts'
  | 'tracking';

export type GuideStageKey = 'all' | GuideStageValue;

export interface GuideFaqItem {
  id: string;
  stage: GuideStageValue;
  questionAr: string;
  answerAr: string;
  stepsAr?: string[];
  keywordsAr?: string[];
  source?: 'builtin' | 'ai_promoted';
  frequencyCount?: number;
}

export interface SupportQueryLog {
  id: string;
  text: string;
  source: 'chat' | 'guide_search' | 'quick_ask';
  createdAt: string;
}

export interface AiSuggestedFaq {
  id: string;
  questionAr: string;
  answerAr: string;
  stepsAr: string[];
  stage: GuideStageValue;
  frequency: number;
  samplePhrases: string[];
  rationaleAr: string;
  status: 'suggested' | 'published' | 'dismissed';
  analyzedAt: string;
}

export type AppTheme = 'light' | 'dark';

export type GuideTipCategory = 'page' | 'action';

export interface InteractiveGuideTip {
  key: string;
  category: GuideTipCategory;
  titleAr: string;
  bodyAr: string;
  stepsAr?: string[];
}

export type WalletMovementType = 'credit' | 'debit';

export interface WalletMovement {
  id: string;
  type: WalletMovementType;
  amountSar: number;
  amountLocal: number;
  currency: AppCurrency;
  reasonAr: string;
  orderNo?: string;
  refNo?: string;
  createdAt: string;
}

export type PayoutMethod = 'kuraimi' | 'onecash' | 'jawali' | 'bank_transfer';

export type WalletWithdrawalStatus = 'pending' | 'approved' | 'rejected';

export interface WalletWithdrawalRequest {
  id: string;
  requestNo: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  amountSar: number;
  amountLocal: number;
  currency: AppCurrency;
  payoutMethod: PayoutMethod;
  accountNumber: string;
  accountHolderName: string;
  status: WalletWithdrawalStatus;
  note?: string;
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectReason?: string;
}

export type CouponSplitStrategy = 'max_discount' | 'balanced' | 'fewest_shipments';

export type MultiCouponDistributionMode =
  | 'max_savings'
  | 'priority_waterfall'
  | 'manual';

export type CouponItemSortStatus = 'pending' | 'sorted' | 'missing';

export interface PurchasingBatchItem {
  itemKey: string;
  goodsId: string;
  title: string;
  qty: number;
  unitPriceSar: number;
  color: string;
  size: string;
  productUrl: string;
  imageUrl: string;
  orderId: string;
  orderNo: string;
  shortCode: string;
  customerName: string;
  appliedCouponCode: string;
  eligibilityReasonAr?: string;
  sortStatus?: CouponItemSortStatus;
  sortedAt?: string;
  sortedByName?: string;
  scanMethod?: 'camera' | 'manual';
}

export interface ConfirmedPurchasingBatch {
  id: string;
  confirmedAt: string;
  couponCode: string;
  accountTag: string;
  piecesCount: number;
  subtotalSar: number;
  discountSar: number;
  netSar: number;
  shortCodes: string[];
  shareUrl: string;
  templateText: string;
  orderIds: string[];
  sheinOrderRef?: string;
  trackingNo?: string;
  items?: PurchasingBatchItem[];
}

export interface KsaCarrier {
  id: string;
  name: string;
  phone: string;
  costUnit: 'carton' | 'kg';
  unitCostSar: number;
  notes?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KsaShippingTrip {
  id: string;
  tripNo: string;
  carrierId?: string;
  carrierName: string;
  carrierPhone?: string;
  costUnit: 'carton' | 'kg';
  unitCount: number;
  unitCostSar: number;
  totalCostSar: number;
  sarToYerRate: number;
  allocationMode: 'by_pieces' | 'equal';
  orderIds: string[];
  orderLabels: string[];
  totalPieces: number;
  costByOrderSar: Record<string, number>;
  costPerPieceSar: number;
  receiptVoucherUrl?: string;
  status: 'in_transit_to_yemen' | 'hq_received';
  dispatchedAt: string;
  hqReceivedAt?: string;
  hqReceivedBy?: string;
  accountedExpenseId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountingExpenseRecord {
  id: string;
  category: 'ksa_shipping';
  tripId: string;
  tripNo: string;
  title: string;
  carrierName: string;
  amountSar: number;
  amountYer: number;
  sarToYerRate: number;
  receiptVoucherUrl?: string;
  orderIds: string[];
  createdBy: string;
  occurredAt: string;
  notes?: string;
}


