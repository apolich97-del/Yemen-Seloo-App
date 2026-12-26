import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import {
  formatTimestampAr,
  isSafeProofImageUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface GuideStep {
  title: string;
  body: string;
  imageUrl: string;
}

interface StaffGuideItem {
  id: string;
  title: string;
  steps: GuideStep[];
  updatedAt?: unknown;
}

export const StaffGuideWebScreen: React.FC<{ profile: VerifiedStaffProfile }> = ({ profile }) => {
  const [guides, setGuides] = useState<StaffGuideItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const loadGuides = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const currentUserRole = (profile.role || '').trim().toLowerCase();
      // Mandatory query matching firestore.rules statically
      const q = query(
        collection(fb.db, 'staff_guides'),
        where('visibleForRoles', 'array-contains', currentUserRole),
        where('isActive', '==', true),
        orderBy('updatedAt', 'desc'),
        limit(25),
      );
      const snap = await getDocs(q);
      setGuides(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const rawSteps = Array.isArray(data.steps) ? data.steps : [];
          return {
            id: d.id,
            title: String(data.title ?? ''),
            steps: rawSteps.map((s) => {
              const m = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
              return {
                title: String(m.title ?? ''),
                body: String(m.body ?? ''),
                imageUrl: String(m.imageUrl ?? ''),
              };
            }),
            updatedAt: data.updatedAt,
          };
        }),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الدليل الإرشادي');
    } finally {
      setLoading(false);
    }
  }, [profile.role]);

  useEffect(() => {
    void loadGuides();
  }, [loadGuides]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-black">
          <BookOpen className="h-5 w-5 text-indigo-600" />
          الدليل الإرشادي المصوّر
        </h1>
        <button
          type="button"
          onClick={() => void loadGuides()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}

      {guides.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500">
          لا توجد أدلة إرشادية مخصصة لدورك ({profile.role}) حالياً.
        </div>
      ) : (
        <div className="space-y-4">
          {guides.map((g) => (
            <div
              key={g.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                <h2 className="text-sm font-black">{g.title}</h2>
                <span className="text-[11px] text-slate-500">
                  آخر تحديث: {formatTimestampAr(g.updatedAt)}
                </span>
              </div>
              <ol className="space-y-3">
                {g.steps.map((s, idx) => (
                  <li
                    key={idx}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                  >
                    <div className="text-xs font-black">
                      {idx + 1}. {s.title || `الخطوة ${idx + 1}`}
                    </div>
                    {s.body && (
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                        {s.body}
                      </p>
                    )}
                    {s.imageUrl && isSafeProofImageUrl(s.imageUrl) && (
                      <img
                        src={s.imageUrl}
                        alt={s.title || `الخطوة ${idx + 1}`}
                        loading="lazy"
                        className="max-h-80 w-full rounded-xl border border-slate-200 dark:border-slate-700 object-contain bg-slate-50 dark:bg-slate-950"
                      />
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
