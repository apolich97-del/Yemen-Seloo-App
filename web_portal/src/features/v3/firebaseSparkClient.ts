import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

export interface FirebaseWebRuntimeConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export interface SparkFirebaseContext {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
}

const RUNTIME_CFG_KEY = 'ys_v3_firebase_web_config';

/**
 * Official public Firebase Web SDK config for yemen-seloo-app
 * (matches https://yemen-seloo-app.web.app/__/firebase/init.json).
 * These are public client identifiers — security is enforced by Firestore Rules & Auth.
 */
export const DEFAULT_FIREBASE_WEB_CONFIG: FirebaseWebRuntimeConfig = {
  apiKey: 'AIzaSyDtvsruEbC1GDJOfn5GnNI7UiVEf_KjtUI',
  authDomain: 'yemen-seloo-app.firebaseapp.com',
  projectId: 'yemen-seloo-app',
  storageBucket: 'yemen-seloo-app.firebasestorage.app',
  messagingSenderId: '580529134357',
  appId: '',
};

let hostedInitConfig: FirebaseWebRuntimeConfig | null = null;
let hostedInitPromise: Promise<FirebaseWebRuntimeConfig> | null = null;

function normalizeConfig(raw: Partial<FirebaseWebRuntimeConfig>): FirebaseWebRuntimeConfig | null {
  const apiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
  const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  if (!apiKey || !projectId) return null;
  const authDomain = (
    typeof raw.authDomain === 'string' && raw.authDomain.trim()
      ? raw.authDomain
      : `${projectId}.firebaseapp.com`
  ).trim();
  const storageBucket = (
    typeof raw.storageBucket === 'string' && raw.storageBucket.trim()
      ? raw.storageBucket
      : `${projectId}.firebasestorage.app`
  ).trim();
  const messagingSenderId =
    typeof raw.messagingSenderId === 'string' ? raw.messagingSenderId.trim() : '';
  const appId = typeof raw.appId === 'string' ? raw.appId.trim() : '';
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    ...(appId ? { appId } : {}),
  };
}

/**
 * Attempts to read Firebase Hosting's live /__/firebase/init.json (short timeout),
 * falling back cleanly to DEFAULT_FIREBASE_WEB_CONFIG on any error or non-hosting origin.
 */
export async function bootstrapFirebaseWebConfig(): Promise<FirebaseWebRuntimeConfig> {
  if (hostedInitPromise) return hostedInitPromise;
  hostedInitPromise = (async () => {
    try {
      if (typeof window === 'undefined' || typeof fetch !== 'function') {
        return loadFirebaseWebConfig();
      }
      const host = window.location.hostname || '';
      const isFirebaseHost =
        host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
      if (!isFirebaseHost) {
        return loadFirebaseWebConfig();
      }
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), 1500) : null;
      try {
        const res = await fetch('/__/firebase/init.json', {
          cache: 'no-store',
          signal: controller?.signal,
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.toLowerCase().includes('json')) {
          const data = (await res.json()) as Partial<FirebaseWebRuntimeConfig>;
          const normalized = normalizeConfig(data);
          if (normalized) {
            hostedInitConfig = normalized;
            return normalized;
          }
        }
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
    } catch {
      // Ignore fetch/abort errors and fall back to built-in official config
    }
    return loadFirebaseWebConfig();
  })();
  return hostedInitPromise;
}

export function loadFirebaseWebConfig(): FirebaseWebRuntimeConfig {
  const envApiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'yemen-seloo-app').trim();
  const envAuthDomain = (
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`
  ).trim();
  const envAppId = (import.meta.env.VITE_FIREBASE_APP_ID || '').trim();
  const envSenderId = (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim();

  // 1) Build-time env injection (highest priority)
  if (envApiKey && envProjectId) {
    const normalized = normalizeConfig({
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      storageBucket: `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envSenderId,
      appId: envAppId,
    });
    if (normalized) return normalized;
  }

  // 2) Manual localStorage override (if an admin explicitly saved one in V3 Ops)
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(RUNTIME_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FirebaseWebRuntimeConfig>;
        const normalized = normalizeConfig(parsed);
        if (normalized) return normalized;
      }
    }
  } catch {
    // ignore storage errors
  }

  // 3) Live /__/firebase/init.json fetched from Firebase Hosting
  if (hostedInitConfig) return hostedInitConfig;

  // 4) Built-in official public client config for yemen-seloo-app
  return DEFAULT_FIREBASE_WEB_CONFIG;
}

export function saveFirebaseWebConfig(cfg: FirebaseWebRuntimeConfig): void {
  try {
    window.localStorage.setItem(RUNTIME_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;
let cachedCtx: SparkFirebaseContext | null = null;

export function getSparkFirebase(): SparkFirebaseContext | null {
  if (cachedCtx) return cachedCtx;
  const cfg = loadFirebaseWebConfig();
  if (!cfg || !cfg.apiKey || !cfg.projectId) return null;

  try {
    const options: FirebaseOptions = {
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      ...(cfg.storageBucket ? { storageBucket: cfg.storageBucket } : {}),
      ...(cfg.messagingSenderId ? { messagingSenderId: cfg.messagingSenderId } : {}),
      ...(cfg.appId ? { appId: cfg.appId } : {}),
    };
    if (!cachedApp) {
      cachedApp = getApps().length > 0 ? getApp() : initializeApp(options);
    }
    if (!cachedDb) {
      try {
        cachedDb = initializeFirestore(cachedApp, {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        });
      } catch {
        cachedDb = getFirestore(cachedApp);
      }
    }
    if (!cachedAuth) {
      cachedAuth = getAuth(cachedApp);
    }
    cachedCtx = { app: cachedApp, db: cachedDb, auth: cachedAuth };
    return cachedCtx;
  } catch {
    return null;
  }
}

export async function signInSparkStaff(email: string, password: string): Promise<User> {
  const ctx = getSparkFirebase();
  if (!ctx) {
    throw new Error('لم يتم ضبط إعدادات Firebase Web SDK بعد');
  }
  const cred = await signInWithEmailAndPassword(ctx.auth, email.trim(), password);
  return cred.user;
}

export async function signOutSparkStaff(): Promise<void> {
  const ctx = getSparkFirebase();
  if (!ctx) return;
  await signOut(ctx.auth);
}

export function subscribeSparkAuth(cb: (user: User | null) => void): () => void {
  const ctx = getSparkFirebase();
  if (!ctx) {
    cb(null);
    return () => undefined;
  }
  return onAuthStateChanged(ctx.auth, cb);
}

export async function getCurrentFirebaseIdToken(): Promise<string | null> {
  const ctx = getSparkFirebase();
  if (!ctx || !ctx.auth.currentUser) return null;
  return ctx.auth.currentUser.getIdToken();
}
