import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { getCurrentFirebaseIdToken, getSparkFirebase } from '../features/v3/firebaseSparkClient';

export const DEFAULT_SUPPORT_WHATSAPP = '967770518757';
export const DEFAULT_FCM_WORKER_URL = 'https://yemen-seloo-fcm.yemen-seloo.workers.dev';

export type SupportRequestStatus = 'pending' | 'in_progress' | 'resolved';

export interface SupportRequestItem {
  id: string;
  customerId: string;
  name: string;
  phone: string;
  message: string;
  status: SupportRequestStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

function toMillis(raw: unknown): number {
  if (!raw) return Date.now();
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  if (typeof raw === 'object' && raw !== null && 'toMillis' in raw) {
    try {
      return (raw as { toMillis: () => number }).toMillis();
    } catch {
      return Date.now();
    }
  }
  return Date.now();
}

export function normalizeYemenPhoneDigits(rawPhone: string): string {
  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('967')) return digits;
  if (digits.startsWith('0') && digits.length >= 9) return '967' + digits.slice(1);
  if (digits.length === 9 && digits.startsWith('7')) return '967' + digits;
  return digits;
}

export function buildWhatsappUrl(rawPhone: string, message = ''): string {
  const digits = normalizeYemenPhoneDigits(rawPhone);
  if (!digits) return '';
  const cleanMsg = message.trim();
  if (!cleanMsg) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(cleanMsg)}`;
}

export function buildStaffReplyMessage(req: Pick<SupportRequestItem, 'name' | 'message'>): string {
  const who = req.name.trim() || 'عزيزنا العميل';
  return `مرحباً ${who}، نحن فريق خدمة العملاء في منصة يمن سيلو. بخصوص طلب التواصل: "${req.message}" — كيف يمكننا مساعدتك؟`;
}

export function buildGuestWhatsappMessage(params: {
  name: string;
  phone: string;
  message: string;
}): string {
  const lines = ['مرحباً خدمة عملاء يمن سيلو 👋'];
  if (params.name.trim()) lines.push(`الاسم: ${params.name.trim()}`);
  if (params.phone.trim()) lines.push(`الهاتف: ${params.phone.trim()}`);
  lines.push(`الرسالة: ${params.message.trim()}`);
  return lines.join('\n');
}

function mapDoc(id: string, data: Record<string, unknown>): SupportRequestItem {
  const stRaw = String(data.status || 'pending');
  const status: SupportRequestStatus =
    stRaw === 'in_progress' || stRaw === 'resolved' ? stRaw : 'pending';
  return {
    id,
    customerId: String(data.customerId || '').trim(),
    name: String(data.name || '').trim(),
    phone: String(data.phone || '').trim(),
    message: String(data.message || '').trim(),
    status,
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

async function notifySupportTeamViaWorker(params: {
  requestId: string;
  customerName: string;
  whatsappUrl: string;
}): Promise<void> {
  const idToken = await getCurrentFirebaseIdToken();
  if (!idToken) return;
  try {
    await fetch(`${DEFAULT_FCM_WORKER_URL}/notify-staff-role`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        roles: ['cs', 'admin'],
        title: 'طلب تواصل جديد من عميل',
        body: params.customerName
          ? `طلب تواصل جديد من ${params.customerName}`
          : 'طلب تواصل جديد بانتظار الرد عبر الواتساب',
        data: {
          type: 'support_request',
          requestId: params.requestId,
          whatsappUrl: params.whatsappUrl,
        },
      }),
    });
  } catch {
    // non-fatal
  }
}

export async function createSupportRequest(params: {
  name: string;
  phone: string;
  message: string;
}): Promise<{ id: string }> {
  const spark = getSparkFirebase();
  if (!spark?.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول أو استخدام التواصل المباشر عبر واتساب.');
  }
  const cleanName = params.name.trim();
  const cleanPhone = params.phone.trim();
  const cleanMessage = params.message.trim();
  if (!cleanName || !cleanPhone || !cleanMessage) {
    throw new Error('يرجى تعبئة الاسم ورقم الهاتف ووصف الاستفسار.');
  }

  const ref = await addDoc(collection(spark.db, 'support_requests'), {
    customerId: spark.auth.currentUser.uid,
    name: cleanName,
    phone: cleanPhone,
    message: cleanMessage,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const waUrl = buildWhatsappUrl(
    cleanPhone,
    buildStaffReplyMessage({ name: cleanName, message: cleanMessage })
  );
  await notifySupportTeamViaWorker({
    requestId: ref.id,
    customerName: cleanName,
    whatsappUrl: waUrl,
  });

  return { id: ref.id };
}

export function subscribeOpenSupportRequests(
  cb: (items: SupportRequestItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const spark = getSparkFirebase();
  if (!spark) {
    cb([]);
    return () => undefined;
  }
  const q = query(
    collection(spark.db, 'support_requests'),
    where('status', 'in', ['pending', 'in_progress']),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => mapDoc(d.id, d.data() as Record<string, unknown>)));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeResolvedSupportRequests(
  cb: (items: SupportRequestItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const spark = getSparkFirebase();
  if (!spark) {
    cb([]);
    return () => undefined;
  }
  const q = query(
    collection(spark.db, 'support_requests'),
    where('status', '==', 'resolved'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => mapDoc(d.id, d.data() as Record<string, unknown>)));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

async function ensureClaimedByMe(id: string): Promise<void> {
  const spark = getSparkFirebase();
  if (!spark || !spark.auth.currentUser) return;
  const uid = spark.auth.currentUser.uid;
  const displayName = spark.auth.currentUser.displayName || spark.auth.currentUser.email || 'موظف';
  const ref = doc(spark.db, 'support_requests', id);
  await runTransaction(spark.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('التذكرة غير موجودة');
    const data = snap.data() as Record<string, unknown>;
    const cur = String(data.claimedByUid ?? '').trim();
    if (cur === uid) return;
    if (cur) throw new Error('تم استلام التذكرة من موظف آخر');
    const prevCount = typeof data.claimCount === 'number' ? data.claimCount : 0;
    const patch: Record<string, unknown> = {
      claimedByUid: uid,
      claimedByName: displayName,
      claimedAt: serverTimestamp(),
      claimCount: prevCount + 1,
      status: 'in_progress',
      updatedAt: serverTimestamp(),
    };
    if (!data.firstClaimedAt) patch.firstClaimedAt = serverTimestamp();
    tx.update(ref, patch);
  });
}

export async function markSupportRequestInProgress(id: string): Promise<void> {
  await ensureClaimedByMe(id);
}

export async function markSupportRequestResolved(id: string): Promise<void> {
  const spark = getSparkFirebase();
  if (!spark) return;
  await ensureClaimedByMe(id);
  await updateDoc(doc(spark.db, 'support_requests', id), {
    status: 'resolved',
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteSupportRequest(id: string): Promise<void> {
  const spark = getSparkFirebase();
  if (!spark) return;
  await deleteDoc(doc(spark.db, 'support_requests', id));
}
