import type { User } from 'firebase/auth';
import { beforeEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  events: [] as string[],
  auth: { currentUser: null as User | null },
  local: false,
  failingBatch: false,
  reauth: vi.fn(),
}));

vi.mock('../firebase/config', () => ({ auth: fixture.auth, db: {}, googleOnly: () => false,
  deleteCloudAccount: async (owner: User) => {
    fixture.events.push('server:' + owner.uid);
    if (fixture.failingBatch) throw Error('server failure');
  } }));
vi.mock('./localAccount', () => ({ isLocalAccount: () => fixture.local }));
vi.mock('./recoveryStore', () => ({}));
vi.mock('./deviceUser', () => ({ forgetDeviceUser: () => fixture.events.push('forget-device') }));
vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: () => 'synthetic-credential' },
  reauthenticateWithCredential: fixture.reauth,
  deleteUser: async (user: User) => { fixture.events.push(`auth-delete:${user.uid}`); },
}));
vi.mock('firebase/firestore', () => ({}));
import { requestEmailChange, deleteAccountAndData } from './accountService';

const user = { uid: 'synthetic-owner', email: 'owner@example.invalid' } as User;
beforeEach(() => {
  fixture.events.length = 0;
  fixture.local = false;
  fixture.failingBatch = false;
  fixture.auth.currentUser = user;
  fixture.reauth.mockReset().mockImplementation(async () => { fixture.events.push('reauth'); });
});

it('confirms identity before delegating cloud deletion to the server', async () => {
  await deleteAccountAndData(user, 'synthetic-password');
  expect(fixture.events).toEqual(['reauth', 'server:' + user.uid, 'forget-device']);
});

it('keeps the device record on server failure', async () => {
  fixture.failingBatch = true;
  await expect(deleteAccountAndData(user, 'synthetic-password')).rejects.toThrow('server failure');
  expect(fixture.events).toEqual(['reauth', 'server:' + user.uid]);
});

it('stops if the account changes during reauthentication', async () => {
  fixture.reauth.mockImplementationOnce(() => { fixture.auth.currentUser = null; });
  await expect(deleteAccountAndData(user, 'synthetic-password')).rejects.toMatchObject({code:'auth/user-mismatch'});
  expect(fixture.events).toEqual([]);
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

it('stops email change when reauthentication switches the account', async () => {
  fixture.reauth.mockImplementationOnce(() => { fixture.auth.currentUser = { ...user, uid: 'other' }; });
  await expect(requestEmailChange(user, 'secret', 'new@example.invalid')).rejects.toMatchObject({ code: 'auth/user-mismatch' });
});
