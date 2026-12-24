import { sendNotice, sendNoticeToGroup } from './adminService';
import {
  makeStructuredNoticeId,
  prepareStructuredBroadcast,
  sendStructuredNotice,
  type StructuredNoticeAttempt,
} from './structuredNoticeService';
type Draft = Pick<StructuredNoticeAttempt, 'title' | 'text' | 'content' | 'file'>;

export function createNoticeDelivery(adminUid: string) {
  let pending: { key: string; attempt: StructuredNoticeAttempt } | undefined;
  return async (draft: Draft, to: string[] | 'all') => {
    const { title, text, content, file } = draft;
    if (!content.buttons.length && !content.poll) {
      return to === 'all' || to.length === 1
        ? sendNotice(to === 'all' ? to : to[0], title, text, file)
        : sendNoticeToGroup(to, title, text, file);
    }
    const key = JSON.stringify([draft, to]);
    if (pending?.key !== key) {
      const operationId = makeStructuredNoticeId();
      const base = { adminUid, operationId, title: title.trim(), text: text.trim(), content, file };
      if (to === 'all') {
        const { audienceKey, ...confirmation } = await prepareStructuredBroadcast(adminUid, operationId);
        if (!window.confirm('לשלוח ל-' + confirmation.eligible + ' מתוך ' + confirmation.requested + ' חשבונות?'))
          return;
        pending = { key, attempt: { ...base, broadcast: true, audienceKey, confirmation } };
      } else {
        pending = { key, attempt: to.length === 1 ? { ...base, uid: to[0] } : { ...base, uids: to } };
      }
    }
    const delivery = pending;
    try {
      const result = await sendStructuredNotice(delivery.attempt);
      if (pending === delivery) pending = undefined;
      return result.sent;
    } catch (error) {
      // Only a definite, server-reported audience change permits a new
      // confirmation. Keep the original operation on ambiguous failures.
      const failure = error as { code?: string; details?: { reason?: string } };
      if (pending === delivery && delivery.attempt.broadcast && failure.code === 'functions/failed-precondition' &&
          failure.details?.reason === 'broadcast-scope-changed') {
        pending = undefined;
      }
      throw error;
    }
  };
}
