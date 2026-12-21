import { useEffect, useState } from 'react';
import { NO_CUSTOM_METHODS, subscribeCustomMethods, type CustomMethods } from '../services/paymentMethodsService';
import { BUILTIN_METHODS, choicesFor, choiceKey, choiceText, validateCustomMethod, type PaymentChoice } from '../domain/payment';
import type { TransactionType } from '../domain/types';
import { privateStorage } from '../services/devicePrivacy';
import { saveCustomMethods } from '../services/paymentMethodsService';
import { useSyncNotice } from '../features/sync/SyncNotice';

/** אמצעי התשלום האישיים של המשתמש, בזמן אמת. עד שנטענו: רשימה ריקה. */
export function useCustomMethods(uid: string): CustomMethods {
  const [methods, setMethods] = useState<CustomMethods>(NO_CUSTOM_METHODS);
  useEffect(() => subscribeCustomMethods(uid, setMethods, () => setMethods(NO_CUSTOM_METHODS)), [uid]);
  return methods;
}


const visibilityKey = (uid: string, type: TransactionType) => 'ff.hiddenMethods.' + uid + '.' + type;

export function hiddenMethods(uid: string, type: TransactionType) {
  try {
    const data: unknown = JSON.parse(privateStorage.getItem(visibilityKey(uid, type)) ?? '[]');
    return BUILTIN_METHODS[type].filter(method => Array.isArray(data) && data.includes(method));
  } catch { return []; }
}

export function usePaymentOptions(uid: string, type: TransactionType) {
  const custom = useCustomMethods(uid);
  const { reportFailure } = useSyncNotice();
  const [, refresh] = useState(0);
  const hidden = hiddenMethods(uid, type);
  const options = choicesFor(type, custom[type], undefined, hidden);
  const fail = () => reportFailure('לא הצלחנו לשמור את השינוי. יש לנסות שוב.');

  function toggle(method: PaymentChoice['method']) {
    const next = hidden.includes(method) ? hidden.filter(m => m !== method) : [...hidden, method];
    try {
      privateStorage.setItem(visibilityKey(uid, type), JSON.stringify(next));
      refresh(n => n + 1);
      return true;
    } catch { fail(); return false; }
  }

  function add(input: string, select: (choice: PaymentChoice) => void) {
    const label = input.trim();
    const restore = hidden.find(method => choiceText({ method }) === label);
    if (restore) {
      if (toggle(restore)) select({ method: restore });
      return null;
    }
    const problem = validateCustomMethod(label, custom[type], type);
    if (problem) return problem;
    saveCustomMethods(uid, { ...custom, [type]: [...custom[type], label] }).catch(fail);
    select({ method: 'other', label });
    return null;
  }

  function remove(choice: PaymentChoice) {
    if (choice.method !== 'other') return toggle(choice.method);
    saveCustomMethods(uid, { ...custom, [type]: custom[type].filter(x => x !== choice.label) }).catch(fail);
    return true;
  }
  return { options, hidden, add, remove, has: (key: string) => options.some(c => choiceKey(c) === key) };
}
