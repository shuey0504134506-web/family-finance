import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { awaitPendingWritesDeadline } from './pendingWritesDeadline';

describe('pending write deadline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the original error from the write operation and removes the timer', async () => {
    const error = new Error('synthetic write failure');
    const timeoutError = vi.fn(() => new Error('timeout'));
    await expect(awaitPendingWritesDeadline(() => Promise.reject(error), timeoutError)).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(8000);
    expect(timeoutError).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('creates the caller-specific timeout error only at the deadline', async () => {
    const error = new Error('synthetic backup deadline');
    const timeoutError = vi.fn(() => error);
    const result = expect(awaitPendingWritesDeadline(() => new Promise<void>(() => {}), timeoutError)).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(7999);
    expect(timeoutError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(timeoutError).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
