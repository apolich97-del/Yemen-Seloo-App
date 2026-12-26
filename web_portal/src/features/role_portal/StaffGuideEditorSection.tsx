import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ImagePlus,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { uploadProofToR2 } from '../v3/r2UploadClient';
import { getSheinBridgeConfigCachedV3 } from '../v3/v3FirestoreSync';
import {
  ROLE_LABELS_AR,
  formatTimestampAr,
  isSafeProofImageUrl,
  type VerifiedStaffProfile,
} from './rolePortalUtils';

interface GuideStep {
  title: string;
  body: string;
  imageUrl: string;
}

interface StaffGuideDoc {
  id: string;
  title: string;
  isActive: boolean;
  visibleForRoles: string[];
  steps: GuideStep[];
  updatedAt?: unknown;
}

const ASSIGNABLE_ROLES = Object.keys(ROLE_LABELS_AR).filter((r) => r !== 'customer');

function makeGuideId(): string {
  return `guide_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const StaffGuideEditorSection: React.FC<{ profile: VerifiedStaffProfile }> = ({
  profile,
}) => {
  const [guides, setGuides] = useState<StaffGuideDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const [editingId, setEditingId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [visibleForRoles, setVisibleForRoles] = useState<string[]>(['cs', 'support']);
  const [steps, setSteps] = useState<GuideStep[]>([{ title: '', body: '', imageUrl: '' }]);

  const loadGuides = useCallback(async () => {
    const fb = getSparkFirebase();
    if (!fb) return;
    setLoading(true);
    setErr('');
    try {
      const snap = await getDocs(
        query(collection(fb.db, 'staff_guides'), orderBy('updatedAt', 'desc'), limit(25)),
      );
      setGuides(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const rawSteps = Array.isArray(data.steps) ? data.steps : [];
          return {
            id: d.id,
            title: String(data.title ?? ''),
            isActive: data.isActive !== false,
            visibleForRoles: Array.isArray(data.visibleForRoles)
              ? data.visibleForRoles.map(String)
              : [],
            steps: rawSteps.map((st) => {
              const m = (st && typeof st === 'object' ? st : {}) as Record<string, unknown>;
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
      setErr(e instanceof Error ? e.message : 'تعذر تحميل الأدلة الإرشادية');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGuides();
  }, [loadGuides]);

  const startNew = () => {
    setEditingId(makeGuideId());
    setTitle('');
    setIsActive(true);
    setVisibleForRoles(['cs', 'support']);
    setSteps([{ title: '', body: '', imageUrl: '' }]);
    setErr('');
    setMsg('');
  };

  const startEdit = (g: StaffGuideDoc) => {
    setEditingId(g.id);
    setTitle(g.title);
    setIsActive(g.isActive);
    setVisibleForRoles([...g.visibleForRoles]);
    setSteps(g.steps.length > 0 ? g.steps.map((s) => ({ ...s })) : [{ title: '', body: '', imageUrl: '' }]);
    setErr('');
    setMsg('');
  };

  const toggleRole = (r: string) => {
    setVisibleForRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));
  };

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleUploadImage = async (index: number, file: File) => {
    setUploadingIdx(index);
    setErr('');
    setMsg('');
    try {
      const bridge = await getSheinBridgeConfigCachedV3();
      const workerBaseUrl = (bridge.r2WorkerUrl || '').trim();
      if (!workerBaseUrl) {
        throw new Error('يرجى ضبط رابط Cloudflare R2 Worker في إعدادات النظام (app_config/shein_bridge) أولاً.');
      }
      const guideId = editingId || makeGuideId();
      if (!editingId) setEditingId(guideId);
      const uniqueStepId = `${guideId}_step_${index}_${Date.now()}`;
      const result = await uploadProofToR2({
        workerBaseUrl,
        folder: 'guide',
        docId: uniqueStepId,
        file,
      });
      setSteps((prev) =>
        prev.map((s, idx) => (idx === index ? { ...s, imageUrl: result.url } : s)),
      );
      setMsg(`تم ضغط ورفع صورة الخطوة ${index + 1} (${Math.round(result.size / 1024)} KB) إلى R2.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر رفع صورة الخطوة إلى R2');
    } finally {
      setUploadingIdx(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const fb = getSparkFirebase();
    if (!fb) return;
    const cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      setErr('عنوان الدليل يجب أن يكون بين 1 و120 حرفاً.');
      return;
    }
    if (visibleForRoles.length === 0) {
      setErr('اختر دوراً واحداً على الأقل لعرض الدليل.');
      return;
    }
    const cleanSteps = steps
      .map((s) => ({
        title: s.title.trim(),
        body: s.body.trim(),
        imageUrl: s.imageUrl.trim(),
      }))
      .filter((s) => s.title.length > 0 || s.body.length > 0);
    if (cleanSteps.length === 0 || cleanSteps.length > 30) {
      setErr('أضف من 1 إلى 30 خطوة صالحة للدليل.');
      return;
    }
    for (const s of cleanSteps) {
      if (s.imageUrl.startsWith('data:') || (s.imageUrl && !isSafeProofImageUrl(s.imageUrl))) {
        setErr('ممنوع حفظ صور Base64 في Firestore — ارفع الصور عبر Cloudflare R2 فقط.');
        return;
      }
    }

    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const targetId = editingId || makeGuideId();
      const exists = guides.some((g) => g.id === targetId);
      const payload = {
        title: cleanTitle,
        isActive,
        visibleForRoles,
        steps: cleanSteps,
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      };
      if (exists) {
        await updateDoc(doc(fb.db, 'staff_guides', targetId), payload);
      } else {
        await setDoc(doc(fb.db, 'staff_guides', targetId), {
          ...payload,
          createdByUid: profile.uid,
          createdAt: serverTimestamp(),
        });
      }
      setEditingId(targetId);
      setMsg('تم حفظ الدليل الإرشادي المصوّر بنجاح.');
      await loadGuides();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'تعذر حفظ الدليل');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700">{msg}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-black">
          <BookOpen className="h-4 w-4 text-indigo-600" />
          محرر الأدلة الإرشادية المصوّرة (صور مضغوطة ≤ 150KB على R2)
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 text-white px-3 py-1.5 text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" />
            دليل جديد
          </button>
          <button
            type="button"
            onClick={() => void loadGuides()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <input
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان الدليل الإرشادي"
            className="md:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
          />
          <label className="inline-flex items-center gap-2 px-2 text-xs font-bold">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            مفعّل ومرئي للموظفين
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
            الأدوار المصرح لها بالاطلاع:
          </div>
          <div className="flex flex-wrap gap-2">
            {ASSIGNABLE_ROLES.map((r) => (
              <label
                key={r}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  visibleForRoles.includes(r)
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={visibleForRoles.includes(r)}
                  onChange={() => toggleRole(r)}
                />
                {ROLE_LABELS_AR[r] || r}
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black">خطوات الدليل ({steps.length}/30)</span>
            <button
              type="button"
              disabled={steps.length >= 30}
              onClick={() => setSteps((prev) => [...prev, { title: '', body: '', imageUrl: '' }])}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              إضافة خطوة
            </button>
          </div>
          {steps.map((step, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2 bg-slate-50/50 dark:bg-slate-950/30"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black">الخطوة {idx + 1}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveStep(idx, -1)}
                    disabled={idx === 0}
                    className="rounded-lg p-1 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveStep(idx, 1)}
                    disabled={idx === steps.length - 1}
                    className="rounded-lg p-1 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={steps.length <= 1}
                    className="rounded-lg p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <input
                value={step.title}
                onChange={(e) =>
                  setSteps((prev) =>
                    prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s)),
                  )
                }
                placeholder="عنوان الخطوة"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              />
              <textarea
                rows={2}
                value={step.body}
                onChange={(e) =>
                  setSteps((prev) =>
                    prev.map((s, i) => (i === idx ? { ...s, body: e.target.value } : s)),
                  )
                }
                placeholder="الشرح التفصيلي للخطوة بالعربية"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 text-indigo-700 dark:text-indigo-200 px-3 py-1.5 text-xs font-bold cursor-pointer">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {uploadingIdx === idx ? 'جارٍ الضغط والرفع...' : 'رفع لقطة شاشة (R2)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingIdx !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(idx, f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {step.imageUrl && isSafeProofImageUrl(step.imageUrl) && (
                  <a
                    href={step.imageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-bold text-emerald-700 underline"
                  >
                    تم رفع الصورة ✓ (معاينة)
                  </a>
                )}
              </div>
              {step.imageUrl && isSafeProofImageUrl(step.imageUrl) && (
                <img
                  src={step.imageUrl}
                  alt={step.title || `خطوة ${idx + 1}`}
                  loading="lazy"
                  className="max-h-40 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                />
              )}
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || uploadingIdx !== null}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 text-xs font-bold disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'جارٍ الحفظ...' : 'حفظ الدليل'}
          </button>
        </div>
      </form>

      <div className="space-y-2">
        <div className="text-xs font-black text-slate-600 dark:text-slate-300">الأدلة المحفوظة:</div>
        {guides.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
            لا توجد أدلة إرشادية محفوظة بعد.
          </div>
        ) : (
          guides.map((g) => (
            <div
              key={g.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-black">
                  <span>{g.title}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      g.isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {g.isActive ? 'نشط' : 'موقوف'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  الخطوات: {g.steps.length} — الأدوار:{' '}
                  {g.visibleForRoles.map((r) => ROLE_LABELS_AR[r] || r).join('، ')} —{' '}
                  {formatTimestampAr(g.updatedAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => startEdit(g)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
              >
                تعديل
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
