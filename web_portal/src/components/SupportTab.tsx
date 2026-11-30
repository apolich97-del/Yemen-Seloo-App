import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Headphones,
  ImagePlus,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { ORDER_STATUS_META, SELOO_CONFIG, formatDateAr, formatMoney } from '../config/selooConfig';
import { T } from '../config/themeTokens';
import { useSeloo } from '../context/SelooContext';
import {
  GUIDE_STAGES,
  GUIDE_STAGE_LABELS,
  type GuideStageKey,
} from '../data/supportGuide';
import type { SupportChatMode } from '../types/seloo';

const MODE_LABELS: Record<SupportChatMode, { label: string; toneClass: string }> = {
  ai: {
    label: 'المساعد الذكي نشط',
    toneClass: 'text-[#5B21B6] dark:text-[#C4B5FD]',
  },
  waiting_agent: {
    label: 'بانتظار رد موظف الدعم',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  live: {
    label: 'دردشة حية مع خدمة العملاء',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  resolved: {
    label: 'محادثة مغلقة',
    toneClass: 'text-[#6B7671] dark:text-[#A79CC8]',
  },
};

export const SupportTab: React.FC = () => {
  const {
    settings,
    orders,
    supportThreads,
    activeSupportThreadId,
    setActiveSupportThreadId,
    supportAiBusy,
    startSupportThread,
    sendCustomerSupportMessage,
    escalateSupportToHuman,
    resetSupportToAi,
    markSupportThreadRead,
    openOrderDetail,
    allGuideFaqs,
    faqUsageCounts,
    recordSupportQuerySignal,
    trackFaqInteraction,
    triggerActionGuide,
    isOnline,
  } = useSeloo();

  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [inputText, setInputText] = useState('');
  const [pendingImage, setPendingImage] = useState('');
  const [showContacts, setShowContacts] = useState(false);
  const [guideStage, setGuideStage] = useState<GuideStageKey>('all');
  const [guideSearch, setGuideSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(allGuideFaqs[0]?.id ?? null);
  const [hotCategory, setHotCategory] = useState<
    'hot' | 'tracking' | 'refunds' | 'processing' | 'pre_sale'
  >('hot');
  const [hotOffset, setHotOffset] = useState(0);
  const [recommendedModalOpen, setRecommendedModalOpen] = useState(false);
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [orderPickerSearch, setOrderPickerSearch] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatSectionRef = useRef<HTMLDivElement | null>(null);
  const guideFaqRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const activeThread = useMemo(
    () =>
      supportThreads.find((t) => t.id === activeSupportThreadId) ??
      supportThreads[0] ??
      null,
    [activeSupportThreadId, supportThreads],
  );

  useEffect(() => {
    if (activeThread && activeThread.unreadForCustomer > 0) {
      markSupportThreadRead(activeThread.id, 'customer');
    }
  }, [activeThread, markSupportThreadRead]);

  useEffect(() => {
    if (activeThread?.orderId) {
      setSelectedOrderId(activeThread.orderId);
    } else if (!selectedOrderId && orders[0]) {
      setSelectedOrderId('');
    }
  }, [activeThread?.id, activeThread?.orderId, orders, selectedOrderId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, supportAiBusy]);

  // Record meaningful guide search queries after short debounce so AI learns customer demand
  useEffect(() => {
    const clean = guideSearch.trim();
    if (clean.length < 3) return;
    const timer = window.setTimeout(() => {
      recordSupportQuerySignal(clean, 'guide_search');
    }, 900);
    return () => window.clearTimeout(timer);
  }, [guideSearch, recordSupportQuerySignal]);

  const linkedOrder = useMemo(() => {
    const id = activeThread?.orderId || selectedOrderId;
    return id ? orders.find((o) => o.id === id) ?? null : null;
  }, [activeThread?.orderId, orders, selectedOrderId]);

  const primaryPhone = settings.supportPhone || SELOO_CONFIG.supportPhone;
  const primaryWa = settings.supportWhatsApp || SELOO_CONFIG.supportWhatsApp;

  // Rank guide FAQs by AI frequency + real customer click/ask interactions
  const trendingFaqs = useMemo(() => {
    return [...allGuideFaqs]
      .sort((a, b) => {
        const scoreA =
          (a.source === 'ai_promoted' ? 10 : 0) +
          (a.frequencyCount ?? 0) * 2 +
          (faqUsageCounts[a.id] ?? 0);
        const scoreB =
          (b.source === 'ai_promoted' ? 10 : 0) +
          (b.frequencyCount ?? 0) * 2 +
          (faqUsageCounts[b.id] ?? 0);
        return scoreB - scoreA;
      })
      .slice(0, 5);
  }, [allGuideFaqs, faqUsageCounts]);

  const quickQuestions = useMemo(() => {
    const orderPrompts = [
      linkedOrder
        ? `أين وصل طلبي ${linkedOrder.orderNo} الآن؟`
        : 'أين وصل آخر طلب لي؟',
      linkedOrder
        ? `كم المبلغ المدفوع والمتبقي في الطلب ${linkedOrder.orderNo}؟`
        : 'كم المبلغ المتبقي عليّ في طلباتي؟',
    ];
    const dynamicTop = trendingFaqs.slice(0, 4).map((f) => f.questionAr);
    return Array.from(new Set([...orderPrompts, ...dynamicTop]));
  }, [linkedOrder, trendingFaqs]);

  // Live smart autocomplete while typing in the chat composer
  const composerSuggestions = useMemo(() => {
    const q = inputText.trim().toLowerCase();
    if (q.length < 2) return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.length === 0) return [];
    return allGuideFaqs
      .filter((item) => {
        const hay = `${item.questionAr} ${item.answerAr}`.toLowerCase();
        return tokens.some((tk) => hay.includes(tk));
      })
      .slice(0, 3);
  }, [allGuideFaqs, inputText]);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text && !pendingImage) return;
    const img = pendingImage;
    setInputText('');
    setPendingImage('');
    await sendCustomerSupportMessage({
      threadId: activeThread?.id ?? null,
      text,
      imageUrl: img || undefined,
      orderId: selectedOrderId || activeThread?.orderId || null,
    });
  };

  const handleQuickAsk = async (question: string, faqId?: string) => {
    if (faqId) trackFaqInteraction(faqId);
    recordSupportQuerySignal(question, 'quick_ask');
    setInputText('');
    await sendCustomerSupportMessage({
      threadId: activeThread?.id ?? null,
      text: question,
      orderId: selectedOrderId || activeThread?.orderId || null,
    });
  };

  const handleNewChat = () => {
    const t = startSupportThread(selectedOrderId || null);
    setActiveSupportThreadId(t.id);
  };

  const filteredFaqs = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    return allGuideFaqs.filter((item) => {
      if (guideStage !== 'all' && item.stage !== guideStage) return false;
      if (!q) return true;
      const tokens = q.split(/\s+/).filter(Boolean);
      const hay = [
        item.questionAr,
        item.answerAr,
        ...(item.stepsAr ?? []),
        ...(item.keywordsAr ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q) || tokens.every((tk) => hay.includes(tk));
    });
  }, [allGuideFaqs, guideSearch, guideStage]);

  const handleAskFromGuide = async (question: string, faqId?: string) => {
    chatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    await handleQuickAsk(question, faqId);
  };

  const handleSelectSuggestedFaq = (faqId: string) => {
    trackFaqInteraction(faqId);
    setGuideStage('all');
    setGuideSearch('');
    setOpenFaqId(faqId);
    window.setTimeout(() => {
      guideFaqRefs.current[faqId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const currentMode: SupportChatMode = activeThread?.mode ?? 'ai';
  const modeInfo = MODE_LABELS[currentMode];

  const hotCategoryTabs: Array<{
    key: 'hot' | 'tracking' | 'refunds' | 'processing' | 'pre_sale';
    label: string;
  }> = [
    { key: 'hot', label: 'أسئلة ساخنة' },
    { key: 'tracking', label: 'التتبع والتوصيل' },
    { key: 'refunds', label: 'الإرجاع والاسترداد' },
    { key: 'processing', label: 'قيد التجهيز' },
    { key: 'pre_sale', label: 'الدفع والآجل' },
  ];

  const categorizedHotQuestions = useMemo(() => {
    const byCat = {
      hot: [
        'كم من الوقت يستغرق تجهيز و وصول طلبي؟',
        'لماذا لا يتم تحديث رقم التتبع حالياً؟',
        'كيف أسترد مبلغ قطعة غير متوفرة أو ألغي طلبي؟',
        'كم المبلغ المدفوع والمتبقي عليّ في الآجل (50%)؟',
        'كيف أرفع إيصال السداد أو التحويل البنكي؟',
        'ما هي شروط التعديل أو الإلغاء خلال 24 ساعة؟',
      ],
      tracking: [
        'أين وصل طلبي الآن وما رقم التتبع والمندوب؟',
        'متى يصل الطلب من السعودية إلى اليمن؟',
        'كيف أتواصل مع شركة الشحن أو مندوب التوصيل؟',
        'أريد تسريع شحن طلبي أو طلب استعجال',
      ],
      refunds: [
        'متى وكيف أسترد مبلغ منتج نفد أو تعذر شحنه؟',
        'كيف أدخل حسابي البنكي أو محفظتي لاستلام الاسترداد؟',
        'كيف يتم خصم مبلغ الاسترداد من المتبقي في الطلب الآجل؟',
        'كيف أحصل على سند الاسترداد PDF أو أشاركه واتساب؟',
      ],
      processing: [
        'كم يستغرق تجهيز الطلب بعد تأكيد الحوالة؟',
        'هل يمكنني تعديل المقاس أو العنوان قبل قفل الطلب؟',
        'أين أجد رابط سلة SHEIN الكاملة لطلبي؟',
        'كيف أطلب استعجال شحن الطلب؟',
      ],
      pre_sale: [
        'ما هو نظام الطلب الآجل (50%) وكيف أختاره؟',
        'ما هي البنوك والمحافظ المتاحة (الكريمي / القطيبي / جوالي)؟',
        'كيف يُحسب سعر الصرف بين الشمال والجنوب والسعودي؟',
        'كيف أستفيد من كتالوج يمن سيلو المختار من SHEIN؟',
      ],
    };
    return byCat[hotCategory];
  }, [hotCategory]);

  const visibleHotQuestions = useMemo(() => {
    const list = categorizedHotQuestions;
    if (list.length <= 4) return list;
    const rotated = [...list.slice(hotOffset % list.length), ...list.slice(0, hotOffset % list.length)];
    return rotated.slice(0, 4);
  }, [categorizedHotQuestions, hotOffset]);

  const pickerFilteredOrders = useMemo(() => {
    const q = orderPickerSearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.items.some((it) => it.title.toLowerCase().includes(q)),
    );
  }, [orderPickerSearch, orders]);

  const handleSendOrderToChat = async (orderId: string) => {
    const ord = orders.find((o) => o.id === orderId);
    if (!ord) return;
    setSelectedOrderId(ord.id);
    setOrderPickerOpen(false);
    await sendCustomerSupportMessage({
      threadId: activeThread?.id ?? null,
      text: `استفسار عن الطلب ${ord.orderNo} (الحالة الحالية: ${ORDER_STATUS_META[ord.status].labelAr}) — أين وصل وما تفاصيله؟`,
      orderId: ord.id,
    });
  };

  return (
    <div className="mx-auto max-w-4xl px-3 py-4 sm:px-4 sm:py-5 space-y-4">
      {/* Main Support Chat Card */}
      <div
        ref={chatSectionRef}
        className="flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xs dark:border-[#2D2354] dark:bg-[#130F24]"
      >
        {/* Chat Header */}
        <div className="border-b border-gray-100 bg-white px-4 py-3 space-y-3 dark:border-[#2D2354] dark:bg-[#130F24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#211746] dark:text-[#A78BFA]">
                {currentMode === 'live' || currentMode === 'waiting_agent' ? (
                  <Headphones className="h-5 w-5" />
                ) : (
                  <Bot className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                  خدمة عملاء يمن سيلو
                </h2>
                <div className={`flex items-center gap-1.5 text-xs font-bold ${modeInfo.toneClass}`}>
                  <span>{modeInfo.label}</span>
                  {linkedOrder && (
                    <>
                      <span aria-hidden="true" className="text-gray-300 dark:text-[#4D3B94]">·</span>
                      <button
                        type="button"
                        onClick={() => openOrderDetail(linkedOrder.id)}
                        className="tabular-nums underline-offset-2 hover:underline"
                      >
                        {linkedOrder.orderNo}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeThread && currentMode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    escalateSupportToHuman(activeThread.id);
                    triggerActionGuide('support_escalate');
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-[#7C3AED] bg-[#FAF7FF] px-3 py-2 text-xs font-bold text-[#5B21B6] transition hover:bg-[#F3EBFF] dark:border-[#5B2EFF] dark:bg-[#211746] dark:text-[#DDD6FE]"
                >
                  <UserCheck className="h-4 w-4" />
                  تحويل لموظف حي
                </button>
              )}
              {activeThread &&
                (currentMode === 'waiting_agent' ||
                  currentMode === 'live' ||
                  currentMode === 'resolved') && (
                  <button
                    type="button"
                    onClick={() => resetSupportToAi(activeThread.id)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-[#1B1F1D] transition hover:bg-gray-50 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                  >
                    <Sparkles className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
                    العودة للمساعد الذكي
                  </button>
                )}
              <button
                type="button"
                onClick={handleNewChat}
                className="inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap shrink-0 rounded-xl bg-[#7C3AED] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
              >
                <Plus className="h-4 w-4" />
                محادثة جديدة
              </button>
            </div>
          </div>

          {/* Order Focus Selector + Existing Threads */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex-1">
              <select
                value={selectedOrderId}
                onChange={(e) => setSelectedOrderId(e.target.value)}
                aria-label="تحديد الطلب للاستفسار"
                className="min-h-[42px] w-full rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/60 px-3 py-2 text-xs font-bold text-[#1B1F1D] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:focus:bg-[#1B1536]"
              >
                <option value="">استفسار عام (أو اختر طلباً محدداً للسؤال عنه)</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} · {ORDER_STATUS_META[o.status].labelAr} · الإجمالي{' '}
                    {formatMoney(o.totalLocal, o.currency)}
                  </option>
                ))}
              </select>
            </div>

            {supportThreads.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {supportThreads.slice(0, 4).map((t) => {
                  const isActive = t.id === activeThread?.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveSupportThreadId(t.id)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        isActive
                          ? 'bg-[#5B21B6] text-white dark:bg-[#5B2EFF]'
                          : 'border border-gray-200 bg-gray-50 text-[#374151] hover:bg-gray-100 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B8E8]'
                      }`}
                    >
                      <span>{t.orderNo || 'استفسار عام'}</span>
                      {t.unreadForCustomer > 0 && (
                        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] text-white">
                          {t.unreadForCustomer}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Messages Stream + Quick Action Icon Cards + Categorized Hot Questions */}
        <div className="h-[420px] sm:h-[460px] overflow-y-auto bg-[#F7F5FB]/60 p-4 space-y-3 dark:bg-[#0B0818]">
          {/* Horizontal Quick Action Cards (SHEIN-style service shortcuts) */}
          <div className="no-scrollbar flex items-stretch gap-2 overflow-x-auto pb-1">
            {[
              {
                label: 'إرجاع واسترداد',
                icon: RotateCcw,
                onClick: () =>
                  handleQuickAsk('كيف أتابع حالة استرداد الأموال أو أدخل حساب الاستلام؟'),
              },
              {
                label: 'تتبع الشحنة',
                icon: Truck,
                onClick: () =>
                  handleQuickAsk(
                    linkedOrder
                      ? `أين وصل طلبي ${linkedOrder.orderNo} وما رقم التتبع؟`
                      : 'أين وصل آخر طلب لي الآن؟',
                  ),
              },
              {
                label: 'تسريع الشحن',
                icon: Zap,
                onClick: () =>
                  handleQuickAsk(
                    linkedOrder
                      ? `أريد تسريع شحن الطلب ${linkedOrder.orderNo}`
                      : 'كيف أطلب تسريع شحن طلبي؟',
                  ),
              },
              {
                label: 'إرسال الطلب',
                icon: PackageCheck,
                onClick: () => setOrderPickerOpen(true),
              },
              {
                label: 'تعديل العنوان',
                icon: MapPin,
                onClick: () =>
                  handleQuickAsk('هل يمكنني تعديل العنوان أو إلغاء الطلب خلال 24 ساعة؟'),
              },
            ].map((act) => {
              const Icon = act.icon;
              const requiresAiServer =
                act.label !== 'إرسال الطلب' &&
                !isOnline &&
                (currentMode === 'ai' || currentMode === 'resolved');
              return (
                <button
                  key={act.label}
                  type="button"
                  disabled={supportAiBusy || requiresAiServer}
                  onClick={act.onClick}
                  className="flex min-w-[84px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#E9D5FF] bg-white px-2.5 py-2.5 text-center shadow-xs transition hover:border-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed dark:border-[#2D2354] dark:bg-[#130F24] dark:hover:border-[#5B2EFF]"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#1B1F1D] dark:bg-[#211746] dark:text-[#DDD6FE]">
                    <Icon className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
                  </div>
                  <span className="text-[11px] font-extrabold leading-tight text-[#1B1F1D] dark:text-[#F5F3FF]">
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Categorized Hot Questions Card (أسئلة ساخنة) */}
          <div className="rounded-2xl border border-[#E9D5FF] bg-white p-3 shadow-xs space-y-2.5 dark:border-[#2D2354] dark:bg-[#130F24]">
            <div className="flex items-center gap-1.5">
              <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto">
                {hotCategoryTabs.map((ct) => {
                  const active = hotCategory === ct.key;
                  return (
                    <button
                      key={ct.key}
                      type="button"
                      onClick={() => {
                        setHotCategory(ct.key);
                        setHotOffset(0);
                      }}
                      className={`shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-extrabold transition ${
                        active
                          ? 'bg-[#FAF7FF] text-[#7C3AED] ring-1 ring-[#7C3AED]/40 dark:bg-[#211746] dark:text-[#C4B5FD] dark:ring-[#5B2EFF]/60'
                          : 'text-[#6B7671] hover:text-[#1B1F1D] dark:text-[#A79CC8] dark:hover:text-[#F5F3FF]'
                      }`}
                    >
                      {ct.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setRecommendedModalOpen(true)}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-gray-200 bg-[#F7F5FB] px-2 py-1 text-[11px] font-extrabold text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#DDD6FE]"
              >
                <span>أكثر</span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="divide-y divide-gray-100 dark:divide-[#2D2354]">
              {visibleHotQuestions.map((q, idx) => (
                <button
                  key={`${hotCategory}-${q}`}
                  type="button"
                  disabled={supportAiBusy || (!isOnline && (currentMode === 'ai' || currentMode === 'resolved'))}
                  onClick={() => handleQuickAsk(q)}
                  className="flex w-full items-center justify-between gap-2 py-2 text-right text-xs font-bold text-[#1B1F1D] transition hover:text-[#7C3AED] disabled:opacity-50 disabled:cursor-not-allowed dark:text-[#F5F3FF] dark:hover:text-[#C4B5FD]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`w-4 shrink-0 text-center text-xs font-black tabular-nums ${
                        idx === 0
                          ? 'text-red-500'
                          : idx === 1
                          ? 'text-orange-500'
                          : idx === 2
                          ? 'text-amber-500'
                          : 'text-[#6B7671] dark:text-[#A79CC8]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate">{q}</span>
                  </div>
                  <ChevronLeft className="h-4 w-4 shrink-0 text-[#6B7671] dark:text-[#A79CC8]" />
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-gray-100 pt-2 dark:border-[#2D2354]">
              <button
                type="button"
                onClick={() => setHotOffset((v) => v + 2)}
                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
              >
                <RefreshCw className="h-3 w-3" />
                <span>تحديث الأسئلة</span>
              </button>
              <button
                type="button"
                onClick={() => setRecommendedModalOpen(true)}
                className="text-[11px] font-bold text-[#6B7671] hover:underline dark:text-[#A79CC8]"
              >
                عرض كل الأسئلة الموصى بها
              </button>
            </div>
          </div>

          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[#E9D5FF]/70 bg-white px-4 py-6 text-center dark:border-[#2D2354] dark:bg-[#130F24]">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E9D5FF] bg-[#FAF7FF] text-[#7C3AED] dark:border-[#3D2E73] dark:bg-[#211746] dark:text-[#A78BFA]">
                <Bot className="h-6 w-6" />
              </div>
              <h3 className="mt-2.5 text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                مرحباً بكم في يمن سيلو، كيف يمكن أن أساعدك اليوم؟
              </h3>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[#6B7671] dark:text-[#A79CC8]">
                اضغط أي سؤال أعلاه أو أرسل طلبك مباشرة عبر زر «إرسال الطلب»، ويمكنك التحويل لموظف دعم بشري في أي لحظة.
              </p>
            </div>
          ) : (
            activeThread.messages.map((msg) => {
              if (msg.sender === 'system') {
                return (
                  <div key={msg.id} className="flex justify-center py-1">
                    <div className="max-w-md rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-center text-[11px] font-semibold text-[#6B7671] dark:border-[#2D2354] dark:bg-[#1B1536] dark:text-[#A79CC8]">
                      {msg.text}
                    </div>
                  </div>
                );
              }

              const isCustomer = msg.sender === 'customer';
              const isAgent = msg.sender === 'agent';

              return (
                <div
                  key={msg.id}
                  className={`flex ${isCustomer ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isCustomer
                        ? 'rounded-tr-sm bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                        : isAgent
                        ? 'rounded-tl-sm border border-emerald-200 bg-white text-[#1B1F1D] shadow-xs dark:border-emerald-800/50 dark:bg-[#142620] dark:text-[#ECFDF5]'
                        : 'rounded-tl-sm border border-[#E9D5FF] bg-white text-[#1B1F1D] shadow-xs dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]'
                    }`}
                  >
                    <div
                      className={`mb-1 flex items-center justify-between gap-3 text-[10px] font-bold ${
                        isCustomer
                          ? 'text-white/80'
                          : isAgent
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[#5B21B6] dark:text-[#C4B5FD]'
                      }`}
                    >
                      <span className="flex items-center gap-1">
                        {!isCustomer && (
                          isAgent ? (
                            <Headphones className="h-3 w-3" />
                          ) : (
                            <Bot className="h-3 w-3" />
                          )
                        )}
                        {msg.senderName}
                      </span>
                      <span>{formatDateAr(msg.createdAt)}</span>
                    </div>

                    {msg.imageUrl && (
                      <img
                        src={msg.imageUrl}
                        alt="مرفق المحادثة"
                        className="mb-2 max-h-52 w-full rounded-xl border border-black/10 object-cover"
                      />
                    )}
                    <p className="whitespace-pre-line">{msg.text}</p>
                  </div>
                </div>
              );
            })
          )}

          {supportAiBusy && (
            <div className="flex justify-end">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-[#E9D5FF] bg-white px-3.5 py-2.5 text-xs font-bold text-[#5B21B6] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B5FD]">
                <span className="inline-flex gap-1">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-[#7C3AED] dark:bg-[#A78BFA]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-[#7C3AED] [animation-delay:0.15s] dark:bg-[#A78BFA]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-[#7C3AED] [animation-delay:0.3s] dark:bg-[#A78BFA]" />
                </span>
                <span>جاري فحص بيانات الطلب وإعداد الرد...</span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Sticky Quick Action Pills above Composer (includes "إرسال الطلب") */}
        <div className="border-t border-gray-100 bg-white px-3 py-2.5 dark:border-[#2D2354] dark:bg-[#130F24]">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setOrderPickerOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border border-[#7C3AED] bg-[#7C3AED] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B21B6] dark:border-[#5B2EFF] dark:bg-[#5B2EFF]"
            >
              <PackageCheck className="h-3.5 w-3.5" />
              <span>إرسال الطلب</span>
            </button>
            {quickQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={supportAiBusy || (!isOnline && (currentMode === 'ai' || currentMode === 'resolved'))}
                onClick={() => handleQuickAsk(q)}
                className="min-h-[38px] whitespace-nowrap shrink-0 rounded-full border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#5B21B6] transition hover:bg-[#F3EBFF] disabled:opacity-50 disabled:cursor-not-allowed dark:border-[#3D2E73] dark:bg-[#211746] dark:text-[#DDD6FE]"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Live Composer Suggestions while typing */}
        {composerSuggestions.length > 0 && (
          <div className="border-t border-[#E9D5FF]/70 bg-[#FAF7FF]/80 px-3 py-2 space-y-1.5 dark:border-[#342370] dark:bg-[#16102E]">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5B21B6] dark:text-[#C4B5FD]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>مقترحات ذكية تطابق ما تكتبه:</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {composerSuggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={supportAiBusy || (!isOnline && (currentMode === 'ai' || currentMode === 'resolved'))}
                  onClick={() => handleQuickAsk(item.questionAr, item.id)}
                  className="min-h-[36px] rounded-xl border border-[#E9D5FF] bg-white px-2.5 py-1 text-right text-xs font-bold text-[#1B1F1D] transition hover:border-[#7C3AED] hover:text-[#5B21B6] disabled:opacity-50 disabled:cursor-not-allowed dark:border-[#3D2E73] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
                >
                  {item.questionAr}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="border-t border-gray-100 bg-white p-3 space-y-2 dark:border-[#2D2354] dark:bg-[#130F24]"
        >
          {!isOnline && (currentMode === 'ai' || currentMode === 'resolved') && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-bold text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
              الاتصال بالخادم متوقف حالياً — المساعد الذكي متاح فور عودة الاتصال بالإنترنت.
            </div>
          )}
          {pendingImage && (
            <div className="flex items-center justify-between rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-2 dark:border-[#342370] dark:bg-[#1B1536]">
              <div className="flex items-center gap-2">
                <img
                  src={pendingImage}
                  alt="معاينة المرفق"
                  className="h-12 w-12 rounded-lg object-cover"
                />
                <span className="text-xs font-bold text-[#5B21B6] dark:text-[#C4B5FD]">
                  صورة جاهزة للإرسال
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPendingImage('')}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-gray-500 hover:bg-white dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label
              title="إرفاق صورة"
              className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#DCE3E0] bg-[#FAF7FF] text-[#7C3AED] hover:bg-[#F3EBFF] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#A78BFA]"
            >
              <ImagePlus className="h-5 w-5" />
              <input
                type="file"
                accept="image/*"
                onChange={handleImagePick}
                className="hidden"
              />
            </label>

            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                currentMode === 'live' || currentMode === 'waiting_agent'
                  ? 'اكتب رسالتك لموظف خدمة العملاء...'
                  : 'اسأل المساعد الذكي عن طلبك أو الحوالات أو التوصيل...'
              }
              className="min-h-[44px] flex-1 rounded-xl border border-[#DCE3E0] bg-white px-3.5 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
            />

            <button
              type="submit"
              disabled={
                supportAiBusy ||
                (!isOnline && (currentMode === 'ai' || currentMode === 'resolved')) ||
                (!inputText.trim() && !pendingImage)
              }
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 text-xs font-extrabold text-white transition hover:bg-[#5B21B6] disabled:opacity-50 disabled:cursor-not-allowed dark:bg-[#5B2EFF]"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">
                {!isOnline && (currentMode === 'ai' || currentMode === 'resolved')
                  ? 'بلا إنترنت'
                  : 'إرسال'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
            <span className="flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
              لتجربة تحليل الأسئلة المتكررة والرد الحي: افتح «حسابي ← تبديل الصلاحية ← خدمة العملاء ← الإدارة ← الدعم»
            </span>
            <button
              type="button"
              onClick={() => setShowContacts((v) => !v)}
              className="font-bold text-[#7C3AED] hover:underline dark:text-[#A78BFA]"
            >
              {showContacts ? 'إخفاء أرقام التواصل' : 'أرقام واتساب والاتصال المباشر'}
            </button>
          </div>
        </form>
      </div>

      {/* Collapsible Direct Phone & WhatsApp Channels */}
      {showContacts && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs space-y-3 dark:border-[#2D2354] dark:bg-[#130F24]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { title: 'الرقم الأساسي', phone: primaryPhone, waPhone: primaryWa },
              {
                title: 'الرقم البديل',
                phone: SELOO_CONFIG.alternatePhone,
                waPhone: SELOO_CONFIG.alternateWhatsApp,
              },
            ].map((c) => (
              <div
                key={c.title}
                className="rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] p-3.5 dark:border-[#342370] dark:bg-[#1B1536]"
              >
                <div className="text-xs font-bold text-[#7C3AED] dark:text-[#C4B5FD]">
                  {c.title}
                </div>
                <div
                  className="mt-1 text-sm font-extrabold text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]"
                  dir="ltr"
                >
                  {c.phone}
                </div>
                <div className="mt-2.5 flex gap-2">
                  <a
                    href={`https://wa.me/${c.waPhone}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold ${T.whatsappBtn}`}
                  >
                    <MessageCircle className="h-4 w-4" />
                    واتساب
                  </a>
                  <a
                    href={`tel:${c.phone}`}
                    className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#7C3AED] bg-white py-2 text-xs font-bold text-[#7C3AED] dark:border-[#5B2EFF] dark:bg-[#130F24] dark:text-[#C4B5FD]"
                  >
                    <Phone className="h-4 w-4" />
                    اتصال
                  </a>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-center gap-2 text-xs text-[#6B7671] dark:text-[#A79CC8]">
            <Clock className="h-4 w-4 text-[#7C3AED] dark:text-[#A78BFA]" />
            <span>أوقات العمل: السبت - الخميس، 9 صباحاً - 9 مساءً</span>
          </div>
        </div>
      )}

      {/* Interactive Customer Guide & Smart Suggested Questions */}
      <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs space-y-4 dark:border-[#2D2354] dark:bg-[#130F24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAF7FF] text-[#7C3AED] dark:bg-[#211746] dark:text-[#A78BFA]">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                الدليل الإرشادي والأسئلة المقترحة في «يمن سيلو»
              </h3>
              <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
                إجابات جاهزة مستخلصة من استفسارات العملاء لتسريع البحث والفهم
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-[#6B7671] tabular-nums dark:text-[#A79CC8]">
            {filteredFaqs.length} دليل
          </span>
        </div>

        {/* Search & Trending Suggestions */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-[#8E82B3]" />
            <input
              type="text"
              value={guideSearch}
              onChange={(e) => setGuideSearch(e.target.value)}
              placeholder="ابحث في الدليل (مثال: آجل، إيصال، تغيير المقاس، كريمي، تتبع...)"
              className="min-h-[42px] w-full rounded-xl border border-[#DCE3E0] bg-[#FAF7FF]/50 py-2 pr-9 pl-9 text-xs text-[#1B1F1D] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF] dark:focus:bg-[#1B1536]"
            />
            {guideSearch && (
              <button
                type="button"
                onClick={() => setGuideSearch('')}
                aria-label="مسح البحث"
                className="absolute left-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Most Searched / AI-Suggested Questions */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#6B7671] dark:text-[#A79CC8]">
              <TrendingUp className="h-3.5 w-3.5 text-[#7C3AED] dark:text-[#A78BFA]" />
              <span>أسئلة مقترحة وأكثر بحثاً من العملاء:</span>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {trendingFaqs.map((item) => (
                <button
                  key={`trend_${item.id}`}
                  type="button"
                  onClick={() => handleSelectSuggestedFaq(item.id)}
                  className="min-h-[36px] whitespace-nowrap shrink-0 rounded-xl border border-[#E9D5FF] bg-[#FAF7FF] px-3 py-1.5 text-xs font-bold text-[#5B21B6] transition hover:bg-[#F3EBFF] dark:border-[#3D2E73] dark:bg-[#211746] dark:text-[#DDD6FE]"
                >
                  {item.questionAr}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {GUIDE_STAGES.map((st) => {
              const active = guideStage === st.key;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setGuideStage(st.key)}
                  className={`min-h-[38px] whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                      : 'border border-gray-200 bg-gray-50 text-[#374151] hover:bg-gray-100 dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#C4B8E8]'
                  }`}
                >
                  {st.labelAr}
                </button>
              );
            })}
          </div>
        </div>

        {/* FAQ Accordion List */}
        {filteredFaqs.length === 0 ? (
          <div className="rounded-xl bg-[#FAF7FF] p-5 text-center space-y-3 dark:bg-[#1B1536]">
            <p className="text-xs text-[#6B7671] dark:text-[#A79CC8]">
              لم نعثر على نتيجة مطابقة لـ «{guideSearch.trim()}» في الدليل — يمكنك سؤال المساعد الذكي مباشرة وسيُضاف هذا الاستفسار لتحليل الأسئلة المتكررة.
            </p>
            {guideSearch.trim() && (
              <button
                type="button"
                disabled={supportAiBusy}
                onClick={() => handleAskFromGuide(guideSearch.trim())}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-bold text-white hover:bg-[#5B21B6] disabled:opacity-50 dark:bg-[#5B2EFF]"
              >
                <Sparkles className="h-4 w-4" />
                اسأل المساعد الذكي عن: {guideSearch.trim()}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 border-t border-gray-100 pt-3 dark:border-[#2D2354]">
            {filteredFaqs.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div
                  key={item.id}
                  ref={(el) => {
                    guideFaqRefs.current[item.id] = el;
                  }}
                  className={`rounded-xl border px-3.5 py-1 transition ${
                    isOpen
                      ? 'border-[#7C3AED]/40 bg-[#FAF7FF] dark:border-[#5B2EFF]/60 dark:bg-[#1E163D]'
                      : 'border-[#E9D5FF]/70 bg-[#FAF7FF]/45 hover:border-[#7C3AED]/30 dark:border-[#2D2354] dark:bg-[#1B1536] dark:hover:border-[#43337D]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!isOpen) trackFaqInteraction(item.id);
                      setOpenFaqId(isOpen ? null : item.id);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2 text-right"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-extrabold leading-relaxed text-[#1B1F1D] dark:text-[#F5F3FF]">
                        {item.questionAr}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7671] dark:text-[#A79CC8]">
                        <span>{GUIDE_STAGE_LABELS[item.stage]}</span>
                        {item.source === 'ai_promoted' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-[#5B21B6] dark:text-[#C4B5FD]">
                              مقترح ذكي من أسئلة العملاء
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#7C3AED] transition-transform dark:text-[#A78BFA] ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div className="border-t border-[#E9D5FF]/60 pt-2.5 pb-3 space-y-2.5 text-xs leading-relaxed text-[#374151] dark:border-[#2D2354] dark:text-[#DDD6FE]">
                      <p>{item.answerAr}</p>
                      {item.stepsAr && item.stepsAr.length > 0 && (
                        <ul className="space-y-1.5 rounded-xl border border-[#E9D5FF]/70 bg-white p-3 text-[#1B1F1D] dark:border-[#2D2354] dark:bg-[#130F24] dark:text-[#F5F3FF]">
                          {item.stepsAr.map((step, idx) => (
                            <li key={idx} className="leading-relaxed">
                              {step}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div>
                        <button
                          type="button"
                          disabled={supportAiBusy}
                          onClick={() =>
                            handleAskFromGuide(
                              `اشرح لي أكثر عن: ${item.questionAr}`,
                              item.id,
                            )
                          }
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E9D5FF] bg-white px-3 py-1.5 text-xs font-bold text-[#5B21B6] hover:bg-[#F3EBFF] disabled:opacity-50 dark:border-[#3D2E73] dark:bg-[#130F24] dark:text-[#DDD6FE] dark:hover:bg-[#231B45]"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          اسأل المساعد الذكي للتوضيح أكثر
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recommended Questions Bottom Sheet (الأسئلة الموصى بها) */}
      {recommendedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setRecommendedModalOpen(false)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3 dark:border-[#2D2354]">
              <span className="w-6" />
              <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">
                الأسئلة الموصى بها
              </h3>
              <button
                type="button"
                onClick={() => setRecommendedModalOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto border-b border-gray-100 pb-2.5 dark:border-[#2D2354]">
              {hotCategoryTabs.map((ct) => {
                const active = hotCategory === ct.key;
                return (
                  <button
                    key={`modal-${ct.key}`}
                    type="button"
                    onClick={() => setHotCategory(ct.key)}
                    className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                      active
                        ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                        : 'bg-[#F7F5FB] text-[#6B7671] dark:bg-[#1B1536] dark:text-[#A79CC8]'
                    }`}
                  >
                    {ct.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex-1 divide-y divide-gray-100 overflow-y-auto dark:divide-[#2D2354]">
              {categorizedHotQuestions.map((q) => (
                <button
                  key={`rec-${q}`}
                  type="button"
                  onClick={() => {
                    setRecommendedModalOpen(false);
                    handleQuickAsk(q);
                  }}
                  className="flex w-full items-center justify-between gap-2 py-3 text-right text-xs font-bold text-[#1B1F1D] hover:text-[#7C3AED] dark:text-[#F5F3FF] dark:hover:text-[#C4B5FD]"
                >
                  <span>{q}</span>
                  <ChevronLeft className="h-4 w-4 shrink-0 text-[#6B7671] dark:text-[#A79CC8]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Order Picker Bottom Sheet (طلبي — إرسال طلب محدد للمحادثة) */}
      {orderPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4 dark:bg-black/75"
          onClick={() => setOrderPickerOpen(false)}
        >
          <div
            className="flex max-h-[84vh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-2xl dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <span className="w-6" />
              <h3 className="text-sm font-black text-[#1B1F1D] dark:text-[#F5F3FF]">طلبي</h3>
              <button
                type="button"
                onClick={() => setOrderPickerOpen(false)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7671] dark:text-[#8E82B3]" />
              <input
                type="text"
                value={orderPickerSearch}
                onChange={(e) => setOrderPickerSearch(e.target.value)}
                placeholder="اسم المنتج / رقم الطلب..."
                className="w-full rounded-xl border border-[#DCE3E0] bg-[#F7F5FB] py-2 pr-9 pl-3 text-xs font-bold text-[#1B1F1D] focus:border-[#7C3AED] focus:bg-white focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]"
              />
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto">
              {pickerFilteredOrders.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#6B7671] dark:text-[#A79CC8]">
                  لا توجد طلبات مطابقة
                </div>
              ) : (
                pickerFilteredOrders.map((ord) => {
                  const meta = ORDER_STATUS_META[ord.status];
                  const totalPieces = ord.items.reduce((s, it) => s + it.qty, 0);
                  return (
                    <div
                      key={ord.id}
                      className="rounded-2xl border border-gray-200 bg-[#FAF7FF]/60 p-3 space-y-2.5 dark:border-[#2D2354] dark:bg-[#1B1536]"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
                          طلب #{ord.orderNo}
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-[#1B1F1D] dark:text-[#DDD6FE]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: meta.colorHex }}
                          />
                          {meta.labelAr}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {ord.items.slice(0, 4).map((it, idx) => (
                          <div
                            key={`${ord.id}-${it.goodsId}-${idx}`}
                            className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-[#342370] dark:bg-[#130F24]"
                          >
                            {it.imageUrl ? (
                              <img
                                src={it.imageUrl}
                                alt={it.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-t-brand-accent">
                                <ShoppingBag className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-gray-200/70 pt-2 dark:border-[#2D2354]">
                        <div className="text-xs font-extrabold text-[#1B1F1D] tabular-nums dark:text-[#F5F3FF]">
                          {totalPieces} قطع · {formatMoney(ord.totalLocal, ord.currency)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSendOrderToChat(ord.id)}
                          className="rounded-lg bg-[#1B1F1D] px-4 py-1.5 text-xs font-extrabold text-white transition hover:bg-black dark:bg-[#5B2EFF] dark:hover:bg-[#6D47FF]"
                        >
                          إرسال
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
