import { collection, doc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth, db } from '../firebase/config';
import { MAX_ATOMIC_NOTICE_GROUP, type NoticeTemplate } from '../../functions/notice-content.mjs';

interface DeliveryData extends NoticeTemplate {
  adminUid: string;
  operationId: string;
  file: { name: string; mime: string; data: string } | null;
}

export type StructuredNoticeAttempt = DeliveryData & (
  { uid: string; uids?: never } | { uid?: never; uids: string[] }
);
export type StructuredNoticeResult = { requested: number; sent: number; skipped: number };

export function makeStructuredNoticeId(): string {
  // Generates a local document ID; no Firestore write.
  return doc(collection(db, 'noticeDeliveries')).id;
}

export async function sendStructuredNotice(attempt: StructuredNoticeAttempt): Promise<StructuredNoticeResult> {
  const account = auth.currentUser;
  if (!account || account.uid !== attempt.adminUid) throw Error('Account changed');
  const requested = attempt.uids?.length;
  if (requested !== undefined &&
      (!requested || requested > MAX_ATOMIC_NOTICE_GROUP || new Set(attempt.uids).size !== requested)) {
    throw Error('Invalid selected group');
  }
  const send = httpsCallable<StructuredNoticeAttempt, Partial<StructuredNoticeResult>>(
    getFunctions(app, 'europe-west1'), 'adminSendNotice', { timeout: 30_000 },
  );
  const { data } = await send(attempt);
  if (auth.currentUser !== account) throw Error('Account changed');
  if (requested === undefined && data?.sent === 1) return { requested: 1, sent: 1, skipped: 0 };
  if (requested !== undefined && data?.requested === requested) {
    const { sent, skipped } = data;
    if (typeof sent === 'number' && Number.isInteger(sent) && sent >= 1 && sent <= requested &&
        skipped === requested - sent) return { requested, sent, skipped };
  }
  throw Error('Delivery unconfirmed');
}
