import React, { useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Images,
  Maximize2,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import {
  ORDER_STATUS_META,
  TIMELINE_STAGES,
  formatDateAr,
  formatMoney,
  orderStageIndex,
  roundMoney,
  safeExchangeRate,
  sanitizeExternalUrl,
} from '../config/selooConfig';
import type { Order, OrderItem, TimelineEvent } from '../types/seloo';

interface LightboxPayload {
  imageUrl: string;
  title: string;
  subtitle?: string;
  item?: OrderItem;
}

interface OrderTimelineGalleryProps {
  order: Order;
  compactHeader?: boolean;
}

export const OrderTimelineGallery: React.FC<OrderTimelineGalleryProps> = ({
  order,
  compactHeader = false,
}) => {
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);
  const [viewMode, setViewMode] = useState<'gallery' | 'specs'>('gallery');

  const currentStage = orderStageIndex(order.status);
  const rate = safeExchangeRate(order.exchangeRate);
  const deliveryProof =
    order.deliveryWaybill?.deliveredProofUrl || order.proofImageUrl || '';
  const totalUnits = order.items.reduce((sum, it) => sum + Math.max(1, it.qty), 0);

  const renderStageAttachment = (ev: TimelineEvent, idx: number) => {
    const isConfirmationStage =
      ev.status === 'processing' || (idx === 0 && ev.status === 'verifying');
    const isShippedStage = ev.status === 'shipped' && Boolean(order.shippingWaybill);
    const isDispatchStage =
      ev.status === 'outForDelivery' && Boolean(order.deliveryWaybill);
    const isDeliveredStage = ev.status === 'delivered';

    if (
      !isConfirmationStage &&
      !isShippedStage &&
      !isDispatchStage &&
      !isDeliveredStage
    ) {
      return null;
    }

    return (
      <div className="mt-2 space-y-2">
        {/* مطابقة وتوثيق القطع عند التأكيد */}
        {isConfirmationStage && order.items.length > 0 && (
          <div className="rounded-xl border border-[#E9D5FF] bg-white p-2 dark:border-[#342370] dark:bg-[#130F24]">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-extrabold text-[#5B21B6] dark:text-[#C4B5FD]">
              <span className="inline-flex items-center gap-1">
                <PackageCheck className="h-3.5 w-3.5" />
                توثيق مواصفات وأسعار {order.items.length} أصناف ({totalUnits} قطعة) عند التأكيد
              </span>
            </div>
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              {order.items.map((it, itemIdx) => (
                <button
                  key={`${it.goodsId}-stage-${itemIdx}`}
                  type="button"
                  onClick={() =>
                    it.imageUrl &&
                    setLightbox({
                      imageUrl: it.imageUrl,
                      title: it.title,
                      subtitle: `توثيق التأكيد — #${it.goodsId}`,
                      item: it,
                    })
                  }
                  className="group relative flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-100 bg-[#FAF7FF] p-1 text-right hover:border-[#7C3AED] dark:border-[#2D2354] dark:bg-[#1B1536]"
                >
                  {it.imageUrl ? (
                    <img
                      src={it.imageUrl}
                      alt={it.title}
                      className="h-9 w-9 rounded-md object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-purple-100 text-[#7C3AED] dark:bg-[#211746]">
                      <ShoppingBag className="h-4 w-4" />
                    </div>
                  )}
                  <div className="max-w-[115px] text-[10px]">
                    <div className="truncate font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {it.title}
                    </div>
                    <div className="truncate text-[#6B7671] dark:text-[#A79CC8]">
                      {[it.color, it.size].filter(Boolean).join('·')} ×{it.qty} ·{' '}
                      {it.unitPriceSar.toFixed(1)} ر.س
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* توثيق بوليصة شحن المحافظات */}
        {isShippedStage && order.shippingWaybill && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-2 text-[11px] dark:border-indigo-900/50 dark:bg-indigo-950/30">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-1 font-extrabold text-indigo-800 dark:text-indigo-300">
                <FileText className="h-3.5 w-3.5" />
                بوليصة شحن {order.shippingWaybill.waybillNo} — {order.shippingWaybill.governorate}
              </div>
              <div className="text-[10px] text-indigo-700/80 dark:text-indigo-200/80">
                المُرسِل: {order.shippingWaybill.senderName} · النقل:{' '}
                {order.shippingWaybill.transportCompany}
              </div>
            </div>
            {order.shippingWaybill.voucherImageUrl && (
              <button
                type="button"
                onClick={() =>
                  setLightbox({
                    imageUrl: order.shippingWaybill!.voucherImageUrl,
                    title: `سند شحن المحافظات (${order.shippingWaybill!.waybillNo})`,
                    subtitle: `${order.shippingWaybill!.governorate} · ${order.shippingWaybill!.transportCompany}`,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[10px] font-bold text-indigo-700 dark:border-indigo-700 dark:bg-[#130F24] dark:text-indigo-300"
              >
                <img
                  src={order.shippingWaybill.voucherImageUrl}
                  alt="سند الشحن"
                  className="h-6 w-6 rounded object-cover"
                />
                معاينة سند الشحن
              </button>
            )}
          </div>
        )}

        {/* توثيق الخروج للتسليم */}
        {isDispatchStage && order.deliveryWaybill && (
          <div className="rounded-xl border border-purple-200 bg-[#FAF7FF] px-2.5 py-2 text-[11px] text-[#5B21B6] dark:border-[#342370] dark:bg-[#211746] dark:text-[#DDD6FE]">
            <div className="inline-flex items-center gap-1 font-extrabold">
              <Truck className="h-3.5 w-3.5" />
              بوليصة توصيل {order.deliveryWaybill.waybillNo} · المندوب:{' '}
              {order.deliveryWaybill.courierName}
            </div>
          </div>
        )}

        {/* توثيق الاستلام النهائي بالصورة */}
        {isDeliveredStage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-2.5 space-y-2 dark:border-emerald-900/50 dark:bg-emerald-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                تم توثيق استلام الطلب كاملاً ({totalUnits} قطعة مطابقة)
              </span>
              {order.deliveryWaybill?.recipientSignedName && (
                <span>المستلم: {order.deliveryWaybill.recipientSignedName}</span>
              )}
            </div>
            {deliveryProof && (
              <button
                type="button"
                onClick={() =>
                  setLightbox({
                    imageUrl: deliveryProof,
                    title: `صورة توثيق تسليم الطلب ${order.orderNo}`,
                    subtitle: order.deliveryWaybill?.recipientSignedName
                      ? `المُستلِم الموثَّق: ${order.deliveryWaybill.recipientSignedName}`
                      : undefined,
                  })
                }
                className="group relative block w-full overflow-hidden rounded-lg border border-emerald-200 dark:border-emerald-900/60"
              >
                <img
                  src={deliveryProof}
                  alt="صورة تسليم الطلب للعميل"
                  className="h-32 w-full object-cover transition group-hover:scale-[1.01]"
                />
                <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white">
                  <Camera className="h-3 w-3" />
                  تكبير صورة التسليم
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-xs space-y-4 dark:border dark:border-[#2D2354] dark:bg-[#130F24]">
      {/* Title & Transparency Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#1B1536] dark:text-[#A78BFA]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              سجل مراحل الطلب ومعرض التوثيق الشفاف
            </h3>
            <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
              توثيق كامل بالصور والمعلومات التقنية والأسعار من التأكيد وحتى التسليم
            </p>
          </div>
        </div>
        <span className="rounded-full bg-[#FAF7FF] px-2.5 py-1 text-[10px] font-black text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
          {order.items.length} أصناف · {totalUnits} قطعة
        </span>
      </div>

      {/* 6-Stage Progress Stepper */}
      {!compactHeader && order.status !== 'cancelled' && (
        <div className="grid grid-cols-6 gap-1 rounded-xl border border-gray-100 bg-[#FAF7FF]/60 p-2.5 text-center dark:border-[#2D2354] dark:bg-[#1B1536]/50">
          {TIMELINE_STAGES.map((stage) => {
            const reached = currentStage >= stage.index;
            return (
              <div key={stage.labelAr} className="flex flex-col items-center">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    reached
                      ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                      : 'bg-gray-100 text-gray-400 dark:bg-[#130F24] dark:text-[#6B5D99]'
                  }`}
                >
                  {reached ? <Check className="h-3.5 w-3.5" /> : stage.index + 1}
                </div>
                <span
                  className={`mt-1.5 text-[10px] font-bold ${
                    reached
                      ? 'text-[#5B21B6] dark:text-[#C4B5FD]'
                      : 'text-gray-400 dark:text-[#6B5D99]'
                  }`}
                >
                  {stage.labelAr}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Embedded Photo Gallery + Technical Specs + Prices inside Timeline */}
      <div className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF]/70 p-3 space-y-3 dark:border-[#342370] dark:bg-[#1B1536]/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-black text-[#5B21B6] dark:text-[#C4B5FD]">
            <Images className="h-4 w-4" />
            <span>معرض صور القطع الموثَّقة ومعلوماتها التقنية والأسعار</span>
          </div>
          <div className="flex rounded-lg border border-[#E9D5FF] bg-white p-0.5 text-[10px] font-bold dark:border-[#342370] dark:bg-[#130F24]">
            <button
              type="button"
              onClick={() => setViewMode('gallery')}
              className={`rounded-md px-2 py-1 transition ${
                viewMode === 'gallery'
                  ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                  : 'text-[#6B7671] dark:text-[#A79CC8]'
              }`}
            >
              معرض بصري
            </button>
            <button
              type="button"
              onClick={() => setViewMode('specs')}
              className={`rounded-md px-2 py-1 transition ${
                viewMode === 'specs'
                  ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                  : 'text-[#6B7671] dark:text-[#A79CC8]'
              }`}
            >
              بيان تفصيلي
            </button>
          </div>
        </div>

        {viewMode === 'gallery' ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {order.items.map((item, idx) => {
              const lineSar = roundMoney(item.unitPriceSar * item.qty, 'sar');
              const unitLocal = roundMoney(item.unitPriceSar * rate, order.currency);
              const lineLocal = roundMoney(lineSar * rate, order.currency);

              return (
                <div
                  key={`${item.goodsId}-gal-${idx}`}
                  className="overflow-hidden rounded-xl border border-[#E9D5FF] bg-white shadow-2xs transition hover:border-[#7C3AED] dark:border-[#342370] dark:bg-[#130F24]"
                >
                  {/* Item Image Header */}
                  <div className="relative h-40 w-full bg-[#F3EBFF] dark:bg-[#1B1536]">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        onClick={() =>
                          setLightbox({
                            imageUrl: item.imageUrl,
                            title: item.title,
                            subtitle: `قطعة ${idx + 1} من ${order.items.length}`,
                            item,
                          })
                        }
                        className="h-full w-full cursor-pointer object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-t-brand-accent">
                        <ShoppingBag className="h-8 w-8" />
                      </div>
                    )}
                    <span className="absolute right-2 top-2 rounded-lg bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white">
                      قطعة {idx + 1} / {order.items.length}
                    </span>
                    <span className="absolute left-2 top-2 rounded-lg bg-t-brand px-2 py-0.5 text-[10px] font-black text-white">
                      ×{item.qty}
                    </span>
                    {item.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            imageUrl: item.imageUrl,
                            title: item.title,
                            subtitle: `قطعة ${idx + 1} من ${order.items.length}`,
                            item,
                          })
                        }
                        title="تكبير الصورة والمعلومات"
                        className="absolute bottom-2 left-2 rounded-lg bg-black/65 p-1.5 text-white hover:bg-black/80"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Technical Metadata & Pricing */}
                  <div className="space-y-2 p-2.5 text-xs">
                    <div className="line-clamp-2 font-extrabold leading-snug text-[#1B1F1D] dark:text-[#F5F3FF]">
                      {item.title}
                    </div>

                    {/* Technical Info Badges */}
                    <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                      <span
                        dir="ltr"
                        className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[#374151] dark:bg-[#1B1536] dark:text-[#D5CEEC]"
                      >
                        ID: #{item.goodsId}
                      </span>
                      {item.sku && item.sku !== item.goodsId && (
                        <span
                          dir="ltr"
                          className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[#6B7671] dark:bg-[#1B1536] dark:text-[#A79CC8]"
                        >
                          SKU: {item.sku}
                        </span>
                      )}
                      {item.color && (
                        <span className="rounded-md bg-purple-50 px-1.5 py-0.5 text-[#5B21B6] dark:bg-[#211746] dark:text-[#C4B5FD]">
                          اللون: {item.color}
                        </span>
                      )}
                      {item.size && (
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          المقاس: {item.size}
                        </span>
                      )}
                    </div>

                    {/* Price Transparency Strip */}
                    <div className="flex items-center justify-between rounded-lg bg-[#FAF7FF] px-2.5 py-1.5 dark:bg-[#1B1536]">
                      <div>
                        <div className="text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                          سعر القطعة: {item.unitPriceSar.toFixed(2)} ر.س
                          {order.currency !== 'sar' &&
                            ` (${formatMoney(unitLocal, order.currency)})`}
                        </div>
                        <div className="text-[11px] font-black text-[#7C3AED] dark:text-[#C4B5FD]">
                          الإجمالي ({item.qty}×): {lineSar.toFixed(2)} ر.س
                          {order.currency !== 'sar' &&
                            ` · ${formatMoney(lineLocal, order.currency)}`}
                        </div>
                      </div>
                      {sanitizeExternalUrl(item.productUrl) && (
                        <a
                          href={sanitizeExternalUrl(item.productUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="فتح رابط المنتج الأصلي"
                          className="rounded-lg border border-[#E9D5FF] bg-white p-1.5 text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2">
            {order.items.map((item, idx) => {
              const lineSar = roundMoney(item.unitPriceSar * item.qty, 'sar');
              const lineLocal = roundMoney(lineSar * rate, order.currency);
              return (
                <div
                  key={`${item.goodsId}-spec-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E9D5FF] bg-white p-2.5 text-xs dark:border-[#342370] dark:bg-[#130F24]"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        onClick={() =>
                          setLightbox({
                            imageUrl: item.imageUrl,
                            title: item.title,
                            subtitle: `قطعة ${idx + 1} من ${order.items.length}`,
                            item,
                          })
                        }
                        className="h-12 w-12 shrink-0 cursor-pointer rounded-lg object-cover border border-[#E9D5FF] dark:border-[#342370]"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#1B1536]">
                        <ShoppingBag className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                        <span dir="ltr">#{item.goodsId}</span>
                        {item.sku && <span dir="ltr">SKU: {item.sku}</span>}
                        <span>اللون: {item.color || '—'}</span>
                        <span>المقاس: {item.size || '—'}</span>
                        <span>الكمية: {item.qty}</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-xs font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                      {lineSar.toFixed(2)} ر.س
                    </div>
                    {order.currency !== 'sar' && (
                      <div className="text-[10px] font-bold text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
                        {formatMoney(lineLocal, order.currency)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Documented Chronological Timeline Stages */}
      {order.timeline.length > 0 && (
        <div className="space-y-2.5 border-t border-gray-100 pt-3 dark:border-[#2D2354]">
          <div className="flex items-center justify-between text-xs font-extrabold text-t-ink">
            <span className="inline-flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-t-brand-accent" />
              التسلسل الزمني الموثَّق للمراحل ({order.timeline.length})
            </span>
            <span className="text-[10px] font-bold text-t-muted">
              سعر الصرف المثبّت: {rate}
            </span>
          </div>

          <div className="relative space-y-2.5 pr-4 before:absolute before:bottom-2 before:right-1.5 before:top-2 before:w-0.5 before:bg-t-border">
            {order.timeline.map((ev, idx) => {
              const stMeta = ORDER_STATUS_META[ev.status];
              return (
                <div
                  key={`${ev.status}-${ev.at}-${idx}`}
                  className="relative rounded-xl border border-t-subtle bg-t-surface/55 p-2.5 text-xs"
                >
                  <span
                    className="absolute -right-[15px] top-3.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-[#130F24]"
                    style={{ backgroundColor: stMeta.colorHex }}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${stMeta.badgeClass}`}
                      >
                        {stMeta.labelAr}
                      </span>
                      {ev.byName && (
                        <span className="text-[10px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          بواسطة: {ev.byName}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-semibold text-[#6B7671] dark:text-[#A79CC8]">
                      {formatDateAr(ev.at)}
                    </span>
                  </div>
                  {ev.note && (
                    <p className="mt-1 text-[11px] leading-relaxed text-[#374151] dark:text-[#DDD6FE]">
                      {ev.note}
                    </p>
                  )}
                  {renderStageAttachment(ev, idx)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox for Piece Photos & Waybill/Delivery Proofs */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl dark:border dark:border-[#342370] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-[#2D2354]">
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  {lightbox.title}
                </div>
                {lightbox.subtitle && (
                  <div className="text-[11px] font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
                    {lightbox.subtitle}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#1B1536]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-black/5 p-3 dark:bg-[#090714]">
              <img
                src={lightbox.imageUrl}
                alt={lightbox.title}
                className="mx-auto max-h-[55vh] rounded-xl object-contain"
              />
            </div>
            {lightbox.item && (
              <div className="grid grid-cols-2 gap-2 p-4 text-xs dark:text-[#DDD6FE]">
                <div>
                  <span className="text-[#6B7671] dark:text-[#A79CC8]">رمز المنتج: </span>
                  <strong dir="ltr">#{lightbox.item.goodsId}</strong>
                </div>
                <div>
                  <span className="text-[#6B7671] dark:text-[#A79CC8]">SKU: </span>
                  <strong dir="ltr">{lightbox.item.sku || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#6B7671] dark:text-[#A79CC8]">اللون / المقاس: </span>
                  <strong>
                    {[lightbox.item.color, lightbox.item.size].filter(Boolean).join(' · ') || 'قياسي'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#6B7671] dark:text-[#A79CC8]">الكمية: </span>
                  <strong>{lightbox.item.qty}</strong>
                </div>
                <div className="col-span-2 rounded-xl bg-[#FAF7FF] px-3 py-2 font-black text-[#5B21B6] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                  سعر الوحدة: {lightbox.item.unitPriceSar.toFixed(2)} ر.س · الإجمالي:{' '}
                  {(lightbox.item.unitPriceSar * lightbox.item.qty).toFixed(2)} ر.س
                  {order.currency !== 'sar' &&
                    ` (${formatMoney(
                      roundMoney(lightbox.item.unitPriceSar * lightbox.item.qty * rate, order.currency),
                      order.currency,
                    )})`}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
