import { describe, expect, it } from 'vitest';
import { HOUSEHOLD_SPACE, businessSpace } from '../../domain/spaces';
import { menuRows } from './menuRows';

describe('shared platform menu', () => {
  it('preserves order and links in online household with AI access', () => {
    expect(menuRows(HOUSEHOLD_SPACE, { allowAi: true }).map(row => row.to)).toEqual([
      '/search', '/household/list/income', '/household/list/expense', '/household/ai',
      '/household/budget', '/household/categories', '/summary', '/household/debts', '/household/future', '/household/standing',
      '/household/import', '/tithes', '/household/tasks', '/household/shopping', '/help', '/notifications',
    ]);
  });
  it('keeps recovery offline-only and preserves summary state for a business', () => {
    const space = businessSpace('test-business');
    const local = menuRows(space, { allowRecovery: true });
    expect(local.map(row => row.to)).toContain('/recovery');
    expect(local.map(row => row.to)).not.toContain('/tithes');
    expect(local.map(row => row.to)).not.toContain(`/${space.key}/ai`);
    expect(local.find(row => row.to === '/summary')?.state).toEqual({ spaceKey: space.key });
    expect(menuRows(space).some(row => row.to === '/recovery')).toBe(false);
  });
});
