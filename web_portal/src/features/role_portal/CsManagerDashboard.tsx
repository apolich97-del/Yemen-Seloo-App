import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  UserPlus,
  UserX,
  UserCheck,
  Users,
  ArrowLeftRight,
} from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { CsOrdersSupervisionTab } from './CsOrdersSupervisionTab';
import { CsPerformanceTab } from './CsPerformanceTab';
import { CsDirectivesTab, CsWarningsTab } from './CsWarningsDirectivesTabs';
import { StaffGuideEditorSection } from './StaffGuideEditorSection';
import {
  ROLE_LABELS_AR,
  TICKET_STATUS_LABELS,
  formatTimestampAr,
  resolveAuthWorkerUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

type DashTab =
  | 'staff'
  | 'dispatch'
  | 'warnings'
  | 'announcements'
  | 'guides'
  | 'orders_supervision'
  | 'performance';

interface CsStaffMember {
  uid: string;
  fullName: string;
  phone: string;
  role: string;
  isActive: boolean;
  isTemporarilySuspended: boolean;
  suspendedReason: string;
}

interface ManagedTicket {
  id: string;
  collection: 'support_requests' | 'pricing_requests';
  customerName: string;
  status: string;
  claimedByUid: string;
  claimedByName: string;
  updatedAt?: unknown;
}

interface CsManagerDashboardProps {
  profile: VerifiedStaffProfile;
  onOpenOrderJourney?: (orderId: string) => void;
}

export const CsManagerDashboard: React.FC<CsManagerDashboardProps> = ({ profile, onOpenOrderJourney }) => {
  const [activeTab, setActiveTab] = useState<DashTab>('staff');
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  // Staff tab state (lazy loaded)
  const [staffLoaded, setStaffLoaded] = useState(false);
  const [staff, setStaff] = useState<CsStaffMember[]>([]);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<'cs' | 'support'>('cs');
  const [createdPinInfo, setCreatedPinInfo] = useState<{
    name: string;
    phone: string;
    tempPin: string;
    remainingToday: number;
    dailyLimit: number;
  } | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<CsStaffMember | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  // Dispatch tab state (lazy loaded)
  const [dispatchLoaded, setDispatchLoaded] = useState(false);
  const [tickets, setTickets] = useState<ManagedTicket[]>([]);
  const [stuckOnly, setStuckOnly] = useState(false);
  const [reassignTargets, setReassignTargets] = useState<Record<string, string>>({});

  const loadStaff = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(collection(fb.db, 'users'), where('role', 'in', ['cs', 'support']), limit(30)),
      );
      setStaff(
        snap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            uid: d.id,
            fullName: String(m.fullName ?? m.displayName ?? m.name ?? 'موظف'),
            phone: String(m.phone ?? ''),
            role: String(m.role ?? 'cs'),
            isActive: m.isActive !== false,
            isTemporarilySuspended: m.isTemporarilySuspended === true,
            suspendedReason: String(m.suspendedReason ?? ''),
          };
        }),
      );
      setStaffLoaded(true);
    } catch (e) {
      setErr(`تعذر تحميل قائمة الموظفين: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTickets = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      // Ensure staff list is loaded so we can highlight tickets stuck on suspended staff.
      if (!staffLoaded) {
        const stSnap = await getDocs(
          query(collection(fb.db, 'users'), where('role', 'in', ['cs', 'support']), limit(30)),
        );
        setStaff(
          stSnap.docs.map((d) => {
            const m = d.data() as Record<string, unknown>;
            return {
              uid: d.id,
              fullName: String(m.fullName ?? m.displayName ?? m.name ?? 'موظف'),
              phone: String(m.phone ?? ''),
              role: String(m.role ?? 'cs'),
              isActive: m.isActive !== false,
              isTemporarilySuspended: m.isTemporarilySuspended === true,
              suspendedReason: String(m.suspendedReason ?? ''),
            };
          }),
        );
        setStaffLoaded(true);
      }

      const [supSnap, prSnap] = await Promise.all([
        getDocs(
          query(
            collection(fb.db, 'support_requests'),
            where('status', 'in', ['pending', 'open', 'in_review', 'in_progress']),
            orderBy('updatedAt', 'desc'),
            limit(25),
          ),
        ).catch(() =>
          getDocs(
            query(
              collection(fb.db, 'support_requests'),
              where('status', 'in', ['pending', 'open', 'in_review', 'in_progress']),
              limit(25),
            ),
          ),
        ),
        getDocs(
          query(
            collection(fb.db, 'pricing_requests'),
            where('status', 'in', ['pending_review', 'in_review']),
            orderBy('updatedAt', 'desc'),
            limit(25),
          ),
        ).catch(() =>
          getDocs(
            query(
              collection(fb.db, 'pricing_requests'),
              where('status', 'in', ['pending_review', 'in_review']),
              limit(25),
            ),
          ),
        ),
      ]);

      const merged: ManagedTicket[] = [
        ...supSnap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            collection: 'support_requests' as const,
            customerName: String(m.name ?? 'عميل'),
            status: String(m.status ?? 'pending'),
            claimedByUid: String(m.claimedByUid ?? ''),
            claimedByName: String(m.claimedByName ?? ''),
            updatedAt: m.updatedAt ?? m.createdAt,
          };
        }),
        ...prSnap.docs.map((d) => {
          const m = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            collection: 'pricing_requests' as const,
            customerName: String(m.customerName ?? 'عميل'),
            status: String(m.status ?? 'pending_review'),
            claimedByUid: String(m.claimedByUid ?? ''),
            claimedByName: String(m.claimedByName ?? ''),
            updatedAt: m.updatedAt ?? m.createdAt,
          };
        }),
      ];
      setTickets(merged);
      setDispatchLoaded(true);
    } catch (e) {
      setErr(`تعذر تحميل التذاكر: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [staffLoaded]);

  // Lazy load ONLY the opened tab (protects Spark read quota).
  const openTab = (next: DashTab) => {
    setActiveTab(next);
    setErr('');
    setMsg('');
    if (next === 'staff' && !staffLoaded) void loadStaff();
    if (next === 'dispatch' && !dispatchLoaded) void loadTickets();
  };

  React.useEffect(() => {
    if (!staffLoaded) void loadStaff();
  }, [staffLoaded, loadStaff]);

  const suspendedUids = useMemo(
    () => new Set(staff.filter((s) => s.isTemporarilySuspended || !s.isActive).map((s) => s.uid)),
    [staff],
  );
  const activeStaff = useMemo(
    () => staff.filter((s) => s.isActive && !s.isTemporarilySuspended),
    [staff],
  );

  const stuckTickets = useMemo(
    () => tickets.filter((t) => Boolean(t.claimedByUid) && suspendedUids.has(t.claimedByUid)),
    [tickets, suspendedUids],
  );
  const visibleTickets = stuckOnly ? stuckTickets : tickets;

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) return;
    setBusyKey('create_staff');
    setErr('');
    setMsg('');
    setCreatedPinInfo(null);
    try {
      const token = await fb.auth.currentUser.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/create-staff`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: newName.trim(),
          phone: newPhone.trim(),
          role: newRole,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        fullName?: string;
        phone?: string;
        tempPin?: string;
        remainingToday?: number;
        dailyLimit?: number;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `تعذر إنشاء الموظف (${res.status})`);
      }
      setCreatedPinInfo({
        name: String(json.fullName ?? newName.trim()),
        phone: String(json.phone ?? newPhone.trim()),
        tempPin: String(json.tempPin ?? ''),
        remainingToday: Number(json.remainingToday ?? 0),
        dailyLimit: Number(json.dailyLimit ?? 2),
      });
      setNewName('');
      setNewPhone('');
      setMsg('تم إنشاء حساب الموظف بنجاح — سيُطلب منه تغيير الرمز السري عند أول دخول.');
      await loadStaff();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleSuspend = async (member: CsStaffMember, suspend: boolean, reason = '') => {
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) return;
    setBusyKey(member.uid);
    setErr('');
    setMsg('');
    try {
      const token = await fb.auth.currentUser.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/toggle-suspend`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUid: member.uid, suspend, reason }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'تعذر تحديث حالة الحساب');
      setMsg(
        suspend
          ? `تم إيقاف حساب ${member.fullName} مؤقتاً وإبطال جلسته.`
          : `تمت إعادة تفعيل حساب ${member.fullName}.`,
      );
      setSuspendTarget(null);
      setSuspendReason('');
      await loadStaff();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusyKey('');
    }
  };

  const handleReassign = async (t: ManagedTicket, targetUid: string) => {
    const fb = getSparkFirebase();
    if (!fb || !fb.auth.currentUser) return;
    setBusyKey(`${t.collection}_${t.id}`);
    setErr('');
    setMsg('');
    try {
      const token = await fb.auth.currentUser.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/reassign-ticket`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection: t.collection,
          ticketId: t.id,
          targetUid,
          reason: targetUid ? 'إعادة توزيع من لوحة مشرف خدمة العملاء' : 'إرجاع للطابور العام',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'تعذر إعادة الإسناد');
      setMsg(targetUid ? 'تمت إعادة إسناد التذكرة بنجاح.' : 'تم إرجاع التذكرة للطابور العام.');
      await loadTickets();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusyKey('');
    }
  };

  if (!profile.isCsManager && !profile.isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm font-bold text-rose-800">
        هذه اللوحة مخصصة لمشرف خدمة العملاء والإدارة فقط.
      </div>
    );
  }

  return (
    <div dir="rtl" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-5 w-5 text-indigo-600" />
            لوحة مشرف خدمة العملاء
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            إدارة الفريق وتوزيع التذاكر النشطة فقط (معزولة تماماً عن البيانات المالية والبنكية).
          </p>
        </div>
        <button
          type="button"
          onClick={() => (activeTab === 'staff' ? void loadStaff() : activeTab === 'dispatch' ? void loadTickets() : undefined)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'staff' as const, label: 'إدارة الموظفين' },
          { key: 'dispatch' as const, label: 'توزيع المهام' },
          { key: 'warnings' as const, label: 'الإنذارات' },
          { key: 'announcements' as const, label: 'التعاميم' },
          { key: 'guides' as const, label: 'الدليل المصوّر' },
          { key: 'orders_supervision' as const, label: 'الإشراف على الطلبات' },
          { key: 'performance' as const, label: 'الأداء' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => openTab(t.key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              activeTab === t.key
                ? 'bg-indigo-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-200">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-200">{msg}</div>}

      {activeTab === 'staff' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateStaff}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="text-sm font-black flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-indigo-600" />
              إنشاء حساب موظف خدمة عملاء أو دعم (حد يومي آمن)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="الاسم الكامل للموظف"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <input
                required
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="رقم الهاتف اليمني (مثال: 77XXXXXXX)"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'cs' | 'support')}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs font-bold"
              >
                <option value="cs">خدمة العملاء</option>
                <option value="support">الدعم الفني</option>
              </select>
              <button
                type="submit"
                disabled={busyKey === 'create_staff'}
                className="rounded-xl bg-indigo-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {busyKey === 'create_staff' ? 'جارٍ الإنشاء...' : 'إنشاء الحساب'}
              </button>
            </div>
            {createdPinInfo && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs space-y-1">
                <div><b>تم إنشاء الحساب:</b> {createdPinInfo.name} ({createdPinInfo.phone})</div>
                <div><b>الرمز السري المؤقت (يظهر مرة واحدة):</b> <span dir="ltr" className="font-mono text-sm font-black">{createdPinInfo.tempPin}</span></div>
                <div className="text-slate-600 dark:text-slate-300">
                  المتبقي من الحد اليومي: <b>{createdPinInfo.remainingToday}</b> من أصل {createdPinInfo.dailyLimit}
                </div>
              </div>
            )}
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {staff.map((m) => (
              <div
                key={m.uid}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-black">{m.fullName}</div>
                    <div className="text-xs text-slate-500" dir="ltr">{m.phone || '—'}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold">
                      {ROLE_LABELS_AR[m.role] || 'موظف'}
                    </span>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                        m.isTemporarilySuspended || !m.isActive
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                      }`}
                    >
                      {m.isTemporarilySuspended ? 'موقوف مؤقتاً' : m.isActive ? 'نشط' : 'معطّل'}
                    </span>
                  </div>
                </div>
                {m.isTemporarilySuspended && m.suspendedReason && (
                  <div className="text-[11px] text-rose-600 font-bold">سبب الإيقاف: {m.suspendedReason}</div>
                )}
                <div className="pt-1">
                  {m.isTemporarilySuspended ? (
                    <button
                      type="button"
                      disabled={busyKey === m.uid}
                      onClick={() => void handleToggleSuspend(m, false)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      إعادة التفعيل
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey === m.uid}
                      onClick={() => {
                        setSuspendTarget(m);
                        setSuspendReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-600 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                    >
                      <UserX className="h-3.5 w-3.5" />
                      إيقاف مؤقت
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'dispatch' && (
        <div className="space-y-3">
          {stuckTickets.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4" />
                يوجد {stuckTickets.length} تذكرة نشطة عالقة عند موظف موقوف مؤقتاً!
              </div>
              <button
                type="button"
                onClick={() => setStuckOnly((v) => !v)}
                className="rounded-lg bg-amber-600 text-white px-3 py-1 text-[11px] font-bold"
              >
                {stuckOnly ? 'عرض كل التذاكر' : 'تصفية العالقة فقط'}
              </button>
            </div>
          )}

          {/* Active count per staff member */}
          <div className="flex flex-wrap gap-2">
            {activeStaff.map((s) => {
              const count = tickets.filter((t) => t.claimedByUid === s.uid).length;
              return (
                <div
                  key={s.uid}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold"
                >
                  {s.fullName}: <span className="text-indigo-600">{count}</span>
                </div>
              );
            })}
          </div>

          {visibleTickets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              لا توجد تذاكر مطابقة للتصفية الحالية.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleTickets.map((t) => {
                const isStuck = Boolean(t.claimedByUid) && suspendedUids.has(t.claimedByUid);
                const key = `${t.collection}_${t.id}`;
                const selected = reassignTargets[key] ?? '';
                return (
                  <div
                    key={key}
                    className={`rounded-2xl border p-4 space-y-2 ${
                      isStuck
                        ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs space-y-0.5">
                        <div className="font-black text-sm flex items-center gap-2">
                          {t.customerName}
                          <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold">
                            {t.collection === 'support_requests' ? 'تذكرة دعم' : 'طلب تسعير'}
                          </span>
                          {isStuck && (
                            <span className="rounded-md bg-amber-200 text-amber-900 px-2 py-0.5 text-[10px] font-black">
                              عالقة عند موظف موقوف
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500">
                          المستلم: <b>{t.claimedByName || 'غير مستلمة'}</b> · آخر تحديث: {formatTimestampAr(t.updatedAt)}
                        </div>
                      </div>
                      <span className="rounded-lg bg-sky-100 text-sky-900 px-2 py-0.5 text-[11px] font-bold">
                        {TICKET_STATUS_LABELS[t.status] || 'مفتوحة'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={selected}
                        onChange={(e) => setReassignTargets((p) => ({ ...p, [key]: e.target.value }))}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                      >
                        <option value="">إرجاع للطابور العام</option>
                        {activeStaff.map((s) => (
                          <option key={s.uid} value={s.uid}>
                            إسناد إلى: {s.fullName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyKey === key}
                        onClick={() => void handleReassign(t, selected)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        تنفيذ التوزيع
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'warnings' && (
        <CsWarningsTab
          profile={profile}
          staff={staff}
          onEnsureStaff={() => {
            if (!staffLoaded) void loadStaff();
          }}
        />
      )}

      {activeTab === 'announcements' && (
        <CsDirectivesTab
          profile={profile}
          staff={staff}
          onEnsureStaff={() => {
            if (!staffLoaded) void loadStaff();
          }}
        />
      )}

      {activeTab === 'guides' && <StaffGuideEditorSection profile={profile} />}

      {activeTab === 'orders_supervision' && (
        <CsOrdersSupervisionTab
          profile={profile}
          staff={staff}
          onEnsureStaff={() => {
            if (!staffLoaded) void loadStaff();
          }}
          onOpenJourney={(orderId) => onOpenOrderJourney?.(orderId)}
        />
      )}

      {activeTab === 'performance' && (
        <CsPerformanceTab
          staff={staff}
          onEnsureStaff={() => {
            if (!staffLoaded) void loadStaff();
          }}
        />
      )}

      {/* Modal: Mandatory reason for temporary suspension */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-black">إيقاف مؤقت — {suspendTarget.fullName}</h2>
            <p className="text-xs text-slate-500">
              سيتم منع الموظف فوراً من القراءة والكتابة وإبطال جلسته النشطة ومنع تسجيل الدخول حتى إعادة التفعيل.
            </p>
            <textarea
              rows={3}
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="سبب الإيقاف المؤقت (إلزامي — 3 أحرف على الأقل)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={suspendReason.trim().length < 3 || busyKey === suspendTarget.uid}
                onClick={() => void handleToggleSuspend(suspendTarget, true, suspendReason.trim())}
                className="rounded-xl bg-rose-600 text-white px-4 py-1.5 text-xs font-bold disabled:opacity-50"
              >
                تأكيد الإيقاف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
