import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, Send, X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';
import { getSparkFirebase } from '../features/v3/firebaseSparkClient';
import {
  buildGuestWhatsappMessage,
  buildWhatsappUrl,
  createSupportRequest,
  DEFAULT_SUPPORT_WHATSAPP,
} from '../services/supportRequestsService';

interface SupportRequestModalProps {
  open: boolean;
  onClose: () => void;
  initialMessage?: string;
}

export const SupportRequestModal: React.FC<SupportRequestModalProps> = ({
  open,
  onClose,
  initialMessage = '',
}) => {
  const { user, settings, showToast } = useSeloo();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(initialMessage);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const supportWa = (settings?.supportWhatsApp || DEFAULT_SUPPORT_WHATSAPP).trim();
  const isSignedIn = Boolean(getSparkFirebase()?.auth.currentUser);

  useEffect(() => {
    if (open) {
      setSubmitted(false);
      const fullName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim();
      if (fullName) setName(fullName);
      if (user?.phone) setPhone(user.phone);
      if (initialMessage) setMessage(initialMessage);
    }
  }, [open, user, initialMessage]);

  if (!open) return null;

  const openDirectWa = () => {
    const text = buildGuestWhatsappMessage({
      name,
      phone,
      message: message.trim() || 'أرغب بالتواصل مع خدمة العملاء',
    });
    const url = buildWhatsappUrl(supportWa, text);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !message.trim()) {
      showToast('يرجى تعبئة الاسم ورقم الهاتف ووصف الاستفسار.', 'error');
      return;
    }
    if (!isSignedIn) {
      openDirectWa();
      return;
    }
    setSending(true);
    try {
      await createSupportRequest({ name, phone, message });
      setSubmitted(true);
      showToast('تم إرسال طلب التواصل لفريق الدعم بنجاح ✓', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إرسال الطلب', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 backdrop-blur-xs sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#17122B]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              💬 تواصل مع الدعم
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أرسل طلبك وسيرد عليك فريقنا مباشرة عبر الواتساب
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {submitted ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center">
            <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
            <p className="text-sm font-black text-slate-900 dark:text-white">
              تم استلام طلب التواصل بنجاح!
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              تم إشعار فريق خدمة العملاء، وسيتواصلون معك على رقمك عبر الواتساب قريباً.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={openDirectWa}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                فتح واتساب الدعم مباشرة
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 dark:border-white/15 dark:text-slate-200"
              >
                إغلاق
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                الاسم الكامل
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسمك الكامل"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#7C3AED] dark:border-white/15 dark:bg-white/5 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                رقم الواتساب / الهاتف
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="77xxxxxxx"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#7C3AED] dark:border-white/15 dark:bg-white/5 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                وصف الاستفسار أو المشكلة
              </label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="اكتب تفاصيل استفسارك أو رقم الطلب إن وجد…"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#7C3AED] dark:border-white/15 dark:bg-white/5 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#7C3AED] px-4 py-3 text-sm font-black text-white shadow-sm hover:bg-[#6D28D9] disabled:opacity-60"
            >
              {isSignedIn ? <Send className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
              <span>
                {sending
                  ? 'جارٍ الإرسال…'
                  : isSignedIn
                    ? 'إرسال طلب التواصل'
                    : 'التواصل عبر واتساب مباشرة'}
              </span>
            </button>
            {isSignedIn && (
              <button
                type="button"
                onClick={openDirectWa}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 px-4 py-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
              >
                <MessageCircle className="h-4 w-4" />
                أو فتح واتساب الدعم مباشرة
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
};

export const ContactSupportInlineView: React.FC = () => {
  const [modalOpen, setModalOpen] = useState(false);
  const { settings } = useSeloo();
  const supportWa = (settings?.supportWhatsApp || DEFAULT_SUPPORT_WHATSAPP).trim();

  return (
    <div dir="rtl" className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="rounded-2xl border border-[#D4AF37]/60 bg-gradient-to-l from-[#7C3AED] to-[#5B21B6] p-5 text-white shadow-md">
        <h2 className="text-lg font-black">💬 تواصل مع الدعم</h2>
        <p className="mt-1 text-xs leading-relaxed text-white/90">
          بدل انتظار الدردشة الحية، أرسل طلب تواصل وسيتواصل معك فريق خدمة العملاء مباشرة عبر الواتساب الرسمي لمنصة يمن سيلو.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-black text-[#5B21B6] shadow-xs hover:bg-slate-100"
          >
            <Send className="h-4 w-4" />
            إرسال طلب تواصل
          </button>
          <a
            href={buildWhatsappUrl(supportWa, 'مرحباً خدمة عملاء يمن سيلو 👋')}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-white shadow-xs hover:bg-emerald-600"
          >
            <MessageCircle className="h-4 w-4" />
            واتساب مباشر
          </a>
        </div>
      </div>

      <SupportRequestModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
};
