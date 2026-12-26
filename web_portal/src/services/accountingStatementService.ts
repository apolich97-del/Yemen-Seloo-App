import {
  CURRENCY_META,
  REFUND_REASON_LABELS,
  REFUND_STATUS_META,
  formatMoney,
  roundMoney,
  safeExchangeRate,
} from '../config/selooConfig';
import type {
  AppCurrency,
  CustomerTier,
  Order,
  OrderRefund,
  WalletMovement,
} from '../types/seloo';

export function normalizePhoneLast9(phone?: string | null): string {
  return (phone ?? '').replace(/\D/g, '').slice(-9);
}

export function isSamePhone(a?: string | null, b?: string | null): boolean {
  const pa = normalizePhoneLast9(a);
  const pb = normalizePhoneLast9(b);
  return pa.length >= 7 && pb.length >= 7 && pa === pb;
}

export function doesOrderBelongToCustomer(
  order: Order,
  customerUid?: string | null,
  customerPhone?: string | null,
): boolean {
  if (customerUid && order.userId === customerUid) return true;
  if (customerPhone && isSamePhone(order.address.phone, customerPhone)) return true;
  return false;
}

export const CUSTOMER_TIER_META: Record<
  CustomerTier,
  { labelAr: string; badgeClass: string; defaultLimitSar: number }
> = {
  normal: {
    labelAr: 'عميل عادي',
    badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200',
    defaultLimitSar: 500,
  },
  vip: {
    labelAr: 'عميل VIP موثوق',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    defaultLimitSar: 1500,
  },
  blocked_deferred: {
    labelAr: 'محظور من الآجل',
    badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
    defaultLimitSar: 0,
  },
};

export type AccountingEntryCategory =
  | 'order'
  | 'receipt'
  | 'refund_credit'
  | 'refund_payout'
  | 'cancellation'
  | 'wallet';

export interface AccountingLedgerEntry {
  id: string;
  seqNo: number;
  at: string;
  docRef: string;
  descriptionAr: string;
  category: AccountingEntryCategory;
  debitSar: number;
  creditSar: number;
  runningBalanceSar: number;
  amountLocalText?: string;
  proofUrl?: string;
  orderId?: string;
  orderNo?: string;
}

export interface StatementTransferPhoto {
  id: string;
  orderId: string;
  orderNo: string;
  receiptNo?: string;
  refNo: string;
  senderName: string;
  amountText: string;
  statusLabel: string;
  statusTone: 'approved' | 'pending' | 'rejected';
  createdAt: string;
  proofUrl: string;
  sourceLabel: string;
}

export interface StatementRefundItem {
  refund: OrderRefund;
  orderId: string;
  orderNo: string;
  currency: AppCurrency;
  statusLabel: string;
  reasonLabel: string;
}

export interface AccountingStatementReport {
  fromDate: string;
  toDate: string;
  openingBalanceSar: number;
  periodDebitSar: number;
  periodCreditSar: number;
  closingBalanceSar: number;
  allTimeOrdersSar: number;
  allTimePaidSar: number;
  allTimeRemainingSar: number;
  periodRefundedSar: number;
  allTimeRefundedSar: number;
  entries: AccountingLedgerEntry[];
  refunds: StatementRefundItem[];
  transferPhotos: StatementTransferPhoto[];
  filteredOrders: Order[];
}

function toDayStartMs(dateStr?: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = new Date(`${dateStr}T00:00:00`).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function toDayEndMs(dateStr?: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = new Date(`${dateStr}T23:59:59.999`).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function buildAccountingStatementReport(params: {
  orders: Order[];
  walletMovements?: WalletMovement[];
  fromDate?: string;
  toDate?: string;
}): AccountingStatementReport {
  const { orders, walletMovements = [], fromDate = '', toDate = '' } = params;
  const startMs = toDayStartMs(fromDate);
  const endMs = toDayEndMs(toDate);

  const inPeriod = (iso: string): boolean => {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return true;
    if (startMs !== null && t < startMs) return false;
    if (endMs !== null && t > endMs) return false;
    return true;
  };

  const isBeforePeriod = (iso: string): boolean => {
    if (startMs === null) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && t < startMs;
  };

  const rawEntries: Omit<AccountingLedgerEntry, 'seqNo' | 'runningBalanceSar'>[] = [];
  const allRefunds: StatementRefundItem[] = [];
  const allPhotos: StatementTransferPhoto[] = [];

  orders.forEach((o) => {
    const planLabel = o.paymentPlan === 'half_deferred' ? 'آجل 50%' : 'نقدي كامل';
    // 1. Debit: Sales Order Invoice
    rawEntries.push({
      id: `ord_deb_${o.id}`,
      at: o.createdAt,
      docRef: o.orderNo,
      descriptionAr: `قيد فاتورة طلب (${planLabel}) — ${o.items.length} أصناف`,
      category: 'order',
      debitSar: roundMoney(o.totalSar, 'sar'),
      creditSar: 0,
      amountLocalText: formatMoney(o.totalLocal, o.currency),
      orderId: o.id,
      orderNo: o.orderNo,
    });

    // 2. Credit reversal if order cancelled
    if (o.status === 'cancelled') {
      rawEntries.push({
        id: `ord_can_${o.id}`,
        at: o.cancelledAt || o.updatedAt || o.createdAt,
        docRef: `CN-${o.orderNo}`,
        descriptionAr: `قيد إلغاء وعكس فاتورة الطلب ${o.orderNo}${
          (o as unknown as Record<string, unknown>).cancellationReason || o.cancelReason
            ? ` (${String((o as unknown as Record<string, unknown>).cancellationReason || o.cancelReason)})`
            : ''
        }${
          Number((o as unknown as Record<string, unknown>).cancelledRemainingLocal ?? 0) > 0.01
            ? ` — متبقٍ مُلغى: ${formatMoney(Number((o as unknown as Record<string, unknown>).cancelledRemainingLocal), o.currency)}`
            : ''
        }`,
        category: 'cancellation',
        debitSar: 0,
        creditSar: roundMoney(o.totalSar, 'sar'),
        amountLocalText: formatMoney(o.totalLocal, o.currency),
        orderId: o.id,
        orderNo: o.orderNo,
      });
    }

    // 3. Credits: Approved payment receipts
    let approvedReceiptsSar = 0;
    const approvedRefs = new Set<string>();
    (o.receipts ?? []).forEach((r) => {
      if (r.status === 'approved') {
        const sar = roundMoney(
          r.amountSar > 0 ? r.amountSar : r.amountLocal / safeExchangeRate(o.exchangeRate),
          'sar',
        );
        approvedReceiptsSar = roundMoney(approvedReceiptsSar + sar, 'sar');
        if (r.refNo) approvedRefs.add(r.refNo.trim().toUpperCase());
        const linkedProof =
          r.proofUrl ||
          (r.refNo &&
          o.payment?.refNo &&
          o.payment.refNo.trim().toUpperCase() === r.refNo.trim().toUpperCase()
            ? o.payment.proofUrl
            : '');
        rawEntries.push({
          id: `rcp_crd_${o.id}_${r.id}`,
          at: r.reviewedAt || r.createdAt,
          docRef: r.receiptNo || r.refNo || o.orderNo,
          descriptionAr: `سند قبض سداد ${r.receiptNo}${
            r.refNo ? ` · مرجع ${r.refNo}` : ''
          }${r.note ? ` (${r.note})` : ''}`,
          category: 'receipt',
          debitSar: 0,
          creditSar: sar,
          amountLocalText: formatMoney(r.amountLocal, o.currency),
          proofUrl: linkedProof || undefined,
          orderId: o.id,
          orderNo: o.orderNo,
        });
      }

      if (r.proofUrl) {
        allPhotos.push({
          id: r.id,
          orderId: o.id,
          orderNo: o.orderNo,
          receiptNo: r.receiptNo,
          refNo: r.refNo || '—',
          senderName: r.senderName || o.address.receiverName,
          amountText: formatMoney(r.amountLocal, o.currency),
          statusLabel:
            r.status === 'approved'
              ? 'إيصال معتمد'
              : r.status === 'rejected'
              ? 'مرفوض'
              : 'بانتظار المطابقة',
          statusTone: r.status,
          createdAt: r.createdAt,
          proofUrl: r.proofUrl,
          sourceLabel: `إيصال ${r.receiptNo}`,
        });
      }
    });

    // If paidTotalSar exceeds approved receipts (e.g. manager direct edit or upfront paid without receipt doc)
    if (o.status !== 'cancelled' && o.paidTotalSar - approvedReceiptsSar > 0.05) {
      const diffSar = roundMoney(o.paidTotalSar - approvedReceiptsSar, 'sar');
      const diffLocal = roundMoney(diffSar * safeExchangeRate(o.exchangeRate), o.currency);
      rawEntries.push({
        id: `pay_adj_${o.id}`,
        at: o.approvedAt || o.payment?.submittedAt || o.updatedAt || o.createdAt,
        docRef: o.payment?.refNo || `PAY-${o.orderNo}`,
        descriptionAr: `قيد تحصيل مدفوعات معتمدة للطلب ${o.orderNo}`,
        category: 'receipt',
        debitSar: 0,
        creditSar: diffSar,
        amountLocalText: formatMoney(diffLocal, o.currency),
        proofUrl: o.payment?.proofUrl || undefined,
        orderId: o.id,
        orderNo: o.orderNo,
      });
    }

    // Order primary transfer slip in photos archive if not duplicated by an approved receipt photo
    if (o.payment?.proofUrl) {
      const refUpper = (o.payment.refNo || '').trim().toUpperCase();
      const dupInReceipts = (o.receipts ?? []).some(
        (r) =>
          Boolean(r.proofUrl) &&
          ((refUpper && r.refNo.trim().toUpperCase() === refUpper) ||
            r.proofUrl === o.payment?.proofUrl),
      );
      if (!dupInReceipts) {
        const isApproved =
          o.status === 'processing' ||
          o.status === 'shipped' ||
          o.status === 'outForDelivery' ||
          o.status === 'delivered';
        allPhotos.push({
          id: `pay_${o.id}`,
          orderId: o.id,
          orderNo: o.orderNo,
          refNo: o.payment.refNo || '—',
          senderName: o.payment.senderName || o.address.receiverName,
          amountText: formatMoney(o.payment.amount || o.totalLocal, o.currency),
          statusLabel: isApproved ? 'معتمد' : o.status === 'cancelled' ? 'ملغي' : 'قيد التحقق',
          statusTone: isApproved ? 'approved' : o.status === 'cancelled' ? 'rejected' : 'pending',
          createdAt: o.payment.submittedAt || o.createdAt,
          proofUrl: o.payment.proofUrl,
          sourceLabel: 'حوالة تأكيد الطلب',
        });
      }
    }

    // 4. Refunds (عمليات الاسترداد)
    (o.refunds ?? []).forEach((rf) => {
      const reasonLabel = REFUND_REASON_LABELS[rf.reason] || 'استرداد مالي';
      const statusLabel = REFUND_STATUS_META[rf.status]?.labelAr || rf.status;
      allRefunds.push({
        refund: rf,
        orderId: o.id,
        orderNo: o.orderNo,
        currency: o.currency,
        statusLabel,
        reasonLabel,
      });

      if (rf.transferProofUrl) {
        allPhotos.push({
          id: `rf_img_${rf.id}`,
          orderId: o.id,
          orderNo: o.orderNo,
          receiptNo: rf.refundRefNo,
          refNo: rf.transferRefNo || rf.refundRefNo,
          senderName: rf.completedBy || 'محاسبة يمن سيلو',
          amountText: formatMoney(rf.amountLocal, rf.currency),
          statusLabel: statusLabel,
          statusTone:
            rf.status === 'completed'
              ? 'approved'
              : rf.status === 'cancelled'
              ? 'rejected'
              : 'pending',
          createdAt: rf.completedAt || rf.createdAt,
          proofUrl: rf.transferProofUrl,
          sourceLabel: `إشعار استرداد ${rf.refundRefNo}`,
        });
      }

      if (rf.status === 'completed') {
        const rfAt = rf.completedAt || rf.createdAt;
        const rfSar = roundMoney(
          rf.amountSar > 0 ? rf.amountSar : rf.amountLocal / safeExchangeRate(o.exchangeRate),
          'sar',
        );
        if (rf.settlementMethod === 'deduct_remaining') {
          rawEntries.push({
            id: `rf_ded_${rf.id}`,
            at: rfAt,
            docRef: rf.refundRefNo,
            descriptionAr: `إشعار دائن استرداد (${reasonLabel}) — خصم من رصيد الآجل ${o.orderNo}`,
            category: 'refund_credit',
            debitSar: 0,
            creditSar: rfSar,
            amountLocalText: formatMoney(rf.amountLocal, rf.currency),
            orderId: o.id,
            orderNo: o.orderNo,
          });
        } else {
          // Double-entry for cash/bank refund payout:
          // (a) Credit Note reducing customer order receivable
          rawEntries.push({
            id: `rf_cn_${rf.id}`,
            at: rfAt,
            docRef: rf.refundRefNo,
            descriptionAr: `إشعار دائن مرتجع/استرداد مالي (${reasonLabel}) — طلب ${o.orderNo}`,
            category: 'refund_credit',
            debitSar: 0,
            creditSar: rfSar,
            amountLocalText: formatMoney(rf.amountLocal, rf.currency),
            orderId: o.id,
            orderNo: o.orderNo,
          });
          // (b) Debit Voucher recording outgoing bank refund paid to customer
          const payoutMs = new Date(rfAt).getTime();
          const payoutIso = Number.isFinite(payoutMs)
            ? new Date(payoutMs + 1000).toISOString()
            : rfAt;
          rawEntries.push({
            id: `rf_out_${rf.id}`,
            at: payoutIso,
            docRef: rf.transferRefNo || rf.refundRefNo,
            descriptionAr: `سند صرف حوالة استرداد للعميل (${rf.bankOrWalletName || 'تحويل بنكي'} ${
              rf.payoutAccountNumber || ''
            })`,
            category: 'refund_payout',
            debitSar: rfSar,
            creditSar: 0,
            amountLocalText: formatMoney(rf.amountLocal, rf.currency),
            proofUrl: rf.transferProofUrl || undefined,
            orderId: o.id,
            orderNo: o.orderNo,
          });
        }
      }
    });
  });

  // Sort chronologically for exact accounting running balance
  rawEntries.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  let openingBalanceSar = 0;
  const periodRaw: Omit<AccountingLedgerEntry, 'seqNo' | 'runningBalanceSar'>[] = [];

  rawEntries.forEach((e) => {
    if (isBeforePeriod(e.at)) {
      openingBalanceSar = roundMoney(openingBalanceSar + e.debitSar - e.creditSar, 'sar');
    } else if (inPeriod(e.at)) {
      periodRaw.push(e);
    }
  });

  let running = openingBalanceSar;
  let periodDebitSar = 0;
  let periodCreditSar = 0;

  const entries: AccountingLedgerEntry[] = periodRaw.map((e, idx) => {
    periodDebitSar = roundMoney(periodDebitSar + e.debitSar, 'sar');
    periodCreditSar = roundMoney(periodCreditSar + e.creditSar, 'sar');
    running = roundMoney(running + e.debitSar - e.creditSar, 'sar');
    return {
      ...e,
      seqNo: idx + 1,
      runningBalanceSar: running,
    };
  });

  const closingBalanceSar = running;

  const activeOrders = orders.filter((o) => o.status !== 'cancelled');
  const allTimeOrdersSar = roundMoney(
    activeOrders.reduce((s, o) => s + o.totalSar, 0),
    'sar',
  );
  const allTimePaidSar = roundMoney(
    activeOrders.reduce((s, o) => s + o.paidTotalSar, 0),
    'sar',
  );
  const allTimeRemainingSar = roundMoney(
    activeOrders.reduce((s, o) => s + o.remainingSar, 0),
    'sar',
  );

  const filteredRefunds = allRefunds
    .filter((item) => inPeriod(item.refund.completedAt || item.refund.createdAt))
    .sort(
      (a, b) =>
        new Date(b.refund.createdAt).getTime() - new Date(a.refund.createdAt).getTime(),
    );

  const periodRefundedSar = roundMoney(
    filteredRefunds
      .filter((r) => r.refund.status === 'completed')
      .reduce((s, r) => s + r.refund.amountSar, 0),
    'sar',
  );

  const allTimeRefundedSar = roundMoney(
    allRefunds
      .filter((r) => r.refund.status === 'completed')
      .reduce((s, r) => s + r.refund.amountSar, 0),
    'sar',
  );

  const filteredPhotos = allPhotos
    .filter((p) => inPeriod(p.createdAt))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const filteredOrders = orders
    .filter((o) => inPeriod(o.createdAt))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Unused walletMovements kept in signature for optional future audit expansion
  void walletMovements;
  void CURRENCY_META;

  return {
    fromDate,
    toDate,
    openingBalanceSar,
    periodDebitSar,
    periodCreditSar,
    closingBalanceSar,
    allTimeOrdersSar,
    allTimePaidSar,
    allTimeRemainingSar,
    periodRefundedSar,
    allTimeRefundedSar,
    entries,
    refunds: filteredRefunds,
    transferPhotos: filteredPhotos,
    filteredOrders,
  };
}
