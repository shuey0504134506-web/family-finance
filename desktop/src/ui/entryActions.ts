import { useState } from 'react';
import { describeError } from '../../../src/services/authErrors';
import { WrongPassword, type AccountMeta } from '../core/session';
import { IS_PHONE } from './target';

export type View =
  | { name: 'list' }
  | { name: 'unlock'; account: AccountMeta }
  | { name: 'recover'; account: AccountMeta }
  | { name: 'online-login' }
  | { name: 'signup-online' }
  | { name: 'signup-offline' }
  | { name: 'remove'; account: AccountMeta }
  | { name: 'privacy' };

/** בגרסת הטלפון "מחשב" הופך ל"טלפון" */
export const ph = (t: string): string =>
  IS_PHONE
    ? t
        .replace(/המחשב הזה/g, 'הטלפון הזה')
        .replace(/מהמחשב/g, 'מהטלפון')
        .replace(/במחשב/g, 'בטלפון')
    : t;

export const fail = (e: unknown): string => (e instanceof WrongPassword ? 'הסיסמה שגויה.' : describeError(e));

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return {
    busy,
    error,
    setError,
    run: async (fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError('');
      try {
        await fn();
      } catch (e) {
        setError(fail(e));
      } finally {
        setBusy(false);
      }
    },
  };
}
