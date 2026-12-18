import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRates } from './exchangeRates';

const now = Date.parse('2026-12-01T12:00:00Z');
const rates = { ILS: 1, USD: 0.25, EUR: 0.24, GBP: 0.2 };
const saved = { date: '2026-11-30', fetchedAt: now - 7 * 60 * 60 * 1000, rates, stale: false };

function cache(initial: string | null = null) {
  const storage = { getItem: vi.fn(() => initial), setItem: vi.fn<(key: string, value: string) => void>() };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

function useSlowRequest() {
  const request = vi.fn<typeof fetch>().mockImplementation((_url, options) =>
    new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('synthetic timeout')), { once: true });
    }));
  vi.stubGlobal('fetch', request);
  return request;
}

describe('latest exchange-rate request', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([true, false])('bounds a slow request with cache present: %s', async (hasCache) => {
    const storage = cache(hasCache ? JSON.stringify(saved) : null);
    const request = useSlowRequest();
    const result = loadRates(now);
    const signal = request.mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(5999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await expect(result).resolves.toEqual(hasCache ? { ...saved, stale: true } : null);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the fresh cache without starting a request', async () => {
    cache(JSON.stringify({ ...saved, fetchedAt: now }));
    const request = useSlowRequest();
    await expect(loadRates(now)).resolves.toMatchObject({ rates, stale: false });
    expect(request).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the successful rate, timestamp and cache format and clears the timer', async () => {
    const storage = cache();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ date: '2026-12-01', rates })),
    ));
    const expected = { date: '2026-12-01', fetchedAt: now, rates, stale: false };
    await expect(loadRates(now)).resolves.toEqual(expected);
    expect(storage.setItem).toHaveBeenCalledExactlyOnceWith('ff.rates.v1', expect.any(String));
    expect(JSON.parse(storage.setItem.mock.calls[0][1])).toEqual(expected);
    expect(vi.getTimerCount()).toBe(0);
  });
});
