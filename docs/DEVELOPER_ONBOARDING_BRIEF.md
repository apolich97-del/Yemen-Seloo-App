# الوثيقة التعريفية الشاملة للمطور — يمن سيلو (`v1.0.608`)

## 1. نظرة عامة على البنية الحالية
- **التطبيق المحمول:** Flutter (Dart) مع GetX وFirebase (Spark Plan).
- **بوابة الويب:** React + TypeScript + Vite (`web_portal/`).
- **الخدمات الخلفية:** Cloudflare Workers (`cloudflare/`):
  - `auth_worker.js` + `auth_core.mjs`: مصادقة Phone + PIN (`PIN_PEPPER`) وتوليد Custom Tokens.
  - `r2_upload_worker.js`: رفع الملفات إلى Cloudflare R2 عبر `PUT /{proof|settlement|master|return|refund|guide|invoice|catalog}/{id}`.
  - `fcm_worker.js` + `fcm_core.mjs`: إرسال إشعارات FCM عبر Google OAuth2.
  - `email_worker.js` + `email_core.mjs`: إرسال البريد عبر Brevo REST API + 6 قوالب عربية RTL + NPS HMAC.
  - `ops_cron_worker.js` + `ops_cron_core.mjs`: Cron ساعةً لـ Red Flags (`4F`) ويومياً `17:00 UTC` لتقرير نهاية الوردية (`4E`).

## 2. ما أُنجز فعلياً في `main` والدفعات المتوازية
- **HOTFIX + 4B-1.1 / 4B-1.2:** تشديد `firestore.rules`، `isActiveUser`، وعزل الصلاحيات.
- **4B-1a / 4B-1b / 4B-1c:** لوحة `cs_manager`، حماية `claimedByUid` على التذاكر، الإنذارات الإدارية، الدليل المصوّر (`guide`)، والحذف الناعم (`isDeleted`).
- **4B-2a / 4B-2b:** عزل `order_financials` للمدير فقط، مزامنة `accounting_expenses`، `bikeOwnership`، بوابات المشتريات والمسوّق مع قفل عمولة `24h` ومسارات R2 (`invoice`, `catalog`).
- **4D.1a / 4D.1b:** تقييمات NPS، التأجيل الذكي (`deliveryDeferred` / `isDeferred` / `lostFreeDelivery`)، وحق المندوب (`driver_fees_settings`).
- **4E / 4F / 4C / 5 (على الفروع الجانبية):** لوحة الصدارة والتحفيز (`4 ر.س/قطعة`)، تنبيهات Red Flags (تنبيه فقط)، إثراء التتبع (`Y.S. N`, `🖇`, `isBlocking`)، ومحرك الفاتورة PDF مع QR.

## 3. الملفات المحمية (يُمنع تعديلها في المهام المتوازية)
- `AdminShell.tsx`, `sorting_fulfillment_tab.dart`, `admin_shell.dart`
- `pubspec.yaml`, `pubspec.lock`, `web_portal/package.json`
- ملفات التوقيع ومفاتيح الإنتاج.

## 4. الممنوعات النهائية
- `Cloud Functions`, `firebase_ai`, `gemini-2.5`, `AccessibilityService`, `PACKAGE_USAGE_STATS`
- `Live Chat`, `Voice Notes`, `Cloudinary`, `debt_payments`
- **بونص الطلبات (>10):** ملغى رسمياً — العمولة المبسّطة هي `4 ر.س` لكل قطعة فقط.
- **التجميد التلقائي في `4F`:** ممنوع — تنبيه إداري فقط (`autoFreeze: false`).
