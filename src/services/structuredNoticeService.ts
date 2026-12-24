import { collection, doc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth, db } from '../firebase/config';
import { MAX_NOTICE_GROUP_SELECTION, type NoticeTemplate } from '../../functions/notice-content.mjs';

interface DeliveryData extends NoticeTemplate {
  adminUid: string;
  operationId: string;
  file: { name: string; mime: string; data: string } | null;
}

export interface BroadcastPlan {
  requested: number;
  eligible: number;
  audienceKey: string;
}

export type StructuredNoticeAttempt = DeliveryData & (
  { uid: string; uids?: never; broadcast?: never; audienceKey?: never; confirmation?: never } |
  { uid?: never; uids: string[]; broadcast?: never; audienceKey?: never; confirmation?: never } |
  { uid?: never; uids?: never; broadcast: true; audienceKey: string; confirmation: Omit<BroadcastPlan, 'audienceKey'> }
);
export type StructuredNoticeResult = { requested: number; sent: number; skipped: number };

const integerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isAudienceKey = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function makeStructuredNoticeId(): string {
  // Generates a local document ID; no Firestore write.
  return doc(collection(db, 'noticeDeliveries')).id;
}

export async function prepareStructuredBroadcast(adminUid: string, operationId: string): Promise<BroadcastPlan> {
  const account = auth.currentUser;
  if (!account || account.uid !== adminUid) throw Error('Account changed');
  const prepare = httpsCallable<{ adminUid: string; operationId: string }, Partial<BroadcastPlan>>(
    getFunctions(app, 'europe-west1'), 'adminPrepareNoticeBroadcast', { timeout: 30_000 },
  );
  const { data } = await prepare({ adminUid, operationId });
  if (auth.currentUser !== account) throw Error('Account changed');
  if (!isAudienceKey(data?.audienceKey) || !integerIn(data.requested, 1, MAX_NOTICE_GROUP_SELECTION) ||
      !integerIn(data.eligible, 1, data.requested)) throw Error('Invalid broadcast audience');
  return { requested: data.requested, eligible: data.eligible, audienceKey: data.audienceKey };
}

export async function sendStructuredNotice(attempt: StructuredNoticeAttempt): Promise<StructuredNoticeResult> {
  const account = auth.currentUser;
  if (!account || account.uid !== attempt.adminUid) throw Error('Account changed');
  const { confirmation, ...payload } = attempt;
  const requested = attempt.uids?.length ?? confirmation?.requested;
  if (attempt.uids && (!integerIn(requested, 1, MAX_NOTICE_GROUP_SELECTION) ||
      new Set(attempt.uids).size !== requested)) throw Error('Invalid selected group');
  if (attempt.broadcast && (!isAudienceKey(attempt.audienceKey) ||
      !integerIn(requested, 1, MAX_NOTICE_GROUP_SELECTION) ||
      !integerIn(confirmation?.eligible, 1, requested))) throw Error('Invalid broadcast audience');

  const send = httpsCallable<typeof payload, Partial<StructuredNoticeResult>>(
    getFunctions(app, 'europe-west1'), 'adminSendNoticeV2', { timeout: 30_000 },
  );
  const { data } = await send(payload);
  if (auth.currentUser !== account) throw Error('Account changed');
  if (requested === undefined && !attempt.broadcast && data?.sent === 1) return { requested: 1, sent: 1, skipped: 0 };
  if (requested !== undefined && data?.requested === requested) {
    const { sent, skipped } = data;
    if (integerIn(sent, 1, confirmation?.eligible ?? requested) &&
        skipped === requested - sent) return { requested, sent, skipped };
  }
  throw Error('Delivery unconfirmed');
}
