import { afterEach, describe, expect, it, vi } from 'vitest';
import { withBackupLock } from './backupLock';

afterEach(() => vi.unstubAllGlobals());

describe('backup lock', () => {
  it('serializes one account without blocking a different account', async () => {
    vi.stubGlobal('navigator', {});
    let finish!: (value: string) => void;
    const job = new Promise<string>(resolve => { finish = resolve; });
    const duplicate = vi.fn(() => Promise.resolve('duplicate'));
    const first = withBackupLock('synthetic-a', () => job);

    await expect(withBackupLock('synthetic-a', duplicate)).resolves.toBeUndefined();
    await expect(withBackupLock('synthetic-b', async () => 'other')).resolves.toBe('other');
    expect(duplicate).not.toHaveBeenCalled();
    finish('first');
    await expect(first).resolves.toBe('first');
    await expect(withBackupLock('synthetic-a', async () => 'retry')).resolves.toBe('retry');
  });

  it('requires cross-tab locking for automatic jobs but allows a manual job', async () => {
    vi.stubGlobal('navigator', {});
    const job = vi.fn(() => Promise.resolve('manual'));

    await expect(withBackupLock('synthetic-a', job, true)).rejects.toThrow('Cross-tab backup lock unavailable');
    expect(job).not.toHaveBeenCalled();
    await expect(withBackupLock('synthetic-a', job)).resolves.toBe('manual');
  });

  it('skips a busy cross-tab lock and accepts the next available one', async () => {
    const request = vi.fn()
      .mockImplementationOnce((_name, _options, callback) => Promise.resolve(callback(null)))
      .mockImplementationOnce((_name, _options, callback) => Promise.resolve(callback({})));
    vi.stubGlobal('navigator', { locks: { request } });
    const job = vi.fn(() => Promise.resolve('saved'));

    await expect(withBackupLock('synthetic-a', job, true)).resolves.toBeUndefined();
    expect(job).not.toHaveBeenCalled();
    await expect(withBackupLock('synthetic-a', job, true)).resolves.toBe('saved');
    expect(request).toHaveBeenCalledWith('ff.backup.synthetic-a', { ifAvailable: true }, expect.any(Function));
    expect(job).toHaveBeenCalledTimes(1);
  });

  it('releases the in-process lock after a failed job', async () => {
    vi.stubGlobal('navigator', {});
    await expect(withBackupLock('synthetic-a', async () => { throw new Error('synthetic failure'); })).rejects.toThrow('synthetic failure');
    await expect(withBackupLock('synthetic-a', async () => 'retry')).resolves.toBe('retry');
  });
});
