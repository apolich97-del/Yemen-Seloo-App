import React from 'react';
import { CheckCircle2, Loader2, RefreshCw, Wifi, WifiOff, X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';

export const OfflineStatusBanner: React.FC = () => {
  const {
    isOnline,
    wasOffline,
    retryingConnection,
    pendingRetryLabel,
    retryConnectionAndAction,
    dismissReconnectedBanner,
  } = useSeloo();

  if (isOnline && !wasOffline) return null;

  if (!isOnline) {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="border-b border-red-300 bg-red-50 px-4 py-2.5 text-red-950 shadow-xs dark:border-red-800/70 dark:bg-red-950/85 dark:text-red-100"
      >
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
              <WifiOff className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black">
                لا يوجد اتصال بالإنترنت
              </div>
              <p className="mt-0.5 text-[11px] font-semibold leading-relaxed text-red-900/90 dark:text-red-200">
                تعمل البيانات المحفوظة محلياً فقط، وتم تعطيل الأزرار التي تتطلب اتصالاً بالخادم. سيتم تفعيل «إعادة المحاولة» فور عودة الإنترنت.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex min-h-[38px] shrink-0 cursor-not-allowed items-center gap-1.5 rounded-xl border border-red-300 bg-white/70 px-3 py-1.5 text-[11px] font-extrabold text-red-700 opacity-65 dark:border-red-700/70 dark:bg-black/30 dark:text-red-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>إعادة المحاولة (بانتظار الإنترنت)</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-emerald-300 bg-emerald-50 px-4 py-2.5 text-emerald-950 shadow-xs dark:border-emerald-800/70 dark:bg-emerald-950/80 dark:text-emerald-100"
    >
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <Wifi className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-black">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>عاد الاتصال بالإنترنت — جميع خدمات الخادم متاحة الآن</span>
            </div>
            {pendingRetryLabel && (
              <div className="mt-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                العملية المعلّقة: {pendingRetryLabel}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={retryingConnection}
            onClick={() => void retryConnectionAndAction()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {retryingConnection ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>
              {retryingConnection
                ? 'جاري التنفيذ...'
                : pendingRetryLabel
                ? `إعادة المحاولة (${pendingRetryLabel})`
                : 'إعادة المحاولة'}
            </span>
          </button>
          <button
            type="button"
            onClick={dismissReconnectedBanner}
            aria-label="إغلاق إشعار استعادة الاتصال"
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-emerald-800 hover:bg-emerald-100 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
