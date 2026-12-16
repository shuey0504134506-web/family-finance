import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from '../firebase/config';
import { isLocalAccount } from './localAccount';
import { isSharedDevice } from './devicePrivacy';
import { defaultsKey, readFormDefaults } from './formDefaults';

export function phoneDefaults() {
  const defaults = readFormDefaults();
  const result: Partial<Record<'expense' | 'income', string>> = {};
  for (const type of ['expense', 'income'] as const) {
    const method = defaults[defaultsKey('household', type)]?.payment?.method;
    if (method) result[type] = method === 'other' ? '' : method;
  }
  return result;
}

// Only seed an unset phone preference. Explicit edits take priority over stale devices.
let queue = Promise.resolve();
export function syncPhoneDefaults(uid: string, changed?: 'expense' | 'income') {
  if (isSharedDevice() || import.meta.env.VITE_TARGET === 'phone') return;
  const preferences = phoneDefaults();
  if (!Object.keys(preferences).length) return;
  const defaults = changed ? { [changed]: preferences[changed] ?? '' } : preferences;
  queue = queue.then(async () => {
    if (auth.currentUser?.uid !== uid || isLocalAccount(auth.currentUser)) return;
    const ticket = httpsCallable(getFunctions(app, 'europe-west1'), 'phoneTicket');
    await ticket({ status: true, defaults, seed: !changed });
  }).catch(() => { /* The device preference remains available when offline. */ });
}
