import { afterEach, expect, it, vi } from 'vitest';
import { actionConsentKey, notifyAiConsent, subscribeAiConsent } from './aiConsent';

afterEach(() => vi.unstubAllGlobals());

it('updates the same account for both same-tab and cross-tab changes', () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const target = vi.fn();
  const other = vi.fn();
  const key = actionConsentKey('account-one');
  const stop = subscribeAiConsent(key, target);
  const stopOther = subscribeAiConsent(actionConsentKey('account-two'), other);
  notifyAiConsent(key);
  const acrossTabs = Object.assign(new Event('storage'), { key });
  win.dispatchEvent(acrossTabs);
  expect(target).toHaveBeenCalledTimes(2);
  expect(other).not.toHaveBeenCalled();
  stop();
  win.dispatchEvent(Object.assign(new Event('storage'), { key }));
  expect(target).toHaveBeenCalledTimes(2);
  stopOther();
});
