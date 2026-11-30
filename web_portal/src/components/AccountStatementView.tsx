import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileDown,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  MapPin,
  MessageCircle,
  Moon,
  Package,
  Phone,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sun,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CURRENCY_META,
  ORDER_STATUS_META,
  REFUND_STATUS_META,
  formatDateAr,
  formatMoney,
  roundMoney,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  CUSTOMER_TIER_META,
  buildAccountingStatementReport,
  doesOrderBelongToCustomer,
  isSamePhone,
  type StatementTransferPhoto,
} from '../services/accountingStatementService';
import { rateForCurrency } from '../services/pricingService';
import { downloadCustomerStatementPdf } from '../services/receiptPdfService';
import type { AppCurrency, Order } from '../types/seloo';
import { BrandLogo } from './BrandLogo';

type StatementFilter =
  | 'all'
  | 'ledger'
  | 'transfers'
  | 'refunds'
  | 'orders'
  | 'deferred'
  | 'wallet';

function toIsoDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const AccountStatementView: React.FC = () => {
  const {
    user,
    customers,
    orders,
    settings,
    currency,
    walletBalanceSar,
    walletMovements,
    closeSubView,
    openOrderDetail,
    openSubView,
    requestAccountStatementWhatsApp,
    getCustomerDeferredStatus,
    showToast,
    theme,
    toggleTheme,
  } = useSeloo();

  const [filter, setFilter] = useState<StatementFilter>('all');
  const [statementCurrency, setStatementCurrency] = useState<AppCurrency>(currency);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<StatementTransferPhoto | null>(null);

  const stmtRate = rateForCurrency(statementCurrency, settings);
  const stmtMeta = CURRENCY_META[statementCurrency];
  const fmtStmt = (sarVal: number) => formatMoney(sarVal * stmtRate, statementCurrency);
  const fmtStmtNum = (sarVal: number) =>
    roundMoney(sarVal * stmtRate, statementCurrency).toLocaleString('en-US', {
      minimumFractionDigits: stmtMeta.decimals,
      maximumFractionDigits: stmtMeta.decimals,
    });

  const customerRecord = useMemo(
    () =>
      customers.find((c) => c.uid === user.uid) ||
      customers.find((c) => isSamePhone(c.phone, user.phone)) ||
      null,
    [customers, user.phone, user.uid],
  );

  const deferredStatus = useMemo(
    () => getCustomerDeferredStatus(customerRecord?.uid || user.uid, customerRecord?.phone || user.phone),
    [customerRecord?.phone, customerRecord?.uid, getCustomerDeferredStatus, user.phone, user.uid],
  );
  const tierMeta = CUSTOMER_TIER_META[deferredStatus.tier];

  const customerOrders = useMemo(
    () =>
      orders
        .filter((o) =>
          doesOrderBelongToCustomer(o, customerRecord?.uid || user.uid, customerRecord?.phone || user.phone),
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [customerRecord?.phone, customerRecord?.uid, orders, user.phone, user.uid],
  );

  const report = useMemo(
    () =>
      buildAccountingStatementReport({
        orders: customerOrders,
        walletMovements,
        fromDate,
        toDate,
      }),
    [customerOrders, fromDate, toDate, walletMovements],
  );

  const filteredWalletMovements = useMemo(() => {
    const startMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const endMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return walletMovements.filter((mv) => {
      const t = new Date(mv.createdAt).getTime();
      if (!Number.isFinite(t)) return true;
      if (startMs !== null && t < startMs) return false;
      if (endMs !== null && t > endMs) return false;
      return true;
    });
  }, [fromDate, toDate, walletMovements]);

  const filteredOrders = useMemo(() => {
    if (filter === 'deferred') {
      return report.filteredOrders.filter(
        (o) => o.status !== 'cancelled' && (o.remainingLocal > 0 || o.paymentPlan === 'half_deferred'),
      );
    }
    return report.filteredOrders;
  }, [filter, report.filteredOrders]);

  const deferredOrdersCount = useMemo(
    () =>
      report.filteredOrders.filter(
        (o) => o.status !== 'cancelled' && o.remainingLocal > 0 && o.paymentPlan === 'half_deferred',
      ).length,
    [report.filteredOrders],
  );

  const applyDatePreset = (preset: 'all' | 'month' | '30d' | '7d') => {
    const now = new Date();
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setFromDate(toIsoDateInput(start));
      setToDate(toIsoDateInput(now));
      return;
    }
    if (preset === '30d') {
      const start = new Date(now.getTime() - 29 * 86400000);
      setFromDate(toIsoDateInput(start));
      setToDate(toIsoDateInput(now));
      return;
    }
    const start = new Date(now.getTime() - 6 * 86400000);
    setFromDate(toIsoDateInput(start));
    setToDate(toIsoDateInput(now));
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      await downloadCustomerStatementPdf({
        customerName: customerRecord?.fullName || `${user.firstName} ${user.lastName}`.trim(),
        customerCode: customerRecord?.customerCode,
        customerPhone: customerRecord?.phone || user.phone,
        customerCity: customerRecord?.city,
        customerRecord,
        orders: customerOrders,
        walletBalanceSar,
        settings,
        fromDate,
        toDate,
        report,
        displayCurrency: statementCurrency,
      });
      showToast('تم تحميل كشف الحساب المحاسبي PDF بنجاح ✓', 'success');
    } catch {
      showToast('تعذر تصدير كشف الحساب PDF', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const renderOrderPhotosInline = (order: Order) => {
    const linked = report.transferPhotos.filter((p) => p.orderId === order.id);
    if (linked.length === 0) return null;
    return (
      <div className="mt-2.5 border-t border-t-subtle pt-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-t-brand-ink">
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="h-3.5 w-3.5" />
            مرفقات الحوالات والاسترداد لهذا الطلب ({linked.length})
          </span>
          <span className="text-[10px] text-t-muted">اضغط للتكبير</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {linked.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreviewPhoto(p)}
              className="group overflow-hidden rounded-xl border border-t-subtle bg-t-surface text-right transition hover:border-t-brand"
            >
              <div className="relative h-20 w-full overflow-hidden bg-t-bg">
                <img
                  src={p.proofUrl}
                  alt={p.sourceLabel}
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
                <span className="absolute left-1.5 top-1.5 rounded-md bg-black/55 p-1 text-white">
                  <ZoomIn className="h-3 w-3" />
                </span>
              </div>
              <div className="p-1.5 text-[10px]">
                <div className="truncate font-extrabold text-t-ink">{p.sourceLabel}</div>
                <div className="truncate text-t-muted tabular-nums">
                  {p.refNo} · {p.amountText}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className={`min-h-full pb-14 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={closeSubView}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl p-2 hover:bg-t-surface"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold">كشف الحساب المحاسبي</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl p-2 transition hover:bg-t-surface"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div className="mx-auto max-w-3xl space-y-4 p-4">
        {/* Customer Identity & Accounting Period Balance Card */}
        <div className="rounded-3xl border border-t-border bg-gradient-to-l from-[#7C3AED] via-[#6D28D9] to-[#5B21B6] p-5 text-white shadow-md dark:from-[#36169E] dark:via-[#25116E] dark:to-[#170A46]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-lg font-black">
                {(customerRecord?.firstName || user.firstName || 'ع').slice(0, 1)}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/85">
                  <span>ملف العميل · {customerRecord?.customerCode || 'YS-CUSTOMER'}</span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    <ShieldCheck className="h-3 w-3" />
                    {tierMeta.labelAr}
                  </span>
                </div>
                <h1 className="mt-0.5 text-lg font-black">
                  {customerRecord?.fullName || `${user.firstName} ${user.lastName}`}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-white/85">
                  <span className="inline-flex items-center gap-1" dir="ltr">
                    <Phone className="h-3.5 w-3.5" />
                    {customerRecord?.phone || user.phone}
                  </span>
                  {customerRecord?.city && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {customerRecord.city}
                      {customerRecord.district ? ` — ${customerRecord.district}` : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pdfBusy}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] shadow-xs hover:bg-purple-50 disabled:opacity-60"
              >
                {pdfBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                تصدير PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  requestAccountStatementWhatsApp(user.uid, {
                    fromDate,
                    toDate,
                    displayCurrency: statementCurrency,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                اعتماد واتساب
              </button>
            </div>
          </div>

          {/* Currency Selector for Account Statement (يمني جنوب / يمني شمال / سعودي / دولار) */}
          <div className="mt-4 rounded-2xl bg-white/10 p-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/85">
              <span className="font-bold">عرض كشف الحساب بعملة:</span>
              <span className="tabular-nums text-white/90">
                {statementCurrency === 'sar'
                  ? 'العملة الأساسية (SAR)'
                  : statementCurrency === 'usd'
                  ? `سعر الصرف: 1$ = ${settings.sarPerUsd} ر.س`
                  : `سعر الصرف: ×${stmtRate}`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { key: 'south', label: 'يمني جنوب' },
                  { key: 'north', label: 'يمني شمال' },
                  { key: 'sar', label: 'سعودي (SAR)' },
                  { key: 'usd', label: 'دولار ($)' },
                ] as Array<{ key: AppCurrency; label: string }>
              ).map((opt) => {
                const active = statementCurrency === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStatementCurrency(opt.key)}
                    className={`rounded-xl px-2.5 py-2 text-xs font-extrabold transition ${
                      active
                        ? 'bg-white text-[#5B21B6] shadow-xs'
                        : 'bg-white/12 text-white hover:bg-white/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl bg-white/12 p-3 text-center">
              <div className="text-[11px] text-white/80">الرصيد السابق</div>
              <div className="mt-0.5 text-sm font-black tabular-nums">
                {fmtStmt(report.openingBalanceSar)}
              </div>
            </div>
            <div className="rounded-2xl bg-white/12 p-3 text-center">
              <div className="text-[11px] text-white/80">عليه (المطلوب بالفترة)</div>
              <div className="mt-0.5 text-sm font-black text-amber-200 tabular-nums">
                {fmtStmt(report.periodDebitSar)}
              </div>
            </div>
            <div className="rounded-2xl bg-white/12 p-3 text-center">
              <div className="text-[11px] text-white/80">له (المدفوع والمسترد)</div>
              <div className="mt-0.5 text-sm font-black text-emerald-200 tabular-nums">
                {fmtStmt(report.periodCreditSar)}
              </div>
            </div>
            <div className="rounded-2xl bg-white/12 p-3 text-center">
              <div className="text-[11px] text-white/80">الصافي (عليه / له)</div>
              <div className="mt-0.5 text-sm font-black text-white tabular-nums">
                {fmtStmt(report.closingBalanceSar)}
              </div>
              <div className="mt-0.5 text-[10px] text-emerald-200 tabular-nums">
                المحفظة: {fmtStmt(walletBalanceSar)}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/10 px-3 py-2 text-[11px]">
            <span>
              سقف الآجل المسموح: <strong className="tabular-nums">{fmtStmt(deferredStatus.creditLimitSar)}</strong> · المتاح حالياً:{' '}
              <strong className="tabular-nums">{fmtStmt(deferredStatus.availableCreditSar)}</strong>
            </span>
            {report.periodRefundedSar > 0 && (
              <span className="font-extrabold text-emerald-200 tabular-nums">
                الاستردادات المعتمدة بالفترة: {fmtStmt(report.periodRefundedSar)}
              </span>
            )}
          </div>
        </div>

        {/* Date Range Filter Card (تحديد مدة كشف الحساب من تاريخ - إلى تاريخ) */}
        <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-t-brand-accent" />
              <span className="text-xs font-black text-t-ink">
                تحديد فترة كشف الحساب المحاسبي
              </span>
            </div>
            <span className={`text-[11px] font-semibold ${T.muted}`}>
              {fromDate || toDate
                ? `من ${fromDate || 'البداية'} إلى ${toDate || 'اليوم'}`
                : 'عرض شامل منذ بداية الحساب'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className={`block font-bold ${T.muted}`}>من تاريخ</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className={`block font-bold ${T.muted}`}>إلى تاريخ</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'كل الفترات' },
                { id: 'month', label: 'هذا الشهر' },
                { id: '30d', label: 'آخر 30 يوم' },
                { id: '7d', label: 'آخر 7 أيام' },
              ] as const
            ).map((p) => {
              const activeAll = p.id === 'all' && !fromDate && !toDate;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDatePreset(p.id)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                    activeAll ? T.pillActive : T.pillIdle
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => applyDatePreset('all')}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
              >
                <X className="h-3 w-3" />
                مسح المدة
              </button>
            )}
          </div>
        </div>

        {/* Segmented Filter Controls */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { key: 'all', label: `الكل (${report.entries.length})` },
              { key: 'ledger', label: `القيد المحاسبي (${report.entries.length})` },
              { key: 'transfers', label: `صور الحوالات (${report.transferPhotos.length})` },
              { key: 'refunds', label: `الاستردادات (${report.refunds.length})` },
              { key: 'orders', label: `الطلبات (${report.filteredOrders.length})` },
              { key: 'deferred', label: `الآجل (${deferredOrdersCount})` },
              { key: 'wallet', label: `المحفظة (${filteredWalletMovements.length})` },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.key}
              type="button"
              onClick={() => setFilter(tabItem.key)}
              className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filter === tabItem.key ? T.pillActive : T.pillIdle
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {/* Section 0: Accounting Double-Entry Journal (دفتر قيد العمليات المحاسبية) */}
        {(filter === 'all' || filter === 'ledger') && (
          <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-t-brand-accent" />
                <h2 className="text-sm font-extrabold text-t-ink">
                  كشف الحركات المبسط (عليه / له / الصافي)
                </h2>
              </div>
              <span className={`text-[11px] font-semibold ${T.muted}`}>
                يشمل الفواتير، السداد، والاستردادات · العملة: {stmtMeta.labelAr}
              </span>
            </div>

            <div className="rounded-xl border border-t-subtle bg-t-surface/70 px-3 py-2 text-[11px] font-semibold text-t-ink-soft">
              عليه = قيمة الطلبات المستحقة · له = المدفوع والاستردادات المعتمدة · الصافي = المتبقي على العميل أو الرصيد الزائد لصالحه
            </div>

            <div className="overflow-x-auto rounded-2xl border border-t-subtle">
              <table className="w-full min-w-[660px] text-right text-xs">
                <thead className="bg-[#4C1D95] text-white">
                  <tr>
                    <th className="px-2.5 py-2.5 font-extrabold">م</th>
                    <th className="px-2.5 py-2.5 font-extrabold">التاريخ</th>
                    <th className="px-2.5 py-2.5 font-extrabold">رقم المستند</th>
                    <th className="px-2.5 py-2.5 font-extrabold">البيان</th>
                    <th className="px-2.5 py-2.5 text-center font-extrabold">عليه (المطلوب)</th>
                    <th className="px-2.5 py-2.5 text-center font-extrabold">له (المدفوع والمسترد)</th>
                    <th className="px-2.5 py-2.5 text-left font-extrabold">الصافي (عليه / له)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-t-subtle bg-t-card">
                  {/* Opening Balance Row */}
                  <tr className="bg-purple-50/70 font-bold dark:bg-purple-950/25">
                    <td className="px-2.5 py-2 text-t-muted">0</td>
                    <td className="px-2.5 py-2 text-t-muted tabular-nums">
                      {fromDate || '—'}
                    </td>
                    <td className="px-2.5 py-2 font-black text-t-brand-ink">OPEN</td>
                    <td className="px-2.5 py-2 text-t-ink">
                      رصيد سابق منقول ما قبل الفترة
                    </td>
                    <td className="px-2.5 py-2 text-center text-t-muted">—</td>
                    <td className="px-2.5 py-2 text-center text-t-muted">—</td>
                    <td className="px-2.5 py-2 text-left font-black text-t-brand-ink tabular-nums">
                      {fmtStmtNum(report.openingBalanceSar)}
                    </td>
                  </tr>

                  {report.entries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-xs text-t-muted">
                        لا توجد حركات مسجلة ضمن الفترة المحددة.
                      </td>
                    </tr>
                  ) : (
                    report.entries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-t-surface/60">
                        <td className="px-2.5 py-2.5 font-bold text-t-muted tabular-nums">
                          {entry.seqNo}
                        </td>
                        <td className="px-2.5 py-2.5 text-[11px] text-t-muted whitespace-nowrap">
                          {formatDateAr(entry.at)}
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          {entry.orderId ? (
                            <button
                              type="button"
                              onClick={() => openOrderDetail(entry.orderId!)}
                              className="font-black text-t-brand-accent hover:underline"
                            >
                              {entry.docRef}
                            </button>
                          ) : (
                            <span className="font-black text-t-ink">{entry.docRef}</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="font-bold text-t-ink">{entry.descriptionAr}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-t-muted">
                            {entry.amountLocalText && <span>بأصل الفاتورة: {entry.amountLocalText}</span>}
                            {entry.proofUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewPhoto({
                                    id: entry.id,
                                    orderId: entry.orderId || '',
                                    orderNo: entry.orderNo || entry.docRef,
                                    refNo: entry.docRef,
                                    senderName: customerRecord?.fullName || user.firstName,
                                    amountText:
                                      entry.amountLocalText || fmtStmt(entry.debitSar || entry.creditSar),
                                    statusLabel: 'مستند مرتبط بالقيد',
                                    statusTone: 'approved',
                                    createdAt: entry.at,
                                    proofUrl: entry.proofUrl!,
                                    sourceLabel: entry.docRef,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-t-surface px-1.5 py-0.5 font-extrabold text-t-brand-ink hover:underline"
                              >
                                <ZoomIn className="h-3 w-3" />
                                عرض صورة السند
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-black tabular-nums text-amber-700 dark:text-amber-400">
                          {entry.debitSar > 0 ? fmtStmtNum(entry.debitSar) : '—'}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                          {entry.creditSar > 0 ? fmtStmtNum(entry.creditSar) : '—'}
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-left font-black tabular-nums ${
                            entry.runningBalanceSar > 0
                              ? 'text-t-ink'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {fmtStmtNum(entry.runningBalanceSar)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-t-brand bg-purple-50/90 font-black dark:bg-purple-950/35">
                  <tr>
                    <td colSpan={4} className="px-2.5 py-2.5 text-t-brand-ink">
                      الإجمالي والصافي نهاية الفترة ({stmtMeta.shortAr})
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-amber-700 tabular-nums dark:text-amber-300">
                      {fmtStmtNum(report.periodDebitSar)}
                    </td>
                    <td className="px-2.5 py-2.5 text-center text-emerald-700 tabular-nums dark:text-emerald-300">
                      {fmtStmtNum(report.periodCreditSar)}
                    </td>
                    <td className="px-2.5 py-2.5 text-left text-t-brand-ink tabular-nums">
                      {fmtStmt(report.closingBalanceSar)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Section 1: Refunds Section (عمليات الاسترداد المالي) */}
        {(filter === 'all' || filter === 'refunds') && (
          <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-t-brand-accent" />
                <h2 className="text-sm font-extrabold text-t-ink">
                  عمليات الاسترداد والمرتجعات ({report.refunds.length})
                </h2>
              </div>
              <span className="text-xs font-black text-emerald-600 tabular-nums dark:text-emerald-400">
                المعتمد بالفترة: {fmtStmt(report.periodRefundedSar)}
              </span>
            </div>

            {report.refunds.length === 0 ? (
              <div className="rounded-xl bg-t-surface p-5 text-center text-xs text-t-muted">
                لا توجد عمليات استرداد مسجلة ضمن الفترة المحددة.
              </div>
            ) : (
              <div className="space-y-2.5">
                {report.refunds.map(({ refund: rf, orderId, orderNo, statusLabel, reasonLabel }) => {
                  const stMeta = REFUND_STATUS_META[rf.status];
                  return (
                    <div
                      key={rf.id}
                      className="rounded-2xl border border-t-subtle bg-t-surface/60 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-t-ink">{rf.refundRefNo}</span>
                          <button
                            type="button"
                            onClick={() => openOrderDetail(orderId)}
                            className="font-extrabold text-t-brand-accent hover:underline"
                          >
                            {orderNo}
                          </button>
                        </div>
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                            stMeta?.badgeClass || 'bg-t-card text-t-ink'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-t-ink-soft">
                        <span>
                          السبب: <strong>{reasonLabel}</strong> · التسوية:{' '}
                          <strong>
                            {rf.settlementMethod === 'deduct_remaining'
                              ? 'خصم من رصيد الآجل'
                              : 'حوالة مالية لحساب العميل'}
                          </strong>
                        </span>
                        <span className="font-black text-emerald-700 tabular-nums dark:text-emerald-400">
                          {formatMoney(rf.amountLocal, rf.currency)} ({rf.amountSar.toFixed(2)} ر.س)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-t-muted">
                        <span>
                          {formatDateAr(rf.completedAt || rf.createdAt)}
                          {rf.transferRefNo ? ` · مرجع التحويل: ${rf.transferRefNo}` : ''}
                        </span>
                        {rf.transferProofUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewPhoto({
                                id: `rf_${rf.id}`,
                                orderId,
                                orderNo,
                                receiptNo: rf.refundRefNo,
                                refNo: rf.transferRefNo || rf.refundRefNo,
                                senderName: rf.completedBy || 'محاسبة يمن سيلو',
                                amountText: formatMoney(rf.amountLocal, rf.currency),
                                statusLabel,
                                statusTone: rf.status === 'completed' ? 'approved' : 'pending',
                                createdAt: rf.completedAt || rf.createdAt,
                                proofUrl: rf.transferProofUrl!,
                                sourceLabel: `إشعار استرداد ${rf.refundRefNo}`,
                              })
                            }
                            className="inline-flex items-center gap-1 font-extrabold text-t-brand-accent hover:underline"
                          >
                            <ZoomIn className="h-3.5 w-3.5" />
                            عرض إيصال الاسترداد
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 2: Sent Transfer Proof Photos Archive */}
        {(filter === 'all' || filter === 'transfers') && (
          <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-t-brand-accent" />
                <h2 className="text-sm font-extrabold text-t-ink">
                  أرشيف صور الحوالات وإيصالات الاسترداد ({report.transferPhotos.length})
                </h2>
              </div>
              <span className={`text-[11px] font-semibold ${T.muted}`}>
                مرتبطة تلقائياً بأرقام الطلبات والقيود
              </span>
            </div>

            {report.transferPhotos.length === 0 ? (
              <div className="rounded-xl bg-t-surface p-6 text-center text-xs text-t-muted">
                لا توجد صور حوالات مرفوعة ضمن هذه الفترة.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {report.transferPhotos.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-hidden rounded-2xl border border-t-subtle bg-t-surface/60"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewPhoto(item)}
                      className="group relative block h-36 w-full overflow-hidden bg-t-bg"
                    >
                      <img
                        src={item.proofUrl}
                        alt={`${item.sourceLabel} — ${item.orderNo}`}
                        className="h-full w-full object-cover transition group-hover:scale-105"
                      />
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[10px] font-bold text-white">
                        <ZoomIn className="h-3 w-3" />
                        معاينة
                      </span>
                    </button>
                    <div className="p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openOrderDetail(item.orderId)}
                          className="font-black text-t-brand-ink hover:underline"
                        >
                          {item.orderNo}
                        </button>
                        <span
                          className={`text-[11px] font-extrabold ${
                            item.statusTone === 'approved'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.statusTone === 'rejected'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {item.statusLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-t-ink-soft">
                        {item.sourceLabel} · المبلغ:{' '}
                        <span className="font-extrabold tabular-nums">{item.amountText}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-t-muted">
                        <span>المرجع: {item.refNo}</span>
                        <span>{formatDateAr(item.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Section 3: Orders Financial Breakdown */}
        {(filter === 'all' || filter === 'orders' || filter === 'deferred') && (
          <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-t-brand-accent" />
                <h2 className="text-sm font-extrabold text-t-ink">
                  كشف حركات الطلبات والمستحقات ({filteredOrders.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => openSubView('receipts')}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-t-brand-accent hover:underline"
              >
                <Receipt className="h-3.5 w-3.5" />
                صفحة الإيصالات
              </button>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-xl bg-t-surface p-6 text-center text-xs text-t-muted">
                لا توجد طلبات مطابقة لهذا التصنيف ضمن الفترة المحددة.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((o) => {
                  const statusMeta = ORDER_STATUS_META[o.status];
                  const pendingRcpSum = o.receipts
                    .filter((r) => r.status === 'pending')
                    .reduce((s, r) => s + r.amountLocal, 0);
                  return (
                    <div
                      key={o.id}
                      className="rounded-2xl border border-t-subtle bg-t-surface/50 p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openOrderDetail(o.id)}
                          className="flex items-center gap-2 text-right"
                        >
                          <Package className="h-4 w-4 text-t-brand-accent" />
                          <span className="text-sm font-black text-t-ink hover:text-t-brand-accent">
                            {o.orderNo}
                          </span>
                          <span className="text-[11px] text-t-muted">
                            · {formatDateAr(o.createdAt)}
                          </span>
                        </button>
                        <span
                          className={`text-[11px] font-extrabold ${statusMeta.badgeClass} rounded-lg px-2 py-0.5`}
                        >
                          {statusMeta.labelAr}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-t-card p-2.5 text-center text-xs">
                        <div>
                          <div className="text-[10px] text-t-muted">قيمة الطلب</div>
                          <div className="mt-0.5 font-black tabular-nums text-t-ink">
                            {formatMoney(o.totalLocal, o.currency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-t-muted">المدفوع المعتمد</div>
                          <div className="mt-0.5 font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                            {formatMoney(o.paidTotalLocal, o.currency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-t-muted">المتبقي</div>
                          <div
                            className={`mt-0.5 font-black tabular-nums ${
                              o.remainingLocal > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {o.remainingLocal === 0
                              ? 'مسدد ✓'
                              : formatMoney(o.remainingLocal, o.currency)}
                          </div>
                        </div>
                      </div>

                      {pendingRcpSum > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                          <Clock className="h-3.5 w-3.5" />
                          يوجد إيصالات قيد المراجعة بمبلغ {formatMoney(pendingRcpSum, o.currency)}
                        </div>
                      )}

                      {renderOrderPhotosInline(o)}

                      <div className="flex items-center justify-between pt-1 text-[11px]">
                        <span className="text-t-muted">
                          {o.items.length} أصناف ·{' '}
                          {o.paymentPlan === 'half_deferred' ? 'خطة آجل 50%' : 'دفع كامل'}
                        </span>
                        <button
                          type="button"
                          onClick={() => openOrderDetail(o.id)}
                          className="font-extrabold text-t-brand-accent hover:underline"
                        >
                          فتح تفاصيل الطلب ↗
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 4: Wallet Ledger */}
        {(filter === 'all' || filter === 'wallet') && (
          <div className={`rounded-2xl p-4 space-y-3 ${T.card}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-extrabold text-t-ink">
                  حركات رصيد المحفظة ({filteredWalletMovements.length})
                </h2>
              </div>
              <span className="text-xs font-black text-emerald-600 tabular-nums dark:text-emerald-400">
                الرصيد الحالي: {fmtStmt(walletBalanceSar)}
              </span>
            </div>

            {filteredWalletMovements.length === 0 ? (
              <div className="rounded-xl bg-t-surface p-5 text-center text-xs text-t-muted">
                لا توجد حركات محفظة مسجلة ضمن الفترة المحددة.
              </div>
            ) : (
              <div className="space-y-2">
                {filteredWalletMovements.map((mv) => (
                  <div
                    key={mv.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-t-subtle bg-t-surface/60 p-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          mv.type === 'credit'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        {mv.type === 'credit' ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-t-ink">{mv.reasonAr}</div>
                        <div className="text-[11px] text-t-muted">
                          {formatDateAr(mv.createdAt)}
                          {mv.orderNo ? ` · ${mv.orderNo}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-left font-black tabular-nums">
                      <span
                        className={
                          mv.type === 'credit'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {mv.type === 'credit' ? '+' : '-'}
                        {fmtStmt(mv.amountSar)}
                      </span>
                      <div className="text-[10px] font-semibold text-t-muted">
                        ({formatMoney(mv.amountLocal, (mv.currency || currency) as AppCurrency)})
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer Statement Dispatch Actions */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={pdfBusy}
            onClick={handleDownloadPdf}
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-extrabold ${T.brandBtn}`}
          >
            {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
            تحميل كشف الحساب ({stmtMeta.shortAr}) PDF
          </button>
          <button
            type="button"
            onClick={() =>
              requestAccountStatementWhatsApp(user.uid, {
                fromDate,
                toDate,
                displayCurrency: statementCurrency,
              })
            }
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-extrabold ${T.whatsappBtn}`}
          >
            <MessageCircle className="h-4 w-4" />
            إرسال ومطابقة الكشف عبر واتساب المحاسبة
          </button>
        </div>
      </div>

      {/* Lightbox Modal for Transfer/Refund Proof Photo */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-3xl border border-t-border bg-t-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-t-subtle px-4 py-3">
              <div>
                <div className="text-sm font-black text-t-ink">{previewPhoto.sourceLabel}</div>
                <div className="text-xs text-t-muted">
                  الطلب: {previewPhoto.orderNo} · المرجع: {previewPhoto.refNo}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="rounded-lg p-1.5 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[65vh] overflow-auto bg-black/5 p-3 dark:bg-black/30">
              <img
                src={previewPhoto.proofUrl}
                alt={previewPhoto.sourceLabel}
                className="mx-auto max-h-[58vh] w-auto rounded-xl object-contain"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-t-subtle p-3.5 text-xs">
              <div>
                <span className="font-bold text-t-ink">{previewPhoto.senderName}</span> ·{' '}
                <span className="font-black text-t-brand-accent tabular-nums">
                  {previewPhoto.amountText}
                </span>
              </div>
              {previewPhoto.orderId && (
                <button
                  type="button"
                  onClick={() => {
                    const oid = previewPhoto.orderId;
                    setPreviewPhoto(null);
                    openOrderDetail(oid);
                  }}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold ${T.brandBtn}`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  فتح الطلب المرتبط
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
