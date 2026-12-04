import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  ImagePlus,
  Moon,
  Receipt,
  Sun,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateAr, formatMoney } from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import type { Order, OrderReceipt, TransferVerificationResult } from '../types/seloo';
import { BrandHeader } from './BrandHeader';
import { BrandLogo } from './BrandLogo';
import { ReceiptPdfActions } from './ReceiptPdfActions';
import { TransferVerificationBox } from './TransferVerificationBox';
import { readAndNormalizeReceiptFile } from '../services/transferVerifyService';

export const ReceiptsScreen: React.FC = () => {
  const {
    orders,
    closeSubView,
    openSubView,
    openOrderDetail,
    submitCustomerReceipt,
    showToast,
    theme,
    toggleTheme,
  } = useSeloo();

  const [filter, setFilter] = useState<'all' | 'deferred' | 'approved' | 'pending'>('all');
  const [uploadOrder, setUploadOrder] = useState<Order | null>(null);
  const [rcpAmount, setRcpAmount] = useState('');
  const [rcpRefNo, setRcpRefNo] = useState('');
  const [rcpSender, setRcpSender] = useState('');
  const [rcpNote, setRcpNote] = useState('');
  const [rcpProofUrl, setRcpProofUrl] = useState('');
  const [rcpVerification, setRcpVerification] =
    useState<TransferVerificationResult | null>(null);

  const deferredPayableOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.paymentPlan === 'half_deferred' || o.remainingLocal > 0) &&
          o.remainingLocal > 0 &&
          o.status !== 'cancelled',
      ),
    [orders],
  );

  const allReceiptEntries = useMemo(() => {
    const entries: Array<{ order: Order; receipt: OrderReceipt }> = [];
    orders.forEach((o) => {
      o.receipts.forEach((r) => {
        entries.push({ order: o, receipt: r });
      });
    });
    return entries
      .filter(({ order, receipt }) => {
        if (filter === 'approved') return receipt.status === 'approved';
        if (filter === 'pending') return receipt.status === 'pending';
        if (filter === 'deferred') return order.paymentPlan === 'half_deferred';
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.receipt.createdAt).getTime() -
          new Date(a.receipt.createdAt).getTime(),
      );
  }, [filter, orders]);

  const stats = useMemo(() => {
    let approvedCount = 0;
    let pendingCount = 0;
    orders.forEach((o) => {
      o.receipts.forEach((r) => {
        if (r.status === 'approved') approvedCount++;
        else if (r.status === 'pending') pendingCount++;
      });
    });
    return {
      total: approvedCount + pendingCount,
      approvedCount,
      pendingCount,
      deferredBalanceCount: deferredPayableOrders.length,
    };
  }, [deferredPayableOrders.length, orders]);

  const openUploadForOrder = (ord: Order) => {
    setUploadOrder(ord);
    setRcpAmount(ord.remainingLocal > 0 ? String(Math.round(ord.remainingLocal)) : '');
    setRcpRefNo('');
    setRcpSender(ord.address.receiverName || '');
    setRcpNote('');
    setRcpProofUrl('');
    setRcpVerification(null);
  };

  const handleProofFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const normalized = await readAndNormalizeReceiptFile(file);
      if (!normalized.ok) {
        showToast(normalized.error, 'error');
        return;
      }
      setRcpProofUrl(normalized.dataUrl);
      setRcpVerification(null);
      showToast('تم إرفاق صورة الإشعار — يمكنك فحص المطابقة الآن', 'success');
    } catch {
      showToast('تعذر قراءة ملف الصورة المختار — حاول مجدداً', 'error');
    }
  };

  const handleSubmitReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadOrder) return;
    const amt = Number(rcpAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('أدخل مبلغاً صحيحاً', 'error');
      return;
    }
    if (!rcpProofUrl) {
      showToast('إرفاق صورة إشعار الإيداع أو الحوالة مطلوب للمطابقة', 'error');
      return;
    }
    submitCustomerReceipt({
      orderId: uploadOrder.id,
      amountLocal: amt,
      refNo: rcpRefNo || '—',
      senderName: rcpSender || uploadOrder.address.receiverName,
      note: rcpNote,
      proofUrl: rcpProofUrl,
      verification: rcpVerification,
    });
    setUploadOrder(null);
  };

  return (
    <div className={`min-h-full pb-12 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 ${T.subHeader}`}>
        <button
          type="button"
          onClick={closeSubView}
          className="rounded-xl p-2 hover:bg-t-surface"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <BrandLogo className="h-7 w-7" roundedClass="rounded-lg" />
          <span className="text-base font-extrabold">إيصال</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="rounded-xl p-2 transition hover:bg-t-surface"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <BrandHeader
          title="إيصالاتي وسداد الطلبات الآجلة"
          subtitle="استعرض كل إيصالاتك المعتمدة بصيغة PDF أو ارفع إيصال سداد جديد فوراً"
          badgeText={`${stats.total} إيصال`}
        />

        {/* Quick Summary Strip */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className={`rounded-2xl p-3 ${T.card}`}>
            <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">
              {stats.approvedCount}
            </div>
            <div className={`text-[11px] font-bold ${T.muted}`}>إيصالات معتمدة</div>
          </div>
          <div className={`rounded-2xl p-3 ${T.card}`}>
            <div className="text-lg font-black text-amber-600 dark:text-amber-400">
              {stats.pendingCount}
            </div>
            <div className={`text-[11px] font-bold ${T.muted}`}>بانتظار المطابقة</div>
          </div>
          <div className={`rounded-2xl p-3 ${T.card}`}>
            <div className="text-lg font-black text-t-brand-accent">
              {stats.deferredBalanceCount}
            </div>
            <div className={`text-[11px] font-bold ${T.muted}`}>طلبات آجلة متبقية</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openSubView('statement')}
          className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          فتح كشف الحساب المالي الشامل وأرشيف صور الحوالات
        </button>

        {/* Deferred & Remaining Balance Quick Upload Section */}
        {deferredPayableOrders.length > 0 && (
          <div className="rounded-2xl border border-amber-300/80 bg-amber-50/75 p-4 space-y-2.5 dark:border-amber-800/60 dark:bg-amber-950/25">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-amber-900 dark:text-amber-200">
                <Clock className="h-4 w-4" />
                <span>الطلبات الآجلة والأرصدة المتبقية للسداد ({deferredPayableOrders.length})</span>
              </div>
            </div>
            <div className="space-y-2">
              {deferredPayableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white p-3 dark:border-amber-900/50 dark:bg-t-card"
                >
                  <button
                    type="button"
                    onClick={() => openOrderDetail(ord.id)}
                    className="text-right min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-black text-t-ink">
                      <span>{ord.orderNo}</span>
                      {ord.paymentPlan === 'half_deferred' && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          آجل 50%
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      المتبقي: {formatMoney(ord.remainingLocal, ord.currency)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => openUploadForOrder(ord)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold ${T.brandBtn}`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    رفع إيصال سداد
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filter Chips */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {(
            [
              { key: 'all', label: `كل الإيصالات (${stats.total})` },
              { key: 'deferred', label: 'الطلبات الآجلة' },
              { key: 'approved', label: `معتمدة (${stats.approvedCount})` },
              { key: 'pending', label: `قيد المراجعة (${stats.pendingCount})` },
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

        {/* Receipts Ledger */}
        {allReceiptEntries.length === 0 ? (
          <div className={`rounded-2xl p-10 text-center space-y-2 ${T.card}`}>
            <Receipt className="mx-auto h-12 w-12 text-t-muted opacity-50" />
            <p className={`text-sm font-bold ${T.muted}`}>
              لا توجد إيصالات مطابقة للتصفية الحالية
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {allReceiptEntries.map(({ order, receipt }) => (
              <div key={receipt.id} className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.card}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black text-t-ink">{receipt.receiptNo}</span>
                    <button
                      type="button"
                      onClick={() => openOrderDetail(order.id)}
                      className="rounded-lg bg-t-surface px-2 py-0.5 text-[11px] font-bold text-t-brand-ink hover:underline"
                    >
                      {order.orderNo} ↗
                    </button>
                    {order.paymentPlan === 'half_deferred' && (
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        طلب آجل
                      </span>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      receipt.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : receipt.status === 'rejected'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {receipt.status === 'approved' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : receipt.status === 'rejected' ? (
                      <XCircle className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {receipt.status === 'approved'
                      ? 'معتمد ✓'
                      : receipt.status === 'rejected'
                      ? 'مرفوض'
                      : 'بانتظار المطابقة'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-t-muted">
                    {formatDateAr(receipt.createdAt)} · مرجع: {receipt.refNo}
                  </span>
                  <span className="text-sm font-black text-t-brand-accent tabular-nums">
                    {formatMoney(receipt.amountLocal, order.currency)}
                  </span>
                </div>

                {receipt.note && (
                  <div className="text-xs text-t-ink-soft">ملاحظة: {receipt.note}</div>
                )}

                {receipt.status === 'approved' && (
                  <div className="rounded-xl bg-t-surface px-3 py-1.5 text-[11px] font-bold text-t-brand-ink">
                    {receipt.remainingAfterLocal === 0
                      ? 'تم سداد كامل المبلغ المستحق ✓'
                      : `المتبقي بعد هذا الإيصال: ${formatMoney(
                          receipt.remainingAfterLocal,
                          order.currency,
                        )}`}
                  </div>
                )}

                {receipt.proofUrl && (
                  <img
                    src={receipt.proofUrl}
                    alt={receipt.receiptNo}
                    className="h-32 w-full rounded-xl border border-t-subtle object-cover"
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-t-subtle pt-2">
                  <button
                    type="button"
                    onClick={() => openOrderDetail(order.id)}
                    className="text-xs font-bold text-t-brand-accent hover:underline"
                  >
                    عرض تفاصيل الطلب
                  </button>
                  <ReceiptPdfActions order={order} receipt={receipt} compact />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upload Receipt Modal */}
      {uploadOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setUploadOrder(null)}
        >
          <form
            onSubmit={handleSubmitReceipt}
            className={`max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-t-ink">
                رفع إيصال سداد ({uploadOrder.orderNo})
              </h3>
              <button
                type="button"
                onClick={() => setUploadOrder(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className={`rounded-xl px-3 py-2 text-xs ${T.surface}`}>
              المبلغ المتبقي على الطلب:{' '}
              <strong>{formatMoney(uploadOrder.remainingLocal, uploadOrder.currency)}</strong>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold">المبلغ المحوّل *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={rcpAmount}
                  onChange={(e) => setRcpAmount(e.target.value)}
                  className={`w-full rounded-xl px-3 py-2 text-sm ${T.input}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold">رقم العملية / الحوالة *</label>
                <input
                  type="text"
                  required
                  value={rcpRefNo}
                  onChange={(e) => setRcpRefNo(e.target.value)}
                  placeholder="مثال: KR-481092"
                  className={`w-full rounded-xl px-3 py-2 text-sm ${T.input}`}
                />
              </div>
            </div>

            <input
              type="text"
              value={rcpSender}
              onChange={(e) => setRcpSender(e.target.value)}
              placeholder="اسم المرسل"
              className={`w-full rounded-xl px-3 py-2 text-sm ${T.input}`}
            />

            <textarea
              rows={2}
              value={rcpNote}
              onChange={(e) => setRcpNote(e.target.value)}
              placeholder="ملاحظة (مثال: تسديد الدفعة الثانية للطلب الآجل)"
              className={`w-full rounded-xl px-3 py-2 text-sm ${T.input}`}
            />

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-t-brand bg-t-surface px-4 py-3 text-xs font-bold text-t-brand-ink">
              <ImagePlus className="h-4 w-4" />
              <span>
                {rcpProofUrl
                  ? 'تم إرفاق صورة إشعار الإيداع / الحوالة ✓'
                  : 'إرفاق صورة إشعار الإيداع أو الحوالة (إلزامي) *'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                onChange={(e) => void handleProofFile(e)}
                className="hidden"
              />
            </label>

            <TransferVerificationBox
              proofUrl={rcpProofUrl}
              expectedAmount={rcpAmount}
              expectedRefNo={rcpRefNo}
              expectedSenderName={rcpSender}
              currency={uploadOrder.currency}
              verification={rcpVerification}
              onVerified={setRcpVerification}
            />

            <button
              type="submit"
              className={`w-full rounded-xl py-3 text-sm font-extrabold ${T.brandBtn}`}
            >
              إرسال الإيصال للمطابقة والاعتماد
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
