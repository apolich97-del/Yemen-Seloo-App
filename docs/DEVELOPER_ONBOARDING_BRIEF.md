# الوثيقة التعريفية الشاملة للمطور — يمن سيلو (`v1.0.612`)

## 1. نظرة عامة على البنية الحالية
- **العميل (Mobile):** Flutter (Android — `package:yemen_seloo`)، يتصل بـ Firebase Spark (Auth + Firestore) وCloudflare Workers المجانية فقط.
- **بوابة الويب (PWA):** React + Vite + TypeScript (`web_portal/`) مع `RolePortalShell` للعاملين و`OrdersTab` للعملاء ومسار التتبع العام `/track/{token}` و`/?track={token}`.
- **الخلفية (6 Cloudflare Workers — خطة مجانية، بدون Cloud Functions):**
  1. `auth_worker.js` — مصادقة الهاتف + PIN مع `PIN_PEPPER` و`lockedUntil`.
  2. `price_match_worker.js` — مطابقة أسعار SHEIN.
  3. `fcm_worker.js` — إشعارات الدفع FCM.
  4. `r2_upload_worker.js` — رفع الملفات على Cloudflare R2 (مسارات الصور `proof|settlement|master|return|refund|guide|invoice|catalog` بحد أقصى `150 KB` بصيغة `webp/jpeg` + مسار مستقل `customer_invoices/{orderId}.pdf` بحد أقصى `1.5 MB` بصيغة `application/pdf` مع حارس أدوار صارم `admin|manager|owner|accountant|accounting|cs_manager|cs|support`).
  5. `email_worker.js` — بريد المعاملات عبر Brevo + `order_invoice_ready` + NPS مع تحقق HMAC وتفادي التكرار عبر `notification_logs`.
  6. `ops_cron_worker.js` — مهام Cron المجدولة (`0 * * * *` لتنبيهات Red Flags بحد `limit <= 50` وبدون `autoFreeze`، و`0 17 * * *` لتقرير نهاية الوردية باللغة العربية).
- **قاعدة البيانات والأمان:** `firestore.rules` صارمة بعزل الأدوار و`66` فهرساً مركّباً (`firestore.indexes.json`) و`4` overrides.

## 2. ما أُنجز فعلياً في `main` حتى `v1.0.612`
- **`4B-1 .. 4B-2b`:** عزل `order_financials` و`bikeOwnership` و`bikePlateNumber` بـ `isAdmin()` فقط، حماية `claimedByUid`، `refund_requests`، مهلة 24 ساعة للمسوّق، وتفكيك صلاحيات المشتريات (`couponer`, `splitter`, `uploader`, `divider`).
- **`4D.1a` (`v1.0.608`):** NPS بتوقيت الخادم، دمج `email_worker.js` (Brevo)، سياسة التوصيل `1,000` (الخيار أ: حق التوصيل فقط للمندوب بلا عمولة فرز)، اعتماد بوليصة مكتب الشحن المجانية، والتسوية اليومية.
- **`4D.1b` (`v1.0.609`):** الخطوط والمربعات السكنية (`delivery_zones`)، التوزيع العادل (`POST /dispatch/auto-assign`)، شاشة مراقبة خط السير (`DispatchControlScreen`)، وجدول رحلات المحافظات (`gov_dispatch_schedules`).
- **`4E + 4F` (`v1.0.610`):** عمولة الفرز المبسّطة `4 ر.س/قطعة` فقط (بدون بونص >10)، لوحة الصدارة `daily_sorting_stats`، وتنبيهات Red Flags المبكرة `admin_alerts` (تنبيه فقط — `autoFreeze: false`).
- **`4C` (`v1.0.611`):** إثراء الشحن من `buying_batches`، `sheinOrderRefs[]`، الوسم `Y.S. N`، الشحنات المشتركة `🖇`، عقل الشحنة المعيقة `isBlocking`، توحيد الـ 9 مراحل، `trackingToken` آمن عشوائياً، مسار `/track/{token}`، روابط OpenStreetMap، وتشديد قواعد الشحن.
- **`5 + 6` (`v1.0.612`):** فاتورة PDF عربية رسمية (Flutter عبر `pdf` + PWA عبر Canvas/`jsPDF`) + ISO/IEC 18004 QR + مسار R2 مستقل `customer_invoices` + إرسال بريد `order_invoice_ready` + مشاركة واتساب + أزرار «تحميل الفاتورة» في «طلباتي» وتفاصيل الطلب و`OrderJourneyScreen` + توثيق الإطلاق النهائي وUAT.

## 3. الأسماء المعتمدة والمقفلة للحقول (يُمنع تغييرها أو تكرارها)
- تأجيل التوصيل في `Order`: **`deliveryDeferred`** (تجنّب تكرار اسم `isDeferred` في Dart).
- استحواذ تذاكر الدعم: **`claimedByUid`**.
- إسناد المندوب: **`assignedDriverId`**.
- ملكية ولوحة الدراجة (Admin فقط): **`bikeOwnership`** و**`bikePlateNumber`**.
- مسار فواتير PDF للعملاء على R2: **`customer_invoices`** (منفصل تماماً عن `invoice` لصور فواتير المشتريات `<= 150 KB`).
- رابط فاتورة العميل على `orders`: **`invoicePdfUrl`**, **`invoicePdfGeneratedAt`**, **`invoicePdfGeneratedBy`**.
- رمز التتبع العام الآمن: **`publicTrackingToken`**.

## 4. الملفات المحمية (ممنوع لمسها)
- `AdminShell.tsx`, `sorting_fulfillment_tab.dart`, `admin_shell.dart`
- ملفات التوقيع و`KEYSTORE_PASSWORD`
- `pubspec.yaml`, `pubspec.lock`, `web_portal/package.json`

## 5. الممنوعات النهائية
Cloud Functions، `firebase_ai`، `gemini-2.5`، `AccessibilityService`، `PACKAGE_USAGE_STATS`، Live Chat، Voice Notes، Cloudinary، `debt_payments`، `ACCESS_BACKGROUND_LOCATION`، بونص >10، `autoFreeze: true`.
