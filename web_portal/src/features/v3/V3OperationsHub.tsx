import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Camera,
  CloudUpload,
  Layers,
  PackageSearch,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  getSparkFirebase,
  loadFirebaseWebConfig,
  saveFirebaseWebConfig,
  signInSparkStaff,
  signOutSparkStaff,
  subscribeSparkAuth,
} from './firebaseSparkClient';
import {
  optimizeSplittingV3,
  type V3SplittableItem,
  type V3SplitPlanResult,
  type V3VirtualCoupon,
} from './smartSplitterEngine';
import {
  calculateOrderFinancials,
  type V3OrderFinancialSummary,
} from './financialCalculator';
import { uploadProofToR2 } from './r2UploadClient';
import {
  createMasterShipmentV3,
  deleteVirtualCouponV3,
  fetchLocalInventoryBounded,
  fetchMasterShipmentsBounded,
  fetchShipmentsBounded,
  fetchVirtualCouponsBounded,
  getSheinBridgeConfigCachedV3,
  moveRejectedToLocalInventoryV3,
  publishSanitizedPublicTrackingV3,
  saveBuyingBatchV3,
  saveOrderFinancialV3,
  saveSheinBridgeConfigV3,
  saveVirtualCouponV3,
  scanShipmentSkuTransaction,
  sellLocalInventoryAtomicV3,
  type V3LocalInventoryItem,
  type V3MasterShipment,
  type V3PublicTrackingRecord,
  type V3ShipmentRecord,
} from './v3FirestoreSync';
import {
  buildCustomerTrackingMessage,
  buildWhatsappChatUrl,
} from './whatsappTemplates';
import {
  GuidedActionButton,
  RoleGuideBanner,
  getCoachModeEnabled,
  syncWorkGuideForRole,
} from './ContextualGuideBanner';
import { PWAInstallButton } from './PWAInstallButton';

interface V3OperationsHubProps {
  onBack: () => void;
  onOpenTrackingToken?: (token: string) => void;
  onOpenSupportRequests?: () => void;
  onOpenNotificationSettings?: () => void;
  onOpenHistoricalOrders?: () => void;
  onOpenCustomerDebts?: () => void;
  isAdminUser?: boolean;
}

type HubSection = 'splitter' | 'sorting' | 'tracking' | 'finance' | 'settings';

export const V3OperationsHub: React.FC<V3OperationsHubProps> = ({
  onBack,
  onOpenTrackingToken,
  onOpenSupportRequests,
  onOpenNotificationSettings,
  onOpenHistoricalOrders,
  onOpenCustomerDebts,
  isAdminUser = false,
}) => {
  const [section, setSection] = useState<HubSection>('splitter');
  const [sparkUser, setSparkUser] = useState<User | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Splitter state
  const [coupons, setCoupons] = useState<V3VirtualCoupon[]>([]);
  const [couponCode, setCouponCode] = useState('');
  const [couponAlias, setCouponAlias] = useState('حساب شي إن 1');
  const [couponRate, setCouponRate] = useState('20');
  const [couponMin, setCouponMin] = useState('150');
  const [couponCap, setCouponCap] = useState('60');

  const [cartItems, setCartItems] = useState<V3SplittableItem[]>([
    {
      sku: 'SZ24091882',
      title: 'فستان سهرة ميدي',
      unitPriceSar: 165,
      qty: 1,
      orderId: 'ORD-301',
      isCouponEligible: true,
    },
    {
      sku: 'AC24091109',
      title: 'إكسسوار عناصر أخرى',
      unitPriceSar: 32,
      qty: 1,
      orderId: 'ORD-301',
      isCouponEligible: false,
    },
  ]);
  const [itemTitle, setItemTitle] = useState('');
  const [itemSku, setItemSku] = useState('');
  const [itemPrice, setItemPrice] = useState('85');
  const [itemQty, setItemQty] = useState('1');
  const [itemEligible, setItemEligible] = useState(true);
  const [splitMode, setSplitMode] = useState<'max_savings' | 'priority'>('max_savings');

  // Distributed Sorting state
  const [shipments, setShipments] = useState<V3ShipmentRecord[]>([]);
  const [selectedShipmentId, setSelectedShipmentId] = useState('');
  const [scanInput, setScanInput] = useState('');

  // Master shipments & public tracking
  const [masters, setMasters] = useState<V3MasterShipment[]>([]);
  const [masterOffice, setMasterOffice] = useState('');
  const [masterCostSar, setMasterCostSar] = useState('120');
  const [trackOrderId, setTrackOrderId] = useState('ORD-301');
  const [trackName, setTrackName] = useState('أحمد صالح');
  const [trackCity, setTrackCity] = useState('صنعاء');
  const [trackStatus, setTrackStatus] = useState('collected_bag');
  const [lastPublishedTrack, setLastPublishedTrack] =
    useState<V3PublicTrackingRecord | null>(null);

  // Financials & Local Inventory
  const [finOrderId, setFinOrderId] = useState('ORD-301');
  const [netSheinSar, setNetSheinSar] = useState('240');
  const [shippingSar, setShippingSar] = useState('18');
  const [rateOrder, setRateOrder] = useState('413');
  const [ratePurchase, setRatePurchase] = useState('421');
  const [codYer, setCodYer] = useState('126000');
  const [driverCommYer, setDriverCommYer] = useState('2500');
  const [finLocked, setFinLocked] = useState(false);
  const [finSummary, setFinSummary] = useState<V3OrderFinancialSummary | null>(null);
  const [localInventory, setLocalInventory] = useState<V3LocalInventoryItem[]>([]);

  // R2 + FCM + Firebase Web Config
  const [r2WorkerUrl, setR2WorkerUrl] = useState('');
  const [fcmWorkerUrl, setFcmWorkerUrl] = useState('');
  const [r2ProofOrderId, setR2ProofOrderId] = useState('ORD-301');
  const [uploadedProofUrl, setUploadedProofUrl] = useState('');
  const [waPhone, setWaPhone] = useState('967');
  const [retSku, setRetSku] = useState('');
  const [retTitle, setRetTitle] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retPriceYer, setRetPriceYer] = useState('8500');

  const [staffRole, setStaffRole] = useState<string>('customer');
  const [staffActive, setStaffActive] = useState<boolean>(true);
  const [coachMode, setCoachMode] = useState<boolean>(() => getCoachModeEnabled());

  const initialWebCfg = loadFirebaseWebConfig();
  const [fbApiKey, setFbApiKey] = useState(initialWebCfg?.apiKey || '');
  const [fbProjectId, setFbProjectId] = useState(
    initialWebCfg?.projectId || 'yemen-seloo-app',
  );
  const [fbAppId, setFbAppId] = useState(initialWebCfg?.appId || '');

  useEffect(() => {
    const unsub = subscribeSparkAuth((u) => {
      setSparkUser(u);
      if (!u) {
        setStaffRole('customer');
        setStaffActive(false);
        return;
      }
      const ctx = getSparkFirebase();
      if (!ctx) return;
      void getDoc(doc(ctx.db, 'users', u.uid))
        .then((snap) => {
          const data = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
          const role = String(data.role ?? 'customer');
          const active = data.isActive !== false;
          setStaffRole(role);
          setStaffActive(active);
          return syncWorkGuideForRole(role, active);
        })
        .catch(() => {
          setStaffRole('customer');
        });
    });
    void (async () => {
      const [c, bridge] = await Promise.all([
        fetchVirtualCouponsBounded(),
        getSheinBridgeConfigCachedV3(),
      ]);
      setCoupons(c);
      if (bridge.r2WorkerUrl) setR2WorkerUrl(bridge.r2WorkerUrl);
      if (bridge.fcmWorkerUrl) setFcmWorkerUrl(bridge.fcmWorkerUrl);
    })();
    return unsub;
  }, []);

  const splitPlan: V3SplitPlanResult = useMemo(
    () => optimizeSplittingV3(cartItems, coupons, splitMode),
    [cartItems, coupons, splitMode],
  );

  const handleRefreshSection = async (target: HubSection) => {
    setBusy(true);
    setStatusMessage('');
    try {
      if (target === 'splitter') {
        const list = await fetchVirtualCouponsBounded();
        setCoupons(list);
        setStatusMessage(`تمت مزامنة ${list.length} كوبون (limit 50).`);
      } else if (target === 'sorting') {
        const list = await fetchShipmentsBounded();
        setShipments(list);
        if (list.length > 0 && !selectedShipmentId) {
          setSelectedShipmentId(list[0].shipmentId);
        }
        setStatusMessage(`تم تحميل ${list.length} شحنة فرز مع تفعيل الكاش المحلي.`);
      } else if (target === 'tracking') {
        const list = await fetchMasterShipmentsBounded();
        setMasters(list);
        setStatusMessage(`تم تحميل ${list.length} رحلة رئيسية (limit 50).`);
      } else if (target === 'finance') {
        const inv = await fetchLocalInventoryBounded();
        setLocalInventory(inv);
        setStatusMessage(`تم تحميل ${inv.length} قطعة بالمخزون المحلي.`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'تعذّرت المزامنة');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = couponCode.trim().toUpperCase();
    if (!cleanCode) return;
    setBusy(true);
    try {
      await saveVirtualCouponV3({
        id: cleanCode,
        code: cleanCode,
        accountAlias: couponAlias.trim() || 'حساب 1',
        discountRate: (Number(couponRate) || 0) / 100,
        minSpendSar: Number(couponMin) || 0,
        maxDiscountCapSar: Number(couponCap) || 0,
        priority: coupons.length + 1,
        isActive: true,
      });
      setCouponCode('');
      setCoupons(await fetchVirtualCouponsBounded());
      setStatusMessage(`تم حفظ الكوبون ${cleanCode} ومزامنته.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'تعذّر الحفظ');
    } finally {
      setBusy(false);
    }
  };

  const handleScanSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShipmentId || !scanInput.trim()) return;
    setBusy(true);
    try {
      const res = await scanShipmentSkuTransaction(selectedShipmentId, scanInput);
      setStatusMessage(res.message);
      if (res.matched) {
        setScanInput('');
        setShipments(await fetchShipmentsBounded());
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'فشل مسح الباركود');
    } finally {
      setBusy(false);
    }
  };

  const handleR2UploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatusMessage('');
    try {
      const result = await uploadProofToR2({
        workerBaseUrl: r2WorkerUrl,
        folder: 'proof',
        docId: r2ProofOrderId || 'ORD-PROOF',
        file,
      });
      setUploadedProofUrl(result.url);
      setStatusMessage(
        `تم ضغط الإثبات (${Math.round(result.size / 1024)}KB) ورفعه إلى Cloudflare R2 بنجاح.`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'فشل الرفع إلى R2');
    } finally {
      setBusy(false);
    }
  };

  const allNavItems: Array<{ id: HubSection; label: string; icon: React.ElementType }> = [
    { id: 'splitter', label: 'المقسّم الذكي والكوبونات', icon: Layers },
    { id: 'sorting', label: 'الفرز الموزع (Limit 50)', icon: PackageSearch },
    { id: 'tracking', label: 'الرحلات والتتبع العام', icon: Truck },
    { id: 'finance', label: 'الخزينة والمخزون المحلي', icon: Calculator },
    { id: 'settings', label: 'إعدادات Spark و R2', icon: Settings2 },
  ];
  const navItems = allNavItems.filter((item) => item.id !== 'finance' || isAdminUser);

  const sparkConfigured = Boolean(getSparkFirebase());

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3.5">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 hover:text-violet-600"
          >
            <ArrowRight className="h-4 w-4" />
            <span>منصة عمليات يمن سيلو</span>
          </button>

          <div className="hidden md:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span>{sparkConfigured ? 'Firebase Spark متصل' : 'وضع الكاش المحلي'}</span>
            <span aria-hidden="true">/</span>
            <span>{sparkUser?.email || 'غير مسجل بـ Auth'}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            {onOpenHistoricalOrders && (
              <button
                type="button"
                onClick={onOpenHistoricalOrders}
                className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap"
              >
                طلب تاريخي
              </button>
            )}
            {onOpenCustomerDebts && (
              <button
                type="button"
                onClick={onOpenCustomerDebts}
                className="rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40 whitespace-nowrap"
              >
                ذمم العملاء
              </button>
            )}
            {onOpenSupportRequests && (
              <button
                type="button"
                onClick={onOpenSupportRequests}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                طلبات التواصل
              </button>
            )}
            {onOpenNotificationSettings && (
              <button
                type="button"
                onClick={onOpenNotificationSettings}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                إعدادات الإشعارات
              </button>
            )}
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={() => void handleRefreshSection(section)}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span>مزامنة القسم</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col lg:flex-row gap-6 p-6">
        <aside className="w-full lg:w-64 shrink-0 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  if (item.id !== 'settings') void handleRefreshSection(item.id);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {statusMessage && (
            <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs text-slate-700 dark:text-slate-300">
              {statusMessage}
            </div>
          )}
        </aside>

        <main className="flex-1 min-w-0 space-y-6">
          <RoleGuideBanner
            userRole={staffRole}
            isActiveUser={staffActive}
            screenGuideKey={
              section === 'splitter'
                ? 'screen_splitter'
                : section === 'sorting'
                  ? 'screen_sorter_camera'
                  : section === 'tracking'
                    ? 'screen_collector'
                    : section === 'finance'
                      ? 'btn_settle_cash'
                      : 'screen_dispatch_manager'
            }
            coachMode={coachMode}
            onCoachModeChange={setCoachMode}
          />
          {section === 'splitter' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="text-base font-bold">بنك الكوبونات والتقسيم الذكي</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      مزامنة مباشرة مع Firestore (limit 50) وعزل القطع غير المؤهلة تلقائياً
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                    <button
                      type="button"
                      onClick={() => setSplitMode('max_savings')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                        splitMode === 'max_savings'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      أعلى توفير
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitMode('priority')}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                        splitMode === 'priority'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      الأولوية
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSaveCoupon} className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="كود الكوبون"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  />
                  <input
                    value={couponAlias}
                    onChange={(e) => setCouponAlias(e.target.value)}
                    placeholder="اسم الحساب"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  />
                  <input
                    value={couponRate}
                    onChange={(e) => setCouponRate(e.target.value)}
                    placeholder="النسبة %"
                    type="number"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={couponMin}
                    onChange={(e) => setCouponMin(e.target.value)}
                    placeholder="الحد الأدنى ر.س"
                    type="number"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={couponCap}
                    onChange={(e) => setCouponCap(e.target.value)}
                    placeholder="السقف ر.س"
                    type="number"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
                  >
                    حفظ الكوبون
                  </button>
                </form>

                {coupons.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    لا توجد كوبونات مضافة بعد — أضف كوبوناً لبدء التقسيم التلقائي.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 text-right font-medium">الكود</th>
                          <th className="py-2 text-right font-medium">الحساب</th>
                          <th className="py-2 text-left font-medium">الخصم</th>
                          <th className="py-2 text-left font-medium">الحد الأدنى</th>
                          <th className="py-2 text-left font-medium">السقف</th>
                          <th className="py-2 text-left font-medium">إجراء</th>
                        </tr>
                      </thead>
                      <tbody>
                        {coupons.map((c) => (
                          <tr key={c.id} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className="py-2.5 font-mono font-semibold">{c.code}</td>
                            <td className="py-2.5">{c.accountAlias}</td>
                            <td className="py-2.5 text-left font-mono tabular-nums">
                              {Math.round(c.discountRate * 100)}%
                            </td>
                            <td className="py-2.5 text-left font-mono tabular-nums">
                              {c.minSpendSar} SAR
                            </td>
                            <td className="py-2.5 text-left font-mono tabular-nums">
                              {c.maxDiscountCapSar} SAR
                            </td>
                            <td className="py-2.5 text-left">
                              <button
                                type="button"
                                onClick={() => void deleteVirtualCouponV3(c.id).then(() => handleRefreshSection('splitter'))}
                                className="text-rose-600 hover:underline text-xs"
                              >
                                حذف
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h3 className="text-sm font-bold">قطع السلة ونتائج التوزيع الذكي</h3>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <input
                    value={itemTitle}
                    onChange={(e) => setItemTitle(e.target.value)}
                    placeholder="اسم القطعة"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs md:col-span-2"
                  />
                  <input
                    value={itemSku}
                    onChange={(e) => setItemSku(e.target.value)}
                    placeholder="SKU"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={itemPrice}
                    onChange={(e) => setItemPrice(e.target.value)}
                    type="number"
                    placeholder="السعر ر.س"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <label className="flex items-center gap-2 text-xs px-2">
                    <input
                      type="checkbox"
                      checked={itemEligible}
                      onChange={(e) => setItemEligible(e.target.checked)}
                    />
                    <span>مؤهل للكوبون</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (!itemTitle.trim()) return;
                      setCartItems((prev) => [
                        ...prev,
                        {
                          sku: itemSku.trim() || `SKU-${prev.length + 10}`,
                          title: itemTitle.trim(),
                          unitPriceSar: Number(itemPrice) || 50,
                          qty: Number(itemQty) || 1,
                          isCouponEligible: itemEligible,
                        },
                      ]);
                      setItemTitle('');
                      setItemSku('');
                      setItemQty('1');
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    إضافة قطعة
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-4 border-y border-slate-100 dark:border-slate-800 py-3 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">الإجمالي قبل الخصم</div>
                    <div className="font-mono tabular-nums font-bold">
                      {splitPlan.grossSar.toFixed(2)} SAR
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">التوفير المحقق</div>
                    <div className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                      -{splitPlan.totalDiscountSar.toFixed(2)} SAR
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">الصافي النهائي</div>
                    <div className="font-mono tabular-nums font-bold">
                      {splitPlan.netSar.toFixed(2)} SAR
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {splitPlan.buckets.map((b, idx) => (
                    <div
                      key={`${b.couponCode}_${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3.5"
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold">
                          {b.accountAlias} · <span className="font-mono">{b.couponCode}</span>
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {b.totalQty} قطعة · المجموع {b.subtotalSar.toFixed(2)} · الخصم {b.discountSar.toFixed(2)} · الصافي {b.netSar.toFixed(2)} SAR
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void saveBuyingBatchV3(b).then((id) =>
                            setStatusMessage(`تم تسجيل دفعة الشراء ${id} في Firestore.`),
                          )
                        }
                        className="rounded-lg bg-slate-900 dark:bg-violet-600 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
                      >
                        اعتماد كدفعة شراء
                      </button>
                    </div>
                  ))}
                  {splitPlan.excludedItems.length > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      قطع معزولة في سلة العناصر الأخرى (غير مؤهلة): {splitPlan.excludedItems.map((e) => e.title).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'sorting' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
              <div>
                <h2 className="text-base font-bold">الفرز الموزع (Distributed Sorting · Limit 50)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تحديث ذري عبر Transaction يضمن عدم تضارب الفرز بين الموظفين
                </p>
              </div>

              <form onSubmit={handleScanSku} className="flex flex-wrap gap-3">
                <select
                  value={selectedShipmentId}
                  onChange={(e) => setSelectedShipmentId(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs min-w-[200px]"
                >
                  <option value="">اختر الشحنة...</option>
                  {shipments.map((s) => (
                    <option key={s.shipmentId} value={s.shipmentId}>
                      {s.gshNumber} ({s.totalScannedQty}/{s.totalOrderedQty})
                    </option>
                  ))}
                </select>
                <input
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="امسح أو أدخل SKU / آخر 4 أرقام"
                  className="flex-1 min-w-[220px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                >
                  تأكيد الفرز
                </button>
              </form>

              {shipments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  لا توجد شحنات محمّلة حالياً — اضغط "مزامنة القسم" لجلب الشحنات من Firestore.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 text-right font-medium">رقم GSH</th>
                        <th className="py-2 text-right font-medium">التتبع</th>
                        <th className="py-2 text-right font-medium">الحالة</th>
                        <th className="py-2 text-left font-medium">المفروز</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shipments.map((s) => (
                        <tr key={s.shipmentId} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-2.5 font-mono font-semibold">{s.gshNumber}</td>
                          <td className="py-2.5 font-mono">{s.trackingNumber || '—'}</td>
                          <td className="py-2.5">{s.status}</td>
                          <td className="py-2.5 text-left font-mono tabular-nums">
                            {s.totalScannedQty} / {s.totalOrderedQty}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'tracking' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold">رحلات الشحن الرئيسية (Master Shipments)</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    value={masterOffice}
                    onChange={(e) => setMasterOffice(e.target.value)}
                    placeholder="اسم مكتب الشحن / السائق في السعودية"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  />
                  <input
                    value={masterCostSar}
                    onChange={(e) => setMasterCostSar(e.target.value)}
                    type="number"
                    placeholder="التكلفة الإجمالية ر.س"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void createMasterShipmentV3({
                        ksaOfficeName: masterOffice,
                        totalShippingCostSar: Number(masterCostSar) || 0,
                        childShipmentIds: shipments.slice(0, 5).map((s) => s.shipmentId),
                      }).then((id) => {
                        setMasterOffice('');
                        setStatusMessage(`تم تسجيل الرحلة الرئيسية ${id}`);
                        void handleRefreshSection('tracking');
                      })
                    }
                    className="rounded-lg bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                  >
                    تسجيل رحلة رئيسية
                  </button>
                </div>

                {masters.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 text-right font-medium">المعرّف</th>
                          <th className="py-2 text-right font-medium">المكتب</th>
                          <th className="py-2 text-left font-medium">التكلفة ر.س</th>
                          <th className="py-2 text-right font-medium">الحالة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {masters.map((m) => (
                          <tr key={m.masterId} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className="py-2.5 font-mono">{m.masterId}</td>
                            <td className="py-2.5">{m.ksaOfficeName}</td>
                            <td className="py-2.5 text-left font-mono tabular-nums">
                              {m.totalShippingCostSar}
                            </td>
                            <td className="py-2.5">{m.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold">إصدار رابط تتبع عام معقّم (بدون هاتف أو أسعار)</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <input
                    value={trackOrderId}
                    onChange={(e) => setTrackOrderId(e.target.value)}
                    placeholder="رقم الطلب"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={trackName}
                    onChange={(e) => setTrackName(e.target.value)}
                    placeholder="الاسم الأول"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  />
                  <input
                    value={trackCity}
                    onChange={(e) => setTrackCity(e.target.value)}
                    placeholder="المدينة"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  />
                  <select
                    value={trackStatus}
                    onChange={(e) => setTrackStatus(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  >
                    <option value="ordered_shein">تم الشراء في شي إن</option>
                    <option value="ksa_received">وصلت مخزن السعودية</option>
                    <option value="yemen_sorting">قيد الفرز بمقر يمن سيلو</option>
                    <option value="collected_bag">مُجهّز داخل الكيس للتسليم</option>
                    <option value="out_for_delivery">خرج مع المندوب</option>
                    <option value="delivered">تم التسليم</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      void publishSanitizedPublicTrackingV3({
                        orderId: trackOrderId,
                        customerName: trackName,
                        city: trackCity,
                        status: trackStatus,
                        totalItemsCount: cartItems.length || 3,
                        gshNumbers: ['GSH8821904412'],
                      }).then((rec) => {
                        setLastPublishedTrack(rec);
                        setStatusMessage(`تم إصدار التتبع العام الآمن: ${rec.trackingToken}`);
                      })
                    }
                    className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                  >
                    إنشاء رابط تتبع عام
                  </button>
                  {lastPublishedTrack && onOpenTrackingToken && (
                    <button
                      type="button"
                      onClick={() => onOpenTrackingToken(lastPublishedTrack.trackingToken)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      معاينة التتبع ({lastPublishedTrack.trackingToken})
                    </button>
                  )}
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      value={waPhone}
                      onChange={(e) => setWaPhone(e.target.value)}
                      placeholder="رقم واتساب العميل الدولي (967...)"
                      dir="ltr"
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs font-mono"
                    />
                    <a
                      href={buildWhatsappChatUrl(
                        waPhone,
                        buildCustomerTrackingMessage({
                          customerName: trackName,
                          orderId: trackOrderId,
                          trackingUrl: `${window.location.origin}/?track=${encodeURIComponent(
                            lastPublishedTrack?.trackingToken || trackOrderId,
                          )}`,
                        }),
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap"
                    >
                      إرسال قالب التتبع عبر واتساب
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'finance' && !isAdminUser && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-5 text-xs font-bold text-rose-700 dark:text-rose-200">
              تبويب الأرباح والخزينة محصور بالمدير الأعلى فقط.
            </div>
          )}
          {section === 'finance' && isAdminUser && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold">حاسبة الأرباح وفروق الصرف (FX Variance)</h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <input
                    value={finOrderId}
                    onChange={(e) => setFinOrderId(e.target.value)}
                    placeholder="Order ID"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={netSheinSar}
                    onChange={(e) => setNetSheinSar(e.target.value)}
                    type="number"
                    placeholder="صافي شي إن ر.س"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={shippingSar}
                    onChange={(e) => setShippingSar(e.target.value)}
                    type="number"
                    placeholder="الشحن ر.س"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={rateOrder}
                    onChange={(e) => setRateOrder(e.target.value)}
                    type="number"
                    placeholder="صرف الطلب"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={ratePurchase}
                    onChange={(e) => setRatePurchase(e.target.value)}
                    type="number"
                    placeholder="صرف الشراء الفعلي"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={codYer}
                    onChange={(e) => setCodYer(e.target.value)}
                    type="number"
                    placeholder="التحصيل باليمني"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={driverCommYer}
                    onChange={(e) => setDriverCommYer(e.target.value)}
                    type="number"
                    placeholder="عمولة المندوب"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={finLocked}
                      onChange={(e) => setFinLocked(e.target.checked)}
                    />
                    <span>قفل السجل المالي</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setFinSummary(
                        calculateOrderFinancials({
                          orderId: finOrderId,
                          netSheinCostSar: Number(netSheinSar) || 0,
                          shippingCostSar: Number(shippingSar) || 0,
                          exchangeRateAtOrder: Number(rateOrder) || 413,
                          exchangeRateAtPurchase: Number(ratePurchase) || 413,
                          codRevenueYer: Number(codYer) || 0,
                          driverCommissionYer: Number(driverCommYer) || 0,
                          isFinancialLocked: finLocked,
                        }),
                      )
                    }
                    className="rounded-lg bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                  >
                    حساب صافي الربح
                  </button>

                  {finSummary && (
                    <button
                      type="button"
                      onClick={() =>
                        void saveOrderFinancialV3(finSummary, sparkUser?.uid).then(() =>
                          setStatusMessage(`تم حفظ البيانات المالية للطلب ${finSummary.orderId}`),
                        )
                      }
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      ترحيل إلى order_financials
                    </button>
                  )}
                </div>

                {finSummary && (
                  <div className="grid grid-cols-2 gap-4 border-t border-slate-100 dark:border-slate-800 pt-3 text-sm">
                    <div>
                      <div className="text-xs text-slate-500">فرق الصرف (FX Variance)</div>
                      <div className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                        {finSummary.fxVarianceYer.toLocaleString()} YER
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">صافي الربح النهائي</div>
                      <div
                        className={`font-mono tabular-nums font-bold ${
                          finSummary.netProfitYer >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {finSummary.netProfitYer.toLocaleString()} YER
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h3 className="text-sm font-bold">المخزون المحلي للمرتجعات (Local Inventory · Atomic Sale)</h3>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                  <input
                    value={retSku}
                    onChange={(e) => setRetSku(e.target.value)}
                    placeholder="SKU"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs font-mono"
                  />
                  <input
                    value={retTitle}
                    onChange={(e) => setRetTitle(e.target.value)}
                    placeholder="اسم القطعة المرتجعة"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  />
                  <input
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    type="number"
                    placeholder="الكمية"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs font-mono tabular-nums"
                  />
                  <input
                    value={retPriceYer}
                    onChange={(e) => setRetPriceYer(e.target.value)}
                    type="number"
                    placeholder="سعر البيع ر.ي"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs font-mono tabular-nums"
                  />
                  <GuidedActionButton
                    userRole={staffRole}
                    isActiveUser={staffActive}
                    actionKey="btn_move_local_inventory"
                    coachMode={coachMode}
                    onConfirmedAction={() => {
                      if (!retTitle.trim()) return;
                      void moveRejectedToLocalInventoryV3({
                        sourceOrderId: finOrderId || 'ORD-RET',
                        sku: retSku || `SKU-${Date.now() % 10000}`,
                        title: retTitle,
                        size: 'M',
                        qty: Number(retQty) || 1,
                        costYer: 0,
                        sellPriceYer: Number(retPriceYer) || 0,
                      }).then(() => {
                        setRetSku('');
                        setRetTitle('');
                        setStatusMessage('تمت إضافة المرتجع إلى المخزون المحلي.');
                        return handleRefreshSection('finance');
                      });
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    إضافة مرتجع للمخزون
                  </GuidedActionButton>
                </div>

                {localInventory.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    لا توجد قطع مرتجعة معروضة للبيع المحلي حالياً.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 text-right font-medium">SKU</th>
                          <th className="py-2 text-right font-medium">القطعة</th>
                          <th className="py-2 text-left font-medium">المتوفر</th>
                          <th className="py-2 text-left font-medium">سعر البيع</th>
                          <th className="py-2 text-left font-medium">إجراء</th>
                        </tr>
                      </thead>
                      <tbody>
                        {localInventory.map((item) => (
                          <tr key={item.itemId} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className="py-2 font-mono">{item.sku}</td>
                            <td className="py-2">{item.title}</td>
                            <td className="py-2 text-left font-mono tabular-nums">
                              {item.availableQty}
                            </td>
                            <td className="py-2 text-left font-mono tabular-nums">
                              {item.resalePriceYer} YER
                            </td>
                            <td className="py-2 text-left">
                              <button
                                type="button"
                                onClick={() =>
                                  void sellLocalInventoryAtomicV3(item.itemId, 1)
                                    .then(() => {
                                      setStatusMessage('تم خصم قطعة بذرية من المخزون المحلي.');
                                      return handleRefreshSection('finance');
                                    })
                                    .catch((err: unknown) =>
                                      setStatusMessage(
                                        err instanceof Error ? err.message : 'تعذّر البيع',
                                      ),
                                    )
                                }
                                className="text-violet-600 hover:underline"
                              >
                                بيع قطعة (ذري)
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'settings' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold">ربط مشروع Firebase Spark & المصادقة</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    value={fbProjectId}
                    onChange={(e) => setFbProjectId(e.target.value)}
                    placeholder="Project ID (yemen-seloo-app)"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={fbApiKey}
                    onChange={(e) => setFbApiKey(e.target.value)}
                    placeholder="Firebase Web API Key"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={fbAppId}
                    onChange={(e) => setFbAppId(e.target.value)}
                    placeholder="Firebase Web App ID"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    saveFirebaseWebConfig({
                      apiKey: fbApiKey,
                      authDomain: `${fbProjectId}.firebaseapp.com`,
                      projectId: fbProjectId,
                      appId: fbAppId,
                    });
                    setStatusMessage('تم حفظ إعدادات Firebase Web SDK — أعد تحميل الصفحة لتفعيل الاتصال الحي.');
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  حفظ إعدادات Firebase Web
                </button>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
                  <div className="text-xs font-semibold">
                    {sparkUser ? `مسجل الدخول: ${sparkUser.email}` : 'تسجيل دخول موظفي الويب'}
                  </div>
                  {!sparkUser ? (
                    <div className="flex flex-wrap gap-3">
                      <input
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="البريد الإلكتروني للموظف"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                      />
                      <input
                        value={authPass}
                        onChange={(e) => setAuthPass(e.target.value)}
                        type="password"
                        placeholder="كلمة المرور"
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void signInSparkStaff(authEmail, authPass)
                            .then((u) => setStatusMessage(`تم تسجيل الدخول: ${u.email}`))
                            .catch((err: unknown) =>
                              setStatusMessage(
                                err instanceof Error ? err.message : 'فشل تسجيل الدخول',
                              ),
                            )
                        }
                        className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                      >
                        دخول Firebase Auth
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void signOutSparkStaff()}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                    >
                      تسجيل الخروج
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <CloudUpload className="h-4 w-4 text-violet-600" />
                  <h3 className="text-sm font-bold">ربط Cloudflare R2 Worker لصور الإثبات (&le; 150KB)</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    value={r2WorkerUrl}
                    onChange={(e) => setR2WorkerUrl(e.target.value)}
                    placeholder="R2 Worker: https://yemen-seloo-r2-proofs.<subdomain>.workers.dev"
                    dir="ltr"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <input
                    value={fcmWorkerUrl}
                    onChange={(e) => setFcmWorkerUrl(e.target.value)}
                    placeholder="FCM Push Worker: https://yemen-seloo-fcm.<subdomain>.workers.dev"
                    dir="ltr"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void saveSheinBridgeConfigV3({ r2WorkerUrl, fcmWorkerUrl }).then(() =>
                      setStatusMessage('تم حفظ روابط Cloudflare R2 و FCM في app_config/shein_bridge.'),
                    )
                  }
                  className="rounded-lg bg-slate-900 dark:bg-violet-600 px-4 py-2 text-xs font-medium text-white whitespace-nowrap"
                >
                  حفظ إعدادات Cloudflare (R2 + FCM)
                </button>

                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <input
                    value={r2ProofOrderId}
                    onChange={(e) => setR2ProofOrderId(e.target.value)}
                    placeholder="Order ID للإثبات"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
                    <Camera className="h-4 w-4" />
                    <span>التقاط/اختيار صورة إثبات (ضغط تحت 150KB)</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleR2UploadChange}
                      className="hidden"
                    />
                  </label>
                </div>

                {uploadedProofUrl && (
                  <p className="text-xs font-mono break-all text-emerald-700 dark:text-emerald-400">
                    URL: {uploadedProofUrl}
                  </p>
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
