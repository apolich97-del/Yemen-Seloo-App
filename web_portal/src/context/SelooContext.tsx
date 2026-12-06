import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { WELCOME_ONBOARDING_STORAGE_KEY } from '../components/WelcomeOnboarding';
import {
  CURRENCY_META,
  PRIMARY_MANAGER_EMAIL,
  REFUND_REASON_LABELS,
  ROLE_LABELS,
  SELOO_CONFIG,
  SHIPPING_MILESTONE_META,
  canCustomerCancelOrder,
  formatMoney,
  isPrimaryManagerEmail,
  normalizeShippingMilestone,
  roundMoney,
  safeExchangeRate,
  sanitizeExternalUrl,
  sanitizeImageUrl,
} from '../config/selooConfig';
import {
  getCachedCatalogSnapshot,
  getCachedSheinVariant,
  saveCachedCatalogSnapshot,
  saveCachedSheinVariant,
} from '../services/idbCacheService';
import {
  DEFAULT_SETTINGS,
  INITIAL_ADDRESSES,
  INITIAL_CATALOG,
  INITIAL_CHECKOUT_ALERTS,
  INITIAL_COUPONS,
  INITIAL_CUSTOMERS,
  INITIAL_NOTIFICATIONS,
  INITIAL_ORDERS,
  INITIAL_REVIEWS,
  INITIAL_SUPPORT_QUERY_LOGS,
  INITIAL_SUPPORT_THREADS,
  INITIAL_TEAM_MEMBERS,
  INITIAL_USER,
  INITIAL_WALLET_BALANCE_SAR,
  INITIAL_WALLET_MOVEMENTS,
  INITIAL_WALLET_WITHDRAWALS,
} from '../data/seedData';
import { CUSTOMER_GUIDE_FAQS } from '../data/supportGuide';
import { INTERACTIVE_GUIDE_TIPS } from '../data/interactiveGuide';
import {
  allocateKsaTripCosts,
  buildFullCartShareUrl,
  calculateCartQuote,
  classifyImportedProduct,
  computeCourierCashNet,
  estimateCheckoutPrice,
  fetchSheinProductsBatch,
  parseFullCartShareUrl,
  parseSheinProductUrl,
  rateForCurrency,
  resolveSharedCartFromAnyUrl,
} from '../services/pricingService';
import {
  analyzeCustomerFaqPatterns,
  askSupportAi,
} from '../services/supportChatService';
import {
  CUSTOMER_TIER_META,
  buildAccountingStatementReport,
  doesOrderBelongToCustomer,
  isSamePhone,
  normalizePhoneLast9,
} from '../services/accountingStatementService';
import type {
  AccountingExpenseRecord,
  Address,
  AiSuggestedFaq,
  AppCurrency,
  AppLanguage,
  AppSettings,
  AppTheme,
  AuditLogEntry,
  CartItem,
  CartQuote,
  CatalogProduct,
  CheckoutAlert,
  CommissionInfo,
  Coupon,
  CustomerNotification,
  CustomerNotificationType,
  CustomerRecord,
  CustomerTier,
  DeletedRecordArchive,
  DeliveryWaybill,
  FollowedProduct,
  GuideFaqItem,
  InteractiveGuideTip,
  KsaCarrier,
  KsaShippingTrip,
  MainTabKey,
  Order,
  OrderReceipt,
  OrderRefund,
  OrderReview,
  OrderStatus,
  PaymentInfo,
  PaymentPlan,
  PriceEstimate,
  RefundReason,
  RefundSettlementMethod,
  RefundedItemLine,
  ReplacementProposal,
  ReviewModerationStatus,
  SavedAccountEntry,
  ShippingDispatchDetails,
  ShippingMilestone,
  ShippingWaybill,
  SubViewKey,
  SupportMessage,
  SupportQueryLog,
  SupportThread,
  TeamMember,
  TransferVerificationResult,
  TransportFeeCollection,
  UserProfile,
  UserRole,
  PayoutMethod,
  WalletMovement,
  WalletWithdrawalRequest,
  WalletWithdrawalStatus,
} from '../types/seloo';

const STORAGE_KEYS = {
  cart: 'seloo_cart_v1',
  orders: 'seloo_orders_v1',
  settings: 'seloo_settings_v1',
  coupons: 'seloo_coupons_v1',
  catalog: 'seloo_catalog_v1',
  user: 'seloo_user_v1',
  addresses: 'seloo_addresses_v1',
  currency: 'seloo_currency_v1',
  language: 'seloo_language_v1',
  commissionPerPiece: 'seloo_commission_per_piece_v1',
  commissionApproved: 'seloo_commission_approved_v1',
  orderSeq: 'seloo_order_seq_v1',
  receiptSeq: 'seloo_receipt_seq_v1',
  refundSeq: 'seloo_refund_seq_v1',
  notifications: 'seloo_notifications_v1',
  checkoutAlerts: 'seloo_checkout_alerts_v1',
  savedAccounts: 'seloo_saved_accounts_v1',
  auditLogs: 'seloo_audit_logs_v1',
  deletedRecords: 'seloo_deleted_records_v1',
  supportThreads: 'seloo_support_threads_v1',
  supportQueryLogs: 'seloo_support_query_logs_v1',
  aiFaqSuggestions: 'seloo_ai_faq_suggestions_v1',
  aiFaqTrendSummary: 'seloo_ai_faq_trend_summary_v1',
  customGuideFaqs: 'seloo_custom_guide_faqs_v1',
  faqUsageCounts: 'seloo_faq_usage_counts_v1',
  theme: 'seloo_theme_v1',
  guideEnabled: 'seloo_guide_enabled_v1',
  seenGuideKeys: 'seloo_seen_guide_keys_v1',
  teamMembers: 'seloo_team_members_v1',
  reviews: 'seloo_reviews_v1',
  walletBalance: 'seloo_wallet_balance_v1',
  walletMovements: 'seloo_wallet_movements_v1',
  walletWithdrawals: 'seloo_wallet_withdrawals_v1',
  withdrawalSeq: 'seloo_withdrawal_seq_v1',
  customers: 'seloo_customers_v1',
  followedProducts: 'seloo_followed_products_v1',
  cartUpdatedAt: 'seloo_cart_updated_at_v1',
  abandonedCartNotifiedAt: 'seloo_abandoned_cart_notified_at_v1',
  abandonedCartDismissedUntil: 'seloo_abandoned_cart_dismissed_v1',
  marketerNotifiedDiscounts: 'seloo_marketer_notified_discounts_v1',
  ksaCarriers: 'seloo_ksa_carriers_v1',
  ksaTrips: 'seloo_ksa_trips_v1',
  accountingExpenses: 'seloo_accounting_expenses_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  return { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
}

function normalizeOrder(o: Order): Order {
  const paymentPlan: PaymentPlan = o.paymentPlan ?? 'full';
  const upfrontDueSar = o.upfrontDueSar ?? o.totalSar;
  const upfrontDueLocal = o.upfrontDueLocal ?? o.totalLocal;
  const isAlreadyPaid =
    o.paidTotalLocal !== undefined
      ? o.paidTotalLocal
      : o.status === 'processing' ||
        o.status === 'shipped' ||
        o.status === 'outForDelivery' ||
        o.status === 'delivered'
      ? o.totalLocal
      : 0;
  const paidTotalLocal = Math.min(o.totalLocal, Math.max(0, isAlreadyPaid));
  const paidTotalSar =
    o.paidTotalSar !== undefined
      ? o.paidTotalSar
      : roundMoney(paidTotalLocal / safeExchangeRate(o.exchangeRate), 'sar');
  const remainingLocal =
    o.remainingLocal !== undefined
      ? Math.max(0, o.remainingLocal)
      : Math.max(0, roundMoney(o.totalLocal - paidTotalLocal, o.currency));
  const remainingSar =
    o.remainingSar !== undefined
      ? Math.max(0, o.remainingSar)
      : Math.max(0, roundMoney(o.totalSar - paidTotalSar, 'sar'));

  const shippingStage: ShippingMilestone =
    normalizeShippingMilestone(
      o.shippingStage ??
        (o.status === 'delivered'
          ? 'delivered'
          : o.status === 'outForDelivery'
          ? 'out_for_delivery'
          : o.status === 'shipped'
          ? 'yemen_arrival'
          : 'preparing'),
    ) ?? 'preparing';

  return {
    ...o,
    paymentPlan,
    upfrontDueSar,
    upfrontDueLocal,
    paidTotalSar,
    paidTotalLocal,
    remainingSar,
    remainingLocal,
    shippingStage,
    receipts: Array.isArray(o.receipts) ? o.receipts : [],
    refunds: Array.isArray(o.refunds) ? o.refunds : [],
  };
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface CheckoutDraft {
  address: Address;
  currency: AppCurrency;
  estimate: PriceEstimate;
  commission: CommissionInfo | null;
  paymentPlan: PaymentPlan;
  selectedLineIds?: string[];
  shippingDetails?: ShippingDispatchDetails;
  walletDeductedSar?: number;
  walletDeductedLocal?: number;
}

export interface AbandonedCartReminder {
  active: boolean;
  itemsCount: number;
  unitsCount: number;
  totalSar: number;
  totalLocal: number;
  hoursElapsed: number;
  oldestItemAt: string | null;
  previewItems: CartItem[];
}

interface SelooContextValue {
  activeTab: MainTabKey;
  setActiveTab: (tab: MainTabKey) => void;
  subView: SubViewKey;
  openSubView: (view: SubViewKey) => void;
  closeSubView: () => void;
  selectedOrderId: string | null;
  openOrderDetail: (orderId: string) => void;
  editingCartLineId: string | null;
  startEditingCartLine: (lineId: string) => void;
  clearEditingCartLine: () => void;

  currency: AppCurrency;
  setCurrency: (c: AppCurrency) => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  settings: AppSettings;
  updateSettings: (next: AppSettings) => void;

  cartItems: CartItem[];
  cartCount: number;
  cartQuote: CartQuote;
  commissionPerPieceSar: number;
  commissionApproved: boolean;
  commissionInfo: CommissionInfo | null;
  setCommissionPerPieceSar: (val: number) => void;
  approveCommission: () => void;
  clearCommission: () => void;
  addToCart: (input: {
    goodsId: string;
    title: string;
    imageUrl: string;
    sourceUrl: string;
    sourcePrice: number;
    quantity: number;
    color?: string;
    size?: string;
    options?: Record<string, string>;
    nonRefundable?: boolean;
    variantPrices?: Record<string, number>;
  }) => void;
  updateCartQuantity: (lineId: string, quantity: number) => void;
  updateCartLineVariant: (lineId: string, color: string, size: string) => void;
  removeCartLine: (lineId: string) => void;
  removeCartLines: (lineIds: string[]) => void;
  clearCart: () => void;
  importSheinUrl: (rawText: string, fallbackPrice?: number) => Promise<boolean>;
  loadSharedCartFromUrl: (rawUrlOrToken: string) => boolean;
  refreshCartPricesFromShein: () => Promise<{
    updatedCount: number;
    priceDiffCount: number;
    oldTotalSar: number;
    newTotalSar: number;
  }>;
  syncOrderRealPricesAndStock: (orderId: string) => Promise<{
    diffsCount: number;
    unavailableCount: number;
    oldTotalSar: number;
    newTotalSar: number;
    summaryText: string;
  } | null>;
  cartSyncBusy: boolean;

  catalog: CatalogProduct[];
  saveCatalogProduct: (product: CatalogProduct) => void;
  toggleCatalogProduct: (goodsId: string) => void;
  deleteCatalogProduct: (goodsId: string) => void;
  followedProducts: FollowedProduct[];
  isFollowingProduct: (goodsId: string) => boolean;
  toggleFollowProduct: (product: CatalogProduct) => void;
  deepLinkProductId: string | null;
  openCatalogProduct: (goodsId: string) => void;
  clearDeepLinkProductId: () => void;
  abandonedCartReminder: AbandonedCartReminder;
  dismissAbandonedCartReminder: () => void;
  marketerDiscountBusy: boolean;
  marketerDiscountedGoodsIds: string[];
  scanMarketerCatalogDiscounts: (manual?: boolean) => Promise<number>;
  openMarketerCatalogWithFocus: (goodsId?: string) => void;
  coupons: Coupon[];
  findCoupon: (code: string) => Coupon | null;
  saveCoupon: (coupon: Coupon) => void;
  toggleCoupon: (code: string) => void;

  user: UserProfile;
  customers: CustomerRecord[];
  updateCustomerStaffNotes: (uid: string, notes: string) => void;
  updateCustomerCreditSettings: (
    uid: string,
    tier: CustomerTier,
    deferredCreditLimitSar: number,
  ) => void;
  sendDeferredReminderWhatsApp: (customerUid: string) => void;
  getCustomerDeferredStatus: (
    uid?: string,
    phone?: string,
  ) => {
    tier: CustomerTier;
    creditLimitSar: number;
    activeRemainingSar: number;
    availableCreditSar: number;
  };
  reorderToCart: (order: Order) => void;
  findDuplicateTransferRef: (
    refNo: string,
    excludeOrderId?: string,
  ) => { orderNo: string; receiptNo?: string } | null;
  requestAccountStatementWhatsApp: (
    customerUid?: string,
    options?: { fromDate?: string; toDate?: string; displayCurrency?: AppCurrency },
  ) => void;
  isStaff: boolean;
  isPrimaryManager: boolean;
  isMarketer: boolean;
  teamMembers: TeamMember[];
  updateTeamMemberRole: (uid: string, role: UserRole) => void;
  addTeamMember: (params: { name?: string; email: string; phone?: string; role: UserRole }) => void;
  removeTeamMember: (uid: string) => void;
  savedAccounts: SavedAccountEntry[];
  switchSavedAccount: (uid: string) => void;
  removeSavedAccount: (uid: string) => void;
  login: (params: {
    firstName: string;
    lastName: string;
    phone: string;
    email?: string;
    city?: string;
    district?: string;
    addressLine?: string;
    role?: UserRole;
  }) => void;
  logout: () => void;
  switchRole: (role: UserRole) => void;
  resetSimulationData: () => void;
  updateProfile: (firstName: string, lastName: string, phone: string) => void;
  addresses: Address[];
  defaultAddress: Address | null;
  saveAddress: (addr: Omit<Address, 'id'> & { id?: string }) => Address;
  deleteAddress: (id: string) => void;
  setDefaultAddress: (id: string) => void;

  checkoutDraft: CheckoutDraft | null;
  prepareCheckout: (draft: CheckoutDraft) => void;
  updateCheckoutDraftAddress: (addr: Address) => void;
  orders: Order[];
  createOrderWithPayment: (params: { draft: CheckoutDraft; payment: PaymentInfo }) => Order;
  createUnpaidOrder: (draft: CheckoutDraft) => Order;
  createExternalOrder: (params: {
    customerName: string;
    phone: string;
    whatsapp?: string;
    city: string;
    district?: string;
    addressLine: string;
    currency: AppCurrency;
    paymentPlan: PaymentPlan;
    items: CartItem[];
    couponCode?: string;
    depositPaidLocal?: number;
    refNo?: string;
    senderName?: string;
    proofUrl?: string;
    shippingMethod?: ShippingDispatchDetails['method'];
    notes?: string;
  }) => Order | null;
  submitPaymentForOrder: (orderId: string, payment: PaymentInfo) => void;
  advanceOrderStatus: (params: {
    orderId: string;
    to: OrderStatus;
    note?: string;
    trackingNo?: string;
    courierName?: string;
    proofUrl?: string;
  }) => void;
  updateOrderShippingMilestone: (params: {
    orderId: string;
    milestone: ShippingMilestone;
    note?: string;
    trackingNo?: string;
    trackingUrl?: string;
    trackingImageUrl?: string;
    courierName?: string;
  }) => void;
  updateOrderDeliveryAddress: (orderId: string, addr: Address) => boolean;
  requestOrderReplacement: (params: {
    orderId: string;
    outOfStockNote: string;
    targetGoodsId?: string;
    targetPriceSar?: number;
  }) => void;
  submitCustomerReplacement: (params: {
    orderId: string;
    productUrl: string;
    title: string;
    priceSar: number;
    imageUrl?: string;
    color?: string;
    size?: string;
    note?: string;
  }) => void;
  resolveCustomerReplacement: (params: {
    orderId: string;
    approve: boolean;
    note?: string;
  }) => void;
  submitDeliverySignature: (params: {
    orderId: string;
    signatureDataUrl: string;
    recipientSignedName: string;
    deliveryPin?: string;
    note?: string;
  }) => void;
  confirmOrderPayment: (orderId: string, approve: boolean, note?: string) => void;
  cancelOrderByCustomer: (orderId: string, reason?: string) => boolean;
  managerUpdateOrder: (params: {
    orderId: string;
    status: OrderStatus;
    trackingNo: string;
    courierName: string;
    receiverName: string;
    phone: string;
    city: string;
    district: string;
    line: string;
    paidTotalLocal: number;
    senderName?: string;
    refNo?: string;
    auditNote: string;
  }) => void;
  managerDeleteOrder: (orderId: string, reason?: string) => void;
  managerDeleteReceipt: (orderId: string, receiptId: string, reason?: string) => void;
  deletedRecords: DeletedRecordArchive[];
  auditLogs: AuditLogEntry[];
  restoreDeletedRecord: (archiveId: string) => void;
  checkoutAlerts: CheckoutAlert[];
  addCheckoutAlert: (params: {
    titleAr: string;
    messageAr: string;
    severity: CheckoutAlert['severity'];
    requiresAck: boolean;
  }) => void;
  toggleCheckoutAlert: (id: string) => void;
  deleteCheckoutAlert: (id: string) => void;
  saveShippingWaybill: (params: {
    orderId: string;
    waybillNo?: string;
    senderName?: string;
    receiverName: string;
    receiverPhone: string;
    governorate: string;
    addressLine: string;
    transportCompany: string;
    voucherImageUrl: string;
    notes?: string;
  }) => ShippingWaybill | null;
  startCourierCustody: (params: {
    orderId: string;
    custodyPhotoUrl: string;
    courierName?: string;
    courierPhone?: string;
  }) => void;
  completeDeliveryWithProof: (params: {
    orderId: string;
    proofUrl: string;
    recipientSignedName?: string;
    deliveryNote?: string;
    courierName?: string;
    courierPhone?: string;
    dropOffType?: 'home_door' | 'grocery_baqala' | 'amana_trust' | 'office';
    courierCommissionAmount?: number;
    courierCommissionRate?: number;
  }) => void;
  settleCourierDeliveries: (params: {
    courierName: string;
    orderIds: string[];
    voucherUrl: string;
    refNo?: string;
  }) => void;
  ksaCarriers: KsaCarrier[];
  ksaTrips: KsaShippingTrip[];
  accountingExpenses: AccountingExpenseRecord[];
  saveKsaCarrier: (carrier: Omit<KsaCarrier, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => KsaCarrier;
  deleteKsaCarrier: (id: string) => void;
  createOrDispatchKsaTrip: (params: {
    carrierId?: string;
    carrierName: string;
    carrierPhone?: string;
    costUnit: 'carton' | 'kg';
    unitCount: number;
    unitCostSar: number;
    totalCostSar: number;
    sarToYerRate?: number;
    allocationMode: 'by_pieces' | 'equal';
    orderIds: string[];
    receiptVoucherUrl?: string;
    notes?: string;
  }) => KsaShippingTrip | null;
  markKsaTripHqReceived: (tripId: string) => void;
  requestExpedite: (orderId: string) => void;
  toggleOrderEditLock: (orderId: string) => void;
  approveOrderEdits: (orderId: string) => void;
  markOrderWhatsAppCopySent: (orderId: string) => void;
  updateOrderTransportAgreement: (params: {
    orderId: string;
    agreedTransportFeeLocal: number;
    transportFeeCollection: TransportFeeCollection;
    governorate?: string;
    transportCompany?: string;
    driverName?: string;
    driverPhone?: string;
    routeNote?: string;
  }) => void;

  // Customer Reviews & Admin Moderation
  reviews: OrderReview[];
  submitOrderReview: (params: {
    orderId: string;
    rating: 1 | 2 | 3 | 4 | 5;
    tags: string[];
    comment: string;
    deliveryPhotoUrl: string;
    governorate?: string;
  }) => OrderReview | null;
  moderateOrderReview: (params: {
    reviewId: string;
    status: ReviewModerationStatus;
    adminReply?: string;
  }) => void;

  // Customer Wallet & Cash Withdrawals
  walletBalanceSar: number;
  walletMovements: WalletMovement[];
  walletWithdrawals: WalletWithdrawalRequest[];
  requestWalletWithdrawal: (params: {
    amountSar: number;
    payoutMethod: PayoutMethod;
    accountNumber: string;
    accountHolderName: string;
    note?: string;
  }) => boolean;
  adminApproveWithdrawal: (id: string, reviewedBy?: string) => void;
  adminRejectWithdrawal: (id: string, reason: string, reviewedBy?: string) => void;
  creditWalletBalance: (amountSar: number, reasonAr: string, orderNo?: string) => void;

  // Dual-mode Receipt ("إيصال") & Customer Notifications
  submitCustomerReceipt: (params: {
    orderId: string;
    amountLocal: number;
    refNo: string;
    senderName: string;
    note: string;
    proofUrl: string;
    verification?: TransferVerificationResult | null;
  }) => OrderReceipt | null;
  issueAdminReceipt: (params: {
    orderId: string;
    amountLocal: number;
    refNo: string;
    senderName?: string;
    note: string;
    proofUrl: string;
    verification?: TransferVerificationResult | null;
  }) => OrderReceipt | null;
  reviewCustomerReceipt: (params: {
    orderId: string;
    receiptId: string;
    approve: boolean;
    note?: string;
  }) => void;
  notifications: CustomerNotification[];
  unreadNotificationsCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  // Refunds for unshippable / out-of-stock items
  createOrderRefund: (params: {
    orderId: string;
    reason: RefundReason;
    reasonNote?: string;
    items: RefundedItemLine[];
    amountSar: number;
    amountLocal: number;
    settlementMethod: RefundSettlementMethod;
    bankOrWalletName?: string;
    payoutAccountNumber?: string;
    payoutAccountHolder?: string;
    transferRefNo?: string;
    transferProofUrl?: string;
    completeImmediately?: boolean;
  }) => OrderRefund | null;
  submitCustomerRefundPayoutAccount: (params: {
    orderId: string;
    refundId: string;
    bankOrWalletName: string;
    payoutAccountNumber: string;
    payoutAccountHolder: string;
  }) => void;
  completeOrderRefund: (params: {
    orderId: string;
    refundId: string;
    bankOrWalletName?: string;
    payoutAccountNumber?: string;
    payoutAccountHolder?: string;
    transferRefNo: string;
    transferProofUrl: string;
    note?: string;
  }) => void;
  cancelOrderRefund: (orderId: string, refundId: string, note?: string) => void;
  managerDeleteRefund: (orderId: string, refundId: string, reason?: string) => void;

  // Support AI + Live Chat
  supportThreads: SupportThread[];
  activeSupportThreadId: string | null;
  setActiveSupportThreadId: (id: string | null) => void;
  supportAiBusy: boolean;
  unreadSupportForAgentCount: number;
  unreadSupportForCustomerCount: number;
  startSupportThread: (orderId?: string | null) => SupportThread;
  openSupportForOrder: (orderId: string) => void;
  sendCustomerSupportMessage: (params: {
    threadId?: string | null;
    text: string;
    imageUrl?: string;
    orderId?: string | null;
  }) => Promise<void>;
  escalateSupportToHuman: (threadId: string) => void;
  resetSupportToAi: (threadId: string) => void;
  sendAgentSupportReply: (params: {
    threadId: string;
    text: string;
    imageUrl?: string;
  }) => void;
  resolveSupportThread: (threadId: string) => void;
  markSupportThreadRead: (threadId: string, viewer: 'customer' | 'agent') => void;

  // AI FAQ Learning & Dynamic Suggestions
  supportQueryLogs: SupportQueryLog[];
  aiFaqSuggestions: AiSuggestedFaq[];
  aiFaqTrendSummary: string;
  aiFaqAnalyzing: boolean;
  customGuideFaqs: GuideFaqItem[];
  allGuideFaqs: GuideFaqItem[];
  faqUsageCounts: Record<string, number>;
  recordSupportQuerySignal: (text: string, source: SupportQueryLog['source']) => void;
  trackFaqInteraction: (faqId: string) => void;
  runSupportFaqAnalysis: () => Promise<boolean>;
  publishAiSuggestedFaq: (suggestionId: string) => void;
  dismissAiSuggestedFaq: (suggestionId: string) => void;
  removeCustomGuideFaq: (faqId: string) => void;

  // Theme & Interactive Guide
  theme: AppTheme;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
  interactiveGuideEnabled: boolean;
  setInteractiveGuideEnabled: (enabled: boolean) => void;
  seenGuideKeys: string[];
  activeGuideTip: InteractiveGuideTip | null;
  triggerPageGuide: (pageKey: string) => void;
  triggerActionGuide: (actionKey: string) => void;
  dismissActiveGuide: () => void;
  resetInteractiveGuide: () => void;

  // Network Connectivity & Offline Retry
  isOnline: boolean;
  wasOffline: boolean;
  retryingConnection: boolean;
  pendingRetryLabel: string | null;
  registerRetryAction: (label: string, fn: () => void | Promise<unknown>) => void;
  retryConnectionAndAction: () => Promise<void>;
  dismissReconnectedBanner: () => void;

  // Welcome Onboarding
  onboardingOpen: boolean;
  openOnboarding: () => void;
  closeOnboarding: () => void;

  toast: ToastMessage | null;
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

const SelooContext = createContext<SelooContextValue | null>(null);

function extractCartLocationTarget(): string {
  if (typeof window === 'undefined') return '';
  const searchParams = new URLSearchParams(window.location.search);
  const fromD = searchParams.get('d');
  if (fromD) return `?d=${fromD}`;
  const fromCart = searchParams.get('cart');
  if (fromCart) return `?cart=${fromCart}`;
  const hash = window.location.hash || '';
  if (hash.includes('d=')) {
    const match = hash.match(/d=([A-Za-z0-9\-_%+=]+)/);
    if (match?.[1]) return `#d=${match[1]}`;
  }
  if (hash.includes('cart=')) {
    const match = hash.match(/cart=([A-Za-z0-9\-_%+=]+)/);
    if (match?.[1]) return `?cart=${match[1]}`;
  }
  return '';
}

function resolveInitialSharedCart(catalogList: CatalogProduct[]): CartItem[] | null {
  const target = extractCartLocationTarget();
  if (!target) return null;
  const parsed = parseFullCartShareUrl(target);
  if (!parsed || parsed.length === 0) return null;
  return parsed.map((item) => {
    const match = catalogList.find((p) => p.goodsId === item.goodsId);
    return match && !item.imageUrl ? { ...item, imageUrl: match.imageUrl } : item;
  });
}

export const SelooProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [catalog, setCatalog] = useState<CatalogProduct[]>(() =>
    readStorage<CatalogProduct[]>(STORAGE_KEYS.catalog, INITIAL_CATALOG),
  );
  const initialSharedCart = useMemo(() => resolveInitialSharedCart(catalog), []);
  const initialDeepProduct = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const prod = new URLSearchParams(window.location.search).get('product');
    return prod ? prod.trim() : null;
  }, []);
  const [deepLinkProductId, setDeepLinkProductId] = useState<string | null>(initialDeepProduct);
  const [activeTab, setActiveTab] = useState<MainTabKey>(() => {
    if (initialSharedCart && initialSharedCart.length > 0) return 'cart';
    if (initialDeepProduct) return 'catalog';
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'cart') return 'cart';
      if (tab === 'catalog') return 'catalog';
    }
    return 'home';
  });
  const [subView, setSubView] = useState<SubViewKey>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [editingCartLineId, setEditingCartLineId] = useState<string | null>(null);

  const [currency, setCurrencyState] = useState<AppCurrency>(() =>
    readStorage<AppCurrency>(STORAGE_KEYS.currency, 'north'),
  );
  const [language, setLanguageState] = useState<AppLanguage>(() =>
    readStorage<AppLanguage>(STORAGE_KEYS.language, 'ar'),
  );
  const [settings, setSettings] = useState<AppSettings>(() =>
    normalizeSettings(readStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, DEFAULT_SETTINGS)),
  );
  const [cartSyncBusy, setCartSyncBusy] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>(() =>
    initialSharedCart && initialSharedCart.length > 0
      ? initialSharedCart
      : readStorage<CartItem[]>(STORAGE_KEYS.cart, []),
  );
  const [followedProducts, setFollowedProducts] = useState<FollowedProduct[]>(() =>
    readStorage<FollowedProduct[]>(STORAGE_KEYS.followedProducts, []),
  );
  const [cartUpdatedAt, setCartUpdatedAt] = useState<string | null>(() =>
    readStorage<string | null>(STORAGE_KEYS.cartUpdatedAt, null),
  );
  const [abandonedDismissedUntil, setAbandonedDismissedUntil] = useState<number>(() =>
    readStorage<number>(STORAGE_KEYS.abandonedCartDismissedUntil, 0),
  );
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [marketerDiscountBusy, setMarketerDiscountBusy] = useState(false);
  const [marketerNotifiedDiscounts, setMarketerNotifiedDiscounts] = useState<
    Record<string, string>
  >(() => readStorage<Record<string, string>>(STORAGE_KEYS.marketerNotifiedDiscounts, {}));
  const [commissionPerPieceSar, setCommissionPerPieceState] = useState<number>(() =>
    readStorage<number>(STORAGE_KEYS.commissionPerPiece, 0),
  );
  const [commissionApproved, setCommissionApproved] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.commissionApproved, false),
  );
  const [coupons, setCoupons] = useState<Coupon[]>(() =>
    readStorage<Coupon[]>(STORAGE_KEYS.coupons, INITIAL_COUPONS),
  );
  const [user, setUser] = useState<UserProfile>(() =>
    readStorage<UserProfile>(STORAGE_KEYS.user, INITIAL_USER),
  );
  const [customers, setCustomers] = useState<CustomerRecord[]>(() =>
    readStorage<CustomerRecord[]>(STORAGE_KEYS.customers, INITIAL_CUSTOMERS),
  );
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() =>
    readStorage<TeamMember[]>(STORAGE_KEYS.teamMembers, INITIAL_TEAM_MEMBERS),
  );
  const [addresses, setAddresses] = useState<Address[]>(() =>
    readStorage<Address[]>(STORAGE_KEYS.addresses, INITIAL_ADDRESSES),
  );
  const [orders, setOrders] = useState<Order[]>(() =>
    readStorage<Order[]>(STORAGE_KEYS.orders, INITIAL_ORDERS).map(normalizeOrder),
  );
  const [reviews, setReviews] = useState<OrderReview[]>(() =>
    readStorage<OrderReview[]>(STORAGE_KEYS.reviews, INITIAL_REVIEWS),
  );
  const [walletBalanceSar, setWalletBalanceSar] = useState<number>(() =>
    readStorage<number>(STORAGE_KEYS.walletBalance, INITIAL_WALLET_BALANCE_SAR),
  );
  const [walletMovements, setWalletMovements] = useState<WalletMovement[]>(() =>
    readStorage<WalletMovement[]>(STORAGE_KEYS.walletMovements, INITIAL_WALLET_MOVEMENTS),
  );
  const [walletWithdrawals, setWalletWithdrawals] = useState<WalletWithdrawalRequest[]>(() =>
    readStorage<WalletWithdrawalRequest[]>(STORAGE_KEYS.walletWithdrawals, INITIAL_WALLET_WITHDRAWALS),
  );
  const [notifications, setNotifications] = useState<CustomerNotification[]>(() =>
    readStorage<CustomerNotification[]>(STORAGE_KEYS.notifications, INITIAL_NOTIFICATIONS),
  );
  const [checkoutAlerts, setCheckoutAlerts] = useState<CheckoutAlert[]>(() =>
    readStorage<CheckoutAlert[]>(STORAGE_KEYS.checkoutAlerts, INITIAL_CHECKOUT_ALERTS),
  );
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>(() => {
    const stored = readStorage<SavedAccountEntry[]>(STORAGE_KEYS.savedAccounts, []);
    if (stored.length > 0) return stored;
    return [
      {
        uid: INITIAL_USER.uid,
        firstName: INITIAL_USER.firstName,
        lastName: INITIAL_USER.lastName,
        phone: INITIAL_USER.phone,
        email: INITIAL_USER.email,
        role: INITIAL_USER.role,
        isPrimaryManager: INITIAL_USER.isPrimaryManager,
        isSharedAccount: INITIAL_USER.isSharedAccount,
        lastUsedAt: new Date().toISOString(),
      },
    ];
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    readStorage<AuditLogEntry[]>(STORAGE_KEYS.auditLogs, []),
  );
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecordArchive[]>(() =>
    readStorage<DeletedRecordArchive[]>(STORAGE_KEYS.deletedRecords, []),
  );
  const [ksaCarriers, setKsaCarriers] = useState<KsaCarrier[]>(() =>
    readStorage<KsaCarrier[]>(STORAGE_KEYS.ksaCarriers, []),
  );
  const [ksaTrips, setKsaTrips] = useState<KsaShippingTrip[]>(() =>
    readStorage<KsaShippingTrip[]>(STORAGE_KEYS.ksaTrips, []),
  );
  const [accountingExpenses, setAccountingExpenses] = useState<AccountingExpenseRecord[]>(() =>
    readStorage<AccountingExpenseRecord[]>(STORAGE_KEYS.accountingExpenses, []),
  );
  const [supportThreads, setSupportThreads] = useState<SupportThread[]>(() =>
    readStorage<SupportThread[]>(STORAGE_KEYS.supportThreads, INITIAL_SUPPORT_THREADS),
  );
  const [activeSupportThreadId, setActiveSupportThreadId] = useState<string | null>(
    () =>
      readStorage<SupportThread[]>(STORAGE_KEYS.supportThreads, INITIAL_SUPPORT_THREADS)[0]
        ?.id ?? null,
  );
  const [supportAiBusy, setSupportAiBusy] = useState(false);
  const [supportQueryLogs, setSupportQueryLogs] = useState<SupportQueryLog[]>(() =>
    readStorage<SupportQueryLog[]>(STORAGE_KEYS.supportQueryLogs, INITIAL_SUPPORT_QUERY_LOGS),
  );
  const [aiFaqSuggestions, setAiFaqSuggestions] = useState<AiSuggestedFaq[]>(() =>
    readStorage<AiSuggestedFaq[]>(STORAGE_KEYS.aiFaqSuggestions, []),
  );
  const [aiFaqTrendSummary, setAiFaqTrendSummary] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.aiFaqTrendSummary, ''),
  );
  const [aiFaqAnalyzing, setAiFaqAnalyzing] = useState(false);
  const [customGuideFaqs, setCustomGuideFaqs] = useState<GuideFaqItem[]>(() =>
    readStorage<GuideFaqItem[]>(STORAGE_KEYS.customGuideFaqs, []),
  );
  const [faqUsageCounts, setFaqUsageCounts] = useState<Record<string, number>>(() =>
    readStorage<Record<string, number>>(STORAGE_KEYS.faqUsageCounts, {}),
  );
  const [checkoutDraft, setCheckoutDraft] = useState<CheckoutDraft | null>(null);
  const [theme, setThemeState] = useState<AppTheme>(() =>
    readStorage<AppTheme>(STORAGE_KEYS.theme, 'light'),
  );
  const [interactiveGuideEnabled, setInteractiveGuideEnabledState] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.guideEnabled, true),
  );
  const [seenGuideKeys, setSeenGuideKeys] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.seenGuideKeys, []),
  );
  const [activeGuideTip, setActiveGuideTip] = useState<InteractiveGuideTip | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [wasOffline, setWasOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [pendingRetryLabel, setPendingRetryLabel] = useState<string | null>(null);
  const pendingRetryFnRef = useRef<(() => void | Promise<unknown>) | null>(null);

  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    try {
      return (
        typeof window !== 'undefined' &&
        window.localStorage.getItem(WELCOME_ONBOARDING_STORAGE_KEY) !== '1'
      );
    } catch {
      return false;
    }
  });

  const openOnboarding = useCallback(() => setOnboardingOpen(true), []);
  const closeOnboarding = useCallback(() => {
    try {
      window.localStorage.setItem(WELCOME_ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    setOnboardingOpen(false);
  }, []);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ id: Date.now(), text, tone });
  }, []);

  const registerRetryAction = useCallback(
    (label: string, fn: () => void | Promise<unknown>) => {
      setPendingRetryLabel(label);
      pendingRetryFnRef.current = fn;
    },
    [],
  );

  const dismissReconnectedBanner = useCallback(() => {
    setWasOffline(false);
    setPendingRetryLabel(null);
    pendingRetryFnRef.current = null;
  }, []);

  const checkServerConnectivity = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`/api/health?ts=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  const retryConnectionAndAction = useCallback(async () => {
    if (retryingConnection) return;
    setRetryingConnection(true);
    try {
      const reachable = await checkServerConnectivity();
      if (!reachable) {
        setIsOnline(false);
        setWasOffline(true);
        showToast('لا يزال الاتصال غير متاح — تحقق من الإنترنت ثم أعد المحاولة', 'error');
        return;
      }
      setIsOnline(true);
      const pendingFn = pendingRetryFnRef.current;
      if (pendingFn) {
        pendingRetryFnRef.current = null;
        setPendingRetryLabel(null);
        await pendingFn();
      } else {
        showToast('تم التحقق من الاتصال بالخادم بنجاح ✓', 'success');
      }
      setWasOffline(false);
    } finally {
      setRetryingConnection(false);
    }
  }, [checkServerConnectivity, retryingConnection, showToast]);

  useEffect(() => {
    const handleOffline = () => {
      setIsOnline(false);
      setWasOffline(true);
      showToast('انقطع الاتصال بالإنترنت — تم تعطيل أزرار الخادم مؤقتاً', 'error');
    };
    const handleOnline = async () => {
      const reachable = await checkServerConnectivity();
      if (reachable) {
        setIsOnline(true);
        setWasOffline(true);
        showToast('عاد الاتصال بالإنترنت — اضغط «إعادة المحاولة» للمتابعة', 'success');
      } else {
        setIsOnline(false);
        setWasOffline(true);
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [checkServerConnectivity, showToast]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.theme, theme);
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#1A0E4D' : '#7C3AED');
    }
  }, [theme]);

  useEffect(
    () => writeStorage(STORAGE_KEYS.guideEnabled, interactiveGuideEnabled),
    [interactiveGuideEnabled],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.seenGuideKeys, seenGuideKeys),
    [seenGuideKeys],
  );

  useEffect(() => {
    writeStorage(STORAGE_KEYS.language, language);
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => writeStorage(STORAGE_KEYS.currency, currency), [currency]);
  useEffect(() => writeStorage(STORAGE_KEYS.settings, settings), [settings]);
  useEffect(() => writeStorage(STORAGE_KEYS.checkoutAlerts, checkoutAlerts), [checkoutAlerts]);
  useEffect(() => writeStorage(STORAGE_KEYS.savedAccounts, savedAccounts), [savedAccounts]);
  useEffect(() => writeStorage(STORAGE_KEYS.auditLogs, auditLogs), [auditLogs]);
  useEffect(() => writeStorage(STORAGE_KEYS.deletedRecords, deletedRecords), [deletedRecords]);
  useEffect(() => {
    writeStorage(STORAGE_KEYS.cart, cartItems);
    if (cartItems.length === 0) {
      setCartUpdatedAt(null);
      writeStorage(STORAGE_KEYS.cartUpdatedAt, null);
    } else if (!cartUpdatedAt) {
      const oldest = cartItems
        .map((c) => c.addedAt)
        .filter((d): d is string => Boolean(d))
        .sort()[0];
      const stamp = oldest || new Date().toISOString();
      setCartUpdatedAt(stamp);
      writeStorage(STORAGE_KEYS.cartUpdatedAt, stamp);
    }
  }, [cartItems, cartUpdatedAt]);
  useEffect(() => writeStorage(STORAGE_KEYS.followedProducts, followedProducts), [followedProducts]);
  useEffect(
    () => writeStorage(STORAGE_KEYS.abandonedCartDismissedUntil, abandonedDismissedUntil),
    [abandonedDismissedUntil],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.marketerNotifiedDiscounts, marketerNotifiedDiscounts),
    [marketerNotifiedDiscounts],
  );
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(
    () => writeStorage(STORAGE_KEYS.commissionPerPiece, commissionPerPieceSar),
    [commissionPerPieceSar],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.commissionApproved, commissionApproved),
    [commissionApproved],
  );
  useEffect(() => {
    writeStorage(STORAGE_KEYS.catalog, catalog);
    void saveCachedCatalogSnapshot(catalog);
  }, [catalog]);

  useEffect(() => {
    let active = true;
    void getCachedCatalogSnapshot().then((cached) => {
      if (!active || !cached || cached.length === 0) return;
      setCatalog((prev) => {
        const existingMap = new Map(prev.map((item) => [item.goodsId, item]));
        let changed = false;
        const merged = [...prev];
        cached.forEach((cachedItem) => {
          const existing = existingMap.get(cachedItem.goodsId);
          if (!existing) {
            merged.push(cachedItem);
            changed = true;
          } else if (
            !existing.variantPrices &&
            cachedItem.variantPrices &&
            Object.keys(cachedItem.variantPrices).length > 0
          ) {
            const idx = merged.findIndex((x) => x.goodsId === cachedItem.goodsId);
            if (idx >= 0) {
              merged[idx] = { ...existing, variantPrices: cachedItem.variantPrices };
              changed = true;
            }
          }
        });
        return changed ? merged : prev;
      });
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => writeStorage(STORAGE_KEYS.coupons, coupons), [coupons]);
  useEffect(() => writeStorage(STORAGE_KEYS.user, user), [user]);
  useEffect(() => writeStorage(STORAGE_KEYS.customers, customers), [customers]);
  useEffect(() => writeStorage(STORAGE_KEYS.reviews, reviews), [reviews]);
  useEffect(() => writeStorage(STORAGE_KEYS.walletBalance, walletBalanceSar), [walletBalanceSar]);
  useEffect(() => writeStorage(STORAGE_KEYS.walletMovements, walletMovements), [walletMovements]);
  useEffect(() => writeStorage(STORAGE_KEYS.walletWithdrawals, walletWithdrawals), [walletWithdrawals]);
  useEffect(() => {
    try {
      if (window.localStorage.getItem('seloo_sim_seed_v2') === '1') return;
      // Align both primary managers and sample refunds once without discarding custom user orders
      setTeamMembers((prev) => {
        const hasSupport = prev.some((m) => m.email.toLowerCase() === 'support@yemenseloo.shop');
        const hasCourier = prev.some((m) => m.email.toLowerCase() === 'courier@yemenseloo.shop');
        const upgraded = prev.map((m) =>
          isPrimaryManagerEmail(m.email)
            ? {
                ...m,
                role: 'manager' as const,
                isPrimaryManager: true,
                isSharedAccount: false,
              }
            : m,
        );
        const extras: TeamMember[] = [];
        if (!hasSupport) {
          extras.push(INITIAL_TEAM_MEMBERS[2]);
        }
        if (!hasCourier) {
          extras.push(INITIAL_TEAM_MEMBERS[INITIAL_TEAM_MEMBERS.length - 1]);
        }
        return extras.length > 0 ? [...upgraded, ...extras] : upgraded;
      });
      setOrders((prev) =>
        prev.map((ord) => {
          if ((ord.refunds?.length ?? 0) > 0) return ord;
          const seedMatch = INITIAL_ORDERS.find((s) => s.id === ord.id);
          if (seedMatch && seedMatch.refunds && seedMatch.refunds.length > 0) {
            return { ...ord, refunds: seedMatch.refunds };
          }
          return ord;
        }),
      );
      window.localStorage.setItem('seloo_sim_seed_v2', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => writeStorage(STORAGE_KEYS.teamMembers, teamMembers), [teamMembers]);
  useEffect(() => writeStorage(STORAGE_KEYS.addresses, addresses), [addresses]);
  useEffect(() => writeStorage(STORAGE_KEYS.orders, orders), [orders]);
  useEffect(() => writeStorage(STORAGE_KEYS.ksaCarriers, ksaCarriers), [ksaCarriers]);
  useEffect(() => writeStorage(STORAGE_KEYS.ksaTrips, ksaTrips), [ksaTrips]);
  useEffect(
    () => writeStorage(STORAGE_KEYS.accountingExpenses, accountingExpenses),
    [accountingExpenses],
  );
  useEffect(() => writeStorage(STORAGE_KEYS.notifications, notifications), [notifications]);
  useEffect(() => writeStorage(STORAGE_KEYS.supportThreads, supportThreads), [supportThreads]);
  useEffect(
    () => writeStorage(STORAGE_KEYS.supportQueryLogs, supportQueryLogs),
    [supportQueryLogs],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.aiFaqSuggestions, aiFaqSuggestions),
    [aiFaqSuggestions],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.aiFaqTrendSummary, aiFaqTrendSummary),
    [aiFaqTrendSummary],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.customGuideFaqs, customGuideFaqs),
    [customGuideFaqs],
  );
  useEffect(
    () => writeStorage(STORAGE_KEYS.faqUsageCounts, faqUsageCounts),
    [faqUsageCounts],
  );

  // Cross-tab realtime sync so testing Customer in Tab 1 & Support Agent in Tab 2 updates live
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS.supportThreads && e.newValue) {
        try {
          setSupportThreads(JSON.parse(e.newValue) as SupportThread[]);
        } catch {
          // ignore
        }
      }
      if (e.key === STORAGE_KEYS.orders && e.newValue) {
        try {
          setOrders((JSON.parse(e.newValue) as Order[]).map(normalizeOrder));
        } catch {
          // ignore
        }
      }
      if (e.key === STORAGE_KEYS.customGuideFaqs && e.newValue) {
        try {
          setCustomGuideFaqs(JSON.parse(e.newValue) as GuideFaqItem[]);
        } catch {
          // ignore
        }
      }
      if (e.key === STORAGE_KEYS.supportQueryLogs && e.newValue) {
        try {
          setSupportQueryLogs(JSON.parse(e.newValue) as SupportQueryLog[]);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const appendAuditLog = useCallback(
    (
      actionAr: string,
      entityType: AuditLogEntry['entityType'],
      entityId: string,
      details: string,
      entityRef?: string,
    ) => {
      const entry: AuditLogEntry = {
        id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        action: actionAr,
        entityType,
        entityId,
        entityLabel: entityRef || entityId,
        reason: details,
        actorName: `${user.firstName} ${user.lastName}`.trim() || user.email,
        actorRole: user.role,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 250));
    },
    [user.email, user.firstName, user.lastName, user.role],
  );

  const setCurrency = useCallback(
    (c: AppCurrency) => {
      setCurrencyState(c);
      const label =
        c === 'sar'
          ? 'ريال سعودي (SAR)'
          : c === 'usd'
          ? `دولار أمريكي (USD · ${settings.sarPerUsd || 3.75} ر.س)`
          : c === 'north'
          ? `ريال يمني (شمال · ${settings.rateNorth})`
          : `ريال يمني (جنوب · ${settings.rateSouth})`;
      showToast(`تم تغيير العملة إلى ${label}`, 'info');
    },
    [settings.rateNorth, settings.rateSouth, settings.sarPerUsd, showToast],
  );

  const setLanguage = useCallback(
    (lang: AppLanguage) => {
      setLanguageState(lang);
      showToast(
        lang === 'ar' ? 'تم التبديل إلى اللغة العربية' : 'Switched language to English',
        'info',
      );
    },
    [showToast],
  );

  const openSubView = useCallback((view: SubViewKey) => setSubView(view), []);
  const closeSubView = useCallback(() => setSubView(null), []);
  const openOrderDetail = useCallback((orderId: string) => {
    setSelectedOrderId(orderId);
    setSubView('orderDetail');
  }, []);

  const startEditingCartLine = useCallback((lineId: string) => {
    setEditingCartLineId(lineId);
    setSubView(null);
    setActiveTab('store');
  }, []);

  const clearEditingCartLine = useCallback(() => setEditingCartLineId(null), []);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  );

  const cartQuote = useMemo(
    () => calculateCartQuote(cartItems, currency, settings),
    [cartItems, currency, settings],
  );

  const commissionInfo = useMemo<CommissionInfo | null>(() => {
    if (!commissionApproved || commissionPerPieceSar <= 0 || cartCount === 0) return null;
    const rate = rateForCurrency(currency, settings);
    const totalSar = roundMoney(commissionPerPieceSar * cartCount, 'sar');
    const totalLocal = roundMoney(totalSar * rate, currency);
    return {
      perPieceSar: commissionPerPieceSar,
      totalPieces: cartCount,
      totalSar,
      totalLocal,
      approved: true,
    };
  }, [commissionApproved, commissionPerPieceSar, cartCount, currency, settings]);

  const setCommissionPerPieceSar = useCallback((val: number) => {
    setCommissionPerPieceState(Math.max(0, val));
  }, []);

  const approveCommission = useCallback(() => {
    if (commissionPerPieceSar > 0) {
      setCommissionApproved(true);
      showToast('تم اعتماد عمولة المندوب على السلة', 'success');
    }
  }, [commissionPerPieceSar, showToast]);

  const clearCommission = useCallback(() => {
    setCommissionPerPieceState(0);
    setCommissionApproved(false);
    showToast('تم مسح العمولة', 'info');
  }, [showToast]);

  const addToCart = useCallback(
    (input: {
      goodsId: string;
      title: string;
      imageUrl: string;
      sourceUrl: string;
      sourcePrice: number;
      quantity: number;
      color?: string;
      size?: string;
      options?: Record<string, string>;
      nonRefundable?: boolean;
      variantPrices?: Record<string, number>;
    }) => {
      const qty = Math.min(
        SELOO_CONFIG.maxQuantityPerLine,
        Math.max(1, Math.round(input.quantity || 1)),
      );
      const color = (input.color || '').trim();
      const size = (input.size || '').trim();
      const catalogProduct = catalog.find((p) => p.goodsId === input.goodsId);
      const catalogFlag = catalogProduct?.nonRefundable ?? false;
      const isNonRefundable = Boolean(input.nonRefundable || catalogFlag);
      const mergedVariantPrices =
        input.variantPrices && Object.keys(input.variantPrices).length > 0
          ? input.variantPrices
          : catalogProduct?.variantPrices;
      const resolvedSizePrice =
        size && mergedVariantPrices && mergedVariantPrices[size] && mergedVariantPrices[size] > 0
          ? mergedVariantPrices[size]
          : input.sourcePrice;

      const safeImg = sanitizeImageUrl(input.imageUrl);
      const safeSrcUrl = sanitizeExternalUrl(input.sourceUrl);

      setCartItems((prev) => {
        if (editingCartLineId) {
          const idx = prev.findIndex((x) => x.lineId === editingCartLineId);
          if (idx !== -1) {
            const copy = [...prev];
            copy[idx] = {
              ...copy[idx],
              goodsId: input.goodsId,
              title: input.title || copy[idx].title,
              imageUrl: safeImg || copy[idx].imageUrl,
              sourceUrl: safeSrcUrl || copy[idx].sourceUrl,
              sourcePrice: resolvedSizePrice > 0 ? resolvedSizePrice : copy[idx].sourcePrice,
              quantity: qty,
              color,
              size,
              options: input.options ?? copy[idx].options,
              nonRefundable: isNonRefundable || copy[idx].nonRefundable,
              variantPrices: mergedVariantPrices ?? copy[idx].variantPrices,
            };
            return copy;
          }
        }

        const existingIdx = prev.findIndex(
          (x) =>
            x.goodsId === input.goodsId &&
            x.color.trim() === color &&
            x.size.trim() === size,
        );

        if (existingIdx !== -1) {
          const copy = [...prev];
          const nextQty = Math.min(
            SELOO_CONFIG.maxQuantityPerLine,
            copy[existingIdx].quantity + qty,
          );
          copy[existingIdx] = {
            ...copy[existingIdx],
            quantity: nextQty,
            sourcePrice: resolvedSizePrice > 0 ? resolvedSizePrice : copy[existingIdx].sourcePrice,
            imageUrl: copy[existingIdx].imageUrl || safeImg,
            nonRefundable: isNonRefundable || copy[existingIdx].nonRefundable,
            variantPrices: mergedVariantPrices ?? copy[existingIdx].variantPrices,
            addedAt: copy[existingIdx].addedAt || new Date().toISOString(),
          };
          return copy;
        }

        if (prev.length >= SELOO_CONFIG.maxLinesPerCart) return prev;

        const lineId = `ln_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        return [
          ...prev,
          {
            lineId,
            goodsId: input.goodsId,
            title: input.title,
            imageUrl: safeImg,
            sourceUrl: safeSrcUrl || `https://m.shein.com/ar/pdsearch/${input.goodsId}/`,
            sourcePrice: resolvedSizePrice,
            sourceCurrency: 'SAR',
            quantity: qty,
            color,
            size,
            options: input.options ?? {},
            sourceStore: 'SHEIN',
            sku: `SH-${input.goodsId}${size ? `-${size}` : ''}`,
            variantId: '',
            nonRefundable: isNonRefundable,
            variantPrices: mergedVariantPrices,
            addedAt: new Date().toISOString(),
          },
        ];
      });

      if (editingCartLineId) {
        setEditingCartLineId(null);
        showToast('تم تحديث المنتج في السلة', 'success');
        setActiveTab('cart');
      } else {
        showToast('تمت إضافة المنتج إلى السلة', 'success');
      }
    },
    [catalog, editingCartLineId, showToast],
  );

  const updateCartQuantity = useCallback(
    (lineId: string, quantity: number) => {
      if (quantity < 1 || quantity > SELOO_CONFIG.maxQuantityPerLine) {
        showToast(`الكمية يجب أن تكون بين 1 و ${SELOO_CONFIG.maxQuantityPerLine}`, 'error');
        return;
      }
      setCartItems((prev) =>
        prev.map((item) => (item.lineId === lineId ? { ...item, quantity } : item)),
      );
    },
    [showToast],
  );

  const updateCartLineVariant = useCallback(
    (lineId: string, color: string, size: string) => {
      const nextColor = color.trim();
      const nextSize = size.trim();
      let priceUpdatedTo: number | null = null;
      setCartItems((prev) =>
        prev.map((item) => {
          if (item.lineId !== lineId) return item;
          const catMatch = catalog.find((p) => p.goodsId === item.goodsId);
          const vMap =
            item.variantPrices && Object.keys(item.variantPrices).length > 0
              ? item.variantPrices
              : catMatch?.variantPrices;
          const variantPrice = nextSize && vMap ? vMap[nextSize] : undefined;
          const resolvedPrice =
            variantPrice && variantPrice > 0
              ? variantPrice
              : nextSize !== item.size && catMatch?.priceSar && !vMap
              ? item.sourcePrice
              : item.sourcePrice;
          if (resolvedPrice > 0 && Math.abs(resolvedPrice - item.sourcePrice) > 0.05) {
            priceUpdatedTo = resolvedPrice;
          }
          return {
            ...item,
            color: nextColor,
            size: nextSize,
            sourcePrice: resolvedPrice,
            variantPrices: vMap ?? item.variantPrices,
            sku: `SH-${item.goodsId}${nextSize ? `-${nextSize}` : ''}`,
          };
        }),
      );
      if (priceUpdatedTo !== null) {
        showToast(
          `تم تحديث اللون والمقاس وضبط سعر المقاس الجديد (${Number(priceUpdatedTo).toFixed(2)} ر.س) ✓`,
          'success',
        );
      } else {
        showToast('تم تحديث اللون والمقاس في السلة ✓', 'success');
      }
    },
    [catalog, showToast],
  );

  const removeCartLine = useCallback(
    (lineId: string) => {
      setCartItems((prev) => prev.filter((item) => item.lineId !== lineId));
      showToast('تم حذف المنتج من السلة', 'info');
    },
    [showToast],
  );

  const removeCartLines = useCallback(
    (lineIds: string[]) => {
      const set = new Set(lineIds);
      setCartItems((prev) => prev.filter((item) => !set.has(item.lineId)));
      showToast(`تم حذف ${lineIds.length} منتج`, 'info');
    },
    [showToast],
  );

  const clearCart = useCallback(() => setCartItems([]), []);

  const loadSharedCartFromUrl = useCallback(
    (rawUrlOrToken: string): boolean => {
      const parsedItems = parseFullCartShareUrl(rawUrlOrToken);
      if (!parsedItems || parsedItems.length === 0) return false;
      const enriched = parsedItems.map((item) => {
        const match = catalog.find((p) => p.goodsId === item.goodsId);
        return match && !item.imageUrl ? { ...item, imageUrl: match.imageUrl } : item;
      });
      setCartItems(enriched);
      setSubView(null);
      setActiveTab('cart');
      showToast(`تم استعادة رابط السلة كاملة (${enriched.length} منتج) بنجاح ✓`, 'success');
      return true;
    },
    [catalog, showToast],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (initialSharedCart && initialSharedCart.length > 0) {
      setSubView(null);
      setActiveTab('cart');
      showToast(`تم فتح السلة كاملة (${initialSharedCart.length} منتج) بنجاح ✓`, 'success');
      const params = new URLSearchParams(window.location.search);
      params.delete('cart');
      params.delete('d');
      const nextSearch = params.toString();
      const nextHash =
        window.location.hash.includes('cart=') || window.location.hash.includes('d=')
          ? ''
          : window.location.hash;
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
      window.history.replaceState({}, '', nextUrl);
    }

    const handleUrlChange = () => {
      const target = extractCartLocationTarget();
      if (!target) return;
      const ok = loadSharedCartFromUrl(target);
      if (ok) {
        const params = new URLSearchParams(window.location.search);
        params.delete('cart');
        params.delete('d');
        const nextSearch = params.toString();
        const nextHash =
          window.location.hash.includes('cart=') || window.location.hash.includes('d=')
            ? ''
            : window.location.hash;
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
        window.history.replaceState({}, '', nextUrl);
      }
    };

    window.addEventListener('hashchange', handleUrlChange);
    window.addEventListener('popstate', handleUrlChange);
    return () => {
      window.removeEventListener('hashchange', handleUrlChange);
      window.removeEventListener('popstate', handleUrlChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const importSheinUrl = useCallback(
    async (rawText: string, fallbackPrice = 65): Promise<boolean> => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        showToast('أدخل رابط السلة أو رابط منتج SHEIN أولاً', 'error');
        return false;
      }
      const isCartLikeUrl =
        trimmed.includes('d=') ||
        trimmed.includes('cart=') ||
        /[?&#]shc=/i.test(trimmed) ||
        /^z[A-Za-z0-9\-_]{10,}$/.test(trimmed) ||
        /tinyurl\.com|is\.gd|bit\.ly|t\.co|rb\.gy|surl\.li|onelink\.me|onelink\.shein\.com|shein\.top|shein\.co/i.test(
          trimmed,
        ) ||
        (/shein\.com/i.test(trimmed) && /cart|share|bag|wishlist|collection/i.test(trimmed));

      if (isCartLikeUrl) {
        if (loadSharedCartFromUrl(trimmed)) return true;
        if (!isOnline) {
          registerRetryAction('استيراد سلة SHEIN', () => importSheinUrl(rawText, fallbackPrice));
          showToast('لا يوجد اتصال بالإنترنت لاستيراد الرابط من الخادم', 'error');
          return false;
        }
        const resolvedItems = await resolveSharedCartFromAnyUrl(trimmed);
        if (resolvedItems && resolvedItems.length > 0) {
          const capped = resolvedItems.slice(0, SELOO_CONFIG.maxLinesPerCart);
          const enriched = capped.map((item) => {
            const match = catalog.find((p) => p.goodsId === item.goodsId);
            return match
              ? {
                  ...item,
                  imageUrl: item.imageUrl || match.imageUrl,
                  variantPrices: item.variantPrices ?? match.variantPrices,
                }
              : item;
          });
          setCartItems(enriched);
          setSubView(null);
          setActiveTab('cart');
          showToast(`تم استيراد سلة كاملة (${enriched.length} منتج) بنجاح ✓`, 'success');
          return true;
        }
      }

      // Single SHEIN link (full or shortened): try server extractor first for real title/image/price/variantPrices
      let resolvedSheinUrl = trimmed;
      interface SheinServerProduct {
        goodsId?: string;
        title?: string;
        titleAr?: string;
        imageUrl?: string;
        priceSar?: number;
        colors?: string[];
        sizes?: string[];
        variantPrices?: Record<string, number>;
        productUrl?: string;
      }
      let serverProduct = null as SheinServerProduct | null;
      if (/^https?:\/\//i.test(trimmed) && isOnline) {
        try {
          const res = await fetch('/api/shein-product', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: trimmed }),
          });
          const data = (await res.json()) as { ok?: boolean; product?: SheinServerProduct };
          if (res.ok && data.ok && data.product) {
            serverProduct = data.product;
            resolvedSheinUrl = data.product.productUrl || trimmed;
          }
        } catch {
          // fallback to local parser / IndexedDB cache
        }
      }

      const parsed = parseSheinProductUrl(resolvedSheinUrl);
      const goodsId = serverProduct?.goodsId || parsed?.goodsId || '';
      if (!goodsId) {
        showToast('لم يتم التعرف على رابط أو رمز منتج SHEIN صالح', 'error');
        return false;
      }

      const cachedVariant = await getCachedSheinVariant(goodsId);
      const catalogMatch = catalog.find((p) => p.goodsId === goodsId);

      const mergedVariantPrices =
        serverProduct?.variantPrices && Object.keys(serverProduct.variantPrices).length > 0
          ? serverProduct.variantPrices
          : catalogMatch?.variantPrices ?? cachedVariant?.variantPrices;

      const pickedColor =
        catalogMatch?.colors[0] ||
        serverProduct?.colors?.[0] ||
        cachedVariant?.colors?.[0] ||
        '';
      const pickedSize =
        catalogMatch?.sizes[0] ||
        serverProduct?.sizes?.[0] ||
        cachedVariant?.sizes?.[0] ||
        '';

      const basePriceSar =
        serverProduct?.priceSar && serverProduct.priceSar > 0
          ? serverProduct.priceSar
          : catalogMatch?.priceSar ?? cachedVariant?.priceSar ?? fallbackPrice;
      const pickedPrice =
        (pickedSize && mergedVariantPrices?.[pickedSize]) || basePriceSar;

      const resolvedTitle =
        serverProduct?.titleAr ||
        serverProduct?.title ||
        catalogMatch?.titleAr ||
        cachedVariant?.titleAr ||
        parsed?.suggestedTitle ||
        `منتج SHEIN #${goodsId}`;

      const resolvedImage = sanitizeImageUrl(
        serverProduct?.imageUrl || catalogMatch?.imageUrl || cachedVariant?.imageUrl || '',
      );
      const resolvedUrl =
        sanitizeExternalUrl(
          serverProduct?.productUrl ||
            catalogMatch?.productUrl ||
            cachedVariant?.productUrl ||
            parsed?.productUrl ||
            resolvedSheinUrl,
        ) || `https://m.shein.com/ar/pdsearch/${goodsId}/`;

      void saveCachedSheinVariant({
        goodsId,
        titleAr: resolvedTitle,
        imageUrl: resolvedImage,
        priceSar: basePriceSar,
        colors:
          serverProduct?.colors && serverProduct.colors.length > 0
            ? serverProduct.colors
            : catalogMatch?.colors || [],
        sizes:
          serverProduct?.sizes && serverProduct.sizes.length > 0
            ? serverProduct.sizes
            : catalogMatch?.sizes || [],
        variantPrices: mergedVariantPrices,
        productUrl: resolvedUrl,
      });

      addToCart({
        goodsId,
        title: resolvedTitle,
        imageUrl: resolvedImage,
        sourceUrl: resolvedUrl,
        sourcePrice: pickedPrice,
        quantity: 1,
        color: pickedColor,
        size: pickedSize,
        nonRefundable: catalogMatch?.nonRefundable ?? false,
        variantPrices: mergedVariantPrices,
      });
      return true;
    },
    [addToCart, catalog, isOnline, loadSharedCartFromUrl, registerRetryAction, showToast],
  );

  const refreshCartPricesFromShein = useCallback(async (): Promise<{
    updatedCount: number;
    priceDiffCount: number;
    oldTotalSar: number;
    newTotalSar: number;
  }> => {
    if (cartItems.length === 0) {
      showToast('السلة فارغة — أضف منتجات أولاً لمزامنة أسعارها', 'info');
      return { updatedCount: 0, priceDiffCount: 0, oldTotalSar: 0, newTotalSar: 0 };
    }
    if (!isOnline) {
      registerRetryAction('مزامنة أسعار السلة', () => refreshCartPricesFromShein());
      showToast('لا يوجد اتصال بالإنترنت — أعد المحاولة بعد عودة الاتصال', 'error');
      return { updatedCount: 0, priceDiffCount: 0, oldTotalSar: 0, newTotalSar: 0 };
    }
    setCartSyncBusy(true);
    try {
      const now = new Date().toISOString();
      const oldTotalSar = roundMoney(
        cartItems.reduce((sum, it) => sum + it.sourcePrice * it.quantity, 0),
        'sar',
      );
      let updatedCount = 0;
      let priceDiffCount = 0;

      const batchInputs = cartItems.map((item) => {
        if (item.sourceUrl && /^https?:\/\//i.test(item.sourceUrl)) return item.sourceUrl;
        return item.goodsId || item.title;
      });
      const batchResults = await fetchSheinProductsBatch(batchInputs, true);

      const updatedLines = await Promise.all(
        cartItems.map(async (item, idx) => {
          const catMatch = catalog.find((c) => c.goodsId === item.goodsId);
          const cached = await getCachedSheinVariant(item.goodsId);
          const liveRes = batchResults[idx];
          const liveProd = liveRes?.ok && liveRes.product ? liveRes.product : null;

          let nextPrice = item.sourcePrice;
          let nextOriginalPriceSar = item.originalPriceSar;
          let nextTitle = item.title;
          let nextImg = item.imageUrl;
          let nextVariantPrices =
            item.variantPrices ?? catMatch?.variantPrices ?? cached?.variantPrices;
          let changed = false;

          if (liveProd) {
            if (liveProd.variantPrices && Object.keys(liveProd.variantPrices).length > 0) {
              nextVariantPrices = liveProd.variantPrices;
            }
            const liveVariantPrice =
              item.size && nextVariantPrices?.[item.size]
                ? nextVariantPrices[item.size]
                : liveProd.priceSar ?? 0;

            if (liveVariantPrice > 0) {
              if (liveProd.retailPriceSar && liveProd.retailPriceSar > liveVariantPrice + 0.2) {
                nextOriginalPriceSar = liveProd.retailPriceSar;
              } else if (item.sourcePrice > liveVariantPrice + 0.2) {
                nextOriginalPriceSar = Math.max(
                  item.originalPriceSar || 0,
                  item.sourcePrice,
                );
              }
              if (Math.abs(liveVariantPrice - item.sourcePrice) > 0.05) {
                nextPrice = liveVariantPrice;
                priceDiffCount += 1;
                changed = true;
              }
            }

            const liveTitle = liveProd.titleAr;
            if (liveTitle && (!nextTitle || nextTitle.startsWith('منتج SHEIN'))) {
              nextTitle = liveTitle;
              changed = true;
            }
            if (liveProd.imageUrl && (!nextImg || nextImg.includes('/assets/'))) {
              nextImg = sanitizeImageUrl(liveProd.imageUrl);
              changed = true;
            }

            void saveCachedSheinVariant({
              goodsId: item.goodsId || liveProd.goodsId,
              titleAr: nextTitle,
              imageUrl: nextImg,
              priceSar: liveProd.priceSar || nextPrice,
              colors: liveProd.colors || catMatch?.colors || [],
              sizes: liveProd.sizes || catMatch?.sizes || [],
              variantPrices: nextVariantPrices,
              productUrl: liveProd.productUrl || item.sourceUrl,
            });
          } else {
            // Offline/fallback check: use catalog or cached variant price if size differs
            if (!nextImg && catMatch?.imageUrl) {
              nextImg = catMatch.imageUrl;
              changed = true;
            }
            if (catMatch) {
              const catVariantPrice =
                item.size && catMatch.variantPrices?.[item.size]
                  ? catMatch.variantPrices[item.size]
                  : catMatch.priceSar;
              if (catVariantPrice > 0 && Math.abs(catVariantPrice - item.sourcePrice) > 0.05) {
                if (item.sourcePrice > catVariantPrice + 0.2) {
                  nextOriginalPriceSar = Math.max(
                    item.originalPriceSar || 0,
                    item.sourcePrice,
                  );
                }
                nextPrice = catVariantPrice;
                priceDiffCount += 1;
                changed = true;
              }
            }
          }

          if (changed) updatedCount += 1;
          return {
            ...item,
            sourcePrice: nextPrice,
            originalPriceSar: nextOriginalPriceSar,
            title: nextTitle,
            imageUrl: nextImg,
            variantPrices: nextVariantPrices,
            priceSource:
              item.priceSource === 'app_live'
                ? ('app_live' as const)
                : liveProd
                ? ('web_estimated' as const)
                : item.priceSource,
            lastSyncedAt: now,
          };
        }),
      );

      const newTotalSar = roundMoney(
        updatedLines.reduce((sum, it) => sum + it.sourcePrice * it.quantity, 0),
        'sar',
      );

      setCartItems(updatedLines);
      if (priceDiffCount > 0) {
        const droppedText =
          newTotalSar < oldTotalSar - 0.1
            ? ` (انخفض الإجمالي من ${oldTotalSar.toFixed(2)} إلى ${newTotalSar.toFixed(2)} ر.س)`
            : newTotalSar > oldTotalSar + 0.1
            ? ` (تغيّر الإجمالي من ${oldTotalSar.toFixed(2)} إلى ${newTotalSar.toFixed(2)} ر.س)`
            : '';
        showToast(
          `تمت مزامنة ${priceDiffCount} قطعة وفق السعر الفعلي بـ SHEIN${droppedText} ✓`,
          'success',
        );
      } else {
        showToast(
          `تم فحص ${cartItems.length} قطعة — الأسعار مطابقة لآخر خصومات SHEIN (${newTotalSar.toFixed(2)} ر.س) ✓`,
          'success',
        );
      }
      return { updatedCount, priceDiffCount, oldTotalSar, newTotalSar };
    } finally {
      setCartSyncBusy(false);
    }
  }, [cartItems, catalog, isOnline, registerRetryAction, showToast]);

  const syncOrderRealPricesAndStock = useCallback(
    async (orderId: string) => {
      if (!isOnline) {
        registerRetryAction('مزامنة أسعار وتوفر الطلب', () => syncOrderRealPricesAndStock(orderId));
        showToast('لا يوجد اتصال بالإنترنت لمزامنة الطلب مع الخادم', 'error');
        return null;
      }
      const targetOrder = orders.find((o) => o.id === orderId);
      if (!targetOrder) return null;

      const inputs = targetOrder.items.map(
        (it) => it.productUrl || (it.goodsId ? `https://m.shein.com/ar/pdsearch/${it.goodsId}/` : it.title),
      );
      const results = await fetchSheinProductsBatch(inputs, true);

      let diffsCount = 0;
      let unavailableCount = 0;
      const oldTotalSar = roundMoney(
        targetOrder.items.reduce((s, it) => s + it.unitPriceSar * it.qty, 0),
        'sar',
      );
      let newTotalSarRaw = 0;
      const diffLines: string[] = [];

      targetOrder.items.forEach((it, idx) => {
        const res = results[idx];
        const prod = res?.ok && res.product ? res.product : null;
        if (!prod) {
          unavailableCount += 1;
          newTotalSarRaw += it.unitPriceSar * it.qty;
          diffLines.push(`• ${it.title}: تعذر التحقق من التوفر أو نفدت الكمية`);
          return;
        }
        const liveSar =
          it.size && prod.variantPrices?.[it.size]
            ? prod.variantPrices[it.size]
            : prod.priceSar > 0
            ? prod.priceSar
            : it.unitPriceSar;
        newTotalSarRaw += liveSar * it.qty;
        if (Math.abs(liveSar - it.unitPriceSar) > 0.25) {
          diffsCount += 1;
          diffLines.push(
            `• ${it.title}: ${it.unitPriceSar.toFixed(2)} ⬅️ ${liveSar.toFixed(2)} ر.س`,
          );
        }
      });

      const newTotalSar = roundMoney(newTotalSarRaw, 'sar');
      const summaryText =
        diffsCount === 0 && unavailableCount === 0
          ? `تم فحص جميع القطع (${targetOrder.items.length}) — الأسعار والتوفر مطابقة لـ SHEIN (${newTotalSar.toFixed(2)} ر.س) ✓`
          : `نتيجة المزامنة: ${diffsCount} فروقات أسعار · ${unavailableCount} غير مؤكد التوفر (من ${oldTotalSar.toFixed(2)} إلى ${newTotalSar.toFixed(2)} ر.س)`;

      const now = new Date().toISOString();
      const notif: CustomerNotification = {
        id: `notif_sync_${orderId}_${Date.now().toString(36)}`,
        type: 'alert',
        orderId: targetOrder.id,
        orderNo: targetOrder.orderNo,
        receiptNo: 'SYNC',
        titleAr:
          diffsCount > 0 || unavailableCount > 0
            ? `تحديث أسعار وتوفر قطع الطلب #${targetOrder.orderNo}`
            : `الطلب #${targetOrder.orderNo} مطابق لأسعار وتوفر SHEIN`,
        messageAr: diffLines.length > 0 ? `${summaryText}\n${diffLines.slice(0, 4).join('\n')}` : summaryText,
        amountPaidLocal: 0,
        remainingAfterLocal: targetOrder.remainingLocal,
        currency: targetOrder.currency,
        proofUrl: '',
        note: 'مزامنة مباشرة مع شي إن',
        createdAt: now,
        read: false,
      };
      setNotifications((prev) => [notif, ...prev]);

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== orderId
            ? o
            : {
                ...o,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    labelAr: 'مزامنة الأسعار والتوفر من SHEIN',
                    note: summaryText,
                    at: now,
                  },
                ],
              },
        ),
      );

      showToast(summaryText, diffsCount > 0 || unavailableCount > 0 ? 'info' : 'success');
      return { diffsCount, unavailableCount, oldTotalSar, newTotalSar, summaryText };
    },
    [isOnline, orders, registerRetryAction, showToast],
  );

  const updateSettings = useCallback(
    (next: AppSettings) => {
      setSettings(next);
      appendAuditLog(
        'تعديل أسعار الصرف والإعدادات',
        'settings',
        'app_settings',
        `صرف SAR: شمال ${next.rateNorth} / جنوب ${next.rateSouth} · USD=${next.sarPerUsd} SAR (شمال ${next.usdRateNorth} / جنوب ${next.usdRateSouth})`,
        'APP-SETTINGS',
      );
      showToast('تم حفظ الإعدادات وتطبيق الأسعار والحدود الجديدة فوراً ✓', 'success');
    },
    [appendAuditLog, showToast],
  );

  const saveCatalogProduct = useCallback(
    (product: CatalogProduct) => {
      const classified = classifyImportedProduct(
        product.titleAr,
        product.productUrl,
        product.categoryAr || 'فساتين',
      );
      setCatalog((prev) => {
        const idx = prev.findIndex((p) => p.goodsId === product.goodsId);
        if (idx >= 0) {
          const prevItem = prev[idx];
          const copy = [...prev];
          let enriched: CatalogProduct = {
            ...product,
            brandName: product.brandName || prevItem.brandName || classified.brandName,
            categoryAr: product.categoryAr || classified.categoryAr,
          };
          if (prevItem.priceSar > 0 && product.priceSar < prevItem.priceSar) {
            const origSar =
              prevItem.originalPriceSar && prevItem.originalPriceSar > product.priceSar
                ? prevItem.originalPriceSar
                : prevItem.priceSar;
            const discPct = Math.max(
              1,
              Math.round(((origSar - product.priceSar) / origSar) * 100),
            );
            enriched = {
              ...enriched,
              originalPriceSar: enriched.originalPriceSar ?? origSar,
              discountPercent: enriched.discountPercent ?? discPct,
            };
          }
          copy[idx] = enriched;
          return copy;
        }
        return [
          {
            ...product,
            brandName: product.brandName || classified.brandName,
            categoryAr: product.categoryAr || classified.categoryAr,
          },
          ...prev,
        ];
      });
      showToast('تم حفظ المنتج في الكتالوج', 'success');
    },
    [showToast],
  );

  const toggleCatalogProduct = useCallback((goodsId: string) => {
    setCatalog((prev) =>
      prev.map((p) => (p.goodsId === goodsId ? { ...p, active: !p.active } : p)),
    );
  }, []);

  const deleteCatalogProduct = useCallback(
    (goodsId: string) => {
      setCatalog((prev) => prev.filter((p) => p.goodsId !== goodsId));
      showToast('تم حذف المنتج من الكتالوج', 'info');
    },
    [showToast],
  );

  const isFollowingProduct = useCallback(
    (goodsId: string) => followedProducts.some((f) => f.goodsId === goodsId),
    [followedProducts],
  );

  const toggleFollowProduct = useCallback(
    (product: CatalogProduct) => {
      const exists = followedProducts.some((f) => f.goodsId === product.goodsId);
      if (exists) {
        setFollowedProducts((prev) => prev.filter((f) => f.goodsId !== product.goodsId));
        showToast(`تم إلغاء متابعة «${product.titleAr}»`, 'info');
      } else {
        const entry: FollowedProduct = {
          goodsId: product.goodsId,
          titleAr: product.titleAr,
          imageUrl: product.imageUrl,
          followedPriceSar: product.priceSar,
          lastNotifiedPriceSar: product.priceSar,
          lastNotifiedDiscountPct: product.discountPercent ?? 0,
          followedAt: new Date().toISOString(),
        };
        setFollowedProducts((prev) => [entry, ...prev]);
        showToast(
          `تمت متابعة «${product.titleAr}» — سيصلك إشعار فوري عند انخفاض السعر أو توفر خصم ✓`,
          'success',
        );
      }
    },
    [followedProducts, showToast],
  );

  const openCatalogProduct = useCallback((goodsId: string) => {
    setDeepLinkProductId(goodsId);
    setSubView(null);
    setActiveTab('catalog');
  }, []);

  const clearDeepLinkProductId = useCallback(() => {
    setDeepLinkProductId(null);
  }, []);

  // Automatically notify user when a followed catalog product drops in price or receives a discount
  useEffect(() => {
    if (followedProducts.length === 0 || catalog.length === 0) return;
    const rate = rateForCurrency(currency, settings);
    const updates: Array<{
      goodsId: string;
      nextPrice: number;
      nextDisc: number;
      title: string;
      msg: string;
      imageUrl: string;
    }> = [];

    followedProducts.forEach((f) => {
      const current = catalog.find((p) => p.goodsId === f.goodsId && p.active);
      if (!current) return;
      const lastPrice = f.lastNotifiedPriceSar ?? f.followedPriceSar;
      const lastDisc = f.lastNotifiedDiscountPct ?? 0;
      const curDisc = current.discountPercent ?? 0;
      const dropped = current.priceSar < lastPrice - 0.01;
      const newDiscount = curDisc > lastDisc;

      if (dropped || newDiscount) {
        const dropPct =
          curDisc > 0
            ? curDisc
            : lastPrice > 0
            ? Math.max(1, Math.round(((lastPrice - current.priceSar) / lastPrice) * 100))
            : 0;
        updates.push({
          goodsId: current.goodsId,
          nextPrice: current.priceSar,
          nextDisc: Math.max(curDisc, dropPct),
          title: `انخفاض سعر وخصم ${dropPct > 0 ? `${dropPct}%` : ''} على منتج تتابعه!`,
          msg: `${current.titleAr}: السعر الجديد ${formatMoney(current.priceSar * rate, currency)} بدلاً من ${formatMoney(lastPrice * rate, currency)}.`,
          imageUrl: current.imageUrl,
        });
      }
    });

    if (updates.length === 0) return;

    setFollowedProducts((prev) =>
      prev.map((f) => {
        const u = updates.find((item) => item.goodsId === f.goodsId);
        return u
          ? {
              ...f,
              lastNotifiedPriceSar: u.nextPrice,
              lastNotifiedDiscountPct: u.nextDisc,
            }
          : f;
      }),
    );

    const newNotifs: CustomerNotification[] = updates.map((u) => ({
      id: `notif_pd_${u.goodsId}_${Date.now().toString(36)}`,
      type: 'price_drop',
      orderId: '',
      orderNo: u.goodsId,
      receiptNo: 'DISCOUNT',
      titleAr: u.title,
      messageAr: u.msg,
      amountPaidLocal: 0,
      remainingAfterLocal: 0,
      currency,
      proofUrl: u.imageUrl,
      note: 'اضغط لفتح المنتج في كتالوج يمن سيلو والاستفادة من العرض.',
      createdAt: new Date().toISOString(),
      read: false,
    }));
    setNotifications((prev) => [...newNotifs, ...prev]);
    showToast(updates[0].title, 'success');
  }, [catalog, currency, followedProducts, settings, showToast]);

  // 24-Hour Abandoned Cart Automatic Reminder Calculation + Notification
  const abandonedCartReminder = useMemo<AbandonedCartReminder>(() => {
    if (cartItems.length === 0) {
      return {
        active: false,
        itemsCount: 0,
        unitsCount: 0,
        totalSar: 0,
        totalLocal: 0,
        hoursElapsed: 0,
        oldestItemAt: null,
        previewItems: [],
      };
    }
    const timestamps = cartItems
      .map((item) => (item.addedAt ? new Date(item.addedAt).getTime() : NaN))
      .filter((ts) => Number.isFinite(ts));
    const fallbackTs = cartUpdatedAt ? new Date(cartUpdatedAt).getTime() : NaN;
    const oldestTs =
      timestamps.length > 0
        ? Math.min(...timestamps)
        : Number.isFinite(fallbackTs)
        ? fallbackTs
        : nowTick;
    const hoursElapsed = Math.max(0, Math.floor((nowTick - oldestTs) / 3600000));
    const unitsCount = cartItems.reduce((s, c) => s + c.quantity, 0);
    const totalSar = roundMoney(
      cartItems.reduce((s, c) => s + c.sourcePrice * c.quantity, 0),
      'sar',
    );
    const rate = rateForCurrency(currency, settings);
    const totalLocal = roundMoney(totalSar * rate, currency);
    const active = hoursElapsed >= 24 && nowTick >= abandonedDismissedUntil;

    return {
      active,
      itemsCount: cartItems.length,
      unitsCount,
      totalSar,
      totalLocal,
      hoursElapsed,
      oldestItemAt: new Date(oldestTs).toISOString(),
      previewItems: cartItems.slice(0, 3),
    };
  }, [abandonedDismissedUntil, cartItems, cartUpdatedAt, currency, nowTick, settings]);

  useEffect(() => {
    if (cartItems.length === 0 || abandonedCartReminder.hoursElapsed < 24) return;
    const lastNotifiedAt = readStorage<number>(STORAGE_KEYS.abandonedCartNotifiedAt, 0);
    if (nowTick - lastNotifiedAt < 24 * 3600000) return;
    writeStorage(STORAGE_KEYS.abandonedCartNotifiedAt, nowTick);
    const notif: CustomerNotification = {
      id: `notif_cart24_${Date.now().toString(36)}`,
      type: 'alert',
      orderId: '',
      orderNo: 'CART-24H',
      receiptNo: 'REMINDER',
      titleAr: 'لديك منتجات في السلة بانتظار إكمال الشراء',
      messageAr: `مرّت ${abandonedCartReminder.hoursElapsed} ساعة على وجود ${abandonedCartReminder.unitsCount} قطعة في سلتك بقيمة ${formatMoney(abandonedCartReminder.totalLocal, currency)}. أكمل طلبك قبل نفاد الكمية.`,
      amountPaidLocal: 0,
      remainingAfterLocal: abandonedCartReminder.totalLocal,
      currency,
      proofUrl: cartItems[0]?.imageUrl || '',
      note: 'افتح السلة لإتمام الطلب الآن.',
      createdAt: new Date().toISOString(),
      read: false,
    };
    setNotifications((prev) => [notif, ...prev]);
  }, [
    abandonedCartReminder.hoursElapsed,
    abandonedCartReminder.totalLocal,
    abandonedCartReminder.unitsCount,
    cartItems,
    currency,
    nowTick,
  ]);

  const dismissAbandonedCartReminder = useCallback(() => {
    const until = Date.now() + 12 * 3600000;
    setAbandonedDismissedUntil(until);
    showToast('تم إخفاء تذكير السلة مؤقتاً', 'info');
  }, [showToast]);

  const findCoupon = useCallback(
    (code: string): Coupon | null => {
      const normalized = code.trim().toUpperCase();
      if (!normalized) return null;
      return coupons.find((c) => c.code.toUpperCase() === normalized) ?? null;
    },
    [coupons],
  );

  const saveCoupon = useCallback(
    (coupon: Coupon) => {
      const normalized = { ...coupon, code: coupon.code.trim().toUpperCase() };
      setCoupons((prev) => {
        const idx = prev.findIndex((c) => c.code === normalized.code);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = normalized;
          return copy;
        }
        return [normalized, ...prev];
      });
      showToast(`تم حفظ الكوبون ${normalized.code}`, 'success');
    },
    [showToast],
  );

  const toggleCoupon = useCallback((code: string) => {
    setCoupons((prev) =>
      prev.map((c) => (c.code === code ? { ...c, active: !c.active } : c)),
    );
  }, []);

  const isStaff = user.isSignedIn && user.role !== 'customer';
  const isPrimaryManager =
    user.isSignedIn &&
    user.role === 'manager' &&
    !user.isSharedAccount &&
    isPrimaryManagerEmail(user.email);
  const isMarketer = user.isSignedIn && (user.role === 'marketer' || user.role === 'manager');

  const marketerDiscountedGoodsIds = useMemo(
    () =>
      catalog
        .filter(
          (p) =>
            p.active &&
            ((p.discountPercent && p.discountPercent > 0) ||
              (p.originalPriceSar && p.originalPriceSar > p.priceSar)),
        )
        .map((p) => p.goodsId),
    [catalog],
  );

  // Automatic notification to Marketers when any product in their Yemen Seloo catalog gets a new discount
  useEffect(() => {
    if (!isMarketer || catalog.length === 0) return;
    const rate = rateForCurrency(currency, settings);
    const pendingNotifs: CustomerNotification[] = [];
    const nextSignatureMap: Record<string, string> = {};

    catalog.forEach((p) => {
      if (!p.active) return;
      const hasDiscount =
        (p.discountPercent && p.discountPercent > 0) ||
        (p.originalPriceSar && p.originalPriceSar > p.priceSar);
      if (!hasDiscount) return;
      const pct =
        p.discountPercent ||
        (p.originalPriceSar && p.originalPriceSar > p.priceSar
          ? Math.max(1, Math.round(((p.originalPriceSar - p.priceSar) / p.originalPriceSar) * 100))
          : 0);
      const sig = `${p.priceSar}_${pct}`;
      if (marketerNotifiedDiscounts[p.goodsId] === sig) return;
      nextSignatureMap[p.goodsId] = sig;
      pendingNotifs.push({
        id: `notif_mk_disc_${p.goodsId}_${Date.now().toString(36)}`,
        type: 'marketer_discount',
        orderId: '',
        orderNo: p.goodsId,
        receiptNo: `MK-${pct}%`,
        titleAr: `تنبيه للمسوّق: خصم جديد ${pct > 0 ? `${pct}%` : ''} على «${p.titleAr}»`,
        messageAr: `السعر الحالي في الكتالوج ${formatMoney(p.priceSar * rate, currency)} (${p.priceSar.toFixed(2)} ر.س) — افتح صفحة المسوّق لتحديث سعر البيع النهائي بسرعة.`,
        amountPaidLocal: 0,
        remainingAfterLocal: 0,
        currency,
        proofUrl: p.imageUrl,
        note: 'اضغط لفتح أداة تعديل السعر والهامش في صفحة المسوّق.',
        createdAt: new Date().toISOString(),
        read: false,
      });
    });

    if (pendingNotifs.length === 0) return;
    setMarketerNotifiedDiscounts((prev) => ({ ...prev, ...nextSignatureMap }));
    setNotifications((prev) => [...pendingNotifs, ...prev]);
  }, [catalog, currency, isMarketer, marketerNotifiedDiscounts, settings]);

  const scanMarketerCatalogDiscounts = useCallback(
    async (manual = true): Promise<number> => {
      if (marketerDiscountBusy) return 0;
      if (!isOnline) {
        if (manual) {
          registerRetryAction('فحص خصومات الكتالوج', () => scanMarketerCatalogDiscounts(true));
          showToast('لا يوجد اتصال بالإنترنت لفحص خصومات الخادم', 'error');
        }
        return 0;
      }
      setMarketerDiscountBusy(true);
      try {
        const rate = rateForCurrency(currency, settings);
        const candidates = catalog.filter((p) => p.active).slice(0, 12);
        let foundDiscounts = 0;
        const catalogUpdates = new Map<string, Partial<CatalogProduct>>();
        const freshNotifs: CustomerNotification[] = [];
        const sigUpdates: Record<string, string> = {};

        const batchInputs = candidates.map((p) =>
          p.productUrl && /shein/i.test(p.productUrl) ? p.productUrl : p.goodsId,
        );
        const batchResults = await fetchSheinProductsBatch(batchInputs, true);

        await Promise.all(
          candidates.map(async (prod, idx) => {
            // Check cached or live SHEIN source price
            let livePriceSar: number | null = null;
            const liveProd = batchResults[idx]?.ok ? batchResults[idx].product : null;
            if (liveProd?.priceSar && liveProd.priceSar > 0) {
              livePriceSar = liveProd.priceSar;
            } else {
              const cached = await getCachedSheinVariant(prod.goodsId);
              if (cached && cached.priceSar > 0) {
                livePriceSar = cached.priceSar;
              }
            }

            const baseCostSar = Math.max(1, prod.priceSar - (prod.marketerMarginSar || 0));
            if (livePriceSar && livePriceSar < baseCostSar - 0.5) {
              const pct = Math.max(
                1,
                Math.round(((baseCostSar - livePriceSar) / baseCostSar) * 100),
              );
              const nextFinalSar = roundMoney(livePriceSar + (prod.marketerMarginSar || 0), 'sar');
              const sig = `${nextFinalSar}_${pct}`;
              catalogUpdates.set(prod.goodsId, {
                originalPriceSar: prod.originalPriceSar ?? prod.priceSar,
                discountPercent: pct,
                badgeAr: `خصم مصدر ${pct}%`,
              });
              foundDiscounts += 1;
              if (marketerNotifiedDiscounts[prod.goodsId] !== sig) {
                sigUpdates[prod.goodsId] = sig;
                freshNotifs.push({
                  id: `notif_mk_scan_${prod.goodsId}_${Date.now().toString(36)}`,
                  type: 'marketer_discount',
                  orderId: '',
                  orderNo: prod.goodsId,
                  receiptNo: `SHEIN-${pct}%`,
                  titleAr: `خصم جديد في SHEIN (${pct}%) على «${prod.titleAr}»`,
                  messageAr: `انخفض سعر المصدر إلى ${livePriceSar.toFixed(2)} ر.س (${formatMoney(livePriceSar * rate, currency)}). حدّث سعر البيع النهائي في الكتالوج الآن!`,
                  amountPaidLocal: 0,
                  remainingAfterLocal: 0,
                  currency,
                  proofUrl: prod.imageUrl,
                  note: 'اضغط للانتقال مباشرة إلى صفحة تعديل أسعار المسوّق.',
                  createdAt: new Date().toISOString(),
                  read: false,
                });
              }
            } else if (
              (prod.discountPercent && prod.discountPercent > 0) ||
              (prod.originalPriceSar && prod.originalPriceSar > prod.priceSar)
            ) {
              foundDiscounts += 1;
            }
          }),
        );

        if (catalogUpdates.size > 0) {
          setCatalog((prev) =>
            prev.map((p) => {
              const upd = catalogUpdates.get(p.goodsId);
              return upd ? { ...p, ...upd } : p;
            }),
          );
        }
        if (freshNotifs.length > 0) {
          setMarketerNotifiedDiscounts((prev) => ({ ...prev, ...sigUpdates }));
          setNotifications((prev) => [...freshNotifs, ...prev]);
        }

        if (manual) {
          if (foundDiscounts > 0) {
            showToast(
              `تم رصد ${foundDiscounts} منتج بخصومات فعّالة وإرسال تنبيه للمسوّق لتحديث الأسعار ✓`,
              'success',
            );
          } else {
            showToast('تم فحص منتجات الكتالوج — جميع الأسعار مستقرة حالياً ✓', 'info');
          }
        }
        return foundDiscounts;
      } finally {
        setMarketerDiscountBusy(false);
      }
    },
    [
      catalog,
      currency,
      isOnline,
      marketerDiscountBusy,
      marketerNotifiedDiscounts,
      registerRetryAction,
      settings,
      showToast,
    ],
  );

  const openMarketerCatalogWithFocus = useCallback((goodsId?: string) => {
    try {
      window.sessionStorage.setItem('seloo_admin_tab', 'catalog');
      if (goodsId) {
        window.sessionStorage.setItem('seloo_marketer_focus_goods_id', goodsId);
      }
      window.dispatchEvent(new CustomEvent('seloo:admin-focus-catalog', { detail: { goodsId } }));
    } catch {
      // ignore
    }
    setSubView('admin');
  }, []);

  const updateTeamMemberRole = useCallback(
    (uid: string, role: UserRole) => {
      if (!isPrimaryManager) {
        showToast('توزيع الأدوار حصري للمدير الرئيسي فقط وليس للحسابات المشتركة', 'error');
        return;
      }
      const target = teamMembers.find((m) => m.uid === uid && !m.isPrimaryManager);
      if (!target) return;
      setTeamMembers((prev) =>
        prev.map((m) => (m.uid === uid && !m.isPrimaryManager ? { ...m, role } : m)),
      );
      if (user.email.toLowerCase() === target.email.toLowerCase()) {
        setUser((prev) => ({
          ...prev,
          role,
          isSharedAccount: !target.isPrimaryManager && role !== 'customer',
        }));
      }
      showToast('تم تحديث صلاحية الموظف بنجاح ✓', 'success');
    },
    [isPrimaryManager, showToast, teamMembers, user.email],
  );

  const addTeamMember = useCallback(
    (params: { name?: string; email: string; phone?: string; role: UserRole }) => {
      if (!isPrimaryManager) {
        showToast('إضافة الموظفين وتعيين أدوارهم حصري للمدير الرئيسي فقط', 'error');
        return;
      }
      const cleanEmail = params.email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        showToast('أدخل بريداً إلكترونياً صالحاً', 'error');
        return;
      }
      if (cleanEmail === 'yemenseloo.shop@gmail.com') {
        showToast('تم إلغاء التعيين التلقائي لبريد التواصل yemenseloo.shop@gmail.com', 'info');
      }
      const resolvedName =
        (params.name || '').trim() || cleanEmail.split('@')[0] || 'عضو فريق';
      const existing = teamMembers.find((m) => m.email.toLowerCase() === cleanEmail);
      if (existing) {
        if (existing.isPrimaryManager) {
          showToast('لا يمكن تعديل صلاحية حساب المدير الرئيسي', 'error');
          return;
        }
        setTeamMembers((prev) =>
          prev.map((m) =>
            m.uid === existing.uid
              ? {
                  ...m,
                  name: (params.name || '').trim() || m.name,
                  phone: (params.phone || '').trim() || m.phone,
                  role: params.role,
                }
              : m,
          ),
        );
        showToast(`تم تحديث دور ${cleanEmail} بنجاح ✓`, 'success');
        return;
      }
      const next: TeamMember = {
        uid: `tm_${Date.now().toString(36)}`,
        name: resolvedName,
        email: cleanEmail,
        phone: (params.phone || '').trim(),
        role: params.role,
        isPrimaryManager: false,
        isSharedAccount: false,
      };
      setTeamMembers((prev) => [next, ...prev]);
      showToast(`تمت إضافة ${cleanEmail} وتعيين صلاحيته ✓`, 'success');
    },
    [isPrimaryManager, showToast, teamMembers],
  );

  const removeTeamMember = useCallback(
    (uid: string) => {
      if (!isPrimaryManager) {
        showToast('إزالة الموظفين متاحة للمدير الرئيسي فقط', 'error');
        return;
      }
      const target = teamMembers.find((m) => m.uid === uid);
      if (!target) return;
      if (target.isPrimaryManager) {
        showToast('لا يمكن إزالة حساب المدير الرئيسي', 'error');
        return;
      }
      setTeamMembers((prev) => prev.filter((m) => m.uid !== uid));
      if (user.email.toLowerCase() === target.email.toLowerCase()) {
        setUser((prev) => ({ ...prev, role: 'customer' }));
      }
      showToast(`تم حذف ${target.email} وسحب صلاحياته ✓`, 'info');
    },
    [isPrimaryManager, showToast, teamMembers, user.email],
  );

  const upsertCustomerRecord = useCallback(
    (patch: Partial<CustomerRecord> & { uid?: string; phone?: string }) => {
      const now = new Date().toISOString();
      const targetUid = (patch.uid || user.uid || '').trim();
      const rawPhone = (patch.phone || '').trim();
      const normPhone9 = normalizePhoneLast9(rawPhone);
      setCustomers((prev) => {
        const idx = prev.findIndex(
          (c) =>
            (targetUid && c.uid === targetUid) ||
            (normPhone9.length >= 7 && isSamePhone(c.phone, rawPhone)),
        );
        if (idx >= 0) {
          const existing = prev[idx];
          const firstName = (patch.firstName ?? existing.firstName).trim();
          const lastName = (patch.lastName ?? existing.lastName).trim();
          const fullName =
            (patch.fullName ?? `${firstName} ${lastName}`.trim()) || existing.fullName;
          const resolvedTier = patch.tier ?? existing.tier ?? 'normal';
          const next: CustomerRecord = {
            ...existing,
            ...patch,
            firstName,
            lastName,
            fullName,
            phone: (patch.phone ?? existing.phone).trim(),
            whatsapp: (patch.whatsapp ?? patch.phone ?? existing.whatsapp ?? existing.phone).trim(),
            tier: resolvedTier,
            deferredCreditLimitSar:
              patch.deferredCreditLimitSar ??
              existing.deferredCreditLimitSar ??
              CUSTOMER_TIER_META[resolvedTier].defaultLimitSar,
            updatedAt: now,
          };
          const copy = [...prev];
          copy[idx] = next;
          return copy;
        }
        const firstName = (patch.firstName || 'عميل').trim();
        const lastName = (patch.lastName || 'يمن سيلو').trim();
        const fullName = (patch.fullName || `${firstName} ${lastName}`.trim()).trim();
        const codeNum = prev.length + 1;
        const resolvedTier = patch.tier ?? 'normal';
        const created: CustomerRecord = {
          uid: targetUid || `usr_${Date.now().toString(36)}`,
          customerCode: patch.customerCode || `YS-C${String(codeNum).padStart(3, '0')}`,
          firstName,
          lastName,
          fullName,
          phone: rawPhone,
          whatsapp: (patch.whatsapp || rawPhone).trim(),
          email: patch.email?.trim() || '',
          city: patch.city?.trim() || '',
          district: patch.district?.trim() || '',
          addressLine: patch.addressLine?.trim() || '',
          preferredCurrency: patch.preferredCurrency || currency,
          tier: resolvedTier,
          deferredCreditLimitSar:
            patch.deferredCreditLimitSar ?? CUSTOMER_TIER_META[resolvedTier].defaultLimitSar,
          staffNotes: patch.staffNotes || '',
          createdAt: now,
          updatedAt: now,
          lastOrderAt: patch.lastOrderAt,
        };
        return [created, ...prev];
      });
    },
    [currency, user.uid],
  );

  const upsertSavedAccount = useCallback((profile: UserProfile) => {
    if (!profile.isSignedIn) return;
    const now = new Date().toISOString();
    setSavedAccounts((prev) => {
      const entry: SavedAccountEntry = {
        uid: profile.uid,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone,
        email: profile.email,
        role: profile.role,
        isPrimaryManager: profile.isPrimaryManager,
        isSharedAccount: profile.isSharedAccount,
        lastUsedAt: now,
      };
      const filtered = prev.filter(
        (a) =>
          a.uid !== profile.uid &&
          a.email.toLowerCase() !== profile.email.toLowerCase(),
      );
      return [entry, ...filtered].slice(0, 8);
    });
  }, []);

  const switchSavedAccount = useCallback(
    (uid: string) => {
      const target = savedAccounts.find((a) => a.uid === uid);
      if (!target) return;
      const now = new Date().toISOString();
      const cleanEmail = (target.email || '').trim().toLowerCase();
      const matchedMember = cleanEmail
        ? teamMembers.find((m) => m.email.toLowerCase() === cleanEmail)
        : undefined;
      const resolvedRole: UserRole = isPrimaryManagerEmail(cleanEmail)
        ? 'manager'
        : matchedMember?.role || target.role || 'customer';

      const nextProfile: UserProfile = {
        uid: target.uid,
        firstName: target.firstName,
        lastName: target.lastName,
        phone: target.phone,
        email: target.email,
        role: resolvedRole,
        isPrimaryManager: isPrimaryManagerEmail(cleanEmail),
        isSharedAccount:
          matchedMember?.isSharedAccount ??
          (Boolean(cleanEmail) && !isPrimaryManagerEmail(cleanEmail) && resolvedRole !== 'customer'),
        isSignedIn: true,
      };
      setUser(nextProfile);
      setSavedAccounts((prev) =>
        prev.map((a) =>
          a.uid === uid ? { ...a, role: resolvedRole, lastUsedAt: now } : a,
        ),
      );
      showToast(
        `تم التبديل إلى الحساب: ${nextProfile.firstName} (${ROLE_LABELS[resolvedRole]}) ✓`,
        'success',
      );
    },
    [savedAccounts, showToast, teamMembers],
  );

  const removeSavedAccount = useCallback(
    (uid: string) => {
      setSavedAccounts((prev) => prev.filter((a) => a.uid !== uid));
      showToast('تمت إزالة الحساب من قائمة الحسابات المحفوظة', 'info');
    },
    [showToast],
  );

  const login = useCallback(
    (params: {
      firstName: string;
      lastName: string;
      phone: string;
      email?: string;
      city?: string;
      district?: string;
      addressLine?: string;
      role?: UserRole;
    }) => {
      const cleanEmail = (params.email?.trim() || '').toLowerCase();
      const firstName = params.firstName.trim() || 'عميل';
      const lastName = params.lastName.trim() || 'يمن سيلو';
      const phone = params.phone.trim();
      const normPhone9 = normalizePhoneLast9(phone);
      const matchedMember = teamMembers.find(
        (m) =>
          (cleanEmail && m.email.toLowerCase() === cleanEmail) ||
          (normPhone9.length >= 7 && m.phone && isSamePhone(m.phone, phone)),
      );
      const resolvedEmail =
        cleanEmail || matchedMember?.email.toLowerCase() || '';
      const resolvedRole: UserRole = isPrimaryManagerEmail(resolvedEmail)
        ? 'manager'
        : matchedMember?.role || 'customer';
      const existingCust = customers.find(
        (c) =>
          (resolvedEmail && c.email?.toLowerCase() === resolvedEmail) ||
          (normPhone9.length >= 7 && isSamePhone(c.phone, phone)),
      );
      const nextUid =
        matchedMember?.uid ||
        existingCust?.uid ||
        (normPhone9.length >= 7 ? `usr_${normPhone9}` : `usr_${Date.now().toString(36)}`);
      const nextProfile: UserProfile = {
        uid: nextUid,
        firstName: firstName || matchedMember?.name?.split(/\s+/)[0] || 'موظف',
        lastName: lastName || matchedMember?.name?.split(/\s+/).slice(1).join(' ') || 'يمن سيلو',
        phone: phone || matchedMember?.phone || '',
        email: resolvedEmail || existingCust?.email || 'customer@yemenseloo.local',
        role: resolvedRole,
        isPrimaryManager: isPrimaryManagerEmail(resolvedEmail),
        isSharedAccount:
          matchedMember?.isSharedAccount ??
          (Boolean(resolvedEmail) &&
            !isPrimaryManagerEmail(resolvedEmail) &&
            resolvedRole !== 'customer'),
        isSignedIn: true,
      };
      setUser(nextProfile);
      upsertSavedAccount(nextProfile);

      const resolvedCity = params.city?.trim() || existingCust?.city || '';
      const resolvedDistrict = params.district?.trim() || existingCust?.district || '';
      const resolvedLine = params.addressLine?.trim() || existingCust?.addressLine || '';

      upsertCustomerRecord({
        uid: nextUid,
        firstName,
        lastName,
        fullName: `${firstName} ${lastName}`.trim(),
        phone,
        email: cleanEmail || existingCust?.email || '',
        city: resolvedCity,
        district: resolvedDistrict,
        addressLine: resolvedLine,
        preferredCurrency: currency,
      });

      if (resolvedCity && resolvedLine) {
        const autoAddr: Address = {
          id: `addr_${Date.now().toString(36)}`,
          label: 'العنوان الرئيسي',
          city: resolvedCity,
          district: resolvedDistrict || 'المركز',
          line: resolvedLine,
          phone,
          receiverName: `${firstName} ${lastName}`.trim(),
          isDefault: true,
        };
        setAddresses((prev) => {
          const sameCity = prev.some(
            (a) =>
              a.city.trim() === resolvedCity &&
              a.line.trim() === resolvedLine &&
              isSamePhone(a.phone, phone),
          );
          if (sameCity) return prev;
          return [autoAddr, ...prev.map((a) => ({ ...a, isDefault: false }))];
        });
      }

      showToast('تم تسجيل الدخول وحفظ الحساب للوصول السريع ✓', 'success');
    },
    [currency, customers, showToast, teamMembers, upsertCustomerRecord, upsertSavedAccount],
  );

  const logout = useCallback(() => {
    setUser((prev) => ({ ...prev, isSignedIn: false, role: 'customer' }));
    setSubView(null);
    showToast('تم تسجيل الخروج', 'info');
  }, [showToast]);

  const switchRole = useCallback(
    (role: UserRole) => {
      setUser((prev) => {
        if (role === 'customer') {
          const customerAcct = savedAccounts.find(
            (a) => !a.uid.startsWith('sim_role_') && a.role === 'customer',
          );
          if (customerAcct) {
            return {
              uid: customerAcct.uid,
              firstName: customerAcct.firstName,
              lastName: customerAcct.lastName,
              phone: customerAcct.phone,
              email: customerAcct.email,
              role: 'customer',
              isPrimaryManager: false,
              isSharedAccount: false,
              isSignedIn: true,
            };
          }
          const nextCustomer: UserProfile = {
            ...INITIAL_USER,
            uid: prev.uid.startsWith('sim_role_') ? INITIAL_USER.uid : prev.uid,
            firstName: prev.uid.startsWith('sim_role_') ? INITIAL_USER.firstName : prev.firstName,
            lastName: prev.uid.startsWith('sim_role_') ? INITIAL_USER.lastName : prev.lastName,
            phone: prev.uid.startsWith('sim_role_') ? INITIAL_USER.phone : prev.phone,
            email: prev.uid.startsWith('sim_role_')
              ? INITIAL_USER.email
              : prev.email || INITIAL_USER.email,
            role: 'customer',
            isPrimaryManager: false,
            isSharedAccount: false,
            isSignedIn: true,
          };
          upsertSavedAccount(nextCustomer);
          return nextCustomer;
        }

        const simUid = `sim_role_${role}`;
        const next: UserProfile = {
          uid: simUid,
          firstName: role === 'manager' ? 'عابد' : ROLE_LABELS[role] || role,
          lastName: role === 'manager' ? 'البوليح' : 'يمن سيلو',
          phone: role === 'manager' ? '777000111' : prev.phone || '777000000',
          email: role === 'manager' ? PRIMARY_MANAGER_EMAIL : `${role}@yemenseloo.shop`,
          role,
          isPrimaryManager: role === 'manager',
          isSharedAccount: role !== 'manager',
          isSignedIn: true,
        };
        upsertSavedAccount(next);
        return next;
      });
      showToast(`تم التبديل إلى صلاحية: ${ROLE_LABELS[role] || role}`, 'info');
    },
    [savedAccounts, showToast, upsertSavedAccount],
  );

  const resetSimulationData = useCallback(() => {
    setCatalog(INITIAL_CATALOG);
    setSettings(DEFAULT_SETTINGS);
    setCoupons(INITIAL_COUPONS);
    setTeamMembers(INITIAL_TEAM_MEMBERS);
    setCustomers(INITIAL_CUSTOMERS);
    setAddresses(INITIAL_ADDRESSES);
    setOrders(INITIAL_ORDERS.map(normalizeOrder));
    setNotifications(INITIAL_NOTIFICATIONS);
    setCheckoutAlerts(INITIAL_CHECKOUT_ALERTS);
    setAuditLogs([]);
    setDeletedRecords([]);
    setSupportThreads(INITIAL_SUPPORT_THREADS);
    setActiveSupportThreadId(INITIAL_SUPPORT_THREADS[0]?.id ?? null);
    setSupportQueryLogs(INITIAL_SUPPORT_QUERY_LOGS);
    setAiFaqSuggestions([]);
    setAiFaqTrendSummary('');
    setCustomGuideFaqs([]);
    setFaqUsageCounts({});
    setReviews(INITIAL_REVIEWS);
    setWalletBalanceSar(INITIAL_WALLET_BALANCE_SAR);
    setWalletMovements(INITIAL_WALLET_MOVEMENTS);
    setWalletWithdrawals(INITIAL_WALLET_WITHDRAWALS);
    showToast('تمت استعادة بيانات المحاكاة الكاملة ✓', 'success');
  }, [showToast]);

  const updateProfile = useCallback(
    (firstName: string, lastName: string, phone: string) => {
      const f = firstName.trim();
      const l = lastName.trim();
      const p = phone.trim();
      setUser((prev) => ({
        ...prev,
        firstName: f,
        lastName: l,
        phone: p,
      }));
      upsertCustomerRecord({
        uid: user.uid,
        firstName: f,
        lastName: l,
        fullName: `${f} ${l}`.trim(),
        phone: p,
        email: user.email,
      });
      showToast('تم حفظ البيانات الشخصية ومزامنتها في قاعدة العملاء', 'success');
    },
    [showToast, upsertCustomerRecord, user.email, user.uid],
  );

  const defaultAddress = useMemo(
    () => addresses.find((a) => a.isDefault) ?? addresses[0] ?? null,
    [addresses],
  );

  const saveAddress = useCallback(
    (addr: Omit<Address, 'id'> & { id?: string }): Address => {
      const id = addr.id || `addr_${Date.now().toString(36)}`;
      const full: Address = { ...addr, id };
      setAddresses((prev) => {
        let next = prev;
        if (full.isDefault) next = next.map((a) => ({ ...a, isDefault: false }));
        const idx = next.findIndex((a) => a.id === id);
        if (idx >= 0) {
          const copy = [...next];
          copy[idx] = full;
          return copy;
        }
        return [full, ...next];
      });
      upsertCustomerRecord({
        uid: user.uid,
        phone: full.phone || user.phone,
        city: full.city,
        district: full.district,
        addressLine: full.line,
      });
      showToast('تم حفظ العنوان ومزامنته مع ملف العميل ✓', 'success');
      return full;
    },
    [showToast, upsertCustomerRecord, user.phone, user.uid],
  );

  const deleteAddress = useCallback(
    (id: string) => {
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      showToast('تم حذف العنوان', 'info');
    },
    [showToast],
  );

  const setDefaultAddress = useCallback((id: string) => {
    setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
  }, []);

  const nextOrderSequence = useCallback((): string => {
    const yr = new Date().getFullYear();
    const existingNos = new Set(orders.map((o) => o.orderNo.trim().toUpperCase()));
    let maxExistingSeq = 105;
    orders.forEach((o) => {
      const m = o.orderNo.match(/YS-\d{4}-(\d+)/i);
      if (m?.[1]) {
        const parsed = Number.parseInt(m[1], 10);
        if (Number.isFinite(parsed) && parsed > maxExistingSeq) {
          maxExistingSeq = parsed;
        }
      }
    });
    const storedSeq = readStorage<number>(STORAGE_KEYS.orderSeq, 105);
    let next = Math.max(storedSeq, maxExistingSeq) + 1;
    let candidate = `YS-${yr}-${String(next).padStart(6, '0')}`;
    while (existingNos.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `YS-${yr}-${String(next).padStart(6, '0')}`;
    }
    writeStorage(STORAGE_KEYS.orderSeq, next);
    return candidate;
  }, [orders]);

  const nextReceiptSequence = useCallback((): string => {
    const current = readStorage<number>(STORAGE_KEYS.receiptSeq, 1);
    const next = current + 1;
    writeStorage(STORAGE_KEYS.receiptSeq, next);
    return `RCP-${String(next).padStart(4, '0')}`;
  }, []);

  const nextRefundSequence = useCallback((): string => {
    const current = readStorage<number>(STORAGE_KEYS.refundSeq, 100);
    const next = current + 1;
    writeStorage(STORAGE_KEYS.refundSeq, next);
    const yr = new Date().getFullYear();
    return `RF-${yr}-${String(next).padStart(4, '0')}`;
  }, []);

  const nextWithdrawalSequence = useCallback((): string => {
    const current = readStorage<number>(STORAGE_KEYS.withdrawalSeq, 1);
    const next = current + 1;
    writeStorage(STORAGE_KEYS.withdrawalSeq, next);
    const yr = new Date().getFullYear();
    return `WDR-${yr}-${String(next).padStart(4, '0')}`;
  }, []);

  const prepareCheckout = useCallback((draft: CheckoutDraft) => {
    setCheckoutDraft(draft);
  }, []);

  const updateCheckoutDraftAddress = useCallback(
    (addr: Address) => {
      setCheckoutDraft((prev) => (prev ? { ...prev, address: addr } : prev));
      showToast('تم تحديث عنوان التوصيل للطلب الحالي ✓', 'success');
    },
    [showToast],
  );

  const buildOrderFromDraft = useCallback(
    (draft: CheckoutDraft, status: OrderStatus, payment: PaymentInfo | null): Order => {
      const now = new Date().toISOString();
      const orderNo = nextOrderSequence();
      const id = `ord_${Date.now().toString(36)}`;
      const commission = draft.commission;
      const totalSar = roundMoney(
        draft.estimate.totalSar + (commission?.approved ? commission.totalSar : 0),
        'sar',
      );
      const totalLocal = roundMoney(
        draft.estimate.totalLocal + (commission?.approved ? commission.totalLocal : 0),
        draft.currency,
      );

      const isHalfDeferred = draft.paymentPlan === 'half_deferred';
      const upfrontRatio = isHalfDeferred
        ? (settings.deferredUpfrontPercent || 50) / 100
        : 1;
      const upfrontDueSar = roundMoney(totalSar * upfrontRatio, 'sar');
      const upfrontDueLocal = roundMoney(totalLocal * upfrontRatio, draft.currency);

      const selectedItems =
        draft.selectedLineIds && draft.selectedLineIds.length > 0
          ? cartItems.filter((c) => draft.selectedLineIds!.includes(c.lineId))
          : cartItems;

      const resolvedShipping: ShippingDispatchDetails = draft.shippingDetails ?? {
        method: 'local',
        transportFeeCollection: 'undecided',
      };

      const shippingNote =
        resolvedShipping.method === 'governorate_office'
          ? `شحن للمحافظات (${resolvedShipping.governorate || draft.address.city}) — ${
              resolvedShipping.transportCompany || 'اختيار يمن سيلو'
            }`
          : resolvedShipping.method === 'customer_driver'
          ? `تسليم لسائق خاص (${resolvedShipping.driverName || 'سائق'} · ${resolvedShipping.driverPhone || ''})`
          : 'توصيل محلي للمنزل';

      const timeline = [
        {
          status: 'unpaid' as OrderStatus,
          at: now,
          note: `${
            isHalfDeferred
              ? 'تم إنشاء طلب آجل (السداد بالنصف 50%)'
              : 'تم إنشاء الطلب (دفع كامل)'
          } · ${shippingNote}`,
        },
      ];
      if (status === 'verifying') {
        timeline.push({
          status: 'verifying',
          at: now,
          note: `تم رفع بيانات الحوالة (${payment?.refNo || ''})`,
        });
      }

      const walletDeductedSar = Math.min(
        Math.max(0, draft.walletDeductedSar ?? 0),
        totalSar,
      );
      const walletDeductedLocal =
        walletDeductedSar > 0
          ? draft.walletDeductedLocal ??
            roundMoney(walletDeductedSar * draft.estimate.rate, draft.currency)
          : 0;

      const paidTotalSar = walletDeductedSar;
      const paidTotalLocal = walletDeductedLocal;
      const remainingSar = roundMoney(Math.max(0, totalSar - paidTotalSar), 'sar');
      const remainingLocal = roundMoney(
        Math.max(0, totalLocal - paidTotalLocal),
        draft.currency,
      );

      const receipts: OrderReceipt[] = [];
      if (walletDeductedSar > 0) {
        receipts.push({
          id: `rcp_wal_${Date.now().toString(36)}`,
          receiptNo: nextReceiptSequence(),
          orderId: id,
          orderNo,
          amountLocal: walletDeductedLocal,
          amountSar: walletDeductedSar,
          refNo: `WALLET-${orderNo}`,
          senderName: `${user.firstName} ${user.lastName}`.trim() || 'رصيد المحفظة',
          note: 'سداد فوري مخصوم من محفظة العميل',
          proofUrl: '',
          status: 'approved',
          source: 'customer',
          remainingAfterLocal: remainingLocal,
          createdAt: now,
          reviewedAt: now,
          reviewedBy: 'محفظة يمن سيلو الآلية',
        });
      }

      const resolvedStatus: OrderStatus =
        remainingSar <= 0 && walletDeductedSar > 0 ? 'processing' : status;

      return {
        id,
        orderNo,
        userId: user.uid,
        currency: draft.currency,
        exchangeRate: draft.estimate.rate,
        items: selectedItems.map((c) => ({
          goodsId: c.goodsId,
          sku: c.sku,
          title: c.title,
          imageUrl: c.imageUrl,
          size: c.size,
          color: c.color,
          qty: c.quantity,
          unitPriceSar: c.sourcePrice,
          productUrl: c.sourceUrl,
          nonRefundable: c.nonRefundable,
          variantKey: c.lineId || c.variantId || `${c.goodsId}|${c.color}|${c.size}`,
        })),
        deliveryMinDays: settings.deliveryMinDays,
        deliveryMaxDays: settings.deliveryMaxDays,
        subtotalSar: draft.estimate.subtotalSar,
        shippingFeeSar: draft.estimate.shippingFeeSar,
        serviceFeeSar: draft.estimate.serviceFeeSar,
        deliveryFeeSar: draft.estimate.deliveryFeeSar,
        deliveryLocal: draft.estimate.deliveryLocal,
        discountSar: draft.estimate.discountSar,
        eligibleSubtotalSar: draft.estimate.eligibleSubtotalSar,
        itemDiscounts: draft.estimate.itemDiscounts,
        totalSar,
        totalLocal,
        couponCode: draft.estimate.couponCode,
        address: draft.address,
        status: resolvedStatus,
        shippingStage: 'preparing',
        trackingUrl: '',
        trackingImageUrl: '',
        deliverySigned: false,
        replacementStatus: 'none',
        paymentPlan: draft.paymentPlan,
        upfrontDueSar,
        upfrontDueLocal,
        paidTotalSar,
        paidTotalLocal,
        remainingSar,
        remainingLocal,
        walletDeductedSar,
        walletDeductedLocal,
        receipts,
        refunds: [],
        timeline,
        payment,
        commission: commission ?? null,
        trackingNo: '',
        courierName:
          resolvedShipping.method === 'customer_driver'
            ? resolvedShipping.driverName || ''
            : resolvedShipping.method === 'governorate_office'
            ? resolvedShipping.transportCompany || ''
            : '',
        proofImageUrl: '',
        shippingDetails: resolvedShipping,
        whatsappCopySent: false,
        review: null,
        createdAt: now,
        updatedAt: now,
        expediteRequestedAt: null,
        revision: 1,
        approvedAt: null,
        editingLocked: false,
        approvedByName: '',
        cartShareUrl: buildFullCartShareUrl(selectedItems),
      };
    },
    [
      cartItems,
      nextOrderSequence,
      nextReceiptSequence,
      settings.deferredUpfrontPercent,
      settings.deliveryMaxDays,
      settings.deliveryMinDays,
      user.firstName,
      user.lastName,
      user.uid,
    ],
  );

  const createOrderWithPayment = useCallback(
    (params: { draft: CheckoutDraft; payment: PaymentInfo }): Order => {
      const order = buildOrderFromDraft(params.draft, 'verifying', params.payment);
      setOrders((prev) => [order, ...prev]);
      upsertCustomerRecord({
        uid: order.userId,
        fullName: order.address.receiverName,
        phone: order.address.phone || user.phone,
        city: order.address.city,
        district: order.address.district,
        addressLine: order.address.line,
        preferredCurrency: order.currency,
        lastOrderAt: order.createdAt,
      });
      if (params.draft.selectedLineIds && params.draft.selectedLineIds.length > 0) {
        const orderedSet = new Set(params.draft.selectedLineIds);
        setCartItems((prev) => prev.filter((item) => !orderedSet.has(item.lineId)));
      } else {
        setCartItems([]);
      }
      if (order.walletDeductedSar && order.walletDeductedSar > 0) {
        setWalletBalanceSar((prev) => Math.max(0, roundMoney(prev - order.walletDeductedSar!, 'sar')));
        setWalletMovements((prev) => [
          {
            id: `wmov_${Date.now().toString(36)}`,
            type: 'debit',
            amountSar: order.walletDeductedSar!,
            amountLocal: order.walletDeductedLocal || roundMoney(order.walletDeductedSar! * order.exchangeRate, order.currency),
            currency: order.currency,
            reasonAr: `خصم من المحفظة لسداد الطلب ${order.orderNo}`,
            orderNo: order.orderNo,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      setCheckoutDraft(null);
      setSelectedOrderId(order.id);
      setSubView('orderConfirm');
      setActiveTab('orders');
      showToast(`تم تأكيد الطلب ${order.orderNo} — جهّزنا استمارة واتساب الشركة`, 'success');
      return order;
    },
    [buildOrderFromDraft, showToast, upsertCustomerRecord, user.phone],
  );

  const createUnpaidOrder = useCallback(
    (draft: CheckoutDraft): Order => {
      const order = buildOrderFromDraft(draft, 'unpaid', null);
      setOrders((prev) => [order, ...prev]);
      upsertCustomerRecord({
        uid: order.userId,
        fullName: order.address.receiverName,
        phone: order.address.phone || user.phone,
        city: order.address.city,
        district: order.address.district,
        addressLine: order.address.line,
        preferredCurrency: order.currency,
        lastOrderAt: order.createdAt,
      });
      if (draft.selectedLineIds && draft.selectedLineIds.length > 0) {
        const orderedSet = new Set(draft.selectedLineIds);
        setCartItems((prev) => prev.filter((item) => !orderedSet.has(item.lineId)));
      } else {
        setCartItems([]);
      }
      if (order.walletDeductedSar && order.walletDeductedSar > 0) {
        setWalletBalanceSar((prev) => Math.max(0, roundMoney(prev - order.walletDeductedSar!, 'sar')));
        setWalletMovements((prev) => [
          {
            id: `wmov_${Date.now().toString(36)}`,
            type: 'debit',
            amountSar: order.walletDeductedSar!,
            amountLocal: order.walletDeductedLocal || roundMoney(order.walletDeductedSar! * order.exchangeRate, order.currency),
            currency: order.currency,
            reasonAr: `خصم من المحفظة لسداد الطلب ${order.orderNo}`,
            orderNo: order.orderNo,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
      setCheckoutDraft(null);
      setSelectedOrderId(order.id);
      setSubView('orderConfirm');
      setActiveTab('orders');
      showToast(`تم تأكيد الطلب ${order.orderNo} — أرسل الاستمارة لواتساب الشركة`, 'success');
      return order;
    },
    [buildOrderFromDraft, showToast, upsertCustomerRecord, user.phone],
  );

  const createExternalOrder = useCallback(
    (params: {
      customerName: string;
      phone: string;
      whatsapp?: string;
      city: string;
      district?: string;
      addressLine: string;
      currency: AppCurrency;
      paymentPlan: PaymentPlan;
      items: CartItem[];
      couponCode?: string;
      depositPaidLocal?: number;
      refNo?: string;
      senderName?: string;
      proofUrl?: string;
      shippingMethod?: ShippingDispatchDetails['method'];
      notes?: string;
    }): Order | null => {
      if (!isStaff) {
        showToast('تسجيل الطلبات الخارجية متاح لموظفي خدمة العملاء والإدارة فقط', 'error');
        return null;
      }
      const cleanName = params.customerName.trim();
      const cleanPhone = params.phone.trim();
      if (!cleanName || !cleanPhone || params.items.length === 0) {
        showToast('أدخل اسم العميل ورقم الجوال ومنتجاً واحداً على الأقل', 'error');
        return null;
      }
      const now = new Date().toISOString();
      const orderNo = nextOrderSequence();
      const id = `ord_ext_${Date.now().toString(36)}`;
      const staffName = `${user.firstName} ${user.lastName}`.trim() || 'خدمة العملاء';
      const shippingMethod: ShippingDispatchDetails['method'] =
        params.shippingMethod ?? (params.city && params.city !== 'تعز' ? 'governorate_office' : 'local');
      const couponObj = params.couponCode ? findCoupon(params.couponCode) : null;
      const estimate = estimateCheckoutPrice({
        items: params.items,
        currency: params.currency,
        settings,
        coupon: couponObj,
        deliveryMethod: shippingMethod,
      });

      const isHalfDeferred = params.paymentPlan === 'half_deferred';
      const upfrontRatio = isHalfDeferred ? (settings.deferredUpfrontPercent || 50) / 100 : 1;
      const upfrontDueSar = roundMoney(estimate.totalSar * upfrontRatio, 'sar');
      const upfrontDueLocal = roundMoney(estimate.totalLocal * upfrontRatio, params.currency);

      const paidTotalLocal = Math.max(
        0,
        Math.min(estimate.totalLocal, roundMoney(params.depositPaidLocal || 0, params.currency)),
      );
      const paidTotalSar = roundMoney(paidTotalLocal / safeExchangeRate(estimate.rate), 'sar');
      const remainingLocal = Math.max(
        0,
        roundMoney(estimate.totalLocal - paidTotalLocal, params.currency),
      );
      const remainingSar = Math.max(0, roundMoney(estimate.totalSar - paidTotalSar, 'sar'));

      const custUid = `cust_ext_${normalizePhoneLast9(cleanPhone) || Date.now().toString(36)}`;
      const receipts: OrderReceipt[] = [];
      if (paidTotalLocal > 0) {
        receipts.push({
          id: `rcp_ext_${Date.now().toString(36)}`,
          receiptNo: nextReceiptSequence(),
          orderId: id,
          orderNo,
          amountLocal: paidTotalLocal,
          amountSar: paidTotalSar,
          refNo: params.refNo?.trim() || `WA-${orderNo}`,
          senderName: params.senderName?.trim() || cleanName,
          note: params.notes?.trim() || 'دفعة مستلمة عبر طلب خارجي (واتساب)',
          proofUrl: params.proofUrl || '',
          status: 'approved',
          source: 'admin',
          remainingAfterLocal: remainingLocal,
          createdAt: now,
          reviewedAt: now,
          reviewedBy: staffName,
        });
      }

      const status: OrderStatus =
        paidTotalLocal > 0 ? 'processing' : 'unpaid';

      const shippingDetails: ShippingDispatchDetails = {
        method: shippingMethod,
        governorate: params.city,
        transportFeeCollection: 'undecided',
      };

      const order: Order = {
        id,
        orderNo,
        userId: custUid,
        currency: params.currency,
        exchangeRate: estimate.rate,
        items: params.items.slice(0, SELOO_CONFIG.maxLinesPerCart).map((c) => ({
          goodsId: c.goodsId,
          sku: c.sku || `SH-${c.goodsId}`,
          title: c.title,
          imageUrl: c.imageUrl,
          size: c.size,
          color: c.color,
          qty: c.quantity,
          unitPriceSar: c.sourcePrice,
          productUrl: c.sourceUrl || `https://m.shein.com/ar/pdsearch/${c.goodsId}/`,
          nonRefundable: c.nonRefundable,
          variantKey: c.lineId || c.variantId || `${c.goodsId}|${c.color}|${c.size}`,
        })),
        deliveryMinDays: settings.deliveryMinDays,
        deliveryMaxDays: settings.deliveryMaxDays,
        subtotalSar: estimate.subtotalSar,
        shippingFeeSar: estimate.shippingFeeSar,
        serviceFeeSar: estimate.serviceFeeSar,
        deliveryFeeSar: estimate.deliveryFeeSar,
        deliveryLocal: estimate.deliveryLocal,
        discountSar: estimate.discountSar,
        eligibleSubtotalSar: estimate.eligibleSubtotalSar,
        itemDiscounts: estimate.itemDiscounts,
        totalSar: estimate.totalSar,
        totalLocal: estimate.totalLocal,
        couponCode: estimate.couponCode,
        address: {
          id: `addr_ext_${Date.now().toString(36)}`,
          label: 'عنوان طلب واتساب خارجي',
          city: params.city.trim() || 'تعز',
          district: params.district?.trim() || '',
          line: params.addressLine.trim() || params.city.trim(),
          phone: cleanPhone,
          receiverName: cleanName,
        },
        status,
        shippingStage: 'preparing',
        trackingUrl: '',
        trackingImageUrl: '',
        deliverySigned: false,
        replacementStatus: 'none',
        paymentPlan: params.paymentPlan,
        upfrontDueSar,
        upfrontDueLocal,
        paidTotalSar,
        paidTotalLocal,
        remainingSar,
        remainingLocal,
        receipts,
        refunds: [],
        timeline: [
          {
            status,
            at: now,
            note: `تم تسجيل طلب خارجي (عميل واتساب) بواسطة ${staffName}${
              params.notes?.trim() ? ` · ${params.notes.trim()}` : ''
            }`,
            byName: staffName,
          },
        ],
        payment:
          paidTotalLocal > 0 || params.proofUrl
            ? {
                accountId: 'whatsapp_external',
                accountNumber: '',
                senderName: params.senderName?.trim() || cleanName,
                refNo: params.refNo?.trim() || `WA-${orderNo}`,
                note: params.notes?.trim() || 'طلب خارجي من خدمة العملاء',
                proofUrl: params.proofUrl || '',
                amount: paidTotalLocal,
                submittedAt: now,
              }
            : null,
        commission: null,
        trackingNo: '',
        courierName: '',
        proofImageUrl: '',
        shippingDetails,
        whatsappCopySent: true,
        whatsappCopySentAt: now,
        review: null,
        createdAt: now,
        updatedAt: now,
        expediteRequestedAt: null,
        revision: 1,
        approvedAt: now,
        editingLocked: false,
        approvedByName: staffName,
        cartShareUrl: buildFullCartShareUrl(params.items),
        source: 'external_whatsapp',
        externalNotes: params.notes?.trim() || '',
        createdByStaffName: staffName,
      };

      setOrders((prev) => [order, ...prev]);
      const nameParts = cleanName.split(/\s+/);
      upsertCustomerRecord({
        uid: custUid,
        firstName: nameParts[0] || cleanName,
        lastName: nameParts.slice(1).join(' '),
        fullName: cleanName,
        phone: cleanPhone,
        whatsapp: params.whatsapp?.trim() || cleanPhone,
        city: params.city.trim(),
        district: params.district?.trim() || '',
        addressLine: params.addressLine.trim(),
        preferredCurrency: params.currency,
        lastOrderAt: now,
      });
      appendAuditLog(
        'تسجيل طلب خارجي (واتساب)',
        'order',
        order.id,
        `العميل: ${cleanName} (${cleanPhone}) · الإجمالي: ${formatMoney(order.totalLocal, order.currency)}`,
        order.orderNo,
      );
      showToast(`تم تسجيل الطلب الخارجي ${order.orderNo} للعميل ${cleanName} ✓`, 'success');
      return order;
    },
    [
      appendAuditLog,
      findCoupon,
      isStaff,
      nextOrderSequence,
      nextReceiptSequence,
      settings,
      showToast,
      upsertCustomerRecord,
      user.firstName,
      user.lastName,
    ],
  );

  const updateCustomerStaffNotes = useCallback(
    (uid: string, notes: string) => {
      const now = new Date().toISOString();
      setCustomers((prev) =>
        prev.map((c) => (c.uid === uid ? { ...c, staffNotes: notes.trim(), updatedAt: now } : c)),
      );
      showToast('تم حفظ ملاحظات العميل ✓', 'success');
    },
    [showToast],
  );

  const updateCustomerCreditSettings = useCallback(
    (uid: string, tier: CustomerTier, deferredCreditLimitSar: number) => {
      const now = new Date().toISOString();
      const cleanLimit = tier === 'blocked_deferred' ? 0 : Math.max(0, roundMoney(deferredCreditLimitSar, 'sar'));
      setCustomers((prev) =>
        prev.map((c) =>
          c.uid === uid
            ? {
                ...c,
                tier,
                deferredCreditLimitSar: cleanLimit,
                updatedAt: now,
              }
            : c,
        ),
      );
      showToast(
        `تم تحديث تصنيف العميل (${CUSTOMER_TIER_META[tier].labelAr}) وحد الآجل (${cleanLimit} ر.س) ✓`,
        'success',
      );
    },
    [showToast],
  );

  const getCustomerDeferredStatus = useCallback(
    (uid?: string, phone?: string) => {
      const targetUid = uid || user.uid;
      const targetPhone = phone || user.phone;
      const cust =
        customers.find((c) => c.uid === targetUid) ||
        customers.find((c) => isSamePhone(c.phone, targetPhone)) ||
        null;
      const tier: CustomerTier = cust?.tier ?? 'normal';
      const creditLimitSar =
        tier === 'blocked_deferred'
          ? 0
          : cust?.deferredCreditLimitSar ?? CUSTOMER_TIER_META[tier].defaultLimitSar;
      const custOrders = orders.filter(
        (o) =>
          o.status !== 'cancelled' &&
          doesOrderBelongToCustomer(o, cust?.uid || targetUid, cust?.phone || targetPhone),
      );
      const activeRemainingSar = roundMoney(
        custOrders.reduce((s, o) => s + o.remainingSar, 0),
        'sar',
      );
      const availableCreditSar = Math.max(0, roundMoney(creditLimitSar - activeRemainingSar, 'sar'));
      return {
        tier,
        creditLimitSar,
        activeRemainingSar,
        availableCreditSar,
      };
    },
    [customers, orders, user.phone, user.uid],
  );

  const sendDeferredReminderWhatsApp = useCallback(
    (customerUid: string) => {
      const targetCust = customers.find((c) => c.uid === customerUid);
      if (!targetCust) {
        showToast('تعذر العثور على بيانات العميل', 'error');
        return;
      }
      const digits = (targetCust.whatsapp || targetCust.phone || '').replace(/\D/g, '');
      if (digits.length < 7) {
        showToast('لا يوجد رقم هاتف أو واتساب صالح لهذا العميل', 'error');
        return;
      }
      const intl = digits.startsWith('967') || digits.startsWith('966') ? digits : `967${digits}`;
      const deferredOrders = orders.filter(
        (o) =>
          o.status !== 'cancelled' &&
          o.remainingSar > 0 &&
          doesOrderBelongToCustomer(o, targetCust.uid, targetCust.phone),
      );
      if (deferredOrders.length === 0) {
        showToast('لا توجد ذمم آجلة مستحقة على هذا العميل حالياً', 'info');
        return;
      }
      const totalRemSar = roundMoney(
        deferredOrders.reduce((s, o) => s + o.remainingSar, 0),
        'sar',
      );
      const companyName = settings.companyNameAr || SELOO_CONFIG.appName;
      const msg = [
        `🔔 *تذكير ودي بموعد سداد الأقساط الآجلة — ${companyName}*`,
        `مرحباً أخي/أختي *${targetCust.fullName}* (${targetCust.customerCode})،`,
        `نود تذكيركم بلطف بالمبالغ المتبقية على طلباتكم الآجلة لدى ${companyName}:`,
        `━━━━━━━━━━━━━━━━━━━━━━━`,
        deferredOrders
          .map(
            (o) =>
              `• طلب \`${o.orderNo}\` — المتبقي: *${o.remainingLocal.toLocaleString('en-US')} ${
                CURRENCY_META[o.currency].shortAr
              }* (${o.remainingSar.toFixed(2)} ر.س)`,
          )
          .join('\n'),
        `━━━━━━━━━━━━━━━━━━━━━━━`,
        `💰 *إجمالي المتبقي المستحق:* ${totalRemSar.toFixed(2)} ر.س`,
        `يمكنكم رفع صورة الحوالة مباشرة من صفحة «إيصال» داخل التطبيق ليتم قيدها آلياً في كشف حسابكم.`,
        `📞 للاستفسار: ${settings.supportPhone || SELOO_CONFIG.supportPhone}`,
      ].join('\n');

      const w = window.open(`https://wa.me/${intl}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      if (!w) {
        navigator.clipboard?.writeText(msg);
        showToast('تم نسخ رسالة التذكير بالآجل للحافظة ✓', 'info');
      } else {
        showToast(`تم فتح واتساب لإرسال تذكير الآجل إلى ${targetCust.fullName} ✓`, 'success');
      }
    },
    [customers, orders, settings.companyNameAr, settings.supportPhone, showToast],
  );

  const reorderToCart = useCallback(
    (order: Order) => {
      if (!order.items || order.items.length === 0) return;
      setCartItems((prev) => {
        const next = [...prev];
        order.items.forEach((it, idx) => {
          const existingIdx = next.findIndex(
            (c) =>
              c.goodsId === it.goodsId &&
              c.color.trim() === (it.color || '').trim() &&
              c.size.trim() === (it.size || '').trim(),
          );
          if (existingIdx >= 0) {
            next[existingIdx] = {
              ...next[existingIdx],
              quantity: Math.min(
                SELOO_CONFIG.maxQuantityPerLine,
                next[existingIdx].quantity + it.qty,
              ),
            };
          } else if (next.length < SELOO_CONFIG.maxLinesPerCart) {
            next.push({
              lineId: `ln_re_${Date.now().toString(36)}_${idx}`,
              goodsId: it.goodsId,
              title: it.title,
              imageUrl: it.imageUrl,
              sourceUrl: it.productUrl || `https://m.shein.com/ar/pdsearch/${it.goodsId}/`,
              sourcePrice: it.unitPriceSar,
              sourceCurrency: 'SAR',
              quantity: it.qty,
              color: it.color || '',
              size: it.size || '',
              options: {},
              sourceStore: 'SHEIN',
              sku: it.sku || `SH-${it.goodsId}`,
              variantId: '',
            });
          }
        });
        return next;
      });
      setSubView(null);
      setActiveTab('cart');
      showToast(`تمت إعادة إضافة ${order.items.length} منتج من الطلب ${order.orderNo} إلى السلة ✓`, 'success');
    },
    [showToast],
  );

  const findDuplicateTransferRef = useCallback(
    (refNo: string, excludeOrderId?: string): { orderNo: string; receiptNo?: string } | null => {
      const norm = refNo.trim().toUpperCase();
      if (norm.length < 3 || norm === '—') return null;
      for (const o of orders) {
        if (excludeOrderId && o.id === excludeOrderId) continue;
        if (o.payment?.refNo && o.payment.refNo.trim().toUpperCase() === norm) {
          return { orderNo: o.orderNo };
        }
        for (const r of o.receipts) {
          if (r.refNo && r.refNo.trim().toUpperCase() === norm && r.status !== 'rejected') {
            return { orderNo: o.orderNo, receiptNo: r.receiptNo };
          }
        }
      }
      return null;
    },
    [orders],
  );

  const requestAccountStatementWhatsApp = useCallback(
    (
      customerUid?: string,
      options?: { fromDate?: string; toDate?: string; displayCurrency?: AppCurrency },
    ) => {
      const targetUid = customerUid || user.uid;
      const targetCust =
        customers.find((c) => c.uid === targetUid) ||
        customers.find((c) => isSamePhone(c.phone, user.phone)) ||
        null;
      const targetPhone = targetCust?.phone || user.phone;
      const matchedOrders = orders.filter((o) =>
        doesOrderBelongToCustomer(o, targetCust?.uid || targetUid, targetPhone),
      );
      const report = buildAccountingStatementReport({
        orders: matchedOrders,
        walletMovements,
        fromDate: options?.fromDate || '',
        toDate: options?.toDate || '',
      });
      const stmtCurrency: AppCurrency = options?.displayCurrency || currency || 'sar';
      const stmtRate = rateForCurrency(stmtCurrency, settings);
      const fmtStmt = (sarVal: number) => formatMoney(sarVal * stmtRate, stmtCurrency);
      const custName =
        targetCust?.fullName || `${user.firstName} ${user.lastName}`.trim() || 'عميل يمن سيلو';
      const periodLine =
        options?.fromDate || options?.toDate
          ? `📅 الفترة: ${options?.fromDate || 'البداية'} إلى ${options?.toDate || 'اليوم'}`
          : '📅 الفترة: كشف حساب شامل لجميع العمليات';

      const msg = [
        `📊 *كشف حساب مالي — ${settings.companyNameAr || 'يمن سيلو'}*`,
        `👤 العميل: ${custName}${targetCust?.customerCode ? ` (${targetCust.customerCode})` : ''}`,
        targetPhone ? `📱 الهاتف: ${targetPhone}` : '',
        `💱 عملة الكشف: ${CURRENCY_META[stmtCurrency].labelAr}`,
        periodLine,
        `━━━━━━━━━━━━━━━━━━━━━━━`,
        `🔹 الرصيد السابق: ${fmtStmt(report.openingBalanceSar)}`,
        `➕ عليه (المطلوب بالفترة): ${fmtStmt(report.periodDebitSar)}`,
        `➖ له (المدفوع والمسترد): ${fmtStmt(report.periodCreditSar)}`,
        `💸 الاستردادات المعتمدة: ${fmtStmt(report.periodRefundedSar)}`,
        `📌 الصافي (عليه / له): ${fmtStmt(report.closingBalanceSar)}`,
        `💳 رصيد المحفظة الحالي: ${fmtStmt(walletBalanceSar)}`,
        `🖼️ صور الحوالات المرفقة بالفترة: ${report.transferPhotos.length} صورة`,
        `━━━━━━━━━━━━━━━━━━━━━━━`,
        report.entries
          .slice(-6)
          .map(
            (e) =>
              `• [${e.seqNo}] ${e.docRef} | عليه: ${fmtStmt(e.debitSar)} | له: ${fmtStmt(e.creditSar)} | الصافي: ${fmtStmt(e.runningBalanceSar)}`,
          )
          .join('\n'),
        `━━━━━━━━━━━━━━━━━━━━━━━`,
        `يرجى مراجعة كشف الحساب والمصادقة عليه.`,
      ]
        .filter(Boolean)
        .join('\n');
      const wa = (settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp).replace(/[^0-9]/g, '');
      const url = `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;
      const w = window.open(url, '_blank', 'noopener,noreferrer');
      if (!w) {
        navigator.clipboard?.writeText(msg);
        showToast('تم نسخ ملخص كشف الحساب المحاسبي لرسالة واتساب ✓', 'info');
      } else {
        showToast('تم فتح واتساب لإرسال كشف الحساب المحاسبي ✓', 'success');
      }
    },
    [customers, orders, settings.companyNameAr, settings.supportWhatsApp, showToast, user.firstName, user.lastName, user.phone, user.uid, walletBalanceSar, walletMovements],
  );

  const submitPaymentForOrder = useCallback(
    (orderId: string, payment: PaymentInfo) => {
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'verifying',
                payment: { ...payment, submittedAt: now },
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: 'verifying',
                    at: now,
                    note: `تم إرسال بيانات الحوالة (${payment.refNo})`,
                  },
                ],
              }
            : o,
        ),
      );
      showToast('تم إرسال بيانات الحوالة للمراجعة', 'success');
    },
    [showToast],
  );

  const advanceOrderStatus = useCallback(
    (params: {
      orderId: string;
      to: OrderStatus;
      note?: string;
      trackingNo?: string;
      courierName?: string;
      proofUrl?: string;
    }) => {
      const now = new Date().toISOString();
      let dispatchNotifOrder: { order: Order; delivery: DeliveryWaybill } | null = null;

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const resolvedCourier =
            params.courierName !== undefined && params.courierName !== ''
              ? params.courierName
              : o.courierName || 'مندوب يمن سيلو';

          let nextDeliveryWaybill = o.deliveryWaybill ?? null;
          if (params.to === 'outForDelivery') {
            nextDeliveryWaybill = {
              waybillNo:
                o.deliveryWaybill?.waybillNo ||
                `DLV-${o.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
              dispatchedAt: o.deliveryWaybill?.dispatchedAt || now,
              courierName: resolvedCourier,
              receiverName: o.address.receiverName,
              receiverPhone: o.address.phone,
              city: o.address.city,
              addressLine: `${o.address.district} — ${o.address.line}`,
              codCollectLocal: o.remainingLocal,
              deliveredAt: o.deliveryWaybill?.deliveredAt,
              deliveredProofUrl: o.deliveryWaybill?.deliveredProofUrl,
              recipientSignedName: o.deliveryWaybill?.recipientSignedName,
              deliveryNote: o.deliveryWaybill?.deliveryNote,
              verifiedByName: o.deliveryWaybill?.verifiedByName,
            };
          } else if (params.to === 'delivered') {
            nextDeliveryWaybill = {
              waybillNo:
                o.deliveryWaybill?.waybillNo ||
                `DLV-${o.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
              dispatchedAt: o.deliveryWaybill?.dispatchedAt || now,
              courierName: resolvedCourier,
              receiverName: o.address.receiverName,
              receiverPhone: o.address.phone,
              city: o.address.city,
              addressLine: `${o.address.district} — ${o.address.line}`,
              codCollectLocal: o.remainingLocal,
              deliveredAt: now,
              deliveredProofUrl:
                params.proofUrl || o.deliveryWaybill?.deliveredProofUrl || o.proofImageUrl,
              recipientSignedName:
                o.deliveryWaybill?.recipientSignedName || o.address.receiverName,
              deliveryNote: o.deliveryWaybill?.deliveryNote || params.note,
              verifiedByName: `${user.firstName} ${user.lastName}`,
            };
          }

          const nextTimeline =
            o.status !== params.to || params.note
              ? [
                  ...o.timeline,
                  {
                    status: params.to,
                    at: now,
                    note:
                      params.note ||
                      (params.to === 'outForDelivery'
                        ? `خرج للتسليم مع ${resolvedCourier} — بوليصة التوصيل ${nextDeliveryWaybill?.waybillNo || ''}`
                        : ''),
                    byName: `${user.firstName} ${user.lastName}`,
                  },
                ]
              : o.timeline;

          const updated: Order = {
            ...o,
            status: params.to,
            shippingStage:
              params.to === 'delivered'
                ? 'delivered'
                : params.to === 'outForDelivery'
                ? 'out_for_delivery'
                : params.to === 'shipped'
                ? o.shippingStage && o.shippingStage !== 'preparing'
                  ? o.shippingStage
                  : 'china_warehouse'
                : 'preparing',
            trackingNo:
              params.trackingNo !== undefined && params.trackingNo !== ''
                ? params.trackingNo
                : o.trackingNo,
            courierName: resolvedCourier,
            proofImageUrl:
              params.proofUrl !== undefined && params.proofUrl !== ''
                ? params.proofUrl
                : o.proofImageUrl,
            deliveryWaybill: nextDeliveryWaybill,
            updatedAt: now,
            editingLocked:
              params.to === 'processing' ||
              params.to === 'shipped' ||
              params.to === 'outForDelivery' ||
              params.to === 'delivered'
                ? true
                : o.editingLocked,
            timeline: nextTimeline,
          };

          if (params.to === 'outForDelivery' && nextDeliveryWaybill) {
            dispatchNotifOrder = { order: updated, delivery: nextDeliveryWaybill };
          }
          return updated;
        }),
      );

      if (dispatchNotifOrder) {
        const { order: ord, delivery } = dispatchNotifOrder as {
          order: Order;
          delivery: DeliveryWaybill;
        };
        setNotifications((prev) => [
          {
            id: `notif_dlv_${Date.now().toString(36)}`,
            orderId: ord.id,
            orderNo: ord.orderNo,
            receiptNo: delivery.waybillNo,
            type: 'shipping',
            titleAr: `مندوب التوصيل في طريقه إليك — طلب ${ord.orderNo}`,
            messageAr: `خرج طلبك مع المندوب (${delivery.courierName}) وبوليصة التوصيل (${delivery.waybillNo}) جاهزة.${
              ord.remainingLocal > 0
                ? ` المطلوب عند التسليم: ${formatMoney(ord.remainingLocal, ord.currency)}`
                : ''
            }`,
            amountPaidLocal: 0,
            remainingAfterLocal: ord.remainingLocal,
            currency: ord.currency,
            proofUrl: '',
            note: 'إشعار خروج للتسليم تلقائي',
            createdAt: now,
            read: false,
          },
          ...prev,
        ]);
        showToast('تم تفعيل «الخروج للتسليم» وتعبئة البوليصة وإشعار العميل فوراً ✓', 'success');
      } else {
        showToast('تم تحديث حالة الطلب', 'success');
      }
    },
    [showToast, user.firstName, user.lastName],
  );

  const pushNotification = useCallback(
    (params: {
      orderId?: string;
      orderNo?: string;
      receiptNo?: string;
      type: CustomerNotificationType;
      titleAr: string;
      messageAr: string;
      amountPaidLocal?: number;
      remainingAfterLocal?: number;
      currency?: AppCurrency;
      proofUrl?: string;
      note?: string;
    }) => {
      const notif: CustomerNotification = {
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        orderId: params.orderId || '',
        orderNo: params.orderNo || 'SELOO',
        receiptNo: params.receiptNo || 'ALERT',
        type: params.type,
        titleAr: params.titleAr,
        messageAr: params.messageAr,
        amountPaidLocal: params.amountPaidLocal ?? 0,
        remainingAfterLocal: params.remainingAfterLocal ?? 0,
        currency: params.currency ?? currency,
        proofUrl: params.proofUrl || '',
        note: params.note || '',
        createdAt: new Date().toISOString(),
        read: false,
      };
      setNotifications((prev) => [notif, ...prev]);
    },
    [currency],
  );

  const addCheckoutAlert = useCallback(
    (params: {
      titleAr: string;
      messageAr: string;
      severity: CheckoutAlert['severity'];
      requiresAck: boolean;
    }) => {
      if (user.role !== 'manager' && user.role !== 'support' && user.role !== 'shipping') {
        showToast('إضافة تنبيهات الدفع متاحة للمدير أو الدعم أو الشحن فقط', 'error');
        return;
      }
      const next: CheckoutAlert = {
        id: `chk_alt_${Date.now().toString(36)}`,
        titleAr: params.titleAr.trim() || 'تنبيه مهم قبل الدفع',
        messageAr: params.messageAr.trim(),
        severity: params.severity,
        active: true,
        requiresAck: params.requiresAck,
        createdAt: new Date().toISOString(),
        createdBy: `${user.firstName} ${user.lastName}`.trim() || user.role,
        createdByRole: user.role,
      };
      setCheckoutAlerts((prev) => [next, ...prev]);
      appendAuditLog(
        'إضافة تنبيه صفحة الدفع',
        'alert',
        next.id,
        `${next.titleAr}: ${next.messageAr}`,
      );
      showToast('تم نشر التنبيه وسيظهر للعملاء في صفحة الدفع ✓', 'success');
    },
    [appendAuditLog, showToast, user.firstName, user.lastName, user.role],
  );

  const toggleCheckoutAlert = useCallback((id: string) => {
    setCheckoutAlerts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a)),
    );
  }, []);

  const deleteCheckoutAlert = useCallback(
    (id: string) => {
      const target = checkoutAlerts.find((a) => a.id === id);
      setCheckoutAlerts((prev) => prev.filter((a) => a.id !== id));
      if (target) {
        appendAuditLog('حذف تنبيه صفحة الدفع', 'alert', id, target.titleAr);
      }
      showToast('تم حذف التنبيه', 'info');
    },
    [appendAuditLog, checkoutAlerts, showToast],
  );

  const updateOrderShippingMilestone = useCallback(
    (params: {
      orderId: string;
      milestone: ShippingMilestone;
      note?: string;
      trackingNo?: string;
      trackingUrl?: string;
      trackingImageUrl?: string;
      courierName?: string;
    }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const normalizedMilestone: ShippingMilestone =
        normalizeShippingMilestone(params.milestone) ?? params.milestone;
      const meta = SHIPPING_MILESTONE_META[normalizedMilestone];
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || 'فريق الشحن';
      const resolvedCourier =
        params.courierName?.trim() || target.courierName || 'مندوب يمن سيلو';

      let nextWaybill = target.deliveryWaybill ?? null;
      if (normalizedMilestone === 'out_for_delivery' || normalizedMilestone === 'delivered') {
        nextWaybill = {
          waybillNo:
            target.deliveryWaybill?.waybillNo ||
            `DLV-${target.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
          dispatchedAt: target.deliveryWaybill?.dispatchedAt || now,
          courierName: resolvedCourier,
          receiverName: target.address.receiverName,
          receiverPhone: target.address.phone,
          city: target.address.city,
          addressLine: `${target.address.district} — ${target.address.line}`,
          codCollectLocal: target.remainingLocal,
          deliveredAt:
            params.milestone === 'delivered'
              ? target.deliveryWaybill?.deliveredAt || now
              : target.deliveryWaybill?.deliveredAt,
          deliveredProofUrl: target.deliveryWaybill?.deliveredProofUrl,
          recipientSignedName: target.deliveryWaybill?.recipientSignedName,
          deliveryNote: target.deliveryWaybill?.deliveryNote,
          verifiedByName: target.deliveryWaybill?.verifiedByName,
          deliverySignatureUrl:
            target.deliveryWaybill?.deliverySignatureUrl || target.deliverySignatureUrl,
          deliveryPin: target.deliveryWaybill?.deliveryPin || target.deliveryPin,
        };
      }

      const stageNote = params.note?.trim() || `${meta.labelAr} (${meta.shortAr})`;
      const safeTrackingUrl =
        params.trackingUrl !== undefined ? sanitizeExternalUrl(params.trackingUrl) : undefined;
      const safeTrackingImg =
        params.trackingImageUrl !== undefined
          ? sanitizeImageUrl(params.trackingImageUrl)
          : undefined;
      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                status: meta.orderStatus,
                shippingStage: normalizedMilestone,
                trackingNo:
                  params.trackingNo !== undefined ? params.trackingNo.trim() : o.trackingNo,
                trackingUrl: safeTrackingUrl !== undefined ? safeTrackingUrl : o.trackingUrl,
                trackingImageUrl:
                  safeTrackingImg !== undefined ? safeTrackingImg : o.trackingImageUrl,
                courierName: resolvedCourier,
                deliveryWaybill: nextWaybill,
                editingLocked: true,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: meta.orderStatus,
                    at: now,
                    note: `🚚 ${stageNote}`,
                    byName: actor,
                  },
                ],
              },
        ),
      );

      pushNotification({
        orderId: target.id,
        orderNo: target.orderNo,
        receiptNo: nextWaybill?.waybillNo || params.trackingNo || target.trackingNo || meta.key.toUpperCase(),
        type: 'shipping',
        titleAr: `🚚 تحديث شحن الطلب ${target.orderNo}: ${meta.labelAr}`,
        messageAr: `${stageNote}${
          safeTrackingUrl || target.trackingUrl
            ? ` · رابط التتبع متاح في تفاصيل الطلب`
            : ''
        }`,
        currency: target.currency,
        remainingAfterLocal: target.remainingLocal,
        proofUrl: safeTrackingImg || target.trackingImageUrl || '',
        note: stageNote,
      });

      showToast(`تم تحديث مرحلة الشحن إلى «${meta.labelAr}» وإشعار العميل ✓`, 'success');
    },
    [orders, pushNotification, showToast, user.firstName, user.lastName],
  );

  const updateOrderDeliveryAddress = useCallback(
    (orderId: string, addr: Address): boolean => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return false;
      if (target.editingLocked && !isStaff) {
        showToast('تعذر تعديل العنوان بعد اعتماد الشحن، تواصل مع الدعم', 'error');
        return false;
      }
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) =>
          o.id !== orderId
            ? o
            : {
                ...o,
                address: addr,
                deliveryWaybill: o.deliveryWaybill
                  ? {
                      ...o.deliveryWaybill,
                      receiverName: addr.receiverName,
                      receiverPhone: addr.phone,
                      city: addr.city,
                      addressLine: `${addr.district} — ${addr.line}`,
                    }
                  : o.deliveryWaybill,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: `تعديل عنوان التوصيل: ${addr.city} - ${addr.district} (${addr.line})`,
                    byName: `${user.firstName} ${user.lastName}`,
                  },
                ],
              },
        ),
      );
      showToast('تم تحديث عنوان التوصيل بنجاح ✓', 'success');
      return true;
    },
    [isStaff, orders, showToast, user.firstName, user.lastName],
  );

  const requestOrderReplacement = useCallback(
    (params: {
      orderId: string;
      outOfStockNote: string;
      targetGoodsId?: string;
      targetPriceSar?: number;
    }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const now = new Date().toISOString();
      const matchedItem = params.targetGoodsId
        ? target.items.find((i) => i.goodsId === params.targetGoodsId)
        : target.items[0];
      const basePrice =
        params.targetPriceSar && params.targetPriceSar > 0
          ? params.targetPriceSar
          : matchedItem?.unitPriceSar ?? 0;
      const cleanNote =
        params.outOfStockNote.trim() ||
        'انتهت القطعة المختارة من المخزون، يرجى إرسال رابط قطعة بديلة بنفس القيمة أو إعلامنا باختيارك.';

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                replacementStatus: 'requested',
                replacementRequestedAt: now,
                replacementOutOfStockNote: cleanNote,
                replacementTargetGoodsId: params.targetGoodsId || matchedItem?.goodsId || '',
                replacementTargetPriceSar: basePrice,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: `تنبيه قطعة منتهية وطلب بديل من العميل: ${cleanNote}`,
                    byName: `${user.firstName} ${user.lastName}`,
                  },
                ],
              },
        ),
      );

      pushNotification({
        orderId: target.id,
        orderNo: target.orderNo,
        type: 'replacement',
        titleAr: `تنبيه قطعة منتهية في طلبك ${target.orderNo} — أرسل البديل`,
        messageAr: `${cleanNote} (قيمة القطعة الأصلية: ${basePrice.toFixed(2)} ر.س — يُحسب أي فرق بسعر صرف يوم الطلب).`,
        currency: target.currency,
        remainingAfterLocal: target.remainingLocal,
        note: cleanNote,
      });

      showToast('تم إرسال إشعار القطعة المنتهية وطلب البديل للعميل ✓', 'success');
    },
    [orders, pushNotification, showToast, user.firstName, user.lastName],
  );

  const submitCustomerReplacement = useCallback(
    (params: {
      orderId: string;
      productUrl: string;
      title: string;
      priceSar: number;
      imageUrl?: string;
      color?: string;
      size?: string;
      note?: string;
    }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const cleanUrl = sanitizeExternalUrl(params.productUrl);
      const cleanImageUrl = sanitizeImageUrl(params.imageUrl);
      const cleanPriceSar = roundMoney(Math.max(0.1, params.priceSar), 'sar');
      if (!cleanUrl && !params.title.trim()) {
        showToast('أدخل رابط القطعة البديلة أو اسمها أولاً', 'error');
        return;
      }
      const matchedItem = target.replacementTargetGoodsId
        ? target.items.find((i) => i.goodsId === target.replacementTargetGoodsId)
        : target.items[0];
      const baseSar =
        target.replacementTargetPriceSar && target.replacementTargetPriceSar > 0
          ? target.replacementTargetPriceSar
          : matchedItem?.unitPriceSar ?? 0;

      // Use locked order exchange rate from order creation day!
      const lockedRate = safeExchangeRate(target.exchangeRate || rateForCurrency(target.currency, settings));
      const diffSar = roundMoney(cleanPriceSar - baseSar, 'sar');
      const diffLocal = roundMoney(diffSar * lockedRate, target.currency);
      const parsed = cleanUrl ? parseSheinProductUrl(cleanUrl) : null;
      const now = new Date().toISOString();

      const proposal: ReplacementProposal = {
        productUrl: cleanUrl || sanitizeExternalUrl(matchedItem?.productUrl) || '',
        title: params.title.trim() || parsed?.suggestedTitle || 'قطعة بديلة من العميل',
        priceSar: cleanPriceSar,
        imageUrl: cleanImageUrl || sanitizeImageUrl(matchedItem?.imageUrl) || '',
        color: params.color?.trim() || '',
        size: params.size?.trim() || '',
        note: params.note?.trim() || '',
        diffSar,
        diffLocal,
        submittedAt: now,
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                replacementStatus: 'customer_submitted',
                replacementProposal: proposal,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: `اقترح العميل بديلاً: ${proposal.title} (${cleanPriceSar.toFixed(2)} ر.س · فرق ${diffSar >= 0 ? '+' : ''}${diffSar.toFixed(2)} ر.س)`,
                    byName: 'العميل',
                  },
                ],
              },
        ),
      );
      showToast('تم إرسال رابط البديل ومواصفاته للمراجعة واعتماد فرق السعر ✓', 'success');
    },
    [orders, settings, showToast],
  );

  const resolveCustomerReplacement = useCallback(
    (params: { orderId: string; approve: boolean; note?: string }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target || !target.replacementProposal) return;
      const proposal = target.replacementProposal;
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || 'إدارة يمن سيلو';

      if (!params.approve) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id !== params.orderId
              ? o
              : {
                  ...o,
                  replacementStatus: 'rejected',
                  updatedAt: now,
                  timeline: [
                    ...o.timeline,
                    {
                      status: o.status,
                      at: now,
                      note: `رفض البديل المقترح (${proposal.title}): ${params.note?.trim() || 'يرجى إرسال بديل آخر'}`,
                      byName: actor,
                    },
                  ],
                },
          ),
        );
        pushNotification({
          orderId: target.id,
          orderNo: target.orderNo,
          type: 'replacement',
          titleAr: `يرجى تعديل البديل للطلب ${target.orderNo}`,
          messageAr: params.note?.trim() || `البديل (${proposal.title}) غير متوفر، يرجى إرسال خيار آخر.`,
          currency: target.currency,
        });
        showToast('تم رفض البديل وإبلاغ العميل', 'info');
        return;
      }

      const lockedRate = safeExchangeRate(target.exchangeRate);
      const diffSar = proposal.diffSar;
      const diffLocal = roundMoney(diffSar * lockedRate, target.currency);

      let nextTotalSar = target.totalSar;
      let nextTotalLocal = target.totalLocal;
      let nextRemainingSar = target.remainingSar;
      let nextRemainingLocal = target.remainingLocal;
      let walletCreditSar = 0;

      if (diffSar > 0) {
        nextTotalSar = roundMoney(target.totalSar + diffSar, 'sar');
        nextTotalLocal = roundMoney(target.totalLocal + diffLocal, target.currency);
        nextRemainingSar = roundMoney(target.remainingSar + diffSar, 'sar');
        nextRemainingLocal = roundMoney(target.remainingLocal + diffLocal, target.currency);
      } else if (diffSar < 0) {
        const absSar = Math.abs(diffSar);
        const absLocal = Math.abs(diffLocal);
        nextTotalSar = Math.max(0, roundMoney(target.totalSar - absSar, 'sar'));
        nextTotalLocal = Math.max(0, roundMoney(target.totalLocal - absLocal, target.currency));
        if (target.remainingLocal > 0) {
          const deductLocal = Math.min(target.remainingLocal, absLocal);
          nextRemainingLocal = Math.max(0, roundMoney(target.remainingLocal - deductLocal, target.currency));
          nextRemainingSar = Math.max(0, roundMoney(nextRemainingLocal / Math.max(0.01, lockedRate), 'sar'));
          const leftoverLocal = absLocal - deductLocal;
          if (leftoverLocal > 0.05) {
            walletCreditSar = roundMoney(leftoverLocal / Math.max(0.01, lockedRate), 'sar');
          }
        } else {
          walletCreditSar = absSar;
        }
      }

      const matchedIdx = target.replacementTargetGoodsId
        ? target.items.findIndex((it) => it.goodsId === target.replacementTargetGoodsId)
        : 0;
      const parsedAlt = proposal.productUrl ? parseSheinProductUrl(proposal.productUrl) : null;
      const altGoodsId =
        parsedAlt?.goodsId ||
        target.replacementTargetGoodsId ||
        `ALT-${Date.now().toString(36).slice(-5)}`;
      const replacedOrigGoodsId =
        target.replacementTargetGoodsId ||
        (matchedIdx >= 0 ? target.items[matchedIdx]?.goodsId : undefined);
      const replacementItem = {
        goodsId: altGoodsId,
        sku: `ALT-${altGoodsId}${proposal.size ? `-${proposal.size}` : ''}`,
        title: proposal.title,
        imageUrl: proposal.imageUrl || (matchedIdx >= 0 ? target.items[matchedIdx].imageUrl : ''),
        size: proposal.size || 'قياسي',
        color: proposal.color || '',
        qty: matchedIdx >= 0 ? target.items[matchedIdx].qty : 1,
        unitPriceSar: proposal.priceSar,
        productUrl: proposal.productUrl,
        isReplacement: true,
        replacedGoodsId: replacedOrigGoodsId,
      };
      const nextItems =
        matchedIdx >= 0
          ? target.items.map((it, i) => (i === matchedIdx ? replacementItem : it))
          : [...target.items, replacementItem];

      const resolutionNote =
        diffSar > 0
          ? `اعتماد البديل «${proposal.title}» وإضافة فرق السعر (${formatMoney(diffLocal, target.currency)}) على الطلب`
          : diffSar < 0
          ? `اعتماد البديل «${proposal.title}» واحتساب الوفر (${formatMoney(Math.abs(diffLocal), target.currency)}) ${walletCreditSar > 0 ? 'رصيداً في محفظتك' : 'خصماً من المتبقي'}`
          : `اعتماد البديل «${proposal.title}» بنفس قيمة القطعة الأصلية دون أي فرق`;

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                items: nextItems,
                totalSar: nextTotalSar,
                totalLocal: nextTotalLocal,
                remainingSar: nextRemainingSar,
                remainingLocal: nextRemainingLocal,
                replacementStatus: 'approved',
                replacementProposal: {
                  ...proposal,
                  note: params.note?.trim() || proposal.note || '',
                  resolvedAt: now,
                  resolvedBy: actor,
                },
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: resolutionNote,
                    byName: actor,
                  },
                ],
              },
        ),
      );

      if (walletCreditSar > 0) {
        const creditLocal = roundMoney(walletCreditSar * lockedRate, target.currency);
        setWalletBalanceSar((prev) => roundMoney(prev + walletCreditSar, 'sar'));
        setWalletMovements((prev) => [
          {
            id: `wmov_rep_${Date.now().toString(36)}`,
            type: 'credit',
            amountSar: walletCreditSar,
            amountLocal: creditLocal,
            currency: target.currency,
            reasonAr: `فائض سعر القطعة البديلة للطلب ${target.orderNo}`,
            orderNo: target.orderNo,
            createdAt: now,
          },
          ...prev,
        ]);
      }

      pushNotification({
        orderId: target.id,
        orderNo: target.orderNo,
        type: 'replacement',
        titleAr: `تم اعتماد البديل في طلبك ${target.orderNo} ✓`,
        messageAr: resolutionNote,
        currency: target.currency,
        remainingAfterLocal: nextRemainingLocal,
        proofUrl: proposal.imageUrl || '',
        note: resolutionNote,
      });

      showToast('تم اعتماد البديل وتسجيله في الطلب مع تسوية فرق السعر ✓', 'success');
    },
    [orders, pushNotification, showToast, user.firstName, user.lastName],
  );

  const submitDeliverySignature = useCallback(
    (params: {
      orderId: string;
      signatureDataUrl: string;
      recipientSignedName: string;
      deliveryPin?: string;
      note?: string;
    }) => {
      const safeSignatureUrl = sanitizeImageUrl(params.signatureDataUrl);
      if (!safeSignatureUrl) {
        showToast('يرجى رسم التوقيع الإلكتروني في المربع أولاً', 'error');
        return;
      }
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const now = new Date().toISOString();
      const signer = params.recipientSignedName.trim() || target.address.receiverName;
      const waybill: DeliveryWaybill = {
        waybillNo:
          target.deliveryWaybill?.waybillNo ||
          `DLV-${target.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
        dispatchedAt: target.deliveryWaybill?.dispatchedAt || now,
        courierName: target.deliveryWaybill?.courierName || target.courierName || 'مندوب يمن سيلو',
        receiverName: target.address.receiverName,
        receiverPhone: target.address.phone,
        city: target.address.city,
        addressLine: `${target.address.district} — ${target.address.line}`,
        codCollectLocal: target.remainingLocal,
        deliveredAt: now,
        deliveredProofUrl: target.deliveryWaybill?.deliveredProofUrl || target.proofImageUrl,
        recipientSignedName: signer,
        deliveryNote: params.note?.trim() || 'توقيع إلكتروني مؤكد باستلام الطلب سليماً',
        verifiedByName: signer,
        deliverySignatureUrl: safeSignatureUrl,
        deliveryPin: params.deliveryPin?.trim() || '',
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                status: 'delivered',
                shippingStage: 'delivered',
                deliverySigned: true,
                deliverySignedAt: now,
                deliverySignatureUrl: safeSignatureUrl,
                deliveryPin: params.deliveryPin?.trim() || '',
                deliveryWaybill: waybill,
                editingLocked: true,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: 'delivered',
                    at: now,
                    note: `توقيع إلكتروني باستلام الطلب من (${signer})${
                      params.deliveryPin?.trim() ? ` · PIN: ${params.deliveryPin.trim()}` : ''
                    }`,
                    byName: signer,
                  },
                ],
              },
        ),
      );

      pushNotification({
        orderId: target.id,
        orderNo: target.orderNo,
        receiptNo: waybill.waybillNo,
        type: 'shipping',
        titleAr: `تم استلام الطلب ${target.orderNo} بتوقيع إلكتروني موثق ✓`,
        messageAr: `وُثّق التوقيع الإلكتروني للمستلم (${signer}) وأُدرج في بوليصة التوصيل.`,
        currency: target.currency,
        remainingAfterLocal: target.remainingLocal,
      });

      showToast('تم حفظ التوقيع الإلكتروني وتأكيد استلام الطلب بنجاح ✓', 'success');
    },
    [orders, pushNotification, showToast],
  );

  const pushReceiptNotification = useCallback(
    (params: {
      order: Order;
      receipt: OrderReceipt;
      remainingAfterLocal: number;
    }) => {
      const { order, receipt, remainingAfterLocal } = params;
      const settled = remainingAfterLocal <= 0;
      const paidStr = formatMoney(receipt.amountLocal, order.currency);
      const remStr = formatMoney(remainingAfterLocal, order.currency);
      const notif: CustomerNotification = {
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        orderId: order.id,
        orderNo: order.orderNo,
        receiptNo: receipt.receiptNo,
        type: 'receipt',
        titleAr: settled
          ? `سداد كامل الطلب ${order.orderNo} ✓`
          : `إيصال سداد ${receipt.receiptNo} — طلب ${order.orderNo}`,
        messageAr: settled
          ? `تم استلام ${paidStr} وسداد كامل المبلغ المستحق للطلب.`
          : `تم استلام وخصم ${paidStr} · تنبيه: المتبقي عليك ${remStr}`,
        amountPaidLocal: receipt.amountLocal,
        remainingAfterLocal,
        currency: order.currency,
        proofUrl: receipt.proofUrl,
        note: receipt.note,
        createdAt: receipt.createdAt,
        read: false,
      };
      setNotifications((prev) => [notif, ...prev]);
    },
    [],
  );

  const confirmOrderPayment = useCallback(
    (orderId: string, approve: boolean, note?: string) => {
      const now = new Date().toISOString();
      const targetStatus: OrderStatus = approve ? 'processing' : 'unpaid';
      let createdReceipt: { order: Order; receipt: OrderReceipt; remainingAfter: number } | null =
        null;

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          if (!approve) {
            return {
              ...o,
              status: targetStatus,
              updatedAt: now,
              timeline: [
                ...o.timeline,
                {
                  status: targetStatus,
                  at: now,
                  note: note || 'تم رفض الحوالة — يرجى إعادة الإرسال',
                },
              ],
            };
          }

          const paidChunkLocal = Math.min(
            o.remainingLocal,
            o.payment?.amount && o.payment.amount > 0 ? o.payment.amount : o.upfrontDueLocal,
          );
          const nextPaidLocal = roundMoney(o.paidTotalLocal + paidChunkLocal, o.currency);
          const nextRemainingLocal = Math.max(
            0,
            roundMoney(o.totalLocal - nextPaidLocal, o.currency),
          );
          const nextPaidSar = roundMoney(
            nextPaidLocal / safeExchangeRate(o.exchangeRate),
            'sar',
          );
          const nextRemainingSar = Math.max(0, roundMoney(o.totalSar - nextPaidSar, 'sar'));

          const receiptNo = nextReceiptSequence();
          const receipt: OrderReceipt = {
            id: `rcp_${Date.now().toString(36)}`,
            receiptNo,
            orderId: o.id,
            orderNo: o.orderNo,
            amountLocal: paidChunkLocal,
            amountSar: roundMoney(paidChunkLocal / safeExchangeRate(o.exchangeRate), 'sar'),
            refNo: o.payment?.refNo || '—',
            senderName: o.payment?.senderName || o.address.receiverName,
            note:
              note ||
              (o.paymentPlan === 'half_deferred'
                ? 'اعتماد الدفعة الأولى (طلب آجل 50%)'
                : 'اعتماد الدفع الكامل للطلب'),
            proofUrl: o.payment?.proofUrl || '',
            status: 'approved',
            source: 'customer',
            verification: o.payment?.verification ?? null,
            remainingAfterLocal: nextRemainingLocal,
            createdAt: now,
            reviewedAt: now,
            reviewedBy: `${user.firstName} ${user.lastName}`,
          };

          const updatedOrder: Order = {
            ...o,
            status: targetStatus,
            paidTotalLocal: nextPaidLocal,
            paidTotalSar: nextPaidSar,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            receipts: [receipt, ...o.receipts],
            approvedAt: now,
            approvedByName: `${user.firstName} ${user.lastName}`,
            editingLocked: true,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: targetStatus,
                at: now,
                note:
                  note ||
                  (nextRemainingLocal > 0
                    ? `تم تأكيد الدفعة (${receiptNo}) — المتبقي ${formatMoney(nextRemainingLocal, o.currency)}`
                    : `تم تأكيد الحوالة وسداد الطلب بالكامل (${receiptNo})`),
              },
            ],
          };

          createdReceipt = {
            order: updatedOrder,
            receipt,
            remainingAfter: nextRemainingLocal,
          };
          return updatedOrder;
        }),
      );

      if (createdReceipt) {
        pushReceiptNotification({
          order: (createdReceipt as { order: Order }).order,
          receipt: (createdReceipt as { receipt: OrderReceipt }).receipt,
          remainingAfterLocal: (createdReceipt as { remainingAfter: number }).remainingAfter,
        });
      }

      showToast(
        approve
          ? 'تم تأكيد الحوالة وإصدار الإيصال وإشعار العميل'
          : 'تم رفض الحوالة وإعادة الطلب لحالة غير مدفوع',
        approve ? 'success' : 'info',
      );
    },
    [nextReceiptSequence, pushReceiptNotification, showToast, user.firstName, user.lastName],
  );

  const submitCustomerReceipt = useCallback(
    (params: {
      orderId: string;
      amountLocal: number;
      refNo: string;
      senderName: string;
      note: string;
      proofUrl: string;
      verification?: TransferVerificationResult | null;
    }): OrderReceipt | null => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) {
        showToast('الطلب غير موجود', 'error');
        return null;
      }
      if (params.amountLocal <= 0) {
        showToast('أدخل مبلغاً صحيحاً', 'error');
        return null;
      }
      const now = new Date().toISOString();
      const receiptNo = nextReceiptSequence();
      const receipt: OrderReceipt = {
        id: `rcp_${Date.now().toString(36)}`,
        receiptNo,
        orderId: target.id,
        orderNo: target.orderNo,
        amountLocal: roundMoney(params.amountLocal, target.currency),
        amountSar: roundMoney(params.amountLocal / safeExchangeRate(target.exchangeRate), 'sar'),
        refNo: params.refNo.trim(),
        senderName: params.senderName.trim(),
        note: params.note.trim(),
        proofUrl: sanitizeImageUrl(params.proofUrl),
        status: 'pending',
        source: 'customer',
        verification: params.verification ?? null,
        remainingAfterLocal: target.remainingLocal,
        createdAt: now,
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.id === params.orderId
            ? {
                ...o,
                receipts: [receipt, ...o.receipts],
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: `رفع العميل إشعار سداد (${receiptNo}) بانتظار المراجعة`,
                  },
                ],
              }
            : o,
        ),
      );
      showToast(`تم إرسال الإيصال ${receiptNo} للمحاسب للمطابقة والاعتماد`, 'success');
      return receipt;
    },
    [nextReceiptSequence, orders, showToast],
  );

  const issueAdminReceipt = useCallback(
    (params: {
      orderId: string;
      amountLocal: number;
      refNo: string;
      senderName?: string;
      note: string;
      proofUrl: string;
      verification?: TransferVerificationResult | null;
    }): OrderReceipt | null => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) {
        showToast('رقم الطلب غير موجود', 'error');
        return null;
      }
      const chunkLocal = Math.min(
        target.remainingLocal,
        roundMoney(Math.max(0, params.amountLocal), target.currency),
      );
      if (chunkLocal <= 0) {
        showToast('المبلغ غير صالح أو لا يوجد متبقٍ على هذا الطلب', 'error');
        return null;
      }

      const now = new Date().toISOString();
      const receiptNo = nextReceiptSequence();
      const nextPaidLocal = roundMoney(target.paidTotalLocal + chunkLocal, target.currency);
      const nextRemainingLocal = Math.max(
        0,
        roundMoney(target.totalLocal - nextPaidLocal, target.currency),
      );
      const nextPaidSar = roundMoney(
        nextPaidLocal / safeExchangeRate(target.exchangeRate),
        'sar',
      );
      const nextRemainingSar = Math.max(0, roundMoney(target.totalSar - nextPaidSar, 'sar'));

      const receipt: OrderReceipt = {
        id: `rcp_${Date.now().toString(36)}`,
        receiptNo,
        orderId: target.id,
        orderNo: target.orderNo,
        amountLocal: chunkLocal,
        amountSar: roundMoney(chunkLocal / safeExchangeRate(target.exchangeRate), 'sar'),
        refNo: params.refNo.trim() || receiptNo,
        senderName: params.senderName?.trim() || target.address.receiverName,
        note: params.note.trim(),
        proofUrl: sanitizeImageUrl(params.proofUrl),
        status: 'approved',
        source: 'admin',
        verification: params.verification ?? null,
        remainingAfterLocal: nextRemainingLocal,
        createdAt: now,
        reviewedAt: now,
        reviewedBy: `${user.firstName} ${user.lastName}`,
      };

      const nextStatus: OrderStatus =
        target.status === 'unpaid' || target.status === 'verifying'
          ? 'processing'
          : target.status;

      const updatedOrder: Order = {
        ...target,
        status: nextStatus,
        paidTotalLocal: nextPaidLocal,
        paidTotalSar: nextPaidSar,
        remainingLocal: nextRemainingLocal,
        remainingSar: nextRemainingSar,
        receipts: [receipt, ...target.receipts],
        editingLocked: true,
        updatedAt: now,
        timeline: [
          ...target.timeline,
          {
            status: nextStatus,
            at: now,
            note:
              nextRemainingLocal === 0
                ? `إصدار إيصال ${receiptNo} — تم سداد كامل المبلغ ✓`
                : `إصدار إيصال ${receiptNo} بخصم ${formatMoney(chunkLocal, target.currency)} — المتبقي ${formatMoney(nextRemainingLocal, target.currency)}`,
            byName: `${user.firstName} ${user.lastName}`,
          },
        ],
      };

      setOrders((prev) => prev.map((o) => (o.id === target.id ? updatedOrder : o)));
      pushReceiptNotification({
        order: updatedOrder,
        receipt,
        remainingAfterLocal: nextRemainingLocal,
      });

      showToast(
        nextRemainingLocal === 0
          ? `تم إصدار الإيصال ${receiptNo} وسداد الطلب بالكامل وإشعار العميل ✓`
          : `تم إصدار الإيصال ${receiptNo} وإشعار العميل بالمتبقي`,
        'success',
      );
      return receipt;
    },
    [
      nextReceiptSequence,
      orders,
      pushReceiptNotification,
      showToast,
      user.firstName,
      user.lastName,
    ],
  );

  const reviewCustomerReceipt = useCallback(
    (params: { orderId: string; receiptId: string; approve: boolean; note?: string }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const rcp = target.receipts.find((r) => r.id === params.receiptId);
      if (!rcp || rcp.status !== 'pending') return;

      const now = new Date().toISOString();
      if (!params.approve) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === target.id
              ? {
                  ...o,
                  updatedAt: now,
                  receipts: o.receipts.map((r) =>
                    r.id === rcp.id
                      ? {
                          ...r,
                          status: 'rejected',
                          rejectReason: params.note || 'بيانات غير مطابقة للصورة',
                          reviewedAt: now,
                          reviewedBy: `${user.firstName} ${user.lastName}`,
                        }
                      : r,
                  ),
                  timeline: [
                    ...o.timeline,
                    {
                      status: o.status,
                      at: now,
                      note: `رفض الإيصال ${rcp.receiptNo}: ${params.note || 'يرجى المراجعة'}`,
                    },
                  ],
                }
              : o,
          ),
        );
        showToast(`تم رفض الإيصال ${rcp.receiptNo}`, 'info');
        return;
      }

      const chunkLocal = Math.min(target.remainingLocal, rcp.amountLocal);
      const nextPaidLocal = roundMoney(target.paidTotalLocal + chunkLocal, target.currency);
      const nextRemainingLocal = Math.max(
        0,
        roundMoney(target.totalLocal - nextPaidLocal, target.currency),
      );
      const nextPaidSar = roundMoney(
        nextPaidLocal / safeExchangeRate(target.exchangeRate),
        'sar',
      );
      const nextRemainingSar = Math.max(0, roundMoney(target.totalSar - nextPaidSar, 'sar'));
      const nextStatus: OrderStatus =
        target.status === 'unpaid' || target.status === 'verifying'
          ? 'processing'
          : target.status;

      const approvedReceipt: OrderReceipt = {
        ...rcp,
        amountLocal: chunkLocal,
        status: 'approved',
        remainingAfterLocal: nextRemainingLocal,
        note: params.note ? `${rcp.note ? `${rcp.note} · ` : ''}${params.note}` : rcp.note,
        reviewedAt: now,
        reviewedBy: `${user.firstName} ${user.lastName}`,
      };

      const updatedOrder: Order = {
        ...target,
        status: nextStatus,
        paidTotalLocal: nextPaidLocal,
        paidTotalSar: nextPaidSar,
        remainingLocal: nextRemainingLocal,
        remainingSar: nextRemainingSar,
        editingLocked: true,
        updatedAt: now,
        receipts: target.receipts.map((r) => (r.id === rcp.id ? approvedReceipt : r)),
        timeline: [
          ...target.timeline,
          {
            status: nextStatus,
            at: now,
            note:
              nextRemainingLocal === 0
                ? `اعتماد إيصال ${rcp.receiptNo} — تم السداد بالكامل ✓`
                : `اعتماد إيصال ${rcp.receiptNo} — المتبقي ${formatMoney(nextRemainingLocal, target.currency)}`,
          },
        ],
      };

      setOrders((prev) => prev.map((o) => (o.id === target.id ? updatedOrder : o)));
      pushReceiptNotification({
        order: updatedOrder,
        receipt: approvedReceipt,
        remainingAfterLocal: nextRemainingLocal,
      });
      showToast(`تم اعتماد الإيصال ${rcp.receiptNo} وإشعار العميل`, 'success');
    },
    [orders, pushReceiptNotification, showToast, user.firstName, user.lastName],
  );

  const unreadNotificationsCount = useMemo(
    () =>
      notifications.filter(
        (n) => !n.read && (isMarketer || n.type !== 'marketer_discount'),
      ).length,
    [isMarketer, notifications],
  );

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const cancelOrderByCustomer = useCallback(
    (orderId: string, reason = ''): boolean => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return false;
      if (!canCustomerCancelOrder(target)) {
        showToast('تعذر الإلغاء: انتهت مهلة الـ 24 ساعة أو تم شحن الطلب بالفعل', 'error');
        return false;
      }
      const now = new Date().toISOString();
      const cleanReason = reason.trim() || 'إلغاء من العميل خلال مهلة الـ 24 ساعة';
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'cancelled',
                cancelledAt: now,
                cancelReason: cleanReason,
                cancelledBy: `${user.firstName} ${user.lastName}`,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: 'cancelled',
                    at: now,
                    note: `إلغاء خلال مهلة الـ 24 ساعة (${cleanReason})`,
                    byName: 'العميل',
                  },
                ],
              }
            : o,
        ),
      );
      showToast('تم إلغاء الطلب بنجاح', 'info');
      return true;
    },
    [orders, showToast, user.firstName, user.lastName],
  );

  const managerUpdateOrder = useCallback(
    (params: {
      orderId: string;
      status: OrderStatus;
      trackingNo: string;
      courierName: string;
      receiverName: string;
      phone: string;
      city: string;
      district: string;
      line: string;
      paidTotalLocal: number;
      senderName?: string;
      refNo?: string;
      auditNote: string;
    }) => {
      if (user.role !== 'manager' || user.isSharedAccount) {
        showToast('تصحيح بيانات الطلبات متاح للمدير العام الرئيسي فقط', 'error');
        return;
      }
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const clampedPaidLocal = Math.max(0, Math.min(o.totalLocal, roundMoney(params.paidTotalLocal, o.currency)));
          const nextRemainingLocal = Math.max(0, roundMoney(o.totalLocal - clampedPaidLocal, o.currency));
          const nextPaidSar = roundMoney(clampedPaidLocal / safeExchangeRate(o.exchangeRate), 'sar');
          const nextRemainingSar = Math.max(0, roundMoney(o.totalSar - nextPaidSar, 'sar'));
          return {
            ...o,
            status: params.status,
            trackingNo: params.trackingNo.trim(),
            courierName: params.courierName.trim(),
            paidTotalLocal: clampedPaidLocal,
            paidTotalSar: nextPaidSar,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            address: {
              ...o.address,
              receiverName: params.receiverName.trim() || o.address.receiverName,
              phone: params.phone.trim() || o.address.phone,
              city: params.city.trim() || o.address.city,
              district: params.district.trim(),
              line: params.line.trim() || o.address.line,
            },
            payment: o.payment
              ? {
                  ...o.payment,
                  senderName: params.senderName?.trim() || o.payment.senderName,
                  refNo: params.refNo?.trim() || o.payment.refNo,
                }
              : o.payment,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: params.status,
                at: now,
                note: `تصحيح إداري (المدير): ${params.auditNote.trim() || 'تعديل بيانات مدخلة خطأ'}`,
                byName: `${user.firstName} ${user.lastName}`,
              },
            ],
          };
        }),
      );
      showToast('تم حفظ التصحيح الإداري للطلب وتحديث السجل ✓', 'success');
    },
    [showToast, user.firstName, user.isSharedAccount, user.lastName, user.role],
  );

  const managerDeleteOrder = useCallback(
    (orderId: string, reason = 'حذف إداري بواسطة المدير الرئيسي') => {
      if (!isPrimaryManager) {
        showToast('حذف الطلبات متاح للمدير العام الرئيسي فقط', 'error');
        return;
      }
      const target = orders.find((o) => o.id === orderId);
      if (!target) return;
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || user.email;
      const cleanReason = reason.trim() || 'حذف إداري بواسطة المدير الرئيسي';
      const archive: DeletedRecordArchive = {
        id: `del_${Date.now().toString(36)}`,
        entityType: 'order',
        entityId: target.id,
        entityLabel: target.orderNo,
        reason: cleanReason,
        deletedBy: actor,
        deletedAt: now,
        snapshot: target,
      };
      setDeletedRecords((prev) => [archive, ...prev]);
      appendAuditLog(
        'حذف طلب وأرشفته',
        'order',
        target.id,
        `سبب الحذف: ${cleanReason}`,
        target.orderNo,
      );
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      setNotifications((prev) => prev.filter((n) => n.orderId !== orderId));
      if (selectedOrderId === orderId) {
        setSelectedOrderId(null);
      }
      showToast(`تم حذف الطلب ${target.orderNo} وحفظ نسخته في الأرشيف ✓`, 'info');
    },
    [appendAuditLog, isPrimaryManager, orders, selectedOrderId, showToast, user.email, user.firstName, user.lastName],
  );

  const managerDeleteReceipt = useCallback(
    (orderId: string, receiptId: string, reason = 'حذف إيصال خاطئ') => {
      if (!isPrimaryManager) {
        showToast('حذف الإيصالات الخاطئة متاح للمدير العام الرئيسي فقط', 'error');
        return;
      }
      const targetOrder = orders.find((o) => o.id === orderId);
      const targetRcp = targetOrder?.receipts.find((r) => r.id === receiptId);
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || user.email;
      const cleanReason = reason.trim() || 'حذف إيصال خاطئ';

      if (targetOrder && targetRcp) {
        setDeletedRecords((prev) => [
          {
            id: `del_${Date.now().toString(36)}`,
            entityType: 'receipt',
            entityId: targetRcp.id,
            entityLabel: `${targetOrder.orderNo} · ${targetRcp.receiptNo}`,
            parentOrderId: targetOrder.id,
            reason: cleanReason,
            deletedBy: actor,
            deletedAt: now,
            snapshot: targetRcp,
          },
          ...prev,
        ]);
        appendAuditLog(
          'حذف إيصال سداد وأرشفته',
          'receipt',
          targetRcp.id,
          `طلب ${targetOrder.orderNo} · سبب: ${cleanReason}`,
          targetRcp.receiptNo,
        );
      }

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const remainingReceipts = o.receipts.filter((r) => r.id !== receiptId);
          const approvedSum = remainingReceipts
            .filter((r) => r.status === 'approved')
            .reduce((s, r) => s + r.amountLocal, 0);
          const nextPaidLocal = Math.min(o.totalLocal, roundMoney(approvedSum, o.currency));
          const nextRemainingLocal = Math.max(0, roundMoney(o.totalLocal - nextPaidLocal, o.currency));
          const nextPaidSar = roundMoney(nextPaidLocal / safeExchangeRate(o.exchangeRate), 'sar');
          const nextRemainingSar = Math.max(0, roundMoney(o.totalSar - nextPaidSar, 'sar'));
          return {
            ...o,
            receipts: remainingReceipts,
            paidTotalLocal: nextPaidLocal,
            paidTotalSar: nextPaidSar,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `حذف إيصال خاطئ (${cleanReason}) وإعادة احتساب الرصيد`,
                byName: actor,
              },
            ],
          };
        }),
      );
      showToast('تم حذف الإيصال الخاطئ وأرشفته وإعادة احتساب الرصيد ✓', 'info');
    },
    [appendAuditLog, isPrimaryManager, orders, showToast, user.email, user.firstName, user.lastName],
  );

  const createOrderRefund = useCallback(
    (params: {
      orderId: string;
      reason: RefundReason;
      reasonNote?: string;
      items: RefundedItemLine[];
      amountSar: number;
      amountLocal: number;
      settlementMethod: RefundSettlementMethod;
      bankOrWalletName?: string;
      payoutAccountNumber?: string;
      payoutAccountHolder?: string;
      transferRefNo?: string;
      transferProofUrl?: string;
      completeImmediately?: boolean;
    }): OrderRefund | null => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) {
        showToast('الطلب غير موجود', 'error');
        return null;
      }
      if (params.items.length === 0) {
        showToast('اختر قطعة واحدة على الأقل للاسترداد', 'error');
        return null;
      }
      const amountLocal = roundMoney(Math.max(0, params.amountLocal), target.currency);
      const amountSar = roundMoney(Math.max(0, params.amountSar), 'sar');
      if (amountLocal <= 0) {
        showToast('مبلغ الاسترداد يجب أن يكون أكبر من صفر', 'error');
        return null;
      }

      const now = new Date().toISOString();
      const refundRefNo = nextRefundSequence();
      const actorName = `${user.firstName} ${user.lastName}`.trim() || 'إدارة يمن سيلو';
      const bankOrWalletName = (params.bankOrWalletName || '').trim();
      const payoutAccountNumber = (params.payoutAccountNumber || '').trim();
      const payoutAccountHolder =
        (params.payoutAccountHolder || '').trim() || target.address.receiverName;
      const transferRefNo = (params.transferRefNo || '').trim();
      const transferProofUrl = sanitizeImageUrl(params.transferProofUrl);

      const isDeduct = params.settlementMethod === 'deduct_remaining';
      const shouldCompleteNow = Boolean(
        params.completeImmediately ||
          (isDeduct && target.remainingLocal > 0) ||
          (transferRefNo && transferProofUrl && payoutAccountNumber),
      );

      const status = shouldCompleteNow
        ? 'completed'
        : isDeduct || payoutAccountNumber
        ? 'ready_to_transfer'
        : 'pending_account';

      const deductedLocal =
        shouldCompleteNow && isDeduct
          ? roundMoney(Math.min(target.remainingLocal, amountLocal), target.currency)
          : 0;

      const refund: OrderRefund = {
        id: `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        refundRefNo,
        orderId: target.id,
        orderNo: target.orderNo,
        reason: params.reason,
        reasonNote: params.reasonNote?.trim() || '',
        items: params.items,
        amountSar,
        amountLocal,
        currency: target.currency,
        settlementMethod: params.settlementMethod,
        bankOrWalletName: bankOrWalletName || (isDeduct ? 'خصم من رصيد الطلب الآجل' : ''),
        payoutAccountNumber,
        payoutAccountHolder,
        transferRefNo,
        transferProofUrl,
        status,
        deductedFromRemainingLocal: deductedLocal,
        createdAt: now,
        createdBy: actorName,
        ...(shouldCompleteNow ? { completedAt: now, completedBy: actorName } : {}),
      };

      const nextRemainingLocal =
        deductedLocal > 0
          ? Math.max(0, roundMoney(target.remainingLocal - deductedLocal, target.currency))
          : target.remainingLocal;
      const nextRemainingSar =
        deductedLocal > 0
          ? Math.max(
              0,
              roundMoney(nextRemainingLocal / safeExchangeRate(target.exchangeRate), 'sar'),
            )
          : target.remainingSar;

      const reasonLabel = REFUND_REASON_LABELS[params.reason];
      const timelineNote =
        status === 'completed'
          ? isDeduct
            ? `استرداد مالي (${refundRefNo}) بخصم ${formatMoney(deductedLocal, target.currency)} من متبقي الطلب — ${reasonLabel}`
            : `إتمام استرداد مالي (${refundRefNo}) بمبلغ ${formatMoney(amountLocal, target.currency)} — مرجع الحوالة ${transferRefNo || 'مرفق'}`
          : status === 'pending_account'
          ? `فتح طلب استرداد (${refundRefNo}) بمبلغ ${formatMoney(amountLocal, target.currency)} (${reasonLabel}) — بانتظار إدخال رقم حساب العميل`
          : `إنشاء طلب استرداد (${refundRefNo}) بمبلغ ${formatMoney(amountLocal, target.currency)} — جاهز للتحويل لحساب ${payoutAccountNumber}`;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === target.id
            ? {
                ...o,
                remainingLocal: nextRemainingLocal,
                remainingSar: nextRemainingSar,
                refunds: [refund, ...(o.refunds ?? [])],
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: timelineNote,
                    byName: actorName,
                  },
                ],
              }
            : o,
        ),
      );

      const notif: CustomerNotification = {
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        orderId: target.id,
        orderNo: target.orderNo,
        receiptNo: refundRefNo,
        titleAr:
          status === 'completed'
            ? `تم استرداد ${formatMoney(amountLocal, target.currency)} (${refundRefNo}) ✓`
            : status === 'pending_account'
            ? `مطلوب رقم حسابك لاسترداد ${formatMoney(amountLocal, target.currency)}`
            : `طلب استرداد مالي ${refundRefNo} قيد التحويل`,
        messageAr:
          status === 'completed'
            ? isDeduct
              ? `تم خصم ${formatMoney(deductedLocal, target.currency)} من المتبقي على طلبك ${target.orderNo} لـ (${reasonLabel}).`
              : `تم تحويل مبلغ الاسترداد إلى حسابك (${payoutAccountNumber}) بمرجع حوالة ${transferRefNo || refundRefNo}.`
            : status === 'pending_account'
            ? `تعذّر تجهيز ${params.items.length} قطعة (${reasonLabel}). افتح تفاصيل الطلب ${target.orderNo} وأدخل رقم حسابك لتحويل المبلغ فوراً.`
            : `جاري تحويل استرداد بقيمة ${formatMoney(amountLocal, target.currency)} إلى حسابك (${payoutAccountNumber}).`,
        amountPaidLocal: amountLocal,
        remainingAfterLocal: nextRemainingLocal,
        currency: target.currency,
        proofUrl: transferProofUrl,
        note: params.reasonNote?.trim() || reasonLabel,
        createdAt: now,
        read: false,
      };
      setNotifications((prev) => [notif, ...prev]);

      showToast(
        status === 'completed'
          ? `تم اعتماد سند الاسترداد ${refundRefNo} وإشعار العميل ✓`
          : `تم إنشاء سند الاسترداد ${refundRefNo} بنجاح ✓`,
        'success',
      );
      return refund;
    },
    [nextRefundSequence, orders, showToast, user.firstName, user.lastName],
  );

  const submitCustomerRefundPayoutAccount = useCallback(
    (params: {
      orderId: string;
      refundId: string;
      bankOrWalletName: string;
      payoutAccountNumber: string;
      payoutAccountHolder: string;
    }) => {
      const bank = params.bankOrWalletName.trim();
      const accNo = params.payoutAccountNumber.trim();
      const holder = params.payoutAccountHolder.trim();
      if (!bank || !accNo) {
        showToast('أدخل اسم البنك/المحفظة ورقم الحساب المسترد إليه', 'error');
        return;
      }
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const refunds = (o.refunds ?? []).map((rf) =>
            rf.id === params.refundId && rf.status !== 'completed' && rf.status !== 'cancelled'
              ? {
                  ...rf,
                  bankOrWalletName: bank,
                  payoutAccountNumber: accNo,
                  payoutAccountHolder: holder || o.address.receiverName,
                  status: 'ready_to_transfer' as const,
                }
              : rf,
          );
          const targetRf = refunds.find((r) => r.id === params.refundId);
          return {
            ...o,
            refunds,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `أدخل العميل حساب الاسترداد للسند ${targetRf?.refundRefNo || ''}: ${bank} (${accNo})`,
              },
            ],
          };
        }),
      );
      showToast('تم حفظ رقم حساب الاسترداد وإبلاغ المحاسبة للتحويل ✓', 'success');
    },
    [showToast],
  );

  const completeOrderRefund = useCallback(
    (params: {
      orderId: string;
      refundId: string;
      bankOrWalletName?: string;
      payoutAccountNumber?: string;
      payoutAccountHolder?: string;
      transferRefNo: string;
      transferProofUrl: string;
      note?: string;
    }) => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return;
      const existing = (target.refunds ?? []).find((r) => r.id === params.refundId);
      if (!existing || existing.status === 'cancelled') return;

      const isDeduct = existing.settlementMethod === 'deduct_remaining';
      const accNo = (params.payoutAccountNumber ?? existing.payoutAccountNumber).trim();
      if (!isDeduct && !accNo) {
        showToast('أدخل رقم الحساب المراد استرداد الأموال إليه أولاً', 'error');
        return;
      }
      if (!isDeduct && !params.transferProofUrl && !existing.transferProofUrl) {
        showToast('يرجى إرفاق صورة إشعار حوالة الاسترداد', 'error');
        return;
      }

      const now = new Date().toISOString();
      const actorName = `${user.firstName} ${user.lastName}`.trim() || 'المحاسبة';
      const nextTransferRef = params.transferRefNo.trim() || existing.transferRefNo || existing.refundRefNo;
      const nextProof =
        sanitizeImageUrl(params.transferProofUrl) || sanitizeImageUrl(existing.transferProofUrl) || '';
      const nextBank =
        (params.bankOrWalletName ?? existing.bankOrWalletName).trim() ||
        (isDeduct ? 'خصم من رصيد الطلب الآجل' : '');
      const nextHolder =
        (params.payoutAccountHolder ?? existing.payoutAccountHolder).trim() ||
        target.address.receiverName;

      const shouldApplyDeduct =
        isDeduct && existing.status !== 'completed' && target.remainingLocal > 0;
      const deductedLocal = shouldApplyDeduct
        ? roundMoney(Math.min(target.remainingLocal, existing.amountLocal), target.currency)
        : existing.deductedFromRemainingLocal || 0;
      const nextRemainingLocal = shouldApplyDeduct
        ? Math.max(0, roundMoney(target.remainingLocal - deductedLocal, target.currency))
        : target.remainingLocal;
      const nextRemainingSar = shouldApplyDeduct
        ? Math.max(
            0,
            roundMoney(nextRemainingLocal / safeExchangeRate(target.exchangeRate), 'sar'),
          )
        : target.remainingSar;

      const updatedRefund: OrderRefund = {
        ...existing,
        bankOrWalletName: nextBank,
        payoutAccountNumber: accNo,
        payoutAccountHolder: nextHolder,
        transferRefNo: nextTransferRef,
        transferProofUrl: nextProof,
        reasonNote: params.note?.trim() || existing.reasonNote,
        status: 'completed',
        deductedFromRemainingLocal: deductedLocal,
        completedAt: now,
        completedBy: actorName,
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.id === target.id
            ? {
                ...o,
                remainingLocal: nextRemainingLocal,
                remainingSar: nextRemainingSar,
                refunds: (o.refunds ?? []).map((r) => (r.id === existing.id ? updatedRefund : r)),
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: isDeduct
                      ? `إتمام تسوية الاسترداد (${existing.refundRefNo}) بخصم ${formatMoney(deductedLocal, target.currency)} من المتبقي`
                      : `إتمام تحويل الاسترداد (${existing.refundRefNo}) لحساب ${accNo} · مرجع الحوالة: ${nextTransferRef}`,
                    byName: actorName,
                  },
                ],
              }
            : o,
        ),
      );

      const notif: CustomerNotification = {
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        orderId: target.id,
        orderNo: target.orderNo,
        receiptNo: existing.refundRefNo,
        titleAr: `تم تحويل الاسترداد ${existing.refundRefNo} ✓`,
        messageAr: isDeduct
          ? `تم خصم ${formatMoney(deductedLocal, target.currency)} من المتبقي على طلبك ${target.orderNo}.`
          : `تم تحويل ${formatMoney(existing.amountLocal, target.currency)} إلى ${nextBank} (${accNo}) · مرجع الحوالة: ${nextTransferRef}`,
        amountPaidLocal: existing.amountLocal,
        remainingAfterLocal: nextRemainingLocal,
        currency: target.currency,
        proofUrl: nextProof,
        note: params.note?.trim() || REFUND_REASON_LABELS[existing.reason],
        createdAt: now,
        read: false,
      };
      setNotifications((prev) => [notif, ...prev]);

      showToast(`تم إتمام الاسترداد ${existing.refundRefNo} وإرفاق الإشعار للعميل ✓`, 'success');
    },
    [orders, showToast, user.firstName, user.lastName],
  );

  const cancelOrderRefund = useCallback(
    (orderId: string, refundId: string, note?: string) => {
      const now = new Date().toISOString();
      const actorName = `${user.firstName} ${user.lastName}`.trim() || 'الإدارة';
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const targetRf = (o.refunds ?? []).find((r) => r.id === refundId);
          if (!targetRf || targetRf.status === 'cancelled') return o;
          const restoreLocal = targetRf.deductedFromRemainingLocal || 0;
          const nextRemainingLocal =
            restoreLocal > 0
              ? Math.min(o.totalLocal, roundMoney(o.remainingLocal + restoreLocal, o.currency))
              : o.remainingLocal;
          const nextRemainingSar =
            restoreLocal > 0
              ? roundMoney(nextRemainingLocal / safeExchangeRate(o.exchangeRate), 'sar')
              : o.remainingSar;
          return {
            ...o,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            refunds: (o.refunds ?? []).map((r) =>
              r.id === refundId ? { ...r, status: 'cancelled' as const } : r,
            ),
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `إلغاء سند الاسترداد ${targetRf.refundRefNo}${note ? `: ${note}` : ''}`,
                byName: actorName,
              },
            ],
          };
        }),
      );
      showToast('تم إلغاء سند الاسترداد', 'info');
    },
    [showToast, user.firstName, user.lastName],
  );

  const managerDeleteRefund = useCallback(
    (orderId: string, refundId: string, reason = 'حذف سند استرداد خاطئ') => {
      if (!isPrimaryManager) {
        showToast('حذف سجلات الاسترداد متاح للمدير العام الرئيسي فقط', 'error');
        return;
      }
      const targetOrder = orders.find((o) => o.id === orderId);
      const targetRf = targetOrder?.refunds?.find((r) => r.id === refundId);
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || user.email;
      const cleanReason = reason.trim() || 'حذف سند استرداد خاطئ';

      if (targetOrder && targetRf) {
        setDeletedRecords((prev) => [
          {
            id: `del_${Date.now().toString(36)}`,
            entityType: 'refund',
            entityId: targetRf.id,
            entityLabel: `${targetOrder.orderNo} · ${targetRf.refundRefNo}`,
            parentOrderId: targetOrder.id,
            reason: cleanReason,
            deletedBy: actor,
            deletedAt: now,
            snapshot: targetRf,
          },
          ...prev,
        ]);
        appendAuditLog(
          'حذف سند استرداد وأرشفته',
          'refund',
          targetRf.id,
          `طلب ${targetOrder.orderNo} · سبب: ${cleanReason}`,
          targetRf.refundRefNo,
        );
      }

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const rf = (o.refunds ?? []).find((r) => r.id === refundId);
          if (!rf) return o;
          const restoreLocal =
            rf.status !== 'cancelled' ? rf.deductedFromRemainingLocal || 0 : 0;
          const nextRemainingLocal =
            restoreLocal > 0
              ? Math.min(o.totalLocal, roundMoney(o.remainingLocal + restoreLocal, o.currency))
              : o.remainingLocal;
          const nextRemainingSar =
            restoreLocal > 0
              ? roundMoney(nextRemainingLocal / safeExchangeRate(o.exchangeRate), 'sar')
              : o.remainingSar;
          return {
            ...o,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            refunds: (o.refunds ?? []).filter((r) => r.id !== refundId),
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `حذف سند الاسترداد (${rf.refundRefNo}): ${cleanReason}`,
                byName: actor,
              },
            ],
          };
        }),
      );
      showToast('تم حذف سجل الاسترداد وأرشفته ✓', 'info');
    },
    [appendAuditLog, isPrimaryManager, orders, showToast, user.email, user.firstName, user.lastName],
  );

  const restoreDeletedRecord = useCallback(
    (archiveId: string) => {
      if (!isPrimaryManager) {
        showToast('استعادة المحذوفات متاحة للمدير العام الرئيسي فقط', 'error');
        return;
      }
      const target = deletedRecords.find((d) => d.id === archiveId);
      if (!target) return;
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || user.email;

      if (target.entityType === 'order') {
        const ord = normalizeOrder(target.snapshot as Order);
        setOrders((prev) => (prev.some((o) => o.id === ord.id) ? prev : [ord, ...prev]));
      } else if (target.entityType === 'receipt' && target.parentOrderId) {
        const rcp = target.snapshot as OrderReceipt;
        setOrders((prev) =>
          prev.map((o) => {
            if (o.id !== target.parentOrderId) return o;
            if (o.receipts.some((r) => r.id === rcp.id)) return o;
            const nextReceipts = [rcp, ...o.receipts];
            const approvedSum = nextReceipts
              .filter((r) => r.status === 'approved')
              .reduce((s, r) => s + r.amountLocal, 0);
            const nextPaidLocal = Math.min(o.totalLocal, roundMoney(approvedSum, o.currency));
            const nextRemainingLocal = Math.max(0, roundMoney(o.totalLocal - nextPaidLocal, o.currency));
            const nextPaidSar = roundMoney(nextPaidLocal / safeExchangeRate(o.exchangeRate), 'sar');
            const nextRemainingSar = Math.max(0, roundMoney(o.totalSar - nextPaidSar, 'sar'));
            return {
              ...o,
              receipts: nextReceipts,
              paidTotalLocal: nextPaidLocal,
              paidTotalSar: nextPaidSar,
              remainingLocal: nextRemainingLocal,
              remainingSar: nextRemainingSar,
              updatedAt: now,
              timeline: [
                ...o.timeline,
                { status: o.status, at: now, note: `استعادة الإيصال ${rcp.receiptNo} من الأرشيف`, byName: actor },
              ],
            };
          }),
        );
      } else if (target.entityType === 'refund' && target.parentOrderId) {
        const rf = target.snapshot as OrderRefund;
        setOrders((prev) =>
          prev.map((o) => {
            if (o.id !== target.parentOrderId) return o;
            if ((o.refunds ?? []).some((r) => r.id === rf.id)) return o;
            const deductLocal = rf.status !== 'cancelled' ? rf.deductedFromRemainingLocal || 0 : 0;
            const nextRemainingLocal =
              deductLocal > 0
                ? Math.max(0, roundMoney(o.remainingLocal - deductLocal, o.currency))
                : o.remainingLocal;
            const nextRemainingSar =
              deductLocal > 0
                ? roundMoney(nextRemainingLocal / safeExchangeRate(o.exchangeRate), 'sar')
                : o.remainingSar;
            return {
              ...o,
              remainingLocal: nextRemainingLocal,
              remainingSar: nextRemainingSar,
              refunds: [rf, ...(o.refunds ?? [])],
              updatedAt: now,
              timeline: [
                ...o.timeline,
                { status: o.status, at: now, note: `استعادة سند الاسترداد ${rf.refundRefNo} من الأرشيف`, byName: actor },
              ],
            };
          }),
        );
      }

      setDeletedRecords((prev) => prev.filter((d) => d.id !== archiveId));
      appendAuditLog(
        'استعادة سجل من الأرشيف',
        target.entityType,
        target.entityId,
        `تمت استعادة ${target.entityLabel}`,
        target.entityLabel,
      );
      showToast(`تمت استعادة ${target.entityLabel} بنجاح ✓`, 'success');
    },
    [appendAuditLog, deletedRecords, isPrimaryManager, showToast, user.email, user.firstName, user.lastName],
  );

  const requestWalletWithdrawal = useCallback(
    (params: {
      amountSar: number;
      payoutMethod: PayoutMethod;
      accountNumber: string;
      accountHolderName: string;
      note?: string;
    }): boolean => {
      const cleanAmount = roundMoney(Math.max(0, params.amountSar), 'sar');
      if (cleanAmount <= 0) {
        showToast('يرجى إدخال مبلغ صحيح لسحبه', 'error');
        return false;
      }
      if (cleanAmount > walletBalanceSar) {
        showToast(
          `المبلغ المطلوب (${cleanAmount} ر.س) يتجاوز رصيد محفظتك المتاح (${walletBalanceSar} ر.س)`,
          'error',
        );
        return false;
      }
      if (!params.accountNumber.trim()) {
        showToast('يرجى إدخال رقم الحساب أو المحفظة للتحويل', 'error');
        return false;
      }
      if (!params.accountHolderName.trim()) {
        showToast('يرجى إدخال اسم المستفيد المطابق للحساب', 'error');
        return false;
      }

      const now = new Date().toISOString();
      const requestNo = nextWithdrawalSequence();
      const rate = rateForCurrency(currency, settings);
      const amountLocal = roundMoney(cleanAmount * rate, currency);
      const payoutLabel =
        params.payoutMethod === 'kuraimi'
          ? 'بنك الكريمي'
          : params.payoutMethod === 'onecash'
          ? 'ون كاش'
          : params.payoutMethod === 'jawali'
          ? 'محفظة جوالي'
          : 'تحويل بنكي';

      const newRequest: WalletWithdrawalRequest = {
        id: `wdr_${Date.now().toString(36)}`,
        requestNo,
        customerUid: user.uid,
        customerName: `${user.firstName} ${user.lastName}`.trim() || 'عميل يمن سيلو',
        customerPhone: user.phone,
        amountSar: cleanAmount,
        amountLocal,
        currency,
        payoutMethod: params.payoutMethod,
        accountNumber: params.accountNumber.trim(),
        accountHolderName: params.accountHolderName.trim(),
        status: 'pending',
        note: params.note?.trim() || '',
        createdAt: now,
      };

      setWalletBalanceSar((prev) => Math.max(0, roundMoney(prev - cleanAmount, 'sar')));
      setWalletMovements((prev) => [
        {
          id: `wmov_${Date.now().toString(36)}`,
          type: 'debit',
          amountSar: cleanAmount,
          amountLocal,
          currency,
          reasonAr: `طلب سحب نقدي (${requestNo}) إلى ${payoutLabel}`,
          refNo: requestNo,
          createdAt: now,
        },
        ...prev,
      ]);
      setWalletWithdrawals((prev) => [newRequest, ...prev]);

      showToast(
        `تم تقديم طلب سحب ${cleanAmount} ر.س برقم ${requestNo} — ستراجعه الإدارة للتحويل`,
        'success',
      );
      return true;
    },
    [
      currency,
      nextWithdrawalSequence,
      settings,
      showToast,
      user.firstName,
      user.lastName,
      user.phone,
      user.uid,
      walletBalanceSar,
    ],
  );

  const adminApproveWithdrawal = useCallback(
    (id: string, reviewedBy?: string) => {
      const now = new Date().toISOString();
      const reviewer = reviewedBy || `${user.firstName} ${user.lastName}`.trim() || 'إدارة يمن سيلو';
      setWalletWithdrawals((prev) =>
        prev.map((w) =>
          w.id === id
            ? {
                ...w,
                status: 'approved',
                reviewedAt: now,
                reviewedBy: reviewer,
              }
            : w,
        ),
      );
      showToast('تم اعتماد طلب السحب بنجاح وتسجيل الحوالة الصادرة للعميل ✓', 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const adminRejectWithdrawal = useCallback(
    (id: string, reason: string, reviewedBy?: string) => {
      const now = new Date().toISOString();
      const reviewer = reviewedBy || `${user.firstName} ${user.lastName}`.trim() || 'إدارة يمن سيلو';
      let refundedSar = 0;
      let refundedLocal = 0;
      let refundedCurrency: AppCurrency = 'north';
      let reqNo = '';

      setWalletWithdrawals((prev) =>
        prev.map((w) => {
          if (w.id === id) {
            refundedSar = w.amountSar;
            refundedLocal = w.amountLocal;
            refundedCurrency = w.currency;
            reqNo = w.requestNo;
            return {
              ...w,
              status: 'rejected',
              rejectReason: reason.trim() || 'بيانات الحساب غير مطابقة أو تعذر التحويل',
              reviewedAt: now,
              reviewedBy: reviewer,
            };
          }
          return w;
        }),
      );

      if (refundedSar > 0) {
        setWalletBalanceSar((prev) => roundMoney(prev + refundedSar, 'sar'));
        setWalletMovements((prev) => [
          {
            id: `wmov_${Date.now().toString(36)}`,
            type: 'credit',
            amountSar: refundedSar,
            amountLocal: refundedLocal,
            currency: refundedCurrency,
            reasonAr: `استرجاع رصيد طلب السحب المرفوض (${reqNo}): ${
              reason.trim() || 'بيانات غير مطابقة'
            }`,
            refNo: reqNo,
            createdAt: now,
          },
          ...prev,
        ]);
      }
      showToast(`تم رفض طلب السحب ${reqNo} واستعادة الرصيد إلى محفظة العميل`, 'info');
    },
    [showToast, user.firstName, user.lastName],
  );

  const creditWalletBalance = useCallback(
    (amountSar: number, reasonAr: string, orderNo?: string) => {
      const cleanAmount = roundMoney(Math.max(0, amountSar), 'sar');
      if (cleanAmount <= 0) return;
      const now = new Date().toISOString();
      const rate = rateForCurrency(currency, settings);
      const amountLocal = roundMoney(cleanAmount * rate, currency);

      setWalletBalanceSar((prev) => roundMoney(prev + cleanAmount, 'sar'));
      setWalletMovements((prev) => [
        {
          id: `wmov_${Date.now().toString(36)}`,
          type: 'credit',
          amountSar: cleanAmount,
          amountLocal,
          currency,
          reasonAr: reasonAr.trim() || 'إيداع رصيد في المحفظة',
          orderNo,
          createdAt: now,
        },
        ...prev,
      ]);
      showToast(`تم إيداع ${cleanAmount} ر.س في محفظة العميل ✓`, 'success');
    },
    [currency, settings, showToast],
  );

  const saveShippingWaybill = useCallback(
    (params: {
      orderId: string;
      waybillNo?: string;
      senderName?: string;
      receiverName: string;
      receiverPhone: string;
      governorate: string;
      addressLine: string;
      transportCompany: string;
      voucherImageUrl: string;
      notes?: string;
    }): ShippingWaybill | null => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return null;
      const now = new Date().toISOString();
      const resolvedSender =
        user.role === 'manager' && params.senderName?.trim()
          ? params.senderName.trim()
          : settings.defaultShippingSenderName || 'عبدالله عبدالعالم';
      const waybill: ShippingWaybill = {
        waybillNo:
          params.waybillNo?.trim() ||
          target.shippingWaybill?.waybillNo ||
          `SHP-${target.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
        senderName: resolvedSender,
        senderPhone: settings.supportPhone || SELOO_CONFIG.supportPhone,
        receiverName: params.receiverName.trim() || target.address.receiverName,
        receiverPhone: params.receiverPhone.trim() || target.address.phone,
        governorate: params.governorate.trim() || target.address.city,
        addressLine:
          params.addressLine.trim() || `${target.address.district} — ${target.address.line}`,
        transportCompany: params.transportCompany.trim() || 'نقل المحافظات اليمنية',
        voucherImageUrl: params.voucherImageUrl || target.shippingWaybill?.voucherImageUrl || '',
        notes: params.notes?.trim() || '',
        issuedAt: now,
        issuedBy: `${user.firstName} ${user.lastName}`,
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.id !== params.orderId
            ? o
            : {
                ...o,
                status: o.status === 'processing' ? 'shipped' : o.status,
                trackingNo: waybill.waybillNo,
                shippingWaybill: waybill,
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status === 'processing' ? 'shipped' : o.status,
                    at: now,
                    note: `إصدار بوليصة شحن للمحافظات (${waybill.waybillNo}) إلى ${waybill.governorate} عبر ${waybill.transportCompany}`,
                    byName: `${user.firstName} ${user.lastName}`,
                  },
                ],
              },
        ),
      );

      showToast(`تم حفظ بوليصة الشحن ${waybill.waybillNo} ✓`, 'success');
      return waybill;
    },
    [
      orders,
      settings.defaultShippingSenderName,
      settings.supportPhone,
      showToast,
      user.firstName,
      user.lastName,
      user.role,
    ],
  );

  const startCourierCustody = useCallback(
    (params: {
      orderId: string;
      custodyPhotoUrl: string;
      courierName?: string;
      courierPhone?: string;
    }) => {
      const safeCustodyUrl = sanitizeImageUrl(params.custodyPhotoUrl);
      if (!safeCustodyUrl) {
        showToast('يجب تصوير الأكياس لإثبات العهدة قبل الخروج للتسليم', 'error');
        return;
      }
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const resolvedCourier =
            params.courierName?.trim() ||
            o.deliveryWaybill?.courierName ||
            o.courierName ||
            `${user.firstName} ${user.lastName}`;
          const resolvedPhone =
            params.courierPhone?.trim() || o.deliveryWaybill?.courierPhone || '';
          const delivery: DeliveryWaybill = {
            ...(o.deliveryWaybill || {
              waybillNo: `DLV-${o.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
              dispatchedAt: now,
              courierName: resolvedCourier,
              receiverName: o.address.receiverName,
              receiverPhone: o.address.phone,
              city: o.address.city,
              addressLine: `${o.address.district} — ${o.address.line}`,
              codCollectLocal: o.remainingLocal,
            }),
            courierName: resolvedCourier,
            courierPhone: resolvedPhone,
            custodyStatus: 'in_custody',
            custodyPhotoUrl: safeCustodyUrl,
            custodyAt: now,
          };
          return {
            ...o,
            status: o.status === 'delivered' ? 'delivered' : 'outForDelivery',
            courierName: resolvedCourier,
            deliveryWaybill: delivery,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status === 'delivered' ? 'delivered' : 'outForDelivery',
                at: now,
                note: `تم استلام العهدة وتصوير الأكياس من المستودع بواسطة المندوب ${resolvedCourier}`,
                byName: resolvedCourier,
              },
            ],
          };
        }),
      );
      showToast('تم إثبات استلام العهدة وتصوير الأكياس ✓', 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const completeDeliveryWithProof = useCallback(
    (params: {
      orderId: string;
      proofUrl: string;
      recipientSignedName?: string;
      deliveryNote?: string;
      courierName?: string;
      courierPhone?: string;
      dropOffType?: 'home_door' | 'grocery_baqala' | 'amana_trust' | 'office';
      courierCommissionAmount?: number;
      courierCommissionRate?: number;
    }) => {
      const safeProofUrl = sanitizeImageUrl(params.proofUrl);
      if (!safeProofUrl) {
        showToast('أرفق صورة الكيس في مكان التسليم لتوثيق الإيصال (بدون تصوير العميل)', 'error');
        return;
      }
      const dropOffType = params.dropOffType || 'home_door';
      const dropOffLabelAr =
        dropOffType === 'grocery_baqala'
          ? 'بقالة'
          : dropOffType === 'amana_trust'
          ? 'أمانة'
          : dropOffType === 'office'
          ? 'مكتب تسليم'
          : 'باب المنزل';
      const now = new Date().toISOString();
      let completedOrder: { order: Order; delivery: DeliveryWaybill } | null = null;

      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const resolvedCourier =
            params.courierName?.trim() ||
            o.deliveryWaybill?.courierName ||
            o.courierName ||
            `${user.firstName} ${user.lastName}`;
          const resolvedPhone =
            params.courierPhone?.trim() || o.deliveryWaybill?.courierPhone || '';
          const cashSummary = computeCourierCashNet({
            collectedAmount: o.remainingLocal,
            commissionAmount: params.courierCommissionAmount,
            commissionRate: params.courierCommissionRate,
          });
          const delivery: DeliveryWaybill = {
            ...o.deliveryWaybill,
            waybillNo:
              o.deliveryWaybill?.waybillNo ||
              `DLV-${o.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
            dispatchedAt: o.deliveryWaybill?.dispatchedAt || now,
            courierName: resolvedCourier,
            courierPhone: resolvedPhone,
            receiverName: o.address.receiverName,
            receiverPhone: o.address.phone,
            city: o.address.city,
            addressLine: `${o.address.district} — ${o.address.line}`,
            codCollectLocal: o.remainingLocal,
            courierCommissionAmount: cashSummary.commissionAmount,
            courierCommissionRate: params.courierCommissionRate ?? 0,
            netHandoverAmount: cashSummary.netHandoverAmount,
            deliveredAt: now,
            deliveredProofUrl: safeProofUrl,
            dropOffType,
            dropOffPhotoUrl: safeProofUrl,
            custodyStatus: 'delivered',
            courierSettled: o.deliveryWaybill?.courierSettled ?? false,
            recipientSignedName:
              params.recipientSignedName?.trim() || `${dropOffLabelAr} · ${o.address.receiverName}`,
            deliveryNote:
              params.deliveryNote?.trim() || `تم التسليم في (${dropOffLabelAr}) وتصوير الكيس في مكانه`,
            verifiedByName: `${user.firstName} ${user.lastName}`,
          };

          const updated: Order = {
            ...o,
            status: 'delivered',
            courierName: resolvedCourier,
            proofImageUrl: safeProofUrl,
            deliveryWaybill: delivery,
            editingLocked: true,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: 'delivered',
                at: now,
                note: `تم التسليم (${dropOffLabelAr}) وتصوير الكيس في مكانه النهائي (${delivery.waybillNo})`,
                byName: resolvedCourier,
              },
            ],
          };
          completedOrder = { order: updated, delivery };
          return updated;
        }),
      );

      if (completedOrder) {
        const { order: ord, delivery } = completedOrder as {
          order: Order;
          delivery: DeliveryWaybill;
        };
        setNotifications((prev) => [
          {
            id: `notif_deliv_${Date.now().toString(36)}`,
            orderId: ord.id,
            orderNo: ord.orderNo,
            receiptNo: delivery.waybillNo,
            titleAr: `تم تسليم طلبك ${ord.orderNo} (${dropOffLabelAr}) ✓`,
            messageAr: `تم تسليم الشحنة في (${dropOffLabelAr}) وإرفاق صورة الكيس في مكانه كإثبات تسليم.`,
            amountPaidLocal: 0,
            remainingAfterLocal: ord.remainingLocal,
            currency: ord.currency,
            proofUrl: delivery.deliveredProofUrl || '',
            note: delivery.deliveryNote || '',
            createdAt: now,
            read: false,
          },
          ...prev,
        ]);
      }

      showToast(`تم توثيق التسليم (${dropOffLabelAr}) بالصورة بنجاح ✓`, 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const settleCourierDeliveries = useCallback(
    (params: {
      courierName: string;
      orderIds: string[];
      voucherUrl: string;
      refNo?: string;
    }) => {
      const safeVoucher = sanitizeImageUrl(params.voucherUrl);
      if (!safeVoucher) {
        showToast('أرفق صورة سند إيصال الخزينة لإغلاق ذمة المندوب', 'error');
        return;
      }
      if (params.orderIds.length === 0) return;
      const now = new Date().toISOString();
      const targetSet = new Set(params.orderIds);
      const settler = `${user.firstName} ${user.lastName}`.trim() || 'المحاسبة';
      setOrders((prev) =>
        prev.map((o) => {
          if (!targetSet.has(o.id) || !o.deliveryWaybill) return o;
          return {
            ...o,
            updatedAt: now,
            deliveryWaybill: {
              ...o.deliveryWaybill,
              custodyStatus: 'settled',
              courierSettled: true,
              settlementVoucherUrl: safeVoucher,
              settlementRefNo: params.refNo?.trim() || '',
              settledAt: now,
              settledByName: settler,
            },
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `تمت تسوية الكاش وإغلاق عهدة المندوب (${params.courierName})${params.refNo?.trim() ? ` · سند #${params.refNo.trim()}` : ''}`,
                byName: settler,
              },
            ],
          };
        }),
      );
      showToast(`تمت تسوية وإغلاق ذمة المندوب ${params.courierName} (${params.orderIds.length} طلبات) ✓`, 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const saveKsaCarrier = useCallback(
    (carrierInput: Omit<KsaCarrier, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): KsaCarrier => {
      const now = new Date().toISOString();
      const id = carrierInput.id || `kc_${Date.now().toString(36)}`;
      const existing = ksaCarriers.find((c) => c.id === id);
      const record: KsaCarrier = {
        id,
        name: carrierInput.name.trim(),
        phone: carrierInput.phone.trim(),
        costUnit: carrierInput.costUnit,
        unitCostSar: Math.max(0, Number(carrierInput.unitCostSar) || 0),
        notes: carrierInput.notes?.trim() || '',
        active: carrierInput.active ?? true,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      setKsaCarriers((prev) =>
        existing ? prev.map((c) => (c.id === id ? record : c)) : [record, ...prev],
      );
      showToast(`تم حفظ مكتب/سائق الشحن ${record.name} ✓`, 'success');
      return record;
    },
    [ksaCarriers, showToast],
  );

  const deleteKsaCarrier = useCallback(
    (id: string) => {
      setKsaCarriers((prev) => prev.filter((c) => c.id !== id));
      showToast('تم حذف المكتب/السائق من القائمة', 'info');
    },
    [showToast],
  );

  const createOrDispatchKsaTrip = useCallback(
    (params: {
      carrierId?: string;
      carrierName: string;
      carrierPhone?: string;
      costUnit: 'carton' | 'kg';
      unitCount: number;
      unitCostSar: number;
      totalCostSar: number;
      sarToYerRate?: number;
      allocationMode: 'by_pieces' | 'equal';
      orderIds: string[];
      receiptVoucherUrl?: string;
      notes?: string;
    }): KsaShippingTrip | null => {
      const pickedOrders = orders.filter((o) => params.orderIds.includes(o.id));
      if (pickedOrders.length === 0) {
        showToast('اختر طلباً أو شحنة واحدة على الأقل للرحلة', 'error');
        return null;
      }
      if (!params.carrierName.trim() || params.totalCostSar <= 0) {
        showToast('أدخل اسم المكتب/السائق والتكلفة الإجمالية', 'error');
        return null;
      }
      const alloc = allocateKsaTripCosts({
        totalCostSar: params.totalCostSar,
        shipments: pickedOrders.map((o) => ({
          id: o.id,
          pieces: Math.max(1, o.items.reduce((s, it) => s + (it.qty || 1), 0)),
        })),
        mode: params.allocationMode,
      });
      const now = new Date().toISOString();
      const id = `kt_${Date.now().toString(36)}`;
      const tripNo = `KSA-${now.slice(2, 10).replace(/-/g, '')}-${id.slice(-4).toUpperCase()}`;
      const rate = params.sarToYerRate && params.sarToYerRate > 0 ? params.sarToYerRate : settings.rateNorth || 140;
      const safeVoucher = params.receiptVoucherUrl ? sanitizeImageUrl(params.receiptVoucherUrl) : '';
      const trip: KsaShippingTrip = {
        id,
        tripNo,
        carrierId: params.carrierId,
        carrierName: params.carrierName.trim(),
        carrierPhone: params.carrierPhone?.trim() || '',
        costUnit: params.costUnit,
        unitCount: Math.max(0.1, params.unitCount || 1),
        unitCostSar: Math.max(0, params.unitCostSar || 0),
        totalCostSar: roundMoney(params.totalCostSar, 'sar'),
        sarToYerRate: rate,
        allocationMode: params.allocationMode,
        orderIds: pickedOrders.map((o) => o.id),
        orderLabels: pickedOrders.map((o) => `${o.orderNo} (${o.address.receiverName})`),
        totalPieces: alloc.totalPieces,
        costByOrderSar: alloc.costByIdSar,
        costPerPieceSar: alloc.costPerPieceSar,
        receiptVoucherUrl: safeVoucher,
        status: 'in_transit_to_yemen',
        dispatchedAt: now,
        notes: params.notes?.trim() || '',
        createdAt: now,
        updatedAt: now,
      };
      setKsaTrips((prev) => [trip, ...prev]);
      const idSet = new Set(trip.orderIds);
      setOrders((prev) =>
        prev.map((o) => {
          if (!idSet.has(o.id)) return o;
          const costSar = alloc.costByIdSar[o.id] ?? 0;
          return {
            ...o,
            ksaTripId: trip.id,
            ksaCarrierName: trip.carrierName,
            ksaCarrierPhone: trip.carrierPhone,
            ksaShippingCostSar: costSar,
            ksaCostPerPieceSar: alloc.costPerPieceSar,
            ksaShippingStatus: 'in_transit_to_yemen',
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `🚛 في الطريق إلى اليمن (رحلة ${trip.tripNo} · ${trip.carrierName} · حصة النقل: ${costSar.toFixed(2)} ر.س)`,
                byName: `${user.firstName} ${user.lastName}`.trim(),
              },
            ],
          };
        }),
      );
      appendAuditLog(
        `تسيير رحلة شحن خارجي ${trip.tripNo}`,
        'order',
        trip.id,
        `${trip.carrierName} · ${trip.orderIds.length} شحنات · ${trip.totalCostSar.toFixed(2)} ر.س`,
        trip.tripNo,
      );
      showToast(`تم تسيير الرحلة ${trip.tripNo} (في الطريق إلى اليمن) ✓`, 'success');
      return trip;
    },
    [appendAuditLog, orders, settings.rateNorth, showToast, user.firstName, user.lastName],
  );

  const markKsaTripHqReceived = useCallback(
    (tripId: string) => {
      const target = ksaTrips.find((t) => t.id === tripId);
      if (!target || target.status === 'hq_received') return;
      const now = new Date().toISOString();
      const actor = `${user.firstName} ${user.lastName}`.trim() || 'الإدارة';
      const expId = target.accountedExpenseId || `exp_${Date.now().toString(36)}`;
      const expense: AccountingExpenseRecord = {
        id: expId,
        category: 'ksa_shipping',
        tripId: target.id,
        tripNo: target.tripNo,
        title: `شحن خارجي (${target.tripNo}) · ${target.carrierName} (${target.orderIds.length} طلبات / ${target.totalPieces} قطعة)`,
        carrierName: target.carrierName,
        amountSar: target.totalCostSar,
        amountYer: roundMoney(target.totalCostSar * target.sarToYerRate, 'north'),
        sarToYerRate: target.sarToYerRate,
        receiptVoucherUrl: target.receiptVoucherUrl,
        orderIds: target.orderIds,
        createdBy: actor,
        occurredAt: now,
        notes: target.notes,
      };
      setAccountingExpenses((prev) => [expense, ...prev.filter((e) => e.id !== expId)]);
      setKsaTrips((prev) =>
        prev.map((t) =>
          t.id === tripId
            ? {
                ...t,
                status: 'hq_received',
                hqReceivedAt: now,
                hqReceivedBy: actor,
                accountedExpenseId: expId,
                updatedAt: now,
              }
            : t,
        ),
      );
      const idSet = new Set(target.orderIds);
      setOrders((prev) =>
        prev.map((o) =>
          !idSet.has(o.id)
            ? o
            : {
                ...o,
                ksaShippingStatus: 'hq_received',
                shippingStage: 'yemen_arrival',
                updatedAt: now,
                timeline: [
                  ...o.timeline,
                  {
                    status: o.status,
                    at: now,
                    note: `🏢 تم الاستلام في مقر الشركة (رحلة ${target.tripNo}) وتسجيل التكلفة في المحاسبة`,
                    byName: actor,
                  },
                ],
              },
        ),
      );
      appendAuditLog(
        `اعتماد وصول رحلة ${target.tripNo} للمقر وتسجيلها بالمحاسبة`,
        'order',
        target.id,
        `مصروف شحن ${target.totalCostSar.toFixed(2)} ر.س`,
        target.tripNo,
      );
      showToast(`تم الاستلام في مقر الشركة وتسجيل مصروف ${target.tripNo} في المحاسبة ✓`, 'success');
    },
    [appendAuditLog, ksaTrips, showToast, user.firstName, user.lastName],
  );

  const requestExpedite = useCallback(
    (orderId: string) => {
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, expediteRequestedAt: now, updatedAt: now } : o,
        ),
      );
      showToast('أُرسل تنبيه تسريع الشحن للفريق', 'success');
    },
    [showToast],
  );

  const toggleOrderEditLock = useCallback(
    (orderId: string) => {
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, editingLocked: !o.editingLocked } : o)),
      );
      showToast('تم تحديث حالة قفل التعديل', 'info');
    },
    [showToast],
  );

  const approveOrderEdits = useCallback(
    (orderId: string) => {
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                approvedAt: now,
                approvedByName: `${user.firstName} ${user.lastName}`,
              }
            : o,
        ),
      );
      showToast('تم اعتماد تعديلات الطلب', 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const unreadSupportForAgentCount = useMemo(
    () =>
      supportThreads.reduce(
        (sum, t) => sum + (t.mode === 'waiting_agent' || t.unreadForAgent > 0 ? Math.max(1, t.unreadForAgent) : 0),
        0,
      ),
    [supportThreads],
  );

  const unreadSupportForCustomerCount = useMemo(
    () => supportThreads.reduce((sum, t) => sum + t.unreadForCustomer, 0),
    [supportThreads],
  );

  const startSupportThread = useCallback(
    (orderId?: string | null): SupportThread => {
      const existing = orderId
        ? supportThreads.find((t) => t.orderId === orderId && t.mode !== 'resolved')
        : null;
      if (existing) {
        setActiveSupportThreadId(existing.id);
        return existing;
      }

      const linkedOrder = orderId ? orders.find((o) => o.id === orderId) ?? null : null;
      const now = new Date().toISOString();
      const newThread: SupportThread = {
        id: `sup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        customerUid: user.uid,
        customerName: `${user.firstName} ${user.lastName}`.trim() || 'عميل يمن سيلو',
        customerPhone: user.phone,
        orderId: linkedOrder?.id ?? null,
        orderNo: linkedOrder?.orderNo ?? null,
        mode: 'ai',
        unreadForAgent: 0,
        unreadForCustomer: 0,
        createdAt: now,
        updatedAt: now,
        messages: [
          {
            id: `msg_${Date.now().toString(36)}_welcome`,
            sender: 'ai',
            senderName: 'مساعد يمن سيلو الذكي',
            text: linkedOrder
              ? `أهلاً بك ${user.firstName}! أنا جاهز للإجابة عن طلبك ${linkedOrder.orderNo} (حالته الحالية: ${linkedOrder.status === 'processing' ? 'قيد التجهيز' : linkedOrder.status === 'shipped' ? 'تم الشحن' : linkedOrder.status === 'verifying' ? 'قيد التحقق' : linkedOrder.status === 'unpaid' ? 'غير مدفوع' : linkedOrder.status}) أو تحويلك لموظف دعم حي.`
              : `مرحباً بك ${user.firstName} في خدمة عملاء يمن سيلو! اسألني عن أي طلب أو حسابات الدفع أو الشحن، أو اطلب التحويل لموظف دعم حي في أي وقت.`,
            createdAt: now,
          },
        ],
      };

      setSupportThreads((prev) => [newThread, ...prev]);
      setActiveSupportThreadId(newThread.id);
      return newThread;
    },
    [orders, supportThreads, user.firstName, user.lastName, user.phone, user.uid],
  );

  const openSupportForOrder = useCallback(
    (orderId: string) => {
      startSupportThread(orderId);
      setSubView(null);
      setActiveTab('support');
    },
    [startSupportThread],
  );

  const escalateSupportToHuman = useCallback(
    (threadId: string) => {
      const now = new Date().toISOString();
      setSupportThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const lastCustomerMsgs = t.messages
            .filter((m) => m.sender === 'customer')
            .slice(-3)
            .map((m) => m.text)
            .join(' · ');
          const sysMsg: SupportMessage = {
            id: `msg_${Date.now().toString(36)}_esc`,
            sender: 'system',
            senderName: 'النظام',
            text: 'تم تحويل المحادثة إلى فريق خدمة العملاء — سيرد عليك الموظف مباشرة.',
            createdAt: now,
          };
          return {
            ...t,
            mode: 'waiting_agent',
            aiSummary:
              t.aiSummary ||
              (lastCustomerMsgs
                ? `طلب العميل التحدث مع موظف: ${lastCustomerMsgs.slice(0, 180)}`
                : 'طلب العميل محادثة مباشرة مع موظف الدعم.'),
            unreadForAgent: t.unreadForAgent + 1,
            updatedAt: now,
            messages: [...t.messages, sysMsg],
          };
        }),
      );
      showToast('تم تحويل المحادثة إلى موظف خدمة العملاء', 'success');
    },
    [showToast],
  );

  const resetSupportToAi = useCallback(
    (threadId: string) => {
      const now = new Date().toISOString();
      setSupportThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          const sysMsg: SupportMessage = {
            id: `msg_${Date.now().toString(36)}_ai`,
            sender: 'system',
            senderName: 'النظام',
            text: 'تم تفعيل المساعد الذكي للرد الفوري على استفساراتك.',
            createdAt: now,
          };
          return {
            ...t,
            mode: 'ai',
            updatedAt: now,
            messages: [...t.messages, sysMsg],
          };
        }),
      );
      showToast('تم تفعيل المساعد الذكي', 'info');
    },
    [showToast],
  );

  const sendCustomerSupportMessage = useCallback(
    async (params: {
      threadId?: string | null;
      text: string;
      imageUrl?: string;
      orderId?: string | null;
    }) => {
      const trimmed = params.text.trim();
      if (!trimmed && !params.imageUrl) return;

      let targetThread =
        (params.threadId
          ? supportThreads.find((t) => t.id === params.threadId)
          : null) ?? null;

      if (!targetThread) {
        targetThread = startSupportThread(params.orderId ?? null);
      }

      const threadId = targetThread.id;
      const now = new Date().toISOString();
      const customerName = `${user.firstName} ${user.lastName}`.trim() || 'العميل';
      const linkedOrder =
        (params.orderId
          ? orders.find((o) => o.id === params.orderId)
          : targetThread.orderId
          ? orders.find((o) => o.id === targetThread!.orderId)
          : null) ?? null;

      const customerMsg: SupportMessage = {
        id: `msg_${Date.now().toString(36)}_c`,
        sender: 'customer',
        senderName: customerName,
        text: trimmed || 'صورة مرفقة',
        imageUrl: params.imageUrl,
        createdAt: now,
      };

      const shouldRunAi = targetThread.mode === 'ai' || targetThread.mode === 'resolved';
      const nextMode = targetThread.mode === 'resolved' ? 'ai' : targetThread.mode;

      setSupportThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                mode: nextMode,
                orderId: linkedOrder?.id ?? t.orderId ?? null,
                orderNo: linkedOrder?.orderNo ?? t.orderNo ?? null,
                unreadForAgent: shouldRunAi ? t.unreadForAgent : t.unreadForAgent + 1,
                unreadForCustomer: 0,
                updatedAt: now,
                messages: [...t.messages, customerMsg],
              }
            : t,
        ),
      );

      const recordLogIfMeaningful = (raw: string, source: SupportQueryLog['source']) => {
        const clean = raw.trim();
        if (clean.length < 4) return;
        setSupportQueryLogs((prev) => {
          const latestSame = prev[prev.length - 1];
          if (latestSame && latestSame.text === clean) return prev;
          const next = [
            ...prev,
            {
              id: `qlog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
              text: clean,
              source,
              createdAt: now,
            },
          ];
          return next.slice(-100);
        });
      };

      if (trimmed) {
        recordLogIfMeaningful(trimmed, 'chat');
      }

      if (!shouldRunAi) {
        return;
      }

      if (!isOnline) {
        registerRetryAction('رد المساعد الذكي', () => sendCustomerSupportMessage(params));
        const offlineReply: SupportMessage = {
          id: `msg_${Date.now().toString(36)}_offline`,
          sender: 'system',
          senderName: 'النظام',
          text: 'تعذر إرسال الاستفسار للمساعد الذكي لانقطاع الإنترنت — يمكنك الضغط على «إعادة المحاولة» فور عودة الاتصال.',
          createdAt: new Date().toISOString(),
        };
        setSupportThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? { ...t, updatedAt: offlineReply.createdAt, messages: [...t.messages, offlineReply] }
              : t,
          ),
        );
        return;
      }

      setSupportAiBusy(true);
      try {
        const aiRes = await askSupportAi({
          message: trimmed || 'أرفق العميل صورة ويحتاج متابعة.',
          history: [...targetThread.messages, customerMsg],
          customerName,
          currency,
          settings,
          orders,
          focusedOrderNo: linkedOrder?.orderNo ?? targetThread.orderNo ?? null,
          customFaqs: customGuideFaqs,
        });

        const replyTime = new Date().toISOString();
        if (!aiRes.ok) {
          const errMsg: SupportMessage = {
            id: `msg_${Date.now().toString(36)}_err`,
            sender: 'system',
            senderName: 'النظام',
            text:
              aiRes.error ||
              'تعذر تشغيل المساعد الذكي — يمكنك الضغط على «تحويل لموظف حي» للمتابعة.',
            createdAt: replyTime,
          };
          setSupportThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? { ...t, updatedAt: replyTime, messages: [...t.messages, errMsg] }
                : t,
            ),
          );
          return;
        }

        const matchedOrder = aiRes.suggestedOrderNo
          ? orders.find(
              (o) =>
                o.orderNo.toUpperCase() === aiRes.suggestedOrderNo!.trim().toUpperCase(),
            )
          : null;

        const aiMsg: SupportMessage = {
          id: `msg_${Date.now().toString(36)}_ai`,
          sender: 'ai',
          senderName: 'مساعد يمن سيلو الذكي',
          text: aiRes.replyAr || 'مرحباً بك، كيف يمكنني مساعدتك؟',
          createdAt: replyTime,
        };

        const handoffMsgs: SupportMessage[] = [aiMsg];
        if (aiRes.needsHuman) {
          handoffMsgs.push({
            id: `msg_${Date.now().toString(36)}_handoff`,
            sender: 'system',
            senderName: 'النظام',
            text: 'تم تحويل المحادثة تلقائياً لفريق خدمة العملاء مع ملخص استفسارك.',
            createdAt: replyTime,
          });
        }

        setSupportThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  mode: aiRes.needsHuman ? 'waiting_agent' : 'ai',
                  orderId: matchedOrder?.id ?? t.orderId ?? null,
                  orderNo: matchedOrder?.orderNo ?? t.orderNo ?? null,
                  aiSummary: aiRes.handoffSummaryAr || t.aiSummary,
                  unreadForAgent: aiRes.needsHuman ? t.unreadForAgent + 1 : t.unreadForAgent,
                  updatedAt: replyTime,
                  messages: [...t.messages, ...handoffMsgs],
                }
              : t,
          ),
        );
      } finally {
        setSupportAiBusy(false);
      }
    },
    [
      currency,
      customGuideFaqs,
      isOnline,
      orders,
      registerRetryAction,
      settings,
      startSupportThread,
      supportThreads,
      user.firstName,
      user.lastName,
    ],
  );

  const sendAgentSupportReply = useCallback(
    (params: { threadId: string; text: string; imageUrl?: string }) => {
      const trimmed = params.text.trim();
      if (!trimmed && !params.imageUrl) return;
      const now = new Date().toISOString();
      const agentName = `${user.firstName} ${user.lastName}`.trim() || 'خدمة العملاء';
      const reply: SupportMessage = {
        id: `msg_${Date.now().toString(36)}_ag`,
        sender: 'agent',
        senderName: agentName,
        text: trimmed || 'صورة مرفقة من الدعم',
        imageUrl: params.imageUrl,
        createdAt: now,
      };
      setSupportThreads((prev) =>
        prev.map((t) =>
          t.id === params.threadId
            ? {
                ...t,
                mode: 'live',
                unreadForAgent: 0,
                unreadForCustomer: t.unreadForCustomer + 1,
                updatedAt: now,
                messages: [...t.messages, reply],
              }
            : t,
        ),
      );
    },
    [user.firstName, user.lastName],
  );

  const resolveSupportThread = useCallback(
    (threadId: string) => {
      const now = new Date().toISOString();
      setSupportThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                mode: 'resolved',
                unreadForAgent: 0,
                updatedAt: now,
                messages: [
                  ...t.messages,
                  {
                    id: `msg_${Date.now().toString(36)}_res`,
                    sender: 'system',
                    senderName: 'النظام',
                    text: 'تم إغلاق التذكرة من خدمة العملاء — يمكنك بدء استفسار جديد أو العودة للمساعد الذكي في أي وقت.',
                    createdAt: now,
                  },
                ],
              }
            : t,
        ),
      );
      showToast('تم إغلاق المحادثة', 'info');
    },
    [showToast],
  );

  const markSupportThreadRead = useCallback(
    (threadId: string, viewer: 'customer' | 'agent') => {
      setSupportThreads((prev) =>
        prev.map((t) => {
          if (t.id !== threadId) return t;
          if (viewer === 'customer' && t.unreadForCustomer === 0) return t;
          if (viewer === 'agent' && t.unreadForAgent === 0) return t;
          return {
            ...t,
            unreadForCustomer: viewer === 'customer' ? 0 : t.unreadForCustomer,
            unreadForAgent: viewer === 'agent' ? 0 : t.unreadForAgent,
          };
        }),
      );
    },
    [],
  );

  const allGuideFaqs = useMemo<GuideFaqItem[]>(
    () => [...customGuideFaqs, ...CUSTOMER_GUIDE_FAQS],
    [customGuideFaqs],
  );

  const recordSupportQuerySignal = useCallback(
    (text: string, source: SupportQueryLog['source']) => {
      const clean = text.trim();
      if (clean.length < 3) return;
      const now = new Date().toISOString();
      setSupportQueryLogs((prev) => {
        const duplicateRecent = prev
          .slice(-6)
          .some((item) => item.text.toLowerCase() === clean.toLowerCase());
        if (duplicateRecent) return prev;
        return [
          ...prev,
          {
            id: `qlog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            text: clean,
            source,
            createdAt: now,
          },
        ].slice(-100);
      });
    },
    [],
  );

  const trackFaqInteraction = useCallback((faqId: string) => {
    setFaqUsageCounts((prev) => ({
      ...prev,
      [faqId]: (prev[faqId] ?? 0) + 1,
    }));
  }, []);

  const runSupportFaqAnalysis = useCallback(async (): Promise<boolean> => {
    // Combine explicit query logs with all real customer chat messages from threads
    const chatQueries: SupportQueryLog[] = supportThreads.flatMap((t) =>
      t.messages
        .filter((m) => m.sender === 'customer' && m.text.trim().length >= 4)
        .map((m) => ({
          id: m.id,
          text: m.text.trim(),
          source: 'chat' as const,
          createdAt: m.createdAt,
        })),
    );

    const seen = new Set<string>();
    const combined: SupportQueryLog[] = [];
    for (const item of [...supportQueryLogs, ...chatQueries]) {
      const key = item.text.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }

    if (combined.length === 0) {
      showToast('لا توجد أسئلة عملاء كافية للتحليل بعد', 'info');
      return false;
    }

    if (!isOnline) {
      registerRetryAction('تحليل الأسئلة المتكررة', () => runSupportFaqAnalysis());
      showToast('لا يوجد اتصال بالإنترنت لتشغيل تحليل الذكاء الاصطناعي', 'error');
      return false;
    }

    setAiFaqAnalyzing(true);
    try {
      const existingQuestions = [...customGuideFaqs, ...CUSTOMER_GUIDE_FAQS].map(
        (f) => f.questionAr,
      );
      const res = await analyzeCustomerFaqPatterns({
        queryLogs: combined,
        existingQuestions,
        settings,
      });
      if (!res.ok || !res.clusters) {
        showToast(res.error || 'تعذر تحليل الأسئلة المتكررة', 'error');
        return false;
      }

      const publishedSet = new Set(
        aiFaqSuggestions
          .filter((s) => s.status === 'published')
          .map((s) => s.questionAr.trim()),
      );
      const filteredNew = res.clusters.filter(
        (c) => !publishedSet.has(c.questionAr.trim()),
      );
      const preservedPublished = aiFaqSuggestions.filter(
        (s) => s.status === 'published',
      );
      setAiFaqSuggestions([...filteredNew, ...preservedPublished]);
      setAiFaqTrendSummary(res.overallTrendAr || '');
      showToast(
        `اكتشف الذكاء الاصطناعي ${filteredNew.length} سؤالاً متكرراً مقترحاً`,
        'success',
      );
      return true;
    } finally {
      setAiFaqAnalyzing(false);
    }
  }, [
    aiFaqSuggestions,
    customGuideFaqs,
    isOnline,
    registerRetryAction,
    settings,
    showToast,
    supportQueryLogs,
    supportThreads,
  ]);

  const publishAiSuggestedFaq = useCallback(
    (suggestionId: string) => {
      const target = aiFaqSuggestions.find((s) => s.id === suggestionId);
      if (!target) return;

      const newFaq: GuideFaqItem = {
        id: `custom_ai_${target.id}`,
        stage: target.stage,
        questionAr: target.questionAr,
        answerAr: target.answerAr,
        stepsAr: target.stepsAr,
        source: 'ai_promoted',
        frequencyCount: target.frequency,
      };

      setCustomGuideFaqs((prev) => {
        const exists = prev.some((f) => f.questionAr === newFaq.questionAr);
        if (exists) return prev;
        return [newFaq, ...prev];
      });
      setAiFaqSuggestions((prev) =>
        prev.map((s) => (s.id === suggestionId ? { ...s, status: 'published' } : s)),
      );
      showToast('تم اعتماد السؤال وإضافته لمقترحات البحث والدليل الإرشادي', 'success');
    },
    [aiFaqSuggestions, showToast],
  );

  const dismissAiSuggestedFaq = useCallback((suggestionId: string) => {
    setAiFaqSuggestions((prev) =>
      prev.map((s) => (s.id === suggestionId ? { ...s, status: 'dismissed' } : s)),
    );
  }, []);

  const removeCustomGuideFaq = useCallback(
    (faqId: string) => {
      setCustomGuideFaqs((prev) => prev.filter((f) => f.id !== faqId));
      setAiFaqSuggestions((prev) =>
        prev.map((s) =>
          `custom_ai_${s.id}` === faqId ? { ...s, status: 'suggested' } : s,
        ),
      );
      showToast('تمت إزالة السؤال من المقترحات المنشورة', 'info');
    },
    [showToast],
  );

  const showGuideByKey = useCallback(
    (tipKey: string) => {
      if (!interactiveGuideEnabled) return;
      const tip = INTERACTIVE_GUIDE_TIPS[tipKey];
      if (!tip) return;
      if (seenGuideKeys.includes(tip.key)) return;
      setSeenGuideKeys((prev) => (prev.includes(tip.key) ? prev : [...prev, tip.key]));
      setActiveGuideTip(tip);
    },
    [interactiveGuideEnabled, seenGuideKeys],
  );

  const triggerPageGuide = useCallback(
    (pageKey: string) => {
      showGuideByKey(pageKey.startsWith('page:') ? pageKey : `page:${pageKey}`);
    },
    [showGuideByKey],
  );

  const triggerActionGuide = useCallback(
    (actionKey: string) => {
      showGuideByKey(actionKey.startsWith('action:') ? actionKey : `action:${actionKey}`);
    },
    [showGuideByKey],
  );

  const dismissActiveGuide = useCallback(() => {
    setActiveGuideTip(null);
  }, []);

  const setInteractiveGuideEnabled = useCallback(
    (enabled: boolean) => {
      setInteractiveGuideEnabledState(enabled);
      if (!enabled) {
        setActiveGuideTip(null);
        showToast(
          'تم إيقاف الإشعارات الإرشادية — يمكنك إعادة تفعيلها من حسابي > إعدادات التطبيق',
          'info',
        );
      } else {
        showToast('تم تفعيل الإشعارات الإرشادية التفاعلية ✓', 'success');
      }
    },
    [showToast],
  );

  const resetInteractiveGuide = useCallback(() => {
    setSeenGuideKeys([]);
    setInteractiveGuideEnabledState(true);
    const currentKey = subView ? `page:${subView}` : `page:${activeTab}`;
    const tip = INTERACTIVE_GUIDE_TIPS[currentKey] ?? INTERACTIVE_GUIDE_TIPS['page:home'];
    setSeenGuideKeys([tip.key]);
    setActiveGuideTip(tip);
    showToast('تمت إعادة ضبط الإشعارات الإرشادية — ستظهر لك عند تصفح كل صفحة وزر', 'success');
  }, [activeTab, showToast, subView]);

  const setTheme = useCallback(
    (next: AppTheme) => {
      setThemeState(next);
      showToast(
        next === 'dark' ? 'تم تفعيل الثيم الليلي (الأسود) 🌙' : 'تم تفعيل الثيم النهاري (الأبيض) ☀️',
        'info',
      );
      if (interactiveGuideEnabled && !seenGuideKeys.includes('action:theme_switch')) {
        setSeenGuideKeys((prev) => [...prev, 'action:theme_switch']);
        setActiveGuideTip(INTERACTIVE_GUIDE_TIPS['action:theme_switch']);
      }
    },
    [interactiveGuideEnabled, seenGuideKeys, showToast],
  );

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  // Automatically trigger contextual guide when navigating between pages/subviews
  useEffect(() => {
    if (!interactiveGuideEnabled) return;
    if (subView === 'admin') return;
    const pageKey = subView ? `page:${subView}` : `page:${activeTab}`;
    const tip = INTERACTIVE_GUIDE_TIPS[pageKey];
    if (!tip) return;
    if (seenGuideKeys.includes(tip.key)) return;
    const timer = window.setTimeout(() => {
      setSeenGuideKeys((prev) => (prev.includes(tip.key) ? prev : [...prev, tip.key]));
      setActiveGuideTip(tip);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [activeTab, interactiveGuideEnabled, seenGuideKeys, subView]);

  const markOrderWhatsAppCopySent = useCallback(
    (orderId: string) => {
      const now = new Date().toISOString();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                whatsappCopySent: true,
                whatsappCopySentAt: now,
                updatedAt: now,
              }
            : o,
        ),
      );
      showToast('تم توثيق إرسال نسخة الطلب لواتساب الشركة ✓', 'success');
    },
    [showToast],
  );

  const updateOrderTransportAgreement = useCallback(
    (params: {
      orderId: string;
      agreedTransportFeeLocal: number;
      transportFeeCollection: TransportFeeCollection;
      governorate?: string;
      transportCompany?: string;
      driverName?: string;
      driverPhone?: string;
      routeNote?: string;
    }) => {
      const now = new Date().toISOString();
      const staffName = `${user.firstName} ${user.lastName}`.trim() || 'فريق يمن سيلو';
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== params.orderId) return o;
          const prevFeeAdded =
            o.shippingDetails?.transportFeeCollection === 'add_to_order'
              ? o.shippingDetails.agreedTransportFeeLocal || 0
              : 0;
          const cleanFee = Math.max(0, roundMoney(params.agreedTransportFeeLocal, o.currency));
          const nextFeeAdded =
            params.transportFeeCollection === 'add_to_order' ? cleanFee : 0;
          const deltaLocal = roundMoney(nextFeeAdded - prevFeeAdded, o.currency);
          const nextTotalLocal = Math.max(0, roundMoney(o.totalLocal + deltaLocal, o.currency));
          const nextTotalSar = roundMoney(
            nextTotalLocal / safeExchangeRate(o.exchangeRate),
            'sar',
          );
          const nextRemainingLocal = Math.max(
            0,
            roundMoney(nextTotalLocal - o.paidTotalLocal, o.currency),
          );
          const nextRemainingSar = Math.max(
            0,
            roundMoney(nextTotalSar - o.paidTotalSar, 'sar'),
          );

          const nextShipping: ShippingDispatchDetails = {
            ...(o.shippingDetails ?? {
              method: 'governorate_office',
              transportFeeCollection: 'undecided',
            }),
            governorate: params.governorate ?? o.shippingDetails?.governorate ?? o.address.city,
            transportCompany:
              params.transportCompany ?? o.shippingDetails?.transportCompany,
            driverName: params.driverName ?? o.shippingDetails?.driverName,
            driverPhone: params.driverPhone ?? o.shippingDetails?.driverPhone,
            routeNote: params.routeNote ?? o.shippingDetails?.routeNote,
            agreedTransportFeeLocal: cleanFee,
            transportFeeCollection: params.transportFeeCollection,
            feeConfirmedAt: now,
            feeConfirmedBy: staffName,
          };

          const collectionText =
            params.transportFeeCollection === 'add_to_order'
              ? `أُضيفت أجور النقل (${formatMoney(cleanFee, o.currency)}) إلى متبقي الفاتورة`
              : params.transportFeeCollection === 'pay_office_cod'
              ? `اتُفق على أجور النقل (${formatMoney(cleanFee, o.currency)}) تُدفع لمكتب النقل عند الاستلام`
              : 'بانتظار تحديد أجور النقل بالاتفاق';

          return {
            ...o,
            totalLocal: nextTotalLocal,
            totalSar: nextTotalSar,
            remainingLocal: nextRemainingLocal,
            remainingSar: nextRemainingSar,
            shippingDetails: nextShipping,
            updatedAt: now,
            timeline: [
              ...o.timeline,
              {
                status: o.status,
                at: now,
                note: `اتفاق الشحن للمحافظات: ${collectionText}`,
                byName: staffName,
              },
            ],
          };
        }),
      );
      showToast('تم حفظ اتفاق أجور النقل للمحافظات وتحديث الطلب ✓', 'success');
    },
    [showToast, user.firstName, user.lastName],
  );

  const submitOrderReview = useCallback(
    (params: {
      orderId: string;
      rating: 1 | 2 | 3 | 4 | 5;
      tags: string[];
      comment: string;
      deliveryPhotoUrl: string;
      governorate?: string;
    }): OrderReview | null => {
      const target = orders.find((o) => o.id === params.orderId);
      if (!target) return null;
      const cleanComment = params.comment.trim();
      if (cleanComment.length < 4) {
        showToast('يرجى كتابة تعليق مختصر عن تجربتك أولاً', 'error');
        return null;
      }
      if (!params.deliveryPhotoUrl) {
        showToast('إرفاق صورة استلام الطلب مطلوب لتوثيق التقييم', 'error');
        return null;
      }

      const now = new Date().toISOString();
      const review: OrderReview = {
        id: `rev_${Date.now().toString(36)}`,
        orderId: target.id,
        orderNo: target.orderNo,
        customerUid: user.uid,
        customerName: `${user.firstName} ${user.lastName}`.trim() || target.address.receiverName,
        governorate:
          params.governorate?.trim() ||
          target.shippingDetails?.governorate ||
          target.address.city ||
          'اليمن',
        rating: params.rating,
        tags: params.tags,
        comment: cleanComment,
        deliveryPhotoUrl: params.deliveryPhotoUrl,
        status: 'pending',
        createdAt: now,
      };

      setReviews((prev) => [
        review,
        ...prev.filter((r) => r.orderId !== target.id),
      ]);
      setOrders((prev) =>
        prev.map((o) => (o.id === target.id ? { ...o, review, updatedAt: now } : o)),
      );
      showToast(
        'تم إرسال تقييمك وصورة الاستلام — سيُعرض في «آراء عملاء يمن» بعد اعتماد الإدارة ✓',
        'success',
      );
      return review;
    },
    [orders, showToast, user.firstName, user.lastName, user.uid],
  );

  const moderateOrderReview = useCallback(
    (params: {
      reviewId: string;
      status: ReviewModerationStatus;
      adminReply?: string;
    }) => {
      const now = new Date().toISOString();
      const staffName = `${user.firstName} ${user.lastName}`.trim() || 'إدارة يمن سيلو';
      let updatedTarget: OrderReview | null = null;

      setReviews((prev) =>
        prev.map((r) => {
          if (r.id !== params.reviewId) return r;
          const next: OrderReview = {
            ...r,
            status: params.status,
            adminReply: params.adminReply !== undefined ? params.adminReply.trim() : r.adminReply,
            reviewedAt: now,
            reviewedBy: staffName,
          };
          updatedTarget = next;
          return next;
        }),
      );

      setOrders((prev) =>
        prev.map((o) => {
          if (!updatedTarget || o.id !== updatedTarget.orderId) return o;
          return { ...o, review: updatedTarget };
        }),
      );

      showToast(
        params.status === 'approved'
          ? 'تم اعتماد التعليق ونشره في قسم «آراء عملاء يمن» ✓'
          : params.status === 'rejected'
          ? 'تم إخفاء التعليق من الظهور العام'
          : 'تمت إعادة التعليق للمراجعة',
        params.status === 'approved' ? 'success' : 'info',
      );
    },
    [showToast, user.firstName, user.lastName],
  );

  const value: SelooContextValue = {
    activeTab,
    setActiveTab,
    subView,
    openSubView,
    closeSubView,
    selectedOrderId,
    openOrderDetail,
    editingCartLineId,
    startEditingCartLine,
    clearEditingCartLine,
    currency,
    setCurrency,
    language,
    setLanguage,
    settings,
    updateSettings,
    cartItems,
    cartCount,
    cartQuote,
    commissionPerPieceSar,
    commissionApproved,
    commissionInfo,
    setCommissionPerPieceSar,
    approveCommission,
    clearCommission,
    addToCart,
    updateCartQuantity,
    updateCartLineVariant,
    removeCartLine,
    removeCartLines,
    clearCart,
    importSheinUrl,
    loadSharedCartFromUrl,
    refreshCartPricesFromShein,
    syncOrderRealPricesAndStock,
    cartSyncBusy,
    catalog,
    saveCatalogProduct,
    toggleCatalogProduct,
    deleteCatalogProduct,
    followedProducts,
    isFollowingProduct,
    toggleFollowProduct,
    deepLinkProductId,
    openCatalogProduct,
    clearDeepLinkProductId,
    abandonedCartReminder,
    dismissAbandonedCartReminder,
    marketerDiscountBusy,
    marketerDiscountedGoodsIds,
    scanMarketerCatalogDiscounts,
    openMarketerCatalogWithFocus,
    coupons,
    findCoupon,
    saveCoupon,
    toggleCoupon,
    user,
    customers,
    updateCustomerStaffNotes,
    updateCustomerCreditSettings,
    sendDeferredReminderWhatsApp,
    getCustomerDeferredStatus,
    reorderToCart,
    findDuplicateTransferRef,
    requestAccountStatementWhatsApp,
    isStaff,
    isPrimaryManager,
    isMarketer,
    teamMembers,
    updateTeamMemberRole,
    addTeamMember,
    removeTeamMember,
    savedAccounts,
    switchSavedAccount,
    removeSavedAccount,
    login,
    logout,
    switchRole,
    resetSimulationData,
    updateProfile,
    addresses,
    defaultAddress,
    saveAddress,
    deleteAddress,
    setDefaultAddress,
    checkoutDraft,
    prepareCheckout,
    updateCheckoutDraftAddress,
    orders,
    createOrderWithPayment,
    createUnpaidOrder,
    createExternalOrder,
    submitPaymentForOrder,
    advanceOrderStatus,
    updateOrderShippingMilestone,
    updateOrderDeliveryAddress,
    requestOrderReplacement,
    submitCustomerReplacement,
    resolveCustomerReplacement,
    submitDeliverySignature,
    confirmOrderPayment,
    cancelOrderByCustomer,
    managerUpdateOrder,
    managerDeleteOrder,
    managerDeleteReceipt,
    deletedRecords,
    auditLogs,
    restoreDeletedRecord,
    checkoutAlerts,
    addCheckoutAlert,
    toggleCheckoutAlert,
    deleteCheckoutAlert,
    saveShippingWaybill,
    startCourierCustody,
    completeDeliveryWithProof,
    settleCourierDeliveries,
    ksaCarriers,
    ksaTrips,
    accountingExpenses,
    saveKsaCarrier,
    deleteKsaCarrier,
    createOrDispatchKsaTrip,
    markKsaTripHqReceived,
    requestExpedite,
    toggleOrderEditLock,
    approveOrderEdits,
    markOrderWhatsAppCopySent,
    updateOrderTransportAgreement,
    reviews,
    submitOrderReview,
    moderateOrderReview,
    walletBalanceSar,
    walletMovements,
    walletWithdrawals,
    requestWalletWithdrawal,
    adminApproveWithdrawal,
    adminRejectWithdrawal,
    creditWalletBalance,
    submitCustomerReceipt,
    issueAdminReceipt,
    reviewCustomerReceipt,
    notifications,
    unreadNotificationsCount,
    markNotificationRead,
    markAllNotificationsRead,
    createOrderRefund,
    submitCustomerRefundPayoutAccount,
    completeOrderRefund,
    cancelOrderRefund,
    managerDeleteRefund,
    supportThreads,
    activeSupportThreadId,
    setActiveSupportThreadId,
    supportAiBusy,
    unreadSupportForAgentCount,
    unreadSupportForCustomerCount,
    startSupportThread,
    openSupportForOrder,
    sendCustomerSupportMessage,
    escalateSupportToHuman,
    resetSupportToAi,
    sendAgentSupportReply,
    resolveSupportThread,
    markSupportThreadRead,
    supportQueryLogs,
    aiFaqSuggestions,
    aiFaqTrendSummary,
    aiFaqAnalyzing,
    customGuideFaqs,
    allGuideFaqs,
    faqUsageCounts,
    recordSupportQuerySignal,
    trackFaqInteraction,
    runSupportFaqAnalysis,
    publishAiSuggestedFaq,
    dismissAiSuggestedFaq,
    removeCustomGuideFaq,
    theme,
    setTheme,
    toggleTheme,
    interactiveGuideEnabled,
    setInteractiveGuideEnabled,
    seenGuideKeys,
    activeGuideTip,
    triggerPageGuide,
    triggerActionGuide,
    dismissActiveGuide,
    resetInteractiveGuide,
    isOnline,
    wasOffline,
    retryingConnection,
    pendingRetryLabel,
    registerRetryAction,
    retryConnectionAndAction,
    dismissReconnectedBanner,
    onboardingOpen,
    openOnboarding,
    closeOnboarding,
    toast,
    showToast,
  };

  return <SelooContext.Provider value={value}>{children}</SelooContext.Provider>;
};

export function useSeloo(): SelooContextValue {
  const ctx = useContext(SelooContext);
  if (!ctx) throw new Error('useSeloo must be used within SelooProvider');
  return ctx;
}
