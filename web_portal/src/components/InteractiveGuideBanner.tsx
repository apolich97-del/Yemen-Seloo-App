import React from 'react';
import { BookOpen, Compass, PowerOff, Sparkles, X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';

export const InteractiveGuideBanner: React.FC = () => {
  const {
    activeGuideTip,
    interactiveGuideEnabled,
    dismissActiveGuide,
    setInteractiveGuideEnabled,
    setActiveTab,
    closeSubView,
    subView,
    onboardingOpen,
  } = useSeloo();

  if (onboardingOpen || !interactiveGuideEnabled || !activeGuideTip) return null;

  const isPage = activeGuideTip.category === 'page';
  const bottomPosition = subView ? 'bottom-4' : 'bottom-[74px]';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 ${bottomPosition} z-40 mx-auto max-w-2xl px-3 pointer-events-none`}
    >
      <div className="pointer-events-auto rounded-2xl border border-[#DDD6FE] bg-white/96 p-3.5 shadow-xl shadow-[#7C3AED]/15 backdrop-blur-md dark:border-[#43337D] dark:bg-[#16102E]/96 dark:shadow-black/60">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-t-brand text-white shadow-xs">
              {isPage ? <Compass className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-[#F3E8FF] px-2 py-0.5 text-[10px] font-extrabold text-[#5B21B6] dark:bg-[#2A1D54] dark:text-[#C4B5FD]">
                  {isPage ? 'دليل الصفحة' : 'إرشاد تفاعلي'}
                </span>
                <h4 className="text-xs font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  {activeGuideTip.titleAr}
                </h4>
              </div>
              <p className="text-[11px] leading-relaxed text-[#4B5563] dark:text-[#C4B8E8]">
                {activeGuideTip.bodyAr}
              </p>
              {activeGuideTip.stepsAr && activeGuideTip.stepsAr.length > 0 && (
                <ul className="space-y-0.5 pt-0.5 text-[11px] font-medium text-[#5B21B6] dark:text-[#A78BFA]">
                  {activeGuideTip.stepsAr.map((step, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <span>•</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={dismissActiveGuide}
            aria-label="إغلاق الإشعار الإرشادي"
            className="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-[#9D8FD0] dark:hover:bg-[#251C47] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 dark:border-[#2D2354]">
          <button
            type="button"
            onClick={() => setInteractiveGuideEnabled(false)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#6B7671] hover:bg-gray-100 hover:text-[#1B1F1D] dark:text-[#A79CC8] dark:hover:bg-[#251C47] dark:hover:text-white"
          >
            <PowerOff className="h-3.5 w-3.5" />
            <span>إيقاف الإرشادات</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                dismissActiveGuide();
                closeSubView();
                setActiveTab('support');
              }}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1 text-[11px] font-bold text-[#5B21B6] hover:bg-[#F3E8FF] dark:border-[#3D2E73] dark:bg-[#211746] dark:text-[#DDD6FE] dark:hover:bg-[#2B1F59]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>الدليل الشامل</span>
            </button>
            <button
              type="button"
              onClick={dismissActiveGuide}
              className="inline-flex min-h-[34px] items-center rounded-xl bg-[#7C3AED] px-3.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF] dark:hover:bg-[#6D47FF]"
            >
              فهمت
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
