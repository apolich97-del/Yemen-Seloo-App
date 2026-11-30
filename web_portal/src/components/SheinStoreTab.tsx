import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Megaphone,
  MessageCircle,
  Plus,
  QrCode,
  Share2,
  ShoppingBag,
  Sparkles,
  Tag,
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
import { useSeloo } from '../context/SelooContext';
import {
  classifyImportedProduct,
  parseSheinProductUrl,
  rateForCurrency,
} from '../services/pricingService';
import type { AppCurrency, CatalogProduct, SheinBatchQueueItem } from '../types/seloo';
import { BarcodeScannerModal } from './BarcodeScannerModal';

const CATALOG_CATEGORIES = [
  'فساتين',
  'حقائب',
  'أحذية',
  'أطقم',
  'رجالي',
  'إكسسوارات',
  'هوديات',
  'منزل وجمال',
];

const BADGE_OPTIONS = ['', 'الأكثر طلباً', 'عرض خاص', 'جديد', 'اختيار المسوّق'];

const SAMPLE_SHEIN_LINKS = [
  {
    label: 'فستان سهرة',
    url: 'https://m.shein.com/ar/Embroidered-Evening-Maxi-Dress-p-28491032.html',
    title: 'فستان سهرة مطرز بأكمام شيفون',
    priceSar: '92',
    category: 'فساتين',
    image: '/assets/images/catalog/dress.jpg',
  },
  {
    label: 'شنطة كروس',
    url: 'https://m.shein.com/ar/Quilted-Crossbody-Shoulder-Bag-p-31920411.html',
    title: 'حقيبة كروس مبطنة بسلسلة ذهبية',
    priceSar: '48',
    category: 'حقائب',
    image: '/assets/images/catalog/handbag.jpg',
  },
  {
    label: 'سنيكرز رياضي',
    url: 'https://m.shein.com/ar/Chunky-Sole-Running-Sneakers-p-35109224.html',
    title: 'سنيكرز رياضي بنعل مريح يومي',
    priceSar: '74',
    category: 'أحذية',
    image: '/assets/images/catalog/sneakers.jpg',
  },
];

export const SheinStoreTab: React.FC<{ simulatorPhoneMode?: boolean }> = ({
  simulatorPhoneMode = false,
}) => {
  const {
    user,
    isStaff,
    isMarketer,
    catalog,
    currency,
    settings,
    addToCart,
    cartItems,
    editingCartLineId,
    clearEditingCartLine,
    saveCatalogProduct,
    deleteCatalogProduct,
    isFollowingProduct,
    toggleFollowProduct,
    switchRole,
    openSubView,
    setActiveTab,
    triggerActionGuide,
    isOnline,
    registerRetryAction,
    showToast,
  } = useSeloo();

  const [linkInput, setLinkInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Dedicated Marketer SHEIN Web Browse Mode (replaces "Add to Cart" with "Add to Yemen Seloo Catalog")
  const [marketerBrowseMode, setMarketerBrowseMode] = useState<boolean>(() => {
    try {
      if (window.sessionStorage.getItem('seloo_marketer_shein_browser') === '1') {
        window.sessionStorage.removeItem('seloo_marketer_shein_browser');
        return true;
      }
    } catch {
      // ignore
    }
    return isMarketer;
  });

  // Marketer Studio state (SHEIN -> Catalog directly with North/South/USD conversion)
  const [studioOpen, setStudioOpen] = useState(false);
  const [mkLink, setMkLink] = useState('');
  const [mkGoodsId, setMkGoodsId] = useState('');
  const [mkTitle, setMkTitle] = useState('');
  const [mkBaseSar, setMkBaseSar] = useState('68');
  const [mkMarginSar, setMkMarginSar] = useState('0');
  const [mkRegion, setMkRegion] = useState<AppCurrency>(currency === 'sar' ? 'south' : currency);
  const [mkCategory, setMkCategory] = useState('فساتين');
  const [mkBadge, setMkBadge] = useState('الأكثر طلباً');
  const [mkPromoHeadline, setMkPromoHeadline] = useState('');
  const [mkColors, setMkColors] = useState('أسود، بيج، أبيض');
  const [mkSizes, setMkSizes] = useState('S، M، L، XL');
  const [mkNonRefundable, setMkNonRefundable] = useState(false);
  const [mkImage, setMkImage] = useState('/assets/images/catalog/blazer_set.jpg');
  const [copiedPromoId, setCopiedPromoId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Selected product modal for choosing color / size / qty (or direct Catalog publish in Marketer Browse Mode)
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [pickedColor, setPickedColor] = useState('');
  const [pickedSize, setPickedSize] = useState('');
  const [pickedQty, setPickedQty] = useState(1);
  const [pickerBaseSar, setPickerBaseSar] = useState('');
  const [pickerMarginSar, setPickerMarginSar] = useState('0');
  const [pickerRegion, setPickerRegion] = useState<AppCurrency>('south');
  const [pickerCategory, setPickerCategory] = useState('فساتين');

  // Manual product entry state (or extracted from pasted SHEIN link)
  const [manualGoodsId, setManualGoodsId] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualPriceSar, setManualPriceSar] = useState('');
  const [manualColor, setManualColor] = useState('');
  const [manualSize, setManualSize] = useState('');
  const [manualQty, setManualQty] = useState(1);
  const [manualUrl, setManualUrl] = useState('');
  const [manualImageUrl, setManualImageUrl] = useState('');
  const [manualNonRefundable, setManualNonRefundable] = useState(false);

  useEffect(() => {
    if (isMarketer) {
      setStudioOpen(true);
      setMarketerBrowseMode(true);
    }
  }, [isMarketer]);

  const [batchQueue, setBatchQueue] = useState<SheinBatchQueueItem[]>(() => {
    try {
      const raw = window.sessionStorage.getItem('seloo_shein_batch_queue');
      if (raw) {
        const parsed = JSON.parse(raw) as SheinBatchQueueItem[];
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [batchLabel, setBatchLabel] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('seloo_shein_batch_label') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    const onEnable = () => setMarketerBrowseMode(true);
    const onQueue = (ev: Event) => {
      const detail = (ev as CustomEvent<{ items?: SheinBatchQueueItem[]; label?: string }>).detail;
      if (detail?.items && Array.isArray(detail.items)) {
        setBatchQueue(detail.items);
        setBatchLabel(detail.label || 'دفعة تقسيم الكوبون');
      } else {
        try {
          const raw = window.sessionStorage.getItem('seloo_shein_batch_queue');
          if (raw) setBatchQueue(JSON.parse(raw) as SheinBatchQueueItem[]);
          setBatchLabel(window.sessionStorage.getItem('seloo_shein_batch_label') || 'دفعة تقسيم الكوبون');
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('seloo:marketer-browse', onEnable);
    window.addEventListener('seloo:shein-batch-queue', onQueue);
    return () => {
      window.removeEventListener('seloo:marketer-browse', onEnable);
      window.removeEventListener('seloo:shein-batch-queue', onQueue);
    };
  }, []);

  const editingItem = useMemo(
    () => cartItems.find((x) => x.lineId === editingCartLineId) || null,
    [cartItems, editingCartLineId],
  );

  useEffect(() => {
    if (editingItem) {
      setManualGoodsId(editingItem.goodsId);
      setManualTitle(editingItem.title);
      setManualPriceSar(String(editingItem.sourcePrice));
      setManualColor(editingItem.color);
      setManualSize(editingItem.size);
      setManualQty(editingItem.quantity);
      setManualUrl(editingItem.sourceUrl);
      setManualImageUrl(editingItem.imageUrl);
      setManualNonRefundable(Boolean(editingItem.nonRefundable));
      setManualOpen(true);
    }
  }, [editingItem]);

  const previewProducts = useMemo(() => {
    const activeList = catalog.filter((p) => p.active);
    const manualOrRecent = [...activeList].sort((a, b) => {
      const ta = a.addedAt ? new Date(a.addedAt).getTime() : 0;
      const tb = b.addedAt ? new Date(b.addedAt).getTime() : 0;
      return tb - ta;
    });
    return manualOrRecent.slice(0, 4);
  }, [catalog]);

  const rate = rateForCurrency(currency, settings);

  // Marketer instant conversion preview
  const mkBaseNum = Math.max(0, Number(mkBaseSar) || 0);
  const mkMarginNum = Math.max(0, Number(mkMarginSar) || 0);
  const mkFinalSar = roundMoney(mkBaseNum + mkMarginNum, 'sar');
  const mkActiveRate = rateForCurrency(mkRegion, settings);
  const mkFinalLocal = roundMoney(mkFinalSar * mkActiveRate, mkRegion);

  const analyzeSheinInput = async (overrideInput?: string) => {
    const raw = (overrideInput ?? linkInput).trim();
    if (!raw) {
      showToast('الصق رابط منتج SHEIN (مثل ...-p-123456.html) أو رمز المنتج الرقمي', 'error');
      return;
    }
    if (overrideInput) setLinkInput(raw);
    if (!isOnline) {
      registerRetryAction('جلب منتج SHEIN', () => analyzeSheinInput(raw));
      showToast('لا يوجد اتصال بالإنترنت — أعد المحاولة فور عودة الاتصال', 'error');
      return;
    }
    triggerActionGuide('import_shein_link');
    setLinkLoading(true);
    try {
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
      if (res.ok && data.ok && data.product && data.product.goodsId) {
        const gid = data.product.goodsId;
        const resolvedTitle =
          data.product.titleAr || data.product.title || `منتج SHEIN #${gid}`;
        const resolvedPrice =
          data.product.priceSar && data.product.priceSar > 0 ? data.product.priceSar : 65;
        const resolvedUrl =
          data.product.productUrl || `https://m.shein.com/ar/pdsearch/${gid}/`;
        const classified = classifyImportedProduct(resolvedTitle, resolvedUrl, mkCategory);
        const drafted: CatalogProduct = {
          goodsId: gid,
          titleAr: resolvedTitle,
          categoryAr: classified.categoryAr,
          brandName: classified.brandName,
          priceSar: resolvedPrice,
          variantPrices: data.product.variantPrices,
          imageUrl: data.product.imageUrl || '/assets/images/catalog/dress.jpg',
          colors:
            data.product.colors && data.product.colors.length > 0
              ? data.product.colors
              : ['أسود', 'بيج'],
          sizes:
            data.product.sizes && data.product.sizes.length > 0
              ? data.product.sizes
              : ['S', 'M', 'L'],
          productUrl: resolvedUrl,
          isManual: true,
          active: true,
        };
        openProductPicker(drafted);
        setLinkInput('');
        showToast(
          marketerBrowseMode
            ? `تم جلب بيانات #${gid} — راجع السعر واضغط «إضافة إلى كتالوج يمن سيلو»`
            : `تم جلب بيانات #${gid} من SHEIN بنجاح ✓`,
          'success',
        );
        return;
      }
    } catch {
      // fallback to local URL parser below
    } finally {
      setLinkLoading(false);
    }

    const parsed = parseSheinProductUrl(raw);
    if (!parsed) {
      showToast('الصق رابط منتج SHEIN (مثل ...-p-123456.html) أو رمز المنتج الرقمي', 'error');
      return;
    }
    const match = catalog.find((c) => c.goodsId === parsed.goodsId);
    if (match) {
      openProductPicker(match);
      setLinkInput('');
      return;
    }
    setManualGoodsId(parsed.goodsId);
    setManualTitle(parsed.suggestedTitle);
    setManualUrl(parsed.productUrl);
    setManualPriceSar('65');
    setManualOpen(true);
    setLinkInput('');
    showToast(
      marketerBrowseMode
        ? `تم استخراج رمز المنتج #${parsed.goodsId} — أكد البيانات لنشره في كتالوج يمن سيلو`
        : `تم استخراج رمز المنتج #${parsed.goodsId} — أكد السعر والمقاس وأضفه للسلة`,
      'info',
    );
  };

  const handleMarketerExtractLink = async () => {
    const raw = mkLink.trim();
    if (!raw) {
      showToast('الصق رابط SHEIN أو رمز Goods ID صحيح أولاً', 'error');
      return;
    }
    if (!isOnline) {
      registerRetryAction('سحب بيانات منتج للمسوّق', () => handleMarketerExtractLink());
      showToast('لا يوجد اتصال بالإنترنت لسحب البيانات من الخادم', 'error');
      return;
    }
    try {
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
      if (res.ok && data.ok && data.product) {
        if (data.product.goodsId) setMkGoodsId(data.product.goodsId);
        const t = data.product.titleAr || data.product.title;
        if (t) {
          setMkTitle(t);
          const classified = classifyImportedProduct(
            t,
            data.product.productUrl || raw,
            mkCategory,
          );
          setMkCategory(classified.categoryAr);
        }
        if (data.product.priceSar && data.product.priceSar > 0) {
          setMkBaseSar(String(data.product.priceSar));
        }
        if (data.product.imageUrl) setMkImage(data.product.imageUrl);
        if (data.product.colors?.length) setMkColors(data.product.colors.join('، '));
        if (data.product.sizes?.length) setMkSizes(data.product.sizes.join('، '));
        showToast(`تم سحب بيانات وصورة المنتج #${data.product.goodsId || ''} من SHEIN ✓`, 'success');
        return;
      }
    } catch {
      // fallback below
    }
    const parsed = parseSheinProductUrl(raw);
    if (!parsed) {
      showToast('الصق رابط SHEIN أو رمز Goods ID صحيح أولاً', 'error');
      return;
    }
    setMkGoodsId(parsed.goodsId);
    if (!mkTitle.trim()) {
      setMkTitle(parsed.suggestedTitle);
    }
    showToast(`تم سحب بيانات المنتج #${parsed.goodsId} للاستوديو`, 'info');
  };

  const handleMarketerPublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mkTitle.trim() || mkFinalSar <= 0) {
      showToast('أدخل اسم القطعة وسعراً صحيحاً بالريال السعودي', 'error');
      return;
    }
    const gid = mkGoodsId.trim() || String(Date.now()).slice(-8);
    const colors = mkColors
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const sizes = mkSizes
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const resolvedUrl = mkLink.trim() || `https://m.shein.com/ar/pdsearch/${gid}/`;
    const classified = classifyImportedProduct(mkTitle.trim(), resolvedUrl, mkCategory);
    saveCatalogProduct({
      goodsId: gid,
      titleAr: mkTitle.trim(),
      categoryAr: mkCategory || classified.categoryAr,
      brandName: classified.brandName,
      priceSar: mkFinalSar,
      imageUrl: mkImage.trim() || '/assets/images/catalog/dress.jpg',
      colors: colors.length > 0 ? colors : ['أسود', 'بيج'],
      sizes: sizes.length > 0 ? sizes : ['S', 'M', 'L'],
      productUrl: resolvedUrl,
      isManual: true,
      active: true,
      pricingRegion: mkRegion,
      exchangeRateUsed: mkActiveRate,
      publishedLocalPrice: mkFinalLocal,
      marketerMarginSar: mkMarginNum,
      badgeAr: mkBadge || undefined,
      addedByName: `${user.firstName} ${user.lastName}`.trim() || 'مسوّق يمن سيلو',
      addedAt: new Date().toISOString(),
      nonRefundable: mkNonRefundable,
    });

    setMkLink('');
    setMkGoodsId('');
    setMkTitle('');
    setMkNonRefundable(false);
  };

  const handleCopyProductPromo = (p: CatalogProduct) => {
    const prodLocal = p.priceSar * rate;
    const text = [
      `✨ *${p.titleAr}*`,
      p.badgeAr ? `🏷️ ${p.badgeAr}` : '',
      `💰 السعر: ${formatMoney(prodLocal, currency)}${
        currency !== 'sar' ? ` (${p.priceSar.toFixed(2)} ر.س)` : ''
      }`,
      `🎨 الألوان: ${p.colors.join('، ')}`,
      `📏 المقاسات: ${p.sizes.join('، ')}`,
      `🔗 ${p.productUrl}`,
      'اطلب الآن عبر تطبيق يمن سيلو!',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(text);
    setCopiedPromoId(p.goodsId);
    showToast('تم نسخ منشور المنتج للواتساب ✓', 'success');
    setTimeout(() => setCopiedPromoId(null), 1800);
  };

  const openProductPicker = (p: CatalogProduct) => {
    setSelectedProduct(p);
    setPickedColor(p.colors[0] || '');
    setPickedSize(p.sizes[0] || '');
    setPickedQty(1);
    setPickerBaseSar(String(p.priceSar));
    setPickerMarginSar(String(p.marketerMarginSar ?? (Number(mkMarginSar) || 0)));
    setPickerRegion(p.pricingRegion || mkRegion);
    setPickerCategory(p.categoryAr || mkCategory);
  };

  const handleConfirmProductPicker = () => {
    if (!selectedProduct) return;
    const pickedVariantPrice =
      pickedSize && selectedProduct.variantPrices?.[pickedSize]
        ? selectedProduct.variantPrices[pickedSize]
        : selectedProduct.priceSar;

    if (marketerBrowseMode && !editingItem) {
      const baseVal = Math.max(1, Number(pickerBaseSar) || pickedVariantPrice);
      const marginVal = Math.max(0, Number(pickerMarginSar) || 0);
      const finalSar = roundMoney(baseVal + marginVal, 'sar');
      const rRate = rateForCurrency(pickerRegion, settings);
      const classified = classifyImportedProduct(
        selectedProduct.titleAr,
        selectedProduct.productUrl,
        pickerCategory || selectedProduct.categoryAr || 'فساتين',
      );
      saveCatalogProduct({
        goodsId: selectedProduct.goodsId,
        titleAr: selectedProduct.titleAr,
        categoryAr: pickerCategory || classified.categoryAr,
        brandName: selectedProduct.brandName || classified.brandName,
        priceSar: finalSar,
        variantPrices: selectedProduct.variantPrices,
        imageUrl: selectedProduct.imageUrl || '/assets/images/catalog/dress.jpg',
        colors: selectedProduct.colors?.length ? selectedProduct.colors : [pickedColor || 'أسود'],
        sizes: selectedProduct.sizes?.length ? selectedProduct.sizes : [pickedSize || 'M'],
        productUrl: selectedProduct.productUrl,
        isManual: true,
        active: true,
        pricingRegion: pickerRegion,
        exchangeRateUsed: rRate,
        publishedLocalPrice: roundMoney(finalSar * rRate, pickerRegion),
        marketerMarginSar: marginVal,
        badgeAr: selectedProduct.badgeAr || mkBadge || 'اختيار المسوّق',
        promoHeadlineAr: selectedProduct.promoHeadlineAr || mkPromoHeadline.trim() || undefined,
        addedByName: `${user.firstName} ${user.lastName}`.trim() || 'مسوّق يمن سيلو',
        addedAt: new Date().toISOString(),
        nonRefundable: selectedProduct.nonRefundable,
      });
      setSelectedProduct(null);
      return;
    }

    addToCart({
      goodsId: selectedProduct.goodsId,
      title: selectedProduct.titleAr,
      imageUrl: selectedProduct.imageUrl,
      sourceUrl: selectedProduct.productUrl,
      sourcePrice: pickedVariantPrice,
      quantity: pickedQty,
      color: pickedColor,
      size: pickedSize,
      nonRefundable: selectedProduct.nonRefundable,
      variantPrices: selectedProduct.variantPrices,
    });
    setSelectedProduct(null);
    triggerActionGuide('add_to_cart');
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(manualPriceSar);
    if (!manualTitle.trim() || !Number.isFinite(price) || price <= 0) {
      showToast('أدخل اسم المنتج وسعراً صحيحاً بالريال السعودي', 'error');
      return;
    }
    const gid = manualGoodsId.trim() || String(Date.now()).slice(-8);

    if (marketerBrowseMode && !editingItem) {
      const marginVal = Math.max(0, Number(mkMarginSar) || 0);
      const finalSar = roundMoney(price + marginVal, 'sar');
      const rRate = rateForCurrency(mkRegion, settings);
      const resolvedUrl = manualUrl.trim() || `https://m.shein.com/ar/pdsearch/${gid}/`;
      const classified = classifyImportedProduct(manualTitle.trim(), resolvedUrl, mkCategory);
      saveCatalogProduct({
        goodsId: gid,
        titleAr: manualTitle.trim(),
        categoryAr: mkCategory || classified.categoryAr,
        brandName: classified.brandName,
        priceSar: finalSar,
        imageUrl: manualImageUrl.trim() || '/assets/images/catalog/dress.jpg',
        colors: manualColor.trim()
          ? manualColor
              .split(/[،,]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : ['أسود', 'بيج'],
        sizes: manualSize.trim()
          ? manualSize
              .split(/[،,]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : ['S', 'M', 'L'],
        productUrl: resolvedUrl,
        isManual: true,
        active: true,
        pricingRegion: mkRegion,
        exchangeRateUsed: rRate,
        publishedLocalPrice: roundMoney(finalSar * rRate, mkRegion),
        marketerMarginSar: marginVal,
        badgeAr: mkBadge || 'اختيار المسوّق',
        promoHeadlineAr: mkPromoHeadline.trim() || undefined,
        addedByName: `${user.firstName} ${user.lastName}`.trim() || 'مسوّق يمن سيلو',
        addedAt: new Date().toISOString(),
        nonRefundable: manualNonRefundable,
      });
    } else {
      addToCart({
        goodsId: gid,
        title: manualTitle.trim(),
        imageUrl: manualImageUrl.trim(),
        sourceUrl: manualUrl.trim() || `https://m.shein.com/ar/pdsearch/${gid}/`,
        sourcePrice: price,
        quantity: manualQty,
        color: manualColor.trim(),
        size: manualSize.trim(),
        nonRefundable: manualNonRefundable,
      });
      triggerActionGuide('add_to_cart');
    }

    setManualOpen(false);
    setManualGoodsId('');
    setManualTitle('');
    setManualPriceSar('');
    setManualColor('');
    setManualSize('');
    setManualQty(1);
    setManualUrl('');
    setManualImageUrl('');
    setManualNonRefundable(false);
  };

  const inputClass =
    'rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]';

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 space-y-5">
      {/* Separation & Marketer Browse Mode Switcher Banner */}
      <div className="space-y-3 rounded-2xl border border-[#E9D5FF] bg-gradient-to-l from-[#FAF7FF] to-white px-4 py-3.5 dark:border-[#342370] dark:from-[#1B1536] dark:to-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-black text-[#5B21B6] dark:text-[#DDD6FE]">
              {marketerBrowseMode
                ? 'صفحة شي إن ويب الخاصة بالمسوّق — الاستيراد المباشر لكتالوج يمن سيلو'
                : 'واجهة التسوق والاستيراد المباشر من SHEIN'}
            </div>
            <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
              {marketerBrowseMode
                ? 'أي قطعة تستوردها أو تختارها هنا تُنشر مباشرة في كتالوج يمن سيلو بدلاً من إضافتها لسلة التسوق.'
                : 'الصق روابط شي إن أو أضف قطعك يدوياً. لمنتجات يمن سيلو المختارة تصفح الكتالوج المستقل.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#7C3AED] px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>الانتقال لكتالوج يمن سيلو</span>
          </button>
        </div>

        {(isMarketer || isStaff || marketerBrowseMode) && (
          <div className="grid grid-cols-1 gap-2 border-t border-[#E9D5FF] pt-2.5 sm:grid-cols-2 dark:border-[#2D2354]">
            <button
              type="button"
              onClick={() => setMarketerBrowseMode(true)}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                marketerBrowseMode
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'border border-[#E9D5FF] bg-white text-[#5B21B6] hover:bg-[#FAF7FF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]'
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" />
              <span>وضع تصفح المسوّق (إضافة إلى كتالوج يمن)</span>
            </button>
            <button
              type="button"
              onClick={() => setMarketerBrowseMode(false)}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                !marketerBrowseMode
                  ? 'bg-[#7C3AED] text-white shadow-xs dark:bg-[#5B2EFF]'
                  : 'border border-[#E9D5FF] bg-white text-[#5B21B6] hover:bg-[#FAF7FF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>وضع العميل (إضافة إلى سلة يمن سيلو)</span>
            </button>
          </div>
        )}
      </div>

      {/* Way 2 Coupon Splitter -> Built-in SHEIN Purchasing Batch Queue */}
      {batchQueue.length > 0 && (
        <div className="rounded-2xl border-2 border-[#7C3AED] bg-gradient-to-br from-[#F3E8FF] to-white p-4 shadow-sm space-y-3 dark:border-[#6D47FF] dark:from-[#211746] dark:to-[#130F24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-[#7C3AED] dark:text-[#C4B5FD]" />
                <span className="text-xs font-black text-[#5B21B6] dark:text-[#DDD6FE]">
                  {batchLabel || 'دفعة تقسيم الكوبون — الإضافة لحساب المشتريات في SHEIN'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                تم تجهيز {batchQueue.filter((b) => b.addedToShein).length} من {batchQueue.length} أصناف · افتح كل قطعة في SHEIN أو أضفها للسلة بضغطة واحدة
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  batchQueue.forEach((b) => {
                    addToCart({
                      goodsId: b.goodsId,
                      title: b.title,
                      imageUrl: b.imageUrl || '',
                      sourceUrl: b.productUrl,
                      sourcePrice: b.unitPriceSar,
                      quantity: b.qty,
                      color: b.color || '',
                      size: b.size || '',
                    });
                  });
                  showToast(`تمت إضافة ${batchQueue.length} أصناف من الدفعة إلى سلة يمن سيلو ✓`, 'success');
                }}
                className="rounded-xl bg-[#7C3AED] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
              >
                إضافة الكل لسلة يمن سيلو
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatchQueue([]);
                  try {
                    window.sessionStorage.removeItem('seloo_shein_batch_queue');
                    window.sessionStorage.removeItem('seloo_shein_batch_label');
                  } catch {
                    // ignore
                  }
                }}
                className="rounded-xl border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
              >
                إنهاء الدفعة
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {batchQueue.map((item, idx) => (
              <div
                key={`${item.goodsId}_${idx}`}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-xs ${
                  item.addedToShein
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/30'
                    : 'border-[#E9D5FF] bg-white dark:border-[#2D2354] dark:bg-[#1B1536]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {idx + 1}. {item.title}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                    <span>الكمية: {item.qty}</span>
                    {item.color && <span>اللون: {item.color}</span>}
                    {item.size && <span>المقاس: {item.size}</span>}
                    <span className="font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
                      {item.unitPriceSar.toFixed(2)} ر.س
                    </span>
                    {item.orderNo && <span>طلب #{item.orderNo}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href={item.productUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const next = batchQueue.map((q, qIdx) =>
                        qIdx === idx ? { ...q, addedToShein: true } : q,
                      );
                      setBatchQueue(next);
                      try {
                        window.sessionStorage.setItem('seloo_shein_batch_queue', JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{item.addedToShein ? 'فُتح ✓' : 'أضف لسلة شي إن'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const next = batchQueue.map((q, qIdx) =>
                        qIdx === idx ? { ...q, addedToShein: !q.addedToShein } : q,
                      );
                      setBatchQueue(next);
                      try {
                        window.sessionStorage.setItem('seloo_shein_batch_queue', JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold ${
                      item.addedToShein
                        ? 'border-emerald-400 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-[#342370] dark:bg-[#130F24] dark:text-[#A79CC8]'
                    }`}
                  >
                    {item.addedToShein ? 'تم ✓' : 'تحديد'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editingItem && (
        <div className="flex items-center justify-between rounded-2xl border border-[#7C3AED] bg-[#FAF7FF] px-4 py-3 dark:border-[#5B2EFF] dark:bg-[#211746]">
          <div className="text-sm font-bold text-[#5B21B6] dark:text-[#DDD6FE]">
            جاري تعديل المنتج: {editingItem.title}
          </div>
          <button
            type="button"
            onClick={() => {
              clearEditingCartLine();
              setManualOpen(false);
            }}
            className="rounded-lg border border-[#E9D5FF] bg-white px-3 py-1 text-xs font-bold text-[#7C3AED] dark:border-[#43337D] dark:bg-[#130F24] dark:text-[#A78BFA]"
          >
            إلغاء التعديل
          </button>
        </div>
      )}

      {/* Quick Marketer Role Bar / Marketer Studio Entry */}
      {isMarketer ? (
        <div className="rounded-2xl border border-[#7C3AED]/40 bg-gradient-to-br from-[#FAF7FF] to-white p-4 shadow-xs dark:border-[#5B2EFF]/50 dark:from-[#1B1536] dark:to-[#130F24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C3AED] text-white dark:bg-[#5B2EFF]">
                <Megaphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                  استوديو المسوّق — مشاركة من SHEIN إلى كتالوج يمن سيلو
                </h2>
                <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                  استورد القطعة مباشرة، واختر تسعير الجنوب أو الشمال ليُضرب فوراً بسعر الصرف المعتمد
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStudioOpen((v) => !v)}
                className="rounded-xl border border-[#E9D5FF] bg-white px-3 py-1.5 text-xs font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
              >
                {studioOpen ? 'طي الاستوديو' : 'فتح الاستوديو'}
              </button>
              <button
                type="button"
                onClick={() => openSubView('admin')}
                className="rounded-xl bg-[#7C3AED] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
              >
                لوحة المسوّق
              </button>
            </div>
          </div>

          {studioOpen && (
            <form onSubmit={handleMarketerPublish} className="mt-4 space-y-3 border-t border-[#E9D5FF] pt-4 dark:border-[#2D2354]">
              {/* Preset SHEIN examples for instant demo */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                  تجربة سريعة من شي إن:
                </span>
                {SAMPLE_SHEIN_LINKS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      const parsed = parseSheinProductUrl(sample.url);
                      setMkLink(sample.url);
                      setMkGoodsId(parsed?.goodsId || '');
                      setMkTitle(sample.title);
                      setMkBaseSar(sample.priceSar);
                      setMkCategory(sample.category);
                      setMkImage(sample.image);
                    }}
                    className="rounded-lg border border-[#E9D5FF] bg-white px-2.5 py-1 text-[11px] font-bold text-[#7C3AED] hover:bg-[#FAF7FF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                  >
                    + {sample.label}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={mkLink}
                  onChange={(e) => setMkLink(e.target.value)}
                  placeholder="الصق رابط منتج SHEIN لمشاركته في الكتالوج..."
                  dir="ltr"
                  className={`flex-1 ${inputClass}`}
                />
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={handleMarketerExtractLink}
                  className="shrink-0 rounded-xl border border-[#7C3AED] bg-white px-3.5 py-2 text-xs font-extrabold text-[#7C3AED] hover:bg-[#FAF7FF] disabled:opacity-50 disabled:cursor-not-allowed dark:border-[#5B2EFF] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                >
                  {isOnline ? 'سحب من شي إن' : 'بلا إنترنت'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="text"
                  value={mkTitle}
                  onChange={(e) => setMkTitle(e.target.value)}
                  placeholder="اسم القطعة في الكتالوج *"
                  required
                  className={`${inputClass} sm:col-span-2`}
                />
                <input
                  type="text"
                  value={mkGoodsId}
                  onChange={(e) => setMkGoodsId(e.target.value)}
                  placeholder="Goods ID (تلقائي)"
                  className={inputClass}
                />
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    سعر شي إن الأصلي (SAR)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    value={mkBaseSar}
                    onChange={(e) => setMkBaseSar(e.target.value)}
                    className={`w-full ${inputClass}`}
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    هامش/ربح المسوّق (SAR اختياري)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={mkMarginSar}
                    onChange={(e) => setMkMarginSar(e.target.value)}
                    className={`w-full ${inputClass}`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    التصنيف والشارة
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={mkCategory}
                      onChange={(e) => setMkCategory(e.target.value)}
                      className={`flex-1 ${inputClass}`}
                    >
                      {CATALOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={mkBadge}
                      onChange={(e) => setMkBadge(e.target.value)}
                      className={`flex-1 ${inputClass}`}
                    >
                      {BADGE_OPTIONS.map((b) => (
                        <option key={b || 'none'} value={b}>
                          {b || 'بدون شارة'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  type="text"
                  value={mkColors}
                  onChange={(e) => setMkColors(e.target.value)}
                  placeholder="الألوان (افصل بفاصلة)"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={mkSizes}
                  onChange={(e) => setMkSizes(e.target.value)}
                  placeholder="المقاسات (افصل بفاصلة)"
                  className={inputClass}
                />
                <input
                  type="url"
                  value={mkImage}
                  onChange={(e) => setMkImage(e.target.value)}
                  placeholder="رابط صورة المنتج"
                  dir="ltr"
                  className={inputClass}
                />
              </div>

              {/* Instant North / South Multiplier */}
              <div className="rounded-xl border border-[#E9D5FF] bg-white p-3 space-y-2.5 dark:border-[#342370] dark:bg-[#130F24]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                    <Globe className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
                    اختر منطقة التسعير (يُضرب السعر مباشرة بسعر الصرف):
                  </span>
                  <span className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                    الإجمالي بالريال السعودي: {mkFinalSar.toFixed(2)} SAR
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(['south', 'north', 'usd', 'sar'] as AppCurrency[]).map((reg) => {
                    const active = mkRegion === reg;
                    const rRate = rateForCurrency(reg, settings);
                    const val = roundMoney(mkFinalSar * rRate, reg);
                    return (
                      <button
                        key={reg}
                        type="button"
                        onClick={() => setMkRegion(reg)}
                        className={`rounded-xl border p-2.5 text-right transition ${
                          active
                            ? 'border-[#7C3AED] bg-[#FAF7FF] ring-1 ring-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#211746] dark:ring-[#5B2EFF]'
                            : 'border-[#E6EAE8] bg-white hover:bg-gray-50 dark:border-[#2D2354] dark:bg-[#1B1536]'
                        }`}
                      >
                        <div className="text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
                          {CURRENCY_META[reg].labelAr}{' '}
                          {reg === 'usd'
                            ? `(÷${settings.sarPerUsd})`
                            : `(×${rRate})`}
                        </div>
                        <div className="mt-1 text-sm font-black text-[#7C3AED] tabular-nums dark:text-[#C4B5FD]">
                          {formatMoney(val, reg)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs font-bold text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                <input
                  type="checkbox"
                  checked={mkNonRefundable}
                  onChange={(e) => setMkNonRefundable(e.target.checked)}
                  className="h-4 w-4 accent-amber-600"
                />
                <span>تمييز القطعة كـ «غير قابلة للاسترجاع أو الاستبدال» (مثل الإكسسوارات والملابس الداخلية)</span>
              </label>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#7C3AED] py-3 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D47FF]"
              >
                <Sparkles className="h-4 w-4" />
                اعتماد التسعير ({formatMoney(mkFinalLocal, mkRegion)}) ونشر في كتالوج يمن سيلو
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] px-4 py-2.5 dark:border-[#342370] dark:bg-[#1B1536]">
          <div className="text-xs font-bold text-[#5B21B6] dark:text-[#DDD6FE]">
            هل تريد تجربة مشاركة المنتجات من SHEIN وتسعيرها للشمال/الجنوب فوراً؟
          </div>
          <button
            type="button"
            onClick={() => {
              switchRole('marketer');
              setStudioOpen(true);
            }}
            className="rounded-xl bg-[#7C3AED] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
          >
            فتح وضع المسوّق للمعاينة
          </button>
        </div>
      )}

      {/* Quick Marketer Browse Settings + SHEIN Web Categories Portal */}
      {marketerBrowseMode && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-4 space-y-3 dark:border-emerald-800/60 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black text-emerald-900 dark:text-emerald-200">
                أدوات تصفح شي إن ويب للمسوّق
              </h3>
              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                تصفح أقسام SHEIN ثم انسخ رابط القطعة وألصقه بالأسفل لإضافتها فوراً لكتالوج يمن سيلو بهامش ربحك
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'فساتين شي إن', url: 'https://m.shein.com/ar/Women-Dresses-c-1727.html' },
                { label: 'حقائب نسائية', url: 'https://m.shein.com/ar/Bags-c-1764.html' },
                { label: 'أحذية', url: 'https://m.shein.com/ar/Women-Shoes-c-1745.html' },
                { label: 'الأكثر مبيعاً', url: 'https://m.shein.com/ar/hot-sale.html' },
              ].map((portal) => (
                <a
                  key={portal.label}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-[#130F24] dark:text-emerald-300"
                >
                  <ExternalLink className="h-3 w-3" />
                  {portal.label}
                </a>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                هامش المسوّق الافتراضي (SAR)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={mkMarginSar}
                onChange={(e) => setMkMarginSar(e.target.value)}
                className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                منطقة التسعير
              </label>
              <select
                value={mkRegion}
                onChange={(e) => setMkRegion(e.target.value as AppCurrency)}
                className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
              >
                <option value="south">يمني جنوب</option>
                <option value="north">يمني شمال</option>
                <option value="sar">سعودي (SAR)</option>
                <option value="usd">دولار ($)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                تصنيف النشر
              </label>
              <select
                value={mkCategory}
                onChange={(e) => setMkCategory(e.target.value)}
                className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
              >
                {CATALOG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                عنوان ترويجي مختصر
              </label>
              <input
                type="text"
                value={mkPromoHeadline}
                onChange={(e) => setMkPromoHeadline(e.target.value)}
                placeholder="اختياري..."
                className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
              />
            </div>
          </div>
        </div>
      )}

      {/* SHEIN Link Importer & Direct Browser Link */}
      <div className="rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
              {marketerBrowseMode
                ? 'استيراد قطعة من SHEIN إلى كتالوج يمن سيلو مباشرة'
                : 'استيراد منتج من SHEIN مباشرة إلى سلتك'}
            </h2>
            <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#A79CC8]">
              الصق رابط أي منتج من تطبيق أو موقع شي إن، أو أدخل رقم المنتج (Goods ID)
            </p>
          </div>
          <a
            href={SELOO_CONFIG.sheinHomeAr}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-2 text-xs font-bold text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#43337D] dark:bg-[#211746] dark:text-[#C4B5FD]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            فتح موقع SHEIN
          </a>
        </div>

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-[#8E82B3]" />
            <input
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://m.shein.com/ar/...-p-12345678.html أو 10000001"
              className="w-full rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 py-2.5 pr-9 pl-10 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:focus:bg-[#1B1536]"
              dir="ltr"
            />
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              title="مسح باركود القطعة بالكاميرا"
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#7C3AED] hover:bg-[#FAF7FF] dark:text-[#C4B5FD] dark:hover:bg-[#2D2354]"
            >
              <QrCode className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            disabled={linkLoading || !isOnline}
            onClick={() => void analyzeSheinInput()}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold text-white transition disabled:opacity-55 disabled:cursor-not-allowed ${
              marketerBrowseMode
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-[#7C3AED] hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D47FF]'
            }`}
          >
            {linkLoading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>
              {!isOnline
                ? 'بلا إنترنت'
                : marketerBrowseMode
                ? 'جلب وإضافة للكتالوج'
                : 'جلب المنتج'}
            </span>
          </button>
        </div>

        <div className="mt-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              const next = !manualOpen;
              setManualOpen(next);
              if (next) triggerActionGuide('manual_product');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
          >
            <Plus className="h-3.5 w-3.5" />
            {manualOpen
              ? 'إخفاء الإدخال اليدوي'
              : marketerBrowseMode
              ? 'إدخال قطعة يدوياً ونشرها في كتالوج يمن سيلو'
              : 'إضافة منتج يدوياً (بالسعر والوصف)'}
          </button>
          <span className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
            الأسعار تُحوّل تلقائياً حسب منطقتك
          </span>
        </div>

        {manualOpen && (
          <form
            onSubmit={handleManualSubmit}
            className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3.5 sm:grid-cols-2 dark:border-[#342370] dark:bg-[#1B1536]"
          >
            <input
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="اسم / وصف المنتج *"
              required
              className={`${inputClass} sm:col-span-2`}
            />
            <input
              type="number"
              step="0.01"
              min="1"
              value={manualPriceSar}
              onChange={(e) => setManualPriceSar(e.target.value)}
              placeholder="السعر في SHEIN بالريال السعودي (SAR) *"
              required
              className={inputClass}
            />
            <input
              type="text"
              value={manualGoodsId}
              onChange={(e) => setManualGoodsId(e.target.value)}
              placeholder="رمز المنتج Goods ID (اختياري)"
              className={inputClass}
            />
            <input
              type="text"
              value={manualColor}
              onChange={(e) => setManualColor(e.target.value)}
              placeholder="اللون (مثال: أسود)"
              className={inputClass}
            />
            <input
              type="text"
              value={manualSize}
              onChange={(e) => setManualSize(e.target.value)}
              placeholder="المقاس (مثال: M أو 40)"
              className={inputClass}
            />
            <input
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="رابط المنتج (اختياري)"
              dir="ltr"
              className={inputClass}
            />
            <label className="sm:col-span-2 flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-bold text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
              <input
                type="checkbox"
                checked={manualNonRefundable}
                onChange={(e) => setManualNonRefundable(e.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              <span>هذه القطعة غير قابلة للاسترجاع في SHEIN (إعلام العميل في السلة والطلب)</span>
            </label>
            <div className="flex items-center gap-2 sm:col-span-2">
              <label className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">الكمية:</label>
              <input
                type="number"
                min={1}
                max={SELOO_CONFIG.maxQuantityPerLine}
                value={manualQty}
                onChange={(e) => setManualQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-center text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#130F24] dark:text-[#F5F3FF]"
              />
              <button
                type="submit"
                className={`flex-1 rounded-xl py-2 text-sm font-bold text-white ${
                  marketerBrowseMode && !editingItem
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-[#7C3AED] hover:bg-[#5B21B6] dark:bg-[#5B2EFF]'
                }`}
              >
                {editingItem
                  ? 'حفظ التعديل'
                  : marketerBrowseMode
                  ? 'إضافة إلى كتالوج يمن سيلو ✓'
                  : 'إضافة إلى سلة يمن سيلو'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Compact Marketer Preview Bridge to Separated Catalog Tab */}
      <div className="space-y-3 rounded-2xl border border-[#E9D5FF] bg-white p-4 shadow-xs dark:border-[#342370] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                أحدث إضافات المسوّقين في كتالوج يمن سيلو
              </h2>
              <p className="text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                مختارات جاهزة بالريال اليمني والدولار — استعرض الكتالوج الكامل من تبويب «الكتالوج»
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1.5 text-xs font-extrabold text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]"
          >
            عرض كامل كتالوج يمن سيلو ({catalog.filter((p) => p.active).length})
          </button>
        </div>

        <div
          className={
            simulatorPhoneMode
              ? 'grid grid-cols-2 gap-2.5'
              : 'grid grid-cols-2 gap-3 sm:grid-cols-4'
          }
        >
          {previewProducts.map((product) => {
            const localPrice = product.priceSar * rate;
            return (
              <div
                key={product.goodsId}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E9D5FF] bg-white shadow-xs transition hover:shadow-md dark:border-[#2D2354] dark:bg-[#1B1536]/60"
              >
                <div className="relative aspect-square w-full overflow-hidden bg-[#FAF7FF] dark:bg-[#1B1536]">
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
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#FAF7FF] to-[#EFE8FF] text-[#7C3AED] dark:from-[#1B1536] dark:to-[#130F24] dark:text-[#A78BFA]">
                      <ShoppingBag className="h-8 w-8 opacity-80" />
                      <span className="text-[10px] font-extrabold opacity-75">
                        #{product.goodsId}
                      </span>
                    </div>
                  )}
                  {product.nonRefundable && (
                    <span className="absolute right-2 top-2 rounded-lg bg-amber-500/95 px-2 py-0.5 text-[9px] font-black text-white shadow-xs">
                      غير قابل للاسترجاع
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-2.5">
                  <div className="line-clamp-2 text-xs font-bold leading-snug text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {product.titleAr}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-[#6B7671] dark:text-[#A79CC8]">
                    <span className="inline-flex items-center gap-1">
                      <Tag className="h-3 w-3" />
                      #{product.goodsId}
                    </span>
                    {product.pricingRegion && (
                      <span className="font-bold text-[#7C3AED] dark:text-[#A78BFA]">
                        {CURRENCY_META[product.pricingRegion]?.labelAr || product.pricingRegion}
                      </span>
                    )}
                  </div>
                  <div className="mt-auto pt-2">
                    <div className="text-sm font-black text-[#7C3AED] tabular-nums dark:text-[#A78BFA]">
                      {formatMoney(localPrice, currency)}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openProductPicker(product)}
                        className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold text-white transition ${
                          marketerBrowseMode
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-[#7C3AED] hover:bg-[#5B21B6] dark:bg-[#5B2EFF]'
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {marketerBrowseMode ? 'إضافة لكتالوج يمن' : 'أضف للسلة'}
                      </button>
                      {isMarketer && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleCopyProductPromo(product)}
                            title="نسخ إعلان واتساب"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] text-[#7C3AED] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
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
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-400"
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
      </div>

      {/* Product Option Picker Modal */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setSelectedProduct(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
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
                  className="h-20 w-20 rounded-xl border border-[#E9D5FF] object-cover dark:border-[#342370]"
                />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#A78BFA]">
                  <ShoppingBag className="h-7 w-7" />
                </div>
              )}
              <div className="flex-1">
                <div className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  {selectedProduct.titleAr}
                </div>
                {(() => {
                  const isMarketerPublish = marketerBrowseMode && !editingItem;
                  const activeVariantSar =
                    (pickedSize && selectedProduct.variantPrices?.[pickedSize]) ||
                    selectedProduct.priceSar;
                  const displayCurrency: AppCurrency = isMarketerPublish ? pickerRegion : currency;
                  const displayRate = isMarketerPublish
                    ? rateForCurrency(pickerRegion, settings)
                    : rate;
                  const displaySar = isMarketerPublish
                    ? roundMoney(
                        Math.max(1, Number(pickerBaseSar) || activeVariantSar) +
                          Math.max(0, Number(pickerMarginSar) || 0),
                        'sar',
                      )
                    : activeVariantSar;
                  return (
                    <>
                      <div className="mt-1 text-base font-black text-[#7C3AED] dark:text-[#A78BFA] tabular-nums">
                        {formatMoney(displaySar * displayRate, displayCurrency)}
                      </div>
                      {displayCurrency !== 'sar' && (
                        <div className="text-xs text-[#6B7671] dark:text-[#A79CC8] tabular-nums">
                          {isMarketerPublish ? 'إجمالي النشر (شامل الهامش)' : 'سعر المصدر للمقاس المختار'}:{' '}
                          {displaySar.toFixed(2)} SAR
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedProduct.colors.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">اللون:</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedProduct.colors.map((c) => {
                    const sw = resolveColorSwatch(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPickedColor(c)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          pickedColor === c
                            ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                            : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#DDD6FE]'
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
                <div className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">المقاس:</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedProduct.sizes.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setPickedSize(s);
                        const vp = selectedProduct.variantPrices?.[s];
                        if (vp && vp > 0) {
                          setPickerBaseSar(String(vp));
                        }
                      }}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        pickedSize === s
                          ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                          : 'border border-[#E9D5FF] bg-[#FAF7FF] text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#DDD6FE]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {marketerBrowseMode && !editingItem ? (
              <div className="mt-4 space-y-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-800/60 dark:bg-emerald-950/25">
                <div className="text-xs font-black text-emerald-900 dark:text-emerald-200">
                  إعدادات النشر المباشر في كتالوج يمن سيلو
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                      سعر شي إن الأصلي (SAR)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      value={pickerBaseSar}
                      onChange={(e) => setPickerBaseSar(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                      هامش المسوّق (SAR)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={pickerMarginSar}
                      onChange={(e) => setPickerMarginSar(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                      عملة العرض للعميل
                    </label>
                    <select
                      value={pickerRegion}
                      onChange={(e) => setPickerRegion(e.target.value as AppCurrency)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    >
                      <option value="south">يمني جنوب</option>
                      <option value="north">يمني شمال</option>
                      <option value="sar">سعودي (SAR)</option>
                      <option value="usd">دولار ($)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold text-emerald-900 dark:text-emerald-300">
                      التصنيف في الكتالوج
                    </label>
                    <select
                      value={pickerCategory}
                      onChange={(e) => setPickerCategory(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs dark:border-emerald-800 dark:bg-[#130F24] dark:text-[#F5F3FF]"
                    >
                      {CATALOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs font-bold text-[#1B1F1D] dark:text-[#F5F3FF]">الكمية:</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPickedQty((q) => Math.max(1, q - 1))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] font-bold text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#A78BFA]"
                  >
                    -
                  </button>
                  <span className="w-6 text-center text-sm font-extrabold dark:text-[#F5F3FF]">
                    {pickedQty}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPickedQty((q) => Math.min(SELOO_CONFIG.maxQuantityPerLine, q + 1))
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E9D5FF] bg-[#FAF7FF] font-bold text-[#7C3AED] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#A78BFA]"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            {/* مشاركة المنتج (نسخ الرابط أو عبر واتساب) + متابعة السعر */}
            {(() => {
              const inCatalog = catalog.some((c) => c.goodsId === selectedProduct.goodsId);
              const shareLink =
                inCatalog && typeof window !== 'undefined' && window.location?.origin
                  ? `${window.location.origin}/?product=${encodeURIComponent(selectedProduct.goodsId)}`
                  : selectedProduct.productUrl ||
                    `https://m.shein.com/ar/pdsearch/${selectedProduct.goodsId}/`;
              const activeSar =
                (pickedSize && selectedProduct.variantPrices?.[pickedSize]) ||
                selectedProduct.priceSar;
              const waText = [
                `✨ شاهد هذا المنتج من متجر يمن سيلو:`,
                `*${selectedProduct.titleAr}*`,
                `💰 السعر: ${formatMoney(activeSar * rate, currency)}${
                  currency !== 'sar' ? ` (${activeSar.toFixed(2)} ر.س)` : ''
                }`,
                `🔗 الرابط: ${shareLink}`,
              ].join('\n');
              return (
                <div className="mt-4 rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] p-3 space-y-2 dark:border-[#342370] dark:bg-[#1B1536]">
                  <div className="flex items-center justify-between text-xs font-extrabold text-[#5B21B6] dark:text-[#DDD6FE]">
                    <span className="inline-flex items-center gap-1.5">
                      <Share2 className="h-3.5 w-3.5" />
                      مشاركة المنتج مع الأصدقاء
                    </span>
                    {inCatalog && (
                      <button
                        type="button"
                        onClick={() => toggleFollowProduct(selectedProduct)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                          isFollowingProduct(selectedProduct.goodsId)
                            ? 'bg-amber-500 text-white'
                            : 'border border-[#E9D5FF] bg-white text-[#5B21B6] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]'
                        }`}
                      >
                        {isFollowingProduct(selectedProduct.goodsId) ? (
                          <BellRing className="h-3 w-3" />
                        ) : (
                          <Bell className="h-3 w-3" />
                        )}
                        <span>
                          {isFollowingProduct(selectedProduct.goodsId) ? 'تتابعه ✓' : 'متابعة السعر'}
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shareLink);
                        setCopiedPromoId(`share_${selectedProduct.goodsId}`);
                        showToast('تم نسخ رابط المنتج ✓', 'success');
                        setTimeout(() => setCopiedPromoId(null), 1800);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E9D5FF] bg-white py-2 text-xs font-bold text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                    >
                      {copiedPromoId === `share_${selectedProduct.goodsId}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedPromoId === `share_${selectedProduct.goodsId}`
                          ? 'تم النسخ ✓'
                          : 'نسخ رابط المنتج'}
                      </span>
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>مشاركة واتساب</span>
                    </a>
                  </div>
                </div>
              );
            })()}

            <button
              type="button"
              onClick={handleConfirmProductPicker}
              className={`mt-4 w-full rounded-xl py-3 text-sm font-extrabold text-white transition ${
                marketerBrowseMode && !editingItem
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-[#7C3AED] hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D47FF]'
              }`}
            >
              {marketerBrowseMode && !editingItem
                ? 'إضافة إلى كتالوج يمن سيلو مباشرة ✓'
                : 'تأكيد الإضافة إلى سلة يمن سيلو'}
            </button>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="مسح باركود منتج SHEIN بالكاميرا"
        subtitle="وجّه الكاميرا نحو باركود القطعة أو رمز QR / Goods ID لجلب بياناتها فوراً"
        onDetected={({ code }) => {
          setScannerOpen(false);
          void analyzeSheinInput(code);
        }}
      />
    </div>
  );
};
