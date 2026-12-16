import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addBusiness } from './businessService';

const batch = vi.hoisted(() => ({ set: vi.fn(), commit: vi.fn(async () => {}) }));
vi.mock('../firebase/config', () => ({ db: {} }));
vi.mock('../firebase/cacheFirst', () => ({ onSnapshot: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  writeBatch: () => batch,
}));

describe('Business setup', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([true, false, undefined])('saves the initial separation choice %s with the business', async (separate) => {
    const business = addBusiness('demo', 'Studio', 1, separate);
    await business.saved;
    const write = batch.set.mock.calls.find(([path]) => path === 'users/demo/businesses/' + business.id);
    expect(write).toBeDefined();
    expect(write![1].excludeFromHousehold ?? false).toBe(separate ?? false);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});
