import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSharedSnapshot } from './sharedSnapshot';

afterEach(() => vi.useRealTimers());

describe('shared snapshot lifetime', () => {
  it('fans out one upstream listener and closes exactly once after the last reader', () => {
    vi.useFakeTimers();
    const cache = createSharedSnapshot<number[]>(60);
    const stop = vi.fn();
    let update: (value: number[]) => void = () => undefined;
    const start = vi.fn((next: typeof update) => { update = next; return stop; });
    const a = vi.fn(), b = vi.fn(), c = vi.fn();
    const offA = cache.subscribe('key', start, a, vi.fn());
    const offB = cache.subscribe('key', start, b, vi.fn());
    update([1]);
    expect(a).toHaveBeenLastCalledWith([1]);
    expect(b).toHaveBeenLastCalledWith([1]);
    offA();
    update([2]);
    expect(a).toHaveBeenCalledTimes(1);
    offB();
    vi.advanceTimersByTime(59);
    const offC = cache.subscribe('key', start, c, vi.fn());
    expect(start).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledWith([2]);
    vi.advanceTimersByTime(1);
    expect(stop).not.toHaveBeenCalled();
    offC();
    offC();
    vi.advanceTimersByTime(60);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(cache.peek('key')).toBeNull();
  });

  it('handles synchronous failure, ignores late events and lets the same key restart', () => {
    vi.useFakeTimers();
    const cache = createSharedSnapshot<number>(60);
    const stopOld = vi.fn(), stopNew = vi.fn();
    const oldNext = vi.fn(), oldError = vi.fn(), newNext = vi.fn();
    let stale: (value: number) => void = () => undefined;
    const problem = new Error('synthetic upstream error');
    const offOld = cache.subscribe('key', (next, fail) => {
      stale = next;
      fail(problem);
      return stopOld;
    }, oldNext, oldError);
    expect(oldError).toHaveBeenCalledExactlyOnceWith(problem);
    expect(stopOld).toHaveBeenCalledTimes(1);
    const offNew = cache.subscribe('key', (next) => { next(7); return stopNew; }, newNext, vi.fn());
    stale(18);
    expect(oldNext).not.toHaveBeenCalled();
    expect(newNext).toHaveBeenCalledExactlyOnceWith(7);
    expect(cache.peek('key')).toBe(7);
    offOld();
    vi.advanceTimersByTime(60);
    expect(stopNew).not.toHaveBeenCalled();
    offNew();
    vi.advanceTimersByTime(60);
    expect(stopNew).toHaveBeenCalledTimes(1);
  });

  it('does not leave a dead registry entry if startup throws', () => {
    const cache = createSharedSnapshot<number>(60);
    expect(() => cache.subscribe('key', () => { throw new Error('startup'); }, vi.fn(), vi.fn())).toThrow('startup');
    expect(cache.peek('key')).toBeNull();
    const start = vi.fn(() => vi.fn());
    cache.subscribe('key', start, vi.fn(), vi.fn());
    expect(start).toHaveBeenCalledTimes(1);
  });
});
