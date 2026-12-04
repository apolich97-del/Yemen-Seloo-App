# Cloudflare Workers (Yemen Seloo V3.1 & V3.2)

Zero-cost Spark companion workers:
1. **R2 Proof Upload Worker (`r2_upload_worker.js`)** — stores <=150KB WebP/JPEG proof photos outside Firebase Paid Storage.
2. **FCM Push Worker (`fcm_worker.js`)** — sends real FCM v1 background notifications without Cloud Functions / Blaze.

## Deploy R2 Worker
1. `cd cloudflare && npm install`
2. `npx wrangler r2 bucket create yemen-seloo-proofs`
3. `npx wrangler deploy`

## Deploy FCM Push Worker
1. `cd cloudflare && npm install`
2. `npx wrangler secret put FCM_CLIENT_EMAIL --config wrangler-fcm.toml`
3. `npx wrangler secret put FCM_PRIVATE_KEY --config wrangler-fcm.toml`
4. `npx wrangler deploy --config wrangler-fcm.toml`
5. Save the Worker URLs inside `app_config/shein_bridge` (`r2WorkerUrl` and `fcmWorkerUrl`) in the Operations Hub.
