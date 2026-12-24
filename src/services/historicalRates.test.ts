import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dates = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'];
const rates = { ILS: 1, USD: 0.25, EUR: 0.24, GBP: 0.2 };
const support = () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal('navigator', { onLine: true });
  return storage;
};

describe('historical exchange-rate queue', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('coalesces duplicates and starts the next date when historical requests time out', async () => {
    support();
    const fetchRate = vi.fn<typeof fetch>().mockImplementation((_input, init) => {
      if (fetchRate.mock.calls.length > 4) {
        return Promise.resolve(new Response(JSON.stringify({ date: dates[4], rates })));
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('synthetic timeout')), { once: true });
      });
    });
    vi.stubGlobal('fetch', fetchRate);
    const fx = await import('./historicalRates');
    fx.requestRates([...dates, dates[0]]);
    fx.requestRates(dates);
    expect(fetchRate).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(5999);
    expect(fetchRate).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchRate).toHaveBeenCalledTimes(5);
    expect(String(fetchRate.mock.calls[4][0])).toContain(dates[4]);
    expect(fx.getRatesFor(dates[4])).toEqual(rates);
    expect(fx.getRatesFor(dates[0])).toBeUndefined();
    fx.requestRates(dates);
    expect(fetchRate).toHaveBeenCalledTimes(5);
  });

  it('reads a stored historical rate without requesting it again, including offline', async () => {
    const storage = support();
    storage.set('ff.fxdaily.v1', JSON.stringify({ [dates[0]]: rates }));
    const fetchRate = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchRate);
    const fx = await import('./historicalRates');
    fx.requestRates([dates[0]]);
    vi.stubGlobal('navigator', { onLine: false });
    fx.requestRates(dates);
    expect(fx.getRatesFor(dates[0])).toEqual(rates);
    expect(fx.getRatesFor(dates[1])).toBeUndefined();
    expect(fetchRate).not.toHaveBeenCalled();
  });
});
