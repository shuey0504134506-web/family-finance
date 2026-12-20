import { collection, doc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth, db } from '../firebase/config';
import type { NoticeTemplate } from '../../functions/notice-content.mjs';

export interface StructuredNoticeAttempt extends NoticeTemplate {
  uid: string;
  adminUid: string;
  operationId: string;
  file: { name: string; mime: string; data: string } | null;
}

export function makeStructuredNoticeId(): string {
  // Generates a local document ID; no Firestore write.
  return doc(collection(db, 'noticeDeliveries')).id;
}

export async function sendStructuredNotice(attempt: StructuredNoticeAttempt): Promise<void> {
  const account = auth.currentUser;
  if (!account || account.uid !== attempt.adminUid) throw Error('Account changed');
  const send = httpsCallable<StructuredNoticeAttempt, { sent: number }>(
    getFunctions(app, 'europe-west1'), 'adminSendNotice', { timeout: 30_000 },
  );
  const { data } = await send(attempt);
  if (auth.currentUser !== account) throw Error('Account changed');
  if (data?.sent !== 1) throw Error('Delivery unconfirmed');
}
