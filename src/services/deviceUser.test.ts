import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chooseDevicePrivacy, clearPrivateSession } from './devicePrivacy';
import { forgetDeviceUser, readDeviceUser, saveDeviceUser } from './deviceUser';

const key = 'ff.deviceUser';
const persistent = new Map<string, string>();
const tab = new Map<string, string>();
const storageFor = (storage: Map<string, string>) => ({
  getItem: (name: string) => storage.get(name) ?? null,
  setItem: (name: string, value: string) => storage.set(name, value),
  removeItem: (name: string) => storage.delete(name),
});
const trusted = { email: 'trusted@example.invalid', firstName: 'Trusted' };
const shared = { email: 'shared@example.invalid', firstName: 'Shared' };

beforeEach(() => {
  persistent.clear();
  tab.clear();
  vi.stubGlobal('localStorage', storageFor(persistent));
  vi.stubGlobal('sessionStorage', storageFor(tab));
});

afterEach(() => {
  chooseDevicePrivacy(true);
  clearPrivateSession();
  vi.unstubAllGlobals();
});

it('recalls and forgets the login hint on a trusted browser', () => {
  saveDeviceUser(trusted);
  expect(JSON.parse(persistent.get(key)!)).toEqual(trusted);
  expect(readDeviceUser()).toEqual(trusted);
  forgetDeviceUser();
  expect(readDeviceUser()).toBeNull();
  expect(persistent.has(key)).toBe(false);
});

it('keeps the shared login hint in memory, separately from the trusted hint', () => {
  saveDeviceUser(trusted);
  chooseDevicePrivacy(true);
  expect(readDeviceUser()).toBeNull();
  saveDeviceUser(shared);
  expect(readDeviceUser()).toEqual(shared);
  expect(JSON.parse(persistent.get(key)!)).toEqual(trusted);
  clearPrivateSession();
  expect(readDeviceUser()).toBeNull();
  chooseDevicePrivacy(false);
  expect(readDeviceUser()).toEqual(trusted);
});

it.each(['null', '42', '[]', '{', '{"email":"name@example.invalid","firstName":7}'])(
  'ignores an invalid stored value: %s',
  value => {
    persistent.set(key, value);
    expect(readDeviceUser()).toBeNull();
  },
);

it('continues without a remembered user when persistent storage is blocked', () => {
  const unavailable = () => { throw new Error('synthetic storage unavailable'); };
  vi.stubGlobal('localStorage', { getItem: unavailable, setItem: unavailable, removeItem: unavailable });
  expect(() => saveDeviceUser(trusted)).not.toThrow();
  expect(readDeviceUser()).toBeNull();
  expect(() => forgetDeviceUser()).not.toThrow();
});
