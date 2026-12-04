class DefaultRoleGuides {
  static Map<String, dynamic>? forRole(String role) {
    final canonical = normalizeRole(role);
    if (canonical == null) return null;
    if (canonical == 'admin') return _buildAdminMergedGuide();
    return _guides[canonical];
  }

  static const Map<String, String> roleAliases = {
    'admin': 'admin',
    'manager': 'admin',
    'owner': 'admin',
    'dispatch_manager': 'dispatch_manager',
    'shipping': 'dispatch_manager',
    'gov_shipping': 'dispatch_manager',
    'splitter': 'splitter',
    'divider': 'splitter',
    'couponer': 'splitter',
    'uploader': 'splitter',
    'sorter': 'sorter',
    'collector': 'collector',
    'consolidator': 'collector',
    'driver': 'driver',
    'courier': 'driver',
    'cs': 'cs',
    'support': 'cs',
    'accountant': 'accountant',
    'accounting': 'accountant',
  };

  static String? normalizeRole(String? role) {
    if (role == null) return null;
    final clean = role.trim().toLowerCase();
    if (clean.isEmpty || clean == 'customer') return null;
    return roleAliases[clean];
  }

  static Map<String, dynamic> _buildAdminMergedGuide() {
    final mergedActions = <String, dynamic>{};
    for (final entry in _guides.values) {
      final actions = entry['actions'];
      if (actions is Map) {
        mergedActions.addAll(Map<String, dynamic>.from(actions));
      }
    }
    return <String, dynamic>{
      'title': 'دليل الإدارة والرقابة التشغيلية',
      'actions': mergedActions,
    };
  }

  static final Map<String, Map<String, dynamic>> _guides = {
    'splitter': {
      'title': 'دليل المقسم وغرفة العمليات',
      'actions': {
        'screen_splitter': {
          'title': 'غرفة العمليات والتقسيم',
          'whatItDoes':
              'توزيع الطلبات على حسابات شي إن وكوبوناتها لتحقيق أعلى خصم.',
          'checkBeforeTap':
              'تأكد من سحب السلة الحية داخل الـ WebView وليس رابطاً خارجياً.',
          'commonMistake':
              'إدخال قطع "عناصر أخرى" ضمن حساب الحد الأدنى للكوبون.',
        },
        'btn_import_live_cart': {
          'title': 'استيراد السلة الحية',
          'whatItDoes':
              'يسحب الأسعار النهائية وعلامة قابلية الكوبون مباشرة من سلة شي إن.',
          'checkBeforeTap':
              'انتظر اكتمال تحميل السلة وتحديد القطع المطلوبة داخل شي إن.',
          'commonMistake':
              'الضغط قبل تحديث صفحة السلة عند إضافة أو حذف قطعة.',
          'alwaysConfirm': false,
        },
        'btn_scan_coupon_ocr': {
          'title': 'قراءة كوبون من لقطة شاشة',
          'whatItDoes':
              'يستخرج نسبة الخصم والحد الأدنى تلقائياً من صورة حساب شي إن.',
          'checkBeforeTap':
              'تأكد أن لقطة الشاشة تُظهر الشرط والمبلغ الأقصى بوضوح.',
          'commonMistake':
              'اعتماد الكوبون بدون مراجعة سريعة للحد الأدنى المستخرج.',
        },
      },
    },
    'dispatch_manager': {
      'title': 'دليل مدير التوجيه والشحن',
      'actions': {
        'screen_dispatch_manager': {
          'title': 'توجيه الشحنات والرحلات الرئيسية',
          'whatItDoes':
              'متابعة شحنات السعودية واليمن وتوزيع الشحنات على المفرزين والمندوبين.',
          'checkBeforeTap':
              'تأكد من تطابق رقم الشحنة الموحد وتكلفة الشحن قبل الاعتماد.',
          'commonMistake':
              'إسناد شحنة بدون تحديد المفرز المسؤول أو تسجيل تكلفة الشحن.',
        },
      },
    },
    'sorter': {
      'title': 'دليل المفرز في المستودع',
      'actions': {
        'screen_sorter_camera': {
          'title': 'شاشة فرز الشحنة المسندة',
          'whatItDoes':
              'مسح باركود القطع داخل شحنتك فقط، ويعمل بدون إنترنت.',
          'checkBeforeTap':
              'تأكد أن رقم الشحنة الظاهر يطابق الكرتون الذي تفرزه الآن.',
          'commonMistake':
              'البدء بالفرز أوفلاين قبل الضغط على تحديث وسحب شحناتك عند وجود نت.',
        },
        'btn_ocr_damaged': {
          'title': 'قراءة باركود تالف (OCR)',
          'whatItDoes':
              'يقرأ الأرقام المطبوعة تحت الباركود التالف بالكاميرا بدون نت.',
          'checkBeforeTap':
              'وجّه الكاميرا بضوء جيد نحو رمز الـ SKU المكتوب على الملصق.',
          'commonMistake':
              'اختيار قطعة متشابهة في آخر 4 أرقام بدون مطابقة المقاس واللون.',
        },
        'btn_sync_offline': {
          'title': 'مزامنة المسح الأوفلاين',
          'whatItDoes': 'يرفع كل القطع الممسوحة دفعة واحدة إلى السيرفر.',
          'checkBeforeTap':
              'تأكد من توفر إشارة إنترنت مستقرة قبل إغلاق التطبيق.',
          'commonMistake':
              'تسجيل الخروج أو مسح بيانات التطبيق قبل إتمام المزامنة.',
          'alwaysConfirm': true,
        },
      },
    },
    'collector': {
      'title': 'دليل المجمّع وتغليف الأكياس',
      'actions': {
        'screen_collector': {
          'title': 'شاشة تجميع الطلبات',
          'whatItDoes':
              'تجميع أقسام طلب العميل من عدة مفرزين في كيس واحد.',
          'checkBeforeTap':
              'راجع اسم المفرز ورقم الشحنة بجانب كل قطعة.',
          'commonMistake':
              'وضع قطعة تفصيل خاص (الشارة البرتقالية) في كيس آخر أو نسيانها.',
        },
        'btn_close_bag': {
          'title': 'إغلاق الطلب وتجهيز الكيس',
          'whatItDoes': 'يربط رقم الكيس بالطلب ويحوّله للشحن/التسليم.',
          'checkBeforeTap':
              'طابق فعلياً عدد القطع داخل الكيس مع العداد (مثلاً 10/10) وارفق الملصق.',
          'commonMistake':
              'إغلاق الكيس برقم خاطئ أو قبل التأكد من وجود كل القطع مادياً.',
          'alwaysConfirm': true,
        },
      },
    },
    'driver': {
      'title': 'دليل مندوب التوصيل والتحصيل',
      'actions': {
        'screen_driver': {
          'title': 'شاشة طلبات المندوب',
          'whatItDoes':
              'عرض الطلبات المسندة لك ومبلغ التحصيل ومكان التوصيل.',
          'checkBeforeTap':
              'تواصل مع العميل قبل التحرك لتأكيد نقطة التسليم (البقالة/الباب).',
          'commonMistake':
              'تسليم الكيس بدون استلام المبلغ أو بدون تصوير إثبات التسليم.',
        },
        'btn_deliver_proof': {
          'title': 'تصوير الإثبات وإتمام التسليم',
          'whatItDoes':
              'يلتقط صورة حية للكيس ويرفعها مضغوطة لتوثيق التسليم.',
          'checkBeforeTap':
              'صوّر الكيس مع ظهور معالم المكان (لوحة البقالة أو الباب) وملصق الطلب.',
          'commonMistake':
              'تصوير صورة مهزوزة أو قريبة جداً لا تثبت مكان التسليم.',
          'alwaysConfirm': true,
        },
      },
    },
    'cs': {
      'title': 'دليل خدمة العملاء',
      'actions': {
        'btn_guest_order': {
          'title': 'إدخال طلب عميل خارجي',
          'whatItDoes':
              'ينشئ طلباً لعميل لا يستخدم التطبيق ويولّد له رابط تتبع خاص.',
          'checkBeforeTap':
              'تأكد من كتابة رقم الواتساب بصيغة دولية صحيحة وتثبيت سعر الصرف.',
          'commonMistake':
              'إرسال رابط التتبع الداخلي بدلاً من رابط التتبع العام (?track=).',
        },
        'btn_move_local_inventory': {
          'title': 'تحويل قطعة للمخزون المحلي',
          'whatItDoes':
              'ينقل القطعة المرفوضة إلى مخزون البيع الفوري داخل اليمن.',
          'checkBeforeTap':
              'تأكد من سلامة القطعة وإدخال سعر البيع المحلي بشكل صحيح.',
          'commonMistake': 'تكرار تحويل نفس القطعة مرتين للمخزون.',
          'alwaysConfirm': true,
        },
      },
    },
    'accountant': {
      'title': 'دليل المحاسب وتسوية الكاش',
      'actions': {
        'btn_settle_cash': {
          'title': 'اعتماد تسوية نقدية المندوب',
          'whatItDoes':
              'يُغلق ذمة المندوب المالية ويقفل السجلات المالية للطلبات المسلمة.',
          'checkBeforeTap':
              'طابق المبلغ النقدي المستلم مع رقم السند وتفاصيل الطلبات المحددة.',
          'commonMistake':
              'اعتماد التسوية قبل مطابقة العجز أو عمولة المندوب.',
          'alwaysConfirm': true,
        },
      },
    },
  };
}
