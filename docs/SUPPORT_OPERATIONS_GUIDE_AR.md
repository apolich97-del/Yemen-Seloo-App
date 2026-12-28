# دليل الدعم الفني والتشغيل الميداني — يمن سيلو

## 1. الأدوار والصلاحيات
- **المدير العام (`admin` / `super_admin`):** صلاحية كاملة، الاطلاع على `order_financials`، إدارة `app_config` و`driver_fees_settings`، ومتابعة `admin_alerts`.
- **مدير خدمة العملاء (`cs_manager`):** الإشراف على تذاكر CS، تحرير التذاكر المحجوزة (`claimedByUid`)، إصدار الإنذارات، واستلام تقرير نهاية الوردية.
- **موظف خدمة العملاء (`cs`):** معالجة التذاكر، الحذف الناعم، تعديل الأصناف، ومتابعة الشكاوى.
- **المحاسب (`accountant`):** مراجعة إيصالات التحويل، اعتماد الاسترداد البنكي، وتسوية `cash_settlements`.
- **المشتريات (`purchaser` / `couponer` / `splitter` / `uploader`):** إدارة الكوبونات، تقسيم الدفعات (`buying_batches`)، ورفع الفواتير.
- **الفرز (`sorter`):** فرز القطع، مسح SKU، ومتابعة لوحة الصدارة (`4 ر.س/قطعة`).
- **المندوب (`driver` / `courier`):** توصيل الطلبات، تسجيل التأجيل، وتحصيل المبالغ النقدية.

## 2. معالجة الشكاوى والحالات الشائعة
- **إيصال مرفوض:** يراجع العميل سبب الرفض في الإشعارات، ثم يرفع صورة إيصال واضحة عبر التطبيق ليُعاد فحصها من المحاسب.
- **تصحيح حساب بنكي مرفوض (استرداد):** يتواصل CS مع العميل لتأكيد الاسم الرباعي ورقم الحساب/المحفظة الصحيح، ثم يُعاد تقديم طلب الاسترداد.
- **تأجيل بعد خروج المندوب:** يسجّل المندوب `isDeferred = true`؛ وإذا استُهلكت محاولة التوصيل المجاني يُفعّل `lostFreeDelivery` وفق سياسة `driver_fees_settings`.
- **انقطاع R2 أو Brevo مؤقتاً:**
  - عند تعذر R2: يُحتفظ بالطلب في قائمة الانتظار ويُعاد الرفع لاحقاً دون فقدان البيانات.
  - عند تعذر Brevo: يسجّل `email_worker.js` الخطأ دون كتابة سجل في `notification_logs` ليُعاد الإرسال لاحقاً بأمان.

## 3. قائمة تحقق المالك قبل الإطلاق (Pre-Launch Checklist)
1. **Cloudflare R2:** التأكد من تفعيل الـ Bucket وصلاحيات `PUT /{proof|settlement|master|return|refund|guide|invoice|catalog}/{id}`.
2. **Firestore Indexes:** نشر الفهارس المركّبة لـ `orders (status + deliveredAt)` و`admin_alerts (type + createdAt)`.
3. **أسرار Workers (`wrangler secret put`):**
   - `PIN_PEPPER` (لـ `auth_worker.js`)
   - `BREVO_API_KEY` و`NPS_HMAC_SECRET` و`INTERNAL_WORKER_SECRET` (لـ `email_worker.js`)
   - `INTERNAL_WORKER_SECRET` (لـ `ops_cron_worker.js`)
4. **حدود Spark:** التأكد من عدم وجود `onSnapshot` مفتوح في شاشات التقارير وأن جميع استعلامات Cron مقيّدة بـ `limit <= 50`.
