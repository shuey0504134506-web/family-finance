import { afterEach, expect, it, vi } from 'vitest';
import { chooseDevicePrivacy, clearPrivateSession, isSharedDevice, privateStorage } from './devicePrivacy';

function memoryStorage() {
  const values = new Map<string, string>();
  return { setItem: (key: string, value: string) => values.set(key, value), getItem: (key: string) => values.get(key) ?? null, removeItem: (key: string) => values.delete(key) };
}

afterEach(() => vi.unstubAllGlobals());

it('isolates shared browsing data without deleting existing trusted-device records', () => {
  const persistent = memoryStorage();
  vi.stubGlobal('localStorage', persistent);
  vi.stubGlobal('sessionStorage', memoryStorage());
  privateStorage.setItem('synthetic-record', 'trusted');
  chooseDevicePrivacy(true);
  expect(isSharedDevice()).toBe(true);
  expect(privateStorage.getItem('synthetic-record')).toBeNull();
  privateStorage.setItem('synthetic-record', 'shared');
  expect(persistent.getItem('synthetic-record')).toBe('trusted');
  clearPrivateSession();
  expect(privateStorage.getItem('synthetic-record')).toBeNull();
  chooseDevicePrivacy(false);
  expect(privateStorage.getItem('synthetic-record')).toBe('trusted');
});
