import type { InteractiveGuideTip } from '../types/seloo';

export const INTERACTIVE_GUIDE_TIPS: Record<string, InteractiveGuideTip> = {
  // Page Contextual Guides
  'page:home': {
    key: 'page:home',
    category: 'page',
    titleAr: 'مرحباً بك في يمن سيلو',
    bodyAr: 'من الصفحة الرئيسية يمكنك الانتقال مباشرة لمتجر SHEIN، عرض سلتك الحالية، أو اختيار عملة الدفع المناسبة لك من أيقونة العملة بالأعلى.',
    stepsAr: [
      'اضغط «تسوق من متجر SHEIN» لإضافة منتجاتك',
      'يمكنك إيقاف هذه الإرشادات أو تغيير الثيم من حسابي > إعدادات التطبيق',
    ],
  },
  'page:store': {
    key: 'page:store',
    category: 'page',
    titleAr: 'دليل صفحة المتجر واستيراد SHEIN',
    bodyAr: 'اختر من الكتالوج المجهز بالأسفل أو الصق رابط أي منتج من موقع SHEIN في مربع الاستيراد السريع ليُضاف مباشرة إلى سلتك.',
    stepsAr: [
      'يمكنك أيضاً إضافة منتج غير موجود بالكتالوج عبر «طلب منتج يدوي»',
    ],
  },
  'page:cart': {
    key: 'page:cart',
    category: 'page',
    titleAr: 'دليل السلة وحاسبة التكلفة',
    bodyAr: 'راجع المنتجات والكميات، واختر منطقتك (شمال / جنوب / السعودية) لحساب الإجمالي التلقائي مع الشحن والتوصيل وعمولة الخدمة.',
    stepsAr: [
      'إذا كنت مندوباً، فعّل خيار «حساب العمولة» لإضافة عمولتك على القطع',
    ],
  },
  'page:orders': {
    key: 'page:orders',
    category: 'page',
    titleAr: 'دليل صفحة طلباتي',
    bodyAr: 'تابع هنا كل طلباتك منذ لحظة إنشائها وحتى استلامها، مع إمكانية تصفية الطلبات حسب الحالة والاطلاع على الفواتير والإيصالات.',
  },
  'page:support': {
    key: 'page:support',
    category: 'page',
    titleAr: 'الدليل الشامل وخدمة العملاء الذكية',
    bodyAr: 'ابدأ المحادثة مع المساعد الذكي للإجابة الفورية عن طلباتك وأسئلتك، أو حوّل المحادثة لموظف دعم حي، أو تصفح الأسئلة المتكررة.',
  },
  'page:checkout': {
    key: 'page:checkout',
    category: 'page',
    titleAr: 'دليل إتمام الطلب وخطة الدفع',
    bodyAr: 'أكد عنوان التوصيل، طبّق كود الخصم إن وُجد، واختر بين الدفع الكامل أو خطة الآجل (50% الآن و50% عند الوصول).',
  },
  'page:payment': {
    key: 'page:payment',
    category: 'page',
    titleAr: 'دليل صفحة الحوالة والتحقق الذكي',
    bodyAr: 'اختر حساب البنك أو الصرافة المناسب، انسخ رقم الحساب، ثم ارفع صورة إشعار التحويل وسيفحصها النظام الذكي لمطابقتها فوراً.',
  },
  'page:orderDetail': {
    key: 'page:orderDetail',
    category: 'page',
    titleAr: 'تفاصيل الطلب والإيصالات الرسمية',
    bodyAr: 'تظهر هنا مراحل الطلب الزمنية، سجل الدفعات، زر «إيصال» لرفع أي دفعة متبقية أو تحميل الفاتورة PDF، وخيار التوصيل المستعجل.',
  },
  'page:profile': {
    key: 'page:profile',
    category: 'page',
    titleAr: 'حسابي وإعدادات التطبيق',
    bodyAr: 'من «إعدادات التطبيق» بالأسفل يمكنك التبديل بين الثيم الأبيض والأسود، أو التحكم في تفعيل وإعادة تشغيل الإشعارات الإرشادية.',
  },

  // Key Button & Feature Action Guides
  'action:currency_switch': {
    key: 'action:currency_switch',
    category: 'action',
    titleAr: 'تم تحديث العملة وسعر الصرف',
    bodyAr: 'يُعاد احتساب جميع الأسعار والرسوم والتوصيل تلقائياً بالعملة التي اخترتها.',
  },
  'action:import_shein_link': {
    key: 'action:import_shein_link',
    category: 'action',
    titleAr: 'استيراد منتج عبر رابط SHEIN',
    bodyAr: 'الصق أي رابط من SHEIN وسيتعرف التطبيق تلقائياً على رقم المنتج ويضيفه للسلة مع إمكانية تعديل السعر واللون والمقاس.',
  },
  'action:manual_product': {
    key: 'action:manual_product',
    category: 'action',
    titleAr: 'طلب منتج يدوي مخصص',
    bodyAr: 'أدخل اسم المنتج وسعره بالريال السعودي ومقاسه ليتم تسعيره وإدراجه في طلبك بنفس ضمان المتجر.',
  },
  'action:add_to_cart': {
    key: 'action:add_to_cart',
    category: 'action',
    titleAr: 'تمت الإضافة إلى السلة',
    bodyAr: 'يمكنك مواصلة إضافة منتجات أخرى أو الانتقال لتبويب «السلة» لمراجعة الإجمالي وإتمام الطلب.',
  },
  'action:commission_calc': {
    key: 'action:commission_calc',
    category: 'action',
    titleAr: 'ميزة عمولة المندوب',
    bodyAr: 'حدد مبلغ العمولة لكل قطعة واضغط «اعتماد» لإضافتها إلى الفاتورة النهائية بشكل تلقائي وواضح.',
  },
  'action:deferred_plan': {
    key: 'action:deferred_plan',
    category: 'action',
    titleAr: 'الدفع الآجل (50% الآن و50% لاحقاً)',
    bodyAr: 'تدفع نصف المبلغ لتثبيت الشراء والشحن، وتسدد النصف المتبقي عبر زر «إيصال» عند وصول الطلب.',
  },
  'action:save_unpaid': {
    key: 'action:save_unpaid',
    category: 'action',
    titleAr: 'تم حفظ الطلب بانتظار الدفع',
    bodyAr: 'يمكنك الرجوع لطلبك في أي وقت من «طلباتي» والضغط على «دفع الآن» لإرسال بيانات الحوالة.',
  },
  'action:copy_bank_account': {
    key: 'action:copy_bank_account',
    category: 'action',
    titleAr: 'تم نسخ رقم الحساب بنجاح',
    bodyAr: 'بعد إتمام التحويل من تطبيق البنك أو الصرافة، التقط صورة واضحة للإشعار وارفعها هنا.',
  },
  'action:upload_receipt': {
    key: 'action:upload_receipt',
    category: 'action',
    titleAr: 'توثيق الدفعة عبر «إيصال»',
    bodyAr: 'ارفع صورة الحوالة وسيطابقها النظام مع المبلغ ورقم العملية ثم يصدر لك إيصالاً رسمياً بصيغة PDF فور الاعتماد.',
  },
  'action:expedite_order': {
    key: 'action:expedite_order',
    category: 'action',
    titleAr: 'طلب توصيل مستعجل',
    bodyAr: 'تم إرسال تنبيه لفريق الشحن لتسريع تجهيز وتسليم طلبك بأقرب موعد متاح.',
  },
  'action:support_escalate': {
    key: 'action:support_escalate',
    category: 'action',
    titleAr: 'التحويل للدعم البشري الحي',
    bodyAr: 'يصل ملخص استفسارك لموظف خدمة العملاء فوراً ليتابع معك بشكل مباشر في نفس نافذة المحادثة.',
  },
  'action:theme_switch': {
    key: 'action:theme_switch',
    category: 'action',
    titleAr: 'تم تغيير مظهر التطبيق والشعار',
    bodyAr: 'تم تكييف الهوية البصرية والشعار تلقائياً مع الثيم الذي اخترته لراحة عينيك.',
  },
};
