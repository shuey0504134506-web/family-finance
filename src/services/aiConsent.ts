import { privateStorage } from './devicePrivacy';
const eventName = 'ff-ai-consent-change';
export const actionConsentKey = (uid: string) => `ff.ai.actions.permissions.v1.${uid}`;
const reviewKey = (uid: string) => `ff.ai.consent.v4.${uid}`;

export function notifyAiConsent(key: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(eventName, { detail: key }));
}

export function subscribeAiConsent(key: string, update: () => void) {
  const sameTab = (event: Event) => {
    if ((event as CustomEvent).detail === key) update();
  };
  const otherTab = (event: StorageEvent) => {
    if (event.key === key || event.key === null) update();
  };
  window.addEventListener(eventName, sameTab);
  window.addEventListener('storage', otherTab);
  return () => {
    window.removeEventListener(eventName, sameTab);
    window.removeEventListener('storage', otherTab);
  };
}

export function readReviewConsent(uid: string): boolean {
  try { return privateStorage.getItem(reviewKey(uid)) === '1'; } catch { return false; }
}

export function writeReviewConsent(uid: string, allowed: boolean) {
  if (allowed) privateStorage.setItem(reviewKey(uid), '1');
  else privateStorage.removeItem(reviewKey(uid));
  notifyAiConsent(reviewKey(uid));
}

export function subscribeReviewConsent(uid: string, update: () => void) {
  return subscribeAiConsent(reviewKey(uid), update);
}
