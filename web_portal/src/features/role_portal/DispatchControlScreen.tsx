import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Shuffle,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import { getCurrentFirebaseIdToken, getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  resolveAuthWorkerUrl,
  writeSecurityLog,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface DispatchControlScreenProps {
  profile: VerifiedStaffProfile;
}

type DispatchTab = 'monitor' | 'assign' | 'zones' | 'gov_schedules';

interface CourierRow {
  uid: string;
  name: string;
  phone: string;
  bikeOwnership: string;
  governorate: string;
  assignedZoneIds: string[];
  isAvailableForDispatch: boolean;
  isActive: boolean;
  isTemporarilySuspended: boolean;
  lastAssignedAt: unknown;
}

interface OrderDispatchRow {
  id: string;
  orderNo: string;
  customerName: string;
  city: string;
  district: string;
  line: string;
  shippingMode: string;
  shippingGovernorate: string;
  status: string;
  assignedDriverId: string;
  courierName: string;
  assignedZoneId: string;
  assignedAt: unknown;
  readyNotifiedAt: unknown;
  driverDepartedAt: unknown;
  customerReadyAt: unknown;
  customerReady: boolean;
  deliveredAt: unknown;
  driverNoShowAt: unknown;
  deliveryDeferred: boolean;
  pinVerified: boolean;
  hasSignature: boolean;
  hasProofPhoto: boolean;
  remainingLocal: number;
  currency: string;
}

interface DeliveryZoneRow {
  id: string;
  zoneId: string;
  nameAr: string;
  city: string;
  governorate: string;
  districts: string[];
  lines: string[];
  hasOwnCouriers: boolean;
  isActive: boolean;
  sortOrder: number;
}

interface GovScheduleRow {
  id: string;
  scheduleId: string;
  targetGovernorate: string;
  dispatchDate: string;
  tripType: 'to_gov_courier' | 'to_customer_office';
  orderIds: string[];
  assignedCityDriverUid: string;
  assignedCityDriverName: string;
  shippingOfficeName: string;
  status: 'scheduled' | 'assigned' | 'dropped_at_office' | 'completed' | 'cancelled';
  waybillNo: string;
  waybillFeeYer: number;
  waybillProofUrl: string;
  waybillApprovalStatus: string;
}

function normalizeMode(raw: string): 'local' | 'gov_courier' | 'gov_office' {
  const m = raw.trim().toLowerCase();
  if (m === 'gov_courier') return 'gov_courier';
  if (m === 'governorate' || m === 'gov_office' || m === 'office') return 'gov_office';
  return 'local';
}

function fmtTime(val: unknown): string {
  if (!val) return '—';
  let d: Date | null = null;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) d = new Date(parsed);
  } else if (typeof val === 'object' && val !== null) {
    const obj = val as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') d = obj.toDate();
    else if (typeof obj.seconds === 'number') d = new Date(obj.seconds * 1000);
  }
  if (!d) return '—';
  return d.toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' });
}

export const DispatchControlScreen: React.FC<DispatchControlScreenProps> = ({ profile }) => {
  const [tab, setTab] = useState<DispatchTab>('monitor');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [couriers, setCouriers] = useState<CourierRow[]>([]);
  const [orders, setOrders] = useState<OrderDispatchRow[]>([]);
  const [zones, setZones] = useState<DeliveryZoneRow[]>([]);
  const [schedules, setSchedules] = useState<GovScheduleRow[]>([]);

  const [manualDriverByOrder, setManualDriverByOrder] = useState<Record<string, string>>({});

  // Zone form state
  const [zoneNameAr, setZoneNameAr] = useState('');
  const [zoneCity, setZoneCity] = useState('صنعاء');
  const [zoneGov, setZoneGov] = useState('صنعاء');
  const [zoneDistrictsText, setZoneDistrictsText] = useState('');
  const [zoneLinesText, setZoneLinesText] = useState('');
  const [zoneHasOwnCouriers, setZoneHasOwnCouriers] = useState(true);
  const [zoneSortOrder, setZoneSortOrder] = useState('10');

  // Gov schedule form state
  const [schedGov, setSchedGov] = useState('');
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedType, setSchedType] = useState<'to_gov_courier' | 'to_customer_office'>('to_customer_office');
  const [schedOffice, setSchedOffice] = useState('');
  const [schedDriverUid, setSchedDriverUid] = useState('');
  const [schedOrderIds, setSchedOrderIds] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const [usersSnap, ordersSnap, zonesSnap, schedSnap] = await Promise.all([
        getDocs(query(collection(fb.db, 'users'), limit(120))),
        getDocs(
          query(
            collection(fb.db, 'orders'),
            where('status', 'in', ['readyForPickup', 'ready', 'sorted', 'packed', 'shipped', 'outForDelivery', 'delivered']),
            orderBy('createdAt', 'desc'),
            limit(40),
          ),
        ),
        getDocs(query(collection(fb.db, 'delivery_zones'), limit(40))),
        getDocs(query(collection(fb.db, 'gov_dispatch_schedules'), limit(40))),
      ]);

      const courierList: CourierRow[] = [];
      usersSnap.docs.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        const pr = String(d.role ?? '').trim().toLowerCase();
        const rs = Array.isArray(d.roles) ? d.roles.map((r) => String(r).trim().toLowerCase()) : [];
        if (pr === 'courier' || pr === 'driver' || rs.includes('courier') || rs.includes('driver')) {
          courierList.push({
            uid: docSnap.id,
            name: String(d.displayName ?? d.name ?? 'مندوب'),
            phone: String(d.phone ?? d.phoneNormalized ?? ''),
            bikeOwnership: String(d.bikeOwnership ?? ''),
            governorate: String(d.governorate ?? ''),
            assignedZoneIds: Array.isArray(d.assignedZoneIds)
              ? d.assignedZoneIds.map((x) => String(x))
              : [],
            isAvailableForDispatch: d.isAvailableForDispatch !== false,
            isActive: d.isActive !== false,
            isTemporarilySuspended: d.isTemporarilySuspended === true,
            lastAssignedAt: d.lastAssignedAt,
          });
        }
      });
      setCouriers(courierList);

      setOrders(
        ordersSnap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const addr = (d.address && typeof d.address === 'object' ? d.address : {}) as Record<string, unknown>;
          return {
            id: docSnap.id,
            orderNo: String(d.orderNo ?? docSnap.id),
            customerName: String(d.customerName ?? ''),
            city: String(d.city ?? addr.city ?? d.shippingCity ?? ''),
            district: String(d.district ?? addr.district ?? ''),
            line: String(d.line ?? addr.line ?? ''),
            shippingMode: String(d.shippingMode ?? d.deliveryMode ?? d.deliveryType ?? 'local'),
            shippingGovernorate: String(d.shippingGovernorate ?? d.governorate ?? addr.city ?? ''),
            status: String(d.status ?? ''),
            assignedDriverId: String(d.assignedDriverId ?? ''),
            courierName: String(d.courierName ?? ''),
            assignedZoneId: String(d.assignedZoneId ?? ''),
            assignedAt: d.assignedAt,
            readyNotifiedAt: d.ready_notified_at ?? d.readyNotifiedAt,
            driverDepartedAt: d.driverDepartedAt,
            customerReadyAt: d.customerReadyAt,
            customerReady: d.customer_ready === true || d.customerReady === true,
            deliveredAt: d.deliveredAt,
            driverNoShowAt: d.driverNoShowAt,
            deliveryDeferred: d.isDeferred === true || d.deliveryDeferred === true,
            pinVerified: d.deliveryPinVerified === true || Boolean(d.deliveryPinVerifiedAt),
            hasSignature: Boolean(d.deliverySignatureUrl || d.signatureUrl),
            hasProofPhoto: Boolean(d.deliveryProofUrl || d.proofImageUrl || d.waybillProofUrl),
            remainingLocal: Number(d.remainingLocal ?? 0),
            currency: String(d.currency ?? 'YER'),
          };
        }),
      );

      setZones(
        zonesSnap.docs
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              zoneId: String(d.zoneId ?? docSnap.id),
              nameAr: String(d.nameAr ?? ''),
              city: String(d.city ?? ''),
              governorate: String(d.governorate ?? ''),
              districts: Array.isArray(d.districts) ? d.districts.map(String) : [],
              lines: Array.isArray(d.lines) ? d.lines.map(String) : [],
              hasOwnCouriers: d.hasOwnCouriers !== false,
              isActive: d.isActive !== false,
              sortOrder: Number(d.sortOrder ?? 0),
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );

      setSchedules(
        schedSnap.docs
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            return {
              id: docSnap.id,
              scheduleId: String(d.scheduleId ?? docSnap.id),
              targetGovernorate: String(d.targetGovernorate ?? ''),
              dispatchDate: String(d.dispatchDate ?? ''),
              tripType: (d.tripType === 'to_gov_courier' ? 'to_gov_courier' : 'to_customer_office') as
                | 'to_gov_courier'
                | 'to_customer_office',
              orderIds: Array.isArray(d.orderIds) ? d.orderIds.map(String) : [],
              assignedCityDriverUid: String(d.assignedCityDriverUid ?? ''),
              assignedCityDriverName: String(d.assignedCityDriverName ?? ''),
              shippingOfficeName: String(d.shippingOfficeName ?? ''),
              status: (String(d.status ?? 'scheduled') as GovScheduleRow['status']),
              waybillNo: String(d.waybillNo ?? ''),
              waybillFeeYer: Number(d.waybillFeeYer ?? 0),
              waybillProofUrl: String(d.waybillProofUrl ?? ''),
              waybillApprovalStatus: String(d.waybillApprovalStatus ?? ''),
            };
          })
          .sort((a, b) => a.dispatchDate.localeCompare(b.dispatchDate)),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل بيانات التوزيع');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const localReadyOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.status !== 'delivered' && normalizeMode(o.shippingMode) === 'local',
      ),
    [orders],
  );

  const govReadyOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.status !== 'delivered' && normalizeMode(o.shippingMode) !== 'local',
      ),
    [orders],
  );

  const handleAutoAssign = async (
    mode: 'zone_fair' | 'mixed_fair' | 'manual',
    scope: 'local' | 'gov',
    orderIds?: string[],
    manualDriverUid?: string,
  ) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const token = await getCurrentFirebaseIdToken();
    if (!token) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/dispatch/auto-assign`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ mode, scope, orderIds, manualDriverUid }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        assignedCount?: number;
        skippedCount?: number;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'تعذر تنفيذ التوزيع التلقائي');
      }
      setMsg(
        `تم إسناد ${json.assignedCount ?? 0} طلب بنجاح${
          (json.skippedCount ?? 0) > 0 ? ` (تُخطي ${json.skippedCount} لعدم توفر تغطية خط/مندوب)` : ''
        }.`,
      );
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'فشل التوزيع التلقائي');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb || !zoneNameAr.trim()) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const districts = zoneDistrictsText
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const lines = zoneLinesText
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const ref = await addDoc(collection(fb.db, 'delivery_zones'), {
        nameAr: zoneNameAr.trim(),
        city: zoneCity.trim(),
        governorate: zoneGov.trim() || zoneCity.trim(),
        districts,
        lines,
        hasOwnCouriers: zoneHasOwnCouriers,
        isActive: true,
        sortOrder: Number(zoneSortOrder) || 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(ref, { zoneId: ref.id });
      await writeSecurityLog(fb.db, {
        type: 'zone_updated',
        actorUid: profile.uid,
        details: { action: 'create', zoneId: ref.id, nameAr: zoneNameAr.trim() },
      });
      setZoneNameAr('');
      setZoneDistrictsText('');
      setZoneLinesText('');
      setMsg('تمت إضافة الخط / المربع السكني بنجاح.');
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إضافة الخط');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleZoneCourier = async (courier: CourierRow, zoneId: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const has = courier.assignedZoneIds.includes(zoneId);
    const nextIds = has
      ? courier.assignedZoneIds.filter((x) => x !== zoneId)
      : [...courier.assignedZoneIds, zoneId];
    setBusy(true);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'users', courier.uid), {
        assignedZoneIds: nextIds,
        updatedAt: serverTimestamp(),
      });
      setMsg(`تم تحديث خطوط المندوب ${courier.name}.`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث خطوط المندوب');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCourierGov = async (courier: CourierRow, governorate: string) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusy(true);
    setErr('');
    try {
      await updateDoc(doc(fb.db, 'users', courier.uid), {
        governorate: governorate.trim(),
        updatedAt: serverTimestamp(),
      });
      setMsg(`تم تحديث محافظة عمل ${courier.name}.`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث محافظة المندوب');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteZone = async (z: DeliveryZoneRow) => {
    if (!profile.isAdmin) return;
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusy(true);
    setErr('');
    try {
      await deleteDoc(doc(fb.db, 'delivery_zones', z.id));
      setMsg(`تم حذف الخط ${z.nameAr}.`);
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر حذف الخط');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb || !schedGov.trim() || !schedDate) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const drv = couriers.find((c) => c.uid === schedDriverUid);
      const ref = await addDoc(collection(fb.db, 'gov_dispatch_schedules'), {
        targetGovernorate: schedGov.trim(),
        dispatchDate: schedDate,
        tripType: schedType,
        orderIds: schedOrderIds,
        assignedCityDriverUid: drv?.uid || '',
        assignedCityDriverName: drv?.name || '',
        shippingOfficeName: schedOffice.trim(),
        status: drv ? 'assigned' : 'scheduled',
        waybillNo: '',
        waybillFeeYer: 0,
        waybillProofUrl: '',
        waybillApprovalStatus: '',
        createdByUid: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(ref, { scheduleId: ref.id });
      await writeSecurityLog(fb.db, {
        type: 'gov_schedule_created',
        actorUid: profile.uid,
        details: {
          scheduleId: ref.id,
          targetGovernorate: schedGov.trim(),
          dispatchDate: schedDate,
          ordersCount: schedOrderIds.length,
          assignedCityDriverUid: drv?.uid || '',
        },
      });
      setSchedGov('');
      setSchedOffice('');
      setSchedDriverUid('');
      setSchedOrderIds([]);
      setMsg('تم جدولة رحلة المحافظات بنجاح (أجر توصيل المندوب للمكتب: 0 ر.ي).');
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إنشاء جدول الرحلة');
    } finally {
      setBusy(false);
    }
  };

  const toggleSchedOrder = (oid: string) => {
    setSchedOrderIds((prev) =>
      prev.includes(oid) ? prev.filter((x) => x !== oid) : [...prev, oid],
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2">
            <Route className="h-5 w-5 text-emerald-600" />
            مركز التحكم والتوزيع العادل لخط السير
          </h1>
          <p className="text-xs text-slate-500">
            مراقبة المناديب والخطوط والمربعات السكنية وتوزيع المحلي منفصلاً عن المحافظات (دون عرض الأرباح — Spark-Safe).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث الآن
        </button>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-800 dark:text-rose-200">
          {err}
        </div>
      )}

      {/* التبويبات */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {[
          { id: 'monitor' as DispatchTab, label: 'المراقبة الحية لخط سير المناديب', icon: <Navigation className="h-3.5 w-3.5" /> },
          { id: 'assign' as DispatchTab, label: `توزيع الطلبات الجاهزة (${localReadyOrders.length} / ${govReadyOrders.length})`, icon: <Shuffle className="h-3.5 w-3.5" /> },
          { id: 'zones' as DispatchTab, label: `الخطوط والمربعات السكنية (${zones.length})`, icon: <MapPin className="h-3.5 w-3.5" /> },
          { id: 'gov_schedules' as DispatchTab, label: `جدول رحلات المحافظات (${schedules.length})`, icon: <CalendarDays className="h-3.5 w-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              tab === t.id
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* تبويب 1: المراقبة الحية */}
      {tab === 'monitor' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {couriers.map((c) => {
              const myOrders = orders.filter((o) => o.assignedDriverId === c.uid);
              const outCount = myOrders.filter((o) => o.status === 'outForDelivery').length;
              const readyCount = myOrders.filter((o) => o.customerReady).length;
              const deliveredCount = myOrders.filter((o) => o.status === 'delivered').length;
              const deferredCount = myOrders.filter((o) => o.deliveryDeferred).length;
              const noShowCount = myOrders.filter((o) => Boolean(o.driverNoShowAt)).length;
              return (
                <div
                  key={c.uid}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-black text-sm">{c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.phone || 'بدون رقم'} · {c.governorate || 'بدون محافظة'}
                      </div>
                    </div>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        c.isAvailableForDispatch && !c.isTemporarilySuspended && c.isActive
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {c.isTemporarilySuspended
                        ? 'موقوف مؤقتاً'
                        : c.isAvailableForDispatch
                          ? 'متاح للتوزيع'
                          : 'غير متاح'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                    <span className="rounded bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200 px-1.5 py-0.5">
                      {c.bikeOwnership === 'company'
                        ? 'دراجة شركة'
                        : c.bikeOwnership === 'own'
                          ? 'دراجة خاصة'
                          : 'ملكية غير محددة'}
                    </span>
                    {c.assignedZoneIds.map((zid) => {
                      const z = zones.find((x) => x.zoneId === zid || x.id === zid);
                      return (
                        <span
                          key={zid}
                          className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5"
                        >
                          {z?.nameAr || zid}
                        </span>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-5 gap-1 pt-1 text-center text-[10px] border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="font-black text-slate-900 dark:text-white">{myOrders.length}</div>
                      <div className="text-slate-500">مسند</div>
                    </div>
                    <div>
                      <div className="font-black text-sky-600">{outCount}</div>
                      <div className="text-slate-500">خرج</div>
                    </div>
                    <div>
                      <div className="font-black text-indigo-600">{readyCount}</div>
                      <div className="text-slate-500">جاهز</div>
                    </div>
                    <div>
                      <div className="font-black text-emerald-600">{deliveredCount}</div>
                      <div className="text-slate-500">سُلّم</div>
                    </div>
                    <div>
                      <div className="font-black text-amber-600">{deferredCount + noShowCount}</div>
                      <div className="text-slate-500">تأجيل/تعذر</div>
                    </div>
                  </div>
                </div>
              );
            })}
            {couriers.length === 0 && (
              <div className="col-span-full text-center text-xs text-slate-500 py-6">
                لا يوجد مناديب مسجلين حالياً.
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 font-black text-xs">
              الخط الزمني الحي للطلبات المسندة (آخر 40 طلباً — دون عرض الأرباح)
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {orders.filter((o) => o.assignedDriverId).map((o) => (
                <div key={o.id} className="p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-black flex items-center gap-2">
                      <span>#{o.orderNo}</span>
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold">
                        {o.courierName || o.assignedDriverId}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {o.city} {o.district ? `— ${o.district}` : ''}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                      <span>إسناد: {fmtTime(o.assignedAt)}</span>
                      <span>← انطلاق: {fmtTime(o.driverDepartedAt || o.readyNotifiedAt)}</span>
                      <span>← عميل جاهز: {fmtTime(o.customerReadyAt)}</span>
                      <span>← تسليم: {fmtTime(o.deliveredAt)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    {o.pinVerified && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5">
                        <CheckCircle2 className="h-3 w-3" /> PIN التحقق
                      </span>
                    )}
                    {o.hasSignature && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5">
                        <CheckCircle2 className="h-3 w-3" /> التوقيع
                      </span>
                    )}
                    {o.hasProofPhoto && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5">
                        <CheckCircle2 className="h-3 w-3" /> صورة الإثبات
                      </span>
                    )}
                    {o.deliveryDeferred && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 text-amber-800 px-1.5 py-0.5">
                        <AlertTriangle className="h-3 w-3" /> مؤجّل
                      </span>
                    )}
                    {Boolean(o.driverNoShowAt) && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-rose-100 text-rose-800 px-1.5 py-0.5">
                        <AlertTriangle className="h-3 w-3" /> تعذر/عدم رد
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* تبويب 2: توزيع الطلبات الجاهزة (فصل إلزامي بين المحلي والمحافظات) */}
      {tab === 'assign' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* قائمة 1: المحلي */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black text-sm flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                <Truck className="h-4 w-4" />
                طلبات التوصيل المحلي ({localReadyOrders.length})
              </h2>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAutoAssign('zone_fair', 'local')}
                  className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
                >
                  توزيع عادل حسب الخطوط
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAutoAssign('mixed_fair', 'local')}
                  className="rounded-lg bg-slate-800 text-white px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
                >
                  توزيع مختلط
                </button>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {localReadyOrders.map((o) => (
                <div key={o.id} className="py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black">#{o.orderNo} — {o.customerName || 'عميل'}</span>
                    <span className="text-[10px] font-bold rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5">
                      {o.courierName || 'غير مسند'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {o.city} {o.district ? `— ${o.district}` : ''} {o.line ? `— ${o.line}` : ''}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={manualDriverByOrder[o.id] ?? o.assignedDriverId}
                      onChange={(e) =>
                        setManualDriverByOrder((prev) => ({ ...prev, [o.id]: e.target.value }))
                      }
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                    >
                      <option value="">اختر مندوباً يدوياً...</option>
                      {couriers.map((c) => (
                        <option key={c.uid} value={c.uid}>
                          {c.name} ({c.governorate || 'بدون محافظة'})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || !(manualDriverByOrder[o.id] || '')}
                      onClick={() =>
                        void handleAutoAssign('manual', 'local', [o.id], manualDriverByOrder[o.id])
                      }
                      className="rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 py-1 text-[11px] font-bold disabled:opacity-40"
                    >
                      إسناد
                    </button>
                  </div>
                </div>
              ))}
              {localReadyOrders.length === 0 && (
                <div className="text-center text-xs text-slate-500 py-6">لا توجد طلبات توصيل محلي جاهزة.</div>
              )}
            </div>
          </div>

          {/* قائمة 2: المحافظات الأخرى */}
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black text-sm flex items-center gap-1.5 text-indigo-800 dark:text-indigo-300">
                <MapPin className="h-4 w-4" />
                طلبات المحافظات الأخرى ({govReadyOrders.length})
              </h2>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAutoAssign('zone_fair', 'gov')}
                className="rounded-lg bg-indigo-600 text-white px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
              >
                توزيع لمندوب المحافظة
              </button>
            </div>
            <p className="text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/30 rounded-lg px-2.5 py-1.5">
              مفصولة تماماً عن المحلي — لطرود مكاتب الشحن استخدم تبويب «جدول رحلات المحافظات» (أجر مندوب المدينة للمكتب: <b>0 ر.ي</b>).
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
              {govReadyOrders.map((o) => (
                <div key={o.id} className="py-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black">#{o.orderNo} — {o.shippingGovernorate || o.city}</span>
                    <span className="text-[10px] font-bold rounded bg-indigo-100 text-indigo-800 px-1.5 py-0.5">
                      {normalizeMode(o.shippingMode) === 'gov_courier' ? 'مندوب محافظة' : 'مكتب شحن'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {o.customerName || 'عميل'} · مسند إلى: {o.courierName || 'غير مسند'}
                  </div>
                </div>
              ))}
              {govReadyOrders.length === 0 && (
                <div className="text-center text-xs text-slate-500 py-6">لا توجد طلبات محافظات جاهزة.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* تبويب 3: الخطوط والمربعات السكنية */}
      {tab === 'zones' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateZone}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
          >
            <div className="md:col-span-3 font-black text-sm">إضافة خط / مربع سكني جديد</div>
            <input
              required
              value={zoneNameAr}
              onChange={(e) => setZoneNameAr(e.target.value)}
              placeholder="الاسم بالعربية (مثال: صنعاء - خط حدة والسبعين)"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <input
              required
              value={zoneCity}
              onChange={(e) => setZoneCity(e.target.value)}
              placeholder="المدينة (مثل: صنعاء)"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <input
              value={zoneGov}
              onChange={(e) => setZoneGov(e.target.value)}
              placeholder="المحافظة (مثل: صنعاء)"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <input
              value={zoneDistrictsText}
              onChange={(e) => setZoneDistrictsText(e.target.value)}
              placeholder="المربعات والأحياء مفصولة بفاصلة"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <input
              value={zoneLinesText}
              onChange={(e) => setZoneLinesText(e.target.value)}
              placeholder="الخطوط المطابقة لـ order.line مفصولة بفاصلة"
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 font-bold">
                <input
                  type="checkbox"
                  checked={zoneHasOwnCouriers}
                  onChange={(e) => setZoneHasOwnCouriers(e.target.checked)}
                />
                يتوفر مناديب يمن سيلو
              </label>
              <input
                type="number"
                value={zoneSortOrder}
                onChange={(e) => setZoneSortOrder(e.target.value)}
                className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                placeholder="ترتيب"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                حفظ الخط السكني
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {zones.map((z) => (
              <div key={z.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-black">{z.nameAr}</div>
                    <div className="text-[11px] text-slate-500">
                      {z.city} / {z.governorate} · {z.hasOwnCouriers ? 'مندوب يمن سيلو' : 'مكتب شحن'}
                    </div>
                  </div>
                  {profile.isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteZone(z)}
                      className="text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 p-1 rounded-lg"
                      title="حذف الخط"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-[11px]">الأحياء: {z.districts.join('، ') || '—'}</div>
                <div className="text-[11px]">الخطوط: {z.lines.join('، ') || '—'}</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="font-black text-sm flex items-center gap-1.5">
              <Users className="h-4 w-4" />
              ربط المناديب بالخطوط والمحافظة
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {couriers.map((c) => (
                <div key={c.uid} className="py-2.5 flex flex-col gap-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-black">{c.name}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">المحافظة:</span>
                      <input
                        defaultValue={c.governorate}
                        onBlur={(e) => {
                          if (e.target.value !== c.governorate) {
                            void handleUpdateCourierGov(c, e.target.value);
                          }
                        }}
                        className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px]"
                        placeholder="صنعاء / تعز..."
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {zones.map((z) => {
                      const active = c.assignedZoneIds.includes(z.zoneId) || c.assignedZoneIds.includes(z.id);
                      return (
                        <button
                          key={z.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleZoneCourier(c, z.zoneId || z.id)}
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold border ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {z.nameAr}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* تبويب 4: جدول رحلات المحافظات لمكتب الشحن */}
      {tab === 'gov_schedules' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateSchedule}
            className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs"
          >
            <div className="font-black text-sm">
              جدولة رحلة محافظات / تسليم لمكتب الشحن (أجر المندوب للمكتب: 0 ر.ي مجاني للشركة)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                required
                value={schedGov}
                onChange={(e) => setSchedGov(e.target.value)}
                placeholder="المحافظة المستهدفة (تعز، عدن، حضرموت...)"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <input
                required
                type="date"
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
              />
              <select
                value={schedType}
                onChange={(e) => setSchedType(e.target.value as 'to_gov_courier' | 'to_customer_office')}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="to_customer_office">طرود عملاء عبر مكتب الشحن</option>
                <option value="to_gov_courier">طرود لمندوبنا بالمحافظة الأخرى</option>
              </select>
              <select
                value={schedDriverUid}
                onChange={(e) => setSchedDriverUid(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
              >
                <option value="">إسناد لاحقاً لمندوب مدينة...</option>
                {couriers.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.name} ({c.governorate || 'بدون محافظة'})
                  </option>
                ))}
              </select>
            </div>
            <input
              value={schedOffice}
              onChange={(e) => setSchedOffice(e.target.value)}
              placeholder="اسم مكتب الشحن المقترح (اختياري)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2"
            />
            <div className="space-y-1">
              <div className="font-bold text-[11px] text-slate-600 dark:text-slate-300">
                اختر طلبات المحافظات للضم للرحلة ({schedOrderIds.length} محدد):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {govReadyOrders.map((o) => {
                  const selected = schedOrderIds.includes(o.id);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => toggleSchedOrder(o.id)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold border ${
                        selected
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      #{o.orderNo} ({o.shippingGovernorate || o.city})
                    </button>
                  );
                })}
                {govReadyOrders.length === 0 && (
                  <span className="text-[11px] text-slate-500">لا توجد طلبات محافظات جاهزة حالياً.</span>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              إنشاء رحلة المحافظات
            </button>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {schedules.map((s) => (
              <div key={s.id} className="p-3 text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-black">
                    {s.targetGovernorate} — {s.dispatchDate} ({s.orderIds.length} طلبات)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {s.tripType === 'to_gov_courier' ? 'إلى مندوب محافظة' : 'إلى مكتب شحن عملاء'} ·
                    المندوب المكلّف: {s.assignedCityDriverName || 'غير مسند'} ·
                    المكتب: {s.shippingOfficeName || '—'}
                  </div>
                  {s.waybillNo && (
                    <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                      بوليصة: {s.waybillNo} · القيمة: {s.waybillFeeYer} ر.ي · الاعتماد: {s.waybillApprovalStatus || 'بانتظار المراجعة'}
                    </div>
                  )}
                </div>
                <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[10px] font-bold">
                  {s.status}
                </span>
              </div>
            ))}
            {schedules.length === 0 && (
              <div className="text-center text-xs text-slate-500 py-6">لا توجد رحلات محافظات مجدولة حالياً.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
