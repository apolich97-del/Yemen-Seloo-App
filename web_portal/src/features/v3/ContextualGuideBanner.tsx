import React, { useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle, CheckCircle2, HelpCircle, Info, Lightbulb, X } from 'lucide-react';
import { getSparkFirebase } from './firebaseSparkClient';
import {
  getDefaultGuideForRole,
  isActiveStaffRole,
  normalizeGuideRole,
  type WebActionGuideItem,
  type WebRoleGuideDoc,
} from './defaultRoleGuides';

const GUIDE_CACHE_KEY = 'ys_work_guides_cache';
const COACH_MODE_KEY = 'ys_coach_mode_enabled';
const SEEN_PREFIX = 'ys_guide_seen_';

function readCachedGuides(): Record<string, WebRoleGuideDoc> {
  try {
    const raw = window.localStorage.getItem(GUIDE_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WebRoleGuideDoc>) : {};
  } catch {
    return {};
  }
}

export function getCoachModeEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(COACH_MODE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setCoachModeEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(COACH_MODE_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function hasSeenWebAction(actionKey: string): boolean {
  try {
    return window.localStorage.getItem(SEEN_PREFIX + actionKey) === 'true';
  } catch {
    return false;
  }
}

export function markWebActionSeen(actionKey: string): void {
  try {
    window.localStorage.setItem(SEEN_PREFIX + actionKey, 'true');
  } catch {
    // ignore storage errors
  }
}

export async function syncWorkGuideForRole(
  role?: string | null,
  isActive = true,
): Promise<void> {
  const canonical = normalizeGuideRole(role, isActive);
  if (!canonical) return;

  const cache = readCachedGuides();
  if (!cache[canonical]) {
    const fallback = getDefaultGuideForRole(canonical, isActive);
    if (fallback) {
      cache[canonical] = fallback;
      try {
        window.localStorage.setItem(GUIDE_CACHE_KEY, JSON.stringify(cache));
      } catch {
        // ignore
      }
    }
  }

  const ctx = getSparkFirebase();
  if (!ctx) return;
  try {
    const snap = await getDoc(doc(ctx.db, 'work_guides', canonical));
    if (snap.exists() && snap.data()) {
      cache[canonical] = snap.data() as WebRoleGuideDoc;
      window.localStorage.setItem(GUIDE_CACHE_KEY, JSON.stringify(cache));
    }
  } catch {
    // works offline with cached fallback
  }
}

export function getWebGuideForAction(
  role: string | null | undefined,
  actionKey: string,
  isActive = true,
): WebActionGuideItem | null {
  if (!isActiveStaffRole(role, isActive)) return null;
  const canonical = normalizeGuideRole(role, isActive);
  if (!canonical) return null;

  const cached = readCachedGuides()[canonical];
  const fallback = getDefaultGuideForRole(canonical, isActive);
  const roleDoc = cached?.actions?.[actionKey] ? cached : fallback;
  const raw = roleDoc?.actions?.[actionKey];
  if (!raw) return null;

  return {
    actionKey,
    title: raw.title || '',
    whatItDoes: raw.whatItDoes || '',
    checkBeforeTap: raw.checkBeforeTap || '',
    commonMistake: raw.commonMistake || '',
    alwaysConfirm: Boolean(raw.alwaysConfirm),
  };
}

const ActionGuideDialog: React.FC<{
  guide: WebActionGuideItem;
  isConfirmFlow: boolean;
  onClose: (confirmed: boolean) => void;
}> = ({ guide, isConfirmFlow, onClose }) => (
  <div
    dir="rtl"
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    onClick={() => onClose(false)}
  >
    <div
      className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {guide.title}
          </h4>
        </div>
        <button
          type="button"
          onClick={() => onClose(false)}
          className="text-slate-400 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 text-xs leading-relaxed">
        <div className="flex items-start gap-2">
          <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
          <div>
            <span className="font-bold text-blue-700 dark:text-blue-400">وظيفة الخيار: </span>
            <span>{guide.whatItDoes}</span>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          <div>
            <span className="font-bold text-emerald-700 dark:text-emerald-400">تحقق قبل التنفيذ: </span>
            <span>{guide.checkBeforeTap}</span>
          </div>
        </div>
        <div className="flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600 mt-0.5" />
          <div>
            <span className="font-bold text-orange-700 dark:text-orange-400">تجنب هذا الخطأ: </span>
            <span>{guide.commonMistake}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-2">
        <button
          type="button"
          onClick={() => onClose(false)}
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {isConfirmFlow ? 'تراجع' : 'إغلاق'}
        </button>
        {isConfirmFlow && (
          <button
            type="button"
            onClick={() => onClose(true)}
            className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
          >
            فهمت، نفّذ الآن
          </button>
        )}
      </div>
    </div>
  </div>
);

export const RoleGuideBanner: React.FC<{
  userRole?: string | null;
  isActiveUser?: boolean;
  screenGuideKey: string;
  coachMode: boolean;
  onCoachModeChange: (val: boolean) => void;
}> = ({ userRole, isActiveUser = true, screenGuideKey, coachMode, onCoachModeChange }) => {
  const [openModal, setOpenModal] = useState(false);

  if (!isActiveStaffRole(userRole, isActiveUser)) {
    return null;
  }

  const guide = getWebGuideForAction(userRole, screenGuideKey, isActiveUser);
  if (!guide) return null;

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50 dark:bg-indigo-950/30 px-4 py-2.5 text-xs text-indigo-950 dark:text-indigo-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <Lightbulb className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <p className="truncate">
            <span className="font-bold">{guide.title}:</span> {guide.whatItDoes}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            title="تفاصيل إرشاد هذه الشاشة"
            onClick={() => setOpenModal(true)}
            className="text-indigo-700 dark:text-indigo-300 hover:opacity-80"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <span className="text-[11px] font-medium">الإرشاد التفاعلي</span>
            <input
              type="checkbox"
              checked={coachMode}
              onChange={(e) => {
                setCoachModeEnabled(e.target.checked);
                onCoachModeChange(e.target.checked);
              }}
              className="accent-indigo-600"
            />
          </label>
        </div>
      </div>

      {openModal && (
        <ActionGuideDialog
          guide={guide}
          isConfirmFlow={false}
          onClose={() => setOpenModal(false)}
        />
      )}
    </>
  );
};

export const GuidedActionButton: React.FC<{
  userRole?: string | null;
  isActiveUser?: boolean;
  actionKey: string;
  coachMode: boolean;
  onConfirmedAction: () => void;
  className?: string;
  children: React.ReactNode;
}> = ({
  userRole,
  isActiveUser = true,
  actionKey,
  coachMode,
  onConfirmedAction,
  className = '',
  children,
}) => {
  const [modalMode, setModalMode] = useState<'confirm' | 'info' | null>(null);
  const guide = getWebGuideForAction(userRole, actionKey, isActiveUser);

  if (!isActiveStaffRole(userRole, isActiveUser) || !guide) {
    return (
      <button type="button" onClick={onConfirmedAction} className={className}>
        {children}
      </button>
    );
  }

  const handleClick = () => {
    const shouldShow =
      guide.alwaysConfirm || (coachMode && !hasSeenWebAction(actionKey));
    if (!shouldShow) {
      onConfirmedAction();
      return;
    }
    setModalMode('confirm');
  };

  return (
    <>
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={handleClick} className={className}>
          {children}
        </button>
        <button
          type="button"
          title="إرشاد هذا الخيار"
          onClick={() => setModalMode('info')}
          className="text-slate-400 hover:text-indigo-600 p-1"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </span>

      {modalMode && (
        <ActionGuideDialog
          guide={guide}
          isConfirmFlow={modalMode === 'confirm'}
          onClose={(confirmed) => {
            const wasConfirm = modalMode === 'confirm';
            setModalMode(null);
            if (wasConfirm && confirmed) {
              markWebActionSeen(actionKey);
              onConfirmedAction();
            }
          }}
        />
      )}
    </>
  );
};
