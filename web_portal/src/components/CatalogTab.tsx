import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  Copy,
  Link2,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CURRENCY_META,
  formatMoney,
  resolveColorSwatch,
  sheinProxyImageUrl,
} from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import { classifyImportedProduct, rateForCurrency } from '../services/pricingService';
import type { CatalogProduct } from '../types/seloo';
import { BrandHeader } from './BrandHeader';

export const CatalogTab: React.FC<{ simulatorPhoneMode?: boolean }> = ({
  simulatorPhoneMode = false,
}) => {
  const {
    isMarketer,
    catalog,
    currency,
    settings,
    addToCart,
    deleteCatalogProduct,
    followedProducts,
    isFollowingProduct,
    toggleFollowProduct,
    deepLinkProductId,
    clearDeepLinkProductId,
    setActiveTab,
    openSubView,
    triggerActionGuide,
    showToast,
  } = useSeloo();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('الكل');
  const [activeBrand, setActiveBrand] = useState<string>('كل العلامات');
  const [followingOnly, setFollowingOnly] = useState(false);
  const [copiedPromoId, setCopiedPromoId] = useState<string | null>(null);
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Variant picker modal
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [pickedColor, setPickedColor] = useState('');
  const [pickedSize, setPickedSize] = useState('');
  const [pickedQty, setPickedQty] = useState(1);

  const resolveProductClassification = (p: CatalogProduct) => {
    const inferred = classifyImportedProduct(p.titleAr, p.productUrl, p.categoryAr);
    return {
      brandName: p.brandName || inferred.brandName,
      categoryAr: p.categoryAr || inferred.categoryAr,
    };
  };

  const categories = useMemo(() => {
    const set = new Set<string>(['الكل']);
    catalog
      .filter((p) => p.active)
      .forEach((p) => set.add(resolveProductClassification(p).categoryAr));
    return Array.from(set);
  }, [catalog]);

  const brands = useMemo(() => {
    const set = new Set<string>(['كل العلامات', 'SHEIN']);
    catalog
      .filter((p) => p.active)
      .forEach((p) => set.add(resolveProductClassification(p).brandName));
    return Array.from(set);
  }, [catalog]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.filter((p) => {
      if (!p.active) return false;
      const cls = resolveProductClassification(p);
      if (followingOnly && !followedProducts.some((f) => f.goodsId === p.goodsId)) return false;
      if (activeCategory !== 'الكل' && cls.categoryAr !== activeCategory) return false;
      if (activeBrand !== 'كل العلامات' && cls.brandName !== activeBrand) return false;
      if (!q) return true;
      return (
        p.titleAr.toLowerCase().includes(q) ||
        p.goodsId.includes(q) ||
        cls.categoryAr.toLowerCase().includes(q) ||
        cls.brandName.toLowerCase().includes(q)
      );
    });
  }, [catalog, searchQuery, activeCategory, activeBrand, followingOnly, followedProducts]);

  const rate = rateForCurrency(currency, settings);

  const openProductPicker = (p: CatalogProduct) => {
    setSelectedProduct(p);
    setPickedColor(p.colors[0] || '');
    setPickedSize(p.sizes[0] || '');
    setPickedQty(1);
  };

  useEffect(() => {
    if (!deepLinkProductId) return;
    const match = catalog.find((p) => p.goodsId === deepLinkProductId && p.active);
    if (match) {
      openProductPicker(match);
    }
    clearDeepLinkProductId();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('product')) {
        params.delete('product');
        const nextSearch = params.toString();
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`,
        );
      }
    }
  }, [catalog, clearDeepLinkProductId, deepLinkProductId]);

  const getProductShareUrl = (p: CatalogProduct) => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/?product=${encodeURIComponent(p.goodsId)}`;
    }
    return p.productUrl;
  };

  const handleCopyProductShareLink = (p: CatalogProduct) => {
    const url = getProductShareUrl(p);
    navigator.clipboard?.writeText(url);
    setCopiedShareId(p.goodsId);
    showToast('تم نسخ رابط المنتج لمشاركته مع أصدقائك ✓', 'success');
    setTimeout(() => setCopiedShareId(null), 1800);
  };

  const getProductWhatsAppShareHref = (p: CatalogProduct, activeSar?: number) => {
    const priceSar = activeSar ?? p.priceSar;
    const localVal = formatMoney(priceSar * rate, currency);
    const shareUrl = getProductShareUrl(p);
    const lines = [
      `✨ شاهد هذا المنتج الرائع في متجر يمن سيلو:`,
      `*${p.titleAr}*`,
      p.discountPercent && p.discountPercent > 0 ? `🔥 خصم ${p.discountPercent}%` : '',
      `💰 السعر: ${localVal}${currency !== 'sar' ? ` (${priceSar.toFixed(2)} ر.س)` : ''}`,
      p.colors.length > 0 ? `🎨 الألوان: ${p.colors.join('، ')}` : '',
      p.sizes.length > 0 ? `📏 المقاسات: ${p.sizes.join('، ')}` : '',
      `🔗 رابط المنتج: ${shareUrl}`,
    ].filter(Boolean);
    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handleConfirmProductPicker = () => {
    if (!selectedProduct) return;
    const activeVariantSar =
      (pickedSize && selectedProduct.variantPrices?.[pickedSize]) ||
      selectedProduct.priceSar;
    addToCart({
      goodsId: selectedProduct.goodsId,
      title: selectedProduct.titleAr,
      imageUrl: selectedProduct.imageUrl,
      sourceUrl: selectedProduct.productUrl,
      sourcePrice: activeVariantSar,
      quantity: pickedQty,
      color: pickedColor,
      size: pickedSize,
      nonRefundable: selectedProduct.nonRefundable,
      variantPrices: selectedProduct.variantPrices,
    });
    setSelectedProduct(null);
    triggerActionGuide('add_to_cart');
  };

  const handleCopyProductPromo = (p: CatalogProduct) => {
    const prodLocal = p.priceSar * rate;
    const text = [
      `*${p.titleAr}*`,
      p.badgeAr ? `الوسم: ${p.badgeAr}` : '',
      `السعر: ${formatMoney(prodLocal, currency)}${
        currency !== 'sar' ? ` (${p.priceSar.toFixed(2)} ر.س)` : ''
      }`,
      p.nonRefundable ? 'تنبيه: هذه القطعة غير قابلة للاسترداد أو الاسترجاع.' : '',
      `الألوان: ${p.colors.join('، ')}`,
      `المقاسات: ${p.sizes.join('، ')}`,
      `${p.productUrl}`,
      'اطلب الآن عبر تطبيق يمن سيلو!',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopiedPromoId(p.goodsId);
    showToast('تم نسخ إعلان المنتج للواتساب ✓', 'success');
    setTimeout(() => setCopiedPromoId(null), 1800);
  };

  return (
    <div className={`mx-auto max-w-4xl px-4 py-5 space-y-4 ${T.bgPage}`}>
      <BrandHeader
        title="كتالوج يمن سيلو"
        subtitle={`قطع مختارة ومسعّرة بعملتك (${CURRENCY_META[currency].labelAr})`}
        badgeText={`${filteredProducts.length} منتج`}
      />

      {/* Separated Bridge to External SHEIN Import & Marketer Publishing */}
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3.5 ${T.surface}`}>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-extrabold text-t-ink">
            تريد استيراد رابط منتج من تطبيق SHEIN مباشرة؟
          </div>
          <p className={`mt-0.5 text-[11px] ${T.muted}`}>
            استخدم قسم «متجر SHEIN» للصق الروابط الخارجية أو النشر السريع من استوديو المسوّق.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('store')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold whitespace-nowrap ${T.brandBtn}`}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>استيراد رابط SHEIN</span>
          </button>
          {isMarketer && (
            <button
              type="button"
              onClick={() => openSubView('admin')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold whitespace-nowrap ${T.brandOutlineBtn}`}
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>إدارة الكتالوج</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Category Filters */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-t-brand-accent" />
            <h2 className="text-base font-extrabold text-t-ink">
              المنتجات المعتمدة في الكتالوج ({filteredProducts.length})
            </h2>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-t-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم أو رقم القطعة..."
              className={`w-full rounded-xl py-2 pr-9 pl-3 text-sm ${T.input}`}
            />
          </div>
        </div>

        {/* أزرار التصنيف التلقائي حسب النوع + العلامة التجارية */}
        <div className="space-y-2">
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setFollowingOnly((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                followingOnly
                  ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                  : T.pillIdle
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>المتابَعة ({followedProducts.length})</span>
            </button>
            {categories.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                    active ? T.pillActive : T.pillIdle
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            <span className={`shrink-0 text-[11px] font-extrabold ${T.muted}`}>
              العلامة التجارية:
            </span>
            {brands.map((brand) => {
              const active = activeBrand === brand;
              return (
                <button
                  key={brand}
                  type="button"
                  onClick={() => setActiveBrand(brand)}
                  className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold whitespace-nowrap transition ${
                    active
                      ? 'border-[#1B1F1D] bg-[#1B1F1D] text-white dark:border-white dark:bg-white dark:text-[#130F24]'
                      : T.pillIdle
                  }`}
                >
                  {brand}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Products Grid */}
      {filteredProducts.length === 0 ? (
        <div className={`rounded-2xl p-10 text-center ${T.cardBrand}`}>
          <ShoppingBag className="mx-auto h-12 w-12 text-t-brand-accent/40" />
          <p className="mt-3 text-sm font-bold text-t-ink">لا توجد منتجات مطابقة</p>
          <p className={`mt-1 text-xs ${T.muted}`}>
            جرّب تصنيفاً آخر أو انتقل لقسم SHEIN لاستيراد أي رابط مباشرة
          </p>
        </div>
      ) : (
        <div
          className={
            simulatorPhoneMode
              ? 'grid grid-cols-2 gap-2.5'
              : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'
          }
        >
          {filteredProducts.map((product) => {
            const localPrice = product.priceSar * rate;
            return (
              <div
                key={product.goodsId}
                className={`group flex flex-col overflow-hidden rounded-2xl shadow-xs transition hover:shadow-md ${T.cardBrand}`}
              >
                <div className="relative aspect-square w-full overflow-hidden bg-t-surface">
                  {product.imageUrl && !failedImages[product.goodsId] ? (
                    <img
                      src={sheinProxyImageUrl(product.imageUrl)}
                      alt={product.titleAr}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [product.goodsId]: true }))
                      }
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-t-surface-muted text-t-brand-accent">
                      <ShoppingBag className="h-8 w-8 opacity-80" />
                      <span className="text-[10px] font-extrabold opacity-75">
                        #{product.goodsId}
                      </span>
                    </div>
                  )}
                  <span className="absolute right-2 top-2 rounded-lg bg-white/90 px-2 py-0.5 text-[10px] font-bold text-t-brand-ink backdrop-blur-xs dark:bg-[#130F24]/90 dark:text-[#C4B5FD]">
                    {product.categoryAr}
                  </span>
                  {product.discountPercent && product.discountPercent > 0 ? (
                    <span className="absolute left-2 top-2 rounded-lg bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white shadow-xs">
                      خصم {product.discountPercent}%
                    </span>
                  ) : product.badgeAr ? (
                    <span className="absolute left-2 top-2 rounded-lg bg-t-brand px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                      {product.badgeAr}
                    </span>
                  ) : null}
                  {product.nonRefundable && (
                    <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-lg bg-amber-600/95 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                      <AlertTriangle className="h-3 w-3" />
                      غير قابل للاسترداد
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-3">
                  <div className="line-clamp-2 text-xs font-bold leading-snug text-t-ink">
                    {product.titleAr}
                  </div>
                  {product.promoHeadlineAr && (
                    <div className="mt-1 line-clamp-1 rounded-md bg-purple-50 px-1.5 py-0.5 text-[10px] font-bold text-t-brand-ink dark:bg-purple-950/40 dark:text-[#C4B5FD]">
                      {product.promoHeadlineAr}
                    </div>
                  )}
                  <div className={`mt-1 flex items-center justify-between gap-1 text-[10px] ${T.muted}`}>
                    <span className="inline-flex items-center gap-1">
                      <Tag className="h-3 w-3" />
                      #{product.goodsId} · {resolveProductClassification(product).brandName}
                    </span>
                    {product.colors.length > 0 && (
                      <span className="inline-flex items-center gap-1">
                        {product.colors.slice(0, 4).map((c) => {
                          const sw = resolveColorSwatch(c);
                          return (
                            <span
                              key={c}
                              title={c}
                              className="h-2.5 w-2.5 rounded-full border border-black/15"
                              style={{ backgroundColor: sw }}
                            />
                          );
                        })}
                      </span>
                    )}
                  </div>
                  <div className="mt-auto pt-2.5">
                    <div className="flex flex-wrap items-baseline gap-1.5">
                      <div className="text-sm font-black text-t-brand-accent tabular-nums">
                        {formatMoney(localPrice, currency)}
                      </div>
                      {product.originalPriceSar && product.originalPriceSar > product.priceSar && (
                        <div className="text-[11px] font-bold text-t-muted line-through tabular-nums">
                          {formatMoney(product.originalPriceSar * rate, currency)}
                        </div>
                      )}
                    </div>
                    {currency !== 'sar' && (
                      <div className={`text-[11px] font-medium tabular-nums ${T.muted}`}>
                        {product.priceSar.toFixed(2)} ر.س
                      </div>
                    )}
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openProductPicker(product)}
                        className={`flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-bold ${T.brandBtn}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>أضف للسلة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFollowProduct(product)}
                        title={
                          isFollowingProduct(product.goodsId)
                            ? 'تتابع هذا المنتج — اضغط لإلغاء المتابعة'
                            : 'متابعة السعر والخصومات'
                        }
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                          isFollowingProduct(product.goodsId)
                            ? 'border-amber-500 bg-amber-50 text-amber-600 dark:border-amber-500/70 dark:bg-amber-950/40 dark:text-amber-300'
                            : T.brandOutlineBtn
                        }`}
                      >
                        {isFollowingProduct(product.goodsId) ? (
                          <BellRing className="h-3.5 w-3.5" />
                        ) : (
                          <Bell className="h-3.5 w-3.5" />
                        )}
                      </button>
                      {isMarketer && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopyProductPromo(product)}
                            title="نسخ إعلان واتساب"
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${T.brandOutlineBtn}`}
                          >
                            {copiedPromoId === product.goodsId ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCatalogProduct(product.goodsId)}
                            title="حذف من الكتالوج"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Product Variant Picker Modal */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className={`w-full max-w-md rounded-t-3xl p-5 shadow-2xl sm:rounded-2xl ${T.card}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              {selectedProduct.imageUrl && !failedImages[selectedProduct.goodsId] ? (
                <img
                  src={sheinProxyImageUrl(selectedProduct.imageUrl)}
                  alt={selectedProduct.titleAr}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [selectedProduct.goodsId]: true }))
                  }
                  className="h-20 w-20 rounded-xl border border-t-border object-cover"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-t-border bg-t-surface text-t-brand-accent">
                  <ShoppingBag className="h-7 w-7" />
                </div>
              )}
              <div className="flex-1">
                <div className="text-sm font-extrabold text-t-ink">
                  {selectedProduct.titleAr}
                </div>
                {(() => {
                  const activeSar =
                    (pickedSize && selectedProduct.variantPrices?.[pickedSize]) ||
                    selectedProduct.priceSar;
                  return (
                    <>
                      <div className="mt-1 text-base font-black text-t-brand-accent tabular-nums">
                        {formatMoney(activeSar * rate, currency)}
                      </div>
                      {currency !== 'sar' && (
                        <div className={`text-xs tabular-nums ${T.muted}`}>
                          سعر المقاس المختار: {activeSar.toFixed(2)} SAR
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="rounded-lg p-1 text-t-muted hover:bg-t-surface-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedProduct.nonRefundable && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-bold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  تنبيه مهم: هذه القطعة مُصنّفة كمنتج غير قابل للاسترداد أو الاسترجاع بعد الشراء من المصدر.
                </span>
              </div>
            )}

            {selectedProduct.colors.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-bold text-t-ink">اللون:</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedProduct.colors.map((c) => {
                    const sw = resolveColorSwatch(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPickedColor(c)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          pickedColor === c ? T.pillActive : T.pillIdle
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
              </div>
            )}

            {selectedProduct.sizes.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-bold text-t-ink">المقاس (يتحدث السعر تلقائياً حسب المقاس):</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedProduct.sizes.map((s) => {
                    const szSar = selectedProduct.variantPrices?.[s];
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPickedSize(s)}
                        className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          pickedSize === s ? T.pillActive : T.pillIdle
                        }`}
                      >
                        <span>{s}</span>
                        {szSar !== undefined && szSar !== selectedProduct.priceSar && (
                          <span className="text-[10px] opacity-80 tabular-nums">
                            ({szSar} ر.س)
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs font-bold text-t-ink">الكمية:</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPickedQty((q) => Math.max(1, q - 1))}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg font-bold ${T.brandOutlineBtn}`}
                >
                  -
                </button>
                <span className="w-6 text-center text-sm font-extrabold text-t-ink tabular-nums">
                  {pickedQty}
                </span>
                <button
                  type="button"
                  onClick={() => setPickedQty((q) => Math.min(20, q + 1))}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg font-bold ${T.brandOutlineBtn}`}
                >
                  +
                </button>
              </div>
            </div>

            {/* متابعة انخفاض السعر + مشاركة المنتج */}
            <div className="mt-4 rounded-2xl border border-t-subtle bg-t-surface p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-t-ink">
                  <Share2 className="h-3.5 w-3.5 text-t-brand-accent" />
                  مشاركة المنتج ومتابعة السعر
                </span>
                {selectedProduct.discountPercent && selectedProduct.discountPercent > 0 && (
                  <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                    خصم {selectedProduct.discountPercent}%
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => toggleFollowProduct(selectedProduct)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-extrabold transition ${
                  isFollowingProduct(selectedProduct.goodsId)
                    ? 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-500/70 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-t-border bg-white text-t-brand-ink hover:bg-t-surface-muted dark:bg-[#130F24] dark:text-[#C4B5FD]'
                }`}
              >
                {isFollowingProduct(selectedProduct.goodsId) ? (
                  <>
                    <BellRing className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                    <span>تتابع هذا المنتج (سيصلك إشعار عند أي خصم) ✓</span>
                  </>
                ) : (
                  <>
                    <Bell className="h-4 w-4" />
                    <span>متابعة المنتج (إشعار عند انخفاض السعر أو الخصم)</span>
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyProductShareLink(selectedProduct)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold ${T.brandOutlineBtn}`}
                >
                  {copiedShareId === selectedProduct.goodsId ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {copiedShareId === selectedProduct.goodsId ? 'تم نسخ الرابط ✓' : 'نسخ رابط المنتج'}
                  </span>
                </button>
                <a
                  href={getProductWhatsAppShareHref(
                    selectedProduct,
                    (pickedSize && selectedProduct.variantPrices?.[pickedSize]) ||
                      selectedProduct.priceSar,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>مشاركة عبر واتساب</span>
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmProductPicker}
              className={`mt-4 w-full rounded-xl py-3 text-sm font-extrabold ${T.brandBtn}`}
            >
              تأكيد الإضافة إلى السلة
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
