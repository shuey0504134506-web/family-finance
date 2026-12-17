import type { User } from 'firebase/auth';
import { beforeEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  events: [] as string[],
  auth: { currentUser: null as User | null },
  entries: new Map<string, string[]>(),
  local: false,
  failingBatch: false,
  reauth: vi.fn(),
}));

vi.mock('../firebase/config', () => ({ auth: fixture.auth, db: {}, googleOnly: () => false }));
vi.mock('./localAccount', () => ({ isLocalAccount: () => fixture.local }));
vi.mock('./recoveryStore', () => ({}));
vi.mock('./deviceUser', () => ({ forgetDeviceUser: () => fixture.events.push('forget-device') }));
vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: () => 'synthetic-credential' },
  reauthenticateWithCredential: fixture.reauth,
  deleteUser: async (user: User) => { fixture.events.push(`auth-delete:${user.uid}`); },
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDocsFromServer: async (path: string) => {
    fixture.events.push(`read:${path}`);
    return { docs: (fixture.entries.get(path) ?? []).map(ref => ({ ref })) };
  },
  deleteDoc: async (path: string) => { fixture.events.push(`delete:${path}`); },
  writeBatch: () => {
    const refs: string[] = [];
    return {
      delete: (ref: string) => refs.push(ref),
      commit: async () => {
        fixture.events.push(`batch:${refs.length}`);
        if (fixture.failingBatch) throw new Error('synthetic batch failure');
      },
    };
  },
}));

import { deleteAccountAndData } from './accountService';

const user = { uid: 'synthetic-owner', email: 'owner@example.invalid' } as User;
const profile = `users/${user.uid}`;
const entries = `${profile}/householdTransactions`;

beforeEach(() => {
  fixture.events.length = 0;
  fixture.entries.clear();
  fixture.local = false;
  fixture.failingBatch = false;
  fixture.auth.currentUser = user;
  fixture.reauth.mockReset().mockImplementation(async () => { fixture.events.push('reauth'); });
});

it('confirms identity and finishes cloud batches before removing profile and login', async () => {
  fixture.entries.set(entries, Array.from({ length: 401 }, (_, i) => `${entries}/entry-${i}`));

  await deleteAccountAndData(user, 'synthetic-password');

  expect(fixture.events.filter(event => !event.startsWith('read:'))).toEqual([
    'reauth', 'batch:400', 'batch:1', `delete:${profile}`, `auth-delete:${user.uid}`, 'forget-device',
  ]);
  expect(fixture.events[0]).toBe('reauth');
  expect(fixture.events).toContain(`read:${entries}`);
});

it('stops before profile and login removal if a cloud batch fails', async () => {
  fixture.entries.set(entries, [`${entries}/entry-1`]);
  fixture.failingBatch = true;

  await expect(deleteAccountAndData(user, 'synthetic-password')).rejects.toThrow('synthetic batch failure');

  expect(fixture.events.at(-1)).toBe('batch:1');
  expect(fixture.events).not.toContain(`delete:${profile}`);
  expect(fixture.events).not.toContain(`auth-delete:${user.uid}`);
  expect(fixture.events).not.toContain('forget-device');
});

it('uses only the local account facade after reauthentication on a local account', async () => {
  fixture.local = true;

  await deleteAccountAndData(user, 'synthetic-password');

  expect(fixture.events).toEqual(['reauth', `auth-delete:${user.uid}`, 'forget-device']);
});

it('does not query stored records when reauthentication fails', async () => {
  fixture.reauth.mockRejectedValueOnce(new Error('synthetic bad credentials'));

  await expect(deleteAccountAndData(user, 'synthetic-password')).rejects.toThrow('synthetic bad credentials');

  expect(fixture.events).toEqual([]);
});
