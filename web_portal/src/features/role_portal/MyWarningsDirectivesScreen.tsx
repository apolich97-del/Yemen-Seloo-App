import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Megaphone, RefreshCw } from 'lucide-react';
import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  WARNING_SEVERITY_LABELS,
  WARNING_STATUS_LABELS,
  formatTimestampAr,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface MyWarning {
  id: string;
  severity: string;
  reason: string;
  issuedByName: string;
  status: string;
  acknowledgedAt: unknown;
  employeeReply: string | null;
  createdAt?: unknown;
}

interface MyDirective {
  id: string;
  title: string;
  body: string;
  targetScope: string;
  requiresAck: boolean;
  readByUids: string[];
  issuedByName: string;
  createdAtMs: number;
  createdAt?: unknown;
}

const CACHE_KEY = 'ys_my_directives_cache_v1';

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    return Number((val as { toMillis: () => number }).toMillis()) || 0;
  }
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export const MyWarningsDirectivesScreen: React.FC<{ profile: VerifiedStaffProfile }> = ({
  profile,
}) => {
  const [warnings, setWarnings] = useState<MyWarning[]>([]);
  const [directives, setDirectives] = useState<MyDirective[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const loadAll = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const warnSnap = await getDocs(
        query(
          collection(fb.db, 'staff_warnings'),
          where('targetUid', '==', profile.uid),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
      );
      setWarnings(
        warnSnap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            severity: String(data.severity ?? 'warning'),
            reason: String(data.reason ?? ''),
            issuedByName: String(data.issuedByName ?? 'مشرف'),
            status: String(data.status ?? 'active'),
            acknowledgedAt: data.acknowledgedAt ?? null,
            employeeReply: data.employeeReply ? String(data.employeeReply) : null,
            createdAt: data.createdAt,
          };
        }),
      );

      // Mandatory TWO separate limit(10) queries matching Firestore rules statically
      const [allCsSnap, singleSnap] = await Promise.all([
        getDocs(
          query(
            collection(fb.db, 'staff_directives'),
            where('isActive', '==', true),
            where('targetScope', '==', 'all_cs'),
            orderBy('createdAt', 'desc'),
            limit(10),
          ),
        ),
        getDocs(
          query(
            collection(fb.db, 'staff_directives'),
            where('isActive', '==', true),
            where('targetUid', '==', profile.uid),
            orderBy('createdAt', 'desc'),
            limit(10),
          ),
        ),
      ]);

      const merged = new Map<string, MyDirective>();
      for (const d of [...allCsSnap.docs, ...singleSnap.docs]) {
        const data = d.data() as Record<string, unknown>;
        merged.set(d.id, {
          id: d.id,
          title: String(data.title ?? ''),
          body: String(data.body ?? ''),
          targetScope: String(data.targetScope ?? 'all_cs'),
          requiresAck: data.requiresAck !== false,
          readByUids: Array.isArray(data.readByUids) ? data.readByUids.map(String) : [],
          issuedByName: String(data.issuedByName ?? 'مشرف'),
          createdAtMs: toMillis(data.createdAt),
          createdAt: data.createdAt,
        });
      }
      const list = Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
      setDirectives(list);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ uid: profile.uid, at: Date.now(), list }));
      } catch {
        // ignore storage quota errors
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الإنذارات والتعاميم');
    } finally {
      setLoading(false);
    }
  }, [profile.uid]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { uid?: string; at?: number; list?: MyDirective[] };
        if (parsed.uid === profile.uid && Array.isArray(parsed.list)) {
          setDirectives(parsed.list);
        }
      }
    } catch {
      // ignore invalid cache
    }
    void loadAll();
  }, [profile.uid, loadAll]);

  const urgentFinalWarning = useMemo(
    () =>
      warnings.find(
        (w) => w.status === 'active' && w.severity === 'final_warning' && !w.acknowledgedAt,
      ),
    [warnings],
  );

  const respondWarning = async (w: MyWarning, status: 'acknowledged' | 'appealed') => {
    const fb = getSparkFirebase();
    if (!fb) return;
    const reply = (replyDrafts[w.id] || '').trim();
    if (status === 'appealed' && (reply.length < 3 || reply.length > 500)) {
      setErr('عند إرسال اعتراض يجب كتابة توضيح بين 3 و500 حرف.');
      return;
    }
    setBusyKey(w.id);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'staff_warnings', w.id), {
        acknowledgedAt: serverTimestamp(),
        status,
        employeeReply: reply || null,
        updatedAt: serverTimestamp(),
      });
      setMsg(status === 'appealed' ? 'تم إرسال اعتراضك وتوضيحك.' : 'تم تسجيل إقرارك بالاطلاع.');
      await loadAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر حفظ الرد');
    } finally {
      setBusyKey('');
    }
  };

  const markDirectiveRead = async (d: MyDirective) => {
    const fb = getSparkFirebase();
    if (!fb || d.readByUids.includes(profile.uid)) return;
    setBusyKey(`dir_${d.id}`);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(fb.db, 'staff_directives', d.id), {
        readByUids: arrayUnion(profile.uid),
      });
      setDirectives((prev) =>
        prev.map((item) =>
          item.id === d.id
            ? { ...item, readByUids: [...item.readByUids, profile.uid] }
            : item,
        ),
      );
      setMsg('تم تأكيد قراءة التعميم.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تأكيد قراءة التعميم');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-black">إنذاراتي وتعاميمي</h1>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      {urgentFinalWarning && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/40 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-black text-rose-800 dark:text-rose-200">
            <AlertTriangle className="h-5 w-5" />
            تنبيه حرج: لديك إنذار نهائي بانتظار الإقرار
          </div>
          <p className="text-xs text-rose-900 dark:text-rose-100">{urgentFinalWarning.reason}</p>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-sm font-black">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          الإنذارات والتنبيهات ({warnings.length})
        </h2>
        {warnings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
            لا توجد لديك أي إنذارات أو تنبيهات.
          </div>
        ) : (
          warnings.map((w) => {
            const locked = Boolean(w.acknowledgedAt) || w.status === 'revoked_by_admin';
            return (
              <div
                key={w.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-amber-100 text-amber-800 px-2 py-0.5 text-[11px] font-bold">
                      {WARNING_SEVERITY_LABELS[w.severity] || w.severity}
                    </span>
                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold">
                      {WARNING_STATUS_LABELS[w.status] || w.status}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">{formatTimestampAr(w.createdAt)}</span>
                </div>
                <p className="text-xs leading-relaxed">{w.reason}</p>
                <div className="text-[11px] text-slate-500">صادر من: {w.issuedByName}</div>
                {locked ? (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs">
                    {w.employeeReply ? `ردّك المسجل: ${w.employeeReply}` : 'تم تسجيل الإقرار بالاطلاع.'}
                  </div>
                ) : (
                  <div className="space-y-2 pt-1">
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={replyDrafts[w.id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))
                      }
                      placeholder="توضيح أو اعتراض (إلزامي للاعتراض: 3 إلى 500 حرف)"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyKey === w.id}
                        onClick={() => void respondWarning(w, 'acknowledged')}
                        className="rounded-xl bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold"
                      >
                        تم الاطلاع والإقرار
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === w.id}
                        onClick={() => void respondWarning(w, 'appealed')}
                        className="rounded-xl border border-amber-500 text-amber-700 dark:text-amber-300 px-3 py-1.5 text-xs font-bold"
                      >
                        إرسال اعتراض وتوضيح
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-1.5 text-sm font-black">
          <Megaphone className="h-4 w-4 text-indigo-600" />
          التعاميم الإدارية ({directives.length})
        </h2>
        {directives.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
            لا توجد تعاميم نشطة حالياً.
          </div>
        ) : (
          directives.map((d) => {
            const read = d.readByUids.includes(profile.uid);
            return (
              <div
                key={d.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black">{d.title}</span>
                    <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold">
                      {d.targetScope === 'all_cs' ? 'تعميم لفريق CS' : 'توجيه خاص'}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">{formatTimestampAr(d.createdAt)}</span>
                </div>
                <p className="text-xs leading-relaxed">{d.body}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-slate-500">من: {d.issuedByName}</span>
                  {read ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      تم تأكيد القراءة
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey === `dir_${d.id}`}
                      onClick={() => void markDirectiveRead(d)}
                      className="rounded-xl bg-indigo-700 text-white px-3 py-1.5 text-xs font-bold"
                    >
                      تأكيد القراءة
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
};
