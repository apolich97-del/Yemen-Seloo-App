import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Bolt,
  Building2,
  Camera,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Copy,
  CreditCard,
  Edit3,
  Eraser,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  Headphones,
  ImagePlus,
  LayoutDashboard,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  Moon,
  PenTool,
  Phone,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Share2,
  Shield,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Sun,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Wallet,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ORDER_STATUS_META,
  REFUND_BANK_PRESETS,
  REFUND_REASON_LABELS,
  REFUND_STATUS_META,
  REVIEW_QUICK_TAGS,
  SELOO_CONFIG,
  SHIPPING_MILESTONES,
  SHIPPING_MILESTONE_META,
  TRANSPORT_OFFICES,
  YEMEN_GOVERNORATES,
  canCustomerCancelOrder,
  formatDateAr,
  formatMoney,
  formatRemainingHoursAr,
  normalizeShippingMilestone,
  remainingCancelWindowMs,
  roundMoney,
  sanitizeExternalUrl,
  sanitizeImageUrl,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  buildFullCartShareUrl,
  buildWhatsAppOrderMessage,
  rateForCurrency,
} from '../services/pricingService';
import {
  buildOrderSummaryInputFromOrder,
  downloadDeliveryWaybillPdf,
  downloadOrderSummaryPdf,
  downloadRefundPdf,
  downloadShippingWaybillPdf,
  shareOrderSummaryPdfToWhatsApp,
  shareRefundPdfToWhatsApp,
} from '../services/receiptPdfService';
import type {
  OrderRefund,
  RefundReason,
  RefundSettlementMethod,
  ShippingMilestone,
  TransportFeeCollection,
  TransferVerificationResult,
} from '../types/seloo';
import { AddressFormModal } from './AddressFormModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BrandLogo } from './BrandLogo';
import { OrderTimelineGallery } from './OrderTimelineGallery';
import { ReceiptPdfActions } from './ReceiptPdfActions';
import { ShipmentTrackingMap } from './ShipmentTrackingMap';
import { TransferVerificationBox } from './TransferVerificationBox';

const buildSampleDeliveryPhotoDataUrl = (orderNo: string): string => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#F3EBFF"/>
        <stop offset="100%" stop-color="#DCFCE7"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" rx="24" fill="url(#bg)"/>
    <rect x="44" y="42" width="552" height="316" rx="20" fill="#FFFFFF" stroke="#7C3AED" stroke-width="3"/>
    <rect x="76" y="74" width="170" height="190" rx="14" fill="#FAF7FF" stroke="#DDD6FE" stroke-width="2"/>
    <text x="161" y="156" font-family="sans-serif" font-size="48" text-anchor="middle">📦</text>
    <text x="161" y="210" font-family="sans-serif" font-size="16" font-weight="bold" fill="#5B21B6" text-anchor="middle">YEMEN SELOO</text>
    <text x="161" y="236" font-family="sans-serif" font-size="13" fill="#15803D" text-anchor="middle">DELIVERED ✓</text>
    <text x="420" y="116" font-family="sans-serif" font-size="22" font-weight="bold" fill="#1B1F1D" text-anchor="middle">توثيق استلام شحنة</text>
    <text x="420" y="154" font-family="monospace" font-size="20" font-weight="bold" fill="#7C3AED" text-anchor="middle">${orderNo}</text>
    <rect x="290" y="182" width="260" height="46" rx="10" fill="#ECFDF5"/>
    <text x="420" y="211" font-family="sans-serif" font-size="16" font-weight="bold" fill="#065F46" text-anchor="middle">تم الاستلام بحالة ممتازة وتغليف سليم</text>
    <text x="420" y="266" font-family="sans-serif" font-size="13" fill="#6B7671" text-anchor="middle">صورة نموذجية للتجربة داخل المحاكي</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

export const OrderDetailView: React.FC = () => {
  const {
    orders,
    reviews,
    selectedOrderId,
    isStaff,
    isPrimaryManager,
    closeSubView,
    openSubView,
    openSupportForOrder,
    requestExpedite,
    cancelOrderByCustomer,
    updateOrderDeliveryAddress,
    submitCustomerReplacement,
    submitDeliverySignature,
    managerDeleteOrder,
    submitCustomerReceipt,
    submitCustomerRefundPayoutAccount,
    advanceOrderStatus,
    confirmOrderPayment,
    updateOrderTransportAgreement,
    submitOrderReview,
    syncOrderRealPricesAndStock,
    createOrderRefund,
    saveShippingWaybill,
    settings,
    triggerActionGuide,
    loadSharedCartFromUrl,
    reorderToCart,
    showToast,
    isOnline,
    theme,
    toggleTheme,
  } = useSeloo();

  const order = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId],
  );

  const fullCartUrl = useMemo(
    () => (order ? buildFullCartShareUrl(order.items) || order.cartShareUrl || '' : ''),
    [order],
  );

  const existingReview = useMemo(() => {
    if (!order) return null;
    return order.review || reviews.find((r) => r.orderId === order.id) || null;
  }, [order, reviews]);

  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [rcpAmount, setRcpAmount] = useState('');
  const [rcpRefNo, setRcpRefNo] = useState('');
  const [rcpSender, setRcpSender] = useState('');
  const [rcpNote, setRcpNote] = useState('');
  const [rcpProofUrl, setRcpProofUrl] = useState('');
  const [rcpVerification, setRcpVerification] =
    useState<TransferVerificationResult | null>(null);
  const [summaryPdfLoading, setSummaryPdfLoading] = useState(false);
  const [pdfWaLoading, setPdfWaLoading] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [refundBankDrafts, setRefundBankDrafts] = useState<
    Record<string, { bank: string; accNo: string; holder: string }>
  >({});
  const [refundPdfBusyId, setRefundPdfBusyId] = useState<string | null>(null);
  const [detailRefundModal, setDetailRefundModal] = useState<OrderRefund | null>(null);

  // Address edit, tracking image zoom, barcode scanner, sync & refund modal states
  const [addressEditOpen, setAddressEditOpen] = useState(false);
  const [trackingImgZoom, setTrackingImgZoom] = useState(false);
  const [managerDeleteOpen, setManagerDeleteOpen] = useState(false);
  const [managerDeleteReason, setManagerDeleteReason] = useState('');
  const [trackingScannerOpen, setTrackingScannerOpen] = useState(false);
  const [orderSyncBusy, setOrderSyncBusy] = useState(false);
  const [orderSyncReport, setOrderSyncReport] = useState<{
    diffsCount: number;
    unavailableCount: number;
    oldTotalSar: number;
    newTotalSar: number;
    summaryText: string;
  } | null>(null);
  const [createRefundOpen, setCreateRefundOpen] = useState(false);
  const [refundSelectedIndices, setRefundSelectedIndices] = useState<number[]>([0]);
  const [refundReason, setRefundReason] = useState<RefundReason>('out_of_stock');
  const [refundSettlement, setRefundSettlement] = useState<RefundSettlementMethod>('bank_transfer');
  const [refundNoteInput, setRefundNoteInput] = useState('');

  // Smart out-of-stock replacement form state
  const [repUrl, setRepUrl] = useState('');
  const [repTitle, setRepTitle] = useState('');
  const [repPriceSar, setRepPriceSar] = useState('');
  const [repColor, setRepColor] = useState('');
  const [repSize, setRepSize] = useState('');
  const [repNote, setRepNote] = useState('');

  // Electronic delivery signature pad state
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigDrawingRef = useRef(false);
  const [sigHasStroke, setSigHasStroke] = useState(false);
  const [sigSignerName, setSigSignerName] = useState('');
  const [sigPin, setSigPin] = useState('');
  const [sigNote, setSigNote] = useState('');

  // Staff inline controls state
  const [staffTrackingNo, setStaffTrackingNo] = useState('');
  const [staffCourierName, setStaffCourierName] = useState('');
  const [transportOpen, setTransportOpen] = useState(false);
  const [agreedFeeInput, setAgreedFeeInput] = useState('0');
  const [feeCollectionMode, setFeeCollectionMode] =
    useState<TransportFeeCollection>('undecided');
  const [editGovernorate, setEditGovernorate] = useState('');
  const [editTransportCompany, setEditTransportCompany] = useState('');
  const [editDriverName, setEditDriverName] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editRouteNote, setEditRouteNote] = useState('');

  // Customer post-delivery review form state
  const [reviewRating, setReviewRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [reviewTags, setReviewTags] = useState<string[]>(['سرعة التوصيل', 'جودة التغليف']);
  const [reviewGovernorate, setReviewGovernorate] = useState('صنعاء');
  const [reviewComment, setReviewComment] = useState('');
  const [reviewPhotoUrl, setReviewPhotoUrl] = useState('');

  useEffect(() => {
    if (!order) return;
    setStaffTrackingNo(order.trackingNo || '');
    setStaffCourierName(order.courierName || '');
    setAgreedFeeInput(
      order.shippingDetails?.agreedTransportFeeLocal
        ? String(order.shippingDetails.agreedTransportFeeLocal)
        : '0',
    );
    setFeeCollectionMode(order.shippingDetails?.transportFeeCollection || 'undecided');
    setEditGovernorate(
      order.shippingDetails?.governorate || order.address.city || YEMEN_GOVERNORATES[0],
    );
    setEditTransportCompany(
      order.shippingDetails?.transportCompany || TRANSPORT_OFFICES[0],
    );
    setEditDriverName(order.shippingDetails?.driverName || '');
    setEditDriverPhone(order.shippingDetails?.driverPhone || '');
    setEditRouteNote(order.shippingDetails?.routeNote || '');
    setReviewGovernorate(
      order.shippingDetails?.governorate || order.address.city || YEMEN_GOVERNORATES[0],
    );
    setSigSignerName(
      order.deliveryWaybill?.recipientSignedName || order.address.receiverName || '',
    );
  }, [order]);

  if (!order) {
    return (
      <div className={`flex min-h-screen flex-col items-center justify-center p-6 ${T.bgPage}`}>
        <p className="text-sm font-bold text-t-muted">الطلب غير موجود</p>
        <button
          type="button"
          onClick={closeSubView}
          className={`mt-3 rounded-xl px-4 py-2 text-xs font-bold ${T.brandBtn}`}
        >
          رجوع
        </button>
      </div>
    );
  }

  const meta = ORDER_STATUS_META[order.status];

  const openReceiptUploadModal = () => {
    setRcpAmount(order.remainingLocal > 0 ? String(Math.round(order.remainingLocal)) : '');
    setRcpRefNo('');
    setRcpSender(order.address.receiverName);
    setRcpNote('');
    setRcpProofUrl('');
    setRcpVerification(null);
    setReceiptModalOpen(true);
    triggerActionGuide('upload_receipt');
  };

  const handleProofFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRcpProofUrl(reader.result);
        setRcpVerification(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleReviewPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReviewPhotoUrl(reader.result);
        showToast('تم إرفاق صورة استلام الطلب بنجاح ✓', 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitReceipt = (e: React.FormEvent) => {
    e.preventDefault();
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
      orderId: order.id,
      amountLocal: amt,
      refNo: rcpRefNo || '—',
      senderName: rcpSender || order.address.receiverName,
      note: rcpNote,
      proofUrl: rcpProofUrl,
      verification: rcpVerification,
    });
    setReceiptModalOpen(false);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const created = submitOrderReview({
      orderId: order.id,
      rating: reviewRating,
      tags: reviewTags,
      comment: reviewComment,
      deliveryPhotoUrl: reviewPhotoUrl,
      governorate: reviewGovernorate,
    });
    if (created) {
      setReviewComment('');
      setReviewPhotoUrl('');
    }
  };

  const waSupportPhone = settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp;
  const waShareHref = `https://wa.me/${waSupportPhone}?text=${encodeURIComponent(
    buildWhatsAppOrderMessage(order),
  )}`;

  const handleDownloadSummaryPdf = async () => {
    setSummaryPdfLoading(true);
    try {
      await downloadOrderSummaryPdf(buildOrderSummaryInputFromOrder(order, settings));
      showToast(`تم تحميل ملخص الطلب ${order.orderNo} PDF متضمناً رابط السلة ✓`, 'success');
    } catch {
      showToast('تعذر إنشاء ملف PDF، حاول مجدداً', 'error');
    } finally {
      setSummaryPdfLoading(false);
    }
  };

  const handleSharePdfToWhatsApp = async () => {
    setPdfWaLoading(true);
    try {
      const waText = buildWhatsAppOrderMessage(order);
      const outcome = await shareOrderSummaryPdfToWhatsApp({
        order,
        settings,
        whatsappText: waText,
      });
      showToast(
        outcome === 'shared'
          ? 'تم فتح نافذة مشاركة PDF مباشرة ✓'
          : 'تم تنزيل ملف PDF وفتح محادثة واتساب لإرساله ✓',
        'success',
      );
    } catch {
      showToast('تعذر تجهيز ملف PDF للمشاركة', 'error');
    } finally {
      setPdfWaLoading(false);
    }
  };

  const cancelMsLeft = remainingCancelWindowMs(order);
  const canCancel = canCustomerCancelOrder(order);
  const canEditAddress =
    !order.editingLocked &&
    (order.status === 'unpaid' ||
      order.status === 'verifying' ||
      order.status === 'processing');
  const shippingDetails = order.shippingDetails;
  const shippingMethod = shippingDetails?.method ?? 'local';
  const cleanDriverPhone = (shippingDetails?.driverPhone || '').replace(/[^0-9+]/g, '');

  const currentMilestone: ShippingMilestone =
    normalizeShippingMilestone(order.shippingStage) ||
    (order.status === 'delivered'
      ? 'delivered'
      : order.status === 'outForDelivery'
      ? 'out_for_delivery'
      : order.status === 'shipped'
      ? 'china_airport'
      : 'preparing');
  const currentMilestoneIdx = Math.max(
    0,
    SHIPPING_MILESTONES.findIndex((m) => m.key === currentMilestone),
  );

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getCanvasPoint(e);
    ctx.strokeStyle = '#1B1F1D';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    sigDrawingRef.current = true;
    setSigHasStroke(true);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current) return;
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCanvasPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleSigPointerUp = () => {
    sigDrawingRef.current = false;
  };

  const clearSignaturePad = () => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSigHasStroke(false);
  };

  const handleSubmitSignature = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas || !sigHasStroke) {
      showToast('يرجى رسم التوقيع الإلكتروني داخل المربع أولاً', 'error');
      return;
    }
    const dataUrl = canvas.toDataURL('image/png');
    submitDeliverySignature({
      orderId: order.id,
      signatureDataUrl: dataUrl,
      recipientSignedName: sigSignerName.trim() || order.address.receiverName,
      deliveryPin: sigPin.trim() || undefined,
      note: sigNote.trim() || undefined,
    });
  };

  const lockedOrderRate =
    order.exchangeRate || rateForCurrency(order.currency, settings);
  const replacementTargetItem = order.replacementTargetGoodsId
    ? order.items.find((it) => it.goodsId === order.replacementTargetGoodsId)
    : order.items[0];
  const replacementBaseSar =
    order.replacementTargetPriceSar && order.replacementTargetPriceSar > 0
      ? order.replacementTargetPriceSar
      : replacementTargetItem?.unitPriceSar ?? 0;
  const parsedRepPriceSar = Number(repPriceSar) || 0;
  const repDiffSar = roundMoney(parsedRepPriceSar - replacementBaseSar, 'sar');
  const repDiffLocal = roundMoney(repDiffSar * lockedOrderRate, order.currency);

  return (
    <div className={`min-h-screen pb-14 ${T.bgPage}`}>
      <header className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 print:hidden ${T.subHeader}`}>
        <button
          type="button"
          onClick={closeSubView}
          className="rounded-xl p-2 text-t-ink hover:bg-t-surface-muted"
        >
          <ArrowRight className="h-5 w-5" />
        </button>
        <span className="text-base font-extrabold text-t-ink">
          تفاصيل الطلب
        </span>
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'التبديل للثيم الأبيض' : 'التبديل للثيم الأسود'}
          className="rounded-xl p-2 text-t-ink transition hover:bg-t-surface-muted"
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <div className="mx-auto max-w-2xl space-y-3 p-4">
        {/* Image 3 Purple Rounded Header Banner */}
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-l from-[#7C3AED] to-[#6D28D9] px-4 py-3.5 text-white shadow-sm">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-xs">
              <BrandLogo className="h-full w-full" roundedClass="rounded-lg" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-base font-black text-white">
                طلب {order.orderNo}
              </div>
              <div className="truncate text-xs font-semibold text-purple-100">
                {order.address.receiverName} · {order.address.city}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#5B21B6] shadow-xs">
            {meta.labelAr}
          </span>
        </div>

        {/* Image 3 Quick-Action Sheet (2-column purple-outline buttons) */}
        <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3 shadow-xs space-y-2 print:hidden dark:border-[#342370] dark:bg-[#130F24]">
          <div className="grid grid-cols-2 gap-2">
            <a
              href={waShareHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
            >
              <Share2 className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
              <span>مشاركة واتساب</span>
            </a>
            <button
              type="button"
              disabled={pdfWaLoading}
              onClick={handleSharePdfToWhatsApp}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] disabled:opacity-60 dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
            >
              {pdfWaLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED]" />
              ) : (
                <FileText className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
              )}
              <span>{pdfWaLoading ? 'جاري التجهيز...' : 'PDF واتساب'}</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                const wb =
                  order.shippingWaybill ||
                  saveShippingWaybill({
                    orderId: order.id,
                    waybillNo:
                      order.trackingNo || `SHP-${order.orderNo.replace(/[^0-9]/g, '').slice(-6)}`,
                    senderName: settings.defaultShippingSenderName || 'عبدالله عبدالعالم',
                    receiverName: order.address.receiverName,
                    receiverPhone: order.address.phone,
                    governorate: order.address.city,
                    addressLine: `${order.address.district} — ${order.address.line}`,
                    transportCompany:
                      order.shippingDetails?.transportCompany || 'شركة نقل المحافظات اليمنية',
                    voucherImageUrl: '',
                    notes: '',
                  });
                if (!wb) return;
                await downloadShippingWaybillPdf(order, wb, settings);
                showToast(`تم تنزيل بوليصة الشحن ${wb.waybillNo} PDF ✓`, 'success');
              }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
            >
              <Truck className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
              <span>بوليصة الشحن</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (order.deliveryWaybill) {
                  await downloadDeliveryWaybillPdf(order, order.deliveryWaybill, settings);
                  showToast('تم تنزيل بوليصة التسليم PDF ✓', 'success');
                } else {
                  await handleDownloadSummaryPdf();
                }
              }}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
              <span>بوليصة التسليم</span>
            </button>
          </div>

          <button
            type="button"
            disabled={orderSyncBusy || !isOnline}
            onClick={async () => {
              setOrderSyncBusy(true);
              try {
                const report = await syncOrderRealPricesAndStock(order.id);
                if (report) setOrderSyncReport(report);
              } finally {
                setOrderSyncBusy(false);
              }
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] disabled:opacity-55 disabled:cursor-not-allowed dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
          >
            {orderSyncBusy ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED]" />
            ) : (
              <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
            )}
            <span>
              {orderSyncBusy
                ? 'جاري مزامنة الأسعار والتوفر من SHEIN...'
                : !isOnline
                ? 'مزامنة الأسعار والتوفر (يتطلب إنترنت)'
                : 'مزامنة الأسعار والتوفر (إبلاغ العميل)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRefundSelectedIndices(order.items.length > 0 ? [0] : []);
              setRefundNoteInput('');
              setCreateRefundOpen(true);
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#7C3AED] bg-white px-3 py-2 text-xs font-extrabold text-[#5B21B6] transition hover:bg-[#FAF7FF] dark:border-[#6D47FF] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
          >
            <RotateCcw className="h-4 w-4 shrink-0 text-[#7C3AED] dark:text-[#C4B5FD]" />
            <span>إنشاء طلب استرداد</span>
          </button>

          {orderSyncReport && (
            <div className="rounded-xl border border-[#DDD6FE] bg-[#FAF7FF] p-3 text-xs space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
              <div className="font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
                {orderSyncReport.summaryText}
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/${
                    order.address.phone.replace(/[^0-9]/g, '').startsWith('967')
                      ? order.address.phone.replace(/[^0-9]/g, '')
                      : `967${order.address.phone.replace(/[^0-9]/g, '').replace(/^0+/, '')}`
                  }?text=${encodeURIComponent(
                    `مرحباً ${order.address.receiverName}، تحديث مباشر لطلبك #${order.orderNo}:\n${orderSyncReport.summaryText}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-extrabold ${T.whatsappBtn}`}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  إرسال التحديث للعميل واتساب
                </a>
                <button
                  type="button"
                  onClick={() => setOrderSyncReport(null)}
                  className="rounded-xl border border-t-subtle px-2.5 py-1 text-[11px] font-bold text-t-muted"
                >
                  إخفاء
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Staff Action Panel when employee enters the full order details */}
        {isStaff && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-3 print:hidden ${T.surface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-t-brand-ink">
                <Shield className="h-4 w-4 text-t-brand-accent" />
                <span>إجراءات الموظف داخل الطلب</span>
              </div>
              <button
                type="button"
                onClick={() => openSubView('admin')}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-extrabold ${T.brandOutlineBtn}`}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                العودة للوحة الإدارة
              </button>
            </div>

            {order.status === 'verifying' && (
              <div className="flex flex-wrap gap-2 rounded-xl border border-amber-300/60 bg-amber-50 p-2.5 dark:border-amber-700/50 dark:bg-amber-950/35">
                <button
                  type="button"
                  onClick={() => confirmOrderPayment(order.id, true, 'اعتماد من تفاصيل الطلب')}
                  className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  تأكيد الحوالة وإصدار الإيصال ✓
                </button>
                <button
                  type="button"
                  onClick={() => confirmOrderPayment(order.id, false, 'يرجى مراجعة بيانات الحوالة')}
                  className="rounded-xl border border-red-400 bg-t-card px-3 py-2 text-xs font-bold text-red-600 dark:text-red-400"
                >
                  رفض الحوالة
                </button>
              </div>
            )}

            {meta.nextStatuses.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {meta.nextStatuses.map((next) => (
                  <button
                    key={next}
                    type="button"
                    onClick={() =>
                      advanceOrderStatus({
                        orderId: order.id,
                        to: next,
                        trackingNo: staffTrackingNo.trim() || undefined,
                        courierName: staffCourierName.trim() || undefined,
                        note: `تحديث الحالة إلى ${ORDER_STATUS_META[next].labelAr}`,
                      })
                    }
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                      next === 'cancelled'
                        ? 'border border-red-300 text-red-600 dark:border-red-700/60 dark:text-red-400'
                        : T.brandBtn
                    }`}
                  >
                    نقل إلى: {ORDER_STATUS_META[next].labelAr}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <input
                  type="text"
                  value={staffTrackingNo}
                  onChange={(e) => setStaffTrackingNo(e.target.value)}
                  placeholder="رقم التتبع"
                  className={`w-full rounded-xl py-2 pl-9 pr-3 text-xs ${T.input}`}
                />
                <button
                  type="button"
                  onClick={() => setTrackingScannerOpen(true)}
                  title="مسح باركود البوليصة بالكاميرا"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-t-brand-accent hover:bg-t-surface"
                >
                  <QrCode className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                value={staffCourierName}
                onChange={(e) => setStaffCourierName(e.target.value)}
                placeholder="اسم المندوب / شركة النقل"
                className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
              <button
                type="button"
                onClick={() =>
                  advanceOrderStatus({
                    orderId: order.id,
                    to: order.status,
                    trackingNo: staffTrackingNo.trim(),
                    courierName: staffCourierName.trim(),
                    note: 'تحديث بيانات التتبع والشحن',
                  })
                }
                className={`rounded-xl px-3 py-2 text-xs font-extrabold ${T.brandOutlineBtn}`}
              >
                حفظ التتبع والمندوب
              </button>
            </div>

            {/* Staff Transport Fee Agreement Editor */}
            <div className="rounded-xl border border-t-border bg-t-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-t-ink">
                  اتفاق أجور النقل للمحافظات / السائق
                </span>
                <button
                  type="button"
                  onClick={() => setTransportOpen((v) => !v)}
                  className="text-[11px] font-extrabold text-t-brand-accent hover:underline"
                >
                  {transportOpen ? 'إخفاء' : 'تعديل الاتفاق والرسوم'}
                </button>
              </div>
              {transportOpen && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={editGovernorate}
                      onChange={(e) => setEditGovernorate(e.target.value)}
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    >
                      {YEMEN_GOVERNORATES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={editTransportCompany}
                      onChange={(e) => setEditTransportCompany(e.target.value)}
                      placeholder="مكتب النقل المعتمد"
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={agreedFeeInput}
                      onChange={(e) => setAgreedFeeInput(e.target.value)}
                      placeholder={`أجور النقل المتفق عليها (${order.currency})`}
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                    <select
                      value={feeCollectionMode}
                      onChange={(e) =>
                        setFeeCollectionMode(e.target.value as TransportFeeCollection)
                      }
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    >
                      <option value="undecided">بانتظار الاتفاق النهائي</option>
                      <option value="pay_office_cod">يدفعها العميل للمكتب عند الاستلام</option>
                      <option value="add_to_order">إضافة الرسوم على متبقي الطلب</option>
                    </select>
                  </div>
                  {shippingMethod === 'customer_driver' && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        value={editDriverName}
                        onChange={(e) => setEditDriverName(e.target.value)}
                        placeholder="اسم السائق"
                        className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={editDriverPhone}
                        onChange={(e) => setEditDriverPhone(e.target.value)}
                        placeholder="رقم السائق"
                        className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                      />
                      <input
                        type="text"
                        value={editRouteNote}
                        onChange={(e) => setEditRouteNote(e.target.value)}
                        placeholder="ملاحظة التسليم للسائق"
                        className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateOrderTransportAgreement({
                        orderId: order.id,
                        agreedTransportFeeLocal: Math.max(0, Number(agreedFeeInput) || 0),
                        transportFeeCollection: feeCollectionMode,
                        governorate: editGovernorate,
                        transportCompany: editTransportCompany,
                        driverName: editDriverName,
                        driverPhone: editDriverPhone,
                        routeNote: editRouteNote,
                      })
                    }
                    className={`w-full rounded-xl py-2 text-xs font-extrabold ${T.brandBtn}`}
                  >
                    حفظ اتفاق النقل والرسوم وتحديث الفاتورة ✓
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Header Card */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2 ${T.card}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-base font-black text-t-ink">{order.orderNo}</span>
              {order.paymentPlan === 'half_deferred' && (
                <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  آجل 50%
                </span>
              )}
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${meta.badgeClass}`}>
              {meta.labelAr}
            </span>
          </div>
          <div className="text-xs text-t-muted">
            تاريخ الطلب: {formatDateAr(order.createdAt)} · المدة المتوقعة:{' '}
            {order.deliveryMinDays}–{order.deliveryMaxDays} يوماً
          </div>
          {order.trackingNo && (
            <div className={`rounded-xl px-3 py-2 text-xs font-bold ${T.surfaceMuted}`}>
              رقم التتبع: {order.trackingNo}
              {order.courierName ? ` · ${order.courierName}` : ''}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs leading-relaxed text-t-muted">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                📍 {order.address.city}، {order.address.district}، {order.address.line} —{' '}
                {order.address.receiverName} ({order.address.phone})
              </span>
              {canEditAddress && (
                <button
                  type="button"
                  onClick={() => setAddressEditOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-t-subtle bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-brand-ink hover:bg-t-surface-muted print:hidden"
                >
                  <Edit3 className="h-3 w-3" />
                  تعديل العنوان
                </button>
              )}
            </div>
            {order.items.length > 0 && (
              <button
                type="button"
                onClick={() => reorderToCart(order)}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-extrabold ${T.brandOutlineBtn}`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                إعادة الطلب للسلة
              </button>
            )}
          </div>
        </div>

        {/* Smart Out-of-Stock Replacement («البديل الذكي») */}
        {order.replacementStatus && order.replacementStatus !== 'none' && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-3 border-2 border-amber-300/70 dark:border-amber-700/60 ${T.cardBrand}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-black text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>البديل الذكي — قطعة منتهية من المخزون</span>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                  order.replacementStatus === 'approved'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : order.replacementStatus === 'customer_submitted'
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : order.replacementStatus === 'rejected'
                    ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {order.replacementStatus === 'approved'
                  ? 'تم اعتماد البديل ✓'
                  : order.replacementStatus === 'customer_submitted'
                  ? 'بانتظار اعتماد الإدارة'
                  : order.replacementStatus === 'rejected'
                  ? 'يرجى اختيار بديل آخر'
                  : 'بانتظار إرسال البديل منك'}
              </span>
            </div>

            {order.replacementOutOfStockNote && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {order.replacementOutOfStockNote}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-t-surface px-3 py-2 text-[11px]">
              <span className="text-t-muted">
                قيمة القطعة الأصلية:{' '}
                <strong className="text-t-ink tabular-nums">
                  {formatMoney(replacementBaseSar, 'sar')}
                </strong>{' '}
                (≈ {formatMoney(roundMoney(replacementBaseSar * lockedOrderRate, order.currency), order.currency)})
              </span>
              <span className="font-bold text-t-brand-ink tabular-nums">
                سعر صرف يوم الطلب المثبّت: ×{lockedOrderRate}
              </span>
            </div>

            {order.replacementProposal && (
              <div className="rounded-xl border border-t-subtle bg-t-surface p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-t-ink">
                    البديل المقترح: {order.replacementProposal.title}
                  </span>
                  <span className="font-black text-t-brand-accent tabular-nums">
                    {formatMoney(order.replacementProposal.priceSar, 'sar')}
                  </span>
                </div>
                <div className="text-[11px] text-t-muted">
                  {[order.replacementProposal.color, order.replacementProposal.size]
                    .filter(Boolean)
                    .join(' · ') || 'مواصفات قياسية'}{' '}
                  · الفارق:{' '}
                  <strong
                    className={
                      order.replacementProposal.diffSar > 0
                        ? 'text-amber-700 dark:text-amber-300'
                        : order.replacementProposal.diffSar < 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-t-ink'
                    }
                  >
                    {order.replacementProposal.diffSar > 0
                      ? `+${formatMoney(order.replacementProposal.diffLocal, order.currency)} يُحتسب عليك`
                      : order.replacementProposal.diffSar < 0
                      ? `-${formatMoney(Math.abs(order.replacementProposal.diffLocal), order.currency)} يُحتسب لك`
                      : 'نفس القيمة بدون أي فرق'}
                  </strong>
                </div>
                {sanitizeExternalUrl(order.replacementProposal.productUrl) && (
                  <a
                    href={sanitizeExternalUrl(order.replacementProposal.productUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-t-brand-accent hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    رابط القطعة البديلة
                  </a>
                )}
              </div>
            )}

            {(order.replacementStatus === 'requested' ||
              order.replacementStatus === 'rejected') && (
              <div className="space-y-2 border-t border-t-subtle pt-2.5">
                <div className="text-xs font-extrabold text-t-ink">
                  أرسل رابط القطعة البديلة وسعرها بالريال السعودي:
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="url"
                    dir="ltr"
                    value={repUrl}
                    onChange={(e) => setRepUrl(e.target.value)}
                    placeholder="رابط القطعة البديلة من SHEIN أو الكتالوج"
                    className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                  <input
                    type="text"
                    value={repTitle}
                    onChange={(e) => setRepTitle(e.target.value)}
                    placeholder="اسم/وصف القطعة البديلة *"
                    className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                  <input
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={repPriceSar}
                    onChange={(e) => setRepPriceSar(e.target.value)}
                    placeholder={`السعر (ر.س) — الأصلي ${replacementBaseSar.toFixed(1)}`}
                    className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={repColor}
                      onChange={(e) => setRepColor(e.target.value)}
                      placeholder="اللون"
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                    <input
                      type="text"
                      value={repSize}
                      onChange={(e) => setRepSize(e.target.value)}
                      placeholder="المقاس"
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={repNote}
                  onChange={(e) => setRepNote(e.target.value)}
                  placeholder="ملاحظة إضافية لفريق التجهيز (اختياري)"
                  className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                />
                {parsedRepPriceSar > 0 && (
                  <div
                    className={`rounded-xl px-3 py-2 text-[11px] font-bold ${
                      repDiffSar > 0
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                        : repDiffSar < 0
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-t-surface-muted text-t-brand-ink'
                    }`}
                  >
                    {repDiffSar > 0
                      ? `فارق السعر: زيادة ${formatMoney(repDiffSar, 'sar')} (${formatMoney(repDiffLocal, order.currency)}) تُضاف بسعر صرف يوم الطلب.`
                      : repDiffSar < 0
                      ? `فارق السعر: وفر ${formatMoney(Math.abs(repDiffSar), 'sar')} (${formatMoney(Math.abs(repDiffLocal), order.currency)}) يُخصم من المتبقي أو يُودع بمحفظتك.`
                      : 'نفس قيمة القطعة الأصلية — لا يوجد أي فارق مالي ✓'}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    submitCustomerReplacement({
                      orderId: order.id,
                      productUrl: repUrl,
                      title: repTitle,
                      priceSar: parsedRepPriceSar || replacementBaseSar,
                      color: repColor,
                      size: repSize,
                      note: repNote,
                    });
                    setRepUrl('');
                    setRepTitle('');
                    setRepPriceSar('');
                    setRepColor('');
                    setRepSize('');
                    setRepNote('');
                  }}
                  className={`w-full rounded-xl py-2.5 text-xs font-extrabold ${T.brandBtn}`}
                >
                  إرسال البديل المقترح للمراجعة واعتماد الفرق ✓
                </button>
              </div>
            )}
          </div>
        )}

        {/* Shipping Mode & Governorate / Customer Driver Card */}
        {shippingDetails && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.cardBrand}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-black text-t-ink">
                {shippingMethod === 'governorate_office' ? (
                  <Building2 className="h-4 w-4 text-t-brand-accent" />
                ) : shippingMethod === 'customer_driver' ? (
                  <UserCheck className="h-4 w-4 text-t-brand-accent" />
                ) : (
                  <Truck className="h-4 w-4 text-t-brand-accent" />
                )}
                <span>
                  {shippingMethod === 'governorate_office'
                    ? 'تفاصيل الشحن للمحافظات (مكتب نقل)'
                    : shippingMethod === 'customer_driver'
                    ? 'تفاصيل التوصيل عبر سائق العميل'
                    : 'طريقة الاستلام: توصيل منزلي محلي'}
                </span>
              </div>
            </div>

            {shippingMethod === 'governorate_office' && (
              <div className={`rounded-xl p-3 text-xs space-y-1.5 ${T.surface}`}>
                <div>
                  المحافظة المستلمة:{' '}
                  <strong className="text-t-ink">
                    {shippingDetails.governorate || order.address.city}
                  </strong>
                </div>
                <div>
                  مكتب النقل / الشحن:{' '}
                  <strong className="text-t-ink">
                    {shippingDetails.transportCompany || 'يُحدد بالاتفاق'}
                  </strong>
                </div>
                <div className="font-bold text-t-brand-ink">
                  {shippingDetails.transportFeeCollection === 'add_to_order' &&
                  (shippingDetails.agreedTransportFeeLocal || 0) > 0
                    ? `أجور النقل المتفق عليها: ${formatMoney(
                        shippingDetails.agreedTransportFeeLocal || 0,
                        order.currency,
                      )} (مضافة على الفاتورة)`
                    : shippingDetails.transportFeeCollection === 'pay_office_cod' &&
                      (shippingDetails.agreedTransportFeeLocal || 0) > 0
                    ? `أجور النقل المتفق عليها: ${formatMoney(
                        shippingDetails.agreedTransportFeeLocal || 0,
                        order.currency,
                      )} (تُدفع لمكتب النقل عند الاستلام)`
                    : 'أجور النقل بالاتفاق لاحقاً بين يمن سيلو والعميل ومكتب الشحن'}
                </div>
              </div>
            )}

            {shippingMethod === 'customer_driver' && (
              <div className={`rounded-xl p-3 text-xs space-y-2 ${T.surface}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    اسم السائق:{' '}
                    <strong className="text-t-ink">
                      {shippingDetails.driverName || 'غير محدد'}
                    </strong>
                    {shippingDetails.driverPhone && (
                      <span className="mr-2 font-mono text-t-brand-ink" dir="ltr">
                        ({shippingDetails.driverPhone})
                      </span>
                    )}
                  </div>
                </div>
                {shippingDetails.routeNote && (
                  <div className="text-t-muted">
                    ملاحظة خط السير: {shippingDetails.routeNote}
                  </div>
                )}
                {cleanDriverPhone && (
                  <div className="flex flex-wrap gap-2 print:hidden">
                    <a
                      href={`tel:${cleanDriverPhone}`}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
                    >
                      <Phone className="h-3.5 w-3.5" />
                      اتصال بالسائق
                    </a>
                    <a
                      href={`https://wa.me/${
                        cleanDriverPhone.startsWith('967')
                          ? cleanDriverPhone
                          : `967${cleanDriverPhone.replace(/^0+/, '')}`
                      }`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.whatsappBtn}`}
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      واتساب السائق
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 7-Stage International & Domestic Shipping Milestones + Tracking Link/Image */}
        {order.status !== 'cancelled' && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.cardBrand}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-black text-t-ink">
                <Truck className="h-4 w-4 text-t-brand-accent" />
                <span>مسار الشحن الموحّد (الصين ← الإمارات ← السعودية ← اليمن)</span>
              </div>
              <span className="rounded-full bg-t-surface-muted px-2.5 py-0.5 text-[10px] font-extrabold text-t-brand-ink">
                {SHIPPING_MILESTONE_META[currentMilestone].labelAr}
              </span>
            </div>

            <div className="no-scrollbar flex items-stretch gap-1.5 overflow-x-auto pb-1">
              {SHIPPING_MILESTONES.map((st, idx) => {
                const done = idx < currentMilestoneIdx;
                const active = idx === currentMilestoneIdx;
                return (
                  <div
                    key={st.key}
                    className={`min-w-[84px] flex-1 rounded-xl border p-2 text-center transition ${
                      active
                        ? 'border-t-brand bg-t-surface-muted ring-1 ring-t-brand/30'
                        : done
                        ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/50 dark:bg-emerald-950/30'
                        : 'border-t-subtle bg-t-surface opacity-65'
                    }`}
                  >
                    <div
                      className={`mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-black ${
                        active
                          ? 'bg-t-brand text-white'
                          : done
                          ? 'bg-emerald-600 text-white'
                          : 'bg-t-card text-t-muted border border-t-subtle'
                      }`}
                    >
                      {done ? '✓' : idx + 1}
                    </div>
                    <div className="mt-1 text-[10px] font-extrabold leading-tight text-t-ink">
                      {st.shortAr}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="rounded-xl bg-t-surface px-3 py-2 text-[11px] font-semibold text-t-ink-soft">
              {SHIPPING_MILESTONE_META[currentMilestone].descAr}
            </p>

            {(sanitizeExternalUrl(order.trackingUrl) || sanitizeImageUrl(order.trackingImageUrl)) && (
              <div className="space-y-2 border-t border-t-subtle pt-2">
                {sanitizeExternalUrl(order.trackingUrl) && (
                  <a
                    href={sanitizeExternalUrl(order.trackingUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold ${T.brandOutlineBtn}`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    فتح رابط تتبع الشحنة المباشر
                  </a>
                )}
                {sanitizeImageUrl(order.trackingImageUrl) && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-t-muted">
                      <span>لقطة / مستند التتبع المرفق</span>
                      <button
                        type="button"
                        onClick={() => setTrackingImgZoom(true)}
                        className="inline-flex items-center gap-1 text-t-brand-accent hover:underline"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                        تكبير الصورة
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTrackingImgZoom(true)}
                      className="block w-full overflow-hidden rounded-xl border border-t-subtle"
                    >
                      <img
                        src={sanitizeImageUrl(order.trackingImageUrl)}
                        alt="صورة تتبع الشحنة"
                        className="h-36 w-full object-cover"
                      />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Live International + Domestic Shipment Tracking Interactive Map */}
        <ShipmentTrackingMap order={order} settings={settings} />

        {/* Live Out-for-Delivery / Electronic Delivery Proof Waybill */}
        {(order.deliveryWaybill ||
          order.status === 'outForDelivery' ||
          order.status === 'delivered') && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 shadow-xs space-y-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-black text-emerald-800 dark:text-emerald-300">
                {order.status === 'delivered' ? (
                  <ShieldCheck className="h-4 w-4" />
                ) : (
                  <Truck className="h-4 w-4" />
                )}
                <span>
                  {order.status === 'delivered'
                    ? 'تم التسليم والتوثيق الإلكتروني ✅'
                    : 'مندوب التوصيل في طريقه إليك الآن 🚚'}
                </span>
              </div>
              {order.deliveryWaybill && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!order.deliveryWaybill) return;
                    await downloadDeliveryWaybillPdf(order, order.deliveryWaybill, settings);
                    showToast('تم تنزيل بوليصة التوصيل والتوثيق PDF ✓', 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-800"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  بوليصة التوصيل PDF
                </button>
              )}
            </div>

            {order.deliveryWaybill && (
              <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-t-card p-3 text-xs text-t-ink sm:grid-cols-2">
                <div>رقم البوليصة: {order.deliveryWaybill.waybillNo}</div>
                <div>المندوب: {order.deliveryWaybill.courierName}</div>
                <div>وقت الانطلاق: {formatDateAr(order.deliveryWaybill.dispatchedAt)}</div>
                {order.deliveryWaybill.deliveredAt ? (
                  <div className="font-bold text-emerald-700 dark:text-emerald-400">
                    تم الاستلام: {formatDateAr(order.deliveryWaybill.deliveredAt)}
                  </div>
                ) : (
                  <div className="font-bold text-amber-700 dark:text-amber-300">
                    {order.deliveryWaybill.codCollectLocal > 0
                      ? `المتبقي عند الاستلام: ${formatMoney(order.deliveryWaybill.codCollectLocal, order.currency)}`
                      : 'طلب مدفوع بالكامل'}
                  </div>
                )}
              </div>
            )}

            {(order.deliveryWaybill?.deliveredProofUrl || order.proofImageUrl) && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                  صورة توثيق تسليم الطلب للمستلم (
                  {order.deliveryWaybill?.recipientSignedName || order.address.receiverName}
                  ):
                </div>
                <img
                  src={order.deliveryWaybill?.deliveredProofUrl || order.proofImageUrl}
                  alt="صورة توثيق تسليم الطلب"
                  className="h-44 w-full rounded-xl border border-emerald-200 object-cover dark:border-emerald-900/60"
                />
              </div>
            )}

            <div className="space-y-1.5 rounded-xl bg-t-card p-2.5">
              <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
                القطع الموثَّقة في التسليم ({order.items.length} أصناف):
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {order.items.map((it, idx) => (
                  <div
                    key={`${it.goodsId}-${idx}`}
                    className="flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/40 p-1.5 text-[11px] dark:border-emerald-900/40 dark:bg-t-surface"
                  >
                    <img
                      src={sheinProxyImageUrl(it.imageUrl)}
                      alt={it.title}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-md border border-emerald-100 object-cover dark:border-t-border"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-t-ink">{it.title}</div>
                      <div className="text-[10px] text-t-muted">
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

            {/* Electronic Delivery Signature Pad or Signed Proof */}
            {(order.deliverySigned ||
              order.deliverySignatureUrl ||
              order.deliveryWaybill?.deliverySignatureUrl) ? (
              <div className="rounded-xl border border-emerald-200 bg-t-card p-3 space-y-2 dark:border-emerald-800/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black text-emerald-700 dark:text-emerald-300">
                    <PenTool className="h-3.5 w-3.5" />
                    توقيع العميل الإلكتروني باستلام الشحنة ✓
                  </span>
                  {(order.deliveryPin || order.deliveryWaybill?.deliveryPin) && (
                    <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      PIN: {order.deliveryPin || order.deliveryWaybill?.deliveryPin}
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-bold text-t-ink-soft">
                  المستلم الموقّع:{' '}
                  {order.deliveryWaybill?.recipientSignedName || order.address.receiverName}
                </div>
                {(order.deliverySignatureUrl || order.deliveryWaybill?.deliverySignatureUrl) && (
                  <img
                    src={order.deliverySignatureUrl || order.deliveryWaybill?.deliverySignatureUrl}
                    alt="التوقيع الإلكتروني للاستلام"
                    className="h-28 w-full rounded-xl border border-emerald-200 bg-white object-contain p-1.5 dark:border-emerald-800/50"
                  />
                )}
              </div>
            ) : (
              (order.status === 'outForDelivery' ||
                order.shippingStage === 'out_for_delivery' ||
                order.shippingStage === 'yemen_arrival') && (
                <div className="rounded-xl border border-emerald-300 bg-t-card p-3.5 space-y-2.5 print:hidden dark:border-emerald-700/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800 dark:text-emerald-300">
                      <PenTool className="h-4 w-4" />
                      <span>التوقيع الإلكتروني لتأكيد استلام الطلب</span>
                    </div>
                    <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      توثيق التسليم
                    </span>
                  </div>

                  <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-2.5 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-800/40 dark:bg-emerald-950/25 dark:text-emerald-200">
                    <div className="font-extrabold">متى وكيف نستخدم التوقيع الإلكتروني؟</div>
                    <div>
                      يُفعَّل التوقيع عند وصول الشحنة لمقر الشركة بتعز أو خروجها مع المندوب. افحص الطرد أولاً، ثم وقّع بالإصبع واختر «تأكيد التوقيع ✓» لحفظ مستند الاستلام بالاسم والتاريخ، أو «مسح» لإعادة الرسم.
                    </div>
                  </div>

                  <canvas
                    ref={sigCanvasRef}
                    width={520}
                    height={160}
                    onPointerDown={handleSigPointerDown}
                    onPointerMove={handleSigPointerMove}
                    onPointerUp={handleSigPointerUp}
                    onPointerLeave={handleSigPointerUp}
                    className="h-36 w-full cursor-crosshair touch-none rounded-xl border border-dashed border-emerald-500 bg-white"
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={sigSignerName}
                      onChange={(e) => setSigSignerName(e.target.value)}
                      placeholder="اسم المستلم الموقّع"
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={6}
                      value={sigPin}
                      onChange={(e) => setSigPin(e.target.value)}
                      placeholder="رمز الاستلام (PIN) اختياري"
                      className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                    />
                  </div>
                  <input
                    type="text"
                    value={sigNote}
                    onChange={(e) => setSigNote(e.target.value)}
                    placeholder="ملاحظة الاستلام (اختياري)"
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleSubmitSignature}
                      className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      تأكيد التوقيع ✓
                    </button>
                    <button
                      type="button"
                      onClick={clearSignaturePad}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-t-border bg-t-surface py-2.5 text-xs font-extrabold text-t-ink-soft hover:bg-t-surface-muted"
                    >
                      <Eraser className="h-4 w-4" />
                      مسح
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {/* Inter-Governorates Shipping Waybill Card */}
        {order.shippingWaybill && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-2.5 ${T.cardBrand}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-black text-t-brand-ink">
                <FileText className="h-4 w-4" />
                <span>بوليصة شحن المحافظات ({order.shippingWaybill.waybillNo})</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!order.shippingWaybill) return;
                  await downloadShippingWaybillPdf(order, order.shippingWaybill, settings);
                  showToast('تم تنزيل بوليصة الشحن PDF (بدون بيانات الحوالة) ✓', 'success');
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.brandBtn}`}
              >
                <FileDown className="h-3.5 w-3.5" />
                تنزيل بوليصة الشحن PDF
              </button>
            </div>
            <div className={`grid grid-cols-1 gap-1.5 rounded-xl p-3 text-xs sm:grid-cols-2 ${T.surface}`}>
              <div>المُرسِل: {order.shippingWaybill.senderName}</div>
              <div dir="ltr" className="text-right">
                رقم الشركة: {order.shippingWaybill.senderPhone}
              </div>
              <div>المُستلِم: {order.shippingWaybill.receiverName}</div>
              <div className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-t-brand-accent" />
                {order.shippingWaybill.governorate} · {order.shippingWaybill.transportCompany}
              </div>
            </div>
            {order.shippingWaybill.voucherImageUrl && (
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-t-muted">
                  صورة سند الشحن المرفق (خالية من أي بيانات حوالة بنكية):
                </div>
                <img
                  src={order.shippingWaybill.voucherImageUrl}
                  alt="صورة سند الشحن"
                  className="h-40 w-full rounded-xl border border-t-border object-cover"
                />
              </div>
            )}
          </div>
        )}

        {/* Payment Balance & Receipts Ledger */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.cardBrand}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Receipt className="h-4 w-4 text-t-brand-accent" />
              <h3 className="text-sm font-extrabold text-t-ink">الرصيد والإيصالات</h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 print:hidden">
              <button
                type="button"
                onClick={() => openSubView('statement')}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                كشف الحساب
              </button>
              <button
                type="button"
                onClick={() => openSubView('receipts')}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
              >
                <Receipt className="h-3.5 w-3.5" />
                إيصال
              </button>
              {order.remainingLocal > 0 && order.status !== 'unpaid' && (
                <button
                  type="button"
                  onClick={openReceiptUploadModal}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold ${T.brandBtn}`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  رفع إيصال سداد
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-t-surface p-3 text-center">
            <div>
              <div className="text-[10px] text-t-muted">إجمالي الطلب</div>
              <div className="mt-0.5 text-xs font-black text-t-ink tabular-nums">
                {formatMoney(order.totalLocal, order.currency)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-t-muted">المدفوع المؤكد</div>
              <div className="mt-0.5 text-xs font-black text-emerald-700 tabular-nums dark:text-emerald-400">
                {formatMoney(order.paidTotalLocal, order.currency)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-t-muted">المتبقي عليك</div>
              <div
                className={`mt-0.5 text-xs font-black tabular-nums ${
                  order.remainingLocal > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {order.remainingLocal === 0
                  ? 'مسدد بالكامل ✓'
                  : formatMoney(order.remainingLocal, order.currency)}
              </div>
            </div>
          </div>

          {order.receipts.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-t-brand-ink">
                سجل الإيصالات ({order.receipts.length})
              </div>
              {order.receipts.map((rcp) => (
                <div
                  key={rcp.id}
                  className="rounded-xl border border-t-subtle bg-t-surface p-3 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-t-ink tabular-nums">
                      {rcp.receiptNo} · {formatMoney(rcp.amountLocal, order.currency)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        rcp.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : rcp.status === 'rejected'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {rcp.status === 'approved'
                        ? 'معتمد ✓'
                        : rcp.status === 'rejected'
                        ? 'مرفوض'
                        : 'بانتظار المطابقة'}
                    </span>
                  </div>
                  <div className="text-[11px] text-t-muted">
                    {formatDateAr(rcp.createdAt)} · رقم العملية: {rcp.refNo}
                  </div>
                  {rcp.note && (
                    <div className="text-[11px] text-t-ink-soft">ملاحظة: {rcp.note}</div>
                  )}
                  {rcp.rejectReason && (
                    <div className="text-[11px] font-bold text-red-600 dark:text-red-400">
                      سبب الرفض: {rcp.rejectReason}
                    </div>
                  )}
                  {rcp.status === 'approved' && (
                    <div className="text-[11px] font-bold text-t-brand-ink">
                      {rcp.remainingAfterLocal === 0
                        ? 'تم سداد كامل المبلغ المستحق ✓'
                        : `المتبقي بعد هذا الإيصال: ${formatMoney(rcp.remainingAfterLocal, order.currency)}`}
                    </div>
                  )}
                  {rcp.proofUrl && (
                    <img
                      src={rcp.proofUrl}
                      alt={rcp.receiptNo}
                      className="mt-1 h-28 w-full rounded-lg border border-t-subtle object-cover"
                    />
                  )}
                  <div className="flex items-center justify-between border-t border-t-subtle pt-2">
                    <span className="text-[11px] font-semibold text-t-muted">
                      إيصال مطبوع بهوية يمن سيلو
                    </span>
                    <ReceiptPdfActions order={order} receipt={rcp} compact />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Post-Delivery Customer Review & Mandatory Delivery Receipt Photo */}
        {order.status === 'delivered' && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-3 print:hidden ${T.cardBrand}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                <h3 className="text-sm font-black text-t-ink">
                  تقييم الطلب وإرفاق صورة الاستلام
                </h3>
              </div>
              {existingReview && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                    existingReview.status === 'approved'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : existingReview.status === 'rejected'
                      ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {existingReview.status === 'approved'
                    ? 'منشور في آراء عملاء يمن ✓'
                    : existingReview.status === 'rejected'
                    ? 'مرفوض من المراجعة'
                    : 'بانتظار مراجعة الإدارة'}
                </span>
              )}
            </div>

            {existingReview ? (
              <div className={`rounded-xl p-3.5 space-y-2 text-xs ${T.surface}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-4 w-4 ${
                          n <= existingReview.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-t-subtle-strong'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-bold text-t-muted">
                    {existingReview.governorate} · {formatDateAr(existingReview.createdAt)}
                  </span>
                </div>
                {existingReview.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {existingReview.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-lg bg-t-surface-muted px-2 py-0.5 text-[10px] font-bold text-t-brand-ink"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                <p className="leading-relaxed text-t-ink-soft">«{existingReview.comment}»</p>
                {existingReview.deliveryPhotoUrl && (
                  <img
                    src={existingReview.deliveryPhotoUrl}
                    alt="صورة استلام الطلب"
                    className="h-36 w-full rounded-xl border border-t-subtle object-cover"
                  />
                )}
                {existingReview.adminReply && (
                  <div className="rounded-lg border border-t-border bg-t-card p-2 text-[11px]">
                    <strong className="text-t-brand-ink">رد إدارة يمن سيلو: </strong>
                    <span className="text-t-ink-soft">{existingReview.adminReply}</span>
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleReviewSubmit} className="space-y-3">
                <p className="text-[11px] leading-relaxed text-t-muted">
                  شاركنا تجربتك عن خدمة يمن سيلو بعد استلام الطلب. تُراجع الإدارة التعليقات وصورة الاستلام قبل اعتماد نشرها في الصفحة الرئيسية لحماية العملاء من أي إساءة.
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-t-surface p-2.5">
                  <span className="text-xs font-bold text-t-ink">تقييمك العام:</span>
                  <div className="flex items-center gap-1">
                    {([1, 2, 3, 4, 5] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setReviewRating(n)}
                        className="rounded-lg p-1 transition hover:scale-110"
                        aria-label={`تقييم ${n} نجوم`}
                      >
                        <Star
                          className={`h-6 w-6 ${
                            n <= reviewRating
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-t-subtle-strong'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-t-ink">
                    المحافظة
                  </label>
                  <select
                    value={reviewGovernorate}
                    onChange={(e) => setReviewGovernorate(e.target.value)}
                    className={`w-full rounded-xl px-3 py-2 text-xs font-bold ${T.input}`}
                  >
                    {YEMEN_GOVERNORATES.map((gov) => (
                      <option key={gov} value={gov}>
                        {gov}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-bold text-t-ink">
                    أبرز ما أعجبك (اختياري):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {REVIEW_QUICK_TAGS.map((tag) => {
                      const active = reviewTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setReviewTags((prev) =>
                              prev.includes(tag)
                                ? prev.filter((x) => x !== tag)
                                : [...prev, tag],
                            )
                          }
                          className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                            active ? T.pillActive : T.pillIdle
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-t-ink">
                    تعليقك عن تجربة الطلب والتوصيل *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="اكتب رأيك بكل شفافية ليراه عملاء اليمن بعد اعتماد الإدارة..."
                    className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-t-ink">
                      صورة استلام الطلب (إلزامية لتوثيق الرأي) *
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewPhotoUrl(buildSampleDeliveryPhotoDataUrl(order.orderNo))
                      }
                      className="text-[11px] font-extrabold text-t-brand-accent hover:underline"
                    >
                      إرفاق صورة تجربة (للمحاكي)
                    </button>
                  </div>

                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-t-brand bg-t-surface px-4 py-3 text-xs font-bold text-t-brand-ink hover:bg-t-surface-muted">
                    <Camera className="h-4 w-4" />
                    <span>
                      {reviewPhotoUrl
                        ? 'تم إرفاق صورة الاستلام ✓ (اضغط للتغيير)'
                        : 'التقاط أو رفع صورة الشحنة عند الاستلام *'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleReviewPhotoFile}
                      className="hidden"
                    />
                  </label>

                  {reviewPhotoUrl && (
                    <img
                      src={reviewPhotoUrl}
                      alt="معاينة صورة الاستلام"
                      className="h-36 w-full rounded-xl border border-t-border object-cover"
                    />
                  )}
                </div>

                <button
                  type="submit"
                  className={`w-full rounded-xl py-3 text-xs font-extrabold shadow-xs ${T.brandBtn}`}
                >
                  إرسال التقييم وصورة الاستلام للمراجعة والاعتماد ✓
                </button>
              </form>
            )}
          </div>
        )}

        {/* Refunds Section */}
        {order.refunds && order.refunds.length > 0 && (
          <div className={`rounded-2xl p-4 shadow-xs space-y-4 ${T.cardBrand}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <RotateCcw className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-t-ink">
                    إرجاع / استرداد مبلغ المنتج ({order.refunds.length})
                  </h3>
                  <p className="text-[11px] text-t-muted">
                    متابعة حالة الاسترداد وتفاصيل القطع المسترجعة وسند الصرف
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {order.refunds.map((rf) => {
                const rfStatus = REFUND_STATUS_META[rf.status];
                const draft = refundBankDrafts[rf.id] ?? {
                  bank: rf.bankOrWalletName || REFUND_BANK_PRESETS[0],
                  accNo: rf.payoutAccountNumber || '',
                  holder: rf.payoutAccountHolder || order.address.receiverName,
                };
                const canEditAccount =
                  rf.settlementMethod === 'bank_transfer' &&
                  (rf.status === 'pending_account' || rf.status === 'ready_to_transfer');
                const isCompleted = rf.status === 'completed';
                const isProcessing = rf.status === 'ready_to_transfer' || isCompleted;
                const isCancelled = rf.status === 'cancelled';

                return (
                  <div
                    key={rf.id}
                    className={`rounded-2xl p-3.5 space-y-3.5 ${T.surface}`}
                  >
                    <div className="rounded-xl border border-t-subtle bg-t-card p-3.5 text-center space-y-2">
                      <div className="flex items-center justify-center gap-1.5">
                        {isCompleted ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        )}
                        <span
                          className={`text-sm font-black ${
                            isCompleted
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : isCancelled
                              ? 'text-t-muted'
                              : 'text-t-ink'
                          }`}
                        >
                          {isCompleted
                            ? 'تم استرداد المبلغ من يمن سيلو بنجاح'
                            : rfStatus.labelAr}
                        </span>
                      </div>

                      <div>
                        <div
                          className={`text-2xl font-black tabular-nums ${
                            isCompleted
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-t-brand-accent'
                          }`}
                        >
                          {formatMoney(rf.amountLocal, rf.currency)}
                        </div>
                        {rf.currency !== 'sar' && (
                          <div className="text-xs font-bold text-t-muted tabular-nums">
                            ({formatMoney(rf.amountSar, 'sar')})
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailRefundModal(rf)}
                        className="flex w-full items-center justify-between rounded-xl border border-t-subtle bg-t-bg px-3 py-2 text-xs transition hover:border-t-brand"
                      >
                        <span className="inline-flex items-center gap-1.5 font-bold text-t-ink">
                          <Wallet className="h-4 w-4 text-t-brand-accent" />
                          {rf.settlementMethod === 'deduct_remaining'
                            ? 'تسوية من المتبقي (آجل 50%)'
                            : rf.bankOrWalletName || 'تحويل لحساب العميل'}
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-extrabold text-emerald-700 tabular-nums dark:text-emerald-400">
                          <span>{formatMoney(rf.amountLocal, rf.currency)}</span>
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDetailRefundModal(rf)}
                        className="w-full rounded-xl bg-[#1B1F1D] py-2.5 text-xs font-extrabold text-white transition hover:bg-black dark:bg-t-brand"
                      >
                        عرض تفاصيل استرداد الأموال
                      </button>
                    </div>

                    {!isCancelled && (
                      <div className="rounded-xl bg-t-card p-3">
                        <div className="mb-2.5 flex items-center justify-between">
                          <span className="text-xs font-extrabold text-t-ink">
                            طلب استرداد الأموال
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rfStatus.badgeClass}`}
                          >
                            {REFUND_REASON_LABELS[rf.reason]}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          {[
                            {
                              title: 'تم قبول طلب الاسترداد',
                              date: formatDateAr(rf.createdAt),
                              done: true,
                            },
                            {
                              title:
                                rf.settlementMethod === 'deduct_remaining'
                                  ? 'خصم من رصيد الآجل'
                                  : 'معالجة الاسترداد',
                              date: isProcessing ? 'جاهز / قيد التحويل' : 'بانتظار الحساب',
                              done: isProcessing,
                            },
                            {
                              title: 'تم الاسترداد بنجاح',
                              date: rf.completedAt ? formatDateAr(rf.completedAt) : '—',
                              done: isCompleted,
                            },
                          ].map((st, idx) => (
                            <div key={idx} className="flex flex-col items-center gap-1">
                              <div
                                className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black ${
                                  st.done
                                    ? 'bg-emerald-600 text-white dark:bg-emerald-500'
                                    : 'border border-t-subtle bg-t-surface text-t-muted'
                                }`}
                              >
                                {st.done ? '✓' : idx + 1}
                              </div>
                              <div className="text-[10px] font-extrabold leading-tight text-t-ink">
                                {st.title}
                              </div>
                              <div className="text-[9px] text-t-muted">{st.date}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2 rounded-xl bg-t-card p-3">
                      <div className="text-[11px] font-extrabold text-t-brand-ink">
                        القطع المشمولة بالاسترداد ({rf.items.length}):
                      </div>
                      {rf.items.map((it, idx) => (
                        <div
                          key={`${rf.id}-${it.goodsId}-${idx}`}
                          className="flex items-start gap-2.5 border-b border-t-subtle pb-2 last:border-b-0 last:pb-0"
                        >
                          {it.imageUrl ? (
                            <img
                              src={it.imageUrl}
                              alt={it.title}
                              className="h-14 w-14 shrink-0 rounded-lg border border-t-subtle object-cover"
                            />
                          ) : (
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-t-surface text-t-brand-accent">
                              <ShoppingBag className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="line-clamp-2 text-xs font-bold leading-snug text-t-ink">
                              {it.title}
                            </div>
                            <div className="text-[10px] text-t-muted">
                              {[it.color, it.size].filter(Boolean).join(' · ') || 'قياسي'}
                            </div>
                            <div className="text-[10px] text-t-muted tabular-nums">
                              SKU / Goods: {it.goodsId}
                            </div>
                          </div>
                          <div className="shrink-0 text-left">
                            <div className="text-xs font-black text-t-brand-accent tabular-nums">
                              {formatMoney(it.lineLocal, rf.currency)}
                            </div>
                            <div className="text-[10px] font-bold text-t-muted">×{it.qty}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {rf.reasonNote && (
                      <div className="text-[11px] text-t-ink-soft">ملاحظة: {rf.reasonNote}</div>
                    )}

                    {rf.settlementMethod === 'deduct_remaining' ? (
                      <div className="rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                        تمت التسوية بخصم{' '}
                        {formatMoney(rf.deductedFromRemainingLocal || rf.amountLocal, rf.currency)}{' '}
                        مباشرة من المتبقي على الطلب الآجل ✓
                      </div>
                    ) : canEditAccount ? (
                      <div className="rounded-xl border border-amber-200 bg-t-card p-3 space-y-2 dark:border-amber-800/60">
                        <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                          {rf.status === 'pending_account'
                            ? 'أدخل رقم الحساب المراد استرداد الأموال إليه:'
                            : 'بيانات حساب الاسترداد المسجّل (يمكنك تحديثه قبل التحويل):'}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {REFUND_BANK_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setRefundBankDrafts((prev) => ({
                                  ...prev,
                                  [rf.id]: { ...draft, bank: preset },
                                }))
                              }
                              className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                                draft.bank === preset
                                  ? 'border-t-brand bg-t-surface-muted text-t-brand-ink'
                                  : 'border-t-subtle bg-t-card text-t-muted'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={draft.bank}
                            onChange={(e) =>
                              setRefundBankDrafts((prev) => ({
                                ...prev,
                                [rf.id]: { ...draft, bank: e.target.value },
                              }))
                            }
                            placeholder="البنك / المحفظة"
                            className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={draft.accNo}
                            onChange={(e) =>
                              setRefundBankDrafts((prev) => ({
                                ...prev,
                                [rf.id]: { ...draft, accNo: e.target.value },
                              }))
                            }
                            placeholder="رقم الحساب المسترد إليه"
                            className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                          />
                          <input
                            type="text"
                            value={draft.holder}
                            onChange={(e) =>
                              setRefundBankDrafts((prev) => ({
                                ...prev,
                                [rf.id]: { ...draft, holder: e.target.value },
                              }))
                            }
                            placeholder="اسم صاحب الحساب"
                            className={`rounded-xl px-3 py-2 text-xs ${T.input}`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            submitCustomerRefundPayoutAccount({
                              orderId: order.id,
                              refundId: rf.id,
                              bankOrWalletName: draft.bank,
                              payoutAccountNumber: draft.accNo,
                              payoutAccountHolder: draft.holder,
                            })
                          }
                          className={`w-full rounded-xl py-2 text-xs font-extrabold ${T.brandBtn}`}
                        >
                          حفظ حساب الاسترداد وإرساله للمحاسبة ✓
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-t-card p-2.5 text-[11px] space-y-1 text-t-ink-soft">
                        <div>
                          الحساب المسترد إليه:{' '}
                          <span className="font-extrabold">
                            {rf.bankOrWalletName} — {rf.payoutAccountNumber}
                          </span>
                        </div>
                        <div>صاحب الحساب: {rf.payoutAccountHolder}</div>
                        {rf.transferRefNo && (
                          <div className="font-bold text-emerald-700 dark:text-emerald-300">
                            رقم مرجع حوالة الاسترداد: {rf.transferRefNo}
                          </div>
                        )}
                      </div>
                    )}

                    {rf.transferProofUrl && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          صورة إشعار حوالة الاسترداد:
                        </div>
                        <img
                          src={rf.transferProofUrl}
                          alt={rf.refundRefNo}
                          className="h-32 w-full rounded-xl border border-t-subtle object-cover"
                        />
                      </div>
                    )}

                    <div className="rounded-xl bg-t-card p-2.5 text-[11px] space-y-1 text-t-muted">
                      <div className="flex justify-between gap-2">
                        <span>وقت التقديم:</span>
                        <span className="font-bold text-t-ink">
                          {formatDateAr(rf.createdAt)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>رقم تعريف الإرجاع:</span>
                        <span className="font-bold tabular-nums text-t-ink">
                          {rf.refundRefNo}
                        </span>
                      </div>
                      <div className="pt-1 text-center">
                        <button
                          type="button"
                          onClick={() => openSupportForOrder(order.id)}
                          className="font-bold text-t-brand-accent hover:underline"
                        >
                          هل لديك أسئلة؟ التواصل مع خدمة العملاء بخصوص هذا الاسترداد
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-t-subtle pt-2 print:hidden">
                      <button
                        type="button"
                        disabled={refundPdfBusyId === rf.id}
                        onClick={async () => {
                          setRefundPdfBusyId(rf.id);
                          try {
                            await downloadRefundPdf(order, rf, settings);
                            showToast(`تم تنزيل سند الاسترداد ${rf.refundRefNo} PDF ✓`, 'success');
                          } catch {
                            showToast('تعذر إنشاء ملف PDF', 'error');
                          } finally {
                            setRefundPdfBusyId(null);
                          }
                        }}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-extrabold disabled:opacity-60 ${T.brandBtn}`}
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        سند الاسترداد PDF
                      </button>
                      <button
                        type="button"
                        disabled={refundPdfBusyId === rf.id}
                        onClick={async () => {
                          setRefundPdfBusyId(rf.id);
                          try {
                            await shareRefundPdfToWhatsApp({
                              order,
                              refund: rf,
                              settings,
                              targetPhone: settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp,
                            });
                            showToast('تم تجهيز سند الاسترداد ومشاركته عبر واتساب ✓', 'success');
                          } catch {
                            showToast('تعذر مشاركة سند الاسترداد', 'error');
                          } finally {
                            setRefundPdfBusyId(null);
                          }
                        }}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-extrabold disabled:opacity-60 ${T.whatsappBtn}`}
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        مشاركة واتساب
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Refund Amount Detail Modal */}
        {detailRefundModal && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
            onClick={() => setDetailRefundModal(null)}
          >
            <div
              className={`w-full max-w-md rounded-t-3xl p-5 shadow-2xl space-y-4 sm:rounded-2xl ${T.card}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="w-6" />
                <h3 className="text-sm font-black text-t-ink">
                  تفاصيل مبلغ الاسترداد
                </h3>
                <button
                  type="button"
                  onClick={() => setDetailRefundModal(null)}
                  className="rounded-lg p-1 text-t-muted hover:bg-t-surface-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="text-center space-y-1">
                <div className="text-2xl font-black text-emerald-600 tabular-nums dark:text-emerald-400">
                  {formatMoney(detailRefundModal.amountLocal, detailRefundModal.currency)}
                </div>
                <div className="text-xs font-bold text-t-muted">
                  {REFUND_STATUS_META[detailRefundModal.status].labelAr} ·{' '}
                  {detailRefundModal.refundRefNo}
                </div>
              </div>

              <div className="rounded-2xl border border-t-subtle bg-t-bg p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-t-muted">جهة الاسترداد:</span>
                  <span className="font-extrabold text-t-ink">
                    {detailRefundModal.settlementMethod === 'deduct_remaining'
                      ? 'خصم من رصيد الطلب الآجل'
                      : `${detailRefundModal.bankOrWalletName || 'حساب العميل'} ${
                          detailRefundModal.payoutAccountNumber
                            ? `(${detailRefundModal.payoutAccountNumber})`
                            : ''
                        }`}
                  </span>
                </div>
                <div className="border-t border-t-subtle pt-2.5 space-y-1.5">
                  {detailRefundModal.items.map((it, idx) => (
                    <div key={`${it.goodsId}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate text-t-ink-soft">
                        {it.title} (×{it.qty})
                      </span>
                      <span className="shrink-0 font-bold tabular-nums text-t-ink">
                        {formatMoney(it.lineLocal, detailRefundModal.currency)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-t-subtle pt-2.5 font-black">
                  <span className="text-t-ink">إجمالي مبلغ الاسترداد:</span>
                  <span className="text-emerald-600 tabular-nums dark:text-emerald-400">
                    {formatMoney(detailRefundModal.amountLocal, detailRefundModal.currency)}
                  </span>
                </div>
                {detailRefundModal.currency !== 'sar' && (
                  <div className="flex items-center justify-between text-[11px] text-t-muted">
                    <span>القيمة بالريال السعودي:</span>
                    <span className="font-bold tabular-nums">
                      {formatMoney(detailRefundModal.amountSar, 'sar')}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-center text-[11px] text-t-muted">
                يرجى الانتباه إلى حالة استرداد المبلغ ومتابعة الإشعارات أو تحميل سند PDF عند الاكتمال.
              </p>
            </div>
          </div>
        )}

        {/* Documented Stages Timeline + Item Photo Gallery & Technical Prices */}
        <OrderTimelineGallery order={order} />

        {/* Items */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-3 ${T.card}`}>
          <h3 className="text-sm font-extrabold text-t-ink">
            المنتجات ({order.items.length})
          </h3>
          {order.items.map((item, idx) => (
            <div
              key={`${item.goodsId}-${idx}`}
              className="flex items-center gap-3 border-b border-t-subtle pb-2.5 last:border-0 last:pb-0"
            >
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-t-subtle bg-t-surface">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-t-brand-accent">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-bold text-t-ink">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11px] text-t-muted">
                  {[item.color, item.size].filter(Boolean).join(' · ') || 'مواصفات قياسية'} ·
                  الكمية: {item.qty}
                </div>
                {sanitizeExternalUrl(item.productUrl) && (
                  <div className="mt-1 flex items-center gap-2 print:hidden">
                    <a
                      href={sanitizeExternalUrl(item.productUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-t-brand-accent hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      رابط SHEIN
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(sanitizeExternalUrl(item.productUrl));
                        showToast('تم نسخ رابط المنتج ✓', 'success');
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-t-muted hover:text-t-ink"
                    >
                      <Copy className="h-3 w-3" />
                      نسخ
                    </button>
                  </div>
                )}
              </div>
              <div className="text-left text-xs font-extrabold text-t-brand-accent tabular-nums">
                {(item.unitPriceSar * item.qty).toFixed(2)} ر.س
              </div>
            </div>
          ))}

          {fullCartUrl && (
            <div className={`mt-2 rounded-xl p-3 space-y-2 ${T.surface}`}>
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-t-brand-ink">
                <Link2 className="h-3.5 w-3.5" />
                <span>رابط السلة كاملة ({order.items.length} منتج)</span>
              </div>
              <div
                dir="ltr"
                className="truncate rounded-lg border border-t-subtle bg-t-card px-2.5 py-1.5 text-[11px] font-mono text-t-ink-soft print:whitespace-normal print:break-all"
              >
                {fullCartUrl}
              </div>
              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullCartUrl);
                    showToast('تم نسخ رابط السلة كاملة ✓', 'success');
                  }}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${T.brandOutlineBtn}`}
                >
                  <Copy className="h-3.5 w-3.5" />
                  نسخ رابط السلة
                </button>
                <button
                  type="button"
                  onClick={() => loadSharedCartFromUrl(fullCartUrl)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${T.brandBtn}`}
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  فتح السلة كاملة
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Payment Info */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2 ${T.card}`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-t-ink">
              بيانات الدفع الأولي
            </h3>
            {order.status === 'unpaid' && (
              <button
                type="button"
                onClick={() => openSubView('payment')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold ${T.brandBtn}`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                إتمام الدفع الآن
              </button>
            )}
          </div>
          {order.payment ? (
            <div className="space-y-1 text-xs text-t-ink-soft">
              <div>المرسل: {order.payment.senderName}</div>
              <div>رقم العملية: {order.payment.refNo}</div>
              <div>الحساب المستلم: {order.payment.accountNumber}</div>
              <div>المبلغ المحوّل: {formatMoney(order.payment.amount, order.currency)}</div>
              {order.payment.note && <div>ملاحظة: {order.payment.note}</div>}
              {order.payment.proofUrl && (
                <img
                  src={order.payment.proofUrl}
                  alt="إشعار الحوالة"
                  className="mt-2 h-40 w-full rounded-xl border border-t-subtle object-cover"
                />
              )}
            </div>
          ) : (
            <p className="text-xs text-t-muted">
              لم يتم إرسال بيانات حوالة لهذا الطلب بعد.
            </p>
          )}
        </div>

        {/* Totals */}
        <div className={`rounded-2xl p-4 shadow-xs space-y-2 text-xs text-t-ink-soft ${T.card}`}>
          <h3 className="text-sm font-extrabold text-t-ink">الملخص المالي</h3>
          <div className="flex justify-between">
            <span>قيمة السلة (المنتجات)</span>
            <span className="tabular-nums">{formatMoney(order.subtotalSar, 'sar')}</span>
          </div>
          <div className="flex justify-between">
            <span>الشحن</span>
            <span className="tabular-nums">
              {order.shippingFeeSar === 0 ? 'مجاني' : formatMoney(order.shippingFeeSar, 'sar')}
            </span>
          </div>
          <div className="flex justify-between">
            <span>رسوم الخدمة</span>
            <span className="tabular-nums">{formatMoney(order.serviceFeeSar, 'sar')}</span>
          </div>
          {order.deliveryLocal > 0 && (
            <div className="flex justify-between">
              <span>التوصيل المحلي</span>
              <span className="tabular-nums">{formatMoney(order.deliveryLocal, order.currency)}</span>
            </div>
          )}
          {shippingDetails?.transportFeeCollection === 'add_to_order' &&
            (shippingDetails.agreedTransportFeeLocal || 0) > 0 && (
              <div className="flex justify-between font-bold text-t-brand-ink">
                <span>أجور النقل للمحافظات (مضافة بالاتفاق)</span>
                <span className="tabular-nums">
                  {formatMoney(shippingDetails.agreedTransportFeeLocal || 0, order.currency)}
                </span>
              </div>
            )}
          {order.discountSar > 0 && (
            <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400">
              <span>الخصم ({order.couponCode})</span>
              <span className="tabular-nums">-{formatMoney(order.discountSar, 'sar')}</span>
            </div>
          )}
          {order.commission && order.commission.approved && (
            <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-400">
              <span>عمولة المندوب (تُسدد للمندوب بعد خصم المنتجات)</span>
              <span className="tabular-nums">
                {formatMoney(order.commission.totalLocal, order.currency)}
              </span>
            </div>
          )}
          <hr className="border-t-subtle" />
          <div className="flex justify-between text-base font-black text-t-brand-accent tabular-nums">
            <span>الإجمالي النهائي</span>
            <span>{formatMoney(order.totalLocal, order.currency)}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:hidden">
          <button
            type="button"
            onClick={() => openSupportForOrder(order.id)}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
          >
            <Headphones className="h-4 w-4" />
            اسأل الدعم
          </button>
          <a
            href={waShareHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#25D366] bg-[#25D366]/10 py-2.5 text-xs font-extrabold text-[#15803D] dark:border-[#25D366]/50 dark:bg-[#25D366]/15 dark:text-[#6EE7B7]"
          >
            <Share2 className="h-4 w-4" />
            مشاركة واتساب
          </a>
          <button
            type="button"
            disabled={pdfWaLoading}
            onClick={handleSharePdfToWhatsApp}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold disabled:opacity-60 ${T.whatsappBtn}`}
          >
            {pdfWaLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileUp className="h-4 w-4" />
            )}
            PDF إلى واتساب
          </button>
          <button
            type="button"
            disabled={summaryPdfLoading}
            onClick={handleDownloadSummaryPdf}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold disabled:opacity-60 ${T.brandBtn}`}
          >
            {summaryPdfLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileDown className="h-4 w-4" />
            )}
            تنزيل PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={`col-span-1 sm:col-span-2 flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold ${T.brandOutlineBtn}`}
          >
            <Printer className="h-4 w-4" />
            طباعة الفاتورة
          </button>
        </div>

        {/* 24-Hour Order Cancellation Rule */}
        {order.status === 'cancelled' ? (
          <div className={`rounded-2xl p-3.5 text-xs space-y-1 ${T.surfaceSubtle}`}>
            <div className="flex items-center gap-1.5 font-extrabold text-red-600 dark:text-red-400">
              <Ban className="h-4 w-4" />
              <span>الطلب ملغي</span>
            </div>
            {order.cancelReason && (
              <p className="text-t-muted">السبب: {order.cancelReason}</p>
            )}
          </div>
        ) : (order.status === 'unpaid' ||
            order.status === 'verifying' ||
            order.status === 'processing') && (
          <div className="rounded-2xl border border-red-200 bg-red-50/70 p-3.5 space-y-2.5 print:hidden dark:border-red-900/50 dark:bg-red-950/20">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-red-700 dark:text-red-300">
                <Clock className="h-4 w-4" />
                <span>خيار إلغاء الطلب (خلال 24 ساعة من الطلب)</span>
              </div>
              {canCancel && (
                <span className="rounded-lg bg-t-card px-2 py-0.5 text-[10px] font-black text-red-600 dark:text-red-300">
                  متبقٍ {formatRemainingHoursAr(cancelMsLeft)}
                </span>
              )}
            </div>
            {canCancel ? (
              <>
                <p className="text-[11px] leading-relaxed text-red-800/80 dark:text-red-200/80">
                  يمكنك إلغاء هذا الطلب وهو في مرحلة <strong>{meta.labelAr}</strong> ما دام لم يتجاوز 24 ساعة من وقت إنشائه.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCancelReason('');
                    setCancelModalOpen(true);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-400 bg-t-card py-2.5 text-xs font-extrabold text-red-600 hover:bg-red-50 dark:border-red-700/70 dark:text-red-400"
                >
                  <Ban className="h-4 w-4" />
                  إلغاء الطلب الآن
                </button>
              </>
            ) : (
              <p className="text-[11px] text-t-muted">
                انتهت مهلة الـ 24 ساعة لإلغاء الطلب ذاتياً — للمساعدة تواصل مع خدمة العملاء.
              </p>
            )}
          </div>
        )}

        {!meta.isTerminal && (
          <button
            type="button"
            disabled={Boolean(order.expediteRequestedAt)}
            onClick={() => {
              requestExpedite(order.id);
              triggerActionGuide('expedite_order');
            }}
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold disabled:opacity-50 print:hidden ${T.brandBtn}`}
          >
            <Bolt className="h-4 w-4" />
            {order.expediteRequestedAt ? 'طلب التسريع مُرسل ✓' : 'طلب تسريع الشحن'}
          </button>
        )}

        {isPrimaryManager && (
          <button
            type="button"
            onClick={() => {
              setManagerDeleteReason('');
              setManagerDeleteOpen(true);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50/70 py-2.5 text-xs font-extrabold text-red-700 hover:bg-red-100 print:hidden dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300"
          >
            <Trash2 className="h-4 w-4" />
            حذف الطلب من السجل (صلاحية المدير الرئيسي)
          </button>
        )}
      </div>

      {/* Inline Address Edit Modal */}
      <AddressFormModal
        open={addressEditOpen}
        existing={order.address}
        onClose={() => setAddressEditOpen(false)}
        onSaved={(saved) => {
          updateOrderDeliveryAddress(order.id, saved);
          setAddressEditOpen(false);
        }}
      />

      {/* Tracking Image Zoom Lightbox */}
      {trackingImgZoom && order.trackingImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setTrackingImgZoom(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-t-card p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs font-black text-t-ink">
              <span>صورة تتبع الطلب {order.orderNo}</span>
              <button
                type="button"
                onClick={() => setTrackingImgZoom(false)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={order.trackingImageUrl}
              alt="صورة التتبع مكبرة"
              className="max-h-[75vh] w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}

      {/* Primary Manager Delete Order Reason Modal */}
      {managerDeleteOpen && isPrimaryManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 dark:bg-black/80"
          onClick={() => setManagerDeleteOpen(false)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl p-5 shadow-2xl space-y-3 ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-black text-red-600 dark:text-red-400">
              حذف الطلب {order.orderNo} نهائياً؟
            </h3>
            <p className="text-xs leading-relaxed text-t-muted">
              سيُحذف الطلب ويُحفظ في سجل المحذوفات والتدقيق لدى المدير الرئيسي مع إمكانية الاستعادة لاحقاً. يرجى إدخال سبب الحذف:
            </p>
            <input
              type="text"
              value={managerDeleteReason}
              onChange={(e) => setManagerDeleteReason(e.target.value)}
              placeholder="سبب الحذف (مطلوب) — مثال: طلب تجريبي أو مكرر"
              className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setManagerDeleteOpen(false)}
                className="flex-1 rounded-xl border border-t-subtle py-2 text-xs font-bold text-t-ink-soft"
              >
                تراجع
              </button>
              <button
                type="button"
                disabled={!managerDeleteReason.trim()}
                onClick={() => {
                  managerDeleteOrder(order.id, managerDeleteReason.trim());
                  setManagerDeleteOpen(false);
                  closeSubView();
                }}
                className="flex-1 rounded-xl bg-red-600 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 24-Hour Order Cancellation Modal */}
      {cancelModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setCancelModalOpen(false)}
        >
          <div
            className={`w-full max-w-md rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="text-base font-extrabold">تأكيد إلغاء الطلب {order.orderNo}</h3>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-t-muted">
              يُسمح بالإلغاء في مرحلة «{meta.labelAr}» خلال 24 ساعة من وقت الطلب (المتبقي الآن:{' '}
              <strong>{formatRemainingHoursAr(cancelMsLeft)}</strong>).
              {order.paidTotalLocal > 0 &&
                ' سيتم تنبيه المحاسبة لإعادة المبلغ المدفوع أو تحويله لرصيدك.'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {['تغيير المقاس أو اللون', 'تغيير الرأي', 'خطأ في العنوان أو الكمية', 'تأخر التحقق'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelReason(preset)}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-bold ${
                      cancelReason === preset
                        ? 'bg-red-600 text-white'
                        : 'border border-t-subtle bg-t-surface text-t-ink-soft'
                    }`}
                  >
                    {preset}
                  </button>
                ),
              )}
            </div>
            <textarea
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="اكتب سبب الإلغاء (اختياري)..."
              className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                className="flex-1 rounded-xl border border-t-subtle py-2.5 text-xs font-bold text-t-ink-soft"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  const ok = cancelOrderByCustomer(order.id, cancelReason);
                  if (ok) setCancelModalOpen(false);
                }}
                className="flex-1 rounded-xl bg-red-600 py-2.5 text-xs font-extrabold text-white hover:bg-red-700"
              >
                تأكيد إلغاء الطلب
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Dual-Mode Receipt Modal */}
      {receiptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setReceiptModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitReceipt}
            className={`max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-t-ink">
                رفع إيصال سداد ({order.orderNo})
              </h3>
              <button
                type="button"
                onClick={() => setReceiptModalOpen(false)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className={`rounded-xl px-3 py-2 text-xs ${T.surfaceMuted}`}>
              المبلغ المتبقي على الطلب حالياً:{' '}
              <strong>{formatMoney(order.remainingLocal, order.currency)}</strong>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-t-ink">
                  المبلغ المحوّل *
                </label>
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
                <label className="mb-1 block text-xs font-bold text-t-ink">
                  رقم العملية / الحوالة *
                </label>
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
              placeholder="ملاحظة (مثال: تسديد باقي الطلب الآجل عبر الكريمي)"
              className={`w-full rounded-xl px-3 py-2 text-sm ${T.input}`}
            />

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-t-brand bg-t-surface px-4 py-3 text-xs font-bold text-t-brand-ink hover:bg-t-surface-muted">
              <ImagePlus className="h-4 w-4" />
              <span>
                {rcpProofUrl
                  ? 'تم إرفاق صورة إشعار الإيداع / الحوالة ✓'
                  : 'إرفاق صورة إشعار الإيداع أو الحوالة (إلزامي) *'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={handleProofFile}
                className="hidden"
              />
            </label>

            <TransferVerificationBox
              proofUrl={rcpProofUrl}
              expectedAmount={rcpAmount}
              expectedRefNo={rcpRefNo}
              expectedSenderName={rcpSender}
              currency={order.currency}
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

      {/* Create Order Refund Modal */}
      {createRefundOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setCreateRefundOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const chosen = refundSelectedIndices
                .map((idx) => order.items[idx])
                .filter(Boolean);
              if (chosen.length === 0) {
                showToast('اختر قطعة واحدة على الأقل للاسترداد', 'error');
                return;
              }
              const amountSar = roundMoney(
                chosen.reduce((s, it) => s + it.unitPriceSar * it.qty, 0),
                'sar',
              );
              const amountLocal = roundMoney(amountSar * lockedOrderRate, order.currency);
              createOrderRefund({
                orderId: order.id,
                reason: refundReason,
                reasonNote: refundNoteInput.trim() || undefined,
                items: chosen.map((it) => ({
                  goodsId: it.goodsId,
                  title: it.title,
                  imageUrl: it.imageUrl || '',
                  color: it.color || '',
                  size: it.size || '',
                  qty: it.qty,
                  unitPriceSar: it.unitPriceSar,
                  lineLocal: roundMoney(it.unitPriceSar * it.qty * lockedOrderRate, order.currency),
                })),
                amountSar,
                amountLocal,
                settlementMethod: refundSettlement,
              });
              setCreateRefundOpen(false);
            }}
            className={`max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-t-ink">
                إنشاء طلب استرداد (#{order.orderNo})
              </h3>
              <button
                type="button"
                onClick={() => setCreateRefundOpen(false)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {order.items.map((it, idx) => {
                const checked = refundSelectedIndices.includes(idx);
                return (
                  <label
                    key={`${it.goodsId}_${idx}`}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 text-xs ${
                      checked
                        ? 'border-t-brand bg-t-surface text-t-brand-ink'
                        : 'border-t-subtle bg-t-card text-t-ink'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setRefundSelectedIndices((prev) =>
                            prev.includes(idx)
                              ? prev.filter((x) => x !== idx)
                              : [...prev, idx],
                          )
                        }
                        className="h-4 w-4 accent-[#7C3AED]"
                      />
                      <span className="truncate font-bold">{it.title}</span>
                    </span>
                    <span className="shrink-0 font-black tabular-nums">
                      {(it.unitPriceSar * it.qty).toFixed(2)} ر.س
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value as RefundReason)}
                className={`rounded-xl px-3 py-2 text-xs font-bold ${T.input}`}
              >
                {(Object.keys(REFUND_REASON_LABELS) as RefundReason[]).map((r) => (
                  <option key={r} value={r}>
                    {REFUND_REASON_LABELS[r]}
                  </option>
                ))}
              </select>
              <select
                value={refundSettlement}
                onChange={(e) => setRefundSettlement(e.target.value as RefundSettlementMethod)}
                className={`rounded-xl px-3 py-2 text-xs font-bold ${T.input}`}
              >
                <option value="bank_transfer">حوالة مالية لحساب العميل</option>
                <option value="deduct_remaining">خصم من المتبقي على الطلب</option>
              </select>
            </div>
            <input
              type="text"
              value={refundNoteInput}
              onChange={(e) => setRefundNoteInput(e.target.value)}
              placeholder="ملاحظة سبب الاسترداد (اختياري)"
              className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
            />
            <button type="submit" className={`w-full rounded-xl py-3 text-xs font-extrabold ${T.brandBtn}`}>
              تأكيد إنشاء طلب الاسترداد
            </button>
          </form>
        </div>
      )}

      {/* Tracking Barcode Scanner Modal */}
      <BarcodeScannerModal
        open={trackingScannerOpen}
        onClose={() => setTrackingScannerOpen(false)}
        title="مسح باركود بوليصة الشحنة"
        subtitle="وجّه الكاميرا نحو باركود الشحنة أو رقم التتبع لإدخاله مباشرة في الطلب"
        onDetected={({ code }) => {
          setStaffTrackingNo(code);
          setTrackingScannerOpen(false);
          showToast(`تم التقاط رقم التتبع: ${code} ✓`, 'success');
        }}
      />
    </div>
  );
};
