import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  isSharedDevice: vi.fn<() => boolean>(),
  clearPrivateSession: vi.fn(),
  clearRecoverySession: vi.fn(),
  waitForPendingWrites: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
}));

vi.mock('../firebase/config', () => ({ auth: {}, db: {} }));
vi.mock('../domain/recoverySession', () => ({ clearRecoverySession: mock.clearRecoverySession }));
vi.mock('./devicePrivacy', () => ({
  isSharedDevice: mock.isSharedDevice,
  clearPrivateSession: mock.clearPrivateSession,
}));
vi.mock('firebase/auth', () => ({ signOut: mock.signOut }));
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: mock.waitForPendingWrites }));
vi.mock('./profileService', () => ({}));

import { logout } from './authService';

describe('logout at the shared-device boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { confirm: vi.fn(() => false), location: {reload: vi.fn()} });
    vi.resetAllMocks();
    mock.isSharedDevice.mockReturnValue(true);
    mock.signOut.mockResolvedValue(undefined);
    mock.waitForPendingWrites.mockResolvedValue(undefined);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('reloads only after explicitly accepting loss of unsynced changes', async () => {
    mock.waitForPendingWrites.mockRejectedValueOnce(Error('offline'));
    vi.mocked(window.confirm).mockReturnValueOnce(true);
    await logout();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(mock.signOut).toHaveBeenCalledOnce();
    expect(window.location.reload).toHaveBeenCalledOnce();
  });

  it('skips the pending-write check on a trusted device', async () => {
    mock.isSharedDevice.mockReturnValue(false);
    await logout();
    expect(mock.waitForPendingWrites).not.toHaveBeenCalled();
    expect(mock.signOut).toHaveBeenCalledOnce();
  });

  it('waits for writes, then signs out before clearing private data', async () => {
    const phases: string[] = [];
    let completeWrites!: () => void;
    let completeSignOut!: () => void;
    mock.waitForPendingWrites.mockImplementation(() => new Promise(resolve => { completeWrites = resolve; }));
    mock.clearRecoverySession.mockImplementation(() => { phases.push('recovery'); });
    mock.signOut.mockImplementation(() => new Promise(resolve => { completeSignOut = resolve; phases.push('sign-out'); }));
    mock.clearPrivateSession.mockImplementation(() => { phases.push('private'); });
    const attempt = logout();
    await vi.advanceTimersByTimeAsync(7999);
    expect(phases).toEqual([]);
    completeWrites();
    await vi.advanceTimersByTimeAsync(0);
    expect(phases).toEqual(['recovery', 'sign-out']);
    expect(vi.getTimerCount()).toBe(0);
    completeSignOut();
    await attempt;
    expect(phases).toEqual(['recovery', 'sign-out', 'private']);
  });

  it('currently stops before cleanup when the shared-device deadline elapses', async () => {
    let completeWrites!: () => void;
    mock.waitForPendingWrites.mockImplementation(() => new Promise(resolve => { completeWrites = resolve; }));
    const result = expect(logout()).rejects.toMatchObject({ code: 'app/backup-incomplete' });
    await vi.advanceTimersByTimeAsync(8000);
    await result;
    completeWrites();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.signOut).not.toHaveBeenCalled();
    expect(mock.clearRecoverySession).not.toHaveBeenCalled();
    expect(mock.clearPrivateSession).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up only after an explicit retry finishes following a write timeout', async () => {
    let finishTimedOutWrite!: () => void;
    let finishRetryWrite!: () => void;
    mock.waitForPendingWrites
      .mockImplementationOnce(() => new Promise(resolve => { finishTimedOutWrite = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishRetryWrite = resolve; }));

    const timedOut = expect(logout()).rejects.toMatchObject({ code: 'app/backup-incomplete' });
    await vi.advanceTimersByTimeAsync(8000);
    await timedOut;

    const retry = logout();
    finishTimedOutWrite();
    await vi.advanceTimersByTimeAsync(0);
    expect(mock.signOut).not.toHaveBeenCalled();
    expect(mock.clearPrivateSession).not.toHaveBeenCalled();

    finishRetryWrite();
    await retry;
    expect(mock.waitForPendingWrites).toHaveBeenCalledTimes(2);
    expect(mock.clearRecoverySession).toHaveBeenCalledOnce();
    expect(mock.signOut).toHaveBeenCalledOnce();
    expect(mock.clearPrivateSession).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves the write failure, clears the timer, and does not sign out', async () => {
    const failure = new Error('synthetic pending write failure');
    mock.waitForPendingWrites.mockRejectedValue(failure);
    await expect(logout()).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
    expect(mock.signOut).not.toHaveBeenCalled();
    expect(mock.clearRecoverySession).not.toHaveBeenCalled();
    expect(mock.clearPrivateSession).not.toHaveBeenCalled();
  });

  it('does not clear private data if authentication sign-out itself fails', async () => {
    const failure = new Error('synthetic sign-out failure');
    mock.signOut.mockRejectedValue(failure);
    await expect(logout()).rejects.toBe(failure);
    expect(mock.clearRecoverySession).toHaveBeenCalledOnce();
    expect(mock.clearPrivateSession).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
