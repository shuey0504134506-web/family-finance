import { privateStorage } from '../../services/devicePrivacy';
import { actionConsentKey, notifyAiConsent, subscribeAiConsent } from '../../services/aiConsent';

export type AiActionPermissions = { text: boolean; recording: boolean; dictation: boolean };


export function readAiActionPermissions(uid: string): AiActionPermissions | null {
  try {
    const stored = privateStorage.getItem(actionConsentKey(uid));
    if (!stored) return null;
    const value = JSON.parse(stored);
    return { text: value?.text === true, recording: value?.recording === true, dictation: value?.dictation === true };
  } catch {
    return null;
  }
}

export function saveAiActionPermissions(uid: string, value: AiActionPermissions): void {
  privateStorage.setItem(actionConsentKey(uid), JSON.stringify(value));
  notifyAiConsent(actionConsentKey(uid));
}

export function subscribeAiActionPermissions(uid: string, update: () => void) {
  return subscribeAiConsent(actionConsentKey(uid), update);
}
