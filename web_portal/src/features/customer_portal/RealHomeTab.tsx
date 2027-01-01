import React, { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeftRight,
  Clock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Receipt,
  Search,
  ShoppingBag,
  Store,
  Wallet,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { T } from '../../config/themeTokens';
import { getSparkFirebase, signOutSparkStaff } from '../v3/firebaseSparkClient';
import {
  CUSTOMER_OFFICIAL_CONTACT,
  WALLET_TX_TYPE_LABELS_AR,
  formatCustomerDateAr,
  formatSar,
  summarizeCustomerOrders,
  type CustomerTabKey,
} from './customerPortalUtils';

interface WalletTxRow {
  id: string;
  type: string;
  amountSar: number;
  note: string;
  createdAt?: unknown;
}

interface RealHomeTabProps {
  authUser: FirebaseUser | null;
  onNavigateTab: (tab: CustomerTabKey) => void;
  onOpenTracking: () => void;
  onOpenPolicies: () => void;
}

export const RealHomeTab: React.FC<RealHomeTabProps> = ({
  authUser,
  onNavigateTab,
  onOpenTracking,
  onOpenPolicies,
}) => {
  const [loading, setLoading] = useState(false);
  const [orderSummary, setOrderSummary] = useState<{
    total: number;
    activeCount: number;
    deferredCount: number;
  } | null>(null);
  const [walletTxs, setWalletTxs] = useState<WalletTxRow[]>([]);

  useEffect(() => {
    if (!authUser) {
      setOrderSummary(null);
      setWalletTxs([]);
      return;
    }
    const fb = getSparkFirebase();
    if (!fb) return;

    let cancelled = false;
    setLoading(true);

    const loadOrders = async () => {
      try {
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(fb.db, 'orders'),
              where('userId', '==', authUser.uid),
              orderBy('createdAt', 'desc'),
              limit(25),
            ),
          );
        } catch {
          snap = await getDocs(
            query(
              collection(fb.db, 'orders'),
              where('userId', '==', authUser.uid),
              limit(25),
            ),
          );
        }
        if (cancelled) return;
        const raw = snap.docs.map((d) => d.data() as Record<string, unknown>);
        setOrderSummary(raw.length > 0 ? summarizeCustomerOrders(raw) : null);
      } catch {
        if (!cancelled) setOrderSummary(null);
      }
    };

    const loadWalletTxs = async () => {
      try {
        let snap;
        try {
          snap = await getDocs(
            query(
              collection(fb.db, 'wallet_transactions'),
              where('userId', '==', authUser.uid),
              orderBy('createdAt', 'desc'),
              limit(10),
            ),
          );
        } catch {
          snap = await getDocs(
            query(
              collection(fb.db, 'wallet_transactions'),
              where('userId', '==', authUser.uid),
              limit(10),
            ),
          );
        }
        if (cancelled) return;
        setWalletTxs(
          snap.docs.map((d) => {
            const m = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              type: String(m.type ?? m.txType ?? 'adjustment').toLowerCase(),
              amountSar: Number(m.amountSar ?? m.amount ?? 0),
              note: String(m.note ?? m.description ?? ''),
              createdAt: m.createdAt,
            };
          }),
        );
      } catch {
        if (!cancelled) setWalletTxs([]);
      }
    };

    void Promise.all([loadOrders(), loadWalletTxs()]).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [authUser]);

  const handleSignOut = async () => {
    await signOutSparkStaff();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-5 pb-24">
      {/* Hero */}
      <section className={`rounded-3xl border p-5 shadow-sm ${T.card}`}>
        <div className="flex items-center gap-3.5">
          <BrandLogo className="h-14 w-14 shrink-0" roundedClass="rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-lg font-black text-t-ink">
              {CUSTOMER_OFFICIAL_CONTACT.brandAr} — {CUSTOMER_OFFICIAL_CONTACT.brandEn}
            </h1>
            <p className="text-xs font-bold leading-relaxed text-t-ink-soft">
              {CUSTOMER_OFFICIAL_CONTACT.descAr}
            </p>
            <p dir="ltr" className="text-left text-[11px] leading-relaxed text-t-muted">
              {CUSTOMER_OFFICIAL_CONTACT.descEn}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {!authUser ? (
            <button
              type="button"
              onClick={() => onNavigateTab('account')}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-black shadow-sm ${T.brandBtn}`}
            >
              <LogIn className="h-4 w-4" />
              <span>تسجيل الدخول</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateTab('orders')}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-black shadow-sm ${T.brandBtn}`}
            >
              <Package className="h-4 w-4" />
              <span>طلباتي</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigateTab('catalog')}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-xs font-bold ${T.surface} border-t-border text-t-ink hover:opacity-90`}
          >
            <ShoppingBag className="h-4 w-4 text-t-brand-ink" />
            <span>الكتالوج</span>
          </button>

          <button
            type="button"
            onClick={onOpenTracking}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-xs font-bold ${T.surface} border-t-border text-t-ink hover:opacity-90`}
          >
            <Search className="h-4 w-4 text-t-brand-ink" />
            <span>تتبع طلب</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('shein')}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-xs font-bold ${T.surface} border-t-border text-t-ink hover:opacity-90`}
          >
            <Store className="h-4 w-4 text-t-brand-ink" />
            <span>استيراد سلة SHEIN</span>
          </button>
        </div>

        {authUser && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-t-border pt-3 text-xs">
            <span className="font-bold text-t-ink-soft">
              مرحباً، مسجّل الدخول حالياً
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('account')}
                className="font-bold text-t-brand-ink hover:underline"
              >
                حسابي والمحفظة
              </button>
              <span className="text-t-muted">·</span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1 font-bold text-rose-600 hover:underline dark:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
                تسجيل خروج
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Signed-in real stats (hidden when empty — no big "0" or mock data) */}
      {authUser && !loading && orderSummary && orderSummary.total > 0 && (
        <section className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab('orders')}
            className={`rounded-2xl border p-4 text-right transition hover:opacity-95 ${T.card}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-t-muted">الطلبات النشطة</span>
              <Clock className="h-4 w-4 text-t-brand-ink" />
            </div>
            <div className="mt-2 text-2xl font-black text-t-ink">
              {orderSummary.activeCount}
            </div>
            <div className="mt-0.5 text-[11px] text-t-muted">
              من أصل {orderSummary.total} طلب
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('orders')}
            className={`rounded-2xl border p-4 text-right transition hover:opacity-95 ${T.card}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-t-muted">الطلبات الآجلة</span>
              <Receipt className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-black text-t-ink">
              {orderSummary.deferredCount}
            </div>
            <div className="mt-0.5 text-[11px] text-t-muted">
              دفعة مؤجلة أو مبلغ متبقٍ
            </div>
          </button>
        </section>
      )}

      {/* Signed-in real wallet transactions (hidden when empty) */}
      {authUser && walletTxs.length > 0 && (
        <section className={`rounded-2xl border p-4 space-y-3 ${T.card}`}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-black text-t-ink">
              <Wallet className="h-4 w-4 text-t-brand-ink" />
              آخر حركات المحفظة
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('account')}
              className="text-xs font-bold text-t-brand-ink hover:underline"
            >
              عرض الكل
            </button>
          </div>
          <div className="divide-y divide-t-border">
            {walletTxs.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold text-t-ink">
                    <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-t-muted" />
                    <span className="truncate">
                      {tx.note || WALLET_TX_TYPE_LABELS_AR[tx.type] || 'حركة محفظة'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-t-muted">
                    {formatCustomerDateAr(tx.createdAt)}
                  </div>
                </div>
                <span
                  dir="ltr"
                  className={`shrink-0 font-black ${
                    tx.amountSar >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {tx.amountSar >= 0 ? '+' : ''}
                  {formatSar(tx.amountSar)} SAR
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Official primary & WhatsApp contact button */}
      <a
        href={`https://wa.me/${CUSTOMER_OFFICIAL_CONTACT.primaryWhatsappDigits}`}
        target="_blank"
        rel="noreferrer"
        className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-black shadow-sm ${T.brandBtn}`}
      >
        <MessageCircle className="h-4 w-4" />
        <span>للتواصل والواتساب:</span>
        <span dir="ltr">{CUSTOMER_OFFICIAL_CONTACT.primaryPhone}</span>
      </a>

      {/* Official Brevo Bilingual Footer */}
      <footer
        aria-label="معلومات يمن سيلو والتواصل الرسمي"
        className={`rounded-2xl border p-5 text-center space-y-3 ${T.card}`}
      >
        <div className="space-y-1">
          <h2 className="text-sm font-black text-t-ink">
            {CUSTOMER_OFFICIAL_CONTACT.brandAr} — {CUSTOMER_OFFICIAL_CONTACT.brandEn}
          </h2>
          <p className="text-xs font-bold leading-relaxed text-t-ink-soft">
            {CUSTOMER_OFFICIAL_CONTACT.descAr}
          </p>
          <p dir="ltr" className="text-[11px] leading-relaxed text-t-muted">
            {CUSTOMER_OFFICIAL_CONTACT.descEn}
          </p>
        </div>

        <div className="flex flex-col items-center justify-center gap-1.5 text-xs font-bold text-t-ink-soft sm:flex-row sm:flex-wrap sm:gap-x-4">
          <a
            href={`https://wa.me/${CUSTOMER_OFFICIAL_CONTACT.primaryWhatsappDigits}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 hover:underline"
          >
            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
            <span>الرئيسي والواتساب:</span>
            <span dir="ltr">{CUSTOMER_OFFICIAL_CONTACT.primaryPhone}</span>
          </a>
          <a
            href={`tel:${CUSTOMER_OFFICIAL_CONTACT.altPhone}`}
            className="inline-flex items-center gap-1.5 hover:underline"
          >
            <Phone className="h-3.5 w-3.5 text-t-brand-ink" />
            <span>للاتصال البديل:</span>
            <span dir="ltr">{CUSTOMER_OFFICIAL_CONTACT.altPhone}</span>
          </a>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px] font-bold text-t-muted">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" />
            {CUSTOMER_OFFICIAL_CONTACT.location}
          </span>
          <span>·</span>
          <a
            href={`mailto:${CUSTOMER_OFFICIAL_CONTACT.email}`}
            dir="ltr"
            className="inline-flex items-center gap-1 hover:underline"
          >
            <Mail className="h-3.5 w-3.5" />
            {CUSTOMER_OFFICIAL_CONTACT.email}
          </a>
        </div>

        <div>
          <button
            type="button"
            onClick={onOpenPolicies}
            className="text-xs font-bold text-t-brand-ink hover:underline"
          >
            سياسة الخصوصية والشروط / Privacy &amp; Terms
          </button>
        </div>
      </footer>
    </div>
  );
};
