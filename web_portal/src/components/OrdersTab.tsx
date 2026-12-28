import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronLeft,
  Clock,
  FileSpreadsheet,
  MessageSquareText,
  Receipt,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ORDER_STATUS_META,
  ORDER_TABS,
  REFUND_STATUS_META,
  SHIPPING_MILESTONE_META,
  formatDateAr,
  formatMoney,
  formatRemainingHoursAr,
  remainingCancelWindowMs,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import type { Order, OrderStatus } from '../types/seloo';
import { buildOrderInvoicePdf } from '../services/orderInvoicePdf';

type StaffStatusGroup = 'all' | 'pending' | 'delivering' | 'completed' | OrderStatus;
type CustomerOrderFilter = OrderStatus | 'deferred' | 'reviews' | 'refunds' | null;

export const OrdersTab: React.FC = () => {
  const { orders, reviews, isStaff, openOrderDetail, openSubView, setActiveTab, reorderToCart } = useSeloo();
  const [selectedStatus, setSelectedStatus] = useState<CustomerOrderFilter>(() => {
    try {
      const preset = window.sessionStorage.getItem('seloo_orders_initial_filter');
      if (preset) {
        window.sessionStorage.removeItem('seloo_orders_initial_filter');
        if (preset === 'refunds') return 'refunds';
        if (preset === 'reviews') return 'reviews';
        if (preset === 'deferred') return 'deferred';
        if (
          preset === 'unpaid' ||
          preset === 'verifying' ||
          preset === 'processing' ||
          preset === 'shipped' ||
          preset === 'outForDelivery' ||
          preset === 'delivered' ||
          preset === 'cancelled'
        ) {
          return preset;
        }
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [customerSearch, setCustomerSearch] = useState('');
  const [staffSearch, setStaffSearch] = useState('');
  const [staffFilter, setStaffFilter] = useState<StaffStatusGroup>('all');

  useEffect(() => {
    const onJumpFilter = (ev: Event) => {
      const detail = (ev as CustomEvent<CustomerOrderFilter>).detail;
      setSelectedStatus(detail ?? null);
    };
    window.addEventListener('seloo:orders-filter', onJumpFilter);
    return () => window.removeEventListener('seloo:orders-filter', onJumpFilter);
  }, []);

  const deferredOrdersCount = useMemo(
    () => orders.filter((o) => o.paymentPlan === 'half_deferred').length,
    [orders],
  );

  const awaitingReviewOrdersCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'delivered' &&
          !o.review &&
          !reviews.some((r) => r.orderId === o.id),
      ).length,
    [orders, reviews],
  );

  const refundsOrdersCount = useMemo(
    () => orders.filter((o) => (o.refunds?.length ?? 0) > 0).length,
    [orders],
  );

  const customerTabs: Array<{ key: CustomerOrderFilter; labelAr: string; badge?: number }> = useMemo(
    () => [
      ORDER_TABS[0],
      {
        key: 'deferred' as const,
        labelAr: 'الطلبات الآجلة',
        badge: deferredOrdersCount,
      },
      ...ORDER_TABS.slice(1, 5), // unpaid, verifying, processing, shipped
      {
        key: 'reviews' as const,
        labelAr: 'تعليق',
        badge: awaitingReviewOrdersCount,
      },
      {
        key: 'refunds' as const,
        labelAr: 'إرجاع/استرداد الأموال',
        badge: refundsOrdersCount,
      },
      ...ORDER_TABS.slice(5), // delivered, cancelled
    ],
    [awaitingReviewOrdersCount, deferredOrdersCount, refundsOrdersCount],
  );

  const filteredOrders = useMemo(() => {
    const q = (isStaff ? staffSearch : customerSearch).trim().toLowerCase();
    return orders.filter((o) => {
      if (isStaff) {
        if (staffFilter === 'pending') {
          if (o.status !== 'unpaid' && o.status !== 'verifying' && o.status !== 'processing') {
            return false;
          }
        } else if (staffFilter === 'delivering') {
          if (o.status !== 'shipped' && o.status !== 'outForDelivery') {
            return false;
          }
        } else if (staffFilter === 'completed') {
          if (o.status !== 'delivered') return false;
        } else if (staffFilter !== 'all') {
          if (o.status !== staffFilter) return false;
        }

        if (q) {
          const matchesNo = o.orderNo.toLowerCase().includes(q);
          const matchesName = (o.address.receiverName || '').toLowerCase().includes(q);
          const matchesPhone = (o.address.phone || '').toLowerCase().includes(q);
          const matchesTrack = (o.trackingNo || '').toLowerCase().includes(q);
          const matchesItem = o.items.some((it) => it.title.toLowerCase().includes(q));
          if (!matchesNo && !matchesName && !matchesPhone && !matchesTrack && !matchesItem) {
            return false;
          }
        }
        return true;
      }

      if (selectedStatus === 'deferred') {
        if (o.paymentPlan !== 'half_deferred') return false;
      } else if (selectedStatus === 'reviews') {
        if (
          o.status !== 'delivered' ||
          o.review ||
          reviews.some((r) => r.orderId === o.id)
        ) {
          return false;
        }
      } else if (selectedStatus === 'refunds') {
        if ((o.refunds?.length ?? 0) === 0) return false;
      } else if (selectedStatus) {
        if (o.status !== selectedStatus) return false;
      }

      if (q) {
        const matchesNo = o.orderNo.toLowerCase().includes(q);
        const matchesItem = o.items.some(
          (it) => it.title.toLowerCase().includes(q) || it.goodsId.includes(q),
        );
        const matchesRef = (o.refunds ?? []).some((rf) =>
          rf.refundRefNo.toLowerCase().includes(q),
        );
        if (!matchesNo && !matchesItem && !matchesRef) return false;
      }
      return true;
    });
  }, [customerSearch, isStaff, orders, reviews, selectedStatus, staffFilter, staffSearch]);

  const staffQuickFilters: Array<{ key: StaffStatusGroup; label: string; count: number }> =
    useMemo(
      () => [
        { key: 'all', label: 'الكل', count: orders.length },
        {
          key: 'pending',
          label: 'قيد الانتظار',
          count: orders.filter(
            (o) => o.status === 'unpaid' || o.status === 'verifying' || o.status === 'processing',
          ).length,
        },
        {
          key: 'delivering',
          label: 'جاري التوصيل',
          count: orders.filter((o) => o.status === 'shipped' || o.status === 'outForDelivery')
            .length,
        },
        {
          key: 'completed',
          label: 'مكتمل',
          count: orders.filter((o) => o.status === 'delivered').length,
        },
      ],
      [orders],
    );

  return (
    <div className={`mx-auto min-h-full max-w-2xl pb-8 ${T.bgPage}`}>
      {isStaff ? (
        <div className={`px-4 py-3 space-y-2.5 ${T.subHeader}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-t-brand-ink">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              بحث وفلترة متقدمة للموظفين
            </div>
            <span className="text-[11px] font-bold text-t-muted tabular-nums">
              النتائج: {filteredOrders.length} / {orders.length}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-t-brand-accent" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="ابحث برقم الطلب (YS-...) أو اسم العميل أو الهاتف..."
                className={`w-full rounded-xl py-2 pr-9 pl-8 text-xs font-bold ${T.inputSoft}`}
              />
              {staffSearch && (
                <button
                  type="button"
                  onClick={() => setStaffSearch('')}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-t-muted hover:bg-t-surface-muted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value as StaffStatusGroup)}
              aria-label="تصفية حسب الحالة"
              className={`rounded-xl px-3 py-2 text-xs font-extrabold ${T.inputSoft}`}
            >
              <option value="all">كل الحالات ({orders.length})</option>
              <option value="pending">قيد الانتظار (غير مدفوع / تحقق / تجهيز)</option>
              <option value="delivering">جاري التوصيل (تم الشحن / التوصيل)</option>
              <option value="completed">مكتمل (تم التسليم)</option>
              <option value="cancelled">ملغي</option>
            </select>
          </div>

          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
            {staffQuickFilters.map((f) => {
              const active = staffFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStaffFilter(f.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    active ? T.pillActive : T.pillIdle
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-black tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-t-card text-t-brand-ink'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`px-4 pt-3 pb-2.5 space-y-2.5 ${T.subHeader}`}>
          {/* Customer Quick Search + إيصال shortcut */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-t-brand-accent" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="ابحث عن طلباتي: اسم المنتج / رقم الطلب / مرجع الاسترداد..."
                className={`w-full rounded-xl py-2 pr-9 pl-8 text-xs font-bold ${T.inputSoft}`}
              />
              {customerSearch && (
                <button
                  type="button"
                  onClick={() => setCustomerSearch('')}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-t-muted hover:bg-t-surface-muted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => openSubView('statement')}
              title="كشف الحساب المالي"
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-extrabold ${T.brandOutlineBtn}`}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span className="hidden sm:inline">كشف الحساب</span>
            </button>
            <button
              type="button"
              onClick={() => openSubView('receipts')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow-xs ${T.brandBtn}`}
            >
              <Receipt className="h-4 w-4" />
              <span>إيصال</span>
            </button>
          </div>

          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
            {customerTabs.map((t) => {
              const active = selectedStatus === t.key;
              return (
                <React.Fragment key={t.labelAr}>
                  <button
                    type="button"
                    onClick={() => setSelectedStatus(t.key)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'border border-t-brand bg-t-surface-muted text-t-brand-ink'
                        : 'border border-t-subtle bg-t-surface text-t-ink'
                    }`}
                  >
                    {t.key === 'refunds' && <RotateCcw className="h-3.5 w-3.5" />}
                    {t.key === 'reviews' && <MessageSquareText className="h-3.5 w-3.5" />}
                    <span>{t.labelAr}</span>
                    {t.badge !== undefined && t.badge > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-black tabular-nums ${
                          active
                            ? 'bg-t-brand text-white'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                  {t.key === 'deferred' && (
                    <button
                      type="button"
                      onClick={() => openSubView('receipts')}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      <span>إيصال</span>
                    </button>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}

      {filteredOrders.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <ReceiptText className="h-14 w-14 text-t-subtle-strong" />
          <p className="mt-3 text-sm font-extrabold text-t-ink">
            {selectedStatus === 'reviews'
              ? 'فارغ هنا'
              : (isStaff && (staffSearch.trim() || staffFilter !== 'all')) ||
                (!isStaff && (customerSearch.trim() || selectedStatus !== null))
              ? 'لا توجد طلبات مطابقة لعبارة البحث أو الحالة المختارة'
              : 'لا توجد طلبات في هذا التبويب'}
          </p>
          {selectedStatus === 'reviews' && (
            <p className="mt-1 max-w-xs text-xs text-t-muted">
              تظهر هنا الطلبات التي تم تسليمها وتنتظر تقييمك وصورة الاستلام لإدراجها في آراء عملاء يمن.
            </p>
          )}
          {!isStaff && (
            <div className={`mt-6 w-full max-w-md rounded-2xl p-3 text-right ${T.card}`}>
              <div className="mb-2 text-center text-xs font-bold text-t-muted">
                لا يمكنك العثور على طلبك؟
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('support')}
                className="flex w-full items-center justify-between rounded-xl border border-t-subtle bg-t-surface px-3.5 py-2.5 text-xs font-bold text-t-ink transition hover:border-t-brand"
              >
                <span>الخدمة الذاتية للعثور على الطلب</span>
                <ChevronLeft className="h-4 w-4 text-t-muted" />
              </button>
            </div>
          )}
          {isStaff && (staffSearch.trim() || staffFilter !== 'all') ? (
            <button
              type="button"
              onClick={() => {
                setStaffSearch('');
                setStaffFilter('all');
              }}
              className={`mt-4 rounded-xl px-5 py-2.5 text-xs font-bold ${T.brandBtn}`}
            >
              عرض كل الطلبات
            </button>
          ) : !isStaff && (customerSearch.trim() || selectedStatus !== null) ? (
            <button
              type="button"
              onClick={() => {
                setCustomerSearch('');
                setSelectedStatus(null);
              }}
              className={`mt-4 rounded-xl px-5 py-2.5 text-xs font-bold ${T.brandBtn}`}
            >
              عرض كل الطلبات
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('store')}
              className={`mt-4 rounded-xl px-5 py-2.5 text-xs font-bold ${T.brandBtn}`}
            >
              ابدأ التسوق
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {filteredOrders.map((order) => {
            const linkedReview =
              order.review || reviews.find((r) => r.orderId === order.id) || null;
            return (
              <OrderCard
                key={order.id}
                order={order}
                hasReview={Boolean(linkedReview)}
                reviewStatus={linkedReview?.status}
                showCustomer={isStaff}
                refundMode={selectedStatus === 'refunds'}
                onClick={() => openOrderDetail(order.id)}
                onOpenReceipts={() => openSubView('receipts')}
                onReorder={() => reorderToCart(order)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

const OrderCard: React.FC<{
  order: Order;
  hasReview: boolean;
  reviewStatus?: 'pending' | 'approved' | 'rejected';
  showCustomer?: boolean;
  refundMode?: boolean;
  onClick: () => void;
  onOpenReceipts: () => void;
  onReorder: () => void;
}> = ({ order, hasReview, reviewStatus, showCustomer, refundMode, onClick, onOpenReceipts, onReorder }) => {
  const meta = ORDER_STATUS_META[order.status];
  const totalPieces = order.items.reduce((s, i) => s + i.qty, 0);
  const isDeferred = order.paymentPlan === 'half_deferred';
  const latestRefund =
    order.refunds && order.refunds.length > 0
      ? order.refunds[order.refunds.length - 1]
      : null;
  const totalRefundedLocal = (order.refunds ?? [])
    .filter((rf) => rf.status !== 'cancelled')
    .reduce((sum, rf) => sum + rf.amountLocal, 0);
  const shippingMethod = order.shippingDetails?.method ?? 'local';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`w-full cursor-pointer rounded-2xl p-4 text-right shadow-xs transition hover:shadow-md ${T.cardBrand}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-black text-t-ink">{order.orderNo}</span>
          {isDeferred && (
            <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              آجل 50%
            </span>
          )}
          {shippingMethod === 'governorate_office' && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-t-surface-muted px-2 py-0.5 text-[10px] font-bold text-t-brand-ink">
              <Building2 className="h-3 w-3" />
              مكتب نقل · {order.shippingDetails?.governorate || order.address.city}
            </span>
          )}
          {shippingMethod === 'customer_driver' && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-t-surface-muted px-2 py-0.5 text-[10px] font-bold text-t-brand-ink">
              <UserCheck className="h-3 w-3" />
              سائق خاص · {order.shippingDetails?.driverName || 'سائق العميل'}
            </span>
          )}
          {order.status === 'shipped' && order.shippingStage && SHIPPING_MILESTONE_META[order.shippingStage] && (
            <span className="rounded-lg bg-purple-100 px-2 py-0.5 text-[10px] font-extrabold text-purple-800 dark:bg-[#2B1D5C] dark:text-[#DDD6FE]">
              {SHIPPING_MILESTONE_META[order.shippingStage].shortAr}
            </span>
          )}
          {order.replacementStatus && order.replacementStatus !== 'none' && (
            <span
              className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                order.replacementStatus === 'requested'
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : order.replacementStatus === 'customer_submitted'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : order.replacementStatus === 'approved'
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-gray-100 text-gray-700 dark:bg-[#221A40] dark:text-[#C4B5FD]'
              }`}
            >
              {order.replacementStatus === 'requested'
                ? 'بديل مطلوب'
                : order.replacementStatus === 'customer_submitted'
                ? 'بديل بانتظار المراجعة'
                : order.replacementStatus === 'approved'
                ? 'تم اعتماد البديل'
                : 'البديل مرفوض'}
            </span>
          )}
        </div>
        {latestRefund && refundMode ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${REFUND_STATUS_META[latestRefund.status].badgeClass}`}
          >
            {latestRefund.status === 'completed' ? (
              <CheckCircle2 className="h-3 w-3" />
            ) : (
              <Clock className="h-3 w-3" />
            )}
            {latestRefund.status === 'completed'
              ? 'تم إعادة المال'
              : REFUND_STATUS_META[latestRefund.status].labelAr}
          </span>
        ) : (
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
            {meta.labelAr}
          </span>
        )}
      </div>

      {showCustomer && (
        <div className="mt-1 text-xs font-bold text-t-brand-ink">
          العميل: {order.address.receiverName} ({order.address.phone}) · {order.address.city}
        </div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-t-muted">
        <span>
          {formatDateAr(order.createdAt)} · {totalPieces} قطعة
          {order.receipts.length > 0 && ` · ${order.receipts.length} إيصال`}
          {(order.refunds?.length ?? 0) > 0 && ` · ${order.refunds?.length} استرداد`}
        </span>
        {remainingCancelWindowMs(order) > 0 && (
          <span className="rounded-lg bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600 dark:bg-red-950/40 dark:text-red-300">
            متاح للإلغاء ({formatRemainingHoursAr(remainingCancelWindowMs(order))})
          </span>
        )}
      </div>

      {isDeferred && order.remainingLocal > 0 && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/35 dark:text-amber-300">
          <span>
            المدفوع: {formatMoney(order.paidTotalLocal, order.currency)} · المتبقي:{' '}
            {formatMoney(order.remainingLocal, order.currency)}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenReceipts();
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-t-brand px-2.5 py-1 text-[10px] font-extrabold text-white hover:opacity-95"
          >
            <Receipt className="h-3 w-3" />
            إيصال
          </button>
        </div>
      )}
      {isDeferred && order.remainingLocal === 0 && order.paidTotalLocal > 0 && (
        <div className="mt-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300">
          تم سداد كامل المبلغ ✓
        </div>
      )}

      {order.status === 'delivered' && (
        <div className="mt-2 flex items-center justify-between rounded-xl bg-t-surface px-3 py-1.5 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1 text-t-brand-ink">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            {hasReview
              ? reviewStatus === 'approved'
                ? 'تم نشر رأيك في آراء عملاء يمن ✓'
                : reviewStatus === 'rejected'
                ? 'تمت مراجعة التقييم من الإدارة'
                : 'تقييمك بانتظار اعتماد الإدارة ✓'
              : 'قيّم استلام طلبك وأرفق صورة الاستلام'}
          </span>
          <ChevronLeft className="h-3.5 w-3.5 text-t-brand-accent" />
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(refundMode && latestRefund && latestRefund.items.length > 0
            ? latestRefund.items.slice(0, 4)
            : order.items.slice(0, 4)
          ).map((item, idx) => (
            <div
              key={`${item.goodsId}-${idx}`}
              className="h-12 w-12 overflow-hidden rounded-lg border border-t-subtle bg-t-surface"
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-t-brand-accent">
                  <ShoppingBag className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          {order.items.length > 4 && (
            <span className="text-xs font-bold text-t-muted">
              +{order.items.length - 4}
            </span>
          )}
        </div>

        <div className="text-left">
          <div className="text-sm font-black text-t-brand-accent tabular-nums">
            {refundMode && totalRefundedLocal > 0
              ? formatMoney(totalRefundedLocal, order.currency)
              : formatMoney(order.totalLocal, order.currency)}
          </div>
          {order.currency !== 'sar' && (
            <div className="text-[11px] text-t-muted tabular-nums">
              {refundMode && latestRefund
                ? formatMoney(latestRefund.amountSar, 'sar')
                : formatMoney(order.totalSar, 'sar')}
            </div>
          )}
          {!showCustomer && order.items.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReorder();
              }}
              className="mt-1 inline-flex items-center gap-1 rounded-lg border border-t-border bg-t-surface px-2 py-0.5 text-[10px] font-extrabold text-t-brand-ink hover:border-t-brand"
            >
              <RefreshCw className="h-3 w-3" />
              إعادة الطلب
            </button>
          )}
        </div>
      </div>

      {(order.status === 'processing' ||
        order.status === 'outForDelivery' ||
        order.status === 'delivered') && (
        <div className="mt-2.5 flex items-center justify-end">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (order.invoicePdfUrl && order.invoicePdfUrl.startsWith('https://')) {
                const a = document.createElement('a');
                a.href = order.invoicePdfUrl;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.click();
                return;
              }
              const { blob } = buildOrderInvoicePdf({
                orderNo: order.orderNo,
                approvedAt: order.approvedAt || order.createdAt,
                customerName: order.address?.receiverName || 'عميل يمن سيلو',
                customerPhone: order.address?.phone || '',
                customerCity: order.address?.city || undefined,
                items: order.items.map((it) => ({
                  name: it.title,
                  quantity: it.qty,
                  unitPriceSar: it.unitPriceSar,
                })),
                totalSar: order.totalSar,
                currency: order.currency.toUpperCase(),
                totalLocal: order.totalLocal,
                paidTotalLocal: order.paidTotalLocal,
                remainingLocal: order.remainingLocal,
                isHalfDeferred: order.paymentPlan === 'half_deferred',
                sheinUrl: order.items[0]?.productUrl || undefined,
                trackingToken: order.publicTrackingToken || order.orderNo,
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `yemen-seloo-invoice-${order.orderNo}.pdf`;
              a.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 4000);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-t-border bg-t-surface px-2.5 py-1 text-[11px] font-extrabold text-t-brand-ink hover:border-t-brand"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            تحميل الفاتورة
          </button>
        </div>
      )}

      {/* Inline Refund Status Banner */}
      {latestRefund && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-t-subtle bg-t-bg px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-black text-t-ink">
              {latestRefund.status === 'completed'
                ? 'تمت معالجة مبالغ الاسترداد'
                : latestRefund.status === 'pending_account'
                ? 'مطلوب إدخال حساب استلام المبلغ'
                : latestRefund.status === 'ready_to_transfer'
                ? 'جاري تحويل مبلغ الاسترداد إلى حسابك'
                : 'سجل استرداد ملغي'}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-t-muted">
              {latestRefund.refundRefNo} · بمبلغ{' '}
              {formatMoney(latestRefund.amountLocal, latestRefund.currency)} (
              {latestRefund.settlementMethod === 'deduct_remaining'
                ? 'خصم من المتبقي'
                : latestRefund.bankOrWalletName || 'تحويل لحسابك'}
              )
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-extrabold text-t-brand-accent">
            <span>التفاصيل</span>
            <ChevronLeft className="h-3.5 w-3.5" />
          </span>
        </div>
      )}
    </div>
  );
};
