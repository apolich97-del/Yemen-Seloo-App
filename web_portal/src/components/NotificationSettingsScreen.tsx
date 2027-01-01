import React, { useEffect, useState } from 'react';
import { ArrowRight, BellRing, Copy, MessageCircle, Save, ShieldAlert } from 'lucide-react';
import {
  canSendAutoWhatsapp,
  defaultNotificationSettings,
  loadNotificationSettings,
  saveNotificationSettings,
  type NotificationSettings,
} from '../services/notificationSettingsService';
import { buildWhatsappUrl, DEFAULT_SUPPORT_WHATSAPP } from '../services/supportRequestsService';

interface NotificationSettingsScreenProps {
  onBack: () => void;
  onOpenSupportRequests?: () => void;
}

export const NotificationSettingsScreen: React.FC<NotificationSettingsScreenProps> = ({
  onBack,
  onOpenSupportRequests,
}) => {
  const [toastMsg, setToastMsg] = useState<{ text: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToastMsg({ text, tone });
    window.setTimeout(() => setToastMsg((cur) => (cur?.text === text ? null : cur)), 3200);
  };
  const [cfg, setCfg] = useState<NotificationSettings>(() => defaultNotificationSettings());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    loadNotificationSettings()
      .then((loaded) => {
        if (active) setCfg(loaded);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveNotificationSettings(cfg);
      showToast('تم حفظ إعدادات الإشعارات الآلية بنجاح ✓', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحفظ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sampleTemplate =
    'مرحباً، نود إبلاغكم بتحديث حالة طلبكم لدى منصة يمن سيلو. للمساعدة يرجى الرد على هذه الرسالة.';
  const supportWa = DEFAULT_SUPPORT_WHATSAPP.trim();

  const copyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(sampleTemplate);
      showToast('تم نسخ قالب الرسالة ✓', 'success');
    } catch {
      showToast('تعذر النسخ التلقائي', 'info');
    }
  };

  const orderStatusGate = canSendAutoWhatsapp(cfg, 'auto_order_status_enabled');
  const ratioPct =
    cfg.monthlyAutoWhatsappLimit > 0
      ? Math.min(100, Math.round((cfg.monthlyAutoWhatsappCount / cfg.monthlyAutoWhatsappLimit) * 100))
      : 0;

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 p-4 dark:bg-[#0F0B1F]">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-gradient-to-l from-[#7C3AED] to-[#5B21B6] p-4 text-white shadow-md">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl bg-white/15 p-2 hover:bg-white/25"
            >
              <ArrowRight className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-black">مفاتيح التحكم بالإشعارات وواتساب الآلي</h1>
              <p className="text-xs text-white/80">
                إشعارات FCM الداخلية مفعّلة ومجانية دائماً
              </p>
            </div>
          </div>
          {onOpenSupportRequests && (
            <button
              type="button"
              onClick={onOpenSupportRequests}
              className="rounded-xl bg-white/15 px-3 py-2 text-xs font-bold hover:bg-white/25"
            >
              طلبات التواصل
            </button>
          )}
        </div>

        {/* عداد الحصة الشهرية */}
        <div className="rounded-2xl border border-amber-300/70 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <BellRing className="h-5 w-5" />
              <span className="text-sm font-black">
                الرسائل الآلية المستهلكة هذا الشهر: {cfg.monthlyAutoWhatsappCount} من{' '}
                {cfg.monthlyAutoWhatsappLimit}
              </span>
            </div>
            <span className="rounded-lg bg-amber-200/70 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
              {cfg.currentMonth}
            </span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-amber-200/80 dark:bg-white/10">
            <div
              className={`h-full transition-all ${
                ratioPct >= 90 ? 'bg-red-500' : 'bg-amber-500'
              }`}
              style={{ width: `${ratioPct}%` }}
            />
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white p-8 text-center text-sm font-bold text-slate-500 dark:bg-[#17122B]">
            جارٍ تحميل الإعدادات…
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#17122B]">
            {(
              [
                {
                  key: 'auto_reset_pin_enabled' as const,
                  title: 'إرسال استعادة رمز الدخول (PIN) عبر واتساب الآلي',
                  warning: 'تنبيه تكلفة: قد يستهلك من باقة WhatsApp Cloud API عند التفعيل.',
                },
                {
                  key: 'auto_order_status_enabled' as const,
                  title: 'إرسال تحديثات حالة الطلب عبر واتساب الآلي',
                  warning: 'تنبيه تكلفة: عند إيقافه أو بلوغ الحد (1000) يتحول تلقائياً لخيار النسخ / wa.me.',
                },
                {
                  key: 'auto_staff_alerts_enabled' as const,
                  title: 'إرسال تنبيهات الموظفين عبر واتساب الآلي',
                  warning: 'تنبيه تكلفة: إشعارات التطبيق الداخلية (FCM) تعمل مجاناً حتى عند الإيقاف.',
                },
              ]
            ).map((row) => (
              <div
                key={row.key}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-white/10"
              >
                <div className="space-y-1">
                  <p className="text-sm font-black text-slate-900 dark:text-white">{row.title}</p>
                  <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    {row.warning}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={cfg[row.key]}
                  onChange={(e) => setCfg((prev) => ({ ...prev, [row.key]: e.target.checked }))}
                  className="mt-1 h-5 w-5 accent-[#7C3AED]"
                />
              </div>
            ))}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                الحد الشهري للرسائل الآلية
              </label>
              <input
                type="number"
                min={1}
                value={cfg.monthlyAutoWhatsappLimit}
                onChange={(e) =>
                  setCfg((prev) => ({
                    ...prev,
                    monthlyAutoWhatsappLimit: Math.max(1, Number(e.target.value) || 1000),
                  }))
                }
                className="w-40 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold dark:border-white/15 dark:bg-white/5 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-3 text-sm font-black text-white hover:bg-[#6D28D9] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'جارٍ الحفظ…' : 'حفظ إعدادات الإشعارات'}
            </button>
          </div>
        )}

        {/* الوضع الاحتياطي اليدوي */}
        {!orderStatusGate.allowed && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#17122B]">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              الوضع اليدوي المجاني (قالب جاهز عند إيقاف الإرسال الآلي أو بلوغ الحد)
            </h3>
            <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:bg-white/5 dark:text-slate-200">
              {sampleTemplate}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={copyTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:text-slate-200"
              >
                <Copy className="h-4 w-4" />
                نسخ
              </button>
              <a
                href={buildWhatsappUrl(supportWa, sampleTemplate)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                إرسال عبر واتساب العادي (wa.me)
              </a>
            </div>
          </div>
        )}
      </div>
      {toastMsg && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 px-4">
          <div className={`rounded-xl px-4 py-2 text-xs font-bold text-white shadow-lg ${
            toastMsg.tone === 'error' ? 'bg-rose-600' : toastMsg.tone === 'success' ? 'bg-emerald-600' : 'bg-slate-900'
          }`}>
            {toastMsg.text}
          </div>
        </div>
      )}
    </div>
  );
};
