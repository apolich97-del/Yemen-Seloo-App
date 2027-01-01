import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, MessageCircle, Trash2 } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { getSparkFirebase } from '../features/v3/firebaseSparkClient';
import {
  buildStaffReplyMessage,
  buildWhatsappUrl,
  deleteSupportRequest,
  markSupportRequestInProgress,
  markSupportRequestResolved,
  subscribeOpenSupportRequests,
  subscribeResolvedSupportRequests,
  type SupportRequestItem,
} from '../services/supportRequestsService';

interface SupportRequestsStaffScreenProps {
  onBack: () => void;
}

export const SupportRequestsStaffScreen: React.FC<SupportRequestsStaffScreenProps> = ({
  onBack,
}) => {
  const [isAdmin, setIsAdmin] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToastMsg({ text, tone });
    window.setTimeout(() => setToastMsg((cur) => (cur?.text === text ? null : cur)), 3200);
  };
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [items, setItems] = useState<SupportRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fb = getSparkFirebase();
    const uid = fb?.auth.currentUser?.uid;
    if (!fb || !uid) return;
    let active = true;
    getDoc(doc(fb.db, 'users', uid))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const roles = [String(d.role ?? ''), ...(Array.isArray(d.roles) ? d.roles.map(String) : [])].map((r) => r.toLowerCase());
        setIsAdmin(roles.some((r) => r === 'admin' || r === 'manager' || r === 'owner'));
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');
    const unsub =
      tab === 'open'
        ? subscribeOpenSupportRequests(
            (list) => {
              setItems(list);
              setLoading(false);
            },
            (err) => {
              setError(err.message);
              setLoading(false);
            }
          )
        : subscribeResolvedSupportRequests(
            (list) => {
              setItems(list);
              setLoading(false);
            },
            (err) => {
              setError(err.message);
              setLoading(false);
            }
          );
    return () => unsub();
  }, [tab]);

  const handleReplyWa = async (req: SupportRequestItem) => {
    if (req.status === 'pending') {
      try {
        await markSupportRequestInProgress(req.id);
      } catch {
        // non-fatal
      }
    }
    const url = buildWhatsappUrl(req.phone, buildStaffReplyMessage(req));
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      showToast('رقم الهاتف غير صالح لفتح واتساب', 'error');
    }
  };

  const handleResolve = async (req: SupportRequestItem) => {
    try {
      await markSupportRequestResolved(req.id);
      showToast('تم تعليم الطلب كـ «تم الحل»', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التحديث', 'error');
    }
  };

  const handleDelete = async (req: SupportRequestItem) => {
    try {
      await deleteSupportRequest(req.id);
      showToast('تم حذف الطلب بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحذف', 'error');
    }
  };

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
              <h1 className="text-base font-black">طلبات التواصل مع الدعم</h1>
              <p className="text-xs text-white/80">الرد المباشر عبر واتساب والمتابعة الفورية</p>
            </div>
          </div>
        </div>

        <div className="flex gap-2 rounded-xl bg-white p-1 shadow-xs dark:bg-[#17122B]">
          <button
            type="button"
            onClick={() => setTab('open')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-black transition ${
              tab === 'open'
                ? 'bg-[#7C3AED] text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
            }`}
          >
            مفتوحة (بانتظار الرد / قيد المتابعة)
          </button>
          <button
            type="button"
            onClick={() => setTab('resolved')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-black transition ${
              tab === 'resolved'
                ? 'bg-[#7C3AED] text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
            }`}
          >
            تم الحل
          </button>
        </div>

        {loading && (
          <div className="rounded-2xl bg-white p-8 text-center text-sm font-bold text-slate-500 dark:bg-[#17122B]">
            جارٍ تحميل الطلبات…
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            تعذر تحميل الطلبات: {error}
          </div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="rounded-2xl bg-white p-8 text-center text-sm font-bold text-slate-500 dark:bg-[#17122B]">
            {tab === 'open' ? 'لا توجد طلبات تواصل مفتوحة الآن.' : 'لا توجد طلبات محلولة حالياً.'}
          </div>
        )}

        <div className="space-y-3">
          {items.map((req) => (
            <div
              key={req.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-[#17122B]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {req.name || 'عميل'}
                  </h3>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {req.phone}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    req.status === 'resolved'
                      ? 'bg-emerald-500/15 text-emerald-600'
                      : req.status === 'in_progress'
                        ? 'bg-amber-500/15 text-amber-600'
                        : 'bg-[#7C3AED]/15 text-[#7C3AED]'
                  }`}
                >
                  {req.status === 'resolved'
                    ? 'تم الحل'
                    : req.status === 'in_progress'
                      ? 'قيد المتابعة'
                      : 'بانتظار الرد'}
                </span>
              </div>

              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-800 dark:bg-white/5 dark:text-slate-100">
                {req.message}
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleReplyWa(req)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  رد عبر الواتساب
                </button>
                {tab === 'open' && (
                  <button
                    type="button"
                    onClick={() => handleResolve(req)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    تم الحل
                  </button>
                )}
                {isAdmin && tab === 'resolved' && (
                  <button
                    type="button"
                    onClick={() => handleDelete(req)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:border-red-500/30 dark:hover:bg-red-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                    حذف
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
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
