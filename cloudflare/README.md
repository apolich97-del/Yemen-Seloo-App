# Cloudflare R2 Proof Upload Worker (Yemen Seloo V3.1)

Stores delivery, settlement, and shipping receipt images (<=150KB WebP/JPEG) completely outside Firestore/Firebase Paid Storage.

## Deploy
1. `cd cloudflare && npm install`
2. `npx wrangler r2 bucket create yemen-seloo-proofs`
3. `npx wrangler deploy`
4. Copy the deployed `https://yemen-seloo-r2-proofs.<subdomain>.workers.dev` URL into `app_config/shein_bridge.r2WorkerUrl` inside the Operations Hub or `VITE_R2_WORKER_URL`.
