import { SupportRequestModal } from './SupportRequestModal';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Link2,
  Minus,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CURRENCY_META,
  SELOO_CONFIG,
  formatMoney,
  resolveColorSwatch,
  roundMoney,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  buildFullCartShareUrl,
  buildWhatsAppCartMessage,
  calculateCartQuote,
  computeFourWayMatrix,
  rateForCurrency,
  shortenShareUrl,
} from '../services/pricingService';
import type { AppCurrency, CartItem, CatalogProduct } from '../types/seloo';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BrandHeader } from './BrandHeader';
import {
  CartItemPriceSourcePill,
  CartPriceComparisonSummary,
} from './CartPriceSourceBadge';

const DEFAULT_COLORS = ['أسود', 'أبيض', 'بيج', 'أزرق', 'وردي', 'بني'];
const DEFAULT_SIZES = ['S', 'M', 'L', 'XL', 'قياس موحّد'];

export const CartTab: React.FC = () => {
  const [supportOpen, setSupportOpen] = useState(false);
  const {
    cartItems,
    currency,
    setCurrency,
    settings,
    catalog,
    commissionPerPieceSar,
    commissionApproved,
    setCommissionPerPieceSar,
    approveCommission,
    clearCommission,
    addToCart,
    updateCartQuantity,
    updateCartLineVariant,
    removeCartLine,
    removeCartLines,
    importSheinUrl,
    refreshCartPricesFromShein,
    cartSyncBusy,
    prepareCheckout,
    defaultAddress,
    openSubView,
    setActiveTab,
    triggerActionGuide,
    isOnline,
    showToast,
  } = useSeloo();

  // Default all items selected initially, auto-selecting any newly added lines
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    cartItems.map((i) => i.lineId),
  );
  const knownLineIdsRef = useRef<Set<string>>(
    new Set(cartItems.map((i) => i.lineId)),
  );

  useEffect(() => {
    const currentSet = new Set(cartItems.map((i) => i.lineId));
    const newlyAdded: string[] = [];
    cartItems.forEach((item) => {
      if (!knownLineIdsRef.current.has(item.lineId)) {
        newlyAdded.push(item.lineId);
      }
    });
    knownLineIdsRef.current = currentSet;

    setSelectedIds((prev) => {
      const kept = prev.filter((id) => currentSet.has(id));
      if (newlyAdded.length === 0 && kept.length === prev.length) return prev;
      return [...kept, ...newlyAdded];
    });
  }, [cartItems]);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPrice, setImportPrice] = useState('65');
  const [commissionModalOpen, setCommissionModalOpen] = useState(false);
  const [commissionCurrency, setCommissionCurrency] = useState<AppCurrency>(currency);
  const [commissionInput, setCommissionInput] = useState(
    commissionPerPieceSar > 0 ? String(commissionPerPieceSar) : '',
  );
  const [waPreviewText, setWaPreviewText] = useState<string | null>(null);

  // Inline Variant Editor Modal state
  const [variantItem, setVariantItem] = useState<CartItem | null>(null);
  const [editColor, setEditColor] = useState('');
  const [editSize, setEditSize] = useState('');

  // Find Similar Products Modal state
  const [similarTarget, setSimilarTarget] = useState<CartItem | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lastSyncDiff, setLastSyncDiff] = useState<{
    oldTotalSar: number;
    newTotalSar: number;
    priceDiffCount: number;
  } | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => cartItems.filter((i) => selectedSet.has(i.lineId)),
    [cartItems, selectedSet],
  );
  const allSelected =
    cartItems.length > 0 && selectedItems.length === cartItems.length;

  // Quote computed ONLY for selected items
  const selectedQuote = useMemo(
    () => calculateCartQuote(selectedItems, currency, settings),
    [selectedItems, currency, settings],
  );

  const selectedUnitsCount = selectedQuote.unitsCount;
  const selectedCommission = useMemo(() => {
    if (!commissionApproved || commissionPerPieceSar <= 0 || selectedUnitsCount === 0) {
      return null;
    }
    const totalSar = Number((commissionPerPieceSar * selectedUnitsCount).toFixed(2));
    const totalLocal = Number(
      (totalSar * selectedQuote.exchangeRate).toFixed(
        CURRENCY_META[currency].decimals,
      ),
    );
    return {
      perPieceSar: commissionPerPieceSar,
      totalPieces: selectedUnitsCount,
      totalSar,
      totalLocal,
      approved: true,
    };
  }, [
    commissionApproved,
    commissionPerPieceSar,
    currency,
    selectedQuote.exchangeRate,
    selectedUnitsCount,
  ]);

  const toggleSelect = (lineId: string) => {
    setSelectedIds((prev) =>
      prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId],
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(cartItems.map((i) => i.lineId));
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await importSheinUrl(importText, Number(importPrice) || 65);
    if (ok) {
      setImportText('');
      setImportModalOpen(false);
      triggerActionGuide('add_to_cart');
    }
  };

  const handleShareWhatsApp = async (onlySelected = false) => {
    const itemsToShare = onlySelected ? selectedItems : cartItems;
    if (itemsToShare.length === 0) {
      showToast('حدّد منتجاً واحداً على الأقل للمشاركة', 'error');
      return;
    }
    const shareQuote = calculateCartQuote(itemsToShare, currency, settings);
    const fullCartUrl = buildFullCartShareUrl(itemsToShare);
    const shortCartUrl = fullCartUrl ? await shortenShareUrl(fullCartUrl) : '';
    const msg = buildWhatsAppCartMessage({
      items: itemsToShare,
      quote: shareQuote,
      currency,
      commission: selectedCommission,
      overrideCartUrl: shortCartUrl || fullCartUrl,
    });
    setWaPreviewText(msg);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    removeCartLines(selectedIds);
    setSelectedIds([]);
  };

  const openVariantModal = (item: CartItem) => {
    setVariantItem(item);
    setEditColor(item.color || '');
    setEditSize(item.size || '');
  };

  const handleSaveVariant = (e: React.FormEvent) => {
    e.preventDefault();
    if (!variantItem) return;
    updateCartLineVariant(variantItem.lineId, editColor, editSize);
    setVariantItem(null);
  };

  const handleProceedToCheckout = () => {
    if (selectedItems.length === 0) {
      showToast('يرجى تحديد منتج واحد على الأقل لإتمام الطلب', 'error');
      return;
    }
    const est = {
      subtotalSar: selectedQuote.itemsSubtotalSar,
      shippingFeeSar: selectedQuote.shippingSar,
      serviceFeeSar: selectedQuote.serviceFeeSar,
      deliveryFeeSar: selectedQuote.deliverySar,
      deliveryLocal: selectedQuote.deliveryLocal,
      discountSar: 0,
      totalSar: selectedQuote.grandTotalSar,
      totalLocal: selectedQuote.grandTotalLocal,
      currency,
      rate: selectedQuote.exchangeRate,
      couponCode: '',
      couponError: null,
    };
    prepareCheckout({
      address: defaultAddress ?? {
        id: '',
        label: 'المنزل',
        city: '',
        district: '',
        line: '',
        phone: '',
        receiverName: '',
      },
      currency,
      estimate: est,
      commission: selectedCommission,
      paymentPlan: 'full',
      selectedLineIds: selectedItems.map((i) => i.lineId),
    });
    openSubView('checkout');
  };

  // Similar Products Finder
  const similarProducts: CatalogProduct[] = useMemo(() => {
    if (!similarTarget) return [];
    const targetCatalog = catalog.find((p) => p.goodsId === similarTarget.goodsId);
    const targetCategory = targetCatalog?.categoryAr || '';
    const tokens = similarTarget.title
      .toLowerCase()
      .split(/[\s\-_،,./]+/)
      .filter((t) => t.length >= 2);

    const scored = catalog
      .filter((p) => p.active && p.goodsId !== similarTarget.goodsId)
      .map((p) => {
        let score = 0;
        if (targetCategory && p.categoryAr === targetCategory) score += 5;
        const hay = `${p.titleAr} ${p.categoryAr}`.toLowerCase();
        tokens.forEach((tk) => {
          if (hay.includes(tk)) score += 2;
        });
        const priceDiff = Math.abs(p.priceSar - similarTarget.sourcePrice);
        if (priceDiff <= 25) score += 1;
        return { product: p, score };
      })
      .sort((a, b) => b.score - a.score);

    const matched = scored.filter((x) => x.score > 0).map((x) => x.product);
    return (matched.length > 0 ? matched : scored.map((x) => x.product)).slice(0, 6);
  }, [catalog, similarTarget]);

  const variantCatalogMatch = useMemo(() => {
    if (!variantItem) return null;
    return catalog.find((c) => c.goodsId === variantItem.goodsId) || null;
  }, [catalog, variantItem]);

  if (cartItems.length === 0) {
    return (
      <div className={`mx-auto min-h-[75vh] max-w-2xl px-4 py-5 pb-10 space-y-5 ${T.bgPage}`}>
        <BrandHeader
          title="سلة التسوق"
          subtitle="0 عنصر · يمن سيلو"
          badgeText={CURRENCY_META[currency].labelAr}
        />

        <div className={`flex flex-col items-center justify-center rounded-2xl px-6 py-12 text-center shadow-xs ${T.cardBrand}`}>
          <div className={`flex h-20 w-20 items-center justify-center rounded-full ${T.surface}`}>
            <ShoppingBag className="h-10 w-10 text-t-brand-accent" />
          </div>
          <h2 className="mt-4 text-base font-extrabold text-t-ink">
            سلتك فارغة. تصفّح SHEIN وأضف ما يعجبك.
          </h2>
          <p className={`mt-1 text-xs ${T.muted}`}>
            يمكنك إضافة المنتجات من المتجر أو استيراد رابط سلة SHEIN مباشرة.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`rounded-xl px-5 py-2.5 text-sm font-bold ${T.brandBtn}`}
            >
              تصفّح كتالوج يمن سيلو
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('store')}
              className={`rounded-xl px-5 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
            >
              تصفّح SHEIN
            </button>
            <button
              type="button"
              onClick={() => {
                setImportModalOpen(true);
                triggerActionGuide('import_shein_link');
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
            >
              <Link2 className="h-4 w-4" />
              استيراد رابط SHEIN
            </button>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
            >
              <QrCode className="h-4 w-4" />
              مسح باركود / QR
            </button>
          </div>
        </div>

        {importModalOpen && (
          <ImportModal
            text={importText}
            price={importPrice}
            isOnline={isOnline}
            onTextChange={setImportText}
            onPriceChange={setImportPrice}
            onClose={() => setImportModalOpen(false)}
            onSubmit={handleImportSubmit}
          />
        )}
        <BarcodeScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          title="مسح باركود قطعة أو سلة SHEIN"
          subtitle="وجّه الكاميرا نحو باركود الشحنة أو رمز QR / Goods ID لاستيراد القطعة فوراً"
          onDetected={({ code }) => {
            setScannerOpen(false);
            void importSheinUrl(code, Number(importPrice) || 65);
          }}
        />
      </div>
    );
  }

  const remainingForFreeShipping = Math.max(
    0,
    settings.freeShippingThresholdSar - selectedQuote.itemsSubtotalSar,
  );
  const freeShippingProgress = Math.min(
    100,
    Math.round(
      (selectedQuote.itemsSubtotalSar /
        Math.max(1, settings.freeShippingThresholdSar)) *
        100,
    ),
  );

  const displayTotalLocal =
    selectedQuote.grandTotalLocal +
    (selectedCommission ? selectedCommission.totalLocal : 0);
  const displayTotalSar =
    selectedQuote.grandTotalSar +
    (selectedCommission ? selectedCommission.totalSar : 0);
  const matrix = computeFourWayMatrix(displayTotalSar, settings);
  const hasNonRefundable = selectedItems.some((i) => i.nonRefundable);

  return (
    <div className={`mx-auto max-w-2xl px-4 py-5 pb-32 space-y-4 ${T.bgPage}`}>
      <BrandHeader
        title="سلة التسوق"
        subtitle={`${selectedUnitsCount} قطعة محددة من ${cartItems.length} منتج · جاهزة للطلب`}
        badgeText={CURRENCY_META[currency].labelAr}
      />

      {/* Smart Free-Shipping & Deferred Progress Card */}
      <div className={`rounded-2xl p-3.5 space-y-2.5 ${T.surface}`}>
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="text-t-brand-ink">
            {selectedItems.length === 0
              ? 'حدّد القطع التي تريد طلبها الآن'
              : remainingForFreeShipping === 0
              ? '🎉 تهانينا! القطع المحددة مؤهلة للشحن المجاني'
              : `أضف ${remainingForFreeShipping.toFixed(2)} ر.س للحصول على شحن مجاني`}
          </span>
          <span className="font-black text-t-brand-accent tabular-nums">
            {freeShippingProgress}%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-t-border">
          <div
            className="h-full rounded-full bg-t-brand transition-all duration-300"
            style={{ width: `${freeShippingProgress}%` }}
          />
        </div>

        {settings.deferredEnabled && (
          <div
            className={`rounded-xl border px-3 py-2 text-[11px] font-bold ${
              selectedQuote.itemsSubtotalSar >= settings.deferredThresholdSar
                ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200'
                : 'border-t-subtle bg-t-card text-t-muted'
            }`}
          >
            {selectedQuote.itemsSubtotalSar >= settings.deferredThresholdSar
              ? `✅ المجموع المحدد مؤهل للطلب الآجل (${settings.deferredUpfrontPercent || 50}% مقدماً والباقي لاحقاً)`
              : `أضف ${(settings.deferredThresholdSar - selectedQuote.itemsSubtotalSar).toFixed(2)} ر.س للوصول لسقف الآجل (${settings.deferredThresholdSar} ر.س)`}
          </div>
        )}
      </div>

      {/* SHEIN-style Select All & Import Toolbar */}
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3 ${T.card}`}>
        <button
          type="button"
          onClick={toggleSelectAll}
          className="inline-flex items-center gap-2 text-xs font-extrabold text-t-ink"
        >
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
              allSelected
                ? 'border-t-brand bg-t-brand text-white'
                : 'border-t-subtle-strong bg-t-card'
            }`}
          >
            {allSelected && <Check className="h-3.5 w-3.5" />}
          </span>
          <span>
            تحديد الكل ({selectedItems.length}/{cartItems.length})
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف المحدد
            </button>
          )}
          <button
            type="button"
            disabled={cartSyncBusy || !isOnline}
            title={!isOnline ? 'يتطلب اتصالاً بالإنترنت للمزامنة مع الخادم' : undefined}
            onClick={async () => {
              const res = await refreshCartPricesFromShein();
              setLastSyncDiff({
                oldTotalSar: res.oldTotalSar,
                newTotalSar: res.newTotalSar,
                priceDiffCount: res.priceDiffCount,
              });
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50 disabled:cursor-not-allowed ${T.brandOutlineBtn}`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${cartSyncBusy ? 'animate-spin' : ''}`} />
            <span>
              {cartSyncBusy
                ? 'جاري المزامنة...'
                : !isOnline
                ? 'مزامنة (بلا إنترنت)'
                : 'مزامنة أسعار SHEIN'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${T.brandOutlineBtn}`}
          >
            <QrCode className="h-3.5 w-3.5" />
            <span>باركود</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportModalOpen(true);
              triggerActionGuide('import_shein_link');
            }}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold ${T.brandOutlineBtn}`}
          >
            <Link2 className="h-3.5 w-3.5" />
            استيراد رابط SHEIN
          </button>
        </div>
      </div>

      {lastSyncDiff && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-bold ${
            lastSyncDiff.priceDiffCount > 0
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200'
              : 'border-t-border bg-t-surface text-t-brand-ink'
          }`}
        >
          <span>
            {lastSyncDiff.priceDiffCount > 0
              ? `✓ تمت مزامنة ${lastSyncDiff.priceDiffCount} قطعة بالسعر الفعلي من SHEIN (${lastSyncDiff.oldTotalSar.toFixed(2)} ⬅️ ${lastSyncDiff.newTotalSar.toFixed(2)} ر.س)`
              : `✓ جميع الأسعار محدّثة ومطابقة للأسعار الفعلية في SHEIN (${lastSyncDiff.newTotalSar.toFixed(2)} ر.س)`}
          </span>
          <button
            type="button"
            onClick={() => setLastSyncDiff(null)}
            className="rounded-lg p-1 opacity-70 hover:opacity-100"
            aria-label="إغلاق إشعار المزامنة"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <CartPriceComparisonSummary
        items={selectedItems.length > 0 ? selectedItems : cartItems}
        lastSyncDiff={lastSyncDiff}
      />

      {hasNonRefundable && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            تحتوي سلتك المحددة على قطعة أو أكثر مُصنّفة كـ <strong>«غير قابلة للاسترداد / الاستبدال»</strong> حسب سياسة SHEIN.
          </span>
        </div>
      )}

      {/* Professional SHEIN-style Cart Cards */}
      <div className="space-y-3">
        {cartItems.map((item) => (
          <CartLineCard
            key={item.lineId}
            item={item}
            currency={currency}
            exchangeRate={selectedQuote.exchangeRate}
            selected={selectedSet.has(item.lineId)}
            onToggleSelect={() => toggleSelect(item.lineId)}
            onQtyChange={(q) => updateCartQuantity(item.lineId, q)}
            onRemove={() => removeCartLine(item.lineId)}
            onEditVariant={() => openVariantModal(item)}
            onFindSimilar={() => setSimilarTarget(item)}
          />
        ))}
      </div>

      {/* Pricing Region Selector */}
      <div className={`rounded-2xl p-3.5 ${T.surface}`}>
        <div className="mb-2.5 text-xs font-bold text-t-brand-ink">منطقة وعملة التسعير</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              { key: 'sar', label: 'سعودي · SAR' },
              { key: 'usd', label: `دولار · ${settings.sarPerUsd} ر.س` },
              { key: 'north', label: `شمال · ${settings.rateNorth}` },
              { key: 'south', label: `جنوب · ${settings.rateSouth}` },
            ] as Array<{ key: AppCurrency; label: string }>
          ).map((r) => {
            const active = currency === r.key;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => {
                  setCurrency(r.key);
                  triggerActionGuide('currency_switch');
                }}
                className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                  active ? T.pillActive : T.pillIdle
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Items Quote Breakdown (No Coupon in Cart — coupon is strictly at Checkout) */}
      <div className={`rounded-2xl p-4 space-y-2 text-sm ${T.surface}`}>
        <div className="flex items-center justify-between text-xs font-extrabold text-t-brand-ink">
          <span>ملخص القطع المحددة للطلب</span>
          <span>
            {selectedItems.length} منتج · {selectedUnitsCount} قطعة
          </span>
        </div>
        <hr className="border-t-border" />
        <SummaryRow
          label="إجمالي المنتجات المحددة"
          value={`SAR ${selectedQuote.itemsSubtotalSar.toFixed(2)}`}
        />
        <SummaryRow
          label="رسوم الخدمة"
          value={`SAR ${selectedQuote.serviceFeeSar.toFixed(2)}`}
        />
        <SummaryRow
          label="الشحن الدولي"
          value={
            selectedQuote.shippingSar === 0
              ? 'مجاني 🎉'
              : `SAR ${selectedQuote.shippingSar.toFixed(2)}`
          }
          highlightGreen={selectedQuote.shippingSar === 0}
        />
        {selectedQuote.deliveryLocal > 0 && (
          <SummaryRow
            label="التوصيل المحلي المبدئي"
            value={formatMoney(selectedQuote.deliveryLocal, currency)}
          />
        )}
        {selectedCommission && (
          <SummaryRow
            label={`🎁 عمولة المندوب (${selectedCommission.totalPieces} × ${selectedCommission.perPieceSar} ر.س)`}
            value={`SAR ${selectedCommission.totalSar.toFixed(2)}`}
          />
        )}
        <hr className="border-t-border" />
        <div className="flex items-center justify-between pt-1 text-base font-black text-t-brand-accent">
          <span>
            {currency === 'sar'
              ? 'الإجمالي (سعودي)'
              : currency === 'usd'
              ? 'الإجمالي (دولار أمريكي)'
              : 'الإجمالي بالريال اليمني'}
          </span>
          <span className="tabular-nums">
            {currency === 'sar'
              ? `SAR ${displayTotalSar.toFixed(2)}`
              : formatMoney(displayTotalLocal, currency)}
          </span>
        </div>

        {/* 4-Way Pricing Matrix: SAR / USD × North / South */}
        {displayTotalSar > 0 && (
          <div className="mt-2 rounded-xl border border-t-border bg-t-card p-3 space-y-2 text-[11px]">
            <div className="font-extrabold text-t-brand-ink">
              جدول التسعير الرباعي (سعودي / دولار — شمال / جنوب)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-t-surface px-2.5 py-1.5">
                <div className={T.muted}>بالسعودي (SAR)</div>
                <div className="font-black text-t-ink tabular-nums">
                  {matrix.sar.toFixed(2)} ر.س
                </div>
              </div>
              <div className="rounded-lg bg-t-surface px-2.5 py-1.5">
                <div className={T.muted}>بالدولار (USD ÷ {settings.sarPerUsd})</div>
                <div className="font-black text-t-ink tabular-nums">
                  ${matrix.usd.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg border border-t-subtle bg-t-surface/60 px-2.5 py-1.5">
                <div className="font-bold text-t-brand-ink">يمني شمال</div>
                <div className="font-black text-t-ink tabular-nums">
                  من السعودي: {matrix.northFromSar.toLocaleString('en-US')} ر.ي
                </div>
                <div className={`text-[10px] tabular-nums ${T.muted}`}>
                  من الدولار (×{settings.usdRateNorth}): {matrix.northFromUsd.toLocaleString('en-US')} ر.ي
                </div>
              </div>
              <div className="rounded-lg border border-t-subtle bg-t-surface/60 px-2.5 py-1.5">
                <div className="font-bold text-t-brand-ink">يمني جنوب</div>
                <div className="font-black text-t-ink tabular-nums">
                  من السعودي: {matrix.southFromSar.toLocaleString('en-US')} ر.ي
                </div>
                <div className={`text-[10px] tabular-nums ${T.muted}`}>
                  من الدولار (×{settings.usdRateSouth}): {matrix.southFromUsd.toLocaleString('en-US')} ر.ي
                </div>
              </div>
            </div>
          </div>
        )}

        <p className={`text-[11px] ${T.muted}`}>
          💡 لديك كود خصم؟ يمكنك إدخال كوبون الخصم واختيار توصيل المحافظات أو السائق الخاص في شاشة تأكيد الطلب التالية.
        </p>
      </div>

      {/* Clean Commission & WhatsApp Action Buttons */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            setCommissionCurrency(currency);
            const curRate = rateForCurrency(currency, settings);
            setCommissionInput(
              commissionPerPieceSar > 0
                ? String(roundMoney(commissionPerPieceSar * curRate, currency))
                : '',
            );
            setCommissionModalOpen(true);
            triggerActionGuide('commission_calc');
          }}
          className={`flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-extrabold ${T.brandOutlineBtn}`}
        >
          <Calculator className="h-4 w-4" />
          <span>
            عمولة المندوب
            {selectedCommission
              ? ` (${selectedCommission.totalSar.toFixed(1)} ر.س)`
              : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleShareWhatsApp(selectedItems.length < cartItems.length)}
          className={`flex items-center justify-center gap-2 rounded-xl py-3 text-xs font-extrabold ${T.whatsappBtn}`}
        >
          <Share2 className="h-4 w-4" />
          <span>
            {selectedItems.length < cartItems.length
              ? `مشاركة المحدد واتساب (${selectedItems.length})`
              : 'مشاركة السلة عبر واتساب'}
          </span>
        </button>
      </div>

      {/* Primary Checkout CTA */}
      <button
        type="button"
        disabled={selectedItems.length === 0}
        onClick={handleProceedToCheckout}
        className={`w-full rounded-2xl py-3.5 text-base font-extrabold shadow-sm disabled:opacity-45 ${T.brandBtn}`}
      >
        الانتقال لتأكيد الطلب ({selectedUnitsCount} قطعة ·{' '}
        {currency === 'sar'
          ? `SAR ${displayTotalSar.toFixed(2)}`
          : formatMoney(displayTotalLocal, currency)}
        )
      </button>

      <p className={`text-center text-[11px] leading-relaxed ${T.muted}`}>
        {SELOO_CONFIG.priceDisclaimer}
      </p>

      {importModalOpen && (
        <ImportModal
          text={importText}
          price={importPrice}
          isOnline={isOnline}
          onTextChange={setImportText}
          onPriceChange={setImportPrice}
          onClose={() => setImportModalOpen(false)}
          onSubmit={handleImportSubmit}
        />
      )}

      {/* Inline SHEIN-Style Variant (Color Swatches & Size + Live Variant Price) Editor Modal */}
      {variantItem && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setVariantItem(null)}
        >
          <form
            onSubmit={handleSaveVariant}
            className={`w-full max-w-md rounded-t-3xl p-5 shadow-2xl space-y-3.5 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-t-ink">
                تعديل اللون والمقاس (بنمط SHEIN)
              </h3>
              <button
                type="button"
                onClick={() => setVariantItem(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {(() => {
              const vMap =
                variantItem.variantPrices && Object.keys(variantItem.variantPrices).length > 0
                  ? variantItem.variantPrices
                  : variantCatalogMatch?.variantPrices;
              const liveEditSar =
                (editSize.trim() && vMap?.[editSize.trim()]) || variantItem.sourcePrice;
              const liveDiffSar = liveEditSar - variantItem.sourcePrice;
              const colorSwatch = resolveColorSwatch(editColor || variantItem.color);
              return (
                <div className="flex items-center gap-3 rounded-2xl border border-t-subtle bg-t-surface/70 p-2.5">
                  {variantItem.imageUrl ? (
                    <img
                      src={sheinProxyImageUrl(variantItem.imageUrl)}
                      alt={variantItem.title}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 shrink-0 rounded-xl border border-t-border object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-t-border bg-t-card text-t-brand-accent">
                      <ShoppingBag className="h-6 w-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 text-xs font-extrabold text-t-ink">
                      {variantItem.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-black text-t-brand-accent tabular-nums">
                        {formatMoney(liveEditSar * selectedQuote.exchangeRate, currency)}
                      </span>
                      {currency !== 'sar' && (
                        <span className={`text-[11px] tabular-nums ${T.muted}`}>
                          ({liveEditSar.toFixed(2)} SAR)
                        </span>
                      )}
                      {Math.abs(liveDiffSar) > 0.05 && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 tabular-nums">
                          {liveDiffSar > 0 ? `+${liveDiffSar.toFixed(2)}` : liveDiffSar.toFixed(2)} ر.س للمقاس
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-t-muted">
                      <span
                        className="h-3 w-3 rounded-full border border-black/15"
                        style={{ backgroundColor: colorSwatch }}
                      />
                      <span>{editColor || 'لون افتراضي'}</span>
                      <span>·</span>
                      <span>{editSize || 'مقاس قياسي'}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="mb-1.5 block text-xs font-bold text-t-ink">اللون</label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {(variantCatalogMatch?.colors?.length
                  ? variantCatalogMatch.colors
                  : DEFAULT_COLORS
                ).map((c) => {
                  const sw = resolveColorSwatch(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditColor(c)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                        editColor === c ? T.pillActive : T.pillIdle
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                        style={{ backgroundColor: sw }}
                      />
                      <span>{c}</span>
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={editColor}
                onChange={(e) => setEditColor(e.target.value)}
                placeholder="أو اكتب اللون يدوياً..."
                className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-t-ink">المقاس</label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {(variantCatalogMatch?.sizes?.length
                  ? variantCatalogMatch.sizes
                  : DEFAULT_SIZES
                ).map((s) => {
                  const vMap =
                    variantItem.variantPrices && Object.keys(variantItem.variantPrices).length > 0
                      ? variantItem.variantPrices
                      : variantCatalogMatch?.variantPrices;
                  const szPrice = vMap?.[s];
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setEditSize(s)}
                      className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                        editSize === s ? T.pillActive : T.pillIdle
                      }`}
                    >
                      <span>{s}</span>
                      {szPrice !== undefined && Math.abs(szPrice - variantItem.sourcePrice) > 0.05 && (
                        <span className="text-[10px] opacity-80 tabular-nums">
                          ({szPrice} ر.س)
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={editSize}
                onChange={(e) => setEditSize(e.target.value)}
                placeholder="أو اكتب المقاس يدوياً..."
                className={`w-full rounded-xl px-3 py-2 text-xs ${T.input}`}
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setVariantItem(null)}
                className="flex-1 rounded-xl border border-t-subtle py-2.5 text-xs font-bold text-t-ink-soft"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className={`flex-1 rounded-xl py-2.5 text-xs font-extrabold ${T.brandBtn}`}
              >
                حفظ وتحديث السعر ✓
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Find Similar Products Modal */}
      {similarTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4 dark:bg-black/80"
          onClick={() => setSimilarTarget(null)}
        >
          <div
            className={`max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-t-brand-accent" />
                <h3 className="text-sm font-black text-t-ink">منتجات مشابهة لخيارك</h3>
              </div>
              <button
                type="button"
                onClick={() => setSimilarTarget(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className={`rounded-xl p-2.5 text-xs ${T.surface}`}>
              البحث عن بدائل ومشابهات لـ:{' '}
              <strong className="text-t-brand-ink">{similarTarget.title}</strong>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {similarProducts.map((p) => (
                <div
                  key={p.goodsId}
                  className="flex gap-2.5 rounded-xl border border-t-subtle bg-t-surface/50 p-2.5"
                >
                  <img
                    src={sheinProxyImageUrl(p.imageUrl)}
                    alt={p.titleAr}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 shrink-0 rounded-lg object-cover border border-t-border"
                  />
                  <div className="min-w-0 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="line-clamp-2 text-xs font-bold text-t-ink">
                        {p.titleAr}
                      </div>
                      <div className="mt-0.5 text-[11px] font-black text-t-brand-accent">
                        {formatMoney(p.priceSar * selectedQuote.exchangeRate, currency)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        addToCart({
                          goodsId: p.goodsId,
                          title: p.titleAr,
                          imageUrl: p.imageUrl,
                          sourceUrl: p.productUrl,
                          sourcePrice: p.priceSar,
                          quantity: 1,
                          color: p.colors[0] || '',
                          size: p.sizes[0] || '',
                        });
                      }}
                      className={`mt-1.5 rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${T.brandBtn}`}
                    >
                      + أضف للسلة
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <a
              href={`https://m.shein.com/ar/pdsearch/${encodeURIComponent(similarTarget.title)}/`}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold ${T.brandOutlineBtn}`}
            >
              <ExternalLink className="h-4 w-4" />
              بحث أوسع عن منتجات مشابهة في SHEIN
            </a>
          </div>
        </div>
      )}

      {/* Simplified Multi-Currency Commission Calculator Modal */}
      {commissionModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setCommissionModalOpen(false)}
        >
          <div
            className={`w-full max-w-md rounded-t-3xl p-5 shadow-2xl space-y-3 sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-t-brand-ink">
                🧮 حاسبة عمولة المندوب المبسطة
              </h3>
              <button
                type="button"
                onClick={() => setCommissionModalOpen(false)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className={`text-xs ${T.muted}`}>
              اختر العملة التي تريد إدخال عمولتك بها لكل قطعة (عدد القطع المحددة: {selectedUnitsCount})
            </p>

            <div className="grid grid-cols-4 gap-1.5">
              {(['sar', 'usd', 'north', 'south'] as AppCurrency[]).map((c) => {
                const active = commissionCurrency === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setCommissionCurrency(c);
                      const nextRate = rateForCurrency(c, settings);
                      setCommissionInput(
                        commissionPerPieceSar > 0
                          ? String(roundMoney(commissionPerPieceSar * nextRate, c))
                          : '',
                      );
                    }}
                    className={`rounded-xl border py-2 text-[11px] font-bold transition ${
                      active ? T.pillActive : T.pillIdle
                    }`}
                  >
                    {CURRENCY_META[c].shortAr}
                  </button>
                );
              })}
            </div>

            <input
              type="number"
              step="0.01"
              min="0"
              value={commissionInput}
              onChange={(e) => {
                const raw = e.target.value;
                setCommissionInput(raw);
                const val = Number(raw) || 0;
                const activeRate = Math.max(0.0001, rateForCurrency(commissionCurrency, settings));
                setCommissionPerPieceSar(roundMoney(val / activeRate, 'sar'));
              }}
              placeholder={`العمولة لكل قطعة بـ (${CURRENCY_META[commissionCurrency].shortAr})`}
              className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
            />

            {(() => {
              const activeCommRate = rateForCurrency(commissionCurrency, settings);
              const perPieceSelectedCurr = roundMoney(
                commissionPerPieceSar * activeCommRate,
                commissionCurrency,
              );
              const totalSelectedCurr = roundMoney(
                commissionPerPieceSar * selectedUnitsCount * activeCommRate,
                commissionCurrency,
              );
              const totalActiveOrderCurr = roundMoney(
                commissionPerPieceSar * selectedUnitsCount * selectedQuote.exchangeRate,
                currency,
              );
              return (
                <div className={`rounded-xl p-3 text-xs space-y-1.5 ${T.surface}`}>
                  <div className="flex justify-between">
                    <span>عمولة القطعة الواحدة:</span>
                    <span className="font-bold text-t-ink tabular-nums">
                      {formatMoney(perPieceSelectedCurr, commissionCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>إجمالي العمولة ({CURRENCY_META[commissionCurrency].shortAr}):</span>
                    <span className="font-black text-t-brand-accent tabular-nums">
                      {formatMoney(totalSelectedCurr, commissionCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-t-subtle pt-1.5">
                    <span>ما يعادلها بالسعودي (SAR):</span>
                    <span className="font-bold text-t-ink tabular-nums">
                      {(commissionPerPieceSar * selectedUnitsCount).toFixed(2)} ر.س
                    </span>
                  </div>
                  {currency !== commissionCurrency && (
                    <div className="flex justify-between">
                      <span>المستحق للمندوب بعملة السلة:</span>
                      <span className="font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatMoney(totalActiveOrderCurr, currency)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  approveCommission();
                  setCommissionModalOpen(false);
                }}
                disabled={commissionPerPieceSar <= 0}
                className={`flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-40 ${T.brandBtn}`}
              >
                اعتماد العمولة
              </button>
              {commissionApproved && (
                <button
                  type="button"
                  onClick={() => {
                    clearCommission();
                    setCommissionInput('');
                    setCommissionModalOpen(false);
                  }}
                  className="rounded-xl border border-red-300 px-4 py-2.5 text-sm font-bold text-red-600 dark:border-red-800 dark:text-red-400"
                >
                  إزالة
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Share Preview Modal */}
      {waPreviewText && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/75"
          onClick={() => setWaPreviewText(null)}
        >
          <div
            className={`w-full max-w-lg rounded-2xl p-5 shadow-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-t-ink">
                مشاركة السلة عبر واتساب
              </h3>
              <button
                type="button"
                onClick={() => setWaPreviewText(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              readOnly
              value={waPreviewText}
              rows={10}
              className={`mt-3 w-full rounded-xl p-3 text-xs leading-relaxed ${T.inputSoft}`}
            />
            <div className="mt-3 flex gap-2">
              <a
                href={`https://wa.me/${
                  settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp
                }?text=${encodeURIComponent(waPreviewText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold ${T.whatsappBtn}`}
              >
                <Share2 className="h-4 w-4" />
                إرسال في واتساب
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(waPreviewText);
                  showToast('تم نسخ نص السلة', 'success');
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold ${T.brandOutlineBtn}`}
              >
                <Copy className="h-4 w-4" />
                نسخ
              </button>
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#7C3AED]/40 px-3 py-2.5 text-xs font-bold text-[#7C3AED] hover:bg-[#7C3AED]/10 dark:text-[#C4B5FD]"
              >
                💬 تواصل مع الدعم
              </button>
              <SupportRequestModal
                open={supportOpen}
                onClose={() => setSupportOpen(false)}
                initialMessage="أحتاج مساعدة بخصوص السلة الحالية"
              />
            </div>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="مسح باركود قطعة أو سلة SHEIN"
        subtitle="وجّه الكاميرا نحو باركود الشحنة أو رمز QR / Goods ID لإضافته للسلة فوراً"
        onDetected={({ code }) => {
          setScannerOpen(false);
          void importSheinUrl(code, Number(importPrice) || 65);
        }}
      />
    </div>
  );
};

const SummaryRow: React.FC<{
  label: string;
  value: string;
  highlightGreen?: boolean;
}> = ({ label, value, highlightGreen }) => (
  <div className="flex items-center justify-between">
    <span className={T.textSoft}>{label}</span>
    <span
      className={
        highlightGreen
          ? 'font-bold text-emerald-700 dark:text-emerald-400'
          : 'font-semibold text-t-ink'
      }
    >
      {value}
    </span>
  </div>
);

const CartLineCard: React.FC<{
  item: CartItem;
  currency: AppCurrency;
  exchangeRate: number;
  selected: boolean;
  onToggleSelect: () => void;
  onQtyChange: (qty: number) => void;
  onRemove: () => void;
  onEditVariant: () => void;
  onFindSimilar: () => void;
}> = ({
  item,
  currency,
  exchangeRate,
  selected,
  onToggleSelect,
  onQtyChange,
  onRemove,
  onEditVariant,
  onFindSimilar,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const lineSar = item.sourcePrice * item.quantity;
  const lineLocal = lineSar * exchangeRate;
  const colorSwatch = resolveColorSwatch(item.color);

  return (
    <div
      className={`rounded-2xl p-3.5 shadow-xs transition ${
        selected
          ? 'border border-t-brand bg-t-card ring-1 ring-t-brand/15'
          : 'border border-t-subtle bg-t-card opacity-85'
      }`}
    >
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onToggleSelect}
          className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
            selected
              ? 'border-t-brand bg-t-brand text-white'
              : 'border-t-subtle-strong bg-t-card'
          }`}
          aria-label="تحديد المنتج"
        >
          {selected && <Check className="h-3.5 w-3.5" />}
        </button>

        <div className="h-22 w-20 shrink-0 overflow-hidden rounded-xl border border-t-border bg-t-surface">
          {item.imageUrl && !imgFailed ? (
            <img
              src={sheinProxyImageUrl(item.imageUrl)}
              alt={item.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-t-brand-accent">
              <ShoppingBag className="h-7 w-7" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="line-clamp-2 text-xs font-extrabold leading-snug text-t-ink">
              {item.title}
            </div>
            <button
              type="button"
              onClick={onRemove}
              title="حذف من السلة"
              className="shrink-0 rounded-lg p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {/* Inline SHEIN-Style Color Swatch + Variant Chip Trigger + NonRefundable Flag */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onEditVariant}
              className="inline-flex items-center gap-1.5 rounded-lg border border-t-border bg-t-surface px-2.5 py-1 text-[11px] font-bold text-t-brand-ink hover:bg-t-surface-muted"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full border border-black/15"
                style={{ backgroundColor: colorSwatch }}
              />
              <span>
                {[item.color || 'لون افتراضي', item.size || 'مقاس قياسي'].join(' · ')}
              </span>
              <Edit3 className="h-3 w-3 text-t-brand-accent" />
            </button>
            {item.nonRefundable && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                غير قابل للاسترداد
              </span>
            )}
          </div>

          <CartItemPriceSourcePill item={item} />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-black text-t-brand-accent tabular-nums">
                  {formatMoney(lineLocal, currency)}
                </span>
                {item.originalPriceSar && item.originalPriceSar > item.sourcePrice + 0.05 && (
                  <>
                    <span className="text-[11px] line-through opacity-60 tabular-nums">
                      {formatMoney(
                        item.originalPriceSar * item.quantity * exchangeRate,
                        currency,
                      )}
                    </span>
                    <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-black text-rose-600 dark:bg-rose-950/50 dark:text-rose-300">
                      -
                      {Math.max(
                        1,
                        Math.round(
                          ((item.originalPriceSar - item.sourcePrice) / item.originalPriceSar) *
                            100,
                        ),
                      )}
                      %
                    </span>
                  </>
                )}
              </div>
              {currency !== 'sar' && (
                <div className={`text-[11px] tabular-nums ${T.muted}`}>
                  {lineSar.toFixed(2)} SAR
                  {item.originalPriceSar && item.originalPriceSar > item.sourcePrice + 0.05
                    ? ` (بدلاً من ${(item.originalPriceSar * item.quantity).toFixed(2)} SAR)`
                    : ''}
                </div>
              )}
            </div>

            {/* Pill Quantity Stepper */}
            <div className="inline-flex items-center gap-1 rounded-full border border-t-border bg-t-surface p-0.5">
              <button
                type="button"
                onClick={() => onQtyChange(item.quantity - 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-t-card text-t-brand-accent shadow-xs hover:bg-t-surface-muted"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-7 text-center text-xs font-black text-t-ink tabular-nums">
                {item.quantity}
              </span>
              <button
                type="button"
                onClick={() => onQtyChange(item.quantity + 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-t-card text-t-brand-accent shadow-xs hover:bg-t-surface-muted"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Card Bottom Utility Strip: Find Similar Products + SHEIN SKU */}
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-t-subtle pt-2">
            <button
              type="button"
              onClick={onFindSimilar}
              className="inline-flex items-center gap-1 text-[11px] font-extrabold text-t-brand-accent hover:underline"
            >
              <Sparkles className="h-3.5 w-3.5" />
              منتجات مشابهة
            </button>
            {item.goodsId && (
              <span className={`text-[10px] font-mono ${T.muted}`}>
                #{item.goodsId}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const ImportModal: React.FC<{
  text: string;
  price: string;
  isOnline: boolean;
  onTextChange: (v: string) => void;
  onPriceChange: (v: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}> = ({ text, price, isOnline, onTextChange, onPriceChange, onClose, onSubmit }) => {
  const isLocalShare = text.includes('d=') || text.includes('cart=');
  const blockedOffline = !isOnline && !isLocalShare;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/75"
      onClick={onClose}
    >
      <form
        onSubmit={onSubmit}
        className={`w-full max-w-md rounded-2xl p-5 shadow-2xl space-y-3 ${T.card}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-t-ink">
            استيراد منتج من SHEIN
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-t-muted hover:bg-t-surface"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className={`text-xs ${T.muted}`}>
          الصق رابط المنتج من SHEIN أو رقم Goods ID أو رابط سلة كاملة من يمن سيلو
        </p>
        {!isOnline && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-[11px] font-bold text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
            الاتصال بالإنترنت متوقف — استيراد روابط SHEIN من الخادم معطّل مؤقتاً لحين عودة الإنترنت.
          </div>
        )}
        <input
          type="text"
          required
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder="https://m.shein.com/ar/...-p-10000001.html"
          dir="ltr"
          className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
        />
        <input
          type="number"
          step="0.01"
          min="1"
          value={price}
          onChange={(e) => onPriceChange(e.target.value)}
          placeholder="السعر بالريال السعودي (إن لم يكن مسجلاً)"
          className={`w-full rounded-xl px-3 py-2.5 text-sm ${T.input}`}
        />
        <div className="flex gap-2 pt-1">
          <button
            type="submit"
            disabled={blockedOffline}
            className={`flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed ${T.brandBtn}`}
          >
            استيراد وإضافة للسلة
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-t-subtle px-4 py-2.5 text-sm font-semibold text-t-ink-soft"
          >
            إلغاء
          </button>
        </div>
      </form>
    </div>
  );
};
