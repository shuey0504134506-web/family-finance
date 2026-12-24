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
    if (separate) expect(write?.[1]).toHaveProperty('excludeFromHousehold', true);
    else expect(write?.[1]).not.toHaveProperty('excludeFromHousehold');
    const categories = batch.set.mock.calls.filter(([path]) => String(path).startsWith('users/demo/categories/'));
    expect(categories.length).toBeGreaterThan(0);
    expect(categories.every(([, category]) => category.businessId === business.id)).toBe(true);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });
});
