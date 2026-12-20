import { beforeEach, expect, it, vi } from 'vitest';
import { loadAdminPollResults } from './adminPollResultsService';

const backend = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'admin-demo' } },
  request: vi.fn(),
}));
vi.mock('../firebase/config', () => ({ app: {}, auth: backend.auth }));
vi.mock('firebase/functions', () => ({
  getFunctions: (_app: unknown, region: string) => region,
  httpsCallable: (region: string, name: string, options: unknown) => {
    expect([region, name, options]).toEqual(['europe-west1', 'adminNoticePolls', { timeout: 15_000 }]);
    return backend.request;
  },
}));

beforeEach(() => {
  backend.auth.currentUser.uid = 'admin-demo';
  backend.request.mockReset();
});

it('asks only for the aggregate results bound to the current admin and can return an empty list', async () => {
  backend.request.mockResolvedValue({ data: [] });
  await expect(loadAdminPollResults('admin-demo')).resolves.toEqual([]);
  expect(backend.request).toHaveBeenCalledExactlyOnceWith({ adminUid: 'admin-demo' });
});

it('does not start stale requests or return an old account’s response after switching', async () => {
  await expect(loadAdminPollResults('old-admin')).rejects.toThrow('Account changed');
  expect(backend.request).not.toHaveBeenCalled();
  backend.request.mockImplementationOnce(async () => {
    backend.auth.currentUser.uid = 'next-demo';
    return { data: [] };
  });
  await expect(loadAdminPollResults('admin-demo')).rejects.toThrow('Account changed');
});
