import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase/config';
import { sessionPayload } from './sessionAi';
import { getLang } from '../i18n/lang';
import { todayIso } from '../domain/dates';
import { getCurrency } from '../domain/currency';
import type { Category, TransactionType } from '../domain/types';
import type { Proposal } from '../domain/aiActionRows';

export function requestDraftActions(
  text: string,
  available: readonly Category[],
  payments: readonly { type: TransactionType; key: string; name: string }[],
) {
  const call = httpsCallable<
    unknown,
    { drafts: (Partial<Proposal> & Pick<Proposal, 'kind'>)[]; unresolved?: string[] }
  >(getFunctions(app, 'europe-west1'), 'aiDraftActions', { timeout: 65000 });
  return call({
    ...sessionPayload(),
    text: text.trim(),
    date: todayIso(),
    currency: getCurrency(),
    categories: available.map(({ id, name, type }) => ({ id, name, type })),
    payments,
    consent: true,
  });
}
export function transcribeAction(encoded: string, mime: string) {
  const call = httpsCallable<unknown, { text: string }>(getFunctions(app, 'europe-west1'), 'aiTranscribeAction', {
    timeout: 60000,
  });
  return call({
    ...sessionPayload(),
    audio: encoded,
    mime,
    lang: getLang(),
    consent: true,
  });
}
