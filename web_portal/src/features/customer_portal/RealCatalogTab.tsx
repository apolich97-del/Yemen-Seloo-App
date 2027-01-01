import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { Plus, RefreshCw, ShoppingBag, Store } from 'lucide-react';
import { T } from '../../config/themeTokens';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  currencyLabelAr,
  formatLocalMoney,
  rateForCurrency,
  type CurrencyRatesConfig,
  type CustomerCartItem,
  type CustomerCurrencyKey,
} from './customerCartStore';

interface CatalogRow {
  id: string;
  goodsId: string;
  titleAr: string;
  categoryAr: string;
  priceSar: number;
  imageUrl: string;
  productUrl: string;
  colors: string[];
  sizes: string[];
  marketerUid: string;
  nonRefundable: boolean;
}

interface LocalInvRow {
  id: string;
  sku: string;
  title: string;
  size: string;
  resalePriceYer: number;
  availableQty: number;
}

interface RealCatalogTabProps {
  currency: CustomerCurrencyKey;
  rates: CurrencyRatesConfig;
  onChangeCurrency: (c: CustomerCurrencyKey) => void;
  onAddToCart: (item: CustomerCartItem) => void;
  onOpenShein: () => void;
}

export const RealCatalogTab: React.FC<RealCatalogTabProps> = ({
  currency,
  rates,
  onChangeCurrency,
  onAddToCart,
  onOpenShein,
}) => {
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [catalog, setCatalog] = useState<CatalogRow[]>([]);
  const [localInv, setLocalInv] = useState<LocalInvRow[]>([]);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);

  const loadAll = useCallback(async (append = false, cursor: QueryDocumentSnapshot | null = null) => {
    const fb = getSparkFirebase();
    if (!fb) {
      setLoading(false);
      return;
    }
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const catQuery = append && cursor
        ? query(
            collection(fb.db, 'catalog'),
            where('active', '==', true),
            orderBy('createdAt', 'desc'),
            startAfter(cursor),
            limit(30),
          )
        : query(
            collection(fb.db, 'catalog'),
            where('active', '==', true),
            orderBy('createdAt', 'desc'),
            limit(30),
          );

      const loadCatalog = async () => {
        try {
          return await getDocs(catQuery);
        } catch {
          return await getDocs(
            query(collection(fb.db, 'catalog'), where('active', '==', true), limit(30)),
          );
        }
      };

      const [catSnap, invSnap] = await Promise.all([
        loadCatalog(),
        append
          ? Promise.resolve(null)
          : getDocs(
              query(
                collection(fb.db, 'local_inventory'),
                where('status', '==', 'available'),
                limit(20),
              ),
            ).catch(() => null),
      ]);

      const rows: CatalogRow[] = catSnap.docs.map((d) => {
        const m = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          goodsId: String(m.goodsId ?? m.sku ?? d.id),
          titleAr: String(m.titleAr ?? m.title ?? 'منتج'),
          categoryAr: String(m.categoryAr ?? m.category ?? ''),
          priceSar: Number(m.priceSar ?? m.finalPriceSar ?? 0),
          imageUrl: String(m.imageUrl ?? ''),
          productUrl: String(m.productUrl ?? ''),
          colors: Array.isArray(m.colors) ? m.colors.map(String) : [],
          sizes: Array.isArray(m.sizes) ? m.sizes.map(String) : [],
          marketerUid: String(m.marketerUid ?? ''),
          nonRefundable: m.nonRefundable === true,
        };
      });

      setCatalog((prev) => (append ? [...prev, ...rows] : rows));
      setLastDoc(catSnap.docs.length > 0 ? catSnap.docs[catSnap.docs.length - 1] : null);
      setHasMore(catSnap.docs.length === 30);

      if (invSnap) {
        setLocalInv(
          invSnap.docs.map((d) => {
            const m = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              sku: String(m.sku ?? d.id),
              title: String(m.title ?? 'قطعة متوفرة محلياً'),
              size: String(m.size ?? ''),
              resalePriceYer: Number(m.resalePriceYer ?? 0),
              availableQty: Number(m.availableQty ?? 1),
            };
          }),
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الكتالوج');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false, null);
  }, [loadAll]);

  const rate = rateForCurrency(currency, rates);

  const flashAdded = (id: string) => {
    setAddedId(id);
    window.setTimeout(() => setAddedId((cur) => (cur === id ? null : cur)), 1400);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-black text-t-ink">
          <ShoppingBag className="h-5 w-5 text-t-brand-ink" />
          الكتالوج المباشر
        </h1>
        <div className="flex items-center gap-2">
          <select
            value={currency}
            onChange={(e) => onChangeCurrency(e.target.value as CustomerCurrencyKey)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${T.input}`}
          >
            <option value="YER_S">ر.ي (جنوب) · {rates.southRate}</option>
            <option value="YER_N">ر.ي (شمال) · {rates.northRate}</option>
            <option value="SAR">ريال سعودي (SAR)</option>
          </select>
          <button
            type="button"
            onClick={() => void loadAll(false, null)}
            className="inline-flex items-center gap-1 rounded-xl border border-t-border px-2.5 py-1.5 text-xs font-bold text-t-ink"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className={`rounded-3xl border p-8 text-center text-xs font-bold text-t-muted ${T.card}`}>
          جارٍ تحميل المنتجات الحقيقية...
        </div>
      ) : catalog.length === 0 && localInv.length === 0 ? (
        <div className={`rounded-3xl border p-8 text-center space-y-4 ${T.card}`}>
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-t-surface text-t-brand-ink">
            <Store className="h-7 w-7" />
          </div>
          <p className="text-sm font-bold leading-relaxed text-t-ink-soft">
            لا توجد منتجات مضافة في الكتالوج حالياً — يمكنك استيراد أي رابط أو سلة من SHEIN مباشرةً
          </p>
          <button
            type="button"
            onClick={onOpenShein}
            className={`inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-black shadow-sm ${T.brandBtn}`}
          >
            <Store className="h-4 w-4" />
            <span>الانتقال إلى استيراد SHEIN</span>
          </button>
        </div>
      ) : (
        <>
          {catalog.length > 0 && (
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {catalog.map((p) => {
                const localPrice = p.priceSar * rate;
                return (
                  <div key={p.id} className={`flex flex-col overflow-hidden rounded-2xl border ${T.card}`}>
                    {p.imageUrl ? (
                      <img src={p.imageUrl} alt={p.titleAr} className="h-40 w-full object-cover bg-t-surface" />
                    ) : (
                      <div className="flex h-40 w-full items-center justify-center bg-t-surface text-t-muted">
                        <ShoppingBag className="h-8 w-8" />
                      </div>
                    )}
                    <div className="flex flex-1 flex-col gap-1.5 p-3">
                      {p.categoryAr && (
                        <span className="text-[10px] font-bold text-t-muted">{p.categoryAr}</span>
                      )}
                      <h3 className="line-clamp-2 text-xs font-black text-t-ink">{p.titleAr}</h3>
                      <div className="mt-auto space-y-1 pt-1">
                        <div className="text-sm font-black text-t-brand-ink">
                          {formatLocalMoney(localPrice, currency)}
                        </div>
                        <div dir="ltr" className="text-[11px] font-bold text-t-muted text-right">
                          {p.priceSar.toFixed(2)} SAR
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddToCart({
                              lineId: `cat_${p.id}_${Date.now()}`,
                              goodsId: p.goodsId,
                              title: p.titleAr,
                              variant: [p.colors[0], p.sizes[0]].filter(Boolean).join(' / '),
                              color: p.colors[0] || '',
                              size: p.sizes[0] || '',
                              qty: 1,
                              unitPriceSar: p.priceSar,
                              imageUrl: p.imageUrl,
                              productUrl: p.productUrl,
                              catalogId: p.id,
                              marketerUid: p.marketerUid || undefined,
                              nonRefundable: p.nonRefundable,
                              source: 'catalog',
                            });
                            flashAdded(p.id);
                          }}
                          className={`mt-1 flex w-full items-center justify-center gap-1 rounded-xl py-2 text-xs font-black ${
                            addedId === p.id
                              ? 'bg-emerald-600 text-white'
                              : T.brandBtn
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{addedId === p.id ? 'تمت الإضافة ✓' : 'أضف للسلة'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {hasMore && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadAll(true, lastDoc)}
                className="rounded-2xl border border-t-border bg-t-card px-5 py-2.5 text-xs font-bold text-t-ink"
              >
                {loadingMore ? 'جارٍ التحميل...' : 'عرض المزيد'}
              </button>
            </div>
          )}

          {localInv.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-black text-t-ink">متوفر للتسليم الفوري (محلي)</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {localInv.map((item) => {
                  const approxSar = rates.southRate > 0 ? Math.round((item.resalePriceYer / rates.southRate) * 100) / 100 : 0;
                  return (
                    <div key={item.id} className={`rounded-2xl border p-3 space-y-2 ${T.card}`}>
                      <div className="text-xs font-black text-t-ink line-clamp-2">{item.title}</div>
                      <div className="text-[11px] text-t-muted">
                        {item.size ? `المقاس: ${item.size} · ` : ''}متوفر: {item.availableQty}
                      </div>
                      <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                        {item.resalePriceYer.toLocaleString('en-US')} {currencyLabelAr('YER_S')}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart({
                            lineId: `inv_${item.id}_${Date.now()}`,
                            goodsId: item.sku,
                            title: item.title,
                            variant: item.size,
                            color: '',
                            size: item.size,
                            qty: 1,
                            unitPriceSar: approxSar,
                            imageUrl: '',
                            productUrl: '',
                            source: 'local_inventory',
                          });
                          flashAdded(item.id);
                        }}
                        className={`flex w-full items-center justify-center gap-1 rounded-xl py-2 text-xs font-black ${
                          addedId === item.id ? 'bg-emerald-600 text-white' : T.brandBtn
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{addedId === item.id ? 'تمت الإضافة ✓' : 'أضف للسلة'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
