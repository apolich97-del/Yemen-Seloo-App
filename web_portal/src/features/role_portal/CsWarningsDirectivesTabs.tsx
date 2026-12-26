import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Megaphone,
  RefreshCw,
  Send,
  ShieldOff,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  WARNING_SEVERITY_LABELS,
  WARNING_STATUS_LABELS,
  formatTimestampAr,
  resolveAuthWorkerUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

export interface SimpleCsStaff {
  uid: string;
  fullName: string;
  phone: string;
  role: string;
  isActive: boolean;
  isTemporarilySuspended: boolean;
}

interface WarningRow {
  id: string;
  targetUid: string;
  targetName: string;
  issuedByUid: string;
  issuedByName: string;
  severity: string;
  reason: string;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  status: string;
  acknowledgedAt: unknown;
  employeeReply: string | null;
  revokedReason?: string | null;
  createdAt?: unknown;
}

interface DirectiveRow {
  id: string;
  title: string;
  body: string;
  targetScope: 'all_cs' | 'single';
  targetUid: string | null;
  targetName: string | null;
  requiresAck: boolean;
  isActive: boolean;
  expiresAt: string | null;
  readByUids: string[];
  issuedByName: string;
  createdAt?: unknown;
}

export const CsWarningsTab: React.FC<{
  profile: VerifiedStaffProfile;
  staff: SimpleCsStaff[];
  onEnsureStaff: () => void;
}> = ({ profile, staff, onEnsureStaff }) => {
  const [rows, setRows] = useState<WarningRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [targetUid, setTargetUid] = useState('');
  const [severity, setSeverity] = useState<'notice' | 'warning' | 'final_warning'>('warning');
  const [reason, setReason] = useState('');
  const [relatedEntityType, setRelatedEntityType] = useState('');
  const [relatedEntityId, setRelatedEntityId] = useState('');

  const [filterStaff, setFilterStaff] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  const warnableStaff = useMemo(
    () =>
      staff.filter((s) =>
        profile.isAdmin ? s.uid !== profile.uid : s.role === 'cs' || s.role === 'support',
      ),
    [staff, profile.isAdmin, profile.uid],
  );

  const loadWarnings = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(collection(fb.db, 'staff_warnings'), orderBy('createdAt', 'desc'), limit(25)),
      );
      setRows(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            targetUid: String(data.targetUid ?? ''),
            targetName: String(data.targetName ?? 'موظف'),
            issuedByUid: String(data.issuedByUid ?? ''),
            issuedByName: String(data.issuedByName ?? 'مشرف'),
            severity: String(data.severity ?? 'warning'),
            reason: String(data.reason ?? ''),
            relatedEntityType: data.relatedEntityType ? String(data.relatedEntityType) : null,
            relatedEntityId: data.relatedEntityId ? String(data.relatedEntityId) : null,
            status: String(data.status ?? 'active'),
            acknowledgedAt: data.acknowledgedAt ?? null,
            employeeReply: data.employeeReply ? String(data.employeeReply) : null,
            revokedReason: data.revokedReason ? String(data.revokedReason) : null,
            createdAt: data.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الإنذارات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onEnsureStaff();
    void loadWarnings();
  }, [onEnsureStaff, loadWarnings]);

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    const user = fb?.auth.currentUser;
    if (!fb || !user) return;
    setBusyKey('issue');
    setErr('');
    setMsg('');
    try {
      const idToken = await user.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/issue-warning`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          idToken,
          targetUid,
          severity,
          reason: reason.trim(),
          relatedEntityType: relatedEntityType || undefined,
          relatedEntityId: relatedEntityId.trim() || undefined,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'تعذر إصدار الإنذار');
      setMsg('تم إصدار الإنذار وتوثيقه وإرسال الإشعار للموظف.');
      setReason('');
      setRelatedEntityType('');
      setRelatedEntityId('');
      await loadWarnings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إصدار الإنذار');
    } finally {
      setBusyKey('');
    }
  };

  const handleRevoke = async (w: WarningRow) => {
    const fb = getSparkFirebase();
    if (!fb || !profile.isAdmin) return;
    setBusyKey(w.id);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'staff_warnings', w.id), {
        status: 'revoked_by_admin',
        revokedByUid: profile.uid,
        revokedAt: serverTimestamp(),
        revokedReason: 'تم إلغاء الإنذار من الإدارة',
        updatedAt: serverTimestamp(),
      });
      setMsg('تم إلغاء الإنذار من الإدارة.');
      await loadWarnings();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إلغاء الإنذار');
    } finally {
      setBusyKey('');
    }
  };

  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (filterStaff === 'all' || r.targetUid === filterStaff) &&
          (filterStatus === 'all' || r.status === filterStatus),
      ),
    [rows, filterStaff, filterStatus],
  );

  return (
    <div className="space-y-4">
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      <form
        onSubmit={(e) => void handleIssue(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-black">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          إصدار إنذار / تنبيه جديد (عبر الخادم الآمن)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <select
            required
            value={targetUid}
            onChange={(e) => setTargetUid(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          >
            <option value="">اختر الموظف المستهدف...</option>
            {warnableStaff.map((s) => (
              <option key={s.uid} value={s.uid}>
                {s.fullName} ({s.role})
              </option>
            ))}
          </select>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as 'notice' | 'warning' | 'final_warning')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          >
            <option value="notice">تنبيه</option>
            <option value="warning">إنذار</option>
            <option value="final_warning">إنذار نهائي</option>
          </select>
          <select
            value={relatedEntityType}
            onChange={(e) => setRelatedEntityType(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          >
            <option value="">بدون مرجع مرتبط</option>
            <option value="order">طلب</option>
            <option value="support_request">تذكرة دعم</option>
            <option value="pricing_request">طلب تسعير</option>
          </select>
        </div>
        {relatedEntityType && (
          <input
            value={relatedEntityId}
            onChange={(e) => setRelatedEntityId(e.target.value)}
            placeholder="رقم الطلب / التذكرة المرتبطة (اختياري)"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          />
        )}
        <textarea
          required
          minLength={5}
          maxLength={500}
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="سبب الإنذار بالتفصيل (5 إلى 500 حرف)..."
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busyKey === 'issue' || !targetUid || reason.trim().length < 5}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busyKey === 'issue' ? 'جارٍ الإصدار...' : 'إصدار الإنذار'}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <select
            value={filterStaff}
            onChange={(e) => setFilterStaff(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">جميع الموظفين</option>
            {staff.map((s) => (
              <option key={s.uid} value={s.uid}>
                {s.fullName}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">جميع الحالات</option>
            <option value="active">نشط</option>
            <option value="acknowledged">مُقرَّر به</option>
            <option value="appealed">مُعترض عليه</option>
            <option value="revoked_by_admin">مُلغى من الإدارة</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => void loadWarnings()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          لا توجد إنذارات مطابقة للتصفية الحالية.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((w) => (
            <div
              key={w.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black">{w.targetName}</span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                      w.severity === 'final_warning'
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                        : w.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'
                          : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200'
                    }`}
                  >
                    {WARNING_SEVERITY_LABELS[w.severity] || w.severity}
                  </span>
                  <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold">
                    {WARNING_STATUS_LABELS[w.status] || w.status}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">{formatTimestampAr(w.createdAt)}</div>
              </div>
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">{w.reason}</p>
              <div className="text-[11px] text-slate-500">
                أصدره: {w.issuedByName}
                {w.relatedEntityType && w.relatedEntityId
                  ? ` — المرجع: ${w.relatedEntityType} (${w.relatedEntityId})`
                  : ''}
              </div>
              {w.employeeReply && (
                <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/30 p-2.5 text-xs">
                  <span className="font-bold">رد / اعتراض الموظف: </span>
                  {w.employeeReply}
                </div>
              )}
              {w.acknowledgedAt ? (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  تم الإقرار/الاعتراض بتاريخ: {formatTimestampAr(w.acknowledgedAt)}
                </div>
              ) : null}
              {profile.isAdmin && w.status !== 'revoked_by_admin' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={busyKey === w.id}
                    onClick={() => void handleRevoke(w)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-300 text-rose-700 px-3 py-1.5 text-xs font-bold hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    إلغاء الإنذار (إدارة)
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CsDirectivesTab: React.FC<{
  profile: VerifiedStaffProfile;
  staff: SimpleCsStaff[];
  onEnsureStaff: () => void;
}> = ({ staff, onEnsureStaff }) => {
  const [rows, setRows] = useState<DirectiveRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetScope, setTargetScope] = useState<'all_cs' | 'single'>('all_cs');
  const [targetUid, setTargetUid] = useState('');
  const [requiresAck, setRequiresAck] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');

  const nameByUid = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of staff) m.set(s.uid, s.fullName);
    return m;
  }, [staff]);

  const activeCsStaff = useMemo(
    () =>
      staff.filter(
        (s) =>
          (s.role === 'cs' || s.role === 'support') && s.isActive && !s.isTemporarilySuspended,
      ),
    [staff],
  );

  const loadDirectives = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(collection(fb.db, 'staff_directives'), orderBy('createdAt', 'desc'), limit(25)),
      );
      setRows(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            title: String(data.title ?? ''),
            body: String(data.body ?? ''),
            targetScope: data.targetScope === 'single' ? 'single' : 'all_cs',
            targetUid: data.targetUid ? String(data.targetUid) : null,
            targetName: data.targetName ? String(data.targetName) : null,
            requiresAck: data.requiresAck !== false,
            isActive: data.isActive !== false,
            expiresAt: data.expiresAt ? String(data.expiresAt) : null,
            readByUids: Array.isArray(data.readByUids) ? data.readByUids.map(String) : [],
            issuedByName: String(data.issuedByName ?? 'مشرف'),
            createdAt: data.createdAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل التعاميم');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onEnsureStaff();
    void loadDirectives();
  }, [onEnsureStaff, loadDirectives]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    const user = fb?.auth.currentUser;
    if (!fb || !user) return;
    setBusyKey('send');
    setErr('');
    setMsg('');
    try {
      const idToken = await user.getIdToken();
      const workerUrl = await resolveAuthWorkerUrl(fb.db);
      const res = await fetch(`${workerUrl}/cs-manager/send-directive`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          idToken,
          title: title.trim(),
          body: body.trim(),
          targetScope,
          targetUid: targetScope === 'single' ? targetUid : undefined,
          requiresAck,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || 'تعذر إرسال التعميم');
      setMsg('تم إرسال التعميم وإشعار الموظفين المستهدفين.');
      setTitle('');
      setBody('');
      setTargetUid('');
      setExpiresAt('');
      await loadDirectives();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر إرسال التعميم');
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleActive = async (d: DirectiveRow) => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setBusyKey(d.id);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'staff_directives', d.id), {
        isActive: !d.isActive,
        updatedAt: serverTimestamp(),
      });
      setMsg(!d.isActive ? 'تم إعادة تفعيل التعميم.' : 'تم إيقاف التعميم.');
      await loadDirectives();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحديث حالة التعميم');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-4">
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      <form
        onSubmit={(e) => void handleSend(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-black">
          <Megaphone className="h-4 w-4 text-indigo-600" />
          إرسال تعميم إداري جديد
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <input
            required
            minLength={3}
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان التعميم (3 إلى 120 حرفاً)"
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          />
          <select
            value={targetScope}
            onChange={(e) => setTargetScope(e.target.value as 'all_cs' | 'single')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          >
            <option value="all_cs">جميع موظفي خدمة العملاء (CS)</option>
            <option value="single">موظف واحد محدد</option>
          </select>
        </div>
        {targetScope === 'single' && (
          <select
            required
            value={targetUid}
            onChange={(e) => setTargetUid(e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          >
            <option value="">اختر الموظف...</option>
            {activeCsStaff.map((s) => (
              <option key={s.uid} value={s.uid}>
                {s.fullName} ({s.role})
              </option>
            ))}
          </select>
        )}
        <textarea
          required
          minLength={5}
          maxLength={1000}
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="نص التعميم والتوجيهات (5 إلى 1000 حرف)..."
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 font-bold">
              <input
                type="checkbox"
                checked={requiresAck}
                onChange={(e) => setRequiresAck(e.target.checked)}
              />
              يتطلب تأكيد قراءة
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>ينتهي في (اختياري):</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={busyKey === 'send'}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busyKey === 'send' ? 'جارٍ الإرسال...' : 'إرسال التعميم'}
          </button>
        </div>
      </form>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void loadDirectives()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          لا توجد تعاميم مسجلة بعد.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((d) => (
            <div
              key={d.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black">{d.title}</span>
                  <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold">
                    {d.targetScope === 'all_cs'
                      ? 'كل فريق CS'
                      : `فردي: ${d.targetName || d.targetUid}`}
                  </span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                      d.isActive
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {d.isActive ? 'نشط' : 'موقوف'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">{formatTimestampAr(d.createdAt)}</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">{d.body}</p>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <strong>قرأه ({d.readByUids.length}): </strong>
                {d.readByUids.length === 0
                  ? 'لم يُؤكَّد بعد'
                  : d.readByUids.map((uid) => nameByUid.get(uid) || uid).join('، ')}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busyKey === d.id}
                  onClick={() => void handleToggleActive(d)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                >
                  {d.isActive ? (
                    <ToggleRight className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <ToggleLeft className="h-4 w-4 text-slate-500" />
                  )}
                  {d.isActive ? 'إيقاف التعميم' : 'تفعيل التعميم'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
