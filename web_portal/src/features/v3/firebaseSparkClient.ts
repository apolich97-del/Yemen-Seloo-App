import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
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
  appId: string;
}

const RUNTIME_CFG_KEY = 'ys_v3_firebase_web_config';

export function loadFirebaseWebConfig(): FirebaseWebRuntimeConfig | null {
  const envApiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID || 'yemen-seloo-app').trim();
  const envAuthDomain = (
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`
  ).trim();
  const envAppId = (import.meta.env.VITE_FIREBASE_APP_ID || '').trim();

  if (envApiKey && envAppId) {
    return {
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      storageBucket: `${envProjectId}.firebasestorage.app`,
      messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
      appId: envAppId,
    };
  }

  try {
    const raw = window.localStorage.getItem(RUNTIME_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseWebRuntimeConfig>;
    if (parsed.apiKey && parsed.projectId && parsed.appId) {
      return {
        apiKey: parsed.apiKey.trim(),
        authDomain: (parsed.authDomain || `${parsed.projectId}.firebaseapp.com`).trim(),
        projectId: parsed.projectId.trim(),
        storageBucket: parsed.storageBucket || `${parsed.projectId}.firebasestorage.app`,
        messagingSenderId: parsed.messagingSenderId || '',
        appId: parsed.appId.trim(),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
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

export function getSparkFirebase(): {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
} | null {
  const cfg = loadFirebaseWebConfig();
  if (!cfg) return null;

  try {
    if (!cachedApp) {
      cachedApp = getApps().length > 0 ? getApp() : initializeApp(cfg);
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
    return { app: cachedApp, db: cachedDb, auth: cachedAuth };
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
