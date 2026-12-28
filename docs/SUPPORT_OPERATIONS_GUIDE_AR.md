# دليل الدعم الفني والتشغيل الميداني — يمن سيلو (`v1.0.612`)

## 1. الأدوار والصلاحيات
- **المدير (`admin`):** صلاحية كاملة شاملة `order_financials`, `bikeOwnership`, `bikePlateNumber`, الإعدادات المالية، وقفل الحظر.
- **مدير خدمة العملاء (`cs_manager`):** الإشراف على تذاكر الدعم، إعادة إسناد `claimedByUid`، إصدار إنذارات الموظفين، وإدارة الدليل المصوّر (`guide`).
- **مدير التوزيع (`dispatch_manager`):** إدارة الخطوط (`delivery_zones`)، التوزيع العادل (`assignedDriverId`)، رحلات المحافظات (`gov_dispatch_schedules`)، ومراقبة خط السير (`DispatchControlScreen`).
- **موظف خدمة العملاء (`cs` / `support`):** معالجة التذاكر، مقترحات التصحيح، إصدار ومشاركة الفاتورة الرسمية PDF (`customer_invoices`)، ومتابعة الشكاوى.
- **المحاسب (`accountant`):** مراجعة إيصالات التحويل، اعتماد الاسترداد البنكي، تسوية `cash_settlements`، وإصدار فواتير العملاء PDF.
- **المشتريات (`purchaser` / `couponer` / `splitter` / `divider` / `uploader`):** عزل `couponer` عن `orders`، تقسيم الدفعات (`buying_batches`)، ورفع صور فواتير المشتريات (`invoice <= 150 KB`).
- **الفرز (`sorter`):** فرز القطع، مسح SKU، ومتابعة لوحة الصدارة (`4 ر.س/قطعة` فقط بدون بونص >10).
- **المندوب (`driver` / `courier`):** توصيل الطلبات (حق التوصيل فقط باليمني — الخيار أ)، تسجيل التأجيل (`deliveryDeferred`)، رفع بوليصة مكتب الشحن، وتحصيل المبالغ النقدية.
- **المسوّق (`marketer`):** إدارة الكتالوج (`catalog`) ومحفظة المسوّق المحمية بمهلة 24 ساعة.

## 2. تشغيل ومراقبة Cloudflare Workers الستة (خطة مجانية)
1. `auth_worker.js` (`wrangler-auth.toml`): المصادقة بالهاتف + PIN (سر: `PIN_PEPPER`).
2. `price_match_worker.js` (`wrangler-price-match.toml`): مطابقة أسعار SHEIN.
3. `fcm_worker.js` (`wrangler-fcm.toml`): إشعارات الدفع FCM.
4. `r2_upload_worker.js` (`wrangler.toml`): رفع الملفات على R2 Bucket `yemen-seloo-proofs`:
   - مجلدات الصور (`proof|settlement|master|return|refund|guide|invoice|catalog`): `image/webp` أو `image/jpeg` حتى `150 KB`.
   - مجلد فواتير العملاء (`customer_invoices/{orderId}.pdf`): `application/pdf` حتى `1.5 MB` محمي بأدوار `admin/manager/owner/accountant/cs_manager/cs/support`.
5. `email_worker.js` (`wrangler-email.toml`): إرسال بريد المعاملات وفاتورة `order_invoice_ready` وتقييم NPS عبر Brevo (يعمل بوضع صامت آمن `brevo_not_configured` حتى تُضاف `BREVO_API_KEY` و`NPS_HMAC_SECRET`).
6. `ops_cron_worker.js` (`wrangler-ops-cron.toml`): Cron كل ساعة (`0 * * * *`) لفحص Red Flags (`autoFreeze: false`) وتقرير نهاية الوردية اليومي (`0 17 * * *` UTC) باستخدام `FIREBASE_SERVICE_ACCOUNT`.

## 3. معالجة الشكاوى والحالات الشائعة
- **إيصال مرفوض:** يراجع العميل سبب الرفض في الإشعارات، ثم يرفع صورة إيصال واضحة ليُعاد فحصها من المحاسب.
- **تصحيح حساب بنكي مرفوض (استرداد):** يتواصل CS مع العميل لتأكيد البيانات الصحيحة ثم يُعاد تقديم طلب الاسترداد.
- **تأجيل بعد خروج المندوب:** يُسجّل التأجيل (`deliveryDeferred` في التطبيق / `isDeferred` في قواعد Firestore)؛ وإذا استُهلكت محاولة التوصيل المجاني يُفعّل `lostFreeDelivery` وفق سياسة `driver_fees_settings`.
- **تعذّر تحميل فاتورة PDF من R2:** يعود التطبيق وبوابة الويب تلقائياً لتوليد الفاتورة العربية الرسمية محلياً مع QR فوري دون تعطيل العميل.
- **انقطاع Brevo مؤقتاً:** يسجّل `email_worker.js` الخطأ دون كتابة سجل في `notification_logs` ليُعاد الإرسال لاحقاً بأمان.

## 4. قائمة تحقق المالك النهائية قبل الإطلاق (External Actions)
1. **إنشاء Cloudflare R2 Bucket:** إنشاء الـ Bucket باسم **`yemen-seloo-proofs`** من لوحة Cloudflare لتفعيل `Deploy Free Cloudflare R2 Upload Worker` (يتجاوز خطأ `[code: 10085]`).
2. **إضافة الأسرار الخارجية في GitHub/Cloudflare Secrets:**
   - `BREVO_API_KEY` (لتفعيل إرسال بريد الفواتير وNPS في `email_worker.js`).
   - `NPS_HMAC_SECRET` (لتوقيع روابط تقييم NPS).
3. **مراجعة فهارس Firestore:** فتح Firebase Console → Firestore → Indexes والتأكد من أن جميع الفهارس المركّبة الـ **66** بحالة `Enabled`.
4. **حدود Spark:** التأكد من عدم وجود `onSnapshot` مفتوح في شاشات التقارير وبقاء استعلامات Cron مقيّدة بـ `limit <= 50`.
