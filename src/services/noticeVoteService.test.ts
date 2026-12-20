import { beforeEach, expect, it, vi } from 'vitest';
import { submitNoticeVote } from './noticeVoteService';

const fixture = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'active-demo' } },
  send: vi.fn(),
}));
vi.mock('../firebase/config', () => ({ app: {}, auth: fixture.auth }));
vi.mock('firebase/functions', () => ({
  getFunctions: (_app: unknown, region: string) => region,
  httpsCallable: (region: string, name: string, options: unknown) => {
    expect([region, name, options]).toEqual(['europe-west1', 'voteNotice', { timeout: 15_000 }]);
    return fixture.send;
  },
}));

const poll = '0123456789abcdefghij';

beforeEach(() => {
  fixture.auth.currentUser.uid = 'active-demo';
  fixture.send.mockReset();
});

it('binds the selection to the shown account and displays the choice saved by the server', async () => {
  fixture.send.mockResolvedValue({ data: { choice: 1 } });
  await expect(submitNoticeVote('active-demo', poll, 0, 2)).resolves.toBe(1);
  expect(fixture.send).toHaveBeenCalledExactlyOnceWith({ recipientUid: 'active-demo', id: poll, choice: 0 });
});

it('starts no calls after an account change or for an invalid option', async () => {
  await expect(submitNoticeVote('previous-demo', poll, 0, 2)).rejects.toThrow('Account changed');
  await expect(submitNoticeVote('active-demo', poll, 2, 2)).rejects.toThrow('Invalid survey choice');
  expect(fixture.send).not.toHaveBeenCalled();
});

it('does not return a late answer to a different account or trust an out-of-range reply', async () => {
  fixture.send.mockImplementationOnce(async () => {
    fixture.auth.currentUser.uid = 'new-demo';
    return { data: { choice: 0 } };
  });
  await expect(submitNoticeVote('active-demo', poll, 0, 2)).rejects.toThrow('Account changed');
  fixture.send.mockResolvedValue({ data: { choice: 3 } });
  await expect(submitNoticeVote('new-demo', poll, 0, 2)).rejects.toThrow('Invalid survey answer');
});
