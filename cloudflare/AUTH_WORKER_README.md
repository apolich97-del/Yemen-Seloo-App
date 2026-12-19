# Yemen Seloo Auth Worker (`auth_worker.js`)

## Deploy with Wrangler
```bash
cd cloudflare
npm install
npx wrangler deploy --config wrangler-auth.toml
```

## Required Secrets (`npx wrangler secret put <NAME> --config wrangler-auth.toml`)
- `PIN_PEPPER`: Random high-entropy server pepper used in PBKDF2-SHA256 PIN hashing.
- `FIREBASE_SERVICE_ACCOUNT` (or both `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`): Service account JSON/fields for Firestore REST API & `jose` Custom Token signing.

## Optional WhatsApp Cloud API Secrets (Auto OTP is OFF by default)
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_OTP_TEMPLATE_NAME`

Enable auto OTP only via Firestore document `app_config/phone_verification`:
```json
{
  "auto_phone_otp_enabled": false,
  "manual_verification_enabled": true
}
```
