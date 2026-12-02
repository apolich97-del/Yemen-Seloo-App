import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  Bot,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  FileUp,
  Gem,
  Globe,
  Headphones,
  History,
  ImagePlus,
  LayoutDashboard,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Moon,
  Package,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  ReceiptText,
  RotateCcw,
  Scale,
  Scissors,
  Search,
  Send,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CURRENCY_META,
  ORDER_STATUS_META,
  PAYMENT_ACCOUNTS,
  PRIMARY_MANAGER_EMAILS,
  REFUND_BANK_PRESETS,
  REFUND_REASON_LABELS,
  REFUND_STATUS_META,
  ROLE_LABELS,
  SELOO_CONFIG,
  SHIPPING_MILESTONES,
  SHIPPING_MILESTONE_META,
  YEMEN_GOVERNORATES,
  canCustomerCancelOrder,
  formatDateAr,
  formatMoney,
  formatRemainingHoursAr,
  normalizeShippingMilestone,
  remainingCancelWindowMs,
  roundMoney,
  safeExchangeRate,
  sanitizeExternalUrl,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import { GUIDE_STAGE_LABELS } from '../data/supportGuide';
import {
  buildCouponSortManifestText,
  buildFullCartShareUrl,
  buildPurchasingBatchTemplate,
  buildWhatsAppOrderMessage,
  classifyImportedProduct,
  clearOfflineSortQueue,
  compareSheinCartWithOrders,
  computeNetMissingRefundSar,
  enqueueOfflineSortAction,
  estimateCheckoutPrice,
  fetchRealSheinCartForSplit,
  fetchSheinProductsBatch,
  getOrderShortCode,
  loadOfflineSortQueue,
  parseArabicCouponText,
  parseFullCartShareUrl,
  parseSheinProductUrl,
  rateForCurrency,
  splitOrdersAcrossMultipleCoupons,
  splitOrdersIntoCouponBatches,
  allocateKsaTripCosts,
  computeCourierCashNet,
} from '../services/pricingService';
import type {
  CouponOcrParsedResult,
  CouponSplitBatch,
  OfflineSortQueueAction,
  SheinCartOrderDiscrepancy,
} from '../services/pricingService';
import {
  downloadDeliveryWaybillPdf,
  downloadRefundPdf,
  downloadShippingWaybillPdf,
  shareDeliveryWaybillPdfToWhatsApp,
  shareOrderSummaryPdfToWhatsApp,
  shareRefundPdfToWhatsApp,
  shareShippingWaybillPdfToWhatsApp,
} from '../services/receiptPdfService';
import type {
  AccountingExpenseRecord,
  AiSuggestedFaq,
  AppCurrency,
  AuditLogEntry,
  CartItem,
  CatalogProduct,
  CheckoutAlert,
  ConfirmedPurchasingBatch,
  Coupon,
  CouponItemSortStatus,
  CouponSplitStrategy,
  CustomerRecord,
  KsaCarrier,
  KsaShippingTrip,
  MultiCouponDistributionMode,
  CustomerTier,
  DeletedRecordArchive,
  GuideFaqItem,
  Order,
  OrderRefund,
  OrderReview,
  OrderStatus,
  PaymentPlan,
  PurchasingBatchItem,
  RefundReason,
  RefundSettlementMethod,
  RefundedItemLine,
  ReviewModerationStatus,
  SheinBatchQueueItem,
  ShippingDispatchDetails,
  ShippingMilestone,
  SupportQueryLog,
  SupportThread,
  TeamMember,
  TransferVerificationResult,
  TransportFeeCollection,
  UserRole,
  WalletMovement,
  WalletWithdrawalRequest,
} from '../types/seloo';
import {
  CUSTOMER_TIER_META,
  buildAccountingStatementReport,
  doesOrderBelongToCustomer,
} from '../services/accountingStatementService';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BrandLogo } from './BrandLogo';
import { OrderTimelineGallery } from './OrderTimelineGallery';
import { ReceiptPdfActions } from './ReceiptPdfActions';
import { TransferVerificationBox } from './TransferVerificationBox';

type AdminTabKey =
  | 'dashboard'
  | 'orders'
  | 'external_orders'
  | 'customers'
  | 'catalog'
  | 'coupons_split'
  | 'payments'
  | 'receipts'
  | 'refunds'
  | 'reports'
  | 'wallets'
  | 'support'
  | 'shipping'
  | 'alerts'
  | 'reviews'
  | 'team'
  | 'audit'
  | 'settings';

export const AdminShell: React.FC<{ simulatorPhoneMode?: boolean }> = ({
  simulatorPhoneMode = false,
}) => {
  const {
    user,
    customers,
    updateCustomerStaffNotes,
    updateCustomerCreditSettings,
    sendDeferredReminderWhatsApp,
    requestAccountStatementWhatsApp,
    isStaff,
    isPrimaryManager,
    teamMembers,
    updateTeamMemberRole,
    addTeamMember,
    removeTeamMember,
    orders,
    reviews,
    settings,
    coupons,
    catalog,
    cartItems,
    closeSubView,
    setActiveTab,
    advanceOrderStatus,
    updateOrderShippingMilestone,
    requestOrderReplacement,
    resolveCustomerReplacement,
    confirmOrderPayment,
    updateOrderTransportAgreement,
    moderateOrderReview,
    createExternalOrder,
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
    createOrderRefund,
    completeOrderRefund,
    cancelOrderRefund,
    managerDeleteRefund,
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
    issueAdminReceipt,
    reviewCustomerReceipt,
    toggleOrderEditLock,
    approveOrderEdits,
    updateSettings,
    saveCoupon,
    toggleCoupon,
    saveCatalogProduct,
    toggleCatalogProduct,
    deleteCatalogProduct,
    marketerDiscountBusy,
    marketerDiscountedGoodsIds,
    scanMarketerCatalogDiscounts,
    openOrderDetail,
    supportThreads,
    unreadSupportForAgentCount,
    sendAgentSupportReply,
    resolveSupportThread,
    markSupportThreadRead,
    supportQueryLogs,
    aiFaqSuggestions,
    aiFaqTrendSummary,
    aiFaqAnalyzing,
    customGuideFaqs,
    runSupportFaqAnalysis,
    publishAiSuggestedFaq,
    dismissAiSuggestedFaq,
    removeCustomGuideFaq,
    theme,
    toggleTheme,
    walletBalanceSar,
    walletMovements,
    walletWithdrawals,
    adminApproveWithdrawal,
    adminRejectWithdrawal,
    creditWalletBalance,
    isOnline,
    showToast,
  } = useSeloo();

  const [tab, setTab] = useState<AdminTabKey>(() => {
    try {
      const saved = (window.sessionStorage.getItem('seloo_admin_tab') ||
        window.sessionStorage.getItem('seloo_admin_initial_tab')) as AdminTabKey | null;
      if (saved) {
        window.sessionStorage.removeItem('seloo_admin_tab');
        window.sessionStorage.removeItem('seloo_admin_initial_tab');
        return saved;
      }
    } catch {
      // ignore
    }
    return user.role === 'marketer'
      ? 'catalog'
      : user.role === 'support'
      ? 'orders'
      : user.role === 'accounting'
      ? 'payments'
      : user.role === 'shipping' || user.role === 'courier'
      ? 'shipping'
      : 'dashboard';
  });

  useEffect(() => {
    const onFocusCatalog = () => setTab('catalog');
    window.addEventListener('seloo:admin-focus-catalog', onFocusCatalog);
    return () => window.removeEventListener('seloo:admin-focus-catalog', onFocusCatalog);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<AdminTabKey | undefined>).detail;
      if (detail) {
        setTab(detail);
        try {
          window.sessionStorage.removeItem('seloo_admin_initial_tab');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('seloo:admin-tab', handler);
    return () => window.removeEventListener('seloo:admin-tab', handler);
  }, []);

  const pendingReceiptsCount = useMemo(
    () =>
      orders.reduce(
        (sum, o) => sum + o.receipts.filter((r) => r.status === 'pending').length,
        0,
      ),
    [orders],
  );

  const pendingRefundsCount = useMemo(
    () =>
      orders.reduce(
        (sum, o) =>
          sum +
          (o.refunds ?? []).filter(
            (rf) => rf.status === 'pending_account' || rf.status === 'ready_to_transfer',
          ).length,
        0,
      ),
    [orders],
  );

  const pendingReviewsCount = useMemo(
    () => reviews.filter((r) => r.status === 'pending').length,
    [reviews],
  );

  const pendingWithdrawalsCount = useMemo(
    () => walletWithdrawals.filter((w) => w.status === 'pending').length,
    [walletWithdrawals],
  );

  const tabs: Array<{
    key: AdminTabKey;
    label: string;
    icon: React.ElementType;
    badge?: number;
  }> = useMemo(() => {
    const all: Array<{
      key: AdminTabKey;
      label: string;
      icon: React.ElementType;
      badge?: number;
      roles: UserRole[];
      primaryOnly?: boolean;
    }> = [
      {
        key: 'dashboard',
        label: 'المعلومات',
        icon: LayoutDashboard,
        roles: ['manager', 'marketer', 'accounting', 'shipping', 'support', 'courier'],
      },
      {
        key: 'orders',
        label: 'الطلبات',
        icon: ReceiptText,
        roles: ['manager', 'marketer', 'accounting', 'shipping', 'support', 'courier'],
      },
      {
        key: 'external_orders',
        label: 'الطلبات الخارجية',
        icon: MessageCircle,
        badge: orders.filter((o) => o.source === 'external_whatsapp').length,
        roles: ['manager', 'support'],
      },
      {
        key: 'customers',
        label: 'العملاء',
        icon: Users,
        badge: customers.length,
        roles: ['manager', 'accounting', 'support'],
      },
      {
        key: 'catalog',
        label: 'كتالوج المسوّق',
        icon: Megaphone,
        roles: ['manager', 'marketer'],
      },
      {
        key: 'coupons_split',
        label: 'غرفة المشتريات',
        icon: Scissors,
        roles: ['manager', 'support', 'accounting', 'marketer'],
      },
      {
        key: 'payments',
        label: 'المدفوعات',
        icon: Wallet,
        roles: ['manager', 'accounting'],
      },
      {
        key: 'receipts',
        label: 'إيصال',
        icon: Receipt,
        badge: pendingReceiptsCount,
        roles: ['manager', 'accounting'],
      },
      {
        key: 'refunds',
        label: 'الاسترداد',
        icon: RotateCcw,
        badge: pendingRefundsCount,
        roles: ['manager', 'accounting', 'shipping'],
      },
      {
        key: 'reports',
        label: 'التقارير المالية',
        icon: BarChart3,
        roles: ['manager', 'accounting'],
      },
      {
        key: 'wallets',
        label: 'المحافظ والسحب',
        icon: Wallet,
        badge: pendingWithdrawalsCount,
        roles: ['manager', 'accounting'],
      },
      {
        key: 'support',
        label: 'الدعم',
        icon: MessageSquare,
        badge: unreadSupportForAgentCount,
        roles: ['manager', 'support'],
      },
      {
        key: 'shipping',
        label: 'الفرز والتوصيل',
        icon: QrCode,
        roles: ['manager', 'shipping', 'courier'],
      },
      {
        key: 'alerts',
        label: 'تنبيهات الدفع',
        icon: Bell,
        badge: checkoutAlerts.filter((a) => a.active).length,
        roles: ['manager', 'support', 'shipping'],
      },
      {
        key: 'reviews',
        label: 'آراء العملاء',
        icon: Star,
        badge: pendingReviewsCount,
        roles: ['manager', 'support'],
      },
      {
        key: 'team',
        label: 'الفريق والأدوار',
        icon: Users,
        roles: ['manager'],
        primaryOnly: true,
      },
      {
        key: 'audit',
        label: 'الرقابة والاستثناءات',
        icon: ShieldCheck,
        badge: deletedRecords.length,
        roles: ['manager'],
        primaryOnly: true,
      },
      {
        key: 'settings',
        label: 'الإعدادات',
        icon: Settings,
        roles: ['manager'],
      },
    ];

    return all.filter((item) => {
      if (item.primaryOnly && !isPrimaryManager) return false;
      return item.roles.includes(user.role);
    });
  }, [
    user.role,
    isPrimaryManager,
    orders,
    customers.length,
    pendingReceiptsCount,
    pendingRefundsCount,
    pendingReviewsCount,
    pendingWithdrawalsCount,
    unreadSupportForAgentCount,
    checkoutAlerts,
    deletedRecords.length,
  ]);

  useEffect(() => {
    if (!tabs.some((t) => t.key === tab) && tabs.length > 0) {
      setTab(user.role === 'marketer' ? 'catalog' : tabs[0].key);
    }
  }, [tabs, tab, user.role]);

  if (!isStaff) {
    return (
      <div className="min-h-screen bg-[#F7F5FB] dark:bg-[#090714] flex flex-col">
        <header className="flex items-center justify-between bg-white px-4 py-3 border-b border-gray-100 dark:bg-[#130F24] dark:border-[#2D2354]">
          <button
            type="button"
            onClick={closeSubView}
            className="rounded-xl p-2 hover:bg-gray-100 dark:text-[#F5F3FF] dark:hover:bg-[#1B1536]"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <span className="text-base font-extrabold dark:text-[#F5F3FF]">لوحة الإدارة</span>
          <div className="w-9" />
        </header>
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-[#6B7671] dark:text-[#A79CC8]">
          هذه اللوحة مخصصة لحسابات الفريق فقط
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-h-screen bg-[#F7F5FB] dark:bg-[#090714] flex flex-col ${
        simulatorPhoneMode ? '' : 'lg:flex-row'
      }`}
    >
      {/* Desktop Sidebar */}
      <aside
        className={
          simulatorPhoneMode
            ? 'hidden'
            : 'hidden lg:flex lg:w-64 lg:flex-col lg:border-l lg:border-gray-200 lg:bg-white dark:lg:border-[#2D2354] dark:lg:bg-[#130F24]'
        }
      >
        <div className="flex items-center justify-between border-b border-gray-100 p-4 dark:border-[#2D2354]">
          <div className="flex items-center gap-2">
            <BrandLogo className="h-8 w-8" roundedClass="rounded-lg" />
            <span className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">يمن سيلو · إدارة</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
              className="rounded-lg p-1.5 text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={closeSubView}
              className="rounded-lg p-1.5 text-xs font-bold text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]"
            >
              رجوع
            </button>
          </div>
        </div>
        <div className="px-4 py-2 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
          <div>الصلاحية: {ROLE_LABELS[user.role]}</div>
          {user.isSharedAccount && (
            <div className="mt-1 text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
              حساب مشترك (لا يملك صلاحية توزيع الأدوار أو حذف الطلبات)
            </div>
          )}
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-bold transition ${
                  active
                    ? 'bg-[#7C3AED]/12 text-[#5B21B6] dark:bg-[#5B2EFF]/25 dark:text-[#C4B5FD]'
                    : 'text-[#374151] hover:bg-gray-50 dark:text-[#D5CEEC] dark:hover:bg-[#1B1536]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-5 w-5" />
                  <span>{t.label}</span>
                </span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Header */}
      <header
        className={`sticky top-0 z-20 flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3 dark:border-[#2D2354] dark:bg-[#130F24] ${
          simulatorPhoneMode ? '' : 'lg:hidden'
        }`}
      >
        <button
          type="button"
          onClick={closeSubView}
          className="rounded-xl p-2 text-[#1B1F1D] hover:bg-gray-100 dark:text-[#F5F3FF] dark:hover:bg-[#1B1536]"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            {tabs.find((t) => t.key === tab)?.label}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
            className="rounded-lg p-1.5 text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#1B1536]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <span className="rounded-lg bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-bold text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
            {ROLE_LABELS[user.role]}
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 ${
          simulatorPhoneMode ? 'p-3 pb-24' : 'p-4 pb-24 lg:p-6 lg:pb-8'
        }`}
      >
        {tab === 'dashboard' && <DashboardView orders={orders} />}
        {tab === 'orders' && (
          <AdminOrdersView
            orders={orders}
            settings={settings}
            isManager={user.role === 'manager' && !user.isSharedAccount}
            isPrimaryManager={isPrimaryManager}
            onAdvance={advanceOrderStatus}
            onToggleLock={toggleOrderEditLock}
            onApproveEdits={approveOrderEdits}
            onOpenDetail={openOrderDetail}
            onManagerUpdate={managerUpdateOrder}
            onManagerDelete={managerDeleteOrder}
            onManagerDeleteReceipt={managerDeleteReceipt}
            onCopyCartLink={(url) => {
              navigator.clipboard?.writeText(url);
              showToast('تم نسخ رابط السلة كاملة ✓', 'success');
            }}
            showToast={showToast}
          />
        )}
        {tab === 'customers' && (
          <AdminCustomersView
            customers={customers}
            orders={orders}
            onOpenOrder={openOrderDetail}
            onUpdateStaffNotes={updateCustomerStaffNotes}
            onUpdateCreditSettings={updateCustomerCreditSettings}
            onSendDeferredReminder={sendDeferredReminderWhatsApp}
            onSendStatementWhatsApp={requestAccountStatementWhatsApp}
            showToast={showToast}
          />
        )}
        {tab === 'catalog' && (
          <AdminCatalogMarketerView
            catalog={catalog}
            cartItems={cartItems}
            settings={settings}
            authorName={`${user.firstName} ${user.lastName}`.trim() || 'مسوّق يمن سيلو'}
            onSaveProduct={saveCatalogProduct}
            onToggleProduct={toggleCatalogProduct}
            onDeleteProduct={deleteCatalogProduct}
            discountScanning={marketerDiscountBusy}
            discountedGoodsIds={marketerDiscountedGoodsIds}
            onScanDiscounts={scanMarketerCatalogDiscounts}
            onOpenMarketerBrowser={() => {
              try {
                window.sessionStorage.setItem('seloo_marketer_shein_browser', '1');
              } catch {
                // ignore
              }
              closeSubView();
              setActiveTab('store');
              window.dispatchEvent(new CustomEvent('seloo:marketer-browse'));
            }}
            showToast={showToast}
          />
        )}
        {tab === 'payments' && (
          <AdminPaymentsView
            orders={orders}
            onConfirm={confirmOrderPayment}
            onOpenDetail={openOrderDetail}
          />
        )}
        {tab === 'receipts' && (
          <AdminReceiptsView
            orders={orders}
            supportWhatsApp={settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp}
            onIssueReceipt={issueAdminReceipt}
            onReviewReceipt={reviewCustomerReceipt}
            showToast={showToast}
          />
        )}
        {tab === 'refunds' && (
          <AdminRefundsView
            orders={orders}
            settings={settings}
            isPrimaryManager={isPrimaryManager}
            onCreateRefund={createOrderRefund}
            onCompleteRefund={completeOrderRefund}
            onCancelRefund={cancelOrderRefund}
            onDeleteRefund={managerDeleteRefund}
            onOpenOrder={openOrderDetail}
            showToast={showToast}
          />
        )}
        {tab === 'reports' && (
          <AdminFinancialReportsView
            orders={orders}
            settings={settings}
            accountingExpenses={accountingExpenses}
          />
        )}
        {tab === 'support' && (
          <AdminSupportView
            threads={supportThreads}
            orders={orders}
            onSendReply={sendAgentSupportReply}
            onResolve={resolveSupportThread}
            onMarkRead={(id) => markSupportThreadRead(id, 'agent')}
            onOpenOrder={openOrderDetail}
            queryLogs={supportQueryLogs}
            suggestions={aiFaqSuggestions}
            trendSummary={aiFaqTrendSummary}
            analyzing={aiFaqAnalyzing}
            customFaqs={customGuideFaqs}
            onRunAnalysis={runSupportFaqAnalysis}
            onPublishSuggestion={publishAiSuggestedFaq}
            onDismissSuggestion={dismissAiSuggestedFaq}
            onRemoveCustomFaq={removeCustomGuideFaq}
            simulatorPhoneMode={simulatorPhoneMode}
          />
        )}
        {tab === 'shipping' && (
          <AdminShippingView
            orders={orders}
            settings={settings}
            isManager={user.role === 'manager' && !user.isSharedAccount}
            isOnline={isOnline}
            staffName={`${user.firstName} ${user.lastName}`.trim() || 'فريق المستودع'}
            ksaCarriers={ksaCarriers}
            ksaTrips={ksaTrips}
            onOpenDetail={openOrderDetail}
            onAdvance={advanceOrderStatus}
            onUpdateShippingMilestone={updateOrderShippingMilestone}
            onRequestReplacement={requestOrderReplacement}
            onResolveReplacement={resolveCustomerReplacement}
            onSaveShippingWaybill={saveShippingWaybill}
            onStartCourierCustody={startCourierCustody}
            onCompleteDelivery={completeDeliveryWithProof}
            onSettleCourierDeliveries={settleCourierDeliveries}
            onUpdateTransportAgreement={updateOrderTransportAgreement}
            onSaveKsaCarrier={saveKsaCarrier}
            onDeleteKsaCarrier={deleteKsaCarrier}
            onCreateOrDispatchKsaTrip={createOrDispatchKsaTrip}
            onMarkKsaTripHqReceived={markKsaTripHqReceived}
            showToast={showToast}
          />
        )}
        {tab === 'alerts' && (
          <AdminCheckoutAlertsView
            alerts={checkoutAlerts}
            onAdd={addCheckoutAlert}
            onToggle={toggleCheckoutAlert}
            onDelete={deleteCheckoutAlert}
          />
        )}
        {tab === 'reviews' && (
          <AdminReviewsView
            reviews={reviews}
            onModerate={moderateOrderReview}
            onOpenOrder={openOrderDetail}
          />
        )}
        {tab === 'wallets' && (
          <AdminWalletsView
            walletBalanceSar={walletBalanceSar}
            walletMovements={walletMovements}
            walletWithdrawals={walletWithdrawals}
            onApproveWithdrawal={adminApproveWithdrawal}
            onRejectWithdrawal={adminRejectWithdrawal}
            onCreditWallet={creditWalletBalance}
          />
        )}
        {tab === 'team' && (
          <AdminTeamRolesView
            isPrimaryManager={isPrimaryManager}
            members={teamMembers}
            onUpdateRole={updateTeamMemberRole}
            onAddMember={addTeamMember}
            onRemoveMember={removeTeamMember}
          />
        )}
        {tab === 'audit' && isPrimaryManager && (
          <AdminAuditArchiveView
            deletedRecords={deletedRecords}
            auditLogs={auditLogs}
            onRestore={restoreDeletedRecord}
          />
        )}
        {tab === 'settings' && (
          <AdminSettingsView
            settings={settings}
            coupons={coupons}
            catalog={catalog}
            onSaveSettings={updateSettings}
            onSaveCoupon={saveCoupon}
            onToggleCoupon={toggleCoupon}
            onSaveProduct={saveCatalogProduct}
            onToggleProduct={toggleCatalogProduct}
          />
        )}
        {tab === 'coupons_split' && (
          <AdminCouponsSplitView
            orders={orders}
            coupons={coupons}
            settings={settings}
            onSaveCoupon={saveCoupon}
            onToggleCoupon={toggleCoupon}
            onOpenOrder={openOrderDetail}
            onAdvance={advanceOrderStatus}
            onRequestReplacement={requestOrderReplacement}
            onSendBatchToShein={(batch, couponCode) => {
              const queue: SheinBatchQueueItem[] = batch.items.map((it) => ({
                goodsId: it.goodsId,
                title: it.title,
                qty: it.qty,
                unitPriceSar: it.unitPriceSar,
                color: it.color,
                size: it.size,
                productUrl: it.productUrl,
                imageUrl: it.imageUrl,
                orderNo: it.orderNo,
                addedToShein: false,
              }));
              const label = `دفعة #${batch.batchIndex} · كوبون ${couponCode || 'مفتوح'} (${batch.piecesCount} قطعة · ${batch.netSar.toFixed(2)} ر.س)`;
              try {
                window.sessionStorage.setItem('seloo_shein_batch_queue', JSON.stringify(queue));
                window.sessionStorage.setItem('seloo_shein_batch_label', label);
              } catch {
                // ignore
              }
              closeSubView();
              setActiveTab('store');
              window.setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('seloo:shein-batch-queue', {
                    detail: { items: queue, label },
                  }),
                );
              }, 40);
              showToast(`تم إرسال ${label} إلى متصفح شي إن ✓`, 'success');
            }}
            showToast={showToast}
          />
        )}
        {tab === 'external_orders' && (
          <AdminExternalOrdersView
            orders={orders}
            coupons={coupons}
            settings={settings}
            onCreateExternalOrder={createExternalOrder}
            onOpenOrder={openOrderDetail}
            showToast={showToast}
          />
        )}
      </main>

      {/* Mobile Bottom Nav (APK-aligned horizontal rounded pill tabs) */}
      <nav
        className={`no-scrollbar fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 overflow-x-auto border-t border-t-subtle bg-t-bg/95 px-3 py-2.5 backdrop-blur-xs ${
          simulatorPhoneMode ? '' : 'lg:hidden'
        }`}
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-2xl border px-3 py-2 text-[11px] font-extrabold whitespace-nowrap transition ${
                active
                  ? 'border-t-brand bg-t-surface-muted text-t-brand-ink shadow-xs'
                  : 'border-t-subtle bg-t-card text-t-ink-soft hover:bg-t-surface'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black ${T.badgeAlert}`}>
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

const DashboardView: React.FC<{ orders: Order[] }> = ({ orders }) => {
  const { stats, salesReport } = useMemo(() => {
    let revenue = 0;
    let deferredCount = 0;
    let totalRemainingSar = 0;
    let unpaid = 0;
    let verifying = 0;
    let processing = 0;
    let shipped = 0;
    let delivered = 0;
    let refundRequests = 0;
    let todayCount = 0;
    let todaySar = 0;
    let weekCount = 0;
    let weekSar = 0;

    const now = Date.now();
    const todayPrefix = new Date(now).toISOString().slice(0, 10);
    const weekAgoMs = now - 7 * 24 * 60 * 60 * 1000;

    for (const o of orders) {
      if (o.status !== 'cancelled') {
        revenue += o.totalSar;
        const createdMs = new Date(o.createdAt).getTime();
        if (o.createdAt.slice(0, 10) === todayPrefix) {
          todayCount++;
          todaySar += o.totalSar;
        }
        if (Number.isFinite(createdMs) && createdMs >= weekAgoMs) {
          weekCount++;
          weekSar += o.totalSar;
        }
      }
      if (o.paymentPlan === 'half_deferred') deferredCount++;
      totalRemainingSar += o.remainingSar || 0;
      refundRequests += (o.refunds ?? []).filter((r) => r.status !== 'cancelled').length;
      if (o.status === 'unpaid') unpaid++;
      else if (o.status === 'verifying') verifying++;
      else if (o.status === 'processing') processing++;
      else if (o.status === 'shipped' || o.status === 'outForDelivery') shipped++;
      else if (o.status === 'delivered') delivered++;
    }

    return {
      stats: [
        { label: 'إجمالي الطلبات', value: String(orders.length), color: '#7C3AED', icon: ReceiptText },
        { label: 'قيمة الطلبات', value: formatMoney(revenue, 'sar'), color: '#5B21B6', icon: Wallet },
        { label: 'الطلبات الآجلة (50%)', value: String(deferredCount), color: '#D97706', icon: Receipt },
        { label: 'المتبقي للتحصيل', value: formatMoney(totalRemainingSar, 'sar'), color: '#B45309', icon: Wallet },
        { label: 'بانتظار الحوالة', value: String(unpaid), color: '#B26A00', icon: ClipboardCheck },
        { label: 'قيد التحقق', value: String(verifying), color: '#B26A00', icon: CheckCircle2 },
        { label: 'قيد التجهيز', value: String(processing), color: '#1A56DB', icon: Package },
        { label: 'تم الشحن', value: String(shipped), color: '#6B21A8', icon: Truck },
        { label: 'تم التسليم', value: String(delivered), color: '#15803D', icon: CheckCircle2 },
        { label: 'طلبات الاسترداد', value: String(refundRequests), color: '#BE123C', icon: RotateCcw },
      ],
      salesReport: { todayCount, todaySar, weekCount, weekSar },
    };
  }, [orders]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.label}
              className="rounded-2xl border border-[#E6EAE8] bg-white p-4 shadow-xs dark:border-[#2D2354] dark:bg-[#130F24]"
            >
              <Icon className="h-5 w-5" style={{ color: s.color }} />
              <div className="mt-2.5 text-xl font-black tabular-nums" style={{ color: s.color }}>
                {s.value}
              </div>
              <div className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">{s.label}</div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-[#E6EAE8] bg-white p-4 shadow-xs space-y-2.5 dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="text-sm font-black text-[#7C3AED] dark:text-[#C4B5FD]">
          تقرير المبيعات
        </div>
        <div className="flex items-center justify-between text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
          <span>اليوم</span>
          <span className="text-[#6B7671] dark:text-[#A79CC8]">{salesReport.todayCount} طلب</span>
          <span className="font-black tabular-nums">{formatMoney(salesReport.todaySar, 'sar')}</span>
        </div>
        <div className="flex items-center justify-between text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
          <span>الأسبوع</span>
          <span className="text-[#6B7671] dark:text-[#A79CC8]">{salesReport.weekCount} طلب</span>
          <span className="font-black tabular-nums">{formatMoney(salesReport.weekSar, 'sar')}</span>
        </div>
      </div>
    </div>
  );
};

const AdminOrdersView: React.FC<{
  orders: Order[];
  settings: ReturnType<typeof useSeloo>['settings'];
  isManager: boolean;
  isPrimaryManager: boolean;
  onAdvance: (p: { orderId: string; to: OrderStatus; note?: string; courierName?: string }) => void;
  onToggleLock: (orderId: string) => void;
  onApproveEdits: (orderId: string) => void;
  onOpenDetail: (orderId: string) => void;
  onManagerUpdate: ReturnType<typeof useSeloo>['managerUpdateOrder'];
  onManagerDelete: ReturnType<typeof useSeloo>['managerDeleteOrder'];
  onManagerDeleteReceipt: ReturnType<typeof useSeloo>['managerDeleteReceipt'];
  onCopyCartLink: (url: string) => void;
  showToast: ReturnType<typeof useSeloo>['showToast'];
}> = ({
  orders,
  settings,
  isManager,
  isPrimaryManager,
  onAdvance,
  onToggleLock,
  onApproveEdits,
  onOpenDetail,
  onManagerUpdate,
  onManagerDelete,
  onManagerDeleteReceipt,
  onCopyCartLink,
  showToast,
}) => {
  const [filter, setFilter] = useState<
    OrderStatus | 'all' | 'group_pending' | 'group_delivering' | 'group_completed'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderScannerOpen, setOrderScannerOpen] = useState(false);
  const [courierDrafts, setCourierDrafts] = useState<Record<string, string>>({});
  const [previewOrderId, setPreviewOrderId] = useState<string | null>(null);
  const [zoomedProofUrl, setZoomedProofUrl] = useState<string | null>(null);
  const [sharingPdf, setSharingPdf] = useState(false);

  // Manager mistake correction modal state
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editStatus, setEditStatus] = useState<OrderStatus>('verifying');
  const [editTrackingNo, setEditTrackingNo] = useState('');
  const [editCourierName, setEditCourierName] = useState('');
  const [editReceiverName, setEditReceiverName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editLine, setEditLine] = useState('');
  const [editPaidTotalLocal, setEditPaidTotalLocal] = useState('0');
  const [editSenderName, setEditSenderName] = useState('');
  const [editRefNo, setEditRefNo] = useState('');
  const [editAuditNote, setEditAuditNote] = useState('تصحيح خطأ إدخال من المدير');

  // Manager delete confirm
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [deleteOrderReason, setDeleteOrderReason] = useState('');
  const [deletingReceiptTarget, setDeletingReceiptTarget] = useState<{
    orderId: string;
    receiptId: string;
    receiptNo: string;
  } | null>(null);
  const [deleteReceiptReason, setDeleteReceiptReason] = useState('');

  const previewOrder = useMemo(
    () => (previewOrderId ? orders.find((o) => o.id === previewOrderId) ?? null : null),
    [orders, previewOrderId],
  );

  const openEditModal = (o: Order) => {
    setEditingOrder(o);
    setEditStatus(o.status);
    setEditTrackingNo(o.trackingNo);
    setEditCourierName(o.courierName);
    setEditReceiverName(o.address.receiverName);
    setEditPhone(o.address.phone);
    setEditCity(o.address.city);
    setEditDistrict(o.address.district);
    setEditLine(o.address.line);
    setEditPaidTotalLocal(String(o.paidTotalLocal));
    setEditSenderName(o.payment?.senderName ?? '');
    setEditRefNo(o.payment?.refNo ?? '');
    setEditAuditNote('تصحيح خطأ إدخال من المدير');
  };

  const handleSaveManagerEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    onManagerUpdate({
      orderId: editingOrder.id,
      status: editStatus,
      trackingNo: editTrackingNo.trim(),
      courierName: editCourierName.trim(),
      receiverName: editReceiverName.trim(),
      phone: editPhone.trim(),
      city: editCity.trim(),
      district: editDistrict.trim(),
      line: editLine.trim(),
      paidTotalLocal: Math.max(0, Number(editPaidTotalLocal) || 0),
      senderName: editSenderName.trim(),
      refNo: editRefNo.trim(),
      auditNote: editAuditNote.trim() || 'تصحيح خطأ إداري',
    });
    setEditingOrder(null);
  };

  const handleSharePdfWhatsApp = async (ord: Order) => {
    setSharingPdf(true);
    try {
      const waText = buildWhatsAppOrderMessage(ord);
      const result = await shareOrderSummaryPdfToWhatsApp({
        order: ord,
        settings,
        whatsappText: waText,
        targetPhone: ord.address.phone,
      });
      showToast(
        result === 'shared'
          ? 'تم فتح نافذة مشاركة ملف PDF إلى واتساب ✓'
          : 'تم تنزيل ملف PDF وفتح محادثة واتساب لإرفاقه ✓',
        'success',
      );
    } catch {
      showToast('تعذّر تجهيز ملف PDF للمشاركة', 'error');
    } finally {
      setSharingPdf(false);
    }
  };

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter === 'group_pending') {
        if (o.status !== 'unpaid' && o.status !== 'verifying' && o.status !== 'processing') {
          return false;
        }
      } else if (filter === 'group_delivering') {
        if (o.status !== 'shipped' && o.status !== 'outForDelivery') {
          return false;
        }
      } else if (filter === 'group_completed') {
        if (o.status !== 'delivered') return false;
      } else if (filter !== 'all' && o.status !== filter) {
        return false;
      }

      if (q) {
        const matchOrderNo = o.orderNo.toLowerCase().includes(q);
        const matchShortCode = getOrderShortCode(o.orderNo).toLowerCase().includes(q);
        const matchName = (o.address.receiverName || '').toLowerCase().includes(q);
        const matchPhone = (o.address.phone || '').toLowerCase().includes(q);
        const matchTracking = (o.trackingNo || '').toLowerCase().includes(q);
        const matchWaybill = (o.shippingWaybill?.waybillNo || '').toLowerCase().includes(q);
        const matchGoods = o.items.some((it) => String(it.goodsId || '').toLowerCase().includes(q));
        if (
          !matchOrderNo &&
          !matchShortCode &&
          !matchName &&
          !matchPhone &&
          !matchTracking &&
          !matchWaybill &&
          !matchGoods
        ) {
          return false;
        }
      }
      return true;
    });
  }, [orders, filter, searchQuery]);

  return (
    <div className="space-y-4">
      {/* Staff Search & Quick Group Filter Bar */}
      <div className="rounded-2xl bg-white p-3 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-[#A78BFA]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث برقم الطلب أو الرمز المختصر أو التتبع أو باركود القطعة..."
              className="w-full rounded-xl border border-[#DCE3E0] bg-[#FAF7FF] py-2 pr-9 pl-16 text-xs font-bold text-[#1B1F1D] placeholder:text-[#6B7671] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3] dark:focus:bg-[#130F24]"
            />
            <button
              type="button"
              onClick={() => setOrderScannerOpen(true)}
              title="مسح باركود الشحنة أو القطعة بالكاميرا"
              className="absolute left-8 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#7C3AED] hover:bg-[#F3E8FF] dark:text-[#C4B5FD] dark:hover:bg-[#2D2354]"
            >
              <QrCode className="h-4 w-4" />
            </button>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="مسح البحث"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#6B7671] hover:bg-gray-200 dark:text-[#A79CC8] dark:hover:bg-[#2D2354]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <span className="shrink-0 text-[11px] font-extrabold text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
            المعروض: {visible.length} من {orders.length}
          </span>
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
          {(
            [
              { key: 'all', label: 'الكل' },
              { key: 'group_pending', label: 'قيد الانتظار' },
              { key: 'group_delivering', label: 'جاري التوصيل' },
              { key: 'group_completed', label: 'مكتمل' },
              { key: 'unpaid', label: ORDER_STATUS_META.unpaid.labelAr },
              { key: 'verifying', label: ORDER_STATUS_META.verifying.labelAr },
              { key: 'processing', label: ORDER_STATUS_META.processing.labelAr },
              { key: 'shipped', label: ORDER_STATUS_META.shipped.labelAr },
              { key: 'outForDelivery', label: ORDER_STATUS_META.outForDelivery.labelAr },
              { key: 'delivered', label: ORDER_STATUS_META.delivered.labelAr },
              { key: 'cancelled', label: ORDER_STATUS_META.cancelled.labelAr },
            ] as const
          ).map((st) => (
            <button
              key={st.key}
              type="button"
              onClick={() => setFilter(st.key)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filter === st.key
                  ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                  : 'border border-gray-200 bg-[#FAF7FF] text-[#1B1F1D] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center space-y-2 shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
          <p className="text-xs font-bold text-[#6B7671] dark:text-[#A79CC8]">
            لا توجد طلبات مطابقة للبحث أو الفلترة الحالية
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setFilter('all');
            }}
            className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white dark:bg-[#5B2EFF]"
          >
            إعادة ضبط البحث والفلتر
          </button>
        </div>
      ) : null}

      <div className="space-y-3">
        {visible.map((o) => {
          const meta = ORDER_STATUS_META[o.status];
          const cancelable = canCustomerCancelOrder(o);
          return (
            <div
              key={o.id}
              className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(o.id)}
                    className="text-sm font-black text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                  >
                    {o.orderNo}
                  </button>
                  {o.shippingDetails?.method === 'governorate_office' && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-bold text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                      <Building2 className="h-3 w-3" />
                      مكتب نقل · {o.shippingDetails.governorate || o.address.city}
                    </span>
                  )}
                  {o.shippingDetails?.method === 'customer_driver' && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-bold text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                      <UserCheck className="h-3 w-3" />
                      سائق العميل · {o.shippingDetails.driverName || 'خاص'}
                    </span>
                  )}
                  {o.paymentPlan === 'half_deferred' && (
                    <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      آجل 50% · متبقي {formatMoney(o.remainingLocal, o.currency)}
                    </span>
                  )}
                  {cancelable && (
                    <span className="rounded-lg bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-[#7C3AED] dark:bg-[#211746] dark:text-[#C4B5FD]">
                      مهلة إلغاء 24س ({formatRemainingHoursAr(remainingCancelWindowMs(o))})
                    </span>
                  )}
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                  {meta.labelAr}
                </span>
              </div>

              <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
                {formatDateAr(o.createdAt)} · {o.address.receiverName} ({o.address.city}) ·{' '}
                {formatMoney(o.totalLocal, o.currency)} · {o.items.length} منتجات
              </div>

              {o.status === 'cancelled' && o.cancelReason && (
                <div className="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  سبب الإلغاء ({o.cancelledBy || 'العميل'}): {o.cancelReason}
                </div>
              )}

              {o.commission && o.commission.approved && (
                <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  🎁 عمولة المندوب: {formatMoney(o.commission.totalLocal, o.currency)} (تُسدد بعد خصم قيمة المنتجات)
                </div>
              )}

              {o.expediteRequestedAt && (
                <div className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  ⚡ طلب العميل تسريع الشحن
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenDetail(o.id)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#7C3AED] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  دخول للطلب الكامل
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOrderId(o.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#5B21B6] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                >
                  معاينة سريعة (واتساب / PDF)
                </button>

                {isManager && (
                  <button
                    type="button"
                    onClick={() => openEditModal(o)}
                    className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    تعديل الأخطاء
                  </button>
                )}
                {isPrimaryManager && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteOrderReason('');
                      setDeletingOrder(o);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-600 dark:border-red-700/60 dark:bg-red-950/40 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف
                  </button>
                )}

                {meta.nextStatuses.map((next) => (
                  <button
                    key={next}
                    type="button"
                    onClick={() =>
                      onAdvance({
                        orderId: o.id,
                        to: next,
                        note: `تغيير الحالة إلى ${ORDER_STATUS_META[next].labelAr}`,
                      })
                    }
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                      next === 'cancelled'
                        ? 'border border-red-300 text-red-600 dark:border-red-700/60 dark:text-red-400'
                        : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]'
                    }`}
                  >
                    نقل إلى: {ORDER_STATUS_META[next].labelAr}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onToggleLock(o.id)}
                  className="rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-bold text-[#374151] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#D5CEEC]"
                >
                  {o.editingLocked ? 'فتح التعديل' : 'قفل التعديل'}
                </button>
                {!o.approvedAt && (
                  <button
                    type="button"
                    onClick={() => onApproveEdits(o.id)}
                    className="rounded-xl border border-emerald-500 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:border-emerald-500/60 dark:text-emerald-300"
                  >
                    اعتماد الطلب
                  </button>
                )}
                {(o.cartShareUrl || o.items.length > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      onCopyCartLink(o.cartShareUrl || buildFullCartShareUrl(o.items))
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    نسخ رابط السلة
                  </button>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={courierDrafts[o.id] ?? o.courierName}
                  onChange={(e) =>
                    setCourierDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))
                  }
                  placeholder="تعيين اسم/رقم المندوب..."
                  className="flex-1 rounded-xl border border-[#DCE3E0] px-3 py-1.5 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
                />
                <button
                  type="button"
                  onClick={() =>
                    onAdvance({
                      orderId: o.id,
                      to: o.status,
                      note: 'تعيين مندوب',
                      courierName: courierDrafts[o.id] ?? o.courierName,
                    })
                  }
                  className="rounded-xl bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#7C3AED] border border-[#E9D5FF] dark:bg-[#1B1536] dark:text-[#C4B5FD] dark:border-[#342370]"
                >
                  حفظ المندوب
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Staff / Manager Order Preview + WhatsApp + PDF-to-WhatsApp Modal (Widened 2-Col) */}
      {previewOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5 dark:bg-black/80"
          onClick={() => setPreviewOrderId(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl bg-t-card p-4 sm:p-6 shadow-2xl space-y-4 border border-t-subtle"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Purple Gradient Order Header Banner */}
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-l from-[#7C3AED] to-[#9333EA] dark:from-[#4C1D95] dark:to-[#5B2EFF] p-3.5 text-white shadow-sm">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogo className="h-11 w-11 shrink-0 bg-white p-1" roundedClass="rounded-xl" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-black">
                    طلب {previewOrder.orderNo}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-white/85">
                    {previewOrder.address.receiverName} · {previewOrder.address.city} · {formatDateAr(previewOrder.createdAt)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-black text-[#5B21B6] dark:bg-t-card dark:text-t-brand-ink">
                  {ORDER_STATUS_META[previewOrder.status].labelAr}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewOrderId(null)}
                  className="rounded-xl p-1 text-white/80 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Responsive 2-Column Wide Staff Workspace */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Right Column (5 cols): Customer, Transfer Proof Slip, Actions */}
              <div className="space-y-3 lg:col-span-5">
                <div className="rounded-2xl border border-t-subtle bg-t-surface/60 p-3.5 text-xs space-y-2">
                  <div className="text-xs font-extrabold text-t-brand-ink">
                    بيانات العميل والعنوان
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-t-muted">العميل</span>
                    <span className="font-bold text-t-ink">{previewOrder.address.receiverName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-t-muted">الهاتف</span>
                    <span dir="ltr" className="font-bold text-t-ink">{previewOrder.address.phone}</span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-t-muted shrink-0">العنوان</span>
                    <span className="text-left font-bold text-t-ink">
                      {previewOrder.address.city}، {previewOrder.address.district}، {previewOrder.address.line}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-t-subtle pt-1.5">
                    <span className="text-t-muted">التتبع · المندوب</span>
                    <span className="font-semibold text-t-ink">
                      {previewOrder.trackingNo || 'لم يصدر'} · {previewOrder.courierName || 'غير معين'}
                    </span>
                  </div>
                </div>

                {/* Transfer Slip Proof Preview with Click-to-Zoom */}
                {(() => {
                  const slipUrl =
                    previewOrder.payment?.proofUrl ||
                    previewOrder.receipts.find((r) => Boolean(r.proofUrl))?.proofUrl ||
                    '';
                  if (!slipUrl) {
                    return (
                      <div className="rounded-2xl border border-dashed border-t-subtle bg-t-surface/40 p-3 text-center text-[11px] text-t-muted">
                        لا توجد صورة حوالة مرفقة لهذا الطلب حتى الآن
                      </div>
                    );
                  }
                  return (
                    <div className="rounded-2xl border border-t-subtle bg-t-surface/60 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-extrabold text-t-brand-ink">
                        <span>صورة إيصال الحوالة</span>
                        <button
                          type="button"
                          onClick={() => setZoomedProofUrl(slipUrl)}
                          className="inline-flex items-center gap-1 rounded-lg bg-t-card px-2 py-1 text-[11px] font-bold text-t-brand-accent hover:underline"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                          تكبير الحوالة
                        </button>
                      </div>
                      {previewOrder.payment && (
                        <div className="text-[11px] text-t-muted">
                          المرسل: {previewOrder.payment.senderName} · مرجع: {previewOrder.payment.refNo}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setZoomedProofUrl(slipUrl)}
                        className="group relative block w-full overflow-hidden rounded-xl border border-t-subtle bg-white"
                      >
                        <img
                          src={slipUrl}
                          alt="صورة إيصال الحوالة"
                          className="max-h-56 w-full object-contain transition group-hover:scale-[1.02]"
                        />
                      </button>
                    </div>
                  );
                })()}

                {/* Outlined Action Buttons */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`https://wa.me/967${previewOrder.address.phone.replace(/^0+/, '')}?text=${encodeURIComponent(
                        buildWhatsAppOrderMessage(previewOrder),
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-t-brand bg-t-card px-3 py-2.5 text-xs font-extrabold text-t-brand-ink transition hover:bg-t-surface"
                    >
                      <Share2 className="h-4 w-4" />
                      مشاركة واتساب
                    </a>
                    <button
                      type="button"
                      disabled={sharingPdf}
                      onClick={() => handleSharePdfWhatsApp(previewOrder)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-t-brand bg-t-card px-3 py-2.5 text-xs font-extrabold text-t-brand-ink transition hover:bg-t-surface disabled:opacity-60"
                    >
                      <FileText className="h-4 w-4" />
                      {sharingPdf ? 'جاري التجهيز...' : 'PDF واتساب'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const id = previewOrder.id;
                      setPreviewOrderId(null);
                      onOpenDetail(id);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-t-brand bg-t-surface px-3 py-2.5 text-xs font-extrabold text-t-brand-ink transition hover:bg-t-surface-muted"
                  >
                    <Eye className="h-4 w-4" />
                    عرض تفاصيل الطلب الكاملة / الاسترداد
                  </button>
                </div>
              </div>

              {/* Left Column (7 cols): Items, Financials, Receipts, Timeline */}
              <div className="space-y-4 lg:col-span-7">
                {/* Financials */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#FAF7FF] p-3 text-center text-xs dark:bg-[#1B1536]">
                  <div>
                    <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">الإجمالي</div>
                    <div className="font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                      {formatMoney(previewOrder.totalLocal, previewOrder.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">المدفوع</div>
                    <div className="font-black text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatMoney(previewOrder.paidTotalLocal, previewOrder.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">المتبقي</div>
                    <div className="font-black text-amber-700 tabular-nums dark:text-amber-300">
                      {formatMoney(previewOrder.remainingLocal, previewOrder.currency)}
                    </div>
                  </div>
                </div>

                {/* Items */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    القطع المطلوبة ({previewOrder.items.length})
                  </div>
                  <div className="max-h-64 space-y-2 overflow-y-auto pr-0.5">
                    {previewOrder.items.map((item, idx) => (
                      <div
                        key={`${item.goodsId}_${idx}`}
                        className="flex items-center gap-3 rounded-xl border border-gray-100 p-2.5 text-xs dark:border-[#2D2354] dark:bg-[#1B1536]/50"
                      >
                        {item.imageUrl ? (
                          <img
                            src={sheinProxyImageUrl(item.imageUrl)}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#211746]">
                            <Package className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                            #{item.goodsId} · {item.color || 'قياسي'} · {item.size || 'قياسي'} · الكمية: {item.qty}
                          </div>
                        </div>
                        <div className="text-left font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                          {item.unitPriceSar.toFixed(2)} SAR
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Receipts with Manager mistake deletion */}
                {previewOrder.receipts.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      سجل الإيصالات ({previewOrder.receipts.length})
                    </div>
                    {previewOrder.receipts.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 p-2.5 text-xs dark:border-[#2D2354] dark:bg-[#1B1536]/50"
                      >
                        <div>
                          <span className="font-black dark:text-[#F5F3FF]">{r.receiptNo}</span> ·{' '}
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {formatMoney(r.amountLocal, previewOrder.currency)}
                          </span>{' '}
                          · <span className="text-[#6B7671] dark:text-[#A79CC8]">{r.status}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {r.proofUrl && (
                            <button
                              type="button"
                              onClick={() => setZoomedProofUrl(r.proofUrl)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#FAF7FF] px-2 py-1 text-[11px] font-bold text-[#7C3AED] dark:bg-[#211746] dark:text-[#C4B5FD]"
                            >
                              <ZoomIn className="h-3 w-3" />
                              السند
                            </button>
                          )}
                          {isPrimaryManager && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteReceiptReason('');
                                setDeletingReceiptTarget({
                                  orderId: previewOrder.id,
                                  receiptId: r.id,
                                  receiptNo: r.receiptNo,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 dark:border-red-700/60 dark:text-red-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3 w-3" />
                              حذف إيصال خاطئ
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Documented Timeline + Photo Gallery & Technical Specs */}
                <OrderTimelineGallery order={previewOrder} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Zoom Modal for Transfer Proof */}
      {zoomedProofUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setZoomedProofUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-3xl bg-t-card p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-black text-t-ink">معاينة صورة الحوالة بدقة كاملة</span>
              <button
                type="button"
                onClick={() => setZoomedProofUrl(null)}
                className="rounded-xl bg-t-surface p-1.5 text-t-muted hover:text-t-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedProofUrl}
              alt="تكبير صورة الحوالة"
              className="max-h-[78vh] w-full rounded-2xl bg-white object-contain"
            />
          </div>
        </div>
      )}

      {/* Manager Mistake Correction Modal */}
      {editingOrder && isManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 dark:bg-black/80"
          onClick={() => setEditingOrder(null)}
        >
          <form
            onSubmit={handleSaveManagerEdit}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                تصحيح بيانات الطلب (صلاحية المدير): {editingOrder.orderNo}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#1B1536]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">الحالة</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                >
                  {(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {ORDER_STATUS_META[st].labelAr}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">
                  إجمالي المدفوع ({CURRENCY_META[editingOrder.currency].shortAr})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={editPaidTotalLocal}
                  onChange={(e) => setEditPaidTotalLocal(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">رقم التتبع</label>
                <input
                  type="text"
                  value={editTrackingNo}
                  onChange={(e) => setEditTrackingNo(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">المندوب</label>
                <input
                  type="text"
                  value={editCourierName}
                  onChange={(e) => setEditCourierName(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">اسم المستلم</label>
                <input
                  type="text"
                  value={editReceiverName}
                  onChange={(e) => setEditReceiverName(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">هاتف المستلم</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">المدينة</label>
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">الحي</label>
                <input
                  type="text"
                  value={editDistrict}
                  onChange={(e) => setEditDistrict(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">العنوان التفصيلي</label>
              <input
                type="text"
                value={editLine}
                onChange={(e) => setEditLine(e.target.value)}
                className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>

            {editingOrder.payment && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">
                    اسم المرسل (الحوالة)
                  </label>
                  <input
                    type="text"
                    value={editSenderName}
                    onChange={(e) => setEditSenderName(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">
                    رقم الحوالة
                  </label>
                  <input
                    type="text"
                    value={editRefNo}
                    onChange={(e) => setEditRefNo(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-bold dark:text-[#D5CEEC]">
                سبب / ملاحظة التعديل (يُسجل في السجل)
              </label>
              <input
                type="text"
                value={editAuditNote}
                onChange={(e) => setEditAuditNote(e.target.value)}
                required
                className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold dark:border-[#342370] dark:text-[#D5CEEC]"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[#7C3AED] py-2.5 text-xs font-extrabold text-white dark:bg-[#5B2EFF]"
              >
                حفظ التعديلات
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manager Delete Order Confirm Modal */}
      {deletingOrder && isManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 dark:bg-black/80"
          onClick={() => setDeletingOrder(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-black text-red-600 dark:text-red-400">
              حذف الطلب {deletingOrder.orderNo} نهائياً؟
            </h3>
            <p className="text-xs leading-relaxed text-[#6B7671] dark:text-[#A79CC8]">
              سيُحذف هذا الطلب ويُنقل لأرشيف المحذوفات القابل للاستعادة لدى المدير الرئيسي مع توثيق السبب في سجل التدقيق.
            </p>
            <input
              type="text"
              value={deleteOrderReason}
              onChange={(e) => setDeleteOrderReason(e.target.value)}
              placeholder="سبب الحذف (مطلوب) — مثال: طلب مكرر أو خاطئ"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-red-500 focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingOrder(null)}
                className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold dark:border-[#342370] dark:text-[#D5CEEC]"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={!deleteOrderReason.trim()}
                onClick={() => {
                  onManagerDelete(deletingOrder.id, deleteOrderReason.trim());
                  setDeletingOrder(null);
                  setDeleteOrderReason('');
                }}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
              >
                نعم، حذف الطلب
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Delete Receipt Confirm Modal */}
      {deletingReceiptTarget && isManager && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 dark:bg-black/80"
          onClick={() => setDeletingReceiptTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-black text-red-600 dark:text-red-400">
              حذف الإيصال {deletingReceiptTarget.receiptNo}؟
            </h3>
            <p className="text-xs leading-relaxed text-[#6B7671] dark:text-[#A79CC8]">
              سيُعاد احتساب المدفوع والمتبقي تلقائياً ويُحفظ الإيصال في أرشيف المحذوفات. أدخل سبب الحذف:
            </p>
            <input
              type="text"
              value={deleteReceiptReason}
              onChange={(e) => setDeleteReceiptReason(e.target.value)}
              placeholder="سبب حذف الإيصال (مطلوب)"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-red-500 focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingReceiptTarget(null)}
                className="flex-1 rounded-xl border border-gray-200 py-2.5 text-xs font-bold dark:border-[#342370] dark:text-[#D5CEEC]"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={!deleteReceiptReason.trim()}
                onClick={() => {
                  onManagerDeleteReceipt(
                    deletingReceiptTarget.orderId,
                    deletingReceiptTarget.receiptId,
                    deleteReceiptReason.trim(),
                  );
                  setDeletingReceiptTarget(null);
                  setDeleteReceiptReason('');
                }}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        open={orderScannerOpen}
        onClose={() => setOrderScannerOpen(false)}
        title="مسح باركود الطلب أو الشحنة"
        subtitle="وجّه الكاميرا نحو باركود البوليصة أو رمز القطعة للبحث الفوري في الطلبات"
        onDetected={({ code }) => {
          setSearchQuery(code);
          setOrderScannerOpen(false);
          showToast(`تم مسح الرمز: ${code} ✓`, 'success');
        }}
      />
    </div>
  );
};

const AdminPaymentsView: React.FC<{
  orders: Order[];
  onConfirm: (orderId: string, approve: boolean, note?: string) => void;
  onOpenDetail: (orderId: string) => void;
}> = ({ orders, onConfirm, onOpenDetail }) => {
  const pending = useMemo(
    () => orders.filter((o) => o.status === 'verifying' && o.payment),
    [orders],
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [verifications, setVerifications] = useState<
    Record<string, TransferVerificationResult>
  >({});

  if (pending.length === 0) {
    return (
      <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
        لا توجد حوالات بانتظار المراجعة
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {pending.map((o) => (
        <div key={o.id} className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenDetail(o.id)}
                className="text-sm font-black text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
              >
                {o.orderNo}
              </button>
              <span
                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  o.paymentPlan === 'half_deferred'
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#C4B5FD]'
                }`}
              >
                {o.paymentPlan === 'half_deferred'
                  ? 'طلب آجل — دفعة أولى 50%'
                  : 'دفع كامل 100%'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                المطلوب الآن: {formatMoney(o.upfrontDueLocal, o.currency)}
              </span>
              <button
                type="button"
                onClick={() => onOpenDetail(o.id)}
                className="rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-extrabold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
              >
                دخول للطلب الكامل
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-xs text-[#374151] dark:text-[#D5CEEC]">
            <div>اسم المرسل: {o.payment?.senderName}</div>
            <div>رقم العملية: {o.payment?.refNo}</div>
            <div>الحساب المستلم: {o.payment?.accountNumber}</div>
            <div>المبلغ المُدخل: {formatMoney(o.payment?.amount ?? 0, o.currency)}</div>
          </div>

          {o.payment?.note && (
            <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">ملاحظة العميل: {o.payment.note}</div>
          )}

          {o.payment?.proofUrl && (
            <TransferVerificationBox
              compact
              proofUrl={o.payment.proofUrl}
              expectedAmount={o.payment.amount}
              expectedRefNo={o.payment.refNo}
              expectedSenderName={o.payment.senderName}
              currency={o.currency}
              verification={verifications[o.id] ?? o.payment.verification}
              onVerified={(res) => setVerifications((p) => ({ ...p, [o.id]: res }))}
            />
          )}

          <input
            type="text"
            value={notes[o.id] ?? ''}
            onChange={(e) => setNotes((p) => ({ ...p, [o.id]: e.target.value }))}
            placeholder="ملاحظة المحاسب / سبب الرفض (اختياري)"
            className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onConfirm(o.id, true, notes[o.id])}
              className="flex-1 rounded-xl bg-[#7C3AED] py-2.5 text-xs font-bold text-white dark:bg-[#5B2EFF]"
            >
              تأكيد الحوالة وإصدار الإيصال
            </button>
            <button
              type="button"
              onClick={() => onConfirm(o.id, false, notes[o.id])}
              className="flex-1 rounded-xl border border-red-400 py-2.5 text-xs font-bold text-red-600 dark:border-red-700/60 dark:text-red-400"
            >
              رفض
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

/** تبويب «إيصال» المزدوج: إصدار إيصال مباشر من الإدارة + مراجعة إيصالات العملاء مع معاينة ومطابقة الصورة */
const AdminReceiptsView: React.FC<{
  orders: Order[];
  supportWhatsApp: string;
  onIssueReceipt: ReturnType<typeof useSeloo>['issueAdminReceipt'];
  onReviewReceipt: ReturnType<typeof useSeloo>['reviewCustomerReceipt'];
  showToast: ReturnType<typeof useSeloo>['showToast'];
}> = ({ orders, onIssueReceipt, onReviewReceipt, showToast }) => {
  const payableOrders = useMemo(
    () => orders.filter((o) => o.remainingLocal > 0 && o.status !== 'cancelled'),
    [orders],
  );

  const pendingCustomerReceipts = useMemo(
    () =>
      orders.flatMap((o) =>
        o.receipts
          .filter((r) => r.status === 'pending')
          .map((r) => ({ order: o, receipt: r })),
      ),
    [orders],
  );

  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    payableOrders[0]?.id ?? '',
  );
  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || payableOrders[0] || null,
    [orders, payableOrders, selectedOrderId],
  );

  const [amountInput, setAmountInput] = useState<string>(() =>
    selectedOrder ? String(Math.round(selectedOrder.remainingLocal)) : '',
  );
  const [refNoInput, setRefNoInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [verification, setVerification] = useState<TransferVerificationResult | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [localVerifications, setLocalVerifications] = useState<
    Record<string, TransferVerificationResult>
  >({});

  const handleOrderChange = (orderId: string) => {
    setSelectedOrderId(orderId);
    const ord = orders.find((o) => o.id === orderId);
    setAmountInput(ord ? String(Math.round(ord.remainingLocal)) : '');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofUrl(reader.result);
        setVerification(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) {
      showToast('اختر رقم الطلب أولاً', 'error');
      return;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('أدخل مبلغاً صحيحاً', 'error');
      return;
    }
    if (!proofUrl) {
      showToast('أرفق صورة إشعار الإيداع أو الحوالة أولاً للمعاينة والمطابقة', 'error');
      return;
    }
    const created = onIssueReceipt({
      orderId: selectedOrder.id,
      amountLocal: amt,
      refNo: refNoInput,
      senderName: selectedOrder.address.receiverName,
      note: noteInput,
      proofUrl,
      verification,
    });
    if (created) {
      setRefNoInput('');
      setNoteInput('');
      setProofUrl('');
      setVerification(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Pending Customer Receipts (Dual-Mode Review) */}
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            إيصالات العملاء بانتظار المعاينة والمطابقة ({pendingCustomerReceipts.length})
          </h3>
        </div>

        {pendingCustomerReceipts.length === 0 ? (
          <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
            لا توجد إيصالات مرفوعة من العملاء بانتظار المراجعة حالياً.
          </p>
        ) : (
          <div className="space-y-3">
            {pendingCustomerReceipts.map(({ order, receipt }) => (
              <div
                key={receipt.id}
                className="rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF]/50 p-3.5 space-y-3 dark:border-[#342370] dark:bg-[#1B1536]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {receipt.receiptNo} · طلب {order.orderNo}
                  </span>
                  <span className="text-sm font-black text-[#7C3AED] dark:text-[#C4B5FD]">
                    {formatMoney(receipt.amountLocal, order.currency)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs text-[#374151] dark:text-[#D5CEEC]">
                  <div>المرسل: {receipt.senderName}</div>
                  <div>رقم العملية: {receipt.refNo}</div>
                  <div>المتبقي حالياً: {formatMoney(order.remainingLocal, order.currency)}</div>
                  <div>التاريخ: {formatDateAr(receipt.createdAt)}</div>
                </div>
                {receipt.note && (
                  <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">ملاحظة العميل: {receipt.note}</div>
                )}

                {receipt.proofUrl && (
                  <TransferVerificationBox
                    compact
                    proofUrl={receipt.proofUrl}
                    expectedAmount={receipt.amountLocal}
                    expectedRefNo={receipt.refNo}
                    expectedSenderName={receipt.senderName}
                    currency={order.currency}
                    verification={localVerifications[receipt.id] ?? receipt.verification}
                    onVerified={(res) =>
                      setLocalVerifications((p) => ({ ...p, [receipt.id]: res }))
                    }
                  />
                )}

                <input
                  type="text"
                  value={reviewNotes[receipt.id] ?? ''}
                  onChange={(e) =>
                    setReviewNotes((p) => ({ ...p, [receipt.id]: e.target.value }))
                  }
                  placeholder="ملاحظة المحاسب أو سبب الرفض (اختياري)"
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onReviewReceipt({
                        orderId: order.id,
                        receiptId: receipt.id,
                        approve: true,
                        note: reviewNotes[receipt.id],
                      })
                    }
                    className="flex-1 rounded-xl bg-[#7C3AED] py-2.5 text-xs font-bold text-white dark:bg-[#5B2EFF]"
                  >
                    مطابق — اعتماد وخصم من المتبقي
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onReviewReceipt({
                        orderId: order.id,
                        receiptId: receipt.id,
                        approve: false,
                        note: reviewNotes[receipt.id],
                      })
                    }
                    className="flex-1 rounded-xl border border-red-400 bg-white py-2.5 text-xs font-bold text-red-600 dark:border-red-700/60 dark:bg-[#130F24] dark:text-red-400"
                  >
                    رفض الإيصال
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Issue Direct Admin Receipt */}
      <form onSubmit={handleAdminSubmit} className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          إصدار «إيصال» جديد وإرساله للعميل
        </h3>
        <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
          اختر رقم الطلب الآجل، أدخل المبلغ وأرفق صورة إشعار الإيداع أو الحوالة للمعاينة والمطابقة قبل الإرسال.
        </p>

        {payableOrders.length === 0 ? (
          <div className="rounded-xl bg-emerald-50 p-3 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            جميع الطلبات الحالية مسددة بالكامل ✓
          </div>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-xs font-bold dark:text-[#D5CEEC]">رقم الطلب *</label>
              <select
                value={selectedOrder?.id ?? ''}
                onChange={(e) => handleOrderChange(e.target.value)}
                className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2.5 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              >
                {payableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} — {o.address.receiverName} (المتبقي:{' '}
                    {formatMoney(o.remainingLocal, o.currency)})
                  </option>
                ))}
              </select>
            </div>

            {selectedOrder && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#FAF7FF] p-3 text-center text-xs dark:bg-[#1B1536]">
                <div>
                  <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">الإجمالي</div>
                  <div className="font-black dark:text-[#F5F3FF]">
                    {formatMoney(selectedOrder.totalLocal, selectedOrder.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">المدفوع</div>
                  <div className="font-black text-emerald-700 dark:text-emerald-400">
                    {formatMoney(selectedOrder.paidTotalLocal, selectedOrder.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">المتبقي</div>
                  <div className="font-black text-amber-700 dark:text-amber-300">
                    {formatMoney(selectedOrder.remainingLocal, selectedOrder.currency)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold dark:text-[#D5CEEC]">المبلغ المستلم *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold dark:text-[#D5CEEC]">رقم العملية / الإيداع</label>
                <input
                  type="text"
                  value={refNoInput}
                  onChange={(e) => setRefNoInput(e.target.value)}
                  placeholder="مثال: KR-783120"
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold dark:text-[#D5CEEC]">ملاحظة</label>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="مثال: استلام الدفعة المتبقية عبر الكريمي"
                className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-sm focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#7C3AED] bg-[#FAF7FF] px-4 py-3 text-xs font-bold text-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
              <ImagePlus className="h-4 w-4" />
              <span>
                {proofUrl
                  ? 'تم إرفاق صورة إشعار الإيداع / الحوالة ✓'
                  : 'إرفاق صورة إشعار الإيداع أو الحوالة (مطلوب للمطابقة) *'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {selectedOrder && (
              <TransferVerificationBox
                compact
                proofUrl={proofUrl}
                expectedAmount={amountInput}
                expectedRefNo={refNoInput}
                expectedSenderName={selectedOrder.address.receiverName}
                currency={selectedOrder.currency}
                verification={verification}
                onVerified={setVerification}
              />
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
            >
              اعتماد الإيصال وخصم المبلغ وإشعار العميل
            </button>
          </>
        )}
      </form>

      {/* 3. Recent Approved Receipts History */}
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">آخر الإيصالات المعتمدة</h3>
        {orders.flatMap((o) =>
          o.receipts
            .filter((r) => r.status === 'approved')
            .map((r) => ({ order: o, r })),
        ).length === 0 ? (
          <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">لا توجد إيصالات معتمدة بعد.</p>
        ) : (
          orders
            .flatMap((o) =>
              o.receipts
                .filter((r) => r.status === 'approved')
                .map((r) => ({ order: o, r })),
            )
            .sort((a, b) => (a.r.createdAt < b.r.createdAt ? 1 : -1))
            .slice(0, 10)
            .map(({ order, r }) => {
              const waText = `🧾 *إيصال سداد يمن سيلو (${r.receiptNo})*\nرقم الطلب: ${order.orderNo}\nالمبلغ المستلم: ${formatMoney(r.amountLocal, order.currency)}\n${r.note ? `ملاحظة: ${r.note}\n` : ''}${r.remainingAfterLocal === 0 ? '✅ تم سداد كامل المبلغ المستحق للطلب.' : `⚠️ تنبيه: المتبقي عليك ${formatMoney(r.remainingAfterLocal, order.currency)}`}`;
              return (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 p-3 text-xs dark:border-[#2D2354] dark:bg-[#1B1536]/60"
                >
                  <div>
                    <div className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {r.receiptNo} · {order.orderNo} ·{' '}
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {formatMoney(r.amountLocal, order.currency)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                      {r.remainingAfterLocal === 0
                        ? 'تم سداد كامل المبلغ ✓'
                        : `المتبقي على العميل: ${formatMoney(r.remainingAfterLocal, order.currency)}`}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ReceiptPdfActions order={order} receipt={r} compact />
                    <a
                      href={`https://wa.me/967${order.address.phone.replace(/^0+/, '')}?text=${encodeURIComponent(waText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${T.whatsappBtn}`}
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      واتساب
                    </a>
                  </div>
                </div>
              );
            })
        )}
      </div>
    </div>
  );
};

const AdminShippingView: React.FC<{
  orders: Order[];
  settings: ReturnType<typeof useSeloo>['settings'];
  isManager: boolean;
  isOnline: boolean;
  staffName: string;
  ksaCarriers: KsaCarrier[];
  ksaTrips: KsaShippingTrip[];
  onOpenDetail: (orderId: string) => void;
  onAdvance: (p: {
    orderId: string;
    to: OrderStatus;
    trackingNo?: string;
    courierName?: string;
    proofUrl?: string;
  }) => void;
  onUpdateShippingMilestone: ReturnType<typeof useSeloo>['updateOrderShippingMilestone'];
  onRequestReplacement: ReturnType<typeof useSeloo>['requestOrderReplacement'];
  onResolveReplacement: ReturnType<typeof useSeloo>['resolveCustomerReplacement'];
  onSaveShippingWaybill: ReturnType<typeof useSeloo>['saveShippingWaybill'];
  onStartCourierCustody: ReturnType<typeof useSeloo>['startCourierCustody'];
  onCompleteDelivery: ReturnType<typeof useSeloo>['completeDeliveryWithProof'];
  onSettleCourierDeliveries: ReturnType<typeof useSeloo>['settleCourierDeliveries'];
  onUpdateTransportAgreement: ReturnType<typeof useSeloo>['updateOrderTransportAgreement'];
  onSaveKsaCarrier: ReturnType<typeof useSeloo>['saveKsaCarrier'];
  onDeleteKsaCarrier: ReturnType<typeof useSeloo>['deleteKsaCarrier'];
  onCreateOrDispatchKsaTrip: ReturnType<typeof useSeloo>['createOrDispatchKsaTrip'];
  onMarkKsaTripHqReceived: ReturnType<typeof useSeloo>['markKsaTripHqReceived'];
  showToast: ReturnType<typeof useSeloo>['showToast'];
}> = ({
  orders,
  settings,
  isManager,
  isOnline,
  staffName,
  ksaCarriers,
  ksaTrips,
  onOpenDetail,
  onAdvance,
  onUpdateShippingMilestone,
  onRequestReplacement,
  onResolveReplacement,
  onSaveShippingWaybill,
  onStartCourierCustody,
  onCompleteDelivery,
  onSettleCourierDeliveries,
  onUpdateTransportAgreement,
  onSaveKsaCarrier,
  onDeleteKsaCarrier,
  onCreateOrDispatchKsaTrip,
  onMarkKsaTripHqReceived,
  showToast,
}) => {
  const [filterMode, setFilterMode] = useState<
    'all' | 'prep' | 'ksa_trips' | 'outForDelivery' | 'delivered' | 'coupon_sort' | 'treasury'
  >('all');
  const [shipSearchQuery, setShipSearchQuery] = useState('');
  const [shipScannerOpen, setShipScannerOpen] = useState(false);
  const [scanHistory, setScanHistory] = useState<Array<{ code: string; orderNo?: string; at: string }>>([]);
  const [couponSortBatches, setCouponSortBatches] = useState<ConfirmedPurchasingBatch[]>(() => {
    try {
      const raw = window.localStorage.getItem('seloo_purchasing_confirmed_batches_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as ConfirmedPurchasingBatch[];
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [selectedSortBatchId, setSelectedSortBatchId] = useState<string>('');
  const [highlightedSortItemKey, setHighlightedSortItemKey] = useState<string>('');
  const [offlineSortQueue, setOfflineSortQueue] = useState<OfflineSortQueueAction[]>(() =>
    loadOfflineSortQueue(),
  );

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const raw = window.localStorage.getItem('seloo_purchasing_confirmed_batches_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as ConfirmedPurchasingBatch[];
          if (Array.isArray(parsed)) setCouponSortBatches(parsed);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener('seloo:purchasing-batches-updated', syncFromStorage);
    return () => window.removeEventListener('seloo:purchasing-batches-updated', syncFromStorage);
  }, []);

  const persistCouponSortBatches = (next: ConfirmedPurchasingBatch[]) => {
    setCouponSortBatches(next);
    try {
      window.localStorage.setItem('seloo_purchasing_confirmed_batches_v1', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('seloo:purchasing-batches-updated'));
    } catch {
      // ignore
    }
  };

  const flushOfflineSortQueueNow = () => {
    if (offlineSortQueue.length === 0) return;
    clearOfflineSortQueue();
    setOfflineSortQueue([]);
    showToast(`تمت مزامنة ${offlineSortQueue.length} عملية فرز مع السحابة ✓`, 'success');
  };

  useEffect(() => {
    if (isOnline && offlineSortQueue.length > 0) {
      flushOfflineSortQueueNow();
    }
  }, [isOnline]);

  const updateCouponBatchItemSortStatus = (
    batchId: string,
    itemKey: string,
    status: CouponItemSortStatus,
    scanMethod: 'camera' | 'manual' = 'manual',
  ) => {
    const now = new Date().toISOString();
    const next = couponSortBatches.map((b) => {
      if (b.id !== batchId) return b;
      const items = (b.items || []).map((it) =>
        it.itemKey === itemKey
          ? {
              ...it,
              sortStatus: status,
              sortedAt: status === 'sorted' ? now : it.sortedAt,
              sortedByName: staffName,
              scanMethod,
            }
          : it,
      );
      return { ...b, items };
    });
    persistCouponSortBatches(next);
    if (!isOnline) {
      const updatedQueue = enqueueOfflineSortAction({
        id: `offsort_${Date.now().toString(36)}`,
        batchId,
        itemKey,
        status,
        scanMethod,
        staffName,
        queuedAt: now,
      });
      setOfflineSortQueue(updatedQueue);
      showToast('تم حفظ الفرز أوفلاين وسيتم المزامنة تلقائياً فور عودة الإنترنت ✓', 'info');
    }
  };

  const markAllCouponBatchSorted = (batchId: string) => {
    const now = new Date().toISOString();
    const next = couponSortBatches.map((b) =>
      b.id !== batchId
        ? b
        : {
            ...b,
            items: (b.items || []).map((it) => ({
              ...it,
              sortStatus: 'sorted' as const,
              sortedAt: now,
              sortedByName: staffName,
              scanMethod: 'manual' as const,
            })),
          },
    );
    persistCouponSortBatches(next);
    showToast('تم تأكيد فرز جميع قطع هذا الكوبون ✓', 'success');
  };

  const shippingQueue = useMemo(
    () => {
      const q = shipSearchQuery.trim().toLowerCase();
      return orders.filter((o) => {
        if (filterMode === 'prep') {
          if (o.status !== 'processing' && o.status !== 'shipped') return false;
        } else if (filterMode === 'outForDelivery') {
          if (o.status !== 'outForDelivery') return false;
        } else if (filterMode === 'delivered') {
          if (o.status !== 'delivered') return false;
        } else {
          if (
            o.status !== 'processing' &&
            o.status !== 'shipped' &&
            o.status !== 'outForDelivery' &&
            o.status !== 'delivered'
          ) {
            return false;
          }
        }
        if (q) {
          const hit =
            o.orderNo.toLowerCase().includes(q) ||
            getOrderShortCode(o.orderNo).toLowerCase().includes(q) ||
            (o.trackingNo || '').toLowerCase().includes(q) ||
            (o.shippingWaybill?.waybillNo || '').toLowerCase().includes(q) ||
            (o.address.receiverName || '').toLowerCase().includes(q) ||
            (o.address.phone || '').toLowerCase().includes(q) ||
            o.items.some((it) => String(it.goodsId || '').toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      });
    },
    [orders, filterMode, shipSearchQuery],
  );

  const [trackingMap, setTrackingMap] = useState<Record<string, string>>({});
  const [courierMap, setCourierMap] = useState<Record<string, string>>({});
  const [milestoneMap, setMilestoneMap] = useState<Record<string, ShippingMilestone>>({});
  const [trackingUrlMap, setTrackingUrlMap] = useState<Record<string, string>>({});
  const [trackingImgMap, setTrackingImgMap] = useState<Record<string, string>>({});
  const [milestoneNoteMap, setMilestoneNoteMap] = useState<Record<string, string>>({});
  const [repOpenId, setRepOpenId] = useState<string | null>(null);
  const [repDrafts, setRepDrafts] = useState<
    Record<string, { targetGoodsId: string; outOfStockNote: string }>
  >({});
  const [repResolveNoteMap, setRepResolveNoteMap] = useState<Record<string, string>>({});
  const [expandedWaybillId, setExpandedWaybillId] = useState<string | null>(null);
  const [expandedAgreementId, setExpandedAgreementId] = useState<string | null>(null);
  const [agreementDrafts, setAgreementDrafts] = useState<
    Record<
      string,
      {
        fee: string;
        mode: TransportFeeCollection;
        gov: string;
        company: string;
      }
    >
  >({});
  const [waybillForms, setWaybillForms] = useState<
    Record<
      string,
      {
        waybillNo: string;
        senderName: string;
        receiverName: string;
        receiverPhone: string;
        governorate: string;
        addressLine: string;
        transportCompany: string;
        voucherImageUrl: string;
        notes: string;
      }
    >
  >({});
  const [deliveryProofMap, setDeliveryProofMap] = useState<Record<string, string>>({});
  const [custodyPhotoMap, setCustodyPhotoMap] = useState<Record<string, string>>({});
  const [courierPhoneMap, setCourierPhoneMap] = useState<Record<string, string>>({});
  const [dropOffTypeMap, setDropOffTypeMap] = useState<
    Record<string, 'home_door' | 'grocery_baqala' | 'amana_trust' | 'office'>
  >({});
  const [treasuryDrafts, setTreasuryDrafts] = useState<
    Record<string, { refNo: string; voucherUrl: string }>
  >({});
  const [signedNameMap, setSignedNameMap] = useState<Record<string, string>>({});
  const [deliveryNoteMap, setDeliveryNoteMap] = useState<Record<string, string>>({});
  const [courierCommissionMap, setCourierCommissionMap] = useState<Record<string, string>>({});
  const [courierCommissionRateMap, setCourierCommissionRateMap] = useState<Record<string, string>>({});
  const [busyPdfKey, setBusyPdfKey] = useState<string | null>(null);

  // KSA-to-HQ Carriers & Trip Log state
  const [showCarrierForm, setShowCarrierForm] = useState(false);
  const [carrierEditId, setCarrierEditId] = useState<string | null>(null);
  const [carrierName, setCarrierName] = useState('');
  const [carrierPhone, setCarrierPhone] = useState('');
  const [carrierUnit, setCarrierUnit] = useState<'carton' | 'kg'>('carton');
  const [carrierUnitCost, setCarrierUnitCost] = useState('25');
  const [carrierNotes, setCarrierNotes] = useState('');

  const [showTripBuilder, setShowTripBuilder] = useState(false);
  const [tripCarrierId, setTripCarrierId] = useState('');
  const [tripCarrierName, setTripCarrierName] = useState('');
  const [tripCarrierPhone, setTripCarrierPhone] = useState('');
  const [tripCostUnit, setTripCostUnit] = useState<'carton' | 'kg'>('carton');
  const [tripUnitCount, setTripUnitCount] = useState('1');
  const [tripUnitCost, setTripUnitCost] = useState('25');
  const [tripTotalOverride, setTripTotalOverride] = useState('');
  const [tripAllocMode, setTripAllocMode] = useState<'by_pieces' | 'equal'>('by_pieces');
  const [tripSelectedOrderIds, setTripSelectedOrderIds] = useState<string[]>([]);
  const [tripVoucherUrl, setTripVoucherUrl] = useState('');
  const [tripNotes, setTripNotes] = useState('');

  const eligibleKsaTripOrders = useMemo(
    () => orders.filter((o) => o.status === 'processing' || o.status === 'shipped'),
    [orders],
  );

  const computedTripTotalSar = useMemo(() => {
    const manual = Number(tripTotalOverride);
    if (tripTotalOverride.trim() !== '' && Number.isFinite(manual) && manual >= 0) {
      return roundMoney(manual, 'sar');
    }
    const units = Math.max(0, Number(tripUnitCount) || 0);
    const rate = Math.max(0, Number(tripUnitCost) || 0);
    return roundMoney(units * rate, 'sar');
  }, [tripTotalOverride, tripUnitCount, tripUnitCost]);

  const liveTripAllocation = useMemo(() => {
    const picked = eligibleKsaTripOrders.filter((o) => tripSelectedOrderIds.includes(o.id));
    return allocateKsaTripCosts({
      totalCostSar: computedTripTotalSar,
      shipments: picked.map((o) => ({
        id: o.id,
        pieces: Math.max(1, o.items.reduce((s, it) => s + (it.qty || 1), 0)),
      })),
      mode: tripAllocMode,
    });
  }, [eligibleKsaTripOrders, tripSelectedOrderIds, computedTripTotalSar, tripAllocMode]);

  const unsettledCourierGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        courierName: string;
        courierPhone: string;
        orders: Order[];
        totalRemainingLocal: number;
        totalCommissionLocal: number;
        totalNetHandoverLocal: number;
      }
    >();
    orders.forEach((o) => {
      if (o.status !== 'delivered' || !o.deliveryWaybill || o.deliveryWaybill.courierSettled) {
        return;
      }
      const cName = o.deliveryWaybill.courierName || o.courierName || 'مندوب التوصيل';
      const cur = groups.get(cName) || {
        courierName: cName,
        courierPhone: o.deliveryWaybill.courierPhone || '',
        orders: [],
        totalRemainingLocal: 0,
        totalCommissionLocal: 0,
        totalNetHandoverLocal: 0,
      };
      const gross = o.deliveryWaybill.codCollectLocal ?? o.remainingLocal ?? 0;
      const calc = computeCourierCashNet({
        collectedAmount: gross,
        commissionAmount: o.deliveryWaybill.courierCommissionAmount,
        commissionRate: o.deliveryWaybill.courierCommissionRate,
      });
      cur.orders.push(o);
      cur.totalRemainingLocal += calc.grossCollected;
      cur.totalCommissionLocal += calc.commissionAmount;
      cur.totalNetHandoverLocal +=
        o.deliveryWaybill.netHandoverAmount !== undefined
          ? o.deliveryWaybill.netHandoverAmount
          : calc.netHandoverAmount;
      if (!cur.courierPhone && o.deliveryWaybill.courierPhone) {
        cur.courierPhone = o.deliveryWaybill.courierPhone;
      }
      groups.set(cName, cur);
    });
    return Array.from(groups.values());
  }, [orders]);

  const defaultSenderName = settings.defaultShippingSenderName || 'عبدالله عبدالعالم';
  const companyPhone = settings.supportPhone || SELOO_CONFIG.supportPhone;

  const getWaybillForm = (o: Order) => {
    if (waybillForms[o.id]) return waybillForms[o.id];
    const sw = o.shippingWaybill;
    return {
      waybillNo: sw?.waybillNo || o.trackingNo || `SHP-${o.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
      senderName: sw?.senderName || defaultSenderName,
      receiverName: sw?.receiverName || o.address.receiverName,
      receiverPhone: sw?.receiverPhone || o.address.phone,
      governorate: sw?.governorate || o.address.city,
      addressLine: sw?.addressLine || `${o.address.district} — ${o.address.line}`,
      transportCompany: sw?.transportCompany || 'شركة نقل المحافظات اليمنية',
      voucherImageUrl: sw?.voucherImageUrl || '',
      notes: sw?.notes || '',
    };
  };

  const patchWaybillForm = (
    o: Order,
    patch: Partial<{
      waybillNo: string;
      senderName: string;
      receiverName: string;
      receiverPhone: string;
      governorate: string;
      addressLine: string;
      transportCompany: string;
      voucherImageUrl: string;
      notes: string;
    }>,
  ) => {
    setWaybillForms((prev) => ({
      ...prev,
      [o.id]: { ...getWaybillForm(o), ...patch },
    }));
  };

  const readFileAsDataUrl = (file: File, onLoaded: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveAndBuildWaybill = (o: Order) => {
    const f = getWaybillForm(o);
    return onSaveShippingWaybill({
      orderId: o.id,
      waybillNo: f.waybillNo,
      senderName: isManager ? f.senderName : defaultSenderName,
      receiverName: f.receiverName,
      receiverPhone: f.receiverPhone,
      governorate: f.governorate,
      addressLine: f.addressLine,
      transportCompany: f.transportCompany,
      voucherImageUrl: f.voucherImageUrl,
      notes: f.notes,
    });
  };

  const handleShippingPdfDownload = async (o: Order) => {
    setBusyPdfKey(`ship_dl_${o.id}`);
    try {
      const wb = o.shippingWaybill || handleSaveAndBuildWaybill(o);
      if (!wb) return;
      await downloadShippingWaybillPdf(o, wb, settings);
      showToast(`تم تنزيل بوليصة شحن المحافظات ${wb.waybillNo} PDF ✓`, 'success');
    } catch {
      showToast('تعذر توليد ملف بوليصة الشحن PDF', 'error');
    } finally {
      setBusyPdfKey(null);
    }
  };

  const handleShippingPdfShare = async (o: Order) => {
    setBusyPdfKey(`ship_wa_${o.id}`);
    try {
      const wb = o.shippingWaybill || handleSaveAndBuildWaybill(o);
      if (!wb) return;
      const res = await shareShippingWaybillPdfToWhatsApp({
        order: o,
        waybill: wb,
        settings,
      });
      showToast(
        res === 'shared'
          ? 'تمت مشاركة بوليصة الشحن PDF ✓'
          : 'تم تنزيل البوليصة PDF وفتح واتساب المستلم ✓',
        'success',
      );
    } catch {
      showToast('تعذر مشاركة بوليصة الشحن PDF', 'error');
    } finally {
      setBusyPdfKey(null);
    }
  };

  const handleDeliveryPdfDownload = async (o: Order) => {
    if (!o.deliveryWaybill) return;
    setBusyPdfKey(`dlv_dl_${o.id}`);
    try {
      await downloadDeliveryWaybillPdf(o, o.deliveryWaybill, settings);
      showToast(`تم تنزيل بوليصة التوصيل الموثقة ${o.deliveryWaybill.waybillNo} PDF ✓`, 'success');
    } catch {
      showToast('تعذر توليد بوليصة التوصيل PDF', 'error');
    } finally {
      setBusyPdfKey(null);
    }
  };

  const handleDeliveryPdfShare = async (o: Order) => {
    if (!o.deliveryWaybill) return;
    setBusyPdfKey(`dlv_wa_${o.id}`);
    try {
      const res = await shareDeliveryWaybillPdfToWhatsApp({
        order: o,
        delivery: o.deliveryWaybill,
        settings,
      });
      showToast(
        res === 'shared'
          ? 'تمت مشاركة بوليصة التوصيل PDF ✓'
          : 'تم تنزيل بوليصة التوصيل PDF وفتح واتساب العميل ✓',
        'success',
      );
    } catch {
      showToast('تعذر مشاركة بوليصة التوصيل PDF', 'error');
    } finally {
      setBusyPdfKey(null);
    }
  };

  const counts = useMemo(
    () => ({
      all: orders.filter(
        (o) =>
          o.status === 'processing' ||
          o.status === 'shipped' ||
          o.status === 'outForDelivery' ||
          o.status === 'delivered',
      ).length,
      prep: orders.filter((o) => o.status === 'processing' || o.status === 'shipped').length,
      outForDelivery: orders.filter((o) => o.status === 'outForDelivery').length,
      delivered: orders.filter((o) => o.status === 'delivered').length,
    }),
    [orders],
  );

  return (
    <div className="space-y-3">
      {/* Camera Barcode Scanner & Instant Parcel Sort Card */}
      <div className="rounded-2xl border border-[#7C3AED]/35 bg-white p-3.5 shadow-xs space-y-2.5 dark:border-[#342370] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                الفرز والتوصيل بمسح باركود الشحنة أو القطعة
              </div>
              <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                امسح باركود بوليصة الشحن أو قطعة SHEIN لفتح طلبها وتأكيد الفرز والتسليم فوراً
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShipScannerOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            <Camera className="h-4 w-4" />
            <span>مسح باركود بالكاميرا</span>
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-[#A78BFA]" />
          <input
            type="text"
            value={shipSearchQuery}
            onChange={(e) => setShipSearchQuery(e.target.value)}
            placeholder="أو ابحث برقم التتبع / البوليصة / الرمز المختصر (D004) / رمز القطعة..."
            className="w-full rounded-xl border border-[#DCE3E0] bg-[#FAF7FF] py-2 pr-9 pl-8 text-xs font-bold text-[#1B1F1D] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          {shipSearchQuery && (
            <button
              type="button"
              onClick={() => setShipSearchQuery('')}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#6B7671] hover:bg-gray-200 dark:text-[#A79CC8]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {scanHistory.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-bold text-[#6B7671] dark:text-[#A79CC8]">آخر المسحات:</span>
            {scanHistory.slice(0, 5).map((h, i) => (
              <button
                key={`${h.code}_${i}`}
                type="button"
                onClick={() => setShipSearchQuery(h.code)}
                className="rounded-lg border border-[#DDD6FE] bg-[#FAF7FF] px-2 py-0.5 font-extrabold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
              >
                {h.code} {h.orderNo ? `(${getOrderShortCode(h.orderNo)})` : ''}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 7-Stage Interactive Map Staff Guide */}
      <div className="rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] p-3.5 text-xs space-y-1.5 dark:border-[#342370] dark:bg-[#1B1536]">
        <div className="flex items-center gap-1.5 font-black text-[#5B21B6] dark:text-[#C4B5FD]">
          <MapPin className="h-4 w-4 shrink-0" />
          <span>آلية تحديث مسار الشحن والخريطة التفاعلية للعميل</span>
        </div>
        <p className="text-[11px] leading-relaxed text-[#4B5563] dark:text-[#D5CEEC]">
          اختيار المرحلة وتعبئة رقم التتبع أو إرفاق صورة المسار يحدّث خط السير والموقع الجغرافي تلقائياً في خريطة العميل مع إرسال إشعار فوري:
        </p>
        <div className="text-[11px] font-extrabold text-[#7C3AED] dark:text-[#C4B5FD]">
          قيد التجهيز مستودعات شي إن ← تم الشحن المطار في الصين ← مستودعات الإمارات ← جمارك السعودية ← مستودعات الرياض ← مستودعات جدة ← الشحن لليمن (مقر الشركة في تعز)
        </div>
      </div>

      {/* Filter tabs */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { key: 'all', label: `الكل (${counts.all})` },
            { key: 'coupon_sort', label: `فرز حسب الكوبون (${couponSortBatches.length})` },
            { key: 'prep', label: `التجهيز والشحن (${counts.prep})` },
            { key: 'ksa_trips', label: `🚛 رحلات KSA←اليمن (${ksaTrips.length})` },
            { key: 'outForDelivery', label: `خرج للتسليم 🚚 (${counts.outForDelivery})` },
            { key: 'delivered', label: `موثق ومسلّم ✅ (${counts.delivered})` },
            { key: 'treasury', label: `🏦 الخزينة (${unsettledCourierGroups.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterMode(tab.key)}
            className={`shrink-0 min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              filterMode === tab.key
                ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                : 'border border-gray-200 bg-white text-[#374151] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#D5CEEC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* KSA-to-HQ Shipping Trips & Carriers View */}
      {filterMode === 'ksa_trips' ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  🚛 إدارة رحلات الشحن الخارجي (السعودية ← مقر الشركة باليمن)
                </div>
                <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
                  سجّل مكاتب الشحن والسائقين، أنشئ رحلة شحن بالربط مع الشحنات وتوزيع التكلفة آلياً، ثم اعتمد الاستلام في مقر الشركة لترحيل التكلفة للمحاسبة.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCarrierForm((v) => !v);
                    setCarrierEditId(null);
                    setCarrierName('');
                    setCarrierPhone('');
                    setCarrierUnit('carton');
                    setCarrierUnitCost('25');
                    setCarrierNotes('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] px-3 py-2 text-xs font-extrabold text-[#5B21B6] hover:bg-[#EDE9FE] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                >
                  <Plus className="h-4 w-4" />
                  إضافة مكتب / سائق شحن
                </button>
                <button
                  type="button"
                  onClick={() => setShowTripBuilder((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                >
                  <Truck className="h-4 w-4" />
                  تسيير رحلة شحن جديدة
                </button>
              </div>
            </div>

            {/* Carriers/Drivers DB Quick List */}
            <div className="space-y-2 border-t border-gray-100 pt-3 dark:border-[#2D2354]">
              <div className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                قاعدة بيانات مكاتب الشحن والسائقين في السعودية ({ksaCarriers.length})
              </div>
              {ksaCarriers.length === 0 ? (
                <div className="rounded-xl bg-[#FAF7FF] p-3 text-xs text-[#6B7671] dark:bg-[#1B1536] dark:text-[#A79CC8]">
                  لم يتم تسجيل أي مكتب شحن أو سائق بعد — اضغط «إضافة مكتب / سائق شحن» لحفظ بياناته وتكلفته الافتراضية لكل كرتونة أو كيلو.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {ksaCarriers.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-xs dark:border-[#342370] dark:bg-[#1B1536]"
                    >
                      <div className="space-y-0.5">
                        <div className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">{c.name}</div>
                        <div className="flex items-center gap-1 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                          <Phone className="h-3 w-3" />
                          <span dir="ltr">{c.phone || 'بدون رقم'}</span>
                        </div>
                        <div className="text-[11px] font-extrabold text-[#7C3AED] dark:text-[#C4B5FD]">
                          {c.unitCostSar.toFixed(2)} ر.س / {c.costUnit === 'kg' ? 'كيلو' : 'كرتونة'}
                        </div>
                        {c.notes && (
                          <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">{c.notes}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCarrierEditId(c.id);
                            setCarrierName(c.name);
                            setCarrierPhone(c.phone);
                            setCarrierUnit(c.costUnit);
                            setCarrierUnitCost(String(c.unitCostSar));
                            setCarrierNotes(c.notes || '');
                            setShowCarrierForm(true);
                          }}
                          className="rounded-lg p-1.5 text-[#5B21B6] hover:bg-white dark:text-[#C4B5FD] dark:hover:bg-[#130F24]"
                          title="تعديل"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteKsaCarrier(c.id)}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                          title="حذف"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {showCarrierForm && (
                <div className="rounded-xl border border-[#7C3AED]/40 bg-white p-3 space-y-2.5 dark:border-[#5B2EFF]/50 dark:bg-[#1B1536]">
                  <div className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                    {carrierEditId ? 'تعديل مكتب / سائق شحن' : 'إضافة مكتب / سائق شحن جديد'}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      type="text"
                      value={carrierName}
                      onChange={(e) => setCarrierName(e.target.value)}
                      placeholder="اسم المكتب أو السائق *"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                    <input
                      type="tel"
                      dir="ltr"
                      value={carrierPhone}
                      onChange={(e) => setCarrierPhone(e.target.value)}
                      placeholder="رقم الجوال (05xxxxxxxx)"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                    <select
                      value={carrierUnit}
                      onChange={(e) => setCarrierUnit(e.target.value as 'carton' | 'kg')}
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    >
                      <option value="carton">لكل كرتونة</option>
                      <option value="kg">لكل كيلو (كجم)</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={carrierUnitCost}
                      onChange={(e) => setCarrierUnitCost(e.target.value)}
                      placeholder="التكلفة بالريال السعودي"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <input
                    type="text"
                    value={carrierNotes}
                    onChange={(e) => setCarrierNotes(e.target.value)}
                    placeholder="ملاحظات خط السير / المستودع (اختياري)"
                    className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!carrierName.trim()) {
                          showToast('أدخل اسم المكتب أو السائق', 'error');
                          return;
                        }
                        onSaveKsaCarrier({
                          id: carrierEditId || undefined,
                          name: carrierName,
                          phone: carrierPhone,
                          costUnit: carrierUnit,
                          unitCostSar: Math.max(0, Number(carrierUnitCost) || 0),
                          notes: carrierNotes,
                          active: true,
                        });
                        setShowCarrierForm(false);
                        setCarrierEditId(null);
                      }}
                      className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6]"
                    >
                      حفظ بيانات الناقل ✓
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCarrierForm(false);
                        setCarrierEditId(null);
                      }}
                      className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold text-[#6B7671] dark:border-[#342370] dark:text-[#A79CC8]"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Trip Builder */}
            {showTripBuilder && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50/40 p-4 space-y-3 dark:border-emerald-800/60 dark:bg-emerald-950/20">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-black text-emerald-800 dark:text-emerald-300">
                    📦 إنشاء وتسيير رحلة شحن خارجي (ربط الشحنات + توزيع التكلفة + سند الاستلام)
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTripBuilder(false)}
                    className="text-xs font-bold text-[#6B7671] hover:underline"
                  >
                    إغلاق
                  </button>
                </div>

                {ksaCarriers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#5B21B6] dark:text-[#C4B5FD]">
                      اختيار سريع للناقل:
                    </span>
                    {ksaCarriers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setTripCarrierId(c.id);
                          setTripCarrierName(c.name);
                          setTripCarrierPhone(c.phone);
                          setTripCostUnit(c.costUnit);
                          setTripUnitCost(String(c.unitCostSar));
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition ${
                          tripCarrierId === c.id
                            ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                            : 'border-[#DDD6FE] bg-white text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]'
                        }`}
                      >
                        {c.name} ({c.unitCostSar} ر.س)
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <input
                    type="text"
                    value={tripCarrierName}
                    onChange={(e) => setTripCarrierName(e.target.value)}
                    placeholder="اسم المكتب / السائق *"
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                  <input
                    type="tel"
                    dir="ltr"
                    value={tripCarrierPhone}
                    onChange={(e) => setTripCarrierPhone(e.target.value)}
                    placeholder="جوال المكتب/السائق"
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                  <select
                    value={tripCostUnit}
                    onChange={(e) => setTripCostUnit(e.target.value as 'carton' | 'kg')}
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  >
                    <option value="carton">عدد الكراتين</option>
                    <option value="kg">الوزن (كجم)</option>
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={tripUnitCount}
                    onChange={(e) => setTripUnitCount(e.target.value)}
                    placeholder={tripCostUnit === 'kg' ? 'عدد الكيلو' : 'عدد الكراتين'}
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={tripUnitCost}
                    onChange={(e) => setTripUnitCost(e.target.value)}
                    placeholder="سعر الوحدة (ر.س)"
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={tripTotalOverride}
                    onChange={(e) => setTripTotalOverride(e.target.value)}
                    placeholder={`إجمالي الرحلة (تلقائي: ${(Number(tripUnitCount || 0) * Number(tripUnitCost || 0)).toFixed(2)} ر.س)`}
                    className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                  />
                  <div className="flex items-center gap-1.5 rounded-xl border border-[#DCE3E0] bg-white p-1 dark:border-[#342370] dark:bg-[#130F24]">
                    <button
                      type="button"
                      onClick={() => setTripAllocMode('by_pieces')}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-extrabold transition ${
                        tripAllocMode === 'by_pieces'
                          ? 'bg-[#7C3AED] text-white'
                          : 'text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      توزيع حسب عدد القطع
                    </button>
                    <button
                      type="button"
                      onClick={() => setTripAllocMode('equal')}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-extrabold transition ${
                        tripAllocMode === 'equal'
                          ? 'bg-[#7C3AED] text-white'
                          : 'text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      توزيع بالتساوي على الطلبات
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-600 bg-white px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-700 dark:bg-[#130F24] dark:text-emerald-300">
                    <Camera className="h-4 w-4" />
                    <span>{tripVoucherUrl ? 'تم إرفاق سند الاستلام ✓' : 'صورة سند الاستلام من المكتب/السائق'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        readFileAsDataUrl(file, (url) => setTripVoucherUrl(url));
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                {tripVoucherUrl && (
                  <img
                    src={tripVoucherUrl}
                    alt="سند استلام مكتب الشحن"
                    className="h-24 w-48 rounded-xl border border-emerald-200 object-cover"
                  />
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    <span>اختر الشحنات / الطلبات المربوطة بهذه الرحلة ({tripSelectedOrderIds.length} محددة):</span>
                    {eligibleKsaTripOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTripSelectedOrderIds(
                            tripSelectedOrderIds.length === eligibleKsaTripOrders.length
                              ? []
                              : eligibleKsaTripOrders.map((o) => o.id),
                          )
                        }
                        className="text-[11px] font-extrabold text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                      >
                        {tripSelectedOrderIds.length === eligibleKsaTripOrders.length
                          ? 'إلغاء تحديد الكل'
                          : 'تحديد جميع الشحنات الجاهزة'}
                      </button>
                    )}
                  </div>
                  {eligibleKsaTripOrders.length === 0 ? (
                    <div className="rounded-xl bg-white p-3 text-xs text-[#6B7671] dark:bg-[#130F24] dark:text-[#A79CC8]">
                      لا توجد طلبات قيد التجهيز أو الشحن حالياً لربطها بالرحلة.
                    </div>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-[#DCE3E0] bg-white p-2 dark:border-[#342370] dark:bg-[#130F24]">
                      {eligibleKsaTripOrders.map((ord) => {
                        const checked = tripSelectedOrderIds.includes(ord.id);
                        const pieces = ord.items.reduce((s, it) => s + (it.qty || 1), 0);
                        const shareSar = liveTripAllocation.costByIdSar[ord.id] ?? 0;
                        return (
                          <label
                            key={ord.id}
                            className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border p-2 text-xs transition ${
                              checked
                                ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#5B2EFF] dark:bg-[#1B1536]'
                                : 'border-gray-100 dark:border-[#2D2354]'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setTripSelectedOrderIds((prev) =>
                                    checked ? prev.filter((x) => x !== ord.id) : [...prev, ord.id],
                                  )
                                }
                                className="h-4 w-4 accent-[#7C3AED]"
                              />
                              <span className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                                {ord.orderNo}
                              </span>
                              <span className="text-[#6B7671] dark:text-[#A79CC8]">
                                {ord.address.receiverName} · {ord.address.city} ({pieces} قطعة)
                              </span>
                            </div>
                            {checked && computedTripTotalSar > 0 && (
                              <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                حصة التكلفة: {shareSar.toFixed(2)} ر.س
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {tripSelectedOrderIds.length > 0 && computedTripTotalSar > 0 && (
                  <div className="rounded-xl border border-[#DDD6FE] bg-white p-2.5 text-xs font-extrabold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                    ملخص توزيع التكلفة: الإجمالي {computedTripTotalSar.toFixed(2)} ر.س ({Math.round(computedTripTotalSar * (settings.rateNorth || 140)).toLocaleString('en-US')} ر.ي) · {liveTripAllocation.totalPieces} قطعة · متوسط {liveTripAllocation.costPerPieceSar.toFixed(2)} ر.س/قطعة
                  </div>
                )}

                <input
                  type="text"
                  value={tripNotes}
                  onChange={(e) => setTripNotes(e.target.value)}
                  placeholder="ملاحظات الرحلة أو رقم بوليصة المكتب (اختياري)"
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                />

                <button
                  type="button"
                  onClick={() => {
                    const created = onCreateOrDispatchKsaTrip({
                      carrierId: tripCarrierId || undefined,
                      carrierName: tripCarrierName,
                      carrierPhone: tripCarrierPhone,
                      costUnit: tripCostUnit,
                      unitCount: Math.max(0.1, Number(tripUnitCount) || 1),
                      unitCostSar: Math.max(0, Number(tripUnitCost) || 0),
                      totalCostSar: computedTripTotalSar,
                      sarToYerRate: settings.rateNorth || 140,
                      allocationMode: tripAllocMode,
                      orderIds: tripSelectedOrderIds,
                      receiptVoucherUrl: tripVoucherUrl || undefined,
                      notes: tripNotes || undefined,
                    });
                    if (created) {
                      setShowTripBuilder(false);
                      setTripSelectedOrderIds([]);
                      setTripVoucherUrl('');
                      setTripNotes('');
                      setTripTotalOverride('');
                    }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
                >
                  <Truck className="h-4 w-4" />
                  تسيير الرحلة وتحديث الشحنات ← في الطريق إلى اليمن 🚚
                </button>
              </div>
            )}
          </div>

          {/* Trip Log Cards */}
          {ksaTrips.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
              لا توجد رحلات شحن خارجي مسجلة حتى الآن — اضغط «تسيير رحلة شحن جديدة» لبدء ربط الشحنات من السعودية إلى مقر الشركة.
            </div>
          ) : (
            ksaTrips.map((trip) => {
              const isReceived = trip.status === 'hq_received';
              return (
                <div
                  key={trip.id}
                  className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {trip.tripNo}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                            isReceived
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {isReceived ? '✅ تم الاستلام في مقر الشركة' : '🚛 في الطريق إلى اليمن'}
                        </span>
                        <span className="rounded-full bg-[#FAF7FF] px-2.5 py-0.5 text-[11px] font-black text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                          💰 التكلفة: {trip.totalCostSar.toFixed(2)} ر.س · {trip.costPerPieceSar.toFixed(2)} ر.س/قطعة
                        </span>
                      </div>
                      <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
                        الناقل: <strong className="text-[#1B1F1D] dark:text-[#F5F3FF]">{trip.carrierName}</strong>
                        {trip.carrierPhone && (
                          <span className="mr-1 font-mono" dir="ltr">
                            ({trip.carrierPhone})
                          </span>
                        )}{' '}
                        · {trip.unitCount} {trip.costUnit === 'kg' ? 'كجم' : 'كرتونة'} × {trip.unitCostSar.toFixed(2)} ر.س ·{' '}
                        {trip.orderIds.length} طلبات ({trip.totalPieces} قطعة) · التسيير: {formatDateAr(trip.dispatchedAt)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {trip.orderIds.map((oid, idx) => {
                      const label = trip.orderLabels[idx] || oid;
                      const shareSar = trip.costByOrderSar[oid] ?? 0;
                      return (
                        <button
                          key={oid}
                          type="button"
                          onClick={() => onOpenDetail(oid)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-bold text-[#5B21B6] hover:bg-[#EDE9FE] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                        >
                          <span>{label}</span>
                          <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                            ({shareSar.toFixed(2)} ر.س)
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {trip.receiptVoucherUrl && (
                    <div className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 p-2 dark:border-[#2D2354] dark:bg-[#1B1536]">
                      <img
                        src={trip.receiptVoucherUrl}
                        alt="سند استلام مكتب الشحن"
                        className="h-16 w-24 rounded-lg object-cover"
                      />
                      <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        صورة سند الاستلام من المكتب / السائق مرفقة وموثقة بالرحلة
                        {trip.notes && <div className="mt-0.5 text-[#1B1F1D] dark:text-[#F5F3FF]">{trip.notes}</div>}
                      </div>
                    </div>
                  )}

                  {!isReceived ? (
                    <button
                      type="button"
                      onClick={() => onMarkKsaTripHqReceived(trip.id)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      تم الاستلام في مقر الشركة (تحديث الشحنات + ترحيل قيد مصروف محاسبي)
                    </button>
                  ) : (
                    <div className="rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                      ✓ استُلمت في مقر الشركة بتاريخ {trip.hqReceivedAt ? formatDateAr(trip.hqReceivedAt) : ''} بواسطة {trip.hqReceivedBy || 'الإدارة'} · رُحّل قيد مصروف محاسبي بقيمة {trip.totalCostSar.toFixed(2)} ر.س ({Math.round(trip.totalCostSar * trip.sarToYerRate).toLocaleString('en-US')} ر.ي)
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : filterMode === 'treasury' ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-2 dark:border-emerald-900/50 dark:bg-[#130F24]">
            <div className="text-sm font-black text-emerald-800 dark:text-emerald-300">
              🏦 الخزينة وحاسبة الكاش + خصم عمولة المندوب تلقائياً
            </div>
            <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
              يتم احتساب إجمالي الكاش المحصّل وخصم عمولة المناديب تلقائياً لإظهار الصافي الواجب توريده للخزينة قبل إغلاق العهدة بسند الإيصال.
            </p>
            {unsettledCourierGroups.length > 0 && (() => {
              const allGross = unsettledCourierGroups.reduce((s, g) => s + g.totalRemainingLocal, 0);
              const allComm = unsettledCourierGroups.reduce((s, g) => s + g.totalCommissionLocal, 0);
              const allNet = unsettledCourierGroups.reduce((s, g) => s + g.totalNetHandoverLocal, 0);
              return (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
                  <div className="rounded-xl bg-[#FAF7FF] p-2.5 text-xs dark:bg-[#1B1536]">
                    <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">إجمالي التحصيل الخام</div>
                    <div className="mt-0.5 text-sm font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                      {allGross.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-2.5 text-xs dark:bg-amber-950/30">
                    <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">عمولات المناديب المخصومة</div>
                    <div className="mt-0.5 text-sm font-black text-amber-700 tabular-nums dark:text-amber-300">
                      -{allComm.toLocaleString('en-US')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-emerald-50 p-2.5 text-xs dark:bg-emerald-950/30">
                    <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">صافي الكاش الواجب للخزينة</div>
                    <div className="mt-0.5 text-sm font-black text-emerald-700 tabular-nums dark:text-emerald-300">
                      {allNet.toLocaleString('en-US')}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
          {unsettledCourierGroups.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
              لا توجد عُهد مناديب معلّقة للتسوية حالياً — جميع المناديب مُصفّون ✓
            </div>
          ) : (
            unsettledCourierGroups.map((grp) => {
              const draft = treasuryDrafts[grp.courierName] || { refNo: '', voucherUrl: '' };
              return (
                <div
                  key={grp.courierName}
                  className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                        المندوب: {grp.courierName}{' '}
                        {grp.courierPhone && (
                          <span className="font-mono text-xs text-[#7C3AED]" dir="ltr">
                            ({grp.courierPhone})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
                        طلبات مُسلّمة بانتظار الإغلاق: {grp.orders.length} · التحصيل الخام:{' '}
                        <span className="font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {grp.totalRemainingLocal.toLocaleString('en-US')}
                        </span>{' '}
                        · عمولة المندوب:{' '}
                        <span className="font-bold text-amber-700 dark:text-amber-300">
                          -{grp.totalCommissionLocal.toLocaleString('en-US')}
                        </span>{' '}
                        · صافي التوريد للخزينة:{' '}
                        <span className="font-black text-emerald-700 dark:text-emerald-300">
                          {grp.totalNetHandoverLocal.toLocaleString('en-US')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="divide-y divide-gray-100 rounded-xl border border-gray-100 text-xs dark:divide-[#2D2354] dark:border-[#2D2354]">
                    {grp.orders.map((ord) => {
                      const gross = ord.deliveryWaybill?.codCollectLocal ?? ord.remainingLocal;
                      const netCalc = computeCourierCashNet({
                        collectedAmount: gross,
                        commissionAmount: ord.deliveryWaybill?.courierCommissionAmount,
                        commissionRate: ord.deliveryWaybill?.courierCommissionRate,
                      });
                      const netLocal = ord.deliveryWaybill?.netHandoverAmount ?? netCalc.netHandoverAmount;
                      return (
                        <div key={ord.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                          <span className="font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                            {ord.orderNo} · {ord.address.receiverName} (
                            {ord.deliveryWaybill?.dropOffType === 'grocery_baqala'
                              ? 'بقالة'
                              : ord.deliveryWaybill?.dropOffType === 'amana_trust'
                              ? 'أمانة'
                              : ord.deliveryWaybill?.dropOffType === 'office'
                              ? 'مكتب تسليم'
                              : 'باب المنزل'}
                            )
                          </span>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="text-[#6B7671] dark:text-[#A79CC8]">
                              خام: {formatMoney(gross, ord.currency)}
                            </span>
                            {netCalc.commissionAmount > 0 && (
                              <span className="text-amber-700 dark:text-amber-300">
                                عمولة: -{formatMoney(netCalc.commissionAmount, ord.currency)}
                              </span>
                            )}
                            <span className="font-extrabold text-emerald-700 dark:text-emerald-300">
                              صافي: {formatMoney(netLocal, ord.currency)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={draft.refNo}
                      onChange={(e) =>
                        setTreasuryDrafts((p) => ({
                          ...p,
                          [grp.courierName]: { ...draft, refNo: e.target.value },
                        }))
                      }
                      placeholder="رقم سند استلام الخزينة (مثال: TRS-102)"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                    <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-600 bg-emerald-50/50 px-3 py-2 text-xs font-bold text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-300">
                      <Camera className="h-4 w-4" />
                      <span>
                        {draft.voucherUrl ? 'تم إرفاق صورة سند الإيصال ✓' : 'تصوير سند الإيصال في التطبيق *'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          readFileAsDataUrl(file, (url) =>
                            setTreasuryDrafts((p) => ({
                              ...p,
                              [grp.courierName]: { ...draft, voucherUrl: url },
                            })),
                          );
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {draft.voucherUrl && (
                    <img
                      src={draft.voucherUrl}
                      alt="سند الإيصال"
                      className="h-24 w-full rounded-xl border border-emerald-200 object-cover"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onSettleCourierDeliveries({
                        courierName: grp.courierName,
                        orderIds: grp.orders.map((o) => o.id),
                        voucherUrl: draft.voucherUrl,
                        refNo: draft.refNo,
                      })
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    تسوية الصافي ({grp.totalNetHandoverLocal.toLocaleString('en-US')}) وإغلاق ذمة المندوب ✅
                  </button>
                </div>
              );
            })
          )}
        </div>
      ) : filterMode === 'coupon_sort' ? (
        <div className="space-y-3">
          {(!isOnline || offlineSortQueue.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-extrabold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span>
                {!isOnline
                  ? `وضع الأوفلاين نشط — يتم حفظ الفرز محلياً (${offlineSortQueue.length} بانتظار المزامنة)`
                  : `توجد ${offlineSortQueue.length} عمليات فرز محفوظة أوفلاين جاهزة للمزامنة`}
              </span>
              {offlineSortQueue.length > 0 && isOnline && (
                <button
                  type="button"
                  onClick={flushOfflineSortQueueNow}
                  className="rounded-xl bg-amber-600 px-3 py-1 text-[11px] font-extrabold text-white hover:bg-amber-700"
                >
                  مزامنة ({offlineSortQueue.length})
                </button>
              )}
            </div>
          )}
          {couponSortBatches.length === 0 ? (
            <div className="rounded-2xl border border-[#E9D5FF] bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
              لا توجد دفعات كوبونات مؤكدة للفرز بعد — عند تأكيد شراء أي دفعة من غرفة «الكوبونات والتقسيم» ستظهر هنا مساحة فرز مستقلة لكل كوبون على حده.
            </div>
          ) : (
            <>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedSortBatchId('')}
                  className={`shrink-0 min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                    !selectedSortBatchId
                      ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:border-[#8B5CF6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                      : 'border-gray-200 bg-white text-[#374151] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#D5CEEC]'
                  }`}
                >
                  كل الكوبونات ({couponSortBatches.length})
                </button>
                {couponSortBatches.map((pb) => {
                  const items = pb.items || [];
                  const sortedPcs = items
                    .filter((it) => it.sortStatus === 'sorted')
                    .reduce((s, it) => s + it.qty, 0);
                  const totalPcs =
                    items.length > 0 ? items.reduce((s, it) => s + it.qty, 0) : pb.piecesCount;
                  const active = selectedSortBatchId === pb.id;
                  return (
                    <button
                      key={pb.id}
                      type="button"
                      onClick={() => setSelectedSortBatchId(pb.id)}
                      className={`shrink-0 min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-extrabold tabular-nums transition ${
                        active
                          ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:border-[#8B5CF6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                          : 'border-gray-200 bg-white text-[#374151] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#D5CEEC]'
                      }`}
                    >
                      {pb.couponCode} · {pb.accountTag} ({sortedPcs}/{totalPcs})
                    </button>
                  );
                })}
              </div>

              {couponSortBatches
                .filter((pb) => {
                  if (selectedSortBatchId && pb.id !== selectedSortBatchId) return false;
                  const q = shipSearchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    pb.couponCode.toLowerCase().includes(q) ||
                    pb.accountTag.toLowerCase().includes(q) ||
                    (pb.sheinOrderRef || '').toLowerCase().includes(q) ||
                    (pb.trackingNo || '').toLowerCase().includes(q) ||
                    pb.shortCodes.some((c) => c.toLowerCase().includes(q)) ||
                    (pb.items || []).some(
                      (it) =>
                        String(it.goodsId || '').toLowerCase().includes(q) ||
                        it.title.toLowerCase().includes(q) ||
                        it.shortCode.toLowerCase().includes(q),
                    )
                  );
                })
                .map((pb) => {
                  const items = pb.items || [];
                  const sortedQty = items
                    .filter((it) => it.sortStatus === 'sorted')
                    .reduce((s, it) => s + it.qty, 0);
                  const totalQty =
                    items.length > 0 ? items.reduce((s, it) => s + it.qty, 0) : pb.piecesCount;
                  const progressPct =
                    totalQty > 0 ? Math.min(100, Math.round((sortedQty / totalQty) * 100)) : 0;

                  return (
                    <div
                      key={pb.id}
                      className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                            <span className="text-[#5B21B6] dark:text-[#DDD6FE]">
                              كوبون {pb.couponCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>حساب {pb.accountTag}</span>
                            {pb.sheinOrderRef && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">SHEIN #{pb.sheinOrderRef}</span>
                              </>
                            )}
                            {pb.trackingNo && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">تتبع {pb.trackingNo}</span>
                              </>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                            الطلبات المرتبطة: {pb.shortCodes.join(' · ')} · الصافي:{' '}
                            {pb.netSar.toFixed(2)} ر.س · التقدم: {sortedQty} / {totalQty} قطعة ({progressPct}%)
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const manifest = buildCouponSortManifestText({
                                couponCode: pb.couponCode,
                                accountTag: pb.accountTag,
                                sheinOrderRef: pb.sheinOrderRef,
                                trackingNo: pb.trackingNo,
                                items,
                                subtotalSar: pb.subtotalSar,
                                discountSar: pb.discountSar,
                                netSar: pb.netSar,
                              });
                              navigator.clipboard?.writeText(manifest);
                              showToast(`تم نسخ كشف فرز كوبون ${pb.couponCode} ✓`, 'success');
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] px-3 py-1.5 text-[11px] font-extrabold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>نسخ كشف الفرز</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => markAllCouponBatchSorted(pb.id)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>تعيين الكل مفروز</span>
                          </button>
                        </div>
                      </div>

                      {/* Progress track */}
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-[#1B1536]">
                        <div
                          className="h-full bg-[#7C3AED] transition-all dark:bg-[#8B5CF6]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      {items.length === 0 ? (
                        <div className="rounded-xl border border-gray-100 bg-[#FAF7FF]/60 p-3 text-xs text-[#6B7671] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#A79CC8]">
                          الطلبات المضمنة: {pb.shortCodes.join(' · ')} ({pb.piecesCount} قطعة) — استخدم زر فتح الطلب أدناه للفرز السريع.
                        </div>
                      ) : (
                        <div className="divide-y divide-gray-100 rounded-xl border border-gray-100 dark:divide-[#2D2354] dark:border-[#2D2354]">
                          {items.map((it) => {
                            const isHighlighted = highlightedSortItemKey === it.itemKey;
                            const isSorted = it.sortStatus === 'sorted';
                            const isMissing = it.sortStatus === 'missing';
                            return (
                              <div
                                key={it.itemKey}
                                className={`flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs transition ${
                                  isHighlighted
                                    ? 'bg-[#EDE9FE]/70 dark:bg-[#2A1F5D]/60'
                                    : isSorted
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                                    : isMissing
                                    ? 'bg-red-50/50 dark:bg-red-950/20'
                                    : 'bg-white dark:bg-[#130F24]'
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                                    <span className="font-mono font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                                      [{it.shortCode}]
                                    </span>
                                    <span className="truncate">{it.title}</span>
                                  </div>
                                  <div className="text-[11px] text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                                    الكمية: ×{it.qty} · #{it.goodsId}
                                    {it.color ? ` · اللون: ${it.color}` : ''}
                                    {it.size ? ` · المقاس: ${it.size}` : ''} · {it.customerName}
                                  </div>
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateCouponBatchItemSortStatus(
                                        pb.id,
                                        it.itemKey,
                                        isSorted ? 'pending' : 'sorted',
                                      )
                                    }
                                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-extrabold transition ${
                                      isSorted
                                        ? 'bg-emerald-600 text-white'
                                        : 'border border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-[#1B1536] dark:text-emerald-300'
                                    }`}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>{isSorted ? 'مفروز ✓' : 'تأكيد الفرز'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateCouponBatchItemSortStatus(pb.id, it.itemKey, 'missing');
                                      onRequestReplacement({
                                        orderId: it.orderId,
                                        outOfStockNote: `قطعة ناقصة/تعويض أثناء فرز كوبون ${pb.couponCode}: ${it.title}`,
                                        targetGoodsId: it.goodsId,
                                        targetPriceSar: it.unitPriceSar,
                                      });
                                    }}
                                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                                      isMissing
                                        ? 'bg-red-600 text-white'
                                        : 'border border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-[#1B1536] dark:text-red-400'
                                    }`}
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5" />
                                    <span>{isMissing ? 'ناقص (تعويض)' : 'ناقص'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenDetail(it.orderId)}
                                    className="min-h-[38px] rounded-xl border border-[#E9D5FF] px-2.5 py-1.5 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:text-[#C4B5FD]"
                                  >
                                    الطلب
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
            </>
          )}
        </div>
      ) : shippingQueue.length === 0 ? (
        <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
          لا توجد شحنات في هذا القسم حالياً
        </div>
      ) : (
        shippingQueue.map((o) => {
          const meta = ORDER_STATUS_META[o.status];
          const wbForm = getWaybillForm(o);
          const isWbOpen = expandedWaybillId === o.id;
          const proofUrl =
            deliveryProofMap[o.id] ||
            o.deliveryWaybill?.deliveredProofUrl ||
            o.proofImageUrl ||
            '';
          const signedName =
            signedNameMap[o.id] ??
            o.deliveryWaybill?.recipientSignedName ??
            o.address.receiverName;
          const delNote = deliveryNoteMap[o.id] ?? o.deliveryWaybill?.deliveryNote ?? '';

          return (
            <div
              key={o.id}
              className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(o.id)}
                    className="text-sm font-black text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                  >
                    {o.orderNo}
                  </button>
                  <span className="rounded-lg bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-bold text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                    {o.items.length} أصناف · {formatMoney(o.totalLocal, o.currency)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(o.id)}
                    className="rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] px-2.5 py-1 text-[11px] font-extrabold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                  >
                    دخول للطلب الكامل
                  </button>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                    {meta.labelAr}
                  </span>
                </div>
              </div>

              {o.remainingLocal > 0 && (
                <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                  ⚠️ طلب آجل — تحصيل متبقي عند التسليم:{' '}
                  {formatMoney(o.remainingLocal, o.currency)}
                </div>
              )}

              {(o.ksaShippingStatus || (o.ksaShippingCostSar && o.ksaShippingCostSar > 0)) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536]">
                  <span className="font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                    {o.ksaShippingStatus === 'hq_received'
                      ? '✅ تم الاستلام في مقر الشركة (رحلة السعودية)'
                      : '🚛 في الطريق إلى اليمن (شحن خارجي)'}
                    {o.ksaCarrierName ? ` · ${o.ksaCarrierName}` : ''}
                  </span>
                  {o.ksaShippingCostSar && o.ksaShippingCostSar > 0 && (
                    <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-black text-emerald-700 dark:bg-[#130F24] dark:text-emerald-300">
                      حصة النقل: {o.ksaShippingCostSar.toFixed(2)} ر.س
                      {o.ksaCostPerPieceSar ? ` (${o.ksaCostPerPieceSar.toFixed(2)} ر.س/قطعة)` : ''}
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1.5 text-xs text-t-muted">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-t-brand-accent" />
                <span>
                  {o.address.city} — {o.address.district} · {o.address.receiverName} ({o.address.phone})
                </span>
              </div>

              {/* Governorate / Customer Driver Shipping Details + Transport Fee Agreement */}
              {o.shippingDetails && o.shippingDetails.method !== 'local' && (
                <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-xs space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                      {o.shippingDetails.method === 'customer_driver' ? (
                        <UserCheck className="h-4 w-4" />
                      ) : (
                        <Building2 className="h-4 w-4" />
                      )}
                      <span>
                        {o.shippingDetails.method === 'customer_driver'
                          ? `سائق العميل الخاص: ${o.shippingDetails.driverName || 'غير محدد'} (${o.shippingDetails.driverPhone || ''})`
                          : `شحن محافظات · ${o.shippingDetails.governorate || o.address.city} (${o.shippingDetails.transportCompany || 'مكتب نقل'})`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAgreementId(expandedAgreementId === o.id ? null : o.id)
                      }
                      className="text-[11px] font-extrabold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
                    >
                      {expandedAgreementId === o.id ? 'إغلاق الاتفاق' : 'تحديث اتفاق أجور النقل'}
                    </button>
                  </div>

                  {o.shippingDetails.method === 'customer_driver' && o.shippingDetails.driverPhone && (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`tel:${o.shippingDetails.driverPhone}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E9D5FF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                      >
                        <Phone className="h-3 w-3" />
                        اتصال بالسائق
                      </a>
                      <a
                        href={`https://wa.me/${
                          o.shippingDetails.driverPhone.replace(/[^0-9]/g, '').startsWith('967')
                            ? o.shippingDetails.driverPhone.replace(/[^0-9]/g, '')
                            : `967${o.shippingDetails.driverPhone.replace(/[^0-9]/g, '').replace(/^0+/, '')}`
                        }`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${T.whatsappBtn}`}
                      >
                        <MessageCircle className="h-3 w-3" />
                        واتساب السائق
                      </a>
                      {o.shippingDetails.routeNote && (
                        <span className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                          · {o.shippingDetails.routeNote}
                        </span>
                      )}
                    </div>
                  )}

                  {expandedAgreementId === o.id && (
                    <div className="space-y-2 border-t border-[#E9D5FF] pt-2 dark:border-[#342370]">
                      {(() => {
                        const ag = agreementDrafts[o.id] ?? {
                          fee: String(o.shippingDetails?.agreedTransportFeeLocal || 0),
                          mode: o.shippingDetails?.transportFeeCollection || 'undecided',
                          gov: o.shippingDetails?.governorate || o.address.city || YEMEN_GOVERNORATES[0],
                          company: o.shippingDetails?.transportCompany || '',
                        };
                        return (
                          <>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <select
                                value={ag.gov}
                                onChange={(e) =>
                                  setAgreementDrafts((prev) => ({
                                    ...prev,
                                    [o.id]: { ...ag, gov: e.target.value },
                                  }))
                                }
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              >
                                {YEMEN_GOVERNORATES.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={ag.company}
                                onChange={(e) =>
                                  setAgreementDrafts((prev) => ({
                                    ...prev,
                                    [o.id]: { ...ag, company: e.target.value },
                                  }))
                                }
                                placeholder="مكتب النقل المعتمد"
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              />
                              <input
                                type="number"
                                min={0}
                                step={50}
                                value={ag.fee}
                                onChange={(e) =>
                                  setAgreementDrafts((prev) => ({
                                    ...prev,
                                    [o.id]: { ...ag, fee: e.target.value },
                                  }))
                                }
                                placeholder="أجور النقل المتفق عليها"
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              />
                              <select
                                value={ag.mode}
                                onChange={(e) =>
                                  setAgreementDrafts((prev) => ({
                                    ...prev,
                                    [o.id]: {
                                      ...ag,
                                      mode: e.target.value as TransportFeeCollection,
                                    },
                                  }))
                                }
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              >
                                <option value="undecided">بانتظار الاتفاق</option>
                                <option value="pay_office_cod">يدفعها العميل للمكتب عند الاستلام</option>
                                <option value="add_to_order">إضافة الرسوم على الطلب</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateTransportAgreement({
                                  orderId: o.id,
                                  agreedTransportFeeLocal: Math.max(0, Number(ag.fee) || 0),
                                  transportFeeCollection: ag.mode,
                                  governorate: ag.gov,
                                  transportCompany: ag.company,
                                });
                                setExpandedAgreementId(null);
                              }}
                              className="w-full rounded-xl bg-[#7C3AED] py-2 text-xs font-extrabold text-white dark:bg-[#5B2EFF]"
                            >
                              حفظ اتفاق أجور النقل ✓
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>
              )}

              {o.status !== 'delivered' && (
                <div className="space-y-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF]/60 p-3 dark:border-[#342370] dark:bg-[#1B1536]/50">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                    <span>مراحل الشحن الدولي والمحلي + رابط وصورة التتبع</span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#7C3AED] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                      {
                        SHIPPING_MILESTONE_META[
                          normalizeShippingMilestone(
                            milestoneMap[o.id] ?? o.shippingStage,
                          ) ??
                            (o.status === 'outForDelivery'
                              ? 'out_for_delivery'
                              : o.status === 'shipped'
                              ? 'china_airport'
                              : 'preparing')
                        ].labelAr
                      }
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={
                        normalizeShippingMilestone(
                          milestoneMap[o.id] ?? o.shippingStage,
                        ) ??
                        (o.status === 'outForDelivery'
                          ? 'out_for_delivery'
                          : o.status === 'shipped'
                          ? 'china_airport'
                          : 'preparing')
                      }
                      onChange={(e) =>
                        setMilestoneMap((p) => ({
                          ...p,
                          [o.id]: e.target.value as ShippingMilestone,
                        }))
                      }
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    >
                      {SHIPPING_MILESTONES.map((st) => (
                        <option key={st.key} value={st.key}>
                          {st.labelAr}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={trackingMap[o.id] ?? o.trackingNo}
                      onChange={(e) =>
                        setTrackingMap((p) => ({ ...p, [o.id]: e.target.value }))
                      }
                      placeholder="رقم التتبع"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
                    />
                    <input
                      type="text"
                      value={courierMap[o.id] ?? o.courierName}
                      onChange={(e) =>
                        setCourierMap((p) => ({ ...p, [o.id]: e.target.value }))
                      }
                      placeholder="شركة الشحن / اسم المندوب"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="url"
                      dir="ltr"
                      value={trackingUrlMap[o.id] ?? o.trackingUrl ?? ''}
                      onChange={(e) =>
                        setTrackingUrlMap((p) => ({ ...p, [o.id]: e.target.value }))
                      }
                      placeholder="رابط التتبع المباشر (اختياري) https://..."
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                    <input
                      type="text"
                      value={milestoneNoteMap[o.id] ?? ''}
                      onChange={(e) =>
                        setMilestoneNoteMap((p) => ({ ...p, [o.id]: e.target.value }))
                      }
                      placeholder="ملاحظة المرحلة للعميل (اختياري)"
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#7C3AED] bg-white px-3 py-2 text-xs font-bold text-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                      <ImagePlus className="h-4 w-4" />
                      <span>
                        {(trackingImgMap[o.id] ?? o.trackingImageUrl)
                          ? 'صورة التتبع مرفقة ✓ (تغيير)'
                          : 'إرفاق صورة تتبع / لقطة مسار'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          readFileAsDataUrl(file, (url) =>
                            setTrackingImgMap((p) => ({ ...p, [o.id]: url })),
                          );
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateShippingMilestone({
                          orderId: o.id,
                          milestone:
                            normalizeShippingMilestone(
                              milestoneMap[o.id] ?? o.shippingStage,
                            ) ??
                            (o.status === 'outForDelivery'
                              ? 'out_for_delivery'
                              : o.status === 'shipped'
                              ? 'china_airport'
                              : 'preparing'),
                          trackingNo: trackingMap[o.id] ?? o.trackingNo,
                          trackingUrl: trackingUrlMap[o.id] ?? o.trackingUrl,
                          trackingImageUrl: trackingImgMap[o.id] ?? o.trackingImageUrl,
                          courierName: courierMap[o.id] ?? o.courierName,
                          note: milestoneNoteMap[o.id] || undefined,
                        })
                      }
                      className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                    >
                      حفظ المرحلة والتتبع ✓
                    </button>
                  </div>
                  {(trackingImgMap[o.id] ?? o.trackingImageUrl) && (
                    <img
                      src={trackingImgMap[o.id] ?? o.trackingImageUrl}
                      alt="معاينة صورة التتبع"
                      className="h-24 w-full rounded-xl border border-[#E9D5FF] object-cover dark:border-[#342370]"
                    />
                  )}
                </div>
              )}

              {/* Smart Out-of-Stock Replacement Staff Section («البديل الذكي») */}
              {(o.status === 'processing' ||
                o.status === 'shipped' ||
                (o.replacementStatus && o.replacementStatus !== 'none')) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2 dark:border-amber-800/50 dark:bg-amber-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-black text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="h-4 w-4" />
                      البديل الذكي (القطع المنتهية)
                    </span>
                    <button
                      type="button"
                      onClick={() => setRepOpenId(repOpenId === o.id ? null : o.id)}
                      className="text-[11px] font-extrabold text-amber-800 hover:underline dark:text-amber-300"
                    >
                      {repOpenId === o.id ? 'إخفاء النموذج' : 'إبلاغ بقطعة منتهية وطلب بديل'}
                    </button>
                  </div>

                  {o.replacementStatus === 'customer_submitted' && o.replacementProposal && (
                    <div className="space-y-2 rounded-xl border border-blue-200 bg-white p-2.5 text-xs dark:border-blue-800/60 dark:bg-[#130F24]">
                      <div className="font-black text-blue-800 dark:text-blue-300">
                        أرسل العميل مقترح بديل للمراجعة:
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-t-ink">
                          {o.replacementProposal.title} ({formatMoney(o.replacementProposal.priceSar, 'sar')})
                        </span>
                        <span className="font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
                          الفارق:{' '}
                          {o.replacementProposal.diffSar > 0
                            ? `+${formatMoney(o.replacementProposal.diffLocal, o.currency)}`
                            : o.replacementProposal.diffSar < 0
                            ? `-${formatMoney(Math.abs(o.replacementProposal.diffLocal), o.currency)}`
                            : 'بدون فرق'}
                        </span>
                      </div>
                      {sanitizeExternalUrl(o.replacementProposal.productUrl) && (
                        <a
                          href={sanitizeExternalUrl(o.replacementProposal.productUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          فتح رابط البديل المقترح
                        </a>
                      )}
                      <input
                        type="text"
                        value={repResolveNoteMap[o.id] ?? ''}
                        onChange={(e) =>
                          setRepResolveNoteMap((p) => ({ ...p, [o.id]: e.target.value }))
                        }
                        placeholder="ملاحظة الاعتماد أو سبب الرفض (اختياري)"
                        className="w-full rounded-xl border border-[#DCE3E0] px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onResolveReplacement({
                              orderId: o.id,
                              approve: true,
                              note: repResolveNoteMap[o.id] || undefined,
                            })
                          }
                          className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                        >
                          اعتماد البديل وتسوية الفرق ✓
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onResolveReplacement({
                              orderId: o.id,
                              approve: false,
                              note: repResolveNoteMap[o.id] || undefined,
                            })
                          }
                          className="rounded-xl border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-600 dark:border-red-800/60 dark:bg-[#1B1536] dark:text-red-400"
                        >
                          رفض البديل
                        </button>
                      </div>
                    </div>
                  )}

                  {repOpenId === o.id && (
                    <div className="space-y-2 border-t border-amber-200 pt-2 dark:border-amber-800/40">
                      <select
                        value={repDrafts[o.id]?.targetGoodsId ?? o.items[0]?.goodsId ?? ''}
                        onChange={(e) =>
                          setRepDrafts((p) => ({
                            ...p,
                            [o.id]: {
                              targetGoodsId: e.target.value,
                              outOfStockNote: p[o.id]?.outOfStockNote ?? '',
                            },
                          }))
                        }
                        className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      >
                        {o.items.map((it, idx) => (
                          <option key={`${it.goodsId}_${idx}`} value={it.goodsId}>
                            {it.title} ({it.unitPriceSar.toFixed(1)} ر.س)
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={repDrafts[o.id]?.outOfStockNote ?? ''}
                        onChange={(e) =>
                          setRepDrafts((p) => ({
                            ...p,
                            [o.id]: {
                              targetGoodsId:
                                p[o.id]?.targetGoodsId ?? o.items[0]?.goodsId ?? '',
                              outOfStockNote: e.target.value,
                            },
                          }))
                        }
                        placeholder="ملاحظة للعميل (مثال: نفد المقاس M من هذا الموديل اليوم)"
                        className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const targetId =
                            repDrafts[o.id]?.targetGoodsId ?? o.items[0]?.goodsId;
                          const matched = o.items.find((it) => it.goodsId === targetId);
                          onRequestReplacement({
                            orderId: o.id,
                            outOfStockNote:
                              repDrafts[o.id]?.outOfStockNote ||
                              'انتهت القطعة المختارة من المخزون اليوم، يرجى إرسال رابط بديل بنفس القيمة.',
                            targetGoodsId: targetId,
                            targetPriceSar: matched?.unitPriceSar,
                          });
                          setRepOpenId(null);
                        }}
                        className="w-full rounded-xl bg-amber-600 py-2 text-xs font-extrabold text-white hover:bg-amber-700"
                      >
                        إرسال إشعار قطعة منتهية وطلب بديل للعميل ✓
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Quick stage buttons: تجهيز -> شحن -> خروج للتسليم وإشعار العميل */}
              {(o.status === 'processing' || o.status === 'shipped') && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {o.status === 'processing' && (
                    <button
                      type="button"
                      onClick={() =>
                        onAdvance({
                          orderId: o.id,
                          to: 'shipped',
                          trackingNo: trackingMap[o.id] ?? o.trackingNo,
                          courierName: courierMap[o.id] ?? o.courierName,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#7C3AED] bg-[#FAF7FF] py-2.5 text-xs font-extrabold text-[#5B21B6] hover:bg-[#F3EBFF] dark:border-[#5B2EFF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
                    >
                      <Package className="h-4 w-4" />
                      تم تجهيز الطلب وشحنه
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onAdvance({
                        orderId: o.id,
                        to: 'outForDelivery',
                        trackingNo: trackingMap[o.id] ?? o.trackingNo,
                        courierName: courierMap[o.id] ?? o.courierName,
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#7C3AED] py-2.5 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF] ${
                      o.status === 'shipped' ? 'sm:col-span-2' : ''
                    }`}
                  >
                    <Truck className="h-4 w-4" />
                    خروج للتسليم + إشعار العميل فوراً 🚚
                  </button>
                </div>
              )}

              {/* Idea 1: بوليصة شحن للمحافظات اليمنية (بدون بيانات الحوالة) */}
              <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF]/70 p-3 space-y-2.5 dark:border-[#342370] dark:bg-[#1B1536]/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedWaybillId(isWbOpen ? null : o.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]"
                  >
                    <FileText className="h-4 w-4" />
                    <span>
                      {o.shippingWaybill
                        ? `بوليصة شحن المحافظات (${o.shippingWaybill.waybillNo}) ✓`
                        : 'إنشاء بوليصة شحن للمحافظات (بدون بيانات حوالة)'}
                    </span>
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {o.shippingWaybill && (
                      <>
                        <button
                          type="button"
                          disabled={busyPdfKey === `ship_dl_${o.id}`}
                          onClick={() => handleShippingPdfDownload(o)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#7C3AED] px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-60 dark:bg-[#5B2EFF]"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          تنزيل PDF
                        </button>
                        <button
                          type="button"
                          disabled={busyPdfKey === `ship_wa_${o.id}`}
                          onClick={() => handleShippingPdfShare(o)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold disabled:opacity-60 ${T.whatsappBtn}`}
                        >
                          <FileUp className="h-3.5 w-3.5" />
                          PDF واتساب
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedWaybillId(isWbOpen ? null : o.id)}
                      className="rounded-lg border border-[#7C3AED]/40 bg-white px-2.5 py-1 text-[11px] font-bold text-[#7C3AED] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                    >
                      {isWbOpen ? 'إغلاق' : o.shippingWaybill ? 'تعديل' : 'فتح النموذج'}
                    </button>
                  </div>
                </div>

                {isWbOpen && (
                  <div className="space-y-2.5 border-t border-[#E9D5FF] pt-2.5 dark:border-[#342370]">
                    <div className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B21B6] dark:bg-[#130F24] dark:text-[#DDD6FE]">
                      🔒 هذه البوليصة تُصدَّر بصيغة PDF برقم الطلب + صور القطع + العدد + السعر + صورة سند الشحن، بدون أي بيانات حوالة بنكية.
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          اسم المُرسِل {isManager ? '(يعتمده المدير)' : '(ثابت من المدير)'}
                        </label>
                        <input
                          type="text"
                          value={wbForm.senderName}
                          readOnly={!isManager}
                          onChange={(e) =>
                            patchWaybillForm(o, { senderName: e.target.value })
                          }
                          className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs font-bold read-only:bg-gray-50 dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF] dark:read-only:bg-[#0D0A1A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          رقم المُرسِل (رقم الشركة الرسمي)
                        </label>
                        <input
                          type="text"
                          value={companyPhone}
                          readOnly
                          dir="ltr"
                          className="w-full rounded-xl border border-[#DCE3E0] bg-gray-50 px-3 py-1.5 text-xs font-bold text-[#374151] dark:border-[#342370] dark:bg-[#0D0A1A] dark:text-[#DDD6FE]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          اسم المُستلِم (العميل / موظف الشحن)
                        </label>
                        <input
                          type="text"
                          value={wbForm.receiverName}
                          onChange={(e) =>
                            patchWaybillForm(o, { receiverName: e.target.value })
                          }
                          className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          رقم المُستلِم
                        </label>
                        <input
                          type="text"
                          value={wbForm.receiverPhone}
                          onChange={(e) =>
                            patchWaybillForm(o, { receiverPhone: e.target.value })
                          }
                          dir="ltr"
                          className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          المحافظة اليمنية
                        </label>
                        <input
                          type="text"
                          value={wbForm.governorate}
                          onChange={(e) =>
                            patchWaybillForm(o, { governorate: e.target.value })
                          }
                          placeholder="عدن، صنعاء، تعز، حضرموت، إب..."
                          className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          مكتب النقل / شركة الشحن
                        </label>
                        <input
                          type="text"
                          value={wbForm.transportCompany}
                          onChange={(e) =>
                            patchWaybillForm(o, { transportCompany: e.target.value })
                          }
                          placeholder="شركة نقل المحافظات / البسيري / النجم..."
                          className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={wbForm.addressLine}
                        onChange={(e) =>
                          patchWaybillForm(o, { addressLine: e.target.value })
                        }
                        placeholder="العنوان التفصيلي للاستلام"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                      <input
                        type="text"
                        value={wbForm.waybillNo}
                        onChange={(e) =>
                          patchWaybillForm(o, { waybillNo: e.target.value })
                        }
                        placeholder="رقم البوليصة"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                    </div>

                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#7C3AED] bg-white px-3 py-2.5 text-xs font-bold text-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                      <ImagePlus className="h-4 w-4" />
                      <span>
                        {wbForm.voucherImageUrl
                          ? 'تم إرفاق صورة سند الشحن ✓ (تغيير الصورة)'
                          : 'إرفاق صورة سند الشحن من شركة النقل'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          readFileAsDataUrl(file, (url) =>
                            patchWaybillForm(o, { voucherImageUrl: url }),
                          );
                        }}
                        className="hidden"
                      />
                    </label>

                    {wbForm.voucherImageUrl && (
                      <img
                        src={wbForm.voucherImageUrl}
                        alt="سند الشحن"
                        className="h-28 w-full rounded-xl border border-[#E9D5FF] object-cover dark:border-[#342370]"
                      />
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveAndBuildWaybill(o)}
                        className="flex-1 rounded-xl bg-[#7C3AED] py-2 text-xs font-extrabold text-white dark:bg-[#5B2EFF]"
                      >
                        حفظ بوليصة الشحن
                      </button>
                      <button
                        type="button"
                        disabled={busyPdfKey === `ship_dl_${o.id}`}
                        onClick={() => {
                          handleSaveAndBuildWaybill(o);
                          handleShippingPdfDownload(o);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        بوليصة PDF
                      </button>
                      <button
                        type="button"
                        disabled={busyPdfKey === `ship_wa_${o.id}`}
                        onClick={() => {
                          handleSaveAndBuildWaybill(o);
                          handleShippingPdfShare(o);
                        }}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold ${T.whatsappBtn}`}
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        مشاركة واتساب
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Idea 2: بوليصة التوصيل الإلكترونية + توثيق الاستلام بالصورة */}
              {(o.status === 'outForDelivery' ||
                o.status === 'delivered' ||
                o.deliveryWaybill) && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800 dark:text-emerald-300">
                      <ShieldCheck className="h-4 w-4" />
                      <span>
                        بوليصة التوصيل والتوثيق ({o.deliveryWaybill?.waybillNo || 'DLV'})
                      </span>
                    </div>
                    {o.deliveryWaybill && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyPdfKey === `dlv_dl_${o.id}`}
                          onClick={() => handleDeliveryPdfDownload(o)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          بوليصة التوصيل PDF
                        </button>
                        <button
                          type="button"
                          disabled={busyPdfKey === `dlv_wa_${o.id}`}
                          onClick={() => handleDeliveryPdfShare(o)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${T.whatsappBtn}`}
                        >
                          <FileUp className="h-3.5 w-3.5" />
                          واتساب
                        </button>
                      </div>
                    )}
                  </div>

                  {o.deliveryWaybill && (
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white/80 p-2 text-[11px] text-[#374151] dark:bg-[#130F24] dark:text-[#DDD6FE]">
                      <div>المندوب: {o.deliveryWaybill.courierName}</div>
                      <div>وقت الخروج: {formatDateAr(o.deliveryWaybill.dispatchedAt)}</div>
                      <div>المستلم: {o.deliveryWaybill.receiverName}</div>
                      <div>
                        التحصيل:{' '}
                        {o.deliveryWaybill.codCollectLocal > 0
                          ? formatMoney(o.deliveryWaybill.codCollectLocal, o.currency)
                          : 'مدفوع بالكامل'}
                      </div>
                    </div>
                  )}

                  {/* Documented Items inside Delivery Waybill */}
                  <div className="space-y-1.5 rounded-lg bg-white/90 p-2.5 dark:bg-[#130F24]">
                    <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                      القطع الموثَّقة في بوليصة التوصيل ({o.items.length} أصناف):
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {o.items.map((it, idx) => (
                        <div
                          key={`${it.goodsId}-${idx}`}
                          className="flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-1.5 text-[11px] dark:border-emerald-900/40 dark:bg-[#1B1536]"
                        >
                          <img
                            src={it.imageUrl}
                            alt={it.title}
                            className="h-10 w-10 shrink-0 rounded-md object-cover border border-emerald-100 dark:border-[#342370]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                              {it.title}
                            </div>
                            <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                              {[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'} · الكمية: {it.qty} ·{' '}
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {(it.unitPriceSar * it.qty).toFixed(1)} ر.س
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {o.status === 'outForDelivery' ? (
                    <div className="space-y-2.5 border-t border-emerald-200 pt-2.5 dark:border-emerald-900/40">
                      {/* Stage 8: Customer Ready + Courier WhatsApp Notice */}
                      <div className="rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] p-2.5 space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                            📲 المرحلة 8: تبليغ العميل بالجاهزية واسم ورقم المندوب
                          </span>
                          <a
                            href={`https://wa.me/${
                              o.address.phone.replace(/[^0-9]/g, '').startsWith('967')
                                ? o.address.phone.replace(/[^0-9]/g, '')
                                : `967${o.address.phone.replace(/[^0-9]/g, '').replace(/^0+/, '')}`
                            }?text=${encodeURIComponent(
                              `مرحباً ${o.address.receiverName}،\nطلبك رقم *${o.orderNo}* (${o.items.reduce((s, it) => s + it.qty, 0)} قطعة) جاهز للتسليم!\n💰 المبلغ المتبقي عند الاستلام: ${
                                o.remainingLocal > 0
                                  ? formatMoney(o.remainingLocal, o.currency)
                                  : 'مدفوع بالكامل (0)'
                              }\n🚚 المندوب: ${
                                courierMap[o.id] ?? o.deliveryWaybill?.courierName ?? o.courierName ?? 'مندوب يمن سيلو'
                              }${
                                (courierPhoneMap[o.id] ?? o.deliveryWaybill?.courierPhone)
                                  ? `\n📞 رقم المندوب: ${courierPhoneMap[o.id] ?? o.deliveryWaybill?.courierPhone}`
                                  : ''
                              }`,
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${T.whatsappBtn}`}
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            إرسال واتساب للعميل
                          </a>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={
                              courierMap[o.id] ??
                              o.deliveryWaybill?.courierName ??
                              o.courierName ??
                              ''
                            }
                            onChange={(e) =>
                              setCourierMap((p) => ({ ...p, [o.id]: e.target.value }))
                            }
                            placeholder="اسم المندوب (لتبليغ العميل والعهدة)"
                            className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                          />
                          <input
                            type="tel"
                            dir="ltr"
                            value={
                              courierPhoneMap[o.id] ??
                              o.deliveryWaybill?.courierPhone ??
                              ''
                            }
                            onChange={(e) =>
                              setCourierPhoneMap((p) => ({ ...p, [o.id]: e.target.value }))
                            }
                            placeholder="رقم هاتف المندوب (مثال: 777123456)"
                            className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                          />
                        </div>
                      </div>

                      {/* Stage 9 Step A: Mandatory Warehouse Custody Bag Photo */}
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-2 dark:border-amber-800/50 dark:bg-amber-950/20">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-black text-amber-800 dark:text-amber-300">
                          <span>📦 إثبات العهدة قبل الخروج من المستودع</span>
                          {o.deliveryWaybill?.custodyPhotoUrl && (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                              ✓ العهدة موثقة
                            </span>
                          )}
                        </div>
                        {o.deliveryWaybill?.custodyPhotoUrl ? (
                          <img
                            src={o.deliveryWaybill.custodyPhotoUrl}
                            alt="صورة العهدة من المستودع"
                            className="h-24 w-full rounded-xl border border-amber-200 object-cover"
                          />
                        ) : (
                          <div className="space-y-2">
                            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-amber-600 bg-white px-3 py-2 text-xs font-bold text-amber-800 dark:border-amber-700 dark:bg-[#130F24] dark:text-amber-300">
                              <Camera className="h-4 w-4" />
                              <span>
                                {custodyPhotoMap[o.id]
                                  ? 'تم تصوير الأكياس للعهدة ✓'
                                  : 'تصوير الأكياس قبل الخروج من المستودع (إلزامي) *'}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  readFileAsDataUrl(file, (url) =>
                                    setCustodyPhotoMap((p) => ({ ...p, [o.id]: url })),
                                  );
                                }}
                                className="hidden"
                              />
                            </label>
                            {custodyPhotoMap[o.id] && (
                              <button
                                type="button"
                                onClick={() =>
                                  onStartCourierCustody({
                                    orderId: o.id,
                                    custodyPhotoUrl: custodyPhotoMap[o.id],
                                    courierName:
                                      courierMap[o.id] ?? o.deliveryWaybill?.courierName ?? o.courierName,
                                    courierPhone:
                                      courierPhoneMap[o.id] ?? o.deliveryWaybill?.courierPhone,
                                  })
                                }
                                className="w-full rounded-xl bg-amber-600 py-2 text-xs font-extrabold text-white hover:bg-amber-700"
                              >
                                تأكيد استلام العهدة وإثبات صورة الأكياس ✓
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stage 9 Step B: Yemeni Drop-off Location (NO customer photo) */}
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-black text-emerald-800 dark:text-emerald-300">
                          📍 مكان التسليم النهائي (وفق الخصوصية اليمنية — بدون تصوير العميل):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { key: 'home_door', label: '🏠 باب المنزل' },
                              { key: 'grocery_baqala', label: '🏪 بقالة' },
                              { key: 'amana_trust', label: '🤝 أمانة' },
                              { key: 'office', label: '🏢 مكتب تسليم' },
                            ] as const
                          ).map((opt) => {
                            const active =
                              (dropOffTypeMap[o.id] ?? o.deliveryWaybill?.dropOffType ?? 'home_door') ===
                              opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() =>
                                  setDropOffTypeMap((p) => ({ ...p, [o.id]: opt.key }))
                                }
                                className={`rounded-xl border px-3 py-1.5 text-[11px] font-extrabold transition ${
                                  active
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-emerald-200 bg-white text-emerald-800 dark:border-emerald-800 dark:bg-[#130F24] dark:text-emerald-300'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* حاسبة الكاش + خصم عمولة المندوب تلقائياً */}
                      {(() => {
                        const commFixed = Number(courierCommissionMap[o.id] ?? '');
                        const commRate = Number(courierCommissionRateMap[o.id] ?? '');
                        const calc = computeCourierCashNet({
                          collectedAmount: o.remainingLocal,
                          commissionAmount:
                            Number.isFinite(commFixed) && commFixed > 0
                              ? commFixed
                              : undefined,
                          commissionRate:
                            Number.isFinite(commRate) && commRate > 0
                              ? commRate
                              : o.deliveryWaybill?.courierCommissionRate,
                        });
                        return (
                          <div className="rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] p-2.5 space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
                            <div className="text-[11px] font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                              🧮 حاسبة الكاش (خصم عمولة المندوب تلقائياً قبل التوريد للخزينة):
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                type="number"
                                min={0}
                                step={100}
                                value={
                                  courierCommissionMap[o.id] ??
                                  (o.deliveryWaybill?.courierCommissionAmount
                                    ? String(o.deliveryWaybill.courierCommissionAmount)
                                    : '')
                                }
                                onChange={(e) =>
                                  setCourierCommissionMap((p) => ({ ...p, [o.id]: e.target.value }))
                                }
                                placeholder="عمولة المندوب الثابتة (اختياري)"
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              />
                              <input
                                type="number"
                                min={0}
                                max={50}
                                step={0.5}
                                value={
                                  courierCommissionRateMap[o.id] ??
                                  (o.deliveryWaybill?.courierCommissionRate
                                    ? String(o.deliveryWaybill.courierCommissionRate)
                                    : '')
                                }
                                onChange={(e) =>
                                  setCourierCommissionRateMap((p) => ({ ...p, [o.id]: e.target.value }))
                                }
                                placeholder="أو نسبة عمولة المندوب % (مثال: 5)"
                                className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold dark:bg-[#130F24]">
                              <span>التحصيل: {formatMoney(calc.grossCollected, o.currency)}</span>
                              <span className="text-amber-700 dark:text-amber-300">
                                العمولة: -{formatMoney(calc.commissionAmount, o.currency)}
                              </span>
                              <span className="font-black text-emerald-700 dark:text-emerald-300">
                                الصافي للخزينة: {formatMoney(calc.netHandoverAmount, o.currency)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      <input
                        type="text"
                        value={delNote}
                        onChange={(e) =>
                          setDeliveryNoteMap((p) => ({ ...p, [o.id]: e.target.value }))
                        }
                        placeholder="ملاحظة التسليم (مثال: تم وضع الكيس عند باب المنزل / أمانة لدى ...)"
                        className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />

                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-600 bg-white px-3 py-2.5 text-xs font-bold text-emerald-700 dark:border-emerald-600 dark:bg-[#130F24] dark:text-emerald-300">
                        <Camera className="h-4 w-4" />
                        <span>
                          {proofUrl
                            ? 'تم تصوير الكيس في مكان التسليم النهائي ✓'
                            : 'تصوير الكيس في مكانه النهائي (بدون تصوير العميل) *'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            readFileAsDataUrl(file, (url) =>
                              setDeliveryProofMap((p) => ({ ...p, [o.id]: url })),
                            );
                          }}
                          className="hidden"
                        />
                      </label>

                      {proofUrl && (
                        <img
                          src={proofUrl}
                          alt="صورة الكيس في مكان التسليم"
                          className="h-28 w-full rounded-xl border border-emerald-200 object-cover"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const commFixed = Number(courierCommissionMap[o.id] ?? '');
                          const commRate = Number(courierCommissionRateMap[o.id] ?? '');
                          onCompleteDelivery({
                            orderId: o.id,
                            proofUrl,
                            deliveryNote: delNote,
                            courierName: courierMap[o.id] ?? o.deliveryWaybill?.courierName ?? o.courierName,
                            courierPhone: courierPhoneMap[o.id] ?? o.deliveryWaybill?.courierPhone,
                            dropOffType:
                              dropOffTypeMap[o.id] ?? o.deliveryWaybill?.dropOffType ?? 'home_door',
                            courierCommissionAmount:
                              Number.isFinite(commFixed) && commFixed > 0 ? commFixed : undefined,
                            courierCommissionRate:
                              Number.isFinite(commRate) && commRate > 0 ? commRate : undefined,
                          });
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        تأكيد التسليم وإثبات صورة الكيس في مكانه ✅
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                      <div className="font-extrabold">
                        ✅ تم التسليم (
                        {o.deliveryWaybill?.dropOffType === 'grocery_baqala'
                          ? 'بقالة'
                          : o.deliveryWaybill?.dropOffType === 'amana_trust'
                          ? 'أمانة'
                          : o.deliveryWaybill?.dropOffType === 'office'
                          ? 'مكتب تسليم'
                          : 'باب المنزل'}
                        ){o.deliveryWaybill?.courierSettled ? ' · 🏦 تمت تسوية الكاش ✓' : ''}
                        {o.deliveryWaybill?.deliveredAt && ` · ${formatDateAr(o.deliveryWaybill.deliveredAt)}`}
                      </div>
                      {(o.deliveryWaybill?.deliveredProofUrl || o.proofImageUrl) && (
                        <img
                          src={o.deliveryWaybill?.deliveredProofUrl || o.proofImageUrl}
                          alt="توثيق تسليم الكيس"
                          className="h-28 w-full rounded-xl border border-emerald-200 object-cover"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
      <BarcodeScannerModal
        open={shipScannerOpen}
        onClose={() => setShipScannerOpen(false)}
        title="مسح باركود الشحنة أو القطعة (الفرز والتوصيل)"
        subtitle="وجّه الكاميرا نحو باركود الشحنة أو رقم التتبع أو رمز SHEIN لفرز الشحنة فوراً"
        onDetected={({ code }) => {
          const clean = code.trim();
          const lower = clean.toLowerCase();
          const matchedBatch = couponSortBatches.find(
            (pb) =>
              pb.couponCode.toLowerCase() === lower ||
              (pb.sheinOrderRef || '').toLowerCase() === lower ||
              (pb.trackingNo || '').toLowerCase() === lower ||
              pb.shortCodes.some((sc) => sc.toLowerCase() === lower) ||
              (pb.items || []).some((it) => String(it.goodsId || '').toLowerCase() === lower),
          );
          const matchedBatchItem = matchedBatch?.items?.find(
            (it) =>
              String(it.goodsId || '').toLowerCase() === lower ||
              it.shortCode.toLowerCase() === lower,
          );
          const matched = orders.find(
            (o) =>
              o.orderNo.toLowerCase().includes(lower) ||
              getOrderShortCode(o.orderNo).toLowerCase() === lower ||
              (o.trackingNo || '').toLowerCase() === lower ||
              (o.shippingWaybill?.waybillNo || '').toLowerCase() === lower ||
              o.items.some((it) => String(it.goodsId || '').toLowerCase() === lower),
          );
          setShipSearchQuery(clean);
          setScanHistory((prev) => [
            { code: clean, orderNo: matched?.orderNo || matchedBatch?.couponCode, at: new Date().toISOString() },
            ...prev.filter((x) => x.code !== clean).slice(0, 7),
          ]);
          setShipScannerOpen(false);
          if (matchedBatch) {
            setFilterMode('coupon_sort');
            setSelectedSortBatchId(matchedBatch.id);
            setHighlightedSortItemKey(matchedBatchItem?.itemKey || '');
            showToast(
              `تم تحديد القطعة ضمن كوبون ${matchedBatch.couponCode} (حساب ${matchedBatch.accountTag}) ✓`,
              'success',
            );
          } else if (matched) {
            setFilterMode('all');
            setExpandedWaybillId(matched.id);
            showToast(
              `تم العثور على الطلب #${matched.orderNo} (${matched.address.receiverName}) ✓`,
              'success',
            );
          } else {
            showToast(`تم التقاط الباركود: ${clean} (عرض النتائج المطابقة)`, 'info');
          }
        }}
      />
    </div>
  );
};

/** تبويب المسوّق والكتالوج: مشاركة القطع من شي إن إلى كتالوج يمن سيلو مباشرة بتسعير فوري للجنوب أو الشمال */
const AdminCatalogMarketerView: React.FC<{
  catalog: CatalogProduct[];
  cartItems: ReturnType<typeof useSeloo>['cartItems'];
  settings: ReturnType<typeof useSeloo>['settings'];
  authorName: string;
  onSaveProduct: (product: CatalogProduct) => void;
  onToggleProduct: (goodsId: string) => void;
  onDeleteProduct: (goodsId: string) => void;
  discountScanning: boolean;
  discountedGoodsIds: string[];
  onScanDiscounts: (manual?: boolean) => Promise<number>;
  onOpenMarketerBrowser: () => void;
  showToast: ReturnType<typeof useSeloo>['showToast'];
}> = ({
  catalog,
  cartItems,
  settings,
  authorName,
  onSaveProduct,
  onToggleProduct,
  onDeleteProduct,
  discountScanning,
  discountedGoodsIds,
  onScanDiscounts,
  onOpenMarketerBrowser,
  showToast,
}) => {
  const { isOnline, registerRetryAction } = useSeloo();
  const [linkInput, setLinkInput] = useState('');
  const [goodsId, setGoodsId] = useState('');
  const [title, setTitle] = useState('');
  const [promoHeadlineAr, setPromoHeadlineAr] = useState('');
  const [baseSar, setBaseSar] = useState('75');
  const [marginSar, setMarginSar] = useState('10');
  const [region, setRegion] = useState<AppCurrency>('south');
  const [category, setCategory] = useState('فساتين');
  const [brandName, setBrandName] = useState('SHEIN');
  const [badgeAr, setBadgeAr] = useState('الأكثر طلباً');
  const [colorsStr, setColorsStr] = useState('أسود، بيج، أبيض');
  const [sizesStr, setSizesStr] = useState('S، M، L، XL');
  const [variantPrices, setVariantPrices] = useState<Record<string, number>>({});
  const [imageUrl, setImageUrl] = useState('/assets/images/catalog/blazer_set.jpg');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);

  // Inline Final Selling Price & Profit Editor for Existing Catalog Products
  const [editingPriceGoodsId, setEditingPriceGoodsId] = useState<string | null>(() => {
    try {
      const fid = window.sessionStorage.getItem('seloo_marketer_focus_goods_id');
      if (fid) {
        window.sessionStorage.removeItem('seloo_marketer_focus_goods_id');
        return fid;
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [editFinalSarInput, setEditFinalSarInput] = useState('');
  const [editMarginSarInput, setEditMarginSarInput] = useState('');
  const [editDiscountPctInput, setEditDiscountPctInput] = useState('0');

  const startInlinePriceEdit = (p: CatalogProduct) => {
    const curMargin = Math.max(0, p.marketerMarginSar ?? 0);
    setEditingPriceGoodsId(p.goodsId);
    setEditFinalSarInput(String(p.priceSar));
    setEditMarginSarInput(String(curMargin));
    setEditDiscountPctInput(String(p.discountPercent ?? 0));
  };

  useEffect(() => {
    if (!editingPriceGoodsId || editFinalSarInput !== '') return;
    const found = catalog.find((c) => c.goodsId === editingPriceGoodsId);
    if (found) {
      setEditFinalSarInput(String(found.priceSar));
      setEditMarginSarInput(String(Math.max(0, found.marketerMarginSar ?? 0)));
      setEditDiscountPctInput(String(found.discountPercent ?? 0));
    }
  }, [editingPriceGoodsId, editFinalSarInput, catalog]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const customEv = ev as CustomEvent<{ goodsId?: string }>;
      const targetId = customEv.detail?.goodsId;
      if (!targetId) return;
      const found = catalog.find((c) => c.goodsId === targetId);
      if (found) startInlinePriceEdit(found);
    };
    window.addEventListener('seloo:admin-focus-catalog', handler);
    return () => window.removeEventListener('seloo:admin-focus-catalog', handler);
  }, [catalog]);

  const baseNum = Math.max(0, Number(baseSar) || 0);
  const marginNum = Math.max(0, Number(marginSar) || 0);
  const finalSar = roundMoney(baseNum + marginNum, 'sar');
  const activeRate = rateForCurrency(region, settings);
  const finalLocal = roundMoney(finalSar * activeRate, region);
  const profitMarginPct = baseNum > 0 ? Math.round((marginNum / baseNum) * 1000) / 10 : 0;
  const profitLocal = roundMoney(marginNum * activeRate, region);

  const handleExtract = async () => {
    const raw = linkInput.trim();
    if (!raw) {
      showToast('الصق رابط SHEIN أو رابط سلة يمن سيلو أو عدة روابط', 'error');
      return;
    }
    setExtracting(true);
    try {
      // 1) Support Yemen Seloo full-cart URLs (single-click bulk import into catalog!)
      const sharedCartItems = parseFullCartShareUrl(raw);
      if (sharedCartItems && sharedCartItems.length > 0) {
        sharedCartItems.forEach((ci, idx) => {
          const unitSar = roundMoney(Math.max(1, ci.sourcePrice || baseNum) + marginNum, 'sar');
          const resolvedProdUrl = ci.sourceUrl || `https://m.shein.com/ar/pdsearch/${ci.goodsId}/`;
          const classified = classifyImportedProduct(ci.title, resolvedProdUrl, category);
          onSaveProduct({
            goodsId: ci.goodsId || `${Date.now()}_${idx}`,
            titleAr: ci.title,
            categoryAr: classified.categoryAr,
            brandName: classified.brandName,
            priceSar: unitSar,
            imageUrl: ci.imageUrl || '/assets/images/catalog/dress.jpg',
            colors: ci.color ? [ci.color, 'أسود'] : ['أسود', 'بيج'],
            sizes: ci.size ? [ci.size, 'M', 'L'] : ['S', 'M', 'L'],
            productUrl: resolvedProdUrl,
            isManual: true,
            active: true,
            pricingRegion: region,
            exchangeRateUsed: activeRate,
            publishedLocalPrice: roundMoney(unitSar * activeRate, region),
            marketerMarginSar: marginNum,
            badgeAr: badgeAr || undefined,
            promoHeadlineAr: promoHeadlineAr.trim() || undefined,
            addedByName: authorName,
            addedAt: new Date().toISOString(),
          });
        });
        setLinkInput('');
        showToast(`تم استيراد ونشر ${sharedCartItems.length} منتجات من رابط السلة في الكتالوج ✓`, 'success');
        return;
      }

      // 2) Support multiple newline-separated SHEIN links (fast parallel batch extraction)
      const lines = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /https?:\/\/[^\s]+/i.test(l) || /\b\d{6,12}\b/.test(l));
      if (lines.length > 1) {
        const batchResults = await fetchSheinProductsBatch(lines, false);
        let importedCount = 0;
        batchResults.forEach((res) => {
          const prod = res.ok ? res.product : undefined;
          if (!prod || !prod.goodsId) return;
          const unitSar = roundMoney(Math.max(1, Number(prod.priceSar || baseNum)) + marginNum, 'sar');
          const batchTitle = prod.titleAr || `منتج #${prod.goodsId}`;
          const batchUrl = prod.productUrl || `https://m.shein.com/ar/pdsearch/${prod.goodsId}/`;
          const classified = classifyImportedProduct(batchTitle, batchUrl, category);
          onSaveProduct({
            goodsId: prod.goodsId,
            titleAr: batchTitle,
            categoryAr: classified.categoryAr,
            brandName: classified.brandName,
            priceSar: unitSar,
            variantPrices: prod.variantPrices,
            imageUrl: prod.imageUrl || '/assets/images/catalog/dress.jpg',
            colors: prod.colors && prod.colors.length > 0 ? prod.colors : ['أسود', 'بيج'],
            sizes: prod.sizes && prod.sizes.length > 0 ? prod.sizes : ['S', 'M', 'L'],
            productUrl: batchUrl,
            isManual: true,
            active: true,
            pricingRegion: region,
            exchangeRateUsed: activeRate,
            publishedLocalPrice: roundMoney(unitSar * activeRate, region),
            marketerMarginSar: marginNum,
            badgeAr: badgeAr || undefined,
            promoHeadlineAr: promoHeadlineAr.trim() || undefined,
            addedByName: authorName,
            addedAt: new Date().toISOString(),
          });
          importedCount++;
        });
        if (importedCount > 0) {
          setLinkInput('');
          showToast(`تم استيراد ونشر ${importedCount} منتجات دفعة واحدة بسرعة ✓`, 'success');
          return;
        }
      }

      const hasUrlOrId = /https?:\/\/[^\s]+/i.test(raw) || /\b\d{6,12}\b/.test(raw);
      if (hasUrlOrId) {
        const res = await fetch('/api/shein-product', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: raw }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          product?: {
            goodsId?: string;
            titleAr?: string;
            title?: string;
            imageUrl?: string;
            priceSar?: number;
            variantPrices?: Record<string, number>;
            colors?: string[];
            sizes?: string[];
            productUrl?: string;
          };
        };
        if (res.ok && data.ok && data.product) {
          if (data.product.goodsId) setGoodsId(data.product.goodsId);
          const resolvedTitle = data.product.titleAr || data.product.title || '';
          if (resolvedTitle) {
            setTitle(resolvedTitle);
            const classified = classifyImportedProduct(
              resolvedTitle,
              data.product.productUrl || raw,
              category,
            );
            setCategory(classified.categoryAr);
            setBrandName(classified.brandName);
          }
          if (data.product.priceSar && data.product.priceSar > 0) {
            setBaseSar(String(data.product.priceSar));
          }
          if (data.product.variantPrices) setVariantPrices(data.product.variantPrices);
          if (data.product.imageUrl) setImageUrl(data.product.imageUrl);
          if (data.product.colors && data.product.colors.length > 0) {
            setColorsStr(data.product.colors.join('، '));
          }
          if (data.product.sizes && data.product.sizes.length > 0) {
            setSizesStr(data.product.sizes.join('، '));
          }
          if (data.product.productUrl) setLinkInput(data.product.productUrl);
          showToast(
            data.product.imageUrl || (data.product.priceSar && data.product.priceSar > 0)
              ? `تم سحب بيانات وصورة القطعة #${data.product.goodsId || ''} من SHEIN ✓`
              : `تم التعرف على القطعة #${data.product.goodsId || ''} — أكمل السعر يدوياً إذا حجب المصدر السعر`,
            'success',
          );
          return;
        }
      }
      const fallbackTextTitle = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length >= 6 && !/^https?:\/\//i.test(l) && !/لقد اكتشفت منتجات رائعة/i.test(l));
      const parsed = parseSheinProductUrl(raw);
      if (!parsed && !fallbackTextTitle) {
        showToast('تعذر سحب البيانات تلقائياً — يمكنك الإدخال اليدوي أو اختيار قطعة من السلة', 'error');
        return;
      }
      if (parsed) setGoodsId(parsed.goodsId);
      if (!title.trim()) setTitle(fallbackTextTitle || parsed?.suggestedTitle || '');
      showToast(
        parsed
          ? `تم استخراج رمز القطعة #${parsed.goodsId} — أكمل السعر والصورة أو ارفع صورة من جهازك`
          : 'تم التقاط اسم القطعة من النص — أكمل السعر والصورة',
        'info',
      );
    } catch {
      const parsed = parseSheinProductUrl(raw);
      if (parsed) {
        setGoodsId(parsed.goodsId);
        if (!title.trim()) setTitle(parsed.suggestedTitle);
        showToast(`تم استخراج #${parsed.goodsId} محلياً`, 'info');
      } else {
        showToast('تعذر استيراد الرابط تلقائياً', 'error');
      }
    } finally {
      setExtracting(false);
    }
  };

  const handlePickFromCart = (item: (typeof cartItems)[number]) => {
    const resolvedUrl = item.sourceUrl || `https://m.shein.com/ar/pdsearch/${item.goodsId}/`;
    const classified = classifyImportedProduct(item.title, resolvedUrl, category);
    setLinkInput(resolvedUrl);
    setGoodsId(item.goodsId);
    setTitle(item.title);
    setCategory(classified.categoryAr);
    setBrandName(classified.brandName);
    if (item.sourcePrice > 0) setBaseSar(String(item.sourcePrice));
    if (item.variantPrices) setVariantPrices(item.variantPrices);
    if (item.imageUrl) setImageUrl(item.imageUrl);
    if (item.color) setColorsStr(item.color);
    if (item.size) setSizesStr(item.size);
    showToast('تم تعبئة الحقول وتصنيف القطعة تلقائياً من السلة ✓', 'success');
  };

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || finalSar <= 0) {
      showToast('أدخل اسم القطعة والسعر بالريال السعودي', 'error');
      return;
    }
    const gid = goodsId.trim() || String(Date.now()).slice(-8);
    const colors = colorsStr
      .split(/[،,]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const sizes = sizesStr
      .split(/[،,]/)
      .map((x) => x.trim())
      .filter(Boolean);

    const resolvedProdUrl = linkInput.trim() || `https://m.shein.com/ar/pdsearch/${gid}/`;
    const classified = classifyImportedProduct(title.trim(), resolvedProdUrl, category);
    onSaveProduct({
      goodsId: gid,
      titleAr: title.trim(),
      categoryAr: category || classified.categoryAr,
      brandName: brandName.trim() || classified.brandName,
      priceSar: finalSar,
      variantPrices: Object.keys(variantPrices).length > 0 ? variantPrices : undefined,
      imageUrl: imageUrl.trim() || '/assets/images/catalog/dress.jpg',
      colors: colors.length > 0 ? colors : ['أسود', 'بيج'],
      sizes: sizes.length > 0 ? sizes : ['S', 'M', 'L'],
      productUrl: resolvedProdUrl,
      isManual: true,
      active: true,
      pricingRegion: region,
      exchangeRateUsed: activeRate,
      publishedLocalPrice: finalLocal,
      marketerMarginSar: marginNum,
      badgeAr: badgeAr || undefined,
      promoHeadlineAr: promoHeadlineAr.trim() || undefined,
      addedByName: authorName,
      addedAt: new Date().toISOString(),
    });

    setLinkInput('');
    setGoodsId('');
    setTitle('');
    setPromoHeadlineAr('');
    setVariantPrices({});
  };

  const discountedProducts = catalog.filter((p) => discountedGoodsIds.includes(p.goodsId));

  return (
    <div className="space-y-4">
      {/* تنبيهات خصومات المسوّق + فحص الكتالوج */}
      <div className="rounded-2xl border border-amber-300 bg-gradient-to-l from-amber-50 to-white p-4 shadow-xs space-y-2.5 dark:border-amber-700/60 dark:from-amber-950/35 dark:to-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-xs font-black text-amber-950 dark:text-amber-100">
                تنبيهات الخصومات على كتالوج المسوّق ({discountedProducts.length})
              </h3>
              <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                افحص خصومات شي إن على منتجات الكتالوج ليصلك إشعار فوري وتتمكن من تحديث أسعار البيع بسرعة.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={discountScanning}
            onClick={() => void onScanDiscounts(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-amber-700 disabled:opacity-60"
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>{discountScanning ? 'جاري فحص الخصومات...' : 'فحص خصومات الكتالوج الآن'}</span>
          </button>
        </div>

        {discountedProducts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {discountedProducts.map((dp) => (
              <button
                key={dp.goodsId}
                type="button"
                onClick={() => startInlinePriceEdit(dp)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800/60 dark:bg-[#1B1536] dark:text-rose-300"
              >
                <span>
                  خصم {dp.discountPercent || ''}% · {dp.titleAr}
                </span>
                <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-black text-white">
                  تحديث السعر
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={handlePublish}
        className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
              مشاركة قطعة من SHEIN إلى كتالوج يمن سيلو مباشرة
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
              الصق رابط SHEIN ثم اختر «الجنوب» أو «الشمال» ليُضرب السعر تلقائياً بسعر الصرف وتُنشر القطعة في الكتالوج فوراً.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenMarketerBrowser}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
          >
            <Globe className="h-4 w-4" />
            <span>فتح صفحة شي إن ويب للمسوّق</span>
          </button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <textarea
            rows={2}
            value={linkInput}
            onChange={(e) => setLinkInput(e.target.value)}
            placeholder="الصق رابط SHEIN أو نص المشاركة الكامل (بما في ذلك onelink.shein.com) أو رمز Goods ID"
            className="flex-1 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <button
            type="button"
            onClick={() => {
              if (!isOnline) {
                registerRetryAction('استيراد قطعة للكتالوج', handleExtract);
                showToast('لا يوجد اتصال بالإنترنت للاستيراد من الخادم', 'error');
                return;
              }
              void handleExtract();
            }}
            disabled={extracting || !isOnline}
            className="shrink-0 rounded-xl border border-[#7C3AED] px-3.5 py-2.5 text-xs font-extrabold text-[#7C3AED] hover:bg-[#FAF7FF] disabled:opacity-50 disabled:cursor-not-allowed dark:border-[#5B2EFF] dark:text-[#C4B5FD]"
          >
            {extracting
              ? 'جاري الجلب...'
              : !isOnline
              ? 'استيراد (بلا إنترنت)'
              : 'استيراد من شي إن'}
          </button>
        </div>

        {cartItems.length > 0 && (
          <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-2.5 dark:border-[#342370] dark:bg-[#1B1536]">
            <div className="mb-1.5 text-[11px] font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
              حل سريع: استيراد فوري من السلة الحالية:
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {cartItems.map((ci) => (
                <button
                  key={ci.lineId}
                  type="button"
                  onClick={() => handlePickFromCart(ci)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#DCE3E0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1B1F1D] hover:border-[#7C3AED] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                >
                  {ci.imageUrl && (
                    <img
                      src={sheinProxyImageUrl(ci.imageUrl)}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded object-cover"
                    />
                  )}
                  <span className="max-w-[140px] truncate">{ci.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="اسم القطعة بالعربية *"
            required
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs sm:col-span-2 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <input
            type="text"
            value={goodsId}
            onChange={(e) => setGoodsId(e.target.value)}
            placeholder="Goods ID (اختياري)"
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <input
            type="text"
            value={promoHeadlineAr}
            onChange={(e) => setPromoHeadlineAr(e.target.value)}
            placeholder="عنوان ترويجي مختصر للمنتج (اختياري — مثال: شحن سريع قبل العيد)"
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs sm:col-span-3 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              سعر القطعة في شي إن (SAR)
            </label>
            <input
              type="number"
              step="0.5"
              value={baseSar}
              onChange={(e) => setBaseSar(e.target.value)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              هامش المسوّق (SAR)
            </label>
            <input
              type="number"
              step="0.5"
              value={marginSar}
              onChange={(e) => setMarginSar(e.target.value)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                التصنيف
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-[#DCE3E0] px-2 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              >
                {['فساتين', 'حقائب', 'أحذية', 'أطقم', 'رجالي', 'إكسسوارات', 'هوديات', 'منزل وجمال'].map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ),
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                الشارة
              </label>
              <select
                value={badgeAr}
                onChange={(e) => setBadgeAr(e.target.value)}
                className="w-full rounded-xl border border-[#DCE3E0] px-2 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              >
                <option value="الأكثر طلباً">الأكثر طلباً</option>
                <option value="عرض خاص">عرض خاص</option>
                <option value="جديد">جديد</option>
                <option value="">بدون شارة</option>
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <input
            type="text"
            value={colorsStr}
            onChange={(e) => setColorsStr(e.target.value)}
            placeholder="الألوان (مثال: أسود، أبيض)"
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <input
            type="text"
            value={sizesStr}
            onChange={(e) => setSizesStr(e.target.value)}
            placeholder="المقاسات (مثال: S، M، L)"
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="رابط الصورة أو ارفع من الجهاز"
              dir="ltr"
              className="min-w-0 flex-1 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#7C3AED] px-2.5 py-2 text-[11px] font-bold text-[#7C3AED] hover:bg-[#FAF7FF] dark:border-[#5B2EFF] dark:text-[#C4B5FD]">
              <Camera className="h-3.5 w-3.5" />
              <span>رفع</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setImageUrl(reader.result);
                  };
                  reader.readAsDataURL(file);
                }}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 space-y-3 dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold dark:text-[#F5F3FF]">
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              حاسبة هامش الربح المتوقع وتعديل سعر البيع النهائي:
            </span>
            <span className="rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              نسبة الربح: {profitMarginPct}% ({marginNum.toFixed(2)} ر.س)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E9D5FF] bg-white p-2.5 dark:border-[#2D2354] dark:bg-[#130F24]">
              <label className="block text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                تعديل سعر البيع النهائي (SAR)
              </label>
              <input
                type="number"
                step="0.5"
                min={baseNum}
                value={finalSar}
                onChange={(e) => {
                  const targetFinal = Math.max(baseNum, Number(e.target.value) || 0);
                  setMarginSar(String(roundMoney(Math.max(0, targetFinal - baseNum), 'sar')));
                }}
                className="mt-1 w-full rounded-lg border border-[#DCE3E0] px-2.5 py-1.5 text-xs font-black text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
              />
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 dark:border-emerald-800/50 dark:bg-emerald-950/30">
              <div className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                الربح المتوقع للقطعة
              </div>
              <div className="mt-1 text-sm font-black text-emerald-700 tabular-nums dark:text-emerald-200">
                {formatMoney(profitLocal, region)}
              </div>
              <div className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80 tabular-nums">
                ({marginNum.toFixed(2)} SAR)
              </div>
            </div>
            <div className="rounded-xl border border-[#E9D5FF] bg-white p-2.5 dark:border-[#2D2354] dark:bg-[#130F24]">
              <div className="text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                العلامة التجارية (تصنيف تلقائي)
              </div>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="SHEIN / SHEGLAM / DAZY..."
                className="mt-1 w-full rounded-lg border border-[#DCE3E0] px-2.5 py-1.5 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-xs font-extrabold dark:text-[#F5F3FF]">
            <span className="inline-flex items-center gap-1.5">
              <Globe className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
              تسعير فوري حسب المنطقة (ربح 10 قطع ≈ {formatMoney(profitLocal * 10, region)}):
            </span>
            <span className="text-[#7C3AED] dark:text-[#C4B5FD]">
              الإجمالي SAR: {finalSar.toFixed(2)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(['south', 'north', 'usd', 'sar'] as AppCurrency[]).map((reg) => {
              const rRate = rateForCurrency(reg, settings);
              const val = roundMoney(finalSar * rRate, reg);
              const active = region === reg;
              return (
                <button
                  key={reg}
                  type="button"
                  onClick={() => setRegion(reg)}
                  className={`rounded-xl border p-2.5 text-right transition ${
                    active
                      ? 'border-[#7C3AED] bg-white ring-1 ring-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#211746]'
                      : 'border-gray-200 bg-white/70 dark:border-[#2D2354] dark:bg-[#130F24]'
                  }`}
                >
                  <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    {CURRENCY_META[reg].labelAr} (×{rRate})
                  </div>
                  <div className="mt-1 text-sm font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                    {formatMoney(val, reg)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          className="w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
        >
          اعتماد السعر ({formatMoney(finalLocal, region)}) ونشر في كتالوج يمن سيلو
        </button>
      </form>

      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <h4 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          منتجات كتالوج يمن سيلو ({catalog.length})
        </h4>
        <div className="divide-y divide-gray-100 dark:divide-[#2D2354]">
          {catalog.map((p) => {
            const isEditingThis = editingPriceGoodsId === p.goodsId;
            const curMargin = Math.max(0, p.marketerMarginSar ?? 0);
            const baseCostEstimate = Math.max(0, roundMoney(p.priceSar - curMargin, 'sar'));
            const editFinalNum = Math.max(1, Number(editFinalSarInput) || p.priceSar);
            const editMarginNum = Math.max(0, Number(editMarginSarInput) || 0);
            const editDiscPct = Math.max(0, Math.min(90, Number(editDiscountPctInput) || 0));
            const itemRegion = p.pricingRegion || region;
            const itemRate = rateForCurrency(itemRegion, settings);
            const expectedProfitLocal = roundMoney(editMarginNum * itemRate, itemRegion);

            return (
              <div key={p.goodsId} className="py-2.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={sheinProxyImageUrl(p.imageUrl)}
                      alt={p.titleAr}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {p.titleAr}
                        </span>
                        {p.brandName && (
                          <span className="rounded bg-[#FAF7FF] px-1.5 py-0.5 text-[10px] font-black text-[#7C3AED] dark:bg-[#211746] dark:text-[#C4B5FD]">
                            {p.brandName}
                          </span>
                        )}
                        {p.discountPercent && p.discountPercent > 0 && (
                          <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                            خصم {p.discountPercent}%
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        #{p.goodsId} · {p.categoryAr} · {p.priceSar} ر.س (هامش المسوّق: {curMargin} ر.س · جنوب:{' '}
                        {formatMoney(p.priceSar * settings.rateSouth, 'south')} · شمال:{' '}
                        {formatMoney(p.priceSar * settings.rateNorth, 'north')})
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        isEditingThis ? setEditingPriceGoodsId(null) : startInlinePriceEdit(p)
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold ${
                        isEditingThis
                          ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                          : 'border-[#E9D5FF] bg-white text-[#5B21B6] hover:bg-[#FAF7FF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]'
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{isEditingThis ? 'إغلاق التعديل' : 'تعديل السعر / الهامش'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const msg = `✨ *${p.titleAr}*\n💰 الجنوب: ${formatMoney(
                          p.priceSar * settings.rateSouth,
                          'south',
                        )}\n💰 الشمال: ${formatMoney(
                          p.priceSar * settings.rateNorth,
                          'north',
                        )}\n🔗 ${p.productUrl}`;
                        navigator.clipboard?.writeText(msg);
                        setCopiedId(p.goodsId);
                        showToast('تم نسخ إعلان القطعة ✓', 'success');
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] px-2.5 py-1 font-bold text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                    >
                      {copiedId === p.goodsId ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      نسخ إعلان
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const baseOrig =
                          p.originalPriceSar && p.originalPriceSar > p.priceSar
                            ? p.originalPriceSar
                            : p.priceSar;
                        const discountedSar = roundMoney(Math.max(1, p.priceSar * 0.85), 'sar');
                        const pct = Math.max(
                          1,
                          Math.round(((baseOrig - discountedSar) / baseOrig) * 100),
                        );
                        const rRate = rateForCurrency(p.pricingRegion || 'south', settings);
                        onSaveProduct({
                          ...p,
                          originalPriceSar: baseOrig,
                          discountPercent: pct,
                          priceSar: discountedSar,
                          publishedLocalPrice: roundMoney(
                            discountedSar * rRate,
                            p.pricingRegion || 'south',
                          ),
                          badgeAr: `خصم ${pct}%`,
                        });
                        showToast(`تم تطبيق خصم ${pct}% على «${p.titleAr}» وإشعار المتابعين ✓`, 'success');
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      خصم 15%
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleProduct(p.goodsId)}
                      className={`rounded-lg px-2.5 py-1 font-bold ${
                        p.active
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-gray-100 text-gray-500 dark:bg-[#1B1536] dark:text-[#7D72A3]'
                      }`}
                    >
                      {p.active ? 'ظاهر' : 'مخفي'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProduct(p.goodsId)}
                      className="rounded-lg border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50 dark:border-red-700/60 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditingThis && (
                  <div className="rounded-xl border border-[#7C3AED]/40 bg-[#FAF7FF] p-3 space-y-2.5 dark:border-[#5B2EFF]/50 dark:bg-[#1B1536]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-[#5B21B6] dark:text-[#DDD6FE]">
                        تحديث سعر البيع النهائي وحساب هامش الربح — {p.titleAr}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        الربح المتوقع: {editMarginNum.toFixed(2)} ر.س ({formatMoney(expectedProfitLocal, itemRegion)})
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          سعر البيع النهائي الجديد (SAR)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          value={editFinalSarInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditFinalSarInput(val);
                            const num = Number(val);
                            if (Number.isFinite(num) && num >= baseCostEstimate) {
                              setEditMarginSarInput(
                                String(roundMoney(num - baseCostEstimate, 'sar')),
                              );
                            }
                          }}
                          className="w-full rounded-lg border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs font-black text-[#7C3AED] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          هامش ربح المسوّق (SAR)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={editMarginSarInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditMarginSarInput(val);
                            const mNum = Math.max(0, Number(val) || 0);
                            setEditFinalSarInput(
                              String(roundMoney(baseCostEstimate + mNum, 'sar')),
                            );
                          }}
                          className="w-full rounded-lg border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs font-bold dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          نسبة الخصم % (اختياري)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="90"
                          value={editDiscPct}
                          onChange={(e) => setEditDiscountPctInput(e.target.value)}
                          className="w-full rounded-lg border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs font-bold dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                        السعر للعميل ({CURRENCY_META[itemRegion].labelAr}):{' '}
                        <strong className="text-[#7C3AED] dark:text-[#C4B5FD]">
                          {formatMoney(editFinalNum * itemRate, itemRegion)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const baseOrig =
                            editDiscPct > 0
                              ? p.originalPriceSar && p.originalPriceSar > editFinalNum
                                ? p.originalPriceSar
                                : roundMoney(editFinalNum / Math.max(0.1, 1 - editDiscPct / 100), 'sar')
                              : undefined;
                          onSaveProduct({
                            ...p,
                            priceSar: editFinalNum,
                            marketerMarginSar: editMarginNum,
                            publishedLocalPrice: roundMoney(editFinalNum * itemRate, itemRegion),
                            exchangeRateUsed: itemRate,
                            discountPercent: editDiscPct > 0 ? editDiscPct : undefined,
                            originalPriceSar: baseOrig,
                            badgeAr: editDiscPct > 0 ? `خصم ${editDiscPct}%` : p.badgeAr,
                          });
                          setEditingPriceGoodsId(null);
                          showToast(`تم تحديث سعر «${p.titleAr}» في الكتالوج بنجاح ✓`, 'success');
                        }}
                        className="rounded-xl bg-[#7C3AED] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                      >
                        حفظ وتحديث السعر في الكتالوج ✓
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** إدارة الفريق وتوزيع الأدوار — محصورة بالمدير العام الرئيسي فقط */
const AdminTeamRolesView: React.FC<{
  isPrimaryManager: boolean;
  members: TeamMember[];
  onUpdateRole: (uid: string, role: UserRole) => void;
  onAddMember: (p: { name?: string; email: string; phone?: string; role: UserRole }) => void;
  onRemoveMember: (uid: string) => void;
}> = ({ isPrimaryManager, members, onUpdateRole, onAddMember, onRemoveMember }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('support');

  if (!isPrimaryManager) {
    return (
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center space-y-2 dark:border-amber-700/60 dark:bg-amber-950/30">
        <Lock className="mx-auto h-8 w-8 text-amber-700 dark:text-amber-300" />
        <h3 className="text-sm font-black text-amber-900 dark:text-amber-200">
          توزيع الأدوار مقصور على المدير العام الرئيسي فقط
        </h3>
        <p className="text-xs text-amber-800 dark:text-amber-300">
          لا يمكن للحسابات المشتركة أو حسابات الموظفين منح أو سحب الصلاحيات. الحساب الرئيسي المصرّح له هو{' '}
          <span dir="ltr" className="font-bold">
            {PRIMARY_MANAGER_EMAILS.join(' · ')}
          </span>
        </p>
      </div>
    );
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    onAddMember({ name: name.trim(), email: email.trim(), phone: phone.trim(), role });
    setName('');
    setEmail('');
    setPhone('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#7C3AED]/30 bg-[#FAF7FF] p-4 space-y-1 dark:border-[#5B2EFF]/40 dark:bg-[#1B1536]">
        <div className="flex items-center gap-2 text-sm font-black text-[#5B21B6] dark:text-[#DDD6FE]">
          <ShieldAlert className="h-4 w-4" />
          حوكمة الأدوار بالبريد الإلكتروني (المدير الرئيسي فقط)
        </div>
        <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
          فقط المدير الرئيسي ({PRIMARY_MANAGER_EMAILS.join(' · ')}) يملك صلاحية إضافة البريد الإلكتروني وتعيين دوره
          (مدير / موظف دعم / مسوّق / محاسب / شحن / مستخدم عادي) أو حذفه. تم إلغاء أي منح تلقائي لبريد التواصل القديم.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
      >
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          <UserPlus className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
          إضافة بريد إلكتروني جديد إلى قاعدة بيانات الإدارة
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              البريد الإلكتروني الجديد *
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              dir="ltr"
              required
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              الدور *
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              {(
                ['manager', 'support', 'marketer', 'accounting', 'shipping', 'courier', 'customer'] as UserRole[]
              ).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              الاسم (اختياري)
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم الموظف"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="رقم الهاتف (اختياري)"
            dir="ltr"
            className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none sm:w-56 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <button
            type="submit"
            className="rounded-xl bg-[#7C3AED] px-5 py-2 text-xs font-extrabold text-white transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
          >
            إضافة إلى قاعدة بيانات الإدارة ✓
          </button>
        </div>
      </form>

      {/* Structured Employee Table: Email | Role | Delete */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="border-b border-gray-100 px-4 py-3 dark:border-[#2D2354]">
          <h4 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            جدول الموظفين والحسابات المعينة ({members.length})
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-gray-100 bg-[#FAF7FF] text-[11px] font-black text-[#5B21B6] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                <th className="px-4 py-3">البريد الإلكتروني</th>
                <th className="px-4 py-3">الدور</th>
                <th className="px-4 py-3 text-center">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#2D2354]">
              {members.map((m) => (
                <tr
                  key={m.uid}
                  className="transition hover:bg-[#FAF7FF]/60 dark:hover:bg-[#1B1536]/60"
                >
                  <td className="px-4 py-3 align-middle">
                    <div className="font-mono text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]" dir="ltr">
                      {m.email}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                      <span>{m.name}</span>
                      {m.phone && <span dir="ltr">· {m.phone}</span>}
                      {m.isPrimaryManager && (
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${T.brandBadge}`}>
                          المدير الرئيسي
                        </span>
                      )}
                      {m.isSharedAccount && (
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          حساب مشترك مقيّد
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <select
                      value={m.role}
                      disabled={m.isPrimaryManager}
                      onChange={(e) => onUpdateRole(m.uid, e.target.value as UserRole)}
                      aria-label={`دور ${m.email}`}
                      className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-60 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    >
                      {(
                        ['manager', 'support', 'marketer', 'accounting', 'shipping', 'courier', 'customer'] as UserRole[]
                      ).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-center align-middle">
                    {m.isPrimaryManager ? (
                      <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                        محمي
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRemoveMember(m.uid)}
                        title="حذف البريد وسحب صلاحياته"
                        className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const AdminSettingsView: React.FC<{
  settings: ReturnType<typeof useSeloo>['settings'];
  coupons: ReturnType<typeof useSeloo>['coupons'];
  catalog: ReturnType<typeof useSeloo>['catalog'];
  onSaveSettings: ReturnType<typeof useSeloo>['updateSettings'];
  onSaveCoupon: ReturnType<typeof useSeloo>['saveCoupon'];
  onToggleCoupon: ReturnType<typeof useSeloo>['toggleCoupon'];
  onSaveProduct: ReturnType<typeof useSeloo>['saveCatalogProduct'];
  onToggleProduct: ReturnType<typeof useSeloo>['toggleCatalogProduct'];
}> = ({
  settings,
  coupons,
  onSaveSettings,
  onSaveCoupon,
  onToggleCoupon,
}) => {
  const [form, setForm] = useState(settings);
  const [couponCode, setCouponCode] = useState('');
  const [couponValue, setCouponValue] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'fixedSar'>('percent');
  const [couponMinOrderSar, setCouponMinOrderSar] = useState('0');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(form);
  };

  const handleAddCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(couponValue);
    if (!couponCode.trim() || !Number.isFinite(val) || val <= 0) return;
    const minSar = Math.max(0, Number(couponMinOrderSar) || 0);
    onSaveCoupon({
      code: couponCode.trim().toUpperCase(),
      type: couponType,
      value: val,
      minOrderSar: minSar,
      active: true,
    });
    setCouponCode('');
    setCouponValue('');
    setCouponMinOrderSar('0');
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSaveSettings} className="space-y-4">
        {/* Card 1: Exchange rates across regions & currencies */}
        <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
          <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
            1. أسعار الصرف حسب المنطقة والعملات (الشمال والجنوب والدولار)
          </h3>
          <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
            تُطبَّق هذه الأسعار فوراً في السلة وملخص الطلب والكتالوج وأداة تسعير المسوّق، مع تثبيت سعر يوم الإنشاء للطلبات الآجلة.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Field
              label="صرف السعودي — الشمال (ر.ي / ر.س)"
              value={form.rateNorth}
              step="0.5"
              onChange={(v) => setForm({ ...form, rateNorth: Number(v) || 140 })}
            />
            <Field
              label="صرف السعودي — الجنوب (ر.ي / ر.س)"
              value={form.rateSouth}
              step="0.5"
              onChange={(v) => setForm({ ...form, rateSouth: Number(v) || 413 })}
            />
            <Field
              label="صرف الدولار — الشمال (ر.ي / $)"
              value={form.usdRateNorth}
              step="0.5"
              onChange={(v) => setForm({ ...form, usdRateNorth: Number(v) || 533 })}
            />
            <Field
              label="صرف الدولار — الجنوب (ر.ي / $)"
              value={form.usdRateSouth}
              step="0.5"
              onChange={(v) => setForm({ ...form, usdRateSouth: Number(v) || 1570 })}
            />
            <Field
              label="الدولار مقابل السعودي (ر.س / $)"
              value={form.sarPerUsd}
              step="0.01"
              onChange={(v) => setForm({ ...form, sarPerUsd: Number(v) || 3.75 })}
            />
          </div>
        </div>

        {/* Card 2: Deferred Orders threshold & rules */}
        <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
          <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
            2. حد ونظام الطلبات الآجلة (50%)
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field
              label="حد تفعيل الطلب الآجل (SAR)"
              value={form.deferredThresholdSar}
              onChange={(v) =>
                setForm({ ...form, deferredThresholdSar: Math.max(0, Number(v) || 0) })
              }
            />
            <Field
              label="نسبة الدفعة الأولى المطلوبة (%)"
              value={form.deferredUpfrontPercent}
              onChange={(v) =>
                setForm({
                  ...form,
                  deferredUpfrontPercent: Math.min(90, Math.max(10, Number(v) || 50)),
                })
              }
            />
            <div className="flex items-end pb-1.5">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-2 text-xs font-bold text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]">
                <input
                  type="checkbox"
                  checked={form.deferredEnabled}
                  onChange={(e) => setForm({ ...form, deferredEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#7C3AED]"
                />
                تفعيل الطلبات الآجلة للعملاء
              </label>
            </div>
          </div>
        </div>

        {/* Card 3: Delivery & shipping fees */}
        <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
          <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
            3. رسوم التوصيل والشحن والخدمة
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field
              label="توصيل الشمال (ر.ي شمال)"
              value={form.deliveryFeeNorthLocal}
              onChange={(v) => setForm({ ...form, deliveryFeeNorthLocal: Number(v) || 0 })}
            />
            <Field
              label="توصيل الجنوب (ر.ي جنوب)"
              value={form.deliveryFeeSouthLocal}
              onChange={(v) => setForm({ ...form, deliveryFeeSouthLocal: Number(v) || 0 })}
            />
            <Field
              label="توصيل بالريال السعودي (SAR)"
              value={form.deliveryFeeSarLocal}
              step="0.5"
              onChange={(v) => setForm({ ...form, deliveryFeeSarLocal: Number(v) || 0 })}
            />
            <Field
              label="حد الشحن المجاني (SAR)"
              value={form.freeShippingThresholdSar}
              onChange={(v) => setForm({ ...form, freeShippingThresholdSar: Number(v) || 0 })}
            />
            <Field
              label="رسوم الخدمة (SAR)"
              value={form.serviceFeeSar}
              step="0.01"
              onChange={(v) => setForm({ ...form, serviceFeeSar: Number(v) || 0 })}
            />
            <Field
              label="الشحن لكل قطعة (SAR)"
              value={form.shippingPerPieceSar}
              step="0.1"
              onChange={(v) => setForm({ ...form, shippingPerPieceSar: Number(v) || 0 })}
            />
            <Field
              label="أقل مدة توصيل (أيام)"
              value={form.deliveryMinDays}
              onChange={(v) => setForm({ ...form, deliveryMinDays: Number(v) || 15 })}
            />
            <Field
              label="أقصى مدة توصيل (أيام)"
              value={form.deliveryMaxDays}
              onChange={(v) => setForm({ ...form, deliveryMaxDays: Number(v) || 20 })}
            />
          </div>
          {/* 4. Official shipping waybill defaults */}
          <div className="border-t border-gray-100 pt-3 space-y-2.5 dark:border-[#2D2354]">
            <h4 className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
              4. بيانات المُرسِل في بوليصة شحن المحافظات
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  اسم المُرسِل المعتمد من المدير
                </label>
                <input
                  type="text"
                  value={form.defaultShippingSenderName || ''}
                  onChange={(e) =>
                    setForm({ ...form, defaultShippingSenderName: e.target.value })
                  }
                  placeholder="عبدالله عبدالعالم"
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  رقم هاتف الشركة (يظهر كرقم المُرسِل بالبوليصة)
                </label>
                <input
                  type="text"
                  value={form.supportPhone || ''}
                  onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
                  dir="ltr"
                  placeholder="770518757"
                  className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="rounded-xl bg-[#7C3AED] px-6 py-2.5 text-sm font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            حفظ كافة الأسعار والإعدادات
          </button>
        </div>
      </form>

      {/* Coupons */}
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            أكواد الخصم والكوبون المفتوح (بدون حد أدنى)
          </h3>
          <button
            type="button"
            onClick={() => setCouponMinOrderSar('0')}
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/50 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            بدون حد أدنى (0 ر.س)
          </button>
        </div>
        <form onSubmit={handleAddCoupon} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value)}
            placeholder="الكود (مثال: EID20)"
            className="flex-1 min-w-[120px] rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs uppercase dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
          />
          <select
            value={couponType}
            onChange={(e) => setCouponType(e.target.value as 'percent' | 'fixedSar')}
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          >
            <option value="percent">نسبة %</option>
            <option value="fixedSar">مبلغ ثابت (ر.س)</option>
          </select>
          <input
            type="number"
            value={couponValue}
            onChange={(e) => setCouponValue(e.target.value)}
            placeholder="القيمة"
            className="w-24 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
          />
          <input
            type="number"
            min="0"
            value={couponMinOrderSar}
            onChange={(e) => setCouponMinOrderSar(e.target.value)}
            placeholder="الحد الأدنى (0=مفتوح)"
            title="الحد الأدنى بالريال السعودي (0 = كوبون مفتوح بدون حد أدنى)"
            className="w-36 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
          />
          <button
            type="submit"
            className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-bold text-white dark:bg-[#5B2EFF]"
          >
            إضافة
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {coupons.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => onToggleCoupon(c.code)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                c.active
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-gray-200 bg-gray-100 text-gray-500 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#7D72A3]'
              }`}
            >
              {c.code} ({c.type === 'percent' ? `${c.value}%` : `${c.value} ر.س`}) ·{' '}
              {c.minOrderSar <= 0 ? 'بدون حد أدنى' : `حد أدنى ${c.minOrderSar} ر.س`} ·{' '}
              {c.active ? 'مفعل' : 'موقوف'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const AdminSupportView: React.FC<{
  threads: SupportThread[];
  orders: Order[];
  onSendReply: (params: { threadId: string; text: string; imageUrl?: string }) => void;
  onResolve: (threadId: string) => void;
  onMarkRead: (threadId: string) => void;
  onOpenOrder: (orderId: string) => void;
  queryLogs: SupportQueryLog[];
  suggestions: AiSuggestedFaq[];
  trendSummary: string;
  analyzing: boolean;
  customFaqs: GuideFaqItem[];
  onRunAnalysis: () => Promise<boolean>;
  onPublishSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onRemoveCustomFaq: (id: string) => void;
  simulatorPhoneMode?: boolean;
}> = ({
  threads,
  orders,
  onSendReply,
  onResolve,
  onMarkRead,
  onOpenOrder,
  queryLogs,
  suggestions,
  trendSummary,
  analyzing,
  customFaqs,
  onRunAnalysis,
  onPublishSuggestion,
  onDismissSuggestion,
  onRemoveCustomFaq,
  simulatorPhoneMode = false,
}) => {
  const { isOnline } = useSeloo();
  const [subMode, setSubMode] = useState<'inbox' | 'faq_ai'>('inbox');
  const sortedThreads = useMemo(
    () => [...threads].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    [threads],
  );
  const [selectedId, setSelectedId] = useState<string>(sortedThreads[0]?.id ?? '');
  const [replyText, setReplyText] = useState('');
  const [replyImage, setReplyImage] = useState('');

  const active = useMemo(
    () => sortedThreads.find((t) => t.id === selectedId) ?? sortedThreads[0] ?? null,
    [selectedId, sortedThreads],
  );

  React.useEffect(() => {
    if (active && active.unreadForAgent > 0) {
      onMarkRead(active.id);
    }
  }, [active, onMarkRead]);

  const linkedOrder = useMemo(
    () => (active?.orderId ? orders.find((o) => o.id === active.orderId) ?? null : null),
    [active?.orderId, orders],
  );

  const pendingSuggestions = useMemo(
    () => suggestions.filter((s) => s.status === 'suggested'),
    [suggestions],
  );

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setReplyImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    if (!replyText.trim() && !replyImage) return;
    onSendReply({
      threadId: active.id,
      text: replyText.trim(),
      imageUrl: replyImage || undefined,
    });
    setReplyText('');
    setReplyImage('');
  };

  const quickReplies = [
    'أهلاً بك! نراجع طلبك الآن وسنوافيك بالتحديث فوراً.',
    'تم التحقق من الحوالة وجاري اعتمادها من المحاسبة.',
    'شحنتك في الطريق — يمكنك متابعة رقم التتبع من تفاصيل الطلب.',
  ];

  return (
    <div className="space-y-4">
      {/* Sub-navigation between Live Inbox & AI FAQ Learning (APK underline tabs) */}
      <div className="border-b border-t-subtle bg-t-card rounded-t-2xl px-2">
        <div className="grid grid-cols-2">
          <button
            type="button"
            onClick={() => setSubMode('inbox')}
            className={`relative flex items-center justify-center gap-1.5 py-3 text-xs font-extrabold transition ${
              subMode === 'inbox'
                ? 'text-t-brand-accent'
                : 'text-t-muted hover:text-t-ink'
            }`}
          >
            <span>محادثات العملاء ({sortedThreads.length})</span>
            {subMode === 'inbox' && (
              <span className="absolute bottom-0 inset-x-6 h-0.5 rounded-full bg-t-brand" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubMode('faq_ai')}
            className={`relative flex items-center justify-center gap-1.5 py-3 text-xs font-extrabold transition ${
              subMode === 'faq_ai'
                ? 'text-t-brand-accent'
                : 'text-t-muted hover:text-t-ink'
            }`}
          >
            <span>تحليل الأسئلة المتكررة</span>
            {pendingSuggestions.length > 0 && (
              <span className="rounded-full bg-t-surface-muted px-1.5 py-0.5 text-[10px] font-black tabular-nums text-t-brand-ink">
                {pendingSuggestions.length}
              </span>
            )}
            {subMode === 'faq_ai' && (
              <span className="absolute bottom-0 inset-x-6 h-0.5 rounded-full bg-t-brand" />
            )}
          </button>
        </div>
      </div>

      {subMode === 'faq_ai' ? (
        <div className="space-y-4">
          {/* Header & Trigger */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-4 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  ذكاء الأسئلة المتكررة واقتراحات البحث للعملاء
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
                  يقرأ الذكاء الاصطناعي رسائل العملاء وعبارات بحثهم المتكررة، ثم يصوغ أسئلة وإجابات جاهزة تضاف لدليل ومقترحات التطبيق تلقائياً.
                </p>
              </div>
              <button
                type="button"
                disabled={analyzing || !isOnline}
                onClick={onRunAnalysis}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#7C3AED] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#5B21B6] disabled:opacity-55 disabled:cursor-not-allowed dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
              >
                <Sparkles className="h-4 w-4" />
                {analyzing
                  ? 'جاري تحليل خوارزميات الأسئلة...'
                  : !isOnline
                  ? 'التحليل بالذكاء الاصطناعي (بلا إنترنت)'
                  : 'تحليل أسئلة العملاء بالذكاء الاصطناعي'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
                <div className="text-lg font-black text-[#5B21B6] tabular-nums dark:text-[#C4B5FD]">
                  {queryLogs.length}
                </div>
                <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">استفسار وبحث مسجل</div>
              </div>
              <div className="rounded-xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
                <div className="text-lg font-black text-[#7C3AED] tabular-nums dark:text-[#A78BFA]">
                  {pendingSuggestions.length}
                </div>
                <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">مقترح بانتظار الاعتماد</div>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/50">
                <div className="text-lg font-black text-emerald-700 tabular-nums dark:text-emerald-300">
                  {customFaqs.length}
                </div>
                <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200">منشور في مقترحات العملاء</div>
              </div>
            </div>

            {trendSummary && (
              <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-xs leading-relaxed text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]">
                <span className="font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">ملخص اتجاهات العملاء: </span>
                {trendSummary}
              </div>
            )}
          </div>

          {/* AI Discovered Suggestions */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              الأسئلة المقترحة من الذكاء الاصطناعي ({pendingSuggestions.length})
            </h4>

            {pendingSuggestions.length === 0 ? (
              <div className="rounded-xl bg-[#FAF7FF] p-6 text-center text-xs text-[#6B7671] dark:bg-[#1B1536] dark:text-[#A79CC8]">
                اضغط على «تحليل أسئلة العملاء بالذكاء الاصطناعي» لقراءة الاستفسارات والبحوث المسجلة واستخراج الأسئلة المتكررة المقترحة.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingSuggestions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF]/60 p-4 space-y-2.5 dark:border-[#342370] dark:bg-[#1B1536]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {s.questionAr}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                          <span className="font-bold text-[#5B21B6] dark:text-[#C4B5FD]">
                            تكرار مرصود: {s.frequency} مرات
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>القسم: {GUIDE_STAGE_LABELS[s.stage]}</span>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-[#374151] dark:text-[#D5CEEC]">{s.answerAr}</p>

                    {s.stepsAr.length > 0 && (
                      <ul className="space-y-1 rounded-xl bg-white p-3 text-xs text-[#1B1F1D] border border-gray-100 dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]">
                        {s.stepsAr.map((st, idx) => (
                          <li key={idx}>
                            {idx + 1}) {st}
                          </li>
                        ))}
                      </ul>
                    )}

                    {s.samplePhrases.length > 0 && (
                      <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        <span className="font-bold text-[#374151] dark:text-[#D5CEEC]">صياغات العملاء المرصودة: </span>
                        {s.samplePhrases.join(' · ')}
                      </div>
                    )}

                    {s.rationaleAr && (
                      <div className="text-[11px] text-[#5B21B6] dark:text-[#C4B5FD]">
                        سبب الاقتراح: {s.rationaleAr}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onPublishSuggestion(s.id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        اعتماد ونشر في الدليل والمقترحات
                      </button>
                      <button
                        type="button"
                        onClick={() => onDismissSuggestion(s.id)}
                        className="inline-flex min-h-[40px] items-center rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-bold text-[#6B7671] hover:bg-gray-50 dark:border-[#342370] dark:bg-[#130F24] dark:text-[#A79CC8] dark:hover:bg-[#1E1642]"
                      >
                        تجاهل
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Published AI FAQs */}
          {customFaqs.length > 0 && (
            <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
              <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                المقترحات المعتمدة والمنشورة للعملاء ({customFaqs.length})
              </h4>
              <div className="divide-y divide-gray-100 dark:divide-[#2D2354]">
                {customFaqs.map((faq) => (
                  <div
                    key={faq.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">{faq.questionAr}</div>
                      <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        {GUIDE_STAGE_LABELS[faq.stage]}
                        {faq.frequencyCount ? ` · مرصود ${faq.frequencyCount} مرات` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveCustomFaq(faq.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 dark:border-red-700/60 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      إزالة
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Recorded Query Signals */}
          <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
            <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              أحدث أسئلة وعبارات بحث العملاء المرصودة
            </h4>
            <div className="divide-y divide-gray-100 max-h-60 overflow-y-auto dark:divide-[#2D2354]">
              {[...queryLogs]
                .reverse()
                .slice(0, 12)
                .map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <span className="font-semibold text-[#1B1F1D] truncate dark:text-[#F5F3FF]">{log.text}</span>
                    <span className="shrink-0 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                      {log.source === 'guide_search'
                        ? 'بحث في الدليل'
                        : log.source === 'quick_ask'
                        ? 'سؤال سريع'
                        : 'محادثة الذكي'}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : sortedThreads.length === 0 ? (
        <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
          لا توجد محادثات دعم حالياً.
        </div>
      ) : (
        <div className={`grid grid-cols-1 gap-4 ${simulatorPhoneMode ? '' : 'lg:grid-cols-12'}`}>
          {/* Threads Inbox */}
          <div
            className={`rounded-2xl bg-white p-3 shadow-xs space-y-2 dark:border dark:border-[#2D2354] dark:bg-[#130F24] ${
              simulatorPhoneMode ? '' : 'lg:col-span-4'
            }`}
          >
        <div className="px-1 py-1 text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          محادثات العملاء ({sortedThreads.length})
        </div>
        <div className="space-y-1.5 max-h-[540px] overflow-y-auto">
          {sortedThreads.map((t) => {
            const isSelected = active?.id === t.id;
            const lastMsg = t.messages[t.messages.length - 1];
            const modeText =
              t.mode === 'waiting_agent'
                ? 'بانتظار الرد'
                : t.mode === 'live'
                ? 'محادثة حية'
                : t.mode === 'resolved'
                ? 'مغلقة'
                : 'مع الذكي';
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedId(t.id);
                  onMarkRead(t.id);
                }}
                className={`w-full rounded-xl border p-3 text-right transition ${
                  isSelected
                    ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#5B2EFF] dark:bg-[#1B1536]'
                    : 'border-gray-100 bg-white hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#130F24] dark:hover:bg-[#1B1536]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-t-ink truncate">
                    {t.customerName}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.mode === 'waiting_agent'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : t.mode === 'live'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-t-surface text-t-muted'
                      }`}
                    >
                      {t.mode === 'waiting_agent' ? 'بانتظار موظف' : modeText}
                    </span>
                    {t.unreadForAgent > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-black text-white">
                        {t.unreadForAgent}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#5B21B6] font-bold dark:text-[#C4B5FD]">
                  <span>{t.orderNo || 'استفسار عام'}</span>
                  <span aria-hidden="true" className="text-gray-300 dark:text-[#4B3A88]">·</span>
                  <span className="text-[#6B7671] font-normal dark:text-[#A79CC8]">{formatDateAr(t.updatedAt)}</span>
                </div>
                {lastMsg && (
                  <p className="mt-1 truncate text-[11px] text-[#6B7671] dark:text-[#A79CC8]">{lastMsg.text}</p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Thread Conversation */}
      {active && (
        <div
          className={`flex flex-col overflow-hidden rounded-2xl bg-white shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] ${
            simulatorPhoneMode ? '' : 'lg:col-span-8'
          }`}
        >
          <div className="border-b border-gray-100 p-4 space-y-2.5 dark:border-[#2D2354]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  {active.customerName} ·{' '}
                  <span className="text-xs font-semibold text-[#6B7671] dark:text-[#A79CC8]" dir="ltr">
                    {active.customerPhone}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                  {active.orderNo ? `مرتبط بالطلب ${active.orderNo}` : 'محادثة دعم عامة'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {linkedOrder && (
                  <button
                    type="button"
                    onClick={() => onOpenOrder(linkedOrder.id)}
                    className="min-h-[38px] rounded-xl border border-[#7C3AED] bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#5B21B6] dark:border-[#5B2EFF] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                  >
                    فتح الطلب {linkedOrder.orderNo}
                  </button>
                )}
                {active.mode !== 'resolved' && (
                  <button
                    type="button"
                    onClick={() => onResolve(active.id)}
                    className="min-h-[38px] rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-bold text-[#374151] hover:bg-gray-50 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#D5CEEC] dark:hover:bg-[#231B45]"
                  >
                    إغلاق التذكرة
                  </button>
                )}
              </div>
            </div>

            {active.aiSummary && (
              <div className="flex items-start gap-2 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 text-xs text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-extrabold">ملخص الذكاء الاصطناعي: </span>
                  <span className="text-[#1B1F1D] dark:text-[#F5F3FF]">{active.aiSummary}</span>
                </div>
              </div>
            )}

            {linkedOrder && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-2.5 text-center text-[11px] dark:bg-[#1B1536]">
                <div>
                  <div className="text-[#6B7671] dark:text-[#A79CC8]">الحالة</div>
                  <div className="font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {ORDER_STATUS_META[linkedOrder.status].labelAr}
                  </div>
                </div>
                <div>
                  <div className="text-[#6B7671] dark:text-[#A79CC8]">المدفوع</div>
                  <div className="font-extrabold text-emerald-700 tabular-nums dark:text-emerald-400">
                    {formatMoney(linkedOrder.paidTotalLocal, linkedOrder.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#6B7671] dark:text-[#A79CC8]">المتبقي</div>
                  <div className="font-extrabold text-amber-700 tabular-nums dark:text-amber-300">
                    {formatMoney(linkedOrder.remainingLocal, linkedOrder.currency)}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="h-[340px] overflow-y-auto bg-[#F7F5FB]/50 p-4 space-y-2.5 dark:bg-[#090714]/70">
            {active.messages.map((m) => {
              if (m.sender === 'system') {
                return (
                  <div key={m.id} className="text-center text-[11px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
                    {m.text}
                  </div>
                );
              }
              const isAgent = m.sender === 'agent';
              const isAi = m.sender === 'ai';
              return (
                <div
                  key={m.id}
                  className={`flex ${isAgent ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isAgent
                        ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                        : isAi
                        ? 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]'
                        : 'border border-gray-200 bg-white text-[#1B1F1D] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]'
                    }`}
                  >
                    <div
                      className={`mb-1 flex items-center gap-1.5 text-[10px] font-bold ${
                        isAgent
                          ? 'text-white/80'
                          : isAi
                          ? 'text-[#5B21B6] dark:text-[#C4B5FD]'
                          : 'text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      {isAi ? (
                        <Bot className="h-3 w-3" />
                      ) : isAgent ? (
                        <Headphones className="h-3 w-3" />
                      ) : null}
                      <span>{m.senderName}</span>
                    </div>
                    {m.imageUrl && (
                      <img
                        src={m.imageUrl}
                        alt="مرفق"
                        className="mb-2 max-h-44 rounded-xl object-cover"
                      />
                    )}
                    <p className="whitespace-pre-line">{m.text}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-gray-100 bg-white px-3 py-2 dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {quickReplies.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  onClick={() => setReplyText(qr)}
                  className="whitespace-nowrap shrink-0 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] font-bold text-[#374151] hover:bg-gray-100 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#D5CEEC] dark:hover:bg-[#231B45]"
                >
                  {qr}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSend} className="border-t border-gray-100 bg-white p-3 space-y-2 dark:border-[#2D2354] dark:bg-[#130F24]">
            {replyImage && (
              <div className="flex items-center justify-between rounded-xl bg-[#FAF7FF] p-2 text-xs dark:bg-[#1B1536]">
                <span className="font-bold text-[#5B21B6] dark:text-[#C4B5FD]">صورة مرفقة جاهزة للإرسال</span>
                <button
                  type="button"
                  onClick={() => setReplyImage('')}
                  className="font-bold text-red-600 dark:text-red-400"
                >
                  إزالة
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#DCE3E0] bg-[#FAF7FF] text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                <ImagePlus className="h-5 w-5" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImagePick}
                  className="hidden"
                />
              </label>
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="اكتب رد خدمة العملاء المباشر للعميل..."
                className="min-h-[44px] flex-1 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:placeholder:text-[#7D72A3]"
              />
              <button
                type="submit"
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
              >
                <Send className="h-4 w-4" />
                إرسال الرد
              </button>
            </div>
          </form>
        </div>
      )}
        </div>
      )}
    </div>
  );
};

const Field: React.FC<{
  label: string;
  value: number;
  step?: string;
  onChange: (v: string) => void;
}> = ({ label, value, step = '1', onChange }) => (
  <div>
    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">{label}</label>
    <input
      type="number"
      step={step}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
    />
  </div>
);

const AdminRefundsView: React.FC<{
  orders: Order[];
  settings: ReturnType<typeof useSeloo>['settings'];
  isPrimaryManager: boolean;
  onCreateRefund: ReturnType<typeof useSeloo>['createOrderRefund'];
  onCompleteRefund: ReturnType<typeof useSeloo>['completeOrderRefund'];
  onCancelRefund: ReturnType<typeof useSeloo>['cancelOrderRefund'];
  onDeleteRefund: ReturnType<typeof useSeloo>['managerDeleteRefund'];
  onOpenOrder: (orderId: string) => void;
  showToast: (t: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({
  orders,
  settings,
  isPrimaryManager,
  onCreateRefund,
  onCompleteRefund,
  onCancelRefund,
  onDeleteRefund,
  onOpenOrder,
  showToast,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id ?? '');
  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null,
    [orders, selectedOrderId],
  );

  // Key: `${goodsId}_${idx}` -> selected qty (0 means unselected)
  const [selectedItemQtys, setSelectedItemQtys] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<RefundReason>('out_of_stock');
  const [reasonNote, setReasonNote] = useState('');
  const [settlementMethod, setSettlementMethod] = useState<RefundSettlementMethod>('bank_transfer');
  const [bankOrWalletName, setBankOrWalletName] = useState<string>(REFUND_BANK_PRESETS[0]);
  const [payoutAccountNumber, setPayoutAccountNumber] = useState('');
  const [payoutAccountHolder, setPayoutAccountHolder] = useState('');
  const [transferRefNo, setTransferRefNo] = useState('');
  const [transferProofUrl, setTransferProofUrl] = useState('');
  const [manualAmountLocal, setManualAmountLocal] = useState('');

  const [filterMode, setFilterMode] = useState<'all' | 'open' | 'completed'>('all');
  const [completionDrafts, setCompletionDrafts] = useState<
    Record<
      string,
      {
        bank: string;
        accNo: string;
        holder: string;
        transferRefNo: string;
        proofUrl: string;
        note: string;
      }
    >
  >({});
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [deletingRefund, setDeletingRefund] = useState<{
    orderId: string;
    orderNo: string;
    refundId: string;
    refundRefNo: string;
  } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  useEffect(() => {
    setSelectedItemQtys({});
    setManualAmountLocal('');
    if (selectedOrder) {
      setPayoutAccountHolder(selectedOrder.address.receiverName);
      if (selectedOrder.remainingLocal <= 0 && settlementMethod === 'deduct_remaining') {
        setSettlementMethod('bank_transfer');
      }
    }
  }, [selectedOrder?.id]);

  const computedRefundBreakdown = useMemo(() => {
    if (!selectedOrder) {
      return { lines: [] as RefundedItemLine[], grossSar: 0, couponShareSar: 0, netSar: 0 };
    }
    const lines: RefundedItemLine[] = [];
    let grossTotal = 0;
    let couponShareTotal = 0;
    let netTotal = 0;
    selectedOrder.items.forEach((it, idx) => {
      const key = `${it.goodsId}_${idx}`;
      const qty = selectedItemQtys[key] || 0;
      if (qty > 0) {
        const res = computeNetMissingRefundSar({ order: selectedOrder, item: it, qty });
        grossTotal = roundMoney(grossTotal + res.grossSar, 'sar');
        couponShareTotal = roundMoney(couponShareTotal + res.couponShareSar, 'sar');
        netTotal = roundMoney(netTotal + res.netSar, 'sar');
        const netUnitSar = qty > 0 ? roundMoney(res.netSar / qty, 'sar') : it.unitPriceSar;
        const lineLocal = roundMoney(
          res.netSar * safeExchangeRate(selectedOrder.exchangeRate),
          selectedOrder.currency,
        );
        lines.push({
          goodsId: it.goodsId,
          title: it.title,
          imageUrl: it.imageUrl,
          color: it.color,
          size: it.size,
          qty,
          unitPriceSar: netUnitSar,
          lineLocal,
        });
      }
    });
    return {
      lines,
      grossSar: grossTotal,
      couponShareSar: couponShareTotal,
      netSar: netTotal,
    };
  }, [selectedItemQtys, selectedOrder]);

  const computedSelectedItems = computedRefundBreakdown.lines;
  const autoAmountSar = computedRefundBreakdown.netSar;

  const autoAmountLocal = useMemo(() => {
    if (!selectedOrder) return 0;
    return roundMoney(autoAmountSar * safeExchangeRate(selectedOrder.exchangeRate), selectedOrder.currency);
  }, [autoAmountSar, selectedOrder]);

  const effectiveAmountLocal = useMemo(() => {
    if (!selectedOrder) return 0;
    const n = Number(manualAmountLocal);
    if (manualAmountLocal.trim() && Number.isFinite(n) && n > 0) {
      return roundMoney(n, selectedOrder.currency);
    }
    return autoAmountLocal;
  }, [autoAmountLocal, manualAmountLocal, selectedOrder]);

  const effectiveAmountSar = useMemo(() => {
    if (!selectedOrder) return 0;
    return roundMoney(
      effectiveAmountLocal / safeExchangeRate(selectedOrder.exchangeRate),
      'sar',
    );
  }, [effectiveAmountLocal, selectedOrder]);

  const readImageFile = (file: File, onLoaded: (url: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onLoaded(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) {
      showToast('اختر طلباً أولاً', 'error');
      return;
    }
    if (computedSelectedItems.length === 0) {
      showToast('اختر قطعة واحدة على الأقل للاسترداد', 'error');
      return;
    }
    const created = onCreateRefund({
      orderId: selectedOrder.id,
      reason,
      reasonNote,
      items: computedSelectedItems,
      amountSar: effectiveAmountSar,
      amountLocal: effectiveAmountLocal,
      settlementMethod,
      bankOrWalletName,
      payoutAccountNumber,
      payoutAccountHolder: payoutAccountHolder || selectedOrder.address.receiverName,
      transferRefNo,
      transferProofUrl,
      completeImmediately:
        settlementMethod === 'deduct_remaining' ||
        Boolean(transferRefNo.trim() && transferProofUrl && payoutAccountNumber.trim()),
    });
    if (created) {
      setSelectedItemQtys({});
      setReasonNote('');
      setPayoutAccountNumber('');
      setTransferRefNo('');
      setTransferProofUrl('');
      setManualAmountLocal('');
    }
  };

  const allRefundEntries = useMemo(() => {
    const entries: Array<{ order: Order; refund: OrderRefund }> = [];
    orders.forEach((o) => {
      (o.refunds ?? []).forEach((rf) => {
        entries.push({ order: o, refund: rf });
      });
    });
    return entries
      .filter(({ refund }) => {
        if (filterMode === 'open') {
          return refund.status === 'pending_account' || refund.status === 'ready_to_transfer';
        }
        if (filterMode === 'completed') {
          return refund.status === 'completed';
        }
        return true;
      })
      .sort((a, b) => new Date(b.refund.createdAt).getTime() - new Date(a.refund.createdAt).getTime());
  }, [filterMode, orders]);

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <div className="rounded-2xl bg-white p-4 shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
              إدارة استرداد الأموال للقطع المتعذرة والنافدة من المخازن
            </h2>
            <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
              أنشئ سند استرداد برقم مرجعي تسلسلي (RF) مرتبط برقم الطلب، حدد رقم حساب العميل المسترد
              إليه (أو خصمه من الآجل)، وأرفق إشعار حوالة الاسترداد مع PDF فوري للواتساب.
            </p>
          </div>
          <div className="flex gap-2 text-xs font-extrabold tabular-nums">
            <span className="rounded-xl bg-[#FAF7FF] px-3 py-1.5 text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
              الإجمالي: {orders.reduce((s, o) => s + (o.refunds?.length ?? 0), 0)}
            </span>
            <span className="rounded-xl bg-amber-50 px-3 py-1.5 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              بانتظار التنفيذ:{' '}
              {orders.reduce(
                (s, o) =>
                  s +
                  (o.refunds ?? []).filter(
                    (r) => r.status === 'pending_account' || r.status === 'ready_to_transfer',
                  ).length,
                0,
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Create Refund Form */}
      <form
        onSubmit={handleCreateSubmit}
        className="rounded-2xl bg-white p-4 shadow-xs space-y-4 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
      >
        <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
          إنشاء سند استرداد جديد (RF)
        </h3>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              1. اختر رقم الطلب
            </label>
            <select
              value={selectedOrder?.id ?? ''}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNo} — {o.address.receiverName} ({ORDER_STATUS_META[o.status].labelAr} ·{' '}
                  {formatMoney(o.totalLocal, o.currency)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              2. سبب الاسترداد
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as RefundReason)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              {(Object.keys(REFUND_REASON_LABELS) as RefundReason[]).map((k) => (
                <option key={k} value={k}>
                  {REFUND_REASON_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Item Picker */}
        {selectedOrder && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                3. حدد القطع التي تعذر شحنها أو اكتملت من المخازن ({selectedOrder.items.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, number> = {};
                  selectedOrder.items.forEach((it, idx) => {
                    next[`${it.goodsId}_${idx}`] = it.qty;
                  });
                  setSelectedItemQtys(next);
                }}
                className="text-[11px] font-extrabold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
              >
                تحديد جميع القطع
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {selectedOrder.items.map((it, idx) => {
                const key = `${it.goodsId}_${idx}`;
                const pickedQty = selectedItemQtys[key] || 0;
                const isPicked = pickedQty > 0;
                return (
                  <div
                    key={key}
                    className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition ${
                      isPicked
                        ? 'border-[#7C3AED] bg-[#FAF7FF] dark:border-[#6D44FF] dark:bg-[#1B1536]'
                        : 'border-gray-200 bg-white dark:border-[#2D2354] dark:bg-[#16112B]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isPicked}
                      onChange={(e) =>
                        setSelectedItemQtys((prev) => ({
                          ...prev,
                          [key]: e.target.checked ? it.qty : 0,
                        }))
                      }
                      className="h-4 w-4 accent-[#7C3AED]"
                    />
                    {it.imageUrl ? (
                      <img
                        src={it.imageUrl}
                        alt={it.title}
                        className="h-11 w-11 shrink-0 rounded-lg border border-gray-200 object-cover dark:border-[#2D2354]"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#A78BFA]">
                        <Package className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {it.title}
                      </div>
                      <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        {[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'} ·{' '}
                        {it.unitPriceSar} ر.س للقطعة
                      </div>
                    </div>
                    {isPicked && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          الكمية:
                        </span>
                        <select
                          value={pickedQty}
                          onChange={(e) =>
                            setSelectedItemQtys((prev) => ({
                              ...prev,
                              [key]: Number(e.target.value),
                            }))
                          }
                          className="rounded-lg border border-[#C4B5FD] bg-white px-1.5 py-1 text-xs font-extrabold dark:border-[#4C36A8] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                        >
                          {Array.from({ length: it.qty }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>
                              {n} / {it.qty}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Calculated Amount + Settlement Mode */}
        {selectedOrder && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 md:grid-cols-3 dark:border-[#342370] dark:bg-[#1B1536]">
            <div>
              <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                المبلغ المحسوب تلقائياً (الصافي بعد خصم نصيب الكوبون · بسعر صرف {selectedOrder.exchangeRate})
              </div>
              <div className="mt-1 text-base font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                {formatMoney(effectiveAmountLocal, selectedOrder.currency)}{' '}
                <span className="text-xs font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  ({formatMoney(effectiveAmountSar, 'sar')})
                </span>
              </div>
              {computedRefundBreakdown.couponShareSar > 0 && (
                <div className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  قبل الكوبون {computedRefundBreakdown.grossSar.toFixed(2)} ر.س − نصيب الكوبون{' '}
                  {computedRefundBreakdown.couponShareSar.toFixed(2)} ر.س = صافي الاسترداد{' '}
                  {computedRefundBreakdown.netSar.toFixed(2)} ر.س
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                تعديل مبلغ الاسترداد بالعملة المحلية (اختياري)
              </label>
              <input
                type="number"
                step="any"
                value={manualAmountLocal}
                onChange={(e) => setManualAmountLocal(e.target.value)}
                placeholder={autoAmountLocal ? String(autoAmountLocal) : 'يُحسب من القطع'}
                className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                طريقة تسوية الاسترداد
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSettlementMethod('bank_transfer')}
                  className={`flex-1 rounded-xl border px-2.5 py-2 text-[11px] font-extrabold transition ${
                    settlementMethod === 'bank_transfer'
                      ? 'border-[#7C3AED] bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                      : 'border-[#DCE3E0] bg-white text-[#374151] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#D5CEEC]'
                  }`}
                >
                  تحويل لحساب العميل
                </button>
                <button
                  type="button"
                  disabled={selectedOrder.remainingLocal <= 0}
                  onClick={() => setSettlementMethod('deduct_remaining')}
                  className={`flex-1 rounded-xl border px-2.5 py-2 text-[11px] font-extrabold transition disabled:opacity-45 ${
                    settlementMethod === 'deduct_remaining'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-[#DCE3E0] bg-white text-[#374151] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#D5CEEC]'
                  }`}
                >
                  خصم من المتبقي ({formatMoney(selectedOrder.remainingLocal, selectedOrder.currency)})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Payout Account + Transfer Proof */}
        {settlementMethod === 'bank_transfer' && (
          <div className="space-y-3 rounded-xl border border-gray-200 p-3 dark:border-[#2D2354]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                بيانات الحساب المراد استرداد الأموال إليه (اختياري الآن — أو يملؤه العميل من طلبه):
              </span>
              <div className="flex flex-wrap gap-1">
                {REFUND_BANK_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBankOrWalletName(preset)}
                    className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                      bankOrWalletName === preset
                        ? 'border-[#7C3AED] bg-[#FAF7FF] text-[#5B21B6] dark:border-[#6D44FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]'
                        : 'border-gray-200 bg-white text-[#6B7671] dark:border-[#2D2354] dark:bg-[#16112B] dark:text-[#A79CC8]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
              <input
                type="text"
                value={bankOrWalletName}
                onChange={(e) => setBankOrWalletName(e.target.value)}
                placeholder="البنك / المحفظة المستلمة"
                className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <input
                type="text"
                dir="ltr"
                value={payoutAccountNumber}
                onChange={(e) => setPayoutAccountNumber(e.target.value)}
                placeholder="رقم الحساب المسترد إليه (اتركه فارغاً ليُرسله العميل)"
                className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <input
                type="text"
                value={payoutAccountHolder}
                onChange={(e) => setPayoutAccountHolder(e.target.value)}
                placeholder="اسم صاحب الحساب"
                className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <input
                type="text"
                dir="ltr"
                value={transferRefNo}
                onChange={(e) => setTransferRefNo(e.target.value)}
                placeholder="رقم مرجع حوالة الاسترداد (عند التحويل)"
                className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              <input
                type="text"
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="ملاحظة للمحاسبة والعميل (مثال: نفاد المقاس L من المستودع)"
                className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#7C3AED] bg-[#FAF7FF] px-3 py-2 text-xs font-extrabold text-[#5B21B6] dark:border-[#6D44FF] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                <ImagePlus className="h-4 w-4" />
                {transferProofUrl
                  ? 'تم إرفاق صورة إشعار حوالة الاسترداد ✓ (تغيير)'
                  : 'إرفاق صورة إشعار حوالة الاسترداد (اختياري الآن)'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) readImageFile(file, setTransferProofUrl);
                  }}
                  className="hidden"
                />
              </label>
            </div>
            {transferProofUrl && (
              <img
                src={transferProofUrl}
                alt="إشعار حوالة الاسترداد"
                className="h-28 w-full rounded-xl border border-gray-200 object-cover dark:border-[#2D2354]"
              />
            )}
          </div>
        )}

        <button
          type="submit"
          className="w-full rounded-xl bg-[#7C3AED] py-2.5 text-xs font-black text-white shadow-xs transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D44FF]"
        >
          {settlementMethod === 'deduct_remaining'
            ? 'إنشاء سند الاسترداد وخصمه من المتبقي على الطلب الآجل ✓'
            : transferRefNo && transferProofUrl && payoutAccountNumber
            ? 'إصدار سند الاسترداد واعتماد التحويل وإشعار العميل ✓'
            : payoutAccountNumber
            ? 'إصدار سند الاسترداد (RF) وإحالته للتحويل ✓'
            : 'إصدار سند الاسترداد (RF) وطلب رقم حساب العميل ✓'}
        </button>
      </form>

      {/* Filter & Refunds Queue */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { key: 'all', label: 'كل سندات الاسترداد' },
            { key: 'open', label: 'قيد الانتظار / التحويل' },
            { key: 'completed', label: 'مكتمل ✓' },
          ] as const
        ).map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilterMode(f.key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              filterMode === f.key
                ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                : 'border border-gray-200 bg-white text-[#374151] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#D5CEEC]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {allRefundEntries.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
          لا توجد سندات استرداد مطابقة للتصفية الحالية
        </div>
      ) : (
        <div className="space-y-3">
          {allRefundEntries.map(({ order, refund }) => {
            const rfMeta = REFUND_STATUS_META[refund.status];
            const draft = completionDrafts[refund.id] ?? {
              bank: refund.bankOrWalletName || REFUND_BANK_PRESETS[0],
              accNo: refund.payoutAccountNumber || '',
              holder: refund.payoutAccountHolder || order.address.receiverName,
              transferRefNo: refund.transferRefNo || '',
              proofUrl: refund.transferProofUrl || '',
              note: refund.reasonNote || '',
            };
            const isOpen =
              refund.status === 'pending_account' || refund.status === 'ready_to_transfer';

            return (
              <div
                key={refund.id}
                className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {refund.refundRefNo}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenOrder(order.id)}
                        className="rounded-lg bg-[#FAF7FF] px-2 py-0.5 text-[11px] font-extrabold text-[#5B21B6] hover:underline dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                      >
                        الطلب {refund.orderNo} ↗
                      </button>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${rfMeta.badgeClass}`}
                      >
                        {rfMeta.labelAr}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#6B7671] dark:text-[#A79CC8]">
                      العميل: {order.address.receiverName} ({order.address.phone}) · السبب:{' '}
                      {REFUND_REASON_LABELS[refund.reason]}
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-base font-black text-[#7C3AED] dark:text-[#A78BFA]">
                      {formatMoney(refund.amountLocal, refund.currency)}
                    </div>
                    <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                      ({formatMoney(refund.amountSar, 'sar')}) · {formatDateAr(refund.createdAt)}
                    </div>
                  </div>
                </div>

                {/* Items in refund */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {refund.items.map((it, idx) => (
                    <div
                      key={`${refund.id}-${it.goodsId}-${idx}`}
                      className="flex items-center gap-2.5 rounded-xl border border-gray-100 bg-[#FAF7FF] p-2 dark:border-[#2D2354] dark:bg-[#1B1536]"
                    >
                      {it.imageUrl && (
                        <img
                          src={it.imageUrl}
                          alt={it.title}
                          className="h-10 w-10 shrink-0 rounded-lg object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          {it.title}
                        </div>
                        <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                          {[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'} · الكمية:{' '}
                          {it.qty} · {formatMoney(it.lineLocal, refund.currency)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Completion Controls for Open Refunds */}
                {isOpen && refund.settlementMethod === 'bank_transfer' && (
                  <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 space-y-2.5 dark:border-[#342370] dark:bg-[#1B1536]">
                    <div className="text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                      إتمام تحويل الاسترداد وإرفاق إشعار الحوالة:
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                      <input
                        type="text"
                        value={draft.bank}
                        onChange={(e) =>
                          setCompletionDrafts((prev) => ({
                            ...prev,
                            [refund.id]: { ...draft, bank: e.target.value },
                          }))
                        }
                        placeholder="البنك / المحفظة"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={draft.accNo}
                        onChange={(e) =>
                          setCompletionDrafts((prev) => ({
                            ...prev,
                            [refund.id]: { ...draft, accNo: e.target.value },
                          }))
                        }
                        placeholder="رقم الحساب المسترد إليه"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                      <input
                        type="text"
                        value={draft.holder}
                        onChange={(e) =>
                          setCompletionDrafts((prev) => ({
                            ...prev,
                            [refund.id]: { ...draft, holder: e.target.value },
                          }))
                        }
                        placeholder="اسم صاحب الحساب"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={draft.transferRefNo}
                        onChange={(e) =>
                          setCompletionDrafts((prev) => ({
                            ...prev,
                            [refund.id]: { ...draft, transferRefNo: e.target.value },
                          }))
                        }
                        placeholder="رقم مرجع الحوالة"
                        className="rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] dark:border-[#6D44FF] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                        <ImagePlus className="h-4 w-4" />
                        {draft.proofUrl
                          ? 'صورة إشعار الحوالة مرفقة ✓ (تغيير)'
                          : 'إرفاق صورة إشعار حوالة الاسترداد'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              readImageFile(file, (url) =>
                                setCompletionDrafts((prev) => ({
                                  ...prev,
                                  [refund.id]: { ...draft, proofUrl: url },
                                })),
                              );
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          onCompleteRefund({
                            orderId: order.id,
                            refundId: refund.id,
                            bankOrWalletName: draft.bank,
                            payoutAccountNumber: draft.accNo,
                            payoutAccountHolder: draft.holder,
                            transferRefNo: draft.transferRefNo,
                            transferProofUrl: draft.proofUrl,
                            note: draft.note,
                          })
                        }
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                      >
                        اعتماد التحويل وإشعار العميل ✓
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancelRefund(order.id, refund.id)}
                        className="rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-[#130F24] dark:text-red-400"
                      >
                        إلغاء السند
                      </button>
                    </div>
                    {draft.proofUrl && (
                      <img
                        src={draft.proofUrl}
                        alt="معاينة إشعار الاسترداد"
                        className="h-28 w-full rounded-xl border border-gray-200 object-cover dark:border-[#2D2354]"
                      />
                    )}
                  </div>
                )}

                {/* Summary for Completed or Cancelled */}
                {!isOpen && (
                  <div className="space-y-2 rounded-xl bg-[#FAF7FF] p-3 text-xs dark:bg-[#1B1536]">
                    {refund.settlementMethod === 'deduct_remaining' ? (
                      <div className="font-bold text-emerald-700 dark:text-emerald-300">
                        تمت التسوية بخصم{' '}
                        {formatMoney(
                          refund.deductedFromRemainingLocal || refund.amountLocal,
                          refund.currency,
                        )}{' '}
                        من المتبقي على الطلب الآجل ✓
                      </div>
                    ) : (
                      <div className="space-y-1 text-[#374151] dark:text-[#D5CEEC]">
                        <div>
                          الحساب المسترد إليه: {refund.bankOrWalletName} —{' '}
                          <span className="font-extrabold">{refund.payoutAccountNumber}</span> (
                          {refund.payoutAccountHolder})
                        </div>
                        {refund.transferRefNo && (
                          <div className="font-bold text-emerald-700 dark:text-emerald-300">
                            رقم مرجع حوالة الاسترداد: {refund.transferRefNo}
                          </div>
                        )}
                      </div>
                    )}
                    {refund.transferProofUrl && (
                      <img
                        src={refund.transferProofUrl}
                        alt={refund.refundRefNo}
                        className="h-28 w-full rounded-xl border border-gray-200 object-cover dark:border-[#2D2354]"
                      />
                    )}
                  </div>
                )}

                {/* Footer PDF, WhatsApp & Primary Manager Delete */}
                <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2 dark:border-[#2D2354]">
                  <button
                    type="button"
                    disabled={pdfBusyId === refund.id}
                    onClick={async () => {
                      setPdfBusyId(refund.id);
                      try {
                        await downloadRefundPdf(order, refund, settings);
                        showToast(`تم تنزيل سند الاسترداد ${refund.refundRefNo} PDF ✓`, 'success');
                      } catch {
                        showToast('تعذر إنشاء ملف PDF', 'error');
                      } finally {
                        setPdfBusyId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] disabled:opacity-60 dark:bg-[#5B2EFF]"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    تنزيل سند PDF
                  </button>
                  <button
                    type="button"
                    disabled={pdfBusyId === refund.id}
                    onClick={async () => {
                      setPdfBusyId(refund.id);
                      try {
                        await shareRefundPdfToWhatsApp({
                          order,
                          refund,
                          settings,
                          targetPhone: order.address.phone,
                        });
                        showToast('تم مشاركة سند الاسترداد للعميل عبر واتساب ✓', 'success');
                      } catch {
                        showToast('تعذر مشاركة السند', 'error');
                      } finally {
                        setPdfBusyId(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    PDF واتساب للعميل
                  </button>
                  {isPrimaryManager && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteReason('');
                        setDeletingRefund({
                          orderId: order.id,
                          orderNo: order.orderNo,
                          refundId: refund.id,
                          refundRefNo: refund.refundRefNo,
                        });
                      }}
                      className="mr-auto inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف (المدير)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {deletingRefund && isPrimaryManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 dark:bg-black/80"
          onClick={() => setDeletingRefund(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-black text-red-600 dark:text-red-400">
              حذف سند الاسترداد {deletingRefund.refundRefNo}؟
            </h3>
            <p className="text-xs leading-relaxed text-[#6B7671] dark:text-[#A79CC8]">
              سيُنقل السند من الطلب {deletingRefund.orderNo} إلى أرشيف المحذوفات لدى المدير الرئيسي. يرجى إدخال سبب الحذف:
            </p>
            <input
              type="text"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="سبب الحذف (مطلوب)"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-red-500 focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeletingRefund(null)}
                className="flex-1 rounded-xl border border-gray-200 py-2 text-xs font-bold dark:border-[#342370] dark:text-[#D5CEEC]"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={!deleteReason.trim()}
                onClick={() => {
                  onDeleteRefund(
                    deletingRefund.orderId,
                    deletingRefund.refundId,
                    deleteReason.trim(),
                  );
                  setDeletingRefund(null);
                  setDeleteReason('');
                }}
                className="flex-1 rounded-xl bg-red-600 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** تبويب «آراء العملاء»: مراجعة التعليقات وصور الاستلام من الإدارة قبل اعتماد نشرها في الصفحة الرئيسية */
const AdminReviewsView: React.FC<{
  reviews: OrderReview[];
  onModerate: (params: {
    reviewId: string;
    status: ReviewModerationStatus;
    adminReply?: string;
  }) => void;
  onOpenOrder: (orderId: string) => void;
}> = ({ reviews, onModerate, onOpenOrder }) => {
  const [filter, setFilter] = useState<'all' | ReviewModerationStatus>('all');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      all: reviews.length,
      pending: reviews.filter((r) => r.status === 'pending').length,
      approved: reviews.filter((r) => r.status === 'approved').length,
      rejected: reviews.filter((r) => r.status === 'rejected').length,
    }),
    [reviews],
  );

  const visible = useMemo(
    () => (filter === 'all' ? reviews : reviews.filter((r) => r.status === filter)),
    [reviews, filter],
  );

  return (
    <div className="space-y-4">
      <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.cardBrand}`}>
        <div>
          <h3 className="text-sm font-black text-t-ink">
            مراجعة آراء العملاء وصور الاستلام
          </h3>
          <p className="mt-0.5 text-xs text-t-muted">
            لا يُنشر أي تقييم في قسم «آراء عملاؤنا في اليمن» بالصفحة الرئيسية إلا بعد مراجعته واعتماده هنا لحماية العملاء من الكلمات المسيئة.
          </p>
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
          {(
            [
              { key: 'all', label: `الكل (${counts.all})` },
              { key: 'pending', label: `بانتظار المراجعة (${counts.pending})` },
              { key: 'approved', label: `معتمد ومنشور (${counts.approved})` },
              { key: 'rejected', label: `مرفوض / مخفي (${counts.rejected})` },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                filter === f.key ? T.pillActive : T.pillIdle
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className={`rounded-2xl p-10 text-center text-xs font-bold text-t-muted shadow-xs ${T.card}`}>
          لا توجد تقييمات في هذا القسم حالياً
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((rev) => {
            const draftReply = replies[rev.id] ?? rev.adminReply ?? '';
            return (
              <div
                key={rev.id}
                className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.cardBrand}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-t-ink">
                        {rev.customerName}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenOrder(rev.orderId)}
                        className="rounded-lg bg-t-surface-muted px-2 py-0.5 text-[11px] font-extrabold text-t-brand-ink hover:underline"
                      >
                        الطلب {rev.orderNo} ↗
                      </button>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          rev.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : rev.status === 'rejected'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {rev.status === 'approved'
                          ? 'معتمد ومنشور ✓'
                          : rev.status === 'rejected'
                          ? 'مرفوض / مخفي'
                          : 'بانتظار المراجعة'}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-t-muted">
                      {rev.governorate} · {formatDateAr(rev.createdAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-4 w-4 ${
                          n <= rev.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-t-subtle-strong'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {rev.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {rev.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg bg-t-surface-muted px-2 py-0.5 text-[11px] font-bold text-t-brand-ink"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <p className="rounded-xl bg-t-surface p-3 text-xs leading-relaxed text-t-ink-soft">
                  «{rev.comment}»
                </p>

                {rev.deliveryPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => setZoomPhotoUrl(rev.deliveryPhotoUrl)}
                    className="block w-full overflow-hidden rounded-xl border border-t-subtle text-right"
                  >
                    <img
                      src={rev.deliveryPhotoUrl}
                      alt={`صورة استلام ${rev.orderNo}`}
                      className="h-40 w-full object-cover"
                    />
                    <div className="bg-t-surface px-2.5 py-1 text-[10px] font-bold text-t-muted">
                      صورة استلام الطلب المرفقة · اضغط للتكبير والتحقق
                    </div>
                  </button>
                )}

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-t-muted">
                    رد إدارة يمن سيلو (اختياري — يظهر مع الرأي المعتمد):
                  </label>
                  <input
                    type="text"
                    value={draftReply}
                    onChange={(e) =>
                      setReplies((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    placeholder="مثال: شكراً لثقتك بشركة يمن سيلو، يسعدنا خدمتك دائماً..."
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onModerate({
                        reviewId: rev.id,
                        status: 'approved',
                        adminReply: draftReply,
                      })
                    }
                    className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    اعتماد ونشر في الرئيسية ✓
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onModerate({
                        reviewId: rev.id,
                        status: 'rejected',
                        adminReply: draftReply,
                      })
                    }
                    className="rounded-xl border border-red-300 bg-t-card px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-700/60 dark:text-red-400"
                  >
                    رفض وإخفاء
                  </button>
                  {rev.status !== 'pending' && (
                    <button
                      type="button"
                      onClick={() =>
                        onModerate({
                          reviewId: rev.id,
                          status: 'pending',
                          adminReply: draftReply,
                        })
                      }
                      className={`rounded-xl px-3 py-2 text-xs font-bold ${T.brandOutlineBtn}`}
                    >
                      إعادة للمراجعة
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {zoomPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomPhotoUrl(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-lg overflow-hidden rounded-2xl bg-t-card p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomPhotoUrl(null)}
              className="absolute left-3 top-3 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              aria-label="إغلاق"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={zoomPhotoUrl}
              alt="معاينة صورة الاستلام"
              className="max-h-[82vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

const AdminWalletsView: React.FC<{
  walletBalanceSar: number;
  walletMovements: WalletMovement[];
  walletWithdrawals: WalletWithdrawalRequest[];
  onApproveWithdrawal: (id: string) => void;
  onRejectWithdrawal: (id: string, reason: string) => void;
  onCreditWallet: (amountSar: number, reasonAr: string, orderNo?: string) => void;
}> = ({
  walletBalanceSar,
  walletMovements,
  walletWithdrawals,
  onApproveWithdrawal,
  onRejectWithdrawal,
  onCreditWallet,
}) => {
  const [creditAmountSar, setCreditAmountSar] = useState('');
  const [creditReason, setCreditReason] = useState('');
  const [creditOrderNo, setCreditOrderNo] = useState('');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-black text-t-ink">إدارة محفظة العميل</h3>
          </div>
          <p className={`mt-1 text-xs ${T.muted}`}>
            الرصيد المتبقي الحالي للعميل:{' '}
            <span className="font-black text-emerald-600 dark:text-emerald-400">
              {walletBalanceSar.toFixed(2)} ر.س
            </span>
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const amt = Number(creditAmountSar);
              if (!Number.isFinite(amt) || amt <= 0) return;
              onCreditWallet(amt, creditReason || 'إضافة رصيد متبقي من المحاسبة', creditOrderNo || undefined);
              setCreditAmountSar('');
              setCreditReason('');
              setCreditOrderNo('');
            }}
            className="mt-3 space-y-2"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={creditAmountSar}
                onChange={(e) => setCreditAmountSar(e.target.value)}
                placeholder="المبلغ (ر.س)"
                className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
              <input
                type="text"
                value={creditOrderNo}
                onChange={(e) => setCreditOrderNo(e.target.value)}
                placeholder="رقم الطلب (اختياري)"
                className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
            </div>
            <input
              type="text"
              required
              value={creditReason}
              onChange={(e) => setCreditReason(e.target.value)}
              placeholder="السبب (مثال: باقي مبلغ حوالة أو فرق صرف)"
              className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
            />
            <button
              type="submit"
              className={`w-full rounded-xl py-2 text-xs font-extrabold ${T.brandBtn}`}
            >
              إيداع رصيد في محفظة العميل
            </button>
          </form>
        </div>

        <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
          <h3 className="text-sm font-black text-t-ink">آخر حركات المحفظة</h3>
          <div className="mt-2 max-h-48 space-y-2 overflow-y-auto">
            {walletMovements.slice(0, 6).map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-t-subtle bg-t-surface/60 p-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-t-ink">{m.reasonAr}</div>
                  <div className={`text-[10px] ${T.muted}`}>{formatDateAr(m.createdAt)}</div>
                </div>
                <span
                  className={`shrink-0 font-black tabular-nums ${
                    m.type === 'credit'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {m.type === 'credit' ? '+' : '-'}
                  {m.amountSar.toFixed(2)} ر.س
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.card}`}>
        <h3 className="text-sm font-black text-t-ink">
          طلبات سحب الأرصدة ({walletWithdrawals.length})
        </h3>
        {walletWithdrawals.length === 0 ? (
          <p className={`py-6 text-center text-xs ${T.muted}`}>
            لا توجد طلبات سحب مسجلة حتى الآن
          </p>
        ) : (
          <div className="space-y-3">
            {walletWithdrawals.map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-t-subtle bg-t-surface/50 p-3 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-t-ink">
                    {w.requestNo} — {w.customerName} ({w.customerPhone})
                  </div>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                      w.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : w.status === 'rejected'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {w.status === 'approved'
                      ? 'معتمد ومحول ✓'
                      : w.status === 'rejected'
                      ? 'مرفوض'
                      : 'بانتظار المراجعة'}
                  </span>
                </div>

                <div className={`flex flex-wrap gap-3 text-[11px] ${T.muted}`}>
                  <span>
                    المبلغ: <strong className="text-t-ink">{w.amountSar.toFixed(2)} ر.س</strong>
                  </span>
                  <span>
                    الوسيلة:{' '}
                    <strong className="text-t-ink">
                      {w.payoutMethod === 'kuraimi'
                        ? 'بنك الكريمي'
                        : w.payoutMethod === 'onecash'
                        ? 'ون كاش'
                        : w.payoutMethod === 'jawali'
                        ? 'جوالي'
                        : 'تحويل بنكي'}
                    </strong>
                  </span>
                  <span>
                    رقم الحساب: <strong dir="ltr" className="text-t-ink">{w.accountNumber}</strong>
                  </span>
                  <span>
                    المستفيد: <strong className="text-t-ink">{w.accountHolderName}</strong>
                  </span>
                </div>

                {w.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onApproveWithdrawal(w.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" />
                      اعتماد وتحويل المبلغ
                    </button>
                    <input
                      type="text"
                      value={rejectReasons[w.id] ?? ''}
                      onChange={(e) =>
                        setRejectReasons((prev) => ({ ...prev, [w.id]: e.target.value }))
                      }
                      placeholder="سبب الرفض (إن وجد)"
                      className={`flex-1 min-w-[160px] rounded-xl px-2.5 py-1.5 text-xs ${T.input}`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onRejectWithdrawal(
                          w.id,
                          rejectReasons[w.id] || 'بيانات الحساب غير مطابقة',
                        )
                      }
                      className="rounded-xl border border-red-300 bg-t-card px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-700/60 dark:text-red-400"
                    >
                      رفض واستعادة الرصيد
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

interface CustomerProofEntry {
  key: string;
  orderId: string;
  orderNo: string;
  receiptNo?: string;
  refNo?: string;
  senderName?: string;
  amountLocal: number;
  currency: AppCurrency;
  status: 'approved' | 'pending' | 'rejected';
  proofUrl: string;
  createdAt: string;
}

const AdminCustomersView: React.FC<{
  customers: CustomerRecord[];
  orders: Order[];
  onOpenOrder: (orderId: string) => void;
  onUpdateStaffNotes: (uid: string, notes: string) => void;
  onUpdateCreditSettings: (
    uid: string,
    tier: CustomerTier,
    deferredCreditLimitSar: number,
  ) => void;
  onSendDeferredReminder: (customerUid: string) => void;
  onSendStatementWhatsApp: (customerUid?: string, options?: { fromDate?: string; toDate?: string }) => void;
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}> = ({
  customers,
  orders,
  onOpenOrder,
  onUpdateStaffNotes,
  onUpdateCreditSettings,
  onSendDeferredReminder,
  onSendStatementWhatsApp,
  showToast,
}) => {
  const [query, setQuery] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [tierDraft, setTierDraft] = useState<CustomerTier>('normal');
  const [creditLimitDraft, setCreditLimitDraft] = useState('500');
  const [zoomPhoto, setZoomPhoto] = useState<CustomerProofEntry | null>(null);

  const enriched = useMemo(() => {
    return customers.map((c) => {
      const custOrders = orders.filter((o) =>
        doesOrderBelongToCustomer(o, c.uid, c.phone),
      );
      const report = buildAccountingStatementReport({ orders: custOrders });
      const proofs: CustomerProofEntry[] = [];
      const seenUrls = new Set<string>();
      for (const ord of custOrders) {
        if (ord.payment?.proofUrl && !seenUrls.has(`${ord.id}:${ord.payment.proofUrl}`)) {
          seenUrls.add(`${ord.id}:${ord.payment.proofUrl}`);
          proofs.push({
            key: `${ord.id}_main`,
            orderId: ord.id,
            orderNo: ord.orderNo,
            refNo: ord.payment.refNo,
            senderName: ord.payment.senderName,
            amountLocal: ord.payment.amount || ord.paidTotalLocal,
            currency: ord.currency,
            status:
              ord.status === 'verifying'
                ? 'pending'
                : ord.status === 'cancelled'
                ? 'rejected'
                : 'approved',
            proofUrl: ord.payment.proofUrl,
            createdAt: ord.payment.submittedAt || ord.createdAt,
          });
        }
        for (const r of ord.receipts ?? []) {
          if (!r.proofUrl) continue;
          const sig = `${ord.id}:${r.proofUrl}`;
          if (seenUrls.has(sig)) continue;
          seenUrls.add(sig);
          proofs.push({
            key: `${ord.id}_${r.id}`,
            orderId: ord.id,
            orderNo: ord.orderNo,
            receiptNo: r.receiptNo,
            refNo: r.refNo,
            senderName: r.senderName,
            amountLocal: r.amountLocal,
            currency: ord.currency,
            status: r.status,
            proofUrl: r.proofUrl,
            createdAt: r.createdAt,
          });
        }
        for (const rf of ord.refunds ?? []) {
          if (!rf.transferProofUrl) continue;
          const sig = `${ord.id}:${rf.transferProofUrl}`;
          if (seenUrls.has(sig)) continue;
          seenUrls.add(sig);
          proofs.push({
            key: `${ord.id}_rf_${rf.id}`,
            orderId: ord.id,
            orderNo: ord.orderNo,
            receiptNo: rf.refundRefNo,
            refNo: rf.transferRefNo || rf.refundRefNo,
            senderName: rf.completedBy || 'محاسبة يمن سيلو',
            amountLocal: rf.amountLocal,
            currency: rf.currency,
            status:
              rf.status === 'completed'
                ? 'approved'
                : rf.status === 'cancelled'
                ? 'rejected'
                : 'pending',
            proofUrl: rf.transferProofUrl,
            createdAt: rf.completedAt || rf.createdAt,
          });
        }
      }
      const totalSar = report.allTimeOrdersSar;
      const paidSar = report.allTimePaidSar;
      const remainingSar = report.allTimeRemainingSar;
      const tier: CustomerTier = c.tier ?? 'normal';
      const creditLimitSar =
        tier === 'blocked_deferred'
          ? 0
          : c.deferredCreditLimitSar ?? CUSTOMER_TIER_META[tier].defaultLimitSar;
      return {
        customer: c,
        orders: custOrders,
        proofs,
        report,
        tier,
        creditLimitSar,
        totalSar,
        paidSar,
        remainingSar,
      };
    });
  }, [customers, orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return enriched;
    return enriched.filter(({ customer }) =>
      [
        customer.fullName,
        customer.phone,
        customer.whatsapp,
        customer.email,
        customer.city,
        customer.district,
        customer.customerCode,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [enriched, query]);

  const selectedEntry = useMemo(
    () => enriched.find((e) => e.customer.uid === selectedUid) ?? null,
    [enriched, selectedUid],
  );

  useEffect(() => {
    if (selectedEntry) {
      setNotesDraft(selectedEntry.customer.staffNotes ?? '');
      setTierDraft(selectedEntry.tier);
      setCreditLimitDraft(String(selectedEntry.creditLimitSar));
    }
  }, [selectedEntry?.customer.uid]);

  const totalCustomers = customers.length;
  const deferredCount = enriched.filter((e) => e.remainingSar > 0).length;
  const totalProofsCount = enriched.reduce((s, e) => s + e.proofs.length, 0);
  const totalSalesSar = roundMoney(
    enriched.reduce((s, e) => s + e.totalSar, 0),
    'sar',
  );

  const openDirectWhatsApp = (phone?: string, name?: string) => {
    const digits = (phone ?? '').replace(/\D/g, '');
    if (!digits) {
      showToast('لا يوجد رقم هاتف مسجل لهذا العميل', 'error');
      return;
    }
    const intl = digits.startsWith('967') || digits.startsWith('966') ? digits : `967${digits}`;
    const msg = encodeURIComponent(`مرحباً ${name || 'عميلنا العزيز'}، معكم فريق خدمة عملاء يمن سيلو.`);
    window.open(`https://wa.me/${intl}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-4">
      <div className={`rounded-2xl p-4 shadow-xs ${T.card}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-t-ink flex items-center gap-2">
              <Users className="h-5 w-5 text-[#7C3AED] dark:text-[#C4B5FD]" />
              <span>قاعدة بيانات عملاء يمن سيلو</span>
            </h2>
            <p className={`mt-1 text-xs ${T.muted}`}>
              تُحفظ هنا بيانات التسجيل والعناوين وتصنيف العميل وسقف الآجل والطلبات وكشف الحساب وصور الحوالات والاستردادات
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث بالاسم، الجوال، الكود، المحافظة..."
              className={`w-full rounded-xl py-2 pr-9 pl-3 text-xs ${T.input}`}
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-t-subtle bg-t-surface/60 p-3">
            <div className={`text-[11px] font-bold ${T.muted}`}>العملاء المسجلون</div>
            <div className="mt-1 text-lg font-black text-t-ink tabular-nums">{totalCustomers}</div>
          </div>
          <div className="rounded-xl border border-t-subtle bg-t-surface/60 p-3">
            <div className={`text-[11px] font-bold ${T.muted}`}>عملاء بذمم آجلة</div>
            <div className="mt-1 text-lg font-black text-amber-600 dark:text-amber-400 tabular-nums">
              {deferredCount}
            </div>
          </div>
          <div className="rounded-xl border border-t-subtle bg-t-surface/60 p-3">
            <div className={`text-[11px] font-bold ${T.muted}`}>صور الحوالات المؤرشفة</div>
            <div className="mt-1 text-lg font-black text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
              {totalProofsCount}
            </div>
          </div>
          <div className="rounded-xl border border-t-subtle bg-t-surface/60 p-3">
            <div className={`text-[11px] font-bold ${T.muted}`}>إجمالي المبيعات (ر.س)</div>
            <div className="mt-1 text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              {totalSalesSar.toFixed(0)} ر.س
            </div>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className={`rounded-2xl p-8 text-center text-xs ${T.card} ${T.muted}`}>
          لا توجد سجلات عملاء مطابقة للبحث
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map(({ customer, orders: custOrders, proofs, tier, creditLimitSar, totalSar, remainingSar, report }) => {
            const tierMeta = CUSTOMER_TIER_META[tier];
            return (
              <div
                key={customer.uid}
                className={`rounded-2xl p-4 shadow-xs transition hover:border-[#7C3AED]/50 ${T.card}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-black text-t-ink truncate">
                        {customer.fullName}
                      </span>
                      <span className="rounded-lg bg-[#FAF7FF] px-2 py-0.5 text-[10px] font-extrabold text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                        {customer.customerCode}
                      </span>
                      <span className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${tierMeta.badgeClass}`}>
                        {tierMeta.labelAr}
                      </span>
                    </div>
                    <div className={`mt-1 flex flex-wrap items-center gap-2 text-[11px] ${T.muted}`}>
                      <span dir="ltr" className="font-bold text-t-ink">
                        {customer.phone || 'بدون رقم'}
                      </span>
                      {customer.city && (
                        <span>
                          • {customer.city}
                          {customer.district ? ` - ${customer.district}` : ''}
                        </span>
                      )}
                      <span>• حد الآجل: {creditLimitSar} ر.س</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDirectWhatsApp(customer.whatsapp || customer.phone, customer.fullName)}
                    className="shrink-0 rounded-xl bg-emerald-50 p-2 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                    title="مراسلة العميل واتساب"
                  >
                    <MessageCircle className="h-4 w-4" />
                  </button>
                </div>

                {customer.addressLine && (
                  <div className={`mt-2 flex items-center gap-1.5 text-[11px] ${T.muted}`}>
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
                    <span className="truncate">{customer.addressLine}</span>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-4 gap-1.5 rounded-xl border border-t-subtle bg-t-surface/60 p-2 text-center text-[11px]">
                  <div>
                    <div className={T.muted}>الطلبات</div>
                    <div className="font-black text-t-ink tabular-nums">{custOrders.length}</div>
                  </div>
                  <div>
                    <div className={T.muted}>الحوالات</div>
                    <div className="font-black text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                      {proofs.length}
                    </div>
                  </div>
                  <div>
                    <div className={T.muted}>الاسترداد</div>
                    <div className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {report.allTimeRefundedSar.toFixed(0)} ر.س
                    </div>
                  </div>
                  <div>
                    <div className={T.muted}>الآجل</div>
                    <div
                      className={`font-black tabular-nums ${
                        remainingSar > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {remainingSar.toFixed(0)} ر.س
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedUid(customer.uid)}
                    className={`flex-1 rounded-xl py-2 text-xs font-extrabold ${T.brandBtn}`}
                  >
                    ملف العميل وكشف الحساب ({totalSar.toFixed(0)} ر.س)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendStatementWhatsApp(customer.uid)}
                    className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    الكشف واتساب
                  </button>
                  {remainingSar > 0 && (
                    <button
                      type="button"
                      onClick={() => onSendDeferredReminder(customer.uid)}
                      className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-extrabold text-amber-800 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      تذكير قسط
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 360 Customer Detail Modal */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs"
          onClick={() => setSelectedUid(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-t-subtle bg-t-bg p-4 shadow-2xl space-y-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-t-subtle pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-black text-t-ink">
                    {selectedEntry.customer.fullName}
                  </h3>
                  <span className="rounded-lg bg-[#7C3AED]/10 px-2 py-0.5 text-[11px] font-black text-[#7C3AED] dark:text-[#C4B5FD]">
                    {selectedEntry.customer.customerCode}
                  </span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                      CUSTOMER_TIER_META[selectedEntry.tier].badgeClass
                    }`}
                  >
                    {CUSTOMER_TIER_META[selectedEntry.tier].labelAr}
                  </span>
                </div>
                <p className={`mt-1 text-xs ${T.muted}`}>
                  مسجل منذ {formatDateAr(selectedEntry.customer.createdAt)}
                  {selectedEntry.customer.lastOrderAt
                    ? ` • آخر طلب: ${formatDateAr(selectedEntry.customer.lastOrderAt)}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUid(null)}
                className="rounded-xl p-1.5 text-t-ink-soft hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Customer Contact & Address Info */}
            <div className={`rounded-2xl p-3.5 text-xs space-y-1.5 ${T.card}`}>
              <div className="font-black text-t-ink">بيانات التسجيل والعنوان المحفوظ</div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <div>
                  <span className={T.muted}>الجوال: </span>
                  <strong dir="ltr" className="text-t-ink">
                    {selectedEntry.customer.phone || '—'}
                  </strong>
                </div>
                <div>
                  <span className={T.muted}>البريد: </span>
                  <strong className="text-t-ink">{selectedEntry.customer.email || '—'}</strong>
                </div>
                <div>
                  <span className={T.muted}>المحافظة / المديرية: </span>
                  <strong className="text-t-ink">
                    {selectedEntry.customer.city || '—'}
                    {selectedEntry.customer.district ? ` - ${selectedEntry.customer.district}` : ''}
                  </strong>
                </div>
                <div>
                  <span className={T.muted}>العملة المفضلة: </span>
                  <strong className="text-t-ink">
                    {CURRENCY_META[selectedEntry.customer.preferredCurrency ?? 'north'].labelAr}
                  </strong>
                </div>
              </div>
              {selectedEntry.customer.addressLine && (
                <div>
                  <span className={T.muted}>العنوان التفصيلي: </span>
                  <strong className="text-t-ink">{selectedEntry.customer.addressLine}</strong>
                </div>
              )}
            </div>

            {/* Accounting Summary KPI Strip */}
            <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
              <div className={`rounded-2xl p-3 ${T.card}`}>
                <div className={`text-[10px] ${T.muted}`}>إجمالي المدين (الطلبات)</div>
                <div className="mt-1 font-black text-t-ink tabular-nums">
                  {selectedEntry.report.periodDebitSar.toFixed(2)} ر.س
                </div>
              </div>
              <div className={`rounded-2xl p-3 ${T.card}`}>
                <div className={`text-[10px] ${T.muted}`}>إجمالي الدائن (السداد)</div>
                <div className="mt-1 font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {selectedEntry.report.periodCreditSar.toFixed(2)} ر.س
                </div>
              </div>
              <div className={`rounded-2xl p-3 ${T.card}`}>
                <div className={`text-[10px] ${T.muted}`}>الاستردادات المعتمدة</div>
                <div className="mt-1 font-black text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                  {selectedEntry.report.allTimeRefundedSar.toFixed(2)} ر.س
                </div>
              </div>
              <div className={`rounded-2xl p-3 ${T.card}`}>
                <div className={`text-[10px] ${T.muted}`}>الرصيد الختامي الآجل</div>
                <div className="mt-1 font-black text-amber-600 dark:text-amber-400 tabular-nums">
                  {selectedEntry.remainingSar.toFixed(2)} ر.س
                </div>
              </div>
            </div>

            {/* Tier & Deferred Credit Limit Editor + 1-tap Deferred Reminder */}
            <div className={`rounded-2xl p-3.5 space-y-2.5 ${T.card}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-t-ink">
                  تصنيف العميل وسقف المشتريات الآجلة
                </div>
                {selectedEntry.remainingSar > 0 && (
                  <button
                    type="button"
                    onClick={() => onSendDeferredReminder(selectedEntry.customer.uid)}
                    className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-amber-600"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>تذكير قسط آجل واتساب ({selectedEntry.remainingSar.toFixed(0)} ر.س)</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className={`block text-[11px] font-bold ${T.muted}`}>تصنيف العميل</span>
                  <select
                    value={tierDraft}
                    onChange={(e) => {
                      const nextTier = e.target.value as CustomerTier;
                      setTierDraft(nextTier);
                      setCreditLimitDraft(String(CUSTOMER_TIER_META[nextTier].defaultLimitSar));
                    }}
                    className={`w-full rounded-xl px-2.5 py-2 text-xs ${T.input}`}
                  >
                    <option value="normal">عميل عادي (افتراضي 500 ر.س)</option>
                    <option value="vip">عميل VIP موثوق (افتراضي 1500 ر.س)</option>
                    <option value="blocked_deferred">محظور من الآجل (0 ر.س)</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">
                  <span className={`block text-[11px] font-bold ${T.muted}`}>حد الآجل المسموح (ر.س)</span>
                  <input
                    type="number"
                    min={0}
                    disabled={tierDraft === 'blocked_deferred'}
                    value={tierDraft === 'blocked_deferred' ? '0' : creditLimitDraft}
                    onChange={(e) => setCreditLimitDraft(e.target.value)}
                    className={`w-full rounded-xl px-2.5 py-2 text-xs ${T.input}`}
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCreditSettings(
                        selectedEntry.customer.uid,
                        tierDraft,
                        Number(creditLimitDraft) || 0,
                      )
                    }
                    className={`w-full rounded-xl px-3 py-2 text-xs font-extrabold ${T.brandBtn}`}
                  >
                    حفظ التصنيف والحد
                  </button>
                </div>
              </div>
            </div>

            {/* Transfer Proof Photos Archive */}
            <div className={`rounded-2xl p-3.5 space-y-2.5 ${T.card}`}>
              <div className="flex items-center justify-between">
                <div className="text-xs font-black text-t-ink">
                  أرشيف صور الحوالات والاستردادات ({selectedEntry.proofs.length})
                </div>
                <button
                  type="button"
                  onClick={() => onSendStatementWhatsApp(selectedEntry.customer.uid)}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>إرسال الكشف للعميل</span>
                </button>
              </div>
              {selectedEntry.proofs.length === 0 ? (
                <p className={`py-3 text-center text-xs ${T.muted}`}>
                  لم يرسل العميل أي صور حوالات بعد
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {selectedEntry.proofs.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setZoomPhoto(p)}
                      className="group relative overflow-hidden rounded-xl border border-t-subtle bg-t-surface/70 text-right transition hover:border-[#7C3AED]"
                    >
                      <div className="relative h-24 w-full overflow-hidden bg-black/5">
                        <img
                          src={p.proofUrl}
                          alt={p.orderNo}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 rounded-lg bg-black/60 p-1 text-white opacity-90">
                          <ZoomIn className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <div className="p-2 text-[10px] space-y-0.5">
                        <div className="font-black text-t-ink">
                          {p.orderNo} {p.receiptNo ? `· ${p.receiptNo}` : ''}
                        </div>
                        <div className="font-bold text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                          {formatMoney(p.amountLocal, p.currency)}
                        </div>
                        {p.refNo && <div className={`truncate ${T.muted}`}>مرجع: {p.refNo}</div>}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Refunds Linked to Customer */}
            {selectedEntry.report.refunds.length > 0 && (
              <div className={`rounded-2xl p-3.5 space-y-2 ${T.card}`}>
                <div className="text-xs font-black text-t-ink">
                  سجل الاستردادات المالية ({selectedEntry.report.refunds.length})
                </div>
                <div className="space-y-1.5">
                  {selectedEntry.report.refunds.map(({ refund: rf, orderId, orderNo, statusLabel, reasonLabel }) => (
                    <div
                      key={rf.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-t-subtle bg-t-surface/50 p-2.5 text-xs"
                    >
                      <div>
                        <div className="font-black text-t-ink">
                          {rf.refundRefNo} · {orderNo}
                        </div>
                        <div className={`text-[10px] ${T.muted}`}>
                          {reasonLabel} · {statusLabel}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatMoney(rf.amountLocal, rf.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUid(null);
                            onOpenOrder(orderId);
                          }}
                          className="rounded-lg border border-t-subtle bg-t-card px-2.5 py-1 text-[11px] font-bold text-t-ink hover:bg-t-surface"
                        >
                          الطلب
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Customer Orders */}
            <div className={`rounded-2xl p-3.5 space-y-2 ${T.card}`}>
              <div className="text-xs font-black text-t-ink">
                الطلبات المرتبطة ({selectedEntry.orders.length})
              </div>
              {selectedEntry.orders.length === 0 ? (
                <p className={`py-2 text-center text-xs ${T.muted}`}>لا توجد طلبات مسجلة</p>
              ) : (
                <div className="space-y-2">
                  {selectedEntry.orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-t-subtle bg-t-surface/50 p-2.5 text-xs"
                    >
                      <div>
                        <div className="font-black text-t-ink">{ord.orderNo}</div>
                        <div className={`text-[10px] ${T.muted}`}>
                          {formatDateAr(ord.createdAt)} •{' '}
                          {ORDER_STATUS_META[ord.status]?.labelAr ?? ord.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-[#7C3AED] dark:text-[#C4B5FD] tabular-nums">
                          {formatMoney(ord.totalLocal, ord.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUid(null);
                            onOpenOrder(ord.id);
                          }}
                          className="rounded-lg border border-t-subtle bg-t-card px-2.5 py-1 text-[11px] font-bold text-t-ink hover:bg-t-surface"
                        >
                          فتح الطلب
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Staff Notes */}
            <div className={`rounded-2xl p-3.5 space-y-2 ${T.card}`}>
              <div className="text-xs font-black text-t-ink">ملاحظات الإدارة على العميل</div>
              <textarea
                rows={2}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="مثال: عميل موثوق، يفضل التواصل واتساب مساءً..."
                className={`w-full rounded-xl p-2.5 text-xs ${T.input}`}
              />
              <button
                type="button"
                onClick={() => onUpdateStaffNotes(selectedEntry.customer.uid, notesDraft)}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold ${T.brandBtn}`}
              >
                حفظ ملاحظات الفريق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Photo Preview */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl bg-t-card p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-black text-t-ink">
                مستند طلب {zoomPhoto.orderNo}
                {zoomPhoto.receiptNo ? ` • ${zoomPhoto.receiptNo}` : ''}
              </span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="rounded-lg p-1 hover:bg-t-surface"
              >
                <X className="h-4 w-4 text-t-ink" />
              </button>
            </div>
            <img
              src={zoomPhoto.proofUrl}
              alt={zoomPhoto.orderNo}
              className="max-h-[70vh] w-full rounded-xl object-contain bg-black/5"
            />
            <div className={`flex flex-wrap justify-between text-[11px] ${T.muted}`}>
              <span>المرسل: {zoomPhoto.senderName || '—'}</span>
              <span>المرجع: {zoomPhoto.refNo || '—'}</span>
              <span>المبلغ: {formatMoney(zoomPhoto.amountLocal, zoomPhoto.currency)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** تبويب «تنبيهات الدفع»: إدارة تنبيهات ظروف الشحن والأسعار التي تظهر للعملاء قبل تأكيد الطلب */
const AdminCheckoutAlertsView: React.FC<{
  alerts: CheckoutAlert[];
  onAdd: ReturnType<typeof useSeloo>['addCheckoutAlert'];
  onToggle: ReturnType<typeof useSeloo>['toggleCheckoutAlert'];
  onDelete: ReturnType<typeof useSeloo>['deleteCheckoutAlert'];
}> = ({ alerts, onAdd, onToggle, onDelete }) => {
  const [titleAr, setTitleAr] = useState('');
  const [messageAr, setMessageAr] = useState('');
  const [severity, setSeverity] = useState<CheckoutAlert['severity']>('warning');
  const [requiresAck, setRequiresAck] = useState(true);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleAr.trim() || !messageAr.trim()) return;
    onAdd({
      titleAr: titleAr.trim(),
      messageAr: messageAr.trim(),
      severity,
      requiresAck,
    });
    setTitleAr('');
    setMessageAr('');
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
      >
        <div className="flex items-center gap-2 text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
          <Bell className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
          <span>إضافة تنبيه جديد لصفحة تأكيد الطلب والدفع</span>
        </div>
        <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
          تظهر هذه التنبيهات للعملاء قبل إتمام الطلب للإشارة إلى تغيّر ظروف الشحن، ارتفاع أسعار الصرف، أو فترات التخفيضات والجمارك.
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <input
            type="text"
            required
            value={titleAr}
            onChange={(e) => setTitleAr(e.target.value)}
            placeholder="عنوان التنبيه (مثال: تحديث رسوم الجمارك)"
            className="sm:col-span-2 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          />
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as CheckoutAlert['severity'])}
            className="rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
          >
            <option value="info">معلومة عامة</option>
            <option value="warning">تنبيه مهم (أسعار / شحن)</option>
            <option value="urgent">عاجل / إلزامي التنبيه</option>
          </select>
        </div>

        <textarea
          rows={2}
          required
          value={messageAr}
          onChange={(e) => setMessageAr(e.target.value)}
          placeholder="نص التنبيه الكامل الذي سيقرأه العميل في صفحة الدفع..."
          className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
            <input
              type="checkbox"
              checked={requiresAck}
              onChange={(e) => setRequiresAck(e.target.checked)}
              className="h-4 w-4 accent-[#7C3AED]"
            />
            إلزام العميل بالتأشير على «قرأت وأوافق» قبل تأكيد الطلب
          </label>
          <button
            type="submit"
            className="rounded-xl bg-[#7C3AED] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            نشر التنبيه لصفحة الدفع ✓
          </button>
        </div>
      </form>

      <div className="space-y-2.5">
        {alerts.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
            لا توجد تنبيهات مسجلة حالياً
          </div>
        ) : (
          alerts.map((al) => (
            <div
              key={al.id}
              className="rounded-2xl bg-white p-4 shadow-xs space-y-2 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      al.severity === 'urgent'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : al.severity === 'warning'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-purple-100 text-[#5B21B6] dark:bg-[#211746] dark:text-[#C4B5FD]'
                    }`}
                  >
                    {al.severity === 'urgent' ? 'عاجل' : al.severity === 'warning' ? 'تحذير' : 'معلومة'}
                  </span>
                  <span className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {al.titleAr}
                  </span>
                  {al.requiresAck && (
                    <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      موافقة إلزامية
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggle(al.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      al.active
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-gray-100 text-gray-500 dark:bg-[#1B1536] dark:text-[#A79CC8]'
                    }`}
                  >
                    {al.active ? 'ظاهر للعملاء' : 'موقوف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(al.id)}
                    className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-[#374151] dark:text-[#D5CEEC]">
                {al.messageAr}
              </p>
              <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                أضافه: {al.createdBy} ({ROLE_LABELS[al.createdByRole]}) · {formatDateAr(al.createdAt)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/** تبويب «المحذوفات والتدقيق» (المدير الرئيسي فقط): استعادة الطلبات/الإيصالات/السندات المحذوفة ومراجعة سجل التدقيق */
const AdminAuditArchiveView: React.FC<{
  deletedRecords: DeletedRecordArchive[];
  auditLogs: AuditLogEntry[];
  onRestore: (archiveId: string) => void;
}> = ({ deletedRecords, auditLogs, onRestore }) => {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
            <RotateCcw className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
            <span>سجل المحذوفات القابلة للاستعادة ({deletedRecords.length})</span>
          </div>
          <span className="rounded-lg bg-[#FAF7FF] px-2.5 py-1 text-[10px] font-bold text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
            صلاحية المدير الرئيسي فقط
          </span>
        </div>

        {deletedRecords.length === 0 ? (
          <p className="py-4 text-center text-xs font-bold text-[#6B7671] dark:text-[#A79CC8]">
            لا توجد عناصر محذوفة في الأرشيف حالياً
          </p>
        ) : (
          <div className="space-y-2">
            {deletedRecords.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-[#FAF7FF]/60 p-3 text-xs dark:border-[#2D2354] dark:bg-[#1B1536]/60"
              >
                <div className="space-y-0.5">
                  <div className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {rec.entityType === 'order'
                      ? 'طلب محذوف'
                      : rec.entityType === 'receipt'
                      ? 'إيصال محذوف'
                      : 'سند استرداد محذوف'}{' '}
                    · {rec.entityLabel}
                  </div>
                  <div className="text-[11px] font-bold text-red-600 dark:text-red-400">
                    سبب الحذف: {rec.reason || 'بدون سبب مسجل'}
                  </div>
                  <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                    حذفه: {rec.deletedBy} · {formatDateAr(rec.deletedAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRestore(rec.id)}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  استعادة للسجل ↺
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex items-center gap-2 text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
          <History className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
          <span>سجل التدقيق والعمليات الحساسة ({auditLogs.length})</span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="py-4 text-center text-xs font-bold text-[#6B7671] dark:text-[#A79CC8]">
            لم تُسجّل عمليات حذف أو تعديل بعد
          </p>
        ) : (
          <div className="space-y-2">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-gray-100 p-3 text-xs space-y-1 dark:border-[#2D2354] dark:bg-[#1B1536]/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {log.action} — {log.entityLabel}
                  </span>
                  <span className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                    {formatDateAr(log.createdAt)}
                  </span>
                </div>
                <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                  بواسطة: {log.actorName} ({log.actorRole})
                  {log.reason ? ` · السبب: ${log.reason}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/** تبويب التقارير المالية اليومية والفترات لكل حساب تحويل وإجمالي الموحد */
const AdminFinancialReportsView: React.FC<{
  orders: Order[];
  settings: ReturnType<typeof useSeloo>['settings'];
  accountingExpenses?: AccountingExpenseRecord[];
}> = ({ orders, settings, accountingExpenses = [] }) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [preset, setPreset] = useState<'today' | '7d' | '30d' | 'month' | 'custom'>('today');
  const [fromDate, setFromDate] = useState(todayIso);
  const [toDate, setToDate] = useState(todayIso);

  const applyPreset = (p: typeof preset) => {
    setPreset(p);
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    if (p === 'today') {
      setFromDate(to);
      setToDate(to);
    } else if (p === '7d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setFromDate(start.toISOString().slice(0, 10));
      setToDate(to);
    } else if (p === '30d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      setFromDate(start.toISOString().slice(0, 10));
      setToDate(to);
    } else if (p === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(start.toISOString().slice(0, 10));
      setToDate(to);
    }
  };

  const report = useMemo(() => {
    const startMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : 0;
    const endMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;

    type AccRow = {
      accountId: string;
      bankAr: string;
      titleAr: string;
      accountNo: string;
      count: number;
      byCurrency: Record<AppCurrency, number>;
      totalSar: number;
    };

    const rowMap = new Map<string, AccRow>();
    PAYMENT_ACCOUNTS.forEach((acc) => {
      rowMap.set(acc.id, {
        accountId: acc.id,
        bankAr: acc.bankAr,
        titleAr: acc.titleAr,
        accountNo: acc.numbers[0] || '',
        count: 0,
        byCurrency: { sar: 0, usd: 0, north: 0, south: 0 },
        totalSar: 0,
      });
    });
    const unassignedKey = 'other_manual';
    rowMap.set(unassignedKey, {
      accountId: unassignedKey,
      bankAr: 'حسابات أخرى / نقدي',
      titleAr: 'سداد مباشر أو غير مصنف',
      accountNo: '—',
      count: 0,
      byCurrency: { sar: 0, usd: 0, north: 0, south: 0 },
      totalSar: 0,
    });

    const entries: Array<{
      dateIso: string;
      orderNo: string;
      customerName: string;
      accountTitle: string;
      currency: AppCurrency;
      amountLocal: number;
      amountSar: number;
      refNo: string;
    }> = [];

    const resolveAccountKey = (hint?: string): string => {
      const raw = (hint || '').trim();
      if (!raw) return unassignedKey;
      const direct = PAYMENT_ACCOUNTS.find((a) => a.id === raw);
      if (direct) return direct.id;
      const byTitle = PAYMENT_ACCOUNTS.find(
        (a) => raw.includes(a.titleAr) || raw.includes(a.bankAr) || a.numbers.some((n) => raw.includes(n)),
      );
      return byTitle ? byTitle.id : unassignedKey;
    };

    orders.forEach((ord) => {
      if (ord.status === 'cancelled') return;
      const rate = safeExchangeRate(ord.exchangeRate || rateForCurrency(ord.currency, settings));
      const approvedReceipts = ord.receipts.filter((r) => r.status === 'approved');

      if (approvedReceipts.length > 0) {
        approvedReceipts.forEach((rcp) => {
          const ts = new Date(rcp.reviewedAt || rcp.createdAt || ord.createdAt).getTime();
          if (ts < startMs || ts > endMs) return;
          const accKey = resolveAccountKey(
            ord.payment?.accountId || ord.payment?.accountNumber || rcp.note,
          );
          const row = rowMap.get(accKey)!;
          const amtLocal = Math.max(0, Number(rcp.amountLocal) || 0);
          const amtSar = roundMoney(amtLocal / rate, 'sar');
          row.count += 1;
          row.byCurrency[ord.currency] = roundMoney(row.byCurrency[ord.currency] + amtLocal, ord.currency);
          row.totalSar = roundMoney(row.totalSar + amtSar, 'sar');
          entries.push({
            dateIso: rcp.reviewedAt || rcp.createdAt || ord.createdAt,
            orderNo: ord.orderNo,
            customerName: ord.address.receiverName,
            accountTitle: row.titleAr,
            currency: ord.currency,
            amountLocal: amtLocal,
            amountSar: amtSar,
            refNo: rcp.refNo || rcp.receiptNo,
          });
        });
      } else if (ord.paidTotalLocal > 0 && ord.status !== 'unpaid') {
        const ts = new Date(ord.payment?.submittedAt || ord.createdAt).getTime();
        if (ts >= startMs && ts <= endMs) {
          const accKey = resolveAccountKey(ord.payment?.accountId || ord.payment?.accountNumber);
          const row = rowMap.get(accKey)!;
          const amtLocal = Math.max(0, Number(ord.paidTotalLocal) || 0);
          const amtSar = roundMoney(amtLocal / rate, 'sar');
          row.count += 1;
          row.byCurrency[ord.currency] = roundMoney(row.byCurrency[ord.currency] + amtLocal, ord.currency);
          row.totalSar = roundMoney(row.totalSar + amtSar, 'sar');
          entries.push({
            dateIso: ord.payment?.submittedAt || ord.createdAt,
            orderNo: ord.orderNo,
            customerName: ord.address.receiverName,
            accountTitle: row.titleAr,
            currency: ord.currency,
            amountLocal: amtLocal,
            amountSar: amtSar,
            refNo: ord.payment?.refNo || ord.orderNo,
          });
        }
      }
    });

    const rows = Array.from(rowMap.values()).filter((r) => r.count > 0 || r.accountId !== unassignedKey);
    const grandTotalSar = rows.reduce((s, r) => roundMoney(s + r.totalSar, 'sar'), 0);
    const grandTotalCount = rows.reduce((s, r) => s + r.count, 0);
    const totalsByCurrency: Record<AppCurrency, number> = { sar: 0, usd: 0, north: 0, south: 0 };
    rows.forEach((r) => {
      totalsByCurrency.sar = roundMoney(totalsByCurrency.sar + r.byCurrency.sar, 'sar');
      totalsByCurrency.usd = roundMoney(totalsByCurrency.usd + r.byCurrency.usd, 'usd');
      totalsByCurrency.north = roundMoney(totalsByCurrency.north + r.byCurrency.north, 'north');
      totalsByCurrency.south = roundMoney(totalsByCurrency.south + r.byCurrency.south, 'south');
    });

    return { rows, grandTotalSar, grandTotalCount, totalsByCurrency, entries };
  }, [orders, settings, fromDate, toDate]);

  const handleExportCsv = () => {
    const header = ['الحساب', 'رقم الحساب', 'عدد الحوالات', 'ر.س', 'دولار $', 'يمني شمال', 'يمني جنوب', 'المعادل SAR'];
    const csvRows = [
      header.join(','),
      ...report.rows.map((r) =>
        [
          `"${r.titleAr}"`,
          `"${r.accountNo}"`,
          r.count,
          r.byCurrency.sar,
          r.byCurrency.usd,
          r.byCurrency.north,
          r.byCurrency.south,
          r.totalSar,
        ].join(','),
      ),
      [
        '"الإجمالي الموحد"',
        '""',
        report.grandTotalCount,
        report.totalsByCurrency.sar,
        report.totalsByCurrency.usd,
        report.totalsByCurrency.north,
        report.totalsByCurrency.south,
        report.grandTotalSar,
      ].join(','),
    ];
    const blob = new Blob([`\uFEFF${csvRows.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `seloo-financial-report-${fromDate || 'all'}-to-${toDate || 'now'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
              التقرير المالي التفصيلي والمجمع لكل حساب
            </h3>
            <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
              جرد الحوالات المعتمدة يومياً أو خلال أي فترة عبر حسابات الكريمي والقطيبي وجيب وشلن
            </p>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 rounded-xl border border-[#7C3AED] px-3 py-1.5 text-xs font-extrabold text-[#7C3AED] hover:bg-[#FAF7FF] dark:border-[#5B2EFF] dark:text-[#C4B5FD]"
            >
              <FileDown className="h-3.5 w-3.5" />
              تصدير CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#7C3AED] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
            >
              <Printer className="h-3.5 w-3.5" />
              طباعة التقرير
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          {(
            [
              { id: 'today', label: 'اليوم' },
              { id: '7d', label: 'آخر 7 أيام' },
              { id: '30d', label: 'آخر 30 يوم' },
              { id: 'month', label: 'هذا الشهر' },
              { id: 'custom', label: 'فترة مخصصة' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                preset === item.id
                  ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                  : 'border border-gray-200 bg-[#FAF7FF] text-[#1B1F1D] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 print:hidden">
          <label className="text-xs space-y-1">
            <span className="block font-bold text-[#6B7671] dark:text-[#A79CC8]">من تاريخ</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPreset('custom');
                setFromDate(e.target.value);
              }}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </label>
          <label className="text-xs space-y-1">
            <span className="block font-bold text-[#6B7671] dark:text-[#A79CC8]">إلى تاريخ</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setPreset('custom');
                setToDate(e.target.value);
              }}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </label>
        </div>

        {/* Consolidated Totals Banner */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="col-span-2 sm:col-span-1 rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] p-3 text-white">
            <div className="text-[11px] text-white/80">الموحد المعادل (SAR)</div>
            <div className="mt-1 text-base font-black tabular-nums">
              {formatMoney(report.grandTotalSar, 'sar')}
            </div>
            <div className="text-[10px] text-white/80">{report.grandTotalCount} عملية معتمدة</div>
          </div>
          <div className="rounded-2xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
            <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">تحصيل السعودي</div>
            <div className="mt-1 text-sm font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
              {formatMoney(report.totalsByCurrency.sar, 'sar')}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
            <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">تحصيل الدولار</div>
            <div className="mt-1 text-sm font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
              {formatMoney(report.totalsByCurrency.usd, 'usd')}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
            <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">يمني (شمال)</div>
            <div className="mt-1 text-sm font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
              {formatMoney(report.totalsByCurrency.north, 'north')}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FAF7FF] p-3 dark:bg-[#1B1536]">
            <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">يمني (جنوب)</div>
            <div className="mt-1 text-sm font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
              {formatMoney(report.totalsByCurrency.south, 'south')}
            </div>
          </div>
        </div>
      </div>

      {/* Breakdown Table Per Payment Account */}
      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <h4 className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
          تفصيل التحصيل لكل حساب بنكي / محفظة
        </h4>
        <div className="overflow-x-auto rounded-2xl border border-gray-100 dark:border-[#2D2354]">
          <table className="w-full min-w-[680px] text-right text-xs">
            <thead className="bg-[#4C1D95] text-white">
              <tr>
                <th className="px-3 py-2.5 font-extrabold">الحساب / المحفظة</th>
                <th className="px-3 py-2.5 text-center font-extrabold">العمليات</th>
                <th className="px-3 py-2.5 text-center font-extrabold">ر.س</th>
                <th className="px-3 py-2.5 text-center font-extrabold">دولار $</th>
                <th className="px-3 py-2.5 text-center font-extrabold">يمني شمال</th>
                <th className="px-3 py-2.5 text-center font-extrabold">يمني جنوب</th>
                <th className="px-3 py-2.5 text-left font-extrabold">المعادل (ر.س)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#2D2354]">
              {report.rows.map((row) => (
                <tr key={row.accountId} className="hover:bg-[#FAF7FF]/60 dark:hover:bg-[#1B1536]/60">
                  <td className="px-3 py-2.5">
                    <div className="font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">{row.titleAr}</div>
                    <div dir="ltr" className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                      {row.accountNo}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center font-bold tabular-nums">{row.count}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {row.byCurrency.sar > 0 ? formatMoney(row.byCurrency.sar, 'sar') : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {row.byCurrency.usd > 0 ? formatMoney(row.byCurrency.usd, 'usd') : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {row.byCurrency.north > 0 ? formatMoney(row.byCurrency.north, 'north') : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {row.byCurrency.south > 0 ? formatMoney(row.byCurrency.south, 'south') : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-left font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                    {formatMoney(row.totalSar, 'sar')}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-[#7C3AED] bg-[#FAF7FF] font-black dark:bg-[#1B1536]">
              <tr>
                <td className="px-3 py-2.5 text-[#5B21B6] dark:text-[#C4B5FD]">الإجمالي الموحد</td>
                <td className="px-3 py-2.5 text-center tabular-nums">{report.grandTotalCount}</td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {formatMoney(report.totalsByCurrency.sar, 'sar')}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {formatMoney(report.totalsByCurrency.usd, 'usd')}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {formatMoney(report.totalsByCurrency.north, 'north')}
                </td>
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {formatMoney(report.totalsByCurrency.south, 'south')}
                </td>
                <td className="px-3 py-2.5 text-left text-[#5B21B6] tabular-nums dark:text-[#C4B5FD]">
                  {formatMoney(report.grandTotalSar, 'sar')}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* KSA-to-HQ Shipping Accounting Expenses Ledger */}
      {accountingExpenses.length > 0 && (
        <div className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-xs space-y-2.5 dark:border-[#342370] dark:bg-[#130F24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
              🚛 قيود مصاريف الشحن الخارجي المرحلة للمحاسبة (السعودية ← مقر الشركة)
            </h4>
            <span className="rounded-full bg-[#FAF7FF] px-3 py-1 text-[11px] font-black text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
              الإجمالي:{' '}
              {accountingExpenses.reduce((s, e) => s + e.amountSar, 0).toFixed(2)} ر.س ·{' '}
              {accountingExpenses
                .reduce((s, e) => s + e.amountYer, 0)
                .toLocaleString('en-US')}{' '}
              ر.ي
            </span>
          </div>
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-100 text-xs dark:divide-[#2D2354] dark:border-[#2D2354]">
            {accountingExpenses.slice(0, 10).map((exp) => (
              <div key={exp.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                <div>
                  <div className="font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">{exp.title}</div>
                  <div className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    بواسطة: {exp.createdBy} · {formatDateAr(exp.occurredAt)}
                  </div>
                </div>
                <div className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                  {exp.amountSar.toFixed(2)} ر.س ({exp.amountYer.toLocaleString('en-US')} ر.ي)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ==================== تقسيم الكوبونات + OCR + المطابقة بالاتجاهين + فرز كل كوبون على حده ====================

const PURCHASING_CONFIRMED_KEY = 'seloo_purchasing_confirmed_batches_v1';

const AdminCouponsSplitView: React.FC<{
  orders: Order[];
  coupons: Coupon[];
  settings: ReturnType<typeof useSeloo>['settings'];
  onSaveCoupon: (c: Coupon) => void;
  onToggleCoupon: (code: string) => void;
  onOpenOrder: (orderId: string) => void;
  onAdvance: ReturnType<typeof useSeloo>['advanceOrderStatus'];
  onRequestReplacement: ReturnType<typeof useSeloo>['requestOrderReplacement'];
  onSendBatchToShein: (batch: CouponSplitBatch, couponCode: string) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({
  orders,
  coupons,
  settings,
  onSaveCoupon,
  onToggleCoupon,
  onOpenOrder,
  onAdvance,
  onRequestReplacement,
  onSendBatchToShein,
  showToast,
}) => {
  const { isOnline, registerRetryAction } = useSeloo();
  const [roomTab, setRoomTab] = useState<'orders' | 'coupons' | 'split' | 'ordered'>('orders');
  const [strategy, setStrategy] = useState<CouponSplitStrategy>('balanced');
  const [distributionMode, setDistributionMode] =
    useState<MultiCouponDistributionMode>('max_savings');
  const [orderQuickSearch, setOrderQuickSearch] = useState('');
  const [roomScannerOpen, setRoomScannerOpen] = useState(false);

  const [ocrTextInput, setOcrTextInput] = useState('');
  const [ocrImageBase64, setOcrImageBase64] = useState('');
  const [ocrMimeType, setOcrMimeType] = useState('image/png');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrDetectedBanner, setOcrDetectedBanner] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'fixedSar'>('percent');
  const [couponValue, setCouponValue] = useState('15');
  const [couponMinSar, setCouponMinSar] = useState('0');
  const [couponMaxDiscountSar, setCouponMaxDiscountSar] = useState('0');
  const [couponPriority, setCouponPriority] = useState('10');
  const [couponExcludeDiscounted, setCouponExcludeDiscounted] = useState(false);
  const [couponExcludedKeywords, setCouponExcludedKeywords] = useState('');
  const [couponIncludedCategories, setCouponIncludedCategories] = useState('');
  const [couponPreferredTag, setCouponPreferredTag] = useState('');

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled'),
    [orders],
  );
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>(() =>
    orders
      .filter((o) => o.status === 'processing' || o.status === 'verifying' || o.status === 'unpaid')
      .slice(0, 5)
      .map((o) => o.id),
  );
  const selectedOrders = useMemo(
    () => activeOrders.filter((o) => selectedOrderIds.includes(o.id)),
    [activeOrders, selectedOrderIds],
  );

  const [excludedItemKeys, setExcludedItemKeys] = useState<string[]>([]);
  const excludedSet = useMemo(() => new Set(excludedItemKeys), [excludedItemKeys]);
  const [sheinRejectedByCoupon, setSheinRejectedByCoupon] = useState<Record<string, string[]>>({});
  const [manualAssignments, setManualAssignments] = useState<Record<string, string>>({});
  const [defaultAccountTag, setDefaultAccountTag] = useState('S12');
  const [batchAccountTags, setBatchAccountTags] = useState<Record<number, string>>({});
  const [batchSheinRefs, setBatchSheinRefs] = useState<Record<number, string>>({});
  const [batchTrackingNos, setBatchTrackingNos] = useState<Record<number, string>>({});
  const [activeSplitTrayCode, setActiveSplitTrayCode] = useState<string>('ALL');
  const [orderedCouponFilter, setOrderedCouponFilter] = useState<string>('ALL');

  const [purchasedBatches, setPurchasedBatches] = useState<ConfirmedPurchasingBatch[]>(() => {
    try {
      const raw = window.localStorage.getItem(PURCHASING_CONFIRMED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ConfirmedPurchasingBatch[];
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(PURCHASING_CONFIRMED_KEY, JSON.stringify(purchasedBatches));
      window.dispatchEvent(new CustomEvent('seloo:purchasing-batches-updated'));
    } catch {
      // ignore
    }
  }, [purchasedBatches]);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const raw = window.localStorage.getItem(PURCHASING_CONFIRMED_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as ConfirmedPurchasingBatch[];
          if (Array.isArray(parsed)) {
            setPurchasedBatches((prev) =>
              JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed,
            );
          }
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener('seloo:purchasing-batches-updated', syncFromStorage);
    return () => window.removeEventListener('seloo:purchasing-batches-updated', syncFromStorage);
  }, []);

  const [realSheinCartUrl, setRealSheinCartUrl] = useState('');
  const [fetchingSheinCart, setFetchingSheinCart] = useState(false);
  const [fetchedSheinItems, setFetchedSheinItems] = useState<CartItem[]>([]);
  const [sheinCartError, setSheinCartError] = useState('');

  const activeCoupons = useMemo(() => coupons.filter((c) => c.active), [coupons]);
  const [selectedSplitCouponCodes, setSelectedSplitCouponCodes] = useState<string[]>(() => {
    const actives = coupons.filter((c) => c.active).map((c) => c.code);
    if (actives.length > 0) return actives;
    return coupons[0]?.code ? [coupons[0].code] : ['OPEN0'];
  });
  const [maxBatchSarInput, setMaxBatchSarInput] = useState('450');
  const [maxPiecesPerBatchInput, setMaxPiecesPerBatchInput] = useState('99');

  const selectedSplitCoupons: Coupon[] = useMemo(() => {
    const selected = coupons.filter((c) => selectedSplitCouponCodes.includes(c.code));
    if (selected.length > 0) return selected;
    if (activeCoupons.length > 0) return [activeCoupons[0]];
    if (coupons.length > 0) return [coupons[0]];
    return [
      {
        code: couponCode.trim().toUpperCase() || 'OPEN0',
        type: couponType,
        value: Math.max(0, Number(couponValue) || 15),
        minOrderSar: Math.max(0, Number(couponMinSar) || 0),
        maxDiscountSar: Math.max(0, Number(couponMaxDiscountSar) || 0) || undefined,
        priority: Number(couponPriority) || 10,
        excludeDiscountedItems: couponExcludeDiscounted,
        excludedKeywords: couponExcludedKeywords
          .split(/[,،]/)
          .map((s) => s.trim())
          .filter(Boolean),
        includedCategories: couponIncludedCategories
          .split(/[,،]/)
          .map((s) => s.trim())
          .filter(Boolean),
        preferredAccountTag: couponPreferredTag.trim() || undefined,
        active: true,
      },
    ];
  }, [
    coupons,
    activeCoupons,
    selectedSplitCouponCodes,
    couponCode,
    couponType,
    couponValue,
    couponMinSar,
    couponMaxDiscountSar,
    couponPriority,
    couponExcludeDiscounted,
    couponExcludedKeywords,
    couponIncludedCategories,
    couponPreferredTag,
  ]);

  const splitResult = useMemo(() => {
    if (selectedOrders.length === 0) {
      return {
        batches: [],
        trays: [],
        unassignedItems: [],
        stageSummary: {
          totalLines: 0,
          eligibleAssignedLines: 0,
          ruleExcludedLines: 0,
          sheinRejectedLines: 0,
        },
      };
    }
    return splitOrdersAcrossMultipleCoupons({
      orders: selectedOrders,
      coupons: selectedSplitCoupons,
      distributionMode,
      strategy,
      maxBatchSar: Math.max(0, Number(maxBatchSarInput) || 0),
      maxPiecesPerBatch: Math.max(1, Math.min(99, Number(maxPiecesPerBatchInput) || 99)),
      excludedItemKeys: excludedSet,
      sheinRejectedByCoupon,
      manualAssignments,
      splitAccountTag: defaultAccountTag.trim() || 'S12',
    });
  }, [
    selectedOrders,
    selectedSplitCoupons,
    distributionMode,
    strategy,
    maxBatchSarInput,
    maxPiecesPerBatchInput,
    excludedSet,
    sheinRejectedByCoupon,
    manualAssignments,
    defaultAccountTag,
  ]);

  const splitBatches = splitResult.batches;

  const visibleSplitBatches = useMemo(() => {
    if (activeSplitTrayCode === 'ALL') return splitBatches;
    if (activeSplitTrayCode === 'UNASSIGNED') return [];
    return splitBatches.filter((b) => b.couponCode === activeSplitTrayCode);
  }, [splitBatches, activeSplitTrayCode]);

  const comparison = useMemo(() => {
    if (fetchedSheinItems.length === 0 || selectedOrders.length === 0) return null;
    return compareSheinCartWithOrders(fetchedSheinItems, selectedOrders);
  }, [fetchedSheinItems, selectedOrders]);

  const visibleOrders = useMemo(() => {
    const q = orderQuickSearch.trim().toLowerCase();
    if (!q) return activeOrders;
    return activeOrders.filter((o) => {
      const code = getOrderShortCode(o.orderNo).toLowerCase();
      return (
        code.includes(q) ||
        o.orderNo.toLowerCase().includes(q) ||
        (o.address.receiverName || '').toLowerCase().includes(q) ||
        (o.address.phone || '').toLowerCase().includes(q) ||
        o.items.some(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            String(it.goodsId || '').toLowerCase().includes(q),
        )
      );
    });
  }, [activeOrders, orderQuickSearch]);

  const orderedCouponCodes = useMemo(
    () => Array.from(new Set(purchasedBatches.map((pb) => pb.couponCode).filter(Boolean))),
    [purchasedBatches],
  );

  const visiblePurchasedBatches = useMemo(
    () =>
      orderedCouponFilter === 'ALL'
        ? purchasedBatches
        : purchasedBatches.filter((pb) => pb.couponCode === orderedCouponFilter),
    [purchasedBatches, orderedCouponFilter],
  );

  const toggleSplitCouponSelection = (code: string) => {
    setSelectedSplitCouponCodes((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((c) => c !== code) : prev;
      }
      return [...prev, code];
    });
  };

  const handleSelectAllActiveCoupons = () => {
    const codes = activeCoupons.map((c) => c.code);
    if (codes.length > 0) {
      setSelectedSplitCouponCodes(codes);
      showToast(`تم تحديد ${codes.length} كوبونات نشطة للتقسيم المشترك ✓`, 'success');
    } else {
      showToast('لا توجد كوبونات مفعلة حالياً', 'info');
    }
  };

  const handleMarkItemSheinRejected = (itemKey: string, rejectedCode: string, shortCode: string) => {
    setSheinRejectedByCoupon((prev) => {
      const current = prev[itemKey] || [];
      if (current.includes(rejectedCode)) return prev;
      return { ...prev, [itemKey]: [...current, rejectedCode] };
    });
    setManualAssignments((prev) => {
      if (prev[itemKey] !== rejectedCode) return prev;
      const copy = { ...prev };
      delete copy[itemKey];
      return copy;
    });
    showToast(
      `تم تسجيل ${shortCode} غير مشمولة بكوبون ${rejectedCode} وإعادة توجيهها تلقائياً ✓`,
      'info',
    );
  };

  const handleMoveItemToCoupon = (itemKey: string, targetCode: string) => {
    setSheinRejectedByCoupon((prev) => {
      const cur = prev[itemKey];
      if (!cur || !cur.includes(targetCode)) return prev;
      return { ...prev, [itemKey]: cur.filter((c) => c !== targetCode) };
    });
    if (!targetCode) {
      setManualAssignments((prev) => {
        const copy = { ...prev };
        delete copy[itemKey];
        return copy;
      });
      return;
    }
    setManualAssignments((prev) => ({ ...prev, [itemKey]: targetCode }));
    showToast(`تم نقل القطعة إلى كوبون ${targetCode} ✓`, 'success');
  };

  const handleProposeSplitPlan = () => {
    const pool =
      selectedOrderIds.length > 0
        ? activeOrders.filter((o) => selectedOrderIds.includes(o.id))
        : activeOrders.filter(
            (o) => o.status === 'processing' || o.status === 'verifying' || o.status === 'unpaid',
          );
    const finalPool = pool.length > 0 ? pool : activeOrders.slice(0, 6);
    if (finalPool.length === 0) {
      showToast('لا توجد طلبات نشطة متاحة للتقسيم', 'error');
      return;
    }
    setSelectedOrderIds(finalPool.map((o) => o.id));
    setActiveSplitTrayCode('ALL');
    setRoomTab('split');
    const stratLabel =
      strategy === 'max_discount'
        ? 'أقصى خصم'
        : strategy === 'fewest_shipments'
        ? 'أقل شحنات'
        : 'متوازن';
    const distLabel =
      distributionMode === 'max_savings'
        ? 'أعلى توفير'
        : distributionMode === 'priority_waterfall'
        ? 'ملء بالأولوية'
        : 'توزيع يدوي';
    showToast(
      `تم اقتراح خطة التقسيم (${distLabel} · ${stratLabel}) لـ ${finalPool.length} طلبات على ${selectedSplitCoupons.length} كوبون ✓`,
      'success',
    );
  };

  const handleOcrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setOcrImageBase64(base64);
      showToast('تم تحميل لقطة الكوبون — اضغط «تحليل OCR» لاستخراج الشروط', 'info');
    };
    reader.readAsDataURL(file);
  };

  const applyParsedCouponResult = (parsed: CouponOcrParsedResult) => {
    if (parsed.code) setCouponCode(parsed.code);
    setCouponType(parsed.type);
    if (parsed.value > 0) setCouponValue(String(parsed.value));
    setCouponMinSar(String(parsed.noMinimumDetected ? 0 : parsed.minOrderSar));
    if (parsed.maxDiscountSar && parsed.maxDiscountSar > 0) {
      setCouponMaxDiscountSar(String(parsed.maxDiscountSar));
    }
    if (typeof parsed.excludeDiscountedItems === 'boolean') {
      setCouponExcludeDiscounted(parsed.excludeDiscountedItems);
    }
    if (Array.isArray(parsed.excludedKeywords) && parsed.excludedKeywords.length > 0) {
      setCouponExcludedKeywords(parsed.excludedKeywords.join('، '));
    }
    const notes: string[] = [];
    if (parsed.noMinimumDetected) notes.push('بدون حد أدنى (0 ر.س)');
    else notes.push(`حد أدنى ${parsed.minOrderSar} ر.س`);
    if (parsed.maxDiscountSar && parsed.maxDiscountSar > 0) {
      notes.push(`سقف خصم ${parsed.maxDiscountSar} ر.س`);
    }
    if (parsed.excludeDiscountedItems) notes.push('يستثني العروض السريعة/المخفضة');
    if (parsed.excludedKeywords && parsed.excludedKeywords.length > 0) {
      notes.push(`كلمات مستثناة: ${parsed.excludedKeywords.join(', ')}`);
    }
    setOcrDetectedBanner(
      `تم استخراج شروط الكوبون (${parsed.type === 'percent' ? `${parsed.value}%` : `${parsed.value} ر.س`} · ${notes.join(' · ')}) ✓`,
    );
  };

  const handleRunCouponOcr = async () => {
    if (!ocrTextInput.trim() && !ocrImageBase64) {
      showToast('ارفع لقطة شاشة للكوبون أو الصق نص الكوبون العربي أولاً', 'error');
      return;
    }
    if (!isOnline) {
      registerRetryAction('تحليل OCR للكوبون', handleRunCouponOcr);
      showToast('لا يوجد اتصال بالإنترنت لتحليل الكوبون عبر الخادم', 'error');
      return;
    }
    setOcrBusy(true);
    try {
      const resp = await fetch('/api/parse-coupon-ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: ocrImageBase64 || undefined,
          mimeType: ocrMimeType,
          textInput: ocrTextInput.trim() || undefined,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        parsed?: CouponOcrParsedResult;
      };
      if (resp.ok && data.ok && data.parsed) {
        applyParsedCouponResult(data.parsed);
        showToast('تم تحليل نص/لقطة الكوبون بنجاح ✓', 'success');
        return;
      }
      if (ocrTextInput.trim()) {
        applyParsedCouponResult(parseArabicCouponText(ocrTextInput));
        showToast('تم تحليل النص محلياً ✓', 'info');
      } else {
        showToast('تعذر تحليل الصورة — الصق نص الكوبون أو أدخل القيم يدوياً', 'error');
      }
    } catch {
      if (ocrTextInput.trim()) {
        applyParsedCouponResult(parseArabicCouponText(ocrTextInput));
        showToast('تم تحليل نص الكوبون محلياً ✓', 'info');
      } else {
        showToast('تعذر الاتصال بخدمة التحليل', 'error');
      }
    } finally {
      setOcrBusy(false);
    }
  };

  const handleSaveParsedCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = couponCode.trim().toUpperCase();
    const val = Number(couponValue);
    if (!cleanCode || !Number.isFinite(val) || val <= 0) {
      showToast('أدخل رمز الكوبون وقيمة الخصم', 'error');
      return;
    }
    const minSar = Math.max(0, Number(couponMinSar) || 0);
    const maxDisc = Math.max(0, Number(couponMaxDiscountSar) || 0);
    const priorityNum = Math.max(1, Number(couponPriority) || (minSar <= 0 ? 50 : 10));
    const exclKws = couponExcludedKeywords
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const inclCats = couponIncludedCategories
      .split(/[,،]/)
      .map((s) => s.trim())
      .filter(Boolean);

    onSaveCoupon({
      code: cleanCode,
      type: couponType,
      value: val,
      minOrderSar: minSar,
      maxDiscountSar: maxDisc > 0 ? maxDisc : undefined,
      priority: priorityNum,
      excludeDiscountedItems: couponExcludeDiscounted,
      excludedKeywords: exclKws.length > 0 ? exclKws : undefined,
      includedCategories: inclCats.length > 0 ? inclCats : undefined,
      preferredAccountTag: couponPreferredTag.trim() || undefined,
      active: true,
    });
    setSelectedSplitCouponCodes((prev) =>
      prev.includes(cleanCode) ? prev : [...prev, cleanCode],
    );
    showToast(
      `تم حفظ الكوبون ${cleanCode} (${minSar <= 0 ? 'بدون حد أدنى' : `حد أدنى ${minSar} ر.س`}) وإضافته للتقسيم ✓`,
      'success',
    );
  };

  const handleFetchRealSheinCart = async () => {
    if (!realSheinCartUrl.trim()) {
      showToast('الصق رابط سلة شي إن الحقيقي للمطابقة', 'error');
      return;
    }
    if (!isOnline) {
      registerRetryAction('جلب ومطابقة سلة شي إن', handleFetchRealSheinCart);
      showToast('لا يوجد اتصال بالإنترنت لجلب سلة شي إن من الخادم', 'error');
      return;
    }
    setFetchingSheinCart(true);
    setSheinCartError('');
    try {
      const result = await fetchRealSheinCartForSplit(realSheinCartUrl.trim());
      if (!result.ok || result.items.length === 0) {
        setFetchedSheinItems([]);
        setSheinCartError(result.error || 'تعذر قراءة السلة');
        showToast(result.error || 'تعذر قراءة عناصر سلة شي إن', 'error');
        return;
      }
      setFetchedSheinItems(result.items);
      showToast(
        `تم جلب ${result.items.length} صنفاً من رابط السلة الحقيقي (حتى 99 قطعة) ✓`,
        'success',
      );
    } finally {
      setFetchingSheinCart(false);
    }
  };

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    );
  };

  const handleConfirmPurchaseBatch = (
    batch: CouponSplitBatch,
    tag: string,
    templateText: string,
    sheinOrderRef: string,
    trackingNo: string,
  ) => {
    const orderIds = Array.from(new Set(batch.items.map((it) => it.orderId)));
    const normalizedItems: PurchasingBatchItem[] = batch.items.map((it) => ({
      ...it,
      appliedCouponCode: batch.couponCode,
      sortStatus: it.sortStatus || 'pending',
    }));
    const entry: ConfirmedPurchasingBatch = {
      id: `batch_${Date.now().toString(36)}_${batch.batchIndex}`,
      confirmedAt: new Date().toISOString(),
      couponCode: batch.couponCode,
      accountTag: tag,
      piecesCount: batch.piecesCount,
      subtotalSar: batch.subtotalSar,
      discountSar: batch.discountSar,
      netSar: batch.netSar,
      shortCodes: batch.shortCodes,
      shareUrl: batch.shareUrl,
      templateText,
      orderIds,
      sheinOrderRef: sheinOrderRef.trim() || undefined,
      trackingNo: trackingNo.trim() || undefined,
      items: normalizedItems,
    };
    setPurchasedBatches((prev) => [entry, ...prev]);
    orderIds.forEach((oid) => {
      const target = orders.find((o) => o.id === oid);
      if (target && target.status === 'processing') {
        onAdvance({
          orderId: oid,
          to: 'shipped',
          trackingNo: trackingNo.trim() || undefined,
          note: `تم شراء الدفعة من شي إن بحساب (${tag}) وكوبون (${batch.couponCode})${sheinOrderRef.trim() ? ` · مرجع ${sheinOrderRef.trim()}` : ''}`,
        });
      }
    });
    showToast(
      `تم تأكيد شراء الدفعة #${batch.batchIndex} لكوبون ${batch.couponCode} وترحيلها لفرز المستودع ✓`,
      'success',
    );
    setRoomTab('ordered');
    setOrderedCouponFilter(batch.couponCode);
  };

  const updateConfirmedBatchField = (
    batchId: string,
    patch: Partial<Pick<ConfirmedPurchasingBatch, 'sheinOrderRef' | 'trackingNo'>>,
  ) => {
    setPurchasedBatches((prev) =>
      prev.map((pb) => (pb.id === batchId ? { ...pb, ...patch } : pb)),
    );
  };

  return (
    <div className="space-y-4">
      {/* Purchasing Room 4-Subtab Bar */}
      <div className="rounded-2xl border border-[#E9D5FF] bg-white px-2 pt-2 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {(
            [
              { key: 'orders', label: `1. استلام الطلبات (${activeOrders.length})` },
              { key: 'coupons', label: `2. كوبوناتي (${coupons.length})` },
              { key: 'split', label: `3. التقسيم والرفع (${splitBatches.length})` },
              { key: 'ordered', label: `4. تم الطلب (${purchasedBatches.length})` },
            ] as const
          ).map((t) => {
            const active = roomTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setRoomTab(t.key)}
                className={`shrink-0 min-h-[44px] border-b-2 px-3.5 py-2.5 text-xs font-black whitespace-nowrap transition ${
                  active
                    ? 'border-[#7C3AED] text-[#5B21B6] dark:border-[#8B5CF6] dark:text-[#DDD6FE]'
                    : 'border-transparent text-[#6B7671] hover:text-[#1B1F1D] dark:text-[#A79CC8]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-tab 1: استلام الطلبات + محرك التقسيم الآلي الذكي */}
      {roomTab === 'orders' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                ✨ محرك التقسيم الآلي الذكي (تعدد الكوبونات وفرز كل كوبون)
              </div>
              <button
                type="button"
                onClick={handleProposeSplitPlan}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#EDE9FE] px-4 py-2 text-xs font-black text-[#5B21B6] transition hover:bg-[#DDD6FE] dark:bg-[#2A1F5D] dark:text-[#DDD6FE]"
              >
                <Sparkles className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                <span>اقترح خطة التقسيم ({selectedSplitCoupons.length} كوبون)</span>
              </button>
            </div>

            {/* Active coupons quick toggle in Orders room */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                <span>الكوبونات المحددة للتقسيم المتزامن:</span>
                <button
                  type="button"
                  onClick={handleSelectAllActiveCoupons}
                  className="font-extrabold text-[#5B21B6] hover:underline dark:text-[#C4B5FD]"
                >
                  تحديد الكوبونات النشطة ({activeCoupons.length})
                </button>
              </div>
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {coupons.map((c) => {
                  const picked = selectedSplitCouponCodes.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleSplitCouponSelection(c.code)}
                      className={`shrink-0 min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-extrabold whitespace-nowrap transition ${
                        picked
                          ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:border-[#8B5CF6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                          : 'border-gray-200 bg-white text-[#4B5563] hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#A79CC8]'
                      }`}
                    >
                      {picked ? '✓ ' : ''}
                      {c.code} ({c.type === 'percent' ? `${c.value}%` : `${c.value} ر.س`})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Multi-Coupon Distribution Mode */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                أسلوب توزيع القطع بين الكوبونات:
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'max_savings', label: 'توجيه لأعلى توفير' },
                    { key: 'priority_waterfall', label: 'ملء بالأولوية' },
                    { key: 'manual', label: 'توزيع يدوي' },
                  ] as const
                ).map((mode) => {
                  const active = distributionMode === mode.key;
                  return (
                    <button
                      key={mode.key}
                      type="button"
                      onClick={() => setDistributionMode(mode.key)}
                      className={`flex min-h-[44px] items-center justify-center rounded-xl border px-2 py-2 text-xs font-extrabold whitespace-nowrap transition ${
                        active
                          ? 'border-[#7C3AED] bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                          : 'border-gray-200 bg-white text-[#374151] hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Batch Packing Strategy */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: 'max_discount', label: 'أقصى خصم', icon: Gem },
                  { key: 'balanced', label: 'متوازن', icon: Scale },
                  { key: 'fewest_shipments', label: 'أقل شحنات', icon: Package },
                ] as const
              ).map((s) => {
                const SIcon = s.icon;
                const active = strategy === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setStrategy(s.key)}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-extrabold whitespace-nowrap transition ${
                      active
                        ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:border-[#8B5CF6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                        : 'border-gray-200 bg-white text-[#374151] hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
                    }`}
                  >
                    <SIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Search by Short Code + Barcode Scanner */}
          <div className="relative">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C3AED] dark:text-[#A78BFA]" />
            <input
              type="text"
              value={orderQuickSearch}
              onChange={(e) => setOrderQuickSearch(e.target.value)}
              placeholder="بحث سريع بالرمز المختصر (مثال: F006) أو اسم العميل أو SKU..."
              className="w-full rounded-2xl border border-[#DCE3E0] bg-white py-3 pr-10 pl-16 text-xs font-bold text-[#1B1F1D] shadow-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <button
              type="button"
              onClick={() => setRoomScannerOpen(true)}
              title="مسح باركود القطعة أو الطلب بالكاميرا"
              className="absolute left-8 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#C4B5FD]"
            >
              <QrCode className="h-4 w-4" />
            </button>
            {orderQuickSearch && (
              <button
                type="button"
                onClick={() => setOrderQuickSearch('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#6B7671]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Select All / Clear Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
              المحدد للتقسيم: {selectedOrders.length} طلبات ·{' '}
              {selectedOrders.reduce((s, o) => s + o.items.reduce((is, it) => is + it.qty, 0), 0)}{' '}
              قطعة · {selectedOrders.reduce((s, o) => s + o.subtotalSar, 0).toFixed(2)} ر.س
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedOrderIds(activeOrders.map((o) => o.id))}
                className="min-h-[36px] rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
              >
                تحديد الكل
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrderIds([])}
                className="min-h-[36px] rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-600 dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]"
              >
                إلغاء
              </button>
            </div>
          </div>

          {/* Order Cards */}
          <div className="space-y-2.5">
            {visibleOrders.map((o) => {
              const shortCode = getOrderShortCode(o.orderNo);
              const checked = selectedOrderIds.includes(o.id);
              const activeItems = o.items.filter(
                (it, idx) => !excludedSet.has(`${o.id}::${it.goodsId}::${idx}`),
              );
              const coveredCount = activeItems.length;
              const totalLines = o.items.length;
              const isFullyCovered = totalLines > 0 && coveredCount === totalLines;
              const meta = ORDER_STATUS_META[o.status];

              return (
                <div
                  key={o.id}
                  onClick={() => toggleOrderSelection(o.id)}
                  className={`cursor-pointer rounded-2xl border p-3.5 shadow-xs space-y-2 transition ${
                    checked
                      ? 'border-emerald-500/70 bg-white ring-1 ring-emerald-500/20 dark:border-emerald-700 dark:bg-[#130F24]'
                      : 'border-gray-200 bg-white opacity-85 dark:border-[#2D2354] dark:bg-[#130F24]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-[#5B21B6] tabular-nums dark:text-[#C4B5FD]">
                        {shortCode}
                      </span>
                      <span className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {o.address.receiverName} · {o.orderNo}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-extrabold tabular-nums ${
                        isFullyCovered
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {isFullyCovered
                        ? `مكتمل (${coveredCount}/${totalLines})`
                        : `مغطى ${coveredCount}/${totalLines}`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                      <span className="font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">{meta.labelAr}</span>
                      <span>·</span>
                      <span className="font-black text-[#7C3AED] dark:text-[#C4B5FD]">
                        SAR {o.subtotalSar.toFixed(2)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenOrder(o.id);
                      }}
                      className="text-[11px] font-bold text-[#7C3AED] hover:underline dark:text-[#C4B5FD]"
                    >
                      فتح الطلب
                    </button>
                  </div>

                  {o.items[0] && (
                    <div className="truncate text-xs text-[#4B5563] dark:text-[#D5CEEC]">
                      {o.items[0].title}
                      {o.items.length > 1 ? ` (+${o.items.length - 1} قطع أخرى)` : ''}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!selectedOrderIds.includes(o.id)) {
                          setSelectedOrderIds((prev) => [...prev, o.id]);
                        }
                        onRequestReplacement({
                          orderId: o.id,
                          outOfStockNote: `طلب تعويض / قسم إضافي للطلب #${o.orderNo}`,
                          targetGoodsId: o.items[0]?.goodsId,
                          targetPriceSar: o.items[0]?.unitPriceSar,
                        });
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#EDE9FE] px-3.5 py-1.5 text-xs font-black text-[#5B21B6] hover:bg-[#DDD6FE] dark:bg-[#2A1F5D] dark:text-[#DDD6FE]"
                    >
                      <span>قسم إضافي / تعويض</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-tab 2: كوبوناتي + OCR + قواعد الكوبون + مطابقة سلة شي إن */}
      {roomTab === 'coupons' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  <Tag className="h-4 w-4 text-[#7C3AED]" />
                  <span>قواعد الكوبونات + قارئ OCR العربي والشروط المستثناة</span>
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
                  يستخرج سقف الخصم، الحد الأدنى، واستثناءات العروض السريعة/الفلاش والفئات تلقائياً من لقطة أو نص الكوبون.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCouponMinSar('0');
                  setOcrDetectedBanner('تم ضبط الكوبون كـ «كوبون مفتوح بدون حد أدنى» (0 ر.س)');
                }}
                className="min-h-[40px] rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                ضبط كـ «بدون حد أدنى (0 ر.س)»
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-dashed border-[#DDD6FE] bg-[#FAF7FF] p-3 dark:border-[#342370] dark:bg-[#1B1536]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                    لقطة شاشة أو نص الكوبون (عربي / إنجليزي)
                  </label>
                  <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#7C3AED] bg-white px-2.5 py-1 text-[11px] font-bold text-[#7C3AED] hover:bg-[#FAF7FF] dark:bg-[#130F24] dark:text-[#C4B5FD]">
                    <FileUp className="h-3.5 w-3.5" />
                    <span>{ocrImageBase64 ? 'تم إرفاق لقطة ✓' : 'رفع لقطة كوبون'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleOcrImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
                <textarea
                  rows={3}
                  value={ocrTextInput}
                  onChange={(e) => setOcrTextInput(e.target.value)}
                  placeholder="مثال: خصم 25% بحد أقصى 75 ر.س للطلبات فوق 300 ر.س لا يشمل منتجات العرض السريع · كود SHEIN25"
                  className="w-full rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={ocrBusy || !isOnline}
                    onClick={handleRunCouponOcr}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] disabled:opacity-55 disabled:cursor-not-allowed dark:bg-[#5B2EFF]"
                  >
                    {ocrBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {ocrBusy
                        ? 'جاري التحليل...'
                        : !isOnline
                        ? 'تحليل OCR (بلا إنترنت)'
                        : 'تحليل OCR واستخراج الشروط'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sample =
                        'كوبون خصم 25% بحد أقصى 80 ر.س عند الشراء بأكثر من 250 ر.س لا يشمل منتجات العرض السريع والإكسسوارات · كود VIP25';
                      setOcrTextInput(sample);
                      applyParsedCouponResult(parseArabicCouponText(sample));
                    }}
                    className="min-h-[42px] rounded-xl border border-[#DDD6FE] bg-white px-3 py-2 text-[11px] font-bold text-[#5B21B6] hover:bg-[#F3E8FF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                  >
                    تجربة نص بشروط استثناء
                  </button>
                </div>
                {ocrDetectedBanner && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {ocrDetectedBanner}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSaveParsedCoupon}
                className="space-y-2.5 rounded-xl border border-gray-100 p-3 dark:border-[#2D2354]"
              >
                <div className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  بيانات الكوبون وقواعد الفرز المستخرجة
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      رمز الكوبون
                    </label>
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder="VIP25"
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold uppercase dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      نوع الخصم
                    </label>
                    <select
                      value={couponType}
                      onChange={(e) => setCouponType(e.target.value as 'percent' | 'fixedSar')}
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    >
                      <option value="percent">نسبة مئوية %</option>
                      <option value="fixedSar">مبلغ ثابت (ر.س)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      القيمة
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      value={couponValue}
                      onChange={(e) => setCouponValue(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      الحد الأدنى ر.س (0 = مفتوح)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={couponMinSar}
                      onChange={(e) => setCouponMinSar(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      سقف الخصم ر.س (0 = بلا سقف)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={couponMaxDiscountSar}
                      onChange={(e) => setCouponMaxDiscountSar(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      أولوية التطبيق (1 الأعلى)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={couponPriority}
                      onChange={(e) => setCouponPriority(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      كلمات مستثناة (فاصلة)
                    </label>
                    <input
                      type="text"
                      value={couponExcludedKeywords}
                      onChange={(e) => setCouponExcludedKeywords(e.target.value)}
                      placeholder="فلاش، إكسسوار"
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      فئات مشمولة فقط (اختياري)
                    </label>
                    <input
                      type="text"
                      value={couponIncludedCategories}
                      onChange={(e) => setCouponIncludedCategories(e.target.value)}
                      placeholder="فساتين، أحذية"
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      حساب التقسيم المفضل
                    </label>
                    <input
                      type="text"
                      value={couponPreferredTag}
                      onChange={(e) => setCouponPreferredTag(e.target.value)}
                      placeholder="S12"
                      className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold uppercase dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-bold text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  <input
                    type="checkbox"
                    checked={couponExcludeDiscounted}
                    onChange={(e) => setCouponExcludeDiscounted(e.target.checked)}
                    className="h-4 w-4 accent-[#7C3AED]"
                  />
                  <span>استثناء قطع العرض السريع / الفلاش / المخفضة تلقائياً من هذا الكوبون</span>
                </label>

                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  حفظ وتفعيل الكوبون وقواعده في التقسيم
                </button>

                <div className="space-y-1.5 pt-1">
                  {coupons.map((c) => {
                    const ruleSummary = [
                      c.minOrderSar <= 0 ? 'بدون حد أدنى' : `≥${c.minOrderSar} ر.س`,
                      c.maxDiscountSar ? `سقف ${c.maxDiscountSar} ر.س` : '',
                      c.excludeDiscountedItems ? 'يستثني الفلاش' : '',
                      c.excludedKeywords?.length ? `مستثنى: ${c.excludedKeywords.join('/')}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const picked = selectedSplitCouponCodes.includes(c.code);
                    return (
                      <div
                        key={c.code}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 px-3 py-2 text-[11px] dark:border-[#2D2354] dark:bg-[#1B1536]/60"
                      >
                        <div className="min-w-0">
                          <span className="font-black text-[#5B21B6] dark:text-[#C4B5FD]">{c.code}</span>{' '}
                          <span className="font-bold text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                            ({c.type === 'percent' ? `${c.value}%` : `${c.value} ر.س`})
                          </span>
                          <span className="text-[#6B7671] dark:text-[#A79CC8]"> · {ruleSummary}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleSplitCouponSelection(c.code)}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-extrabold ${
                              picked
                                ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                                : 'border-gray-200 bg-white text-gray-600 dark:border-[#342370] dark:bg-[#130F24] dark:text-[#A79CC8]'
                            }`}
                          >
                            {picked ? '✓ بالتقسيم' : '+ ضم للتقسيم'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleCoupon(c.code)}
                            className={`rounded-lg border px-2 py-1 text-[10px] font-extrabold ${
                              c.active
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'border-gray-200 bg-gray-100 text-gray-500 dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#7D72A3]'
                            }`}
                          >
                            {c.active ? 'مفعّل' : 'موقوف'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </form>
            </div>
          </div>

          {/* Way 1: Real SHEIN Cart Verification (up to 99 items) */}
          <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-xs space-y-3 dark:border-blue-900/50 dark:bg-[#130F24]">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-black text-blue-950 dark:text-blue-200">
                <Link2 className="h-4 w-4 text-blue-600" />
                <span>المرحلة الثالثة: مطابقة سلة شي إن الحقيقية ⬅️ التطبيق (حتى 99 قطعة)</span>
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
                الصق رابط سلة شي إن الحقيقي للمطابقة وكشف أي اختلاف قبل اعتماد الكوبونات وتوزيع القطع.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={realSheinCartUrl}
                onChange={(e) => setRealSheinCartUrl(e.target.value)}
                placeholder="الصق رابط سلة شي إن الحقيقي (أو عدة روابط / معرفات حتى 99 قطعة)"
                className="flex-1 rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs focus:border-blue-500 focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
              <button
                type="button"
                disabled={fetchingSheinCart || !isOnline}
                onClick={handleFetchRealSheinCart}
                className="min-h-[44px] shrink-0 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-55 disabled:cursor-not-allowed"
              >
                {fetchingSheinCart
                  ? 'جاري الجلب والمطابقة...'
                  : !isOnline
                  ? 'جلب السلة (بلا إنترنت)'
                  : 'جلب ومطابقة السلة'}
              </button>
            </div>
            {sheinCartError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {sheinCartError}
              </div>
            )}

            {comparison && (
              <div className="space-y-2.5">
                <div
                  className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-bold ${
                    comparison.discrepancyCount > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  }`}
                >
                  {comparison.discrepancyCount > 0 ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  )}
                  <div>
                    <div>
                      {comparison.discrepancyCount > 0
                        ? `تنبيه قبل اعتماد الكوبون: تم رصد ${comparison.discrepancyCount} فروقات بين سلة شي إن الحقيقية وطلبات العملاء (مطابق: ${comparison.matchedCount}).`
                        : `مطابقة كاملة 100%! جميع الأصناف (${comparison.matchedCount}) متطابقة وجاهزة لاعتماد الكوبون.`}
                    </div>
                    <div className="mt-1 text-[11px] tabular-nums opacity-85">
                      مجموع طلبات العملاء: {comparison.ordersTotalSar.toFixed(2)} ر.س · مجموع سلة شي إن:{' '}
                      {comparison.sheinTotalSar.toFixed(2)} ر.س
                    </div>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-xl border border-gray-100 dark:border-[#2D2354]">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-gray-50 font-extrabold text-[#374151] dark:bg-[#1B1536] dark:text-[#D5CEEC]">
                      <tr>
                        <th className="px-2.5 py-2">القطعة</th>
                        <th className="px-2.5 py-2 text-center">الطلبات</th>
                        <th className="px-2.5 py-2 text-center">شي إن</th>
                        <th className="px-2.5 py-2">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#2D2354]">
                      {comparison.rows.map((r: SheinCartOrderDiscrepancy) => (
                        <tr key={r.goodsId}>
                          <td className="px-2.5 py-1.5">
                            <div className="line-clamp-1 font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                              {r.title}
                            </div>
                            <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                              #{r.goodsId}{' '}
                              {r.orderNos.length > 0 ? `· طلبات: ${r.orderNos.join(', ')}` : ''}
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5 text-center tabular-nums">
                            ×{r.orderQty}
                            {r.orderPriceSar > 0 ? ` (${r.orderPriceSar.toFixed(1)})` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 text-center tabular-nums">
                            ×{r.sheinQty}
                            {r.sheinPriceSar > 0 ? ` (${r.sheinPriceSar.toFixed(1)})` : ''}
                          </td>
                          <td className="px-2.5 py-1.5 font-extrabold">
                            {r.kind === 'matched' && <span className="text-emerald-600">مطابق ✓</span>}
                            {r.kind === 'missing_in_shein' && (
                              <span className="text-red-600">ناقص في شي إن</span>
                            )}
                            {r.kind === 'extra_in_shein' && (
                              <span className="text-amber-600">إضافي في شي إن</span>
                            )}
                            {r.kind === 'qty_mismatch' && (
                              <span className="text-amber-600">فرق كمية</span>
                            )}
                            {r.kind === 'price_mismatch' && (
                              <span className="text-blue-600">فرق سعر</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 3: التقسيم والرفع + صينية فرز مستقلة لكل كوبون */}
      {roomTab === 'split' && (
        <div className="space-y-4">
          {/* Controls Header */}
          <div className="rounded-2xl border border-[#DDD6FE] bg-white p-3.5 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                تعدد الكوبونات وتوزيع القطع وفرز كل كوبون على حده
              </div>
              <button
                type="button"
                onClick={handleSelectAllActiveCoupons}
                className="text-[11px] font-extrabold text-[#5B21B6] hover:underline dark:text-[#C4B5FD]"
              >
                تحديد الكوبونات النشطة ({activeCoupons.length})
              </button>
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {coupons.map((c) => {
                const picked = selectedSplitCouponCodes.includes(c.code);
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => toggleSplitCouponSelection(c.code)}
                    className={`shrink-0 min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-extrabold whitespace-nowrap transition ${
                      picked
                        ? 'border-[#7C3AED] bg-[#EDE9FE] text-[#5B21B6] dark:border-[#8B5CF6] dark:bg-[#2A1F5D] dark:text-[#F5F3FF]'
                        : 'border-gray-200 bg-white text-[#4B5563] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#A79CC8]'
                    }`}
                  >
                    {picked ? '✓ ' : ''}
                    {c.code} ({c.type === 'percent' ? `${c.value}%` : `${c.value} ر.س`})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: 'max_savings', label: 'توجيه لأعلى توفير' },
                  { key: 'priority_waterfall', label: 'ملء بالأولوية' },
                  { key: 'manual', label: 'توزيع يدوي' },
                ] as const
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setDistributionMode(m.key)}
                  className={`min-h-[42px] rounded-xl border px-2 py-2 text-xs font-extrabold whitespace-nowrap transition ${
                    distributionMode === m.key
                      ? 'border-[#7C3AED] bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                      : 'border-gray-200 bg-white text-[#374151] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#D5CEEC]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  أسلوب التحزيم
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as CouponSplitStrategy)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-2.5 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                >
                  <option value="balanced">متوازن</option>
                  <option value="max_discount">أقصى خصم</option>
                  <option value="fewest_shipments">أقل شحنات</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  سقف الدفعة (ر.س)
                </label>
                <input
                  type="number"
                  min="0"
                  value={maxBatchSarInput}
                  onChange={(e) => setMaxBatchSarInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-2.5 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  أقصى قطع/دفعة
                </label>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={maxPiecesPerBatchInput}
                  onChange={(e) => setMaxPiecesPerBatchInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3E0] px-2.5 py-2 text-xs font-bold tabular-nums dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  حساب التقسيم الافتراضي
                </label>
                <input
                  type="text"
                  value={defaultAccountTag}
                  onChange={(e) => setDefaultAccountTag(e.target.value)}
                  placeholder="S12"
                  className="w-full rounded-xl border border-[#DCE3E0] px-2.5 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                />
              </div>
            </div>

            {/* 3-Stage Eligibility Strip (unboxed tabular metadata) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2.5 text-[11px] font-bold text-[#6B7671] tabular-nums dark:border-[#2D2354] dark:text-[#A79CC8]">
              <span>
                إجمالي البنود: {splitResult.stageSummary.totalLines} · مشمولة وموزعة:{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">
                  {splitResult.stageSummary.eligibleAssignedLines}
                </strong>{' '}
                · مستثناة بالقواعد/OCR: {splitResult.stageSummary.ruleExcludedLines} · مرفوضة من شي إن:{' '}
                {splitResult.stageSummary.sheinRejectedLines}
              </span>
              {(excludedItemKeys.length > 0 ||
                Object.keys(sheinRejectedByCoupon).length > 0 ||
                Object.keys(manualAssignments).length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setExcludedItemKeys([]);
                    setSheinRejectedByCoupon({});
                    setManualAssignments({});
                    showToast('تمت إعادة ضبط الاستثناءات والتوجيه اليدوي ✓', 'info');
                  }}
                  className="text-[11px] font-extrabold text-[#5B21B6] hover:underline dark:text-[#C4B5FD]"
                >
                  إعادة ضبط الاستثناءات والتوجيه
                </button>
              )}
            </div>
          </div>

          {/* Per-Coupon Independent Tray Tabs */}
          {splitResult.trays.length > 0 && (
            <div className="rounded-2xl border border-[#E9D5FF] bg-white px-2 pt-2 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveSplitTrayCode('ALL')}
                  className={`shrink-0 min-h-[42px] border-b-2 px-3 py-2 text-xs font-black whitespace-nowrap tabular-nums transition ${
                    activeSplitTrayCode === 'ALL'
                      ? 'border-[#7C3AED] text-[#5B21B6] dark:border-[#8B5CF6] dark:text-[#DDD6FE]'
                      : 'border-transparent text-[#6B7671] dark:text-[#A79CC8]'
                  }`}
                >
                  كل الدفعات ({splitBatches.length})
                </button>
                {splitResult.trays.map((tray) => {
                  const active = activeSplitTrayCode === tray.coupon.code;
                  return (
                    <button
                      key={tray.coupon.code}
                      type="button"
                      onClick={() => setActiveSplitTrayCode(tray.coupon.code)}
                      className={`shrink-0 min-h-[42px] border-b-2 px-3 py-2 text-xs font-black whitespace-nowrap tabular-nums transition ${
                        active
                          ? 'border-[#7C3AED] text-[#5B21B6] dark:border-[#8B5CF6] dark:text-[#DDD6FE]'
                          : 'border-transparent text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      صينية {tray.coupon.code} ({tray.totalPieces} قطعة · -
                      {tray.totalDiscountSar.toFixed(0)} ر.س)
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setActiveSplitTrayCode('UNASSIGNED')}
                  className={`shrink-0 min-h-[42px] border-b-2 px-3 py-2 text-xs font-black whitespace-nowrap tabular-nums transition ${
                    activeSplitTrayCode === 'UNASSIGNED'
                      ? 'border-amber-600 text-amber-700 dark:border-amber-400 dark:text-amber-300'
                      : 'border-transparent text-[#6B7671] dark:text-[#A79CC8]'
                  }`}
                >
                  غير مشمولة / مرفوضة ({splitResult.unassignedItems.length})
                </button>
              </div>
            </div>
          )}

          {/* Selected Per-Coupon Tray Summary Strip + Standalone Manifest Copy */}
          {activeSplitTrayCode !== 'ALL' &&
            activeSplitTrayCode !== 'UNASSIGNED' &&
            (() => {
              const tray = splitResult.trays.find((t) => t.coupon.code === activeSplitTrayCode);
              if (!tray) return null;
              const trayItems = tray.batches.flatMap((b) => b.items);
              const trayAccountTag = tray.batches[0]?.splitAccountTag || defaultAccountTag;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DDD6FE] bg-[#FAF7FF] px-4 py-3 text-xs dark:border-[#342370] dark:bg-[#1B1536]">
                  <div className="space-y-0.5 tabular-nums">
                    <div className="font-black text-[#5B21B6] dark:text-[#DDD6FE]">
                      كشف مستقل لكوبون {tray.coupon.code} · {tray.batches.length} دفعة · {tray.totalPieces} قطعة
                    </div>
                    <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      الإجمالي: {tray.totalSubtotalSar.toFixed(2)} ر.س · الخصم: -
                      {tray.totalDiscountSar.toFixed(2)} ر.س · الصافي: {tray.totalNetSar.toFixed(2)} ر.س
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const manifest = buildCouponSortManifestText({
                        couponCode: tray.coupon.code,
                        accountTag: trayAccountTag,
                        items: trayItems,
                        subtotalSar: tray.totalSubtotalSar,
                        discountSar: tray.totalDiscountSar,
                        netSar: tray.totalNetSar,
                      });
                      navigator.clipboard?.writeText(manifest);
                      showToast(`تم نسخ كشف الفرز والشراء المستقل لكوبون ${tray.coupon.code} ✓`, 'success');
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#7C3AED] bg-white px-3 py-1.5 text-xs font-extrabold text-[#5B21B6] hover:bg-[#EDE9FE] dark:border-[#6D47FF] dark:bg-[#130F24] dark:text-[#DDD6FE]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>نسخ كشف فرز {tray.coupon.code}</span>
                  </button>
                </div>
              );
            })()}

          {/* Unassigned / Excluded Items Tray */}
          {(activeSplitTrayCode === 'UNASSIGNED' ||
            (activeSplitTrayCode === 'ALL' && splitResult.unassignedItems.length > 0)) && (
            <div className="rounded-2xl border border-amber-300 bg-white p-4 shadow-xs space-y-2.5 dark:border-amber-900/60 dark:bg-[#130F24]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-amber-900 dark:text-amber-200">
                  قطع غير مشمولة بالخصم أو مرفوضة من شي إن ({splitResult.unassignedItems.length})
                </div>
                <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  يمكنك تحويلها لكوبون بديل أو طلب تعويض للعميل
                </span>
              </div>
              {splitResult.unassignedItems.length === 0 ? (
                <div className="py-4 text-center text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  جميع القطع مشمولة ضمن الكوبونات النشطة ✓
                </div>
              ) : (
                <div className="space-y-2">
                  {splitResult.unassignedItems.map((it) => (
                    <div
                      key={it.itemKey}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-xs dark:border-amber-900/40 dark:bg-[#1B1536]"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          <span className="font-black text-[#5B21B6] dark:text-[#C4B5FD]">
                            {it.shortCode} ·{' '}
                          </span>
                          {it.qty > 1 ? `×${it.qty} ` : ''}
                          {it.title}
                        </div>
                        <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                          {it.reasonAr}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) handleMoveItemToCoupon(it.itemKey, e.target.value);
                          }}
                          className="min-h-[36px] rounded-lg border border-[#DDD6FE] bg-white px-2 py-1 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                        >
                          <option value="">تحويل لكوبون...</option>
                          {coupons.map((c) => (
                            <option key={c.code} value={c.code}>
                              توجيه إلى {c.code}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onRequestReplacement({
                              orderId: it.orderId,
                              outOfStockNote: `قطعة غير مشمولة بالخصم: ${it.title}`,
                              targetGoodsId: it.goodsId,
                              targetPriceSar: it.unitPriceSar,
                            })
                          }
                          className="min-h-[36px] rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-extrabold text-red-600 dark:border-red-900/50 dark:bg-[#130F24] dark:text-red-400"
                        >
                          طلب بديل/تعويض
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Batches List */}
          {activeSplitTrayCode !== 'UNASSIGNED' && visibleSplitBatches.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
              لا توجد دفعات ضمن هذا التبويب — انتقل لتبويب «1. استلام الطلبات» واختر الطلبات أو حدد كوبوناً يحتوي قطعاً مشمولة.
            </div>
          ) : (
            <div className="space-y-4">
              {visibleSplitBatches.map((batch) => {
                const accountTag = batchAccountTags[batch.batchIndex] ?? batch.splitAccountTag;
                const sheinOrderRef = batchSheinRefs[batch.batchIndex] ?? '';
                const trackingNo = batchTrackingNos[batch.batchIndex] ?? '';
                const effectiveBatch: CouponSplitBatch = {
                  ...batch,
                  splitAccountTag: accountTag,
                };
                const targetCouponObj =
                  selectedSplitCoupons.find((c) => c.code === batch.couponCode) ||
                  coupons.find((c) => c.code === batch.couponCode);
                const templateText = buildPurchasingBatchTemplate({
                  batch: effectiveBatch,
                  couponCode: batch.couponCode,
                  staffPrimaryName: settings.defaultShippingSenderName || 'عبدالله عبدالعالم',
                  staffSecondaryName: 'فراس عبدالعالم',
                });
                const batchManifest = buildCouponSortManifestText({
                  couponCode: batch.couponCode,
                  accountTag,
                  sheinOrderRef: sheinOrderRef || undefined,
                  trackingNo: trackingNo || undefined,
                  items: effectiveBatch.items,
                  subtotalSar: batch.subtotalSar,
                  discountSar: batch.discountSar,
                  netSar: batch.netSar,
                });

                return (
                  <div
                    key={`${batch.couponCode}_${batch.batchIndex}`}
                    className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs space-y-3 dark:border-[#342370] dark:bg-[#130F24]"
                  >
                    {/* Header: couponCode + shortCodes + editable accountTag */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-[#7C3AED] px-2.5 py-1 text-xs font-black text-white dark:bg-[#5B2EFF]">
                          كوبون {batch.couponCode} · دفعة #{batch.batchIndex}
                        </span>
                        <span className="text-xs font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                          {batch.shortCodes.join(' · ')}
                        </span>
                        <span
                          className={`text-[11px] font-extrabold ${
                            batch.meetsCouponMin
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {batch.meetsCouponMin
                            ? '· مستوفية ✓'
                            : `· تحتاج ≥ ${targetCouponObj?.minOrderSar ?? 0} ر.س`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] px-2.5 py-1 text-xs font-extrabold dark:border-[#342370] dark:bg-[#1B1536]">
                        <span>حساب الشراء:</span>
                        <input
                          type="text"
                          value={accountTag}
                          onChange={(e) =>
                            setBatchAccountTags((prev) => ({
                              ...prev,
                              [batch.batchIndex]: e.target.value,
                            }))
                          }
                          className="w-14 bg-transparent text-center font-black text-[#5B21B6] focus:outline-none dark:text-[#DDD6FE]"
                        />
                      </div>
                    </div>

                    {/* Optional SHEIN Order Ref & Tracking input before confirmation */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={sheinOrderRef}
                        onChange={(e) =>
                          setBatchSheinRefs((prev) => ({
                            ...prev,
                            [batch.batchIndex]: e.target.value,
                          }))
                        }
                        placeholder="رقم طلب شي إن (مثال: GSN418290) — اختياري"
                        className="rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                      />
                      <input
                        type="text"
                        value={trackingNo}
                        onChange={(e) =>
                          setBatchTrackingNos((prev) => ({
                            ...prev,
                            [batch.batchIndex]: e.target.value,
                          }))
                        }
                        placeholder="رقم التتبع / البوليصة لفرز المستودع — اختياري"
                        className="rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                      />
                    </div>

                    {/* Items List with manual move + Stage 3 "لا يشملها الكوبون" */}
                    <div className="rounded-xl border border-gray-100 bg-[#FAF7FF]/50 p-3 space-y-2 dark:border-[#2D2354] dark:bg-[#1B1536]/60">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                        <span>
                          القطع ({batch.items.length} بند · {batch.piecesCount} قطعة)
                        </span>
                        <span className="text-[#7C3AED] dark:text-[#C4B5FD]">
                          قبل: {batch.subtotalSar.toFixed(2)} · خصم: -{batch.discountSar.toFixed(2)} ·
                          الصافي: {batch.netSar.toFixed(2)} ر.س
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {batch.items.map((it) => (
                          <div
                            key={it.itemKey}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-2 text-xs dark:bg-[#130F24]"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="shrink-0 font-black text-[#5B21B6] tabular-nums dark:text-[#C4B5FD]">
                                  {it.shortCode} ·
                                </span>
                                <span className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                                  {it.qty > 1 ? `×${it.qty} ` : ''}
                                  {it.title}
                                </span>
                              </div>
                              {it.eligibilityReasonAr && (
                                <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                                  {it.eligibilityReasonAr} · #{it.goodsId}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                              {selectedSplitCoupons.length > 1 && (
                                <select
                                  value={it.appliedCouponCode || batch.couponCode}
                                  onChange={(e) => {
                                    if (e.target.value !== batch.couponCode) {
                                      handleMoveItemToCoupon(it.itemKey, e.target.value);
                                    }
                                  }}
                                  title="نقل القطعة إلى كوبون آخر"
                                  className="min-h-[34px] rounded-lg border border-[#DDD6FE] bg-[#FAF7FF] px-2 py-1 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                                >
                                  {selectedSplitCoupons.map((c) => (
                                    <option key={c.code} value={c.code}>
                                      {c.code}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  handleMarkItemSheinRejected(it.itemKey, batch.couponCode, it.shortCode)
                                }
                                className="min-h-[34px] rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-extrabold text-amber-800 hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
                              >
                                لا يشملها الكوبون
                              </button>
                              <a
                                href={it.productUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[34px] items-center gap-1 px-1.5 text-[11px] font-extrabold text-[#5B21B6] hover:underline dark:text-[#C4B5FD]"
                              >
                                <ExternalLink className="h-3 w-3" />
                                <span>فتح</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  setExcludedItemKeys((prev) => [...prev, it.itemKey]);
                                  showToast(
                                    `تم استبعاد قطعة ${it.shortCode} وإرسال تنبيه بديل/استرداد للطلب #${it.orderNo}`,
                                    'info',
                                  );
                                }}
                                className="inline-flex min-h-[34px] items-center gap-0.5 px-1 text-[11px] font-extrabold text-red-600 hover:underline dark:text-red-400"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>استبعاد</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Ready-to-copy Batch Template Preview */}
                    <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-1.5 dark:border-[#2D2354] dark:bg-[#1B1536]">
                      <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                        معاينة القالب الجاهز للنسخ:
                      </div>
                      <pre className="whitespace-pre-wrap break-all font-sans text-xs leading-relaxed text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {templateText}
                      </pre>
                    </div>

                    {/* Action Buttons */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => onSendBatchToShein(effectiveBatch, batch.couponCode)}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-4 py-2.5 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#130F24] dark:text-[#DDD6FE]"
                      >
                        <Globe className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                        <span>تجهيز بمتصفح شي إن 🚀</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(templateText);
                          showToast(`تم نسخ قالب الدفعة #${batch.batchIndex} ✓`, 'success');
                        }}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-4 py-2.5 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#130F24] dark:text-[#DDD6FE]"
                      >
                        <Copy className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                        <span>نسخ قالب المشتريات</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(batchManifest);
                          showToast(`تم نسخ كشف فرز كوبون ${batch.couponCode} ✓`, 'success');
                        }}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-4 py-2.5 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#130F24] dark:text-[#DDD6FE]"
                      >
                        <ClipboardCheck className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                        <span>نسخ كشف فرز الكوبون</span>
                      </button>
                      <a
                        href={batch.shareUrl || 'https://m.shein.com/ar/'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-4 py-2.5 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#130F24] dark:text-[#DDD6FE]"
                      >
                        <ExternalLink className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                        <span>فتح السلة في شي إن</span>
                      </a>
                    </div>

                    {/* Primary Solid Purple CTA */}
                    <button
                      type="button"
                      onClick={() =>
                        handleConfirmPurchaseBatch(
                          effectiveBatch,
                          accountTag,
                          templateText,
                          sheinOrderRef,
                          trackingNo,
                        )
                      }
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#7C3AED] px-5 py-3 text-xs font-black text-white shadow-sm transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>تأكيد الشراء وترحيلها لفرز {batch.couponCode}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 4: تم الطلب — موثق حسب كل كوبون */}
      {roomTab === 'ordered' && (
        <div className="space-y-3">
          {orderedCouponCodes.length > 0 && (
            <div className="rounded-2xl border border-[#E9D5FF] bg-white px-2 pt-2 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setOrderedCouponFilter('ALL')}
                  className={`shrink-0 min-h-[40px] border-b-2 px-3 py-2 text-xs font-black whitespace-nowrap tabular-nums transition ${
                    orderedCouponFilter === 'ALL'
                      ? 'border-[#7C3AED] text-[#5B21B6] dark:border-[#8B5CF6] dark:text-[#DDD6FE]'
                      : 'border-transparent text-[#6B7671] dark:text-[#A79CC8]'
                  }`}
                >
                  كل الكوبونات ({purchasedBatches.length})
                </button>
                {orderedCouponCodes.map((code) => {
                  const cnt = purchasedBatches.filter((b) => b.couponCode === code).length;
                  const active = orderedCouponFilter === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setOrderedCouponFilter(code)}
                      className={`shrink-0 min-h-[40px] border-b-2 px-3 py-2 text-xs font-black whitespace-nowrap tabular-nums transition ${
                        active
                          ? 'border-[#7C3AED] text-[#5B21B6] dark:border-[#8B5CF6] dark:text-[#DDD6FE]'
                          : 'border-transparent text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      كوبون {code} ({cnt})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {visiblePurchasedBatches.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center text-xs font-bold text-[#6B7671] shadow-xs dark:border dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#A79CC8]">
              لا توجد دفعات مؤكدة بعد — بعد مراجعة دفعات التقسيم اضغط «تأكيد الشراء» لتوثيقها وإرسالها إلى فرز المستودع.
            </div>
          ) : (
            visiblePurchasedBatches.map((pb) => {
              const items = pb.items || [];
              const sortedPieces = items
                .filter((it) => it.sortStatus === 'sorted')
                .reduce((s, it) => s + it.qty, 0);
              const manifest = buildCouponSortManifestText({
                couponCode: pb.couponCode,
                accountTag: pb.accountTag,
                sheinOrderRef: pb.sheinOrderRef,
                trackingNo: pb.trackingNo,
                items,
                subtotalSar: pb.subtotalSar,
                discountSar: pb.discountSar,
                netSar: pb.netSar,
              });

              return (
                <div
                  key={pb.id}
                  className="rounded-2xl border border-emerald-300 bg-white p-4 shadow-xs space-y-2.5 dark:border-emerald-900/50 dark:bg-[#130F24]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-emerald-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                        كوبون {pb.couponCode}
                      </span>
                      <span className="text-xs font-black text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                        حساب {pb.accountTag} · {pb.piecesCount} قطعة · مفروز {sortedPieces}/
                        {pb.piecesCount}
                      </span>
                    </div>
                    <span className="text-xs font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                      {pb.netSar.toFixed(2)} ر.س
                    </span>
                  </div>

                  <div className="text-[11px] text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                    الرموز: {pb.shortCodes.join(' · ')} · {formatDateAr(pb.confirmedAt)}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={pb.sheinOrderRef || ''}
                      onChange={(e) =>
                        updateConfirmedBatchField(pb.id, { sheinOrderRef: e.target.value })
                      }
                      placeholder="رقم طلب شي إن..."
                      className="rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 px-3 py-1.5 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                    <input
                      type="text"
                      value={pb.trackingNo || ''}
                      onChange={(e) =>
                        updateConfirmedBatchField(pb.id, { trackingNo: e.target.value })
                      }
                      placeholder="رقم التتبع / البوليصة..."
                      className="rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 px-3 py-1.5 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                    />
                  </div>

                  <pre className="whitespace-pre-wrap break-all rounded-xl border border-gray-100 bg-[#FAF7FF]/60 p-2.5 font-sans text-[11px] text-[#1B1F1D] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#F5F3FF]">
                    {pb.templateText}
                  </pre>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(pb.templateText);
                        showToast('تم نسخ القالب ✓', 'success');
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      نسخ القالب
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(manifest);
                        showToast(`تم نسخ كشف فرز ${pb.couponCode} ✓`, 'success');
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      نسخ كشف الكوبون
                    </button>
                    {pb.orderIds.map((oid) => (
                      <button
                        key={oid}
                        type="button"
                        onClick={() => onOpenOrder(oid)}
                        className="min-h-[38px] rounded-xl bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#7C3AED] hover:underline dark:bg-[#1B1536] dark:text-[#C4B5FD]"
                      >
                        عرض تفاصيل الطلب
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <BarcodeScannerModal
        open={roomScannerOpen}
        onClose={() => setRoomScannerOpen(false)}
        title="مسح باركود في غرفة المشتريات"
        subtitle="وجّه الكاميرا نحو باركود الشحنة أو رمز القطعة للبحث المباشر عن الطلب"
        onDetected={({ code }) => {
          setOrderQuickSearch(code);
          setRoomScannerOpen(false);
          showToast(`تم البحث بالرمز: ${code} ✓`, 'success');
        }}
      />
    </div>
  );
};

// ==================== الطلبات الخارجية — خدمة العملاء ====================

const AdminExternalOrdersView: React.FC<{
  orders: Order[];
  coupons: Coupon[];
  settings: ReturnType<typeof useSeloo>['settings'];
  onCreateExternalOrder: ReturnType<typeof useSeloo>['createExternalOrder'];
  onOpenOrder: (orderId: string) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ orders, coupons, settings, onCreateExternalOrder, onOpenOrder, showToast }) => {
  const { isOnline, registerRetryAction } = useSeloo();
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [city, setCity] = useState<string>(YEMEN_GOVERNORATES[0] || 'تعز');
  const [district, setDistrict] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [currency, setCurrency] = useState<AppCurrency>('north');
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>('half_deferred');
  const [shippingMethod, setShippingMethod] =
    useState<ShippingDispatchDetails['method']>('governorate_office');
  const [couponCode, setCouponCode] = useState('');
  const [depositPaidLocal, setDepositPaidLocal] = useState('');
  const [senderName, setSenderName] = useState('');
  const [refNo, setRefNo] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [importInput, setImportInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [items, setItems] = useState<CartItem[]>([]);
  const [manualTitle, setManualTitle] = useState('');
  const [manualPriceSar, setManualPriceSar] = useState('');
  const [manualQty, setManualQty] = useState('1');
  const [manualColor, setManualColor] = useState('أسود');
  const [manualSize, setManualSize] = useState('M');

  const activeCouponObj = useMemo(
    () =>
      coupons.find(
        (c) => c.active && c.code.toUpperCase() === couponCode.trim().toUpperCase(),
      ) || null,
    [coupons, couponCode],
  );

  const previewEstimate = useMemo(() => {
    if (items.length === 0) return null;
    return estimateCheckoutPrice({
      items,
      currency,
      settings,
      coupon: activeCouponObj,
      deliveryMethod: shippingMethod,
    });
  }, [items, currency, settings, activeCouponObj, shippingMethod]);

  const externalOrders = useMemo(
    () => orders.filter((o) => o.source === 'external_whatsapp'),
    [orders],
  );

  const handleImportSheinItems = async () => {
    const raw = importInput.trim();
    if (!raw) {
      showToast('الصق رابط سلة شي إن أو رابط/رقم قطعة', 'error');
      return;
    }
    if (!isOnline) {
      registerRetryAction('استيراد قطع الطلب الخارجي', handleImportSheinItems);
      showToast('لا يوجد اتصال بالإنترنت لاستيراد القطع من الخادم', 'error');
      return;
    }
    setImporting(true);
    try {
      const cartRes = await fetchRealSheinCartForSplit(raw);
      if (cartRes.ok && cartRes.items.length > 0) {
        setItems((prev) => [...prev, ...cartRes.items].slice(0, SELOO_CONFIG.maxLinesPerCart));
        setImportInput('');
        showToast(`تم استيراد ${cartRes.items.length} قطعة للطلب الخارجي ✓`, 'success');
        return;
      }
      const res = await fetch('/api/shein-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: raw }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        product?: {
          goodsId?: string;
          titleAr?: string;
          title?: string;
          imageUrl?: string;
          priceSar?: number;
          colors?: string[];
          sizes?: string[];
          productUrl?: string;
        };
      };
      if (res.ok && data.ok && data.product?.goodsId) {
        const gid = data.product.goodsId;
        const nextItem: CartItem = {
          lineId: `ext_${Date.now()}_${items.length}`,
          goodsId: gid,
          title: data.product.titleAr || data.product.title || `قطعة شي إن #${gid}`,
          imageUrl: data.product.imageUrl || '/assets/images/catalog/dress.jpg',
          sourceUrl: data.product.productUrl || `https://m.shein.com/ar/pdsearch/${gid}/`,
          sourcePrice: Math.max(1, Number(data.product.priceSar) || 45),
          sourceCurrency: 'SAR',
          quantity: 1,
          color: data.product.colors?.[0] || 'أسود',
          size: data.product.sizes?.[0] || 'M',
          options: {},
          sourceStore: 'SHEIN',
          sku: `SH-${gid}`,
          variantId: '',
        };
        setItems((prev) => [...prev, nextItem].slice(0, SELOO_CONFIG.maxLinesPerCart));
        setImportInput('');
        showToast('تمت إضافة القطعة من SHEIN للطلب الخارجي ✓', 'success');
        return;
      }
      showToast('تعذر سحب الرابط — يمكنك إضافة القطعة يدوياً من النموذج أدناه', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleAddManualItem = () => {
    const pSar = Number(manualPriceSar);
    if (!manualTitle.trim() || !Number.isFinite(pSar) || pSar <= 0) {
      showToast('أدخل اسم القطعة والسعر بالريال السعودي', 'error');
      return;
    }
    const gid = String(Date.now()).slice(-8);
    setItems((prev) =>
      [
        ...prev,
        {
          lineId: `ext_m_${Date.now()}`,
          goodsId: gid,
          title: manualTitle.trim(),
          imageUrl: '/assets/images/catalog/dress.jpg',
          sourceUrl: `https://m.shein.com/ar/pdsearch/${gid}/`,
          sourcePrice: pSar,
          sourceCurrency: 'SAR',
          quantity: Math.max(1, Math.min(99, Number(manualQty) || 1)),
          color: manualColor.trim() || 'أسود',
          size: manualSize.trim() || 'M',
          options: {},
          sourceStore: 'SHEIN',
          sku: `EXT-${gid}`,
          variantId: '',
        },
      ].slice(0, SELOO_CONFIG.maxLinesPerCart),
    );
    setManualTitle('');
    setManualPriceSar('');
    setManualQty('1');
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const created = onCreateExternalOrder({
      customerName,
      phone,
      whatsapp: whatsapp || phone,
      city,
      district,
      addressLine: addressLine || district || city,
      currency,
      paymentPlan,
      items,
      couponCode: couponCode.trim() || undefined,
      depositPaidLocal: Number(depositPaidLocal) || 0,
      senderName: senderName.trim() || undefined,
      refNo: refNo.trim() || undefined,
      proofUrl: proofUrl.trim() || undefined,
      shippingMethod,
      notes: notes.trim() || undefined,
    });
    if (created) {
      setCustomerName('');
      setPhone('');
      setWhatsapp('');
      setDistrict('');
      setAddressLine('');
      setCouponCode('');
      setDepositPaidLocal('');
      setSenderName('');
      setRefNo('');
      setProofUrl('');
      setNotes('');
      setItems([]);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmitOrder}
        className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs space-y-4 dark:border-emerald-900/50 dark:bg-[#130F24]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              <span>تسجيل طلب خارجي جديد (عملاء الواتساب — خدمة العملاء)</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
              سجّل طلبات عملاء الواتساب مباشرة ليظهر في النظام والمحاسبة والشحن وتقسيم الكوبونات بكامل بياناته وإيصاله.
            </p>
          </div>
          <span className="rounded-xl bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            الطلبات الخارجية المسجلة: {externalOrders.length}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              اسم العميل *
            </label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="مثال: أميرة القباطي"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              رقم الجوال *
            </label>
            <input
              type="text"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="77XXXXXXX"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              واتساب (إن اختلف)
            </label>
            <input
              type="text"
              dir="ltr"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="اختياري"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              المحافظة
            </label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              {YEMEN_GOVERNORATES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              المديرية
            </label>
            <input
              type="text"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="مثال: القاهرة / المنصورة"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              العنوان التفصيلي
            </label>
            <input
              type="text"
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="الشارع / أقرب معلم"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              العملة
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as AppCurrency)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              {(Object.keys(CURRENCY_META) as AppCurrency[]).map((c) => (
                <option key={c} value={c}>
                  {CURRENCY_META[c].labelAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              خطة السداد
            </label>
            <select
              value={paymentPlan}
              onChange={(e) => setPaymentPlan(e.target.value as PaymentPlan)}
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              <option value="half_deferred">طلب آجل (50% مقدم)</option>
              <option value="full">دفع كامل 100%</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              طريقة الشحن
            </label>
            <select
              value={shippingMethod}
              onChange={(e) =>
                setShippingMethod(e.target.value as ShippingDispatchDetails['method'])
              }
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            >
              <option value="governorate_office">مكتب نقل للمحافظات</option>
              <option value="local">توصيل محلي للمنزل</option>
              <option value="customer_driver">سائق خاص بالعميل</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              كود الخصم (اختياري)
            </label>
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="OPEN20"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold uppercase dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 space-y-2.5 dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
            القطع والمنتجات ({items.length} أصناف · {items.reduce((s, it) => s + it.quantity, 0)}{' '}
            قطعة)
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="الصق رابط سلة شي إن (حتى 99 قطعة) أو رابط منتج أو Goods ID"
              className="flex-1 rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <button
              type="button"
              disabled={importing || !isOnline}
              onClick={handleImportSheinItems}
              className="shrink-0 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#5B21B6] disabled:opacity-55 disabled:cursor-not-allowed"
            >
              {importing
                ? 'جاري الجلب...'
                : !isOnline
                ? 'استيراد (بلا إنترنت)'
                : 'استيراد من شي إن'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
            <input
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="اسم قطعة يدوية"
              className="col-span-2 rounded-xl border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <input
              type="number"
              min="1"
              step="0.5"
              value={manualPriceSar}
              onChange={(e) => setManualPriceSar(e.target.value)}
              placeholder="السعر ر.س"
              className="rounded-xl border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <input
              type="number"
              min="1"
              max="99"
              value={manualQty}
              onChange={(e) => setManualQty(e.target.value)}
              placeholder="الكمية"
              className="rounded-xl border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <input
              type="text"
              value={`${manualColor} / ${manualSize}`}
              onChange={(e) => {
                const [c = '', s = ''] = e.target.value.split('/').map((x) => x.trim());
                setManualColor(c);
                setManualSize(s || 'M');
              }}
              placeholder="اللون / المقاس"
              className="rounded-xl border border-[#DCE3E0] bg-white px-2.5 py-1.5 text-xs dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
            />
            <button
              type="button"
              onClick={handleAddManualItem}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#7C3AED] bg-white px-2.5 py-1.5 text-xs font-extrabold text-[#7C3AED] hover:bg-[#FAF7FF] dark:bg-[#130F24] dark:text-[#C4B5FD]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة</span>
            </button>
          </div>

          {items.length > 0 && (
            <div className="max-h-52 space-y-1.5 overflow-y-auto pt-1">
              {items.map((it) => (
                <div
                  key={it.lineId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs dark:bg-[#130F24]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {it.title}
                    </div>
                    <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                      {it.sourcePrice} ر.س × {it.quantity} · {it.color || '—'} · {it.size || '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.lineId === it.lineId
                              ? { ...x, quantity: Math.max(1, x.quantity - 1) }
                              : x,
                          ),
                        )
                      }
                      className="rounded-lg border px-2 py-0.5 text-xs font-bold dark:border-[#342370]"
                    >
                      -
                    </button>
                    <span className="min-w-4 text-center font-bold tabular-nums">{it.quantity}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.lineId === it.lineId
                              ? { ...x, quantity: Math.min(99, x.quantity + 1) }
                              : x,
                          ),
                        )
                      }
                      className="rounded-lg border px-2 py-0.5 text-xs font-bold dark:border-[#342370]"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((x) => x.lineId !== it.lineId))}
                      className="rounded-lg p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              دفعة مستلمة الآن ({CURRENCY_META[currency].shortAr})
            </label>
            <input
              type="number"
              min="0"
              value={depositPaidLocal}
              onChange={(e) => setDepositPaidLocal(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              اسم المحوّل
            </label>
            <input
              type="text"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="اختياري"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              مرجع الحوالة
            </label>
            <input
              type="text"
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
              placeholder="اختياري"
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              ملاحظات خدمة العملاء
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="تفاصيل محادثة الواتساب..."
              className="w-full rounded-xl border border-[#DCE3E0] px-3 py-2 text-xs font-bold dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />
          </div>
        </div>

        {previewEstimate && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-extrabold text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span>
              الإجمالي التقديري: {formatMoney(previewEstimate.totalLocal, currency)} (
              {previewEstimate.totalSar.toFixed(2)} ر.س)
            </span>
            {previewEstimate.discountSar > 0 && (
              <span>خصم الكوبون: -{previewEstimate.discountSar.toFixed(2)} ر.س</span>
            )}
          </div>
        )}

        <button
          type="submit"
          className="w-full rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white hover:bg-emerald-700"
        >
          حفظ وتسجيل الطلب الخارجي في النظام
        </button>
      </form>

      <div className="rounded-2xl bg-white p-4 shadow-xs space-y-2.5 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
        <h4 className="text-xs font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
          أحدث الطلبات الخارجية المسجلة عبر الواتساب ({externalOrders.length})
        </h4>
        {externalOrders.length === 0 ? (
          <div className="rounded-xl bg-[#FAF7FF] p-4 text-center text-xs font-bold text-[#6B7671] dark:bg-[#1B1536] dark:text-[#A79CC8]">
            لم يتم تسجيل طلبات واتساب خارجية بعد — استخدم النموذج أعلاه لإضافة أول طلب.
          </div>
        ) : (
          <div className="space-y-2">
            {externalOrders.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 p-3 text-xs dark:border-[#2D2354]"
              >
                <div>
                  <div className="flex items-center gap-1.5 font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                    <span>#{ord.orderNo}</span>
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-700">
                      واتساب خارجي
                    </span>
                    <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                      {ord.address.receiverName} · {ord.address.city}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    {ord.items.reduce((s, it) => s + it.qty, 0)} قطعة ·{' '}
                    {formatMoney(ord.totalLocal, ord.currency)}
                    {ord.externalNotes ? ` · ${ord.externalNotes}` : ''}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenOrder(ord.id)}
                    className="rounded-lg border border-[#DDD6FE] px-2.5 py-1 text-[11px] font-bold text-[#5B21B6] hover:bg-[#FAF7FF] dark:border-[#342370] dark:text-[#C4B5FD]"
                  >
                    عرض التفاصيل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const msg = buildWhatsAppOrderMessage(ord);
                      navigator.clipboard?.writeText(msg);
                      showToast('تم نسخ رسالة تأكيد الطلب للعميل على واتساب ✓', 'success');
                    }}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                  >
                    نسخ تأكيد واتساب
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};




