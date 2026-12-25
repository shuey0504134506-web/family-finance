import { beforeEach, expect, it, vi } from 'vitest';
import { parseBackup, type RestorePlan } from '../domain/restore';
import { BACKUP_COLLECTIONS, BACKUP_DIGEST_VERSION, digestBackupRows } from '../../functions/backup-digest.mjs';
import { debtCatalogForSpace, isDebtCatalog } from '../domain/debtCategoryCatalog';

const fixture = vi.hoisted(() => ({
  auth: { currentUser: { uid: 'synthetic-owner' } },
  stored: new Map<string, unknown>(),
  transactionReadCounts: [] as number[],
  settingsWrites: vi.fn(),
  networkError: null as Error | null,
  exportPasses: [] as Map<string, unknown>[],
  exportPass: 0,
  local: true,
  signature: vi.fn(),
}));

vi.mock('../firebase/cacheFirst', () => ({ onSnapshot: vi.fn() }));
vi.mock('../firebase/config', () => ({ auth: fixture.auth, db: {}, app: {} }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), httpsCallable: () => fixture.signature }));
vi.mock('./localAccount', () => ({ isLocalAccount: () => fixture.local }));
vi.mock('./recoveryStore', () => ({}));
vi.mock('./deviceUser', () => ({}));
vi.mock('firebase/auth', () => ({}));
vi.mock('firebase/firestore', () => {
  const read = async (p: string) => {
    if (p.endsWith('/businessTransactions') && fixture.exportPasses.length) fixture.exportPass++;
    const rows = fixture.exportPasses[fixture.exportPass - 1] ?? fixture.stored;
    return {metadata:{fromCache:false,hasPendingWrites:false},docs: [...rows.entries()]
      .filter(([ref]) => ref.startsWith(p + '/') && !ref.slice(p.length + 1).includes('/'))
      .map(([ref, data]) => ({id: ref.slice(p.length + 1), data: () => data}))};
  };
  return {
  doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
  collection: (_db: unknown, ...parts: string[]) => parts.join('/'),
  getDocs: read, getDocsFromServer: read, waitForPendingWrites: async()=>undefined,
  getDocFromServer: async () => ({data: () => undefined}),
  setDoc: fixture.settingsWrites,
  runTransaction: async (
    _db: unknown,
    fn: (tx: { get: (ref: string) => Promise<{ exists: () => boolean; data: () => unknown }>; set: (ref: string, data: unknown) => void }) => Promise<number>,
  ) => {
    if (fixture.networkError) throw fixture.networkError;
    let reads = 0;
    const pending = new Map<string, unknown>();
    const added = await fn({
      get: async ref => { reads += 1; return { exists: () => fixture.stored.has(ref), data: () => fixture.stored.get(ref) }; },
      set: (ref, data) => { pending.set(ref, data); },
    });
    fixture.transactionReadCounts.push(reads);
    for (const [ref, data] of pending) fixture.stored.set(ref, data);
    return added;
  },
};
});

import { applyRestore, exportAllData, planNewData } from './accountService';
import { setDebtHidden } from './debtCategoriesService';

const uid = 'synthetic-owner';
const household = `users/${uid}/householdTransactions`;
const attachments = `users/${uid}/attachments`;
const receipt = { transactionId: 'entry-1', marker: 'synthetic-receipt' };
const restorePlan: RestorePlan = {
  businesses: [], categories: [], debts: [], standingOrders: [], categoryMerges: [], budgets: [],
  tasks: [], shoppingItems: [], businessTransactions: [], extraSettings: [],
  householdTransactions: Array.from({ length: 26 }, (_, i) => ({
    id: `entry-${i}`, data: { amountAgorot: 1234, counterparty: 'synthetic-merchant' },
  })),
  attachments: Array.from({ length: 6 }, (_, i) => ({ id: `receipt-${i}`, data: receipt })),
  settings: { titheBps: 1000 },
  invalid: 0,
};

beforeEach(() => {
  fixture.stored.clear();
  fixture.transactionReadCounts.length = 0;
  fixture.settingsWrites.mockReset();
  fixture.networkError = null;
  fixture.exportPasses.length = 0;
  fixture.exportPass = 0;
  fixture.local = true;
  fixture.signature.mockReset();
});

it('restores only missing documents, preserves receipts, and adds nothing on retry', async () => {
  const existing = { amountAgorot: 700 };
  fixture.stored.set(`${household}/entry-0`, existing);
  await expect(applyRestore(uid, restorePlan, false)).resolves.toBe(31);
  expect(fixture.stored.get(`${household}/entry-0`)).toBe(existing);
  expect(fixture.stored.get(`${household}/entry-1`)).toEqual({ amountAgorot: 1234, counterparty: 'synthetic-merchant' });
  expect(fixture.stored.get(`${attachments}/receipt-1`)).toEqual(receipt);
  expect(fixture.transactionReadCounts).toEqual([25, 1, 5, 1]);
  expect(fixture.settingsWrites).not.toHaveBeenCalled();
  await expect(applyRestore(uid, restorePlan, false)).resolves.toBe(0);
  expect(fixture.stored.size).toBe(32);
});

it('replaces main settings only when explicitly requested', async () => {
  await applyRestore(uid, restorePlan, true);
  expect(fixture.settingsWrites).toHaveBeenCalledExactlyOnceWith(`users/${uid}/settings/main`, {
    titheBps: 1000, updatedAt: expect.any(Number),
  });
});

it.each([
  ['legacy', {hidden: ['Other'], updatedAt: 21}],
  ['scoped', {"hidden":["Other",{"space":"household","hidden":["Other","Person"],"added":["Family"]},{"space":"business.studio","hidden":["Other","Supplier"],"added":["Equipment"]},{"space":"business.shop","hidden":["Other","Personal"],"added":["Supplies"]}],"updatedAt":21}],
])('round-trips %s debt preferences through the actual export and restore entry points', async (_label, catalog) => {
  const ref = `users/${uid}/settings/debtCategories`;
  const payment = `users/${uid}/settings/paymentMethods`;
  fixture.stored.set(ref, catalog);
  fixture.stored.set(payment, {income:['Test transfer'], expense:[], updatedAt:10});
  const {backup} = await exportAllData(uid, {requireComplete:true});
  const parsed = parseBackup(JSON.stringify(backup));
  if (!parsed.ok) throw Error('expected valid backup');
  expect(parsed.plan.extraSettings.find(x=>x.id==='debtCategories')?.data).toEqual(catalog);
  expect(parsed.plan.extraSettings.map(x=>x.id).sort()).toEqual(['debtCategories','paymentMethods']);
  expect(parsed.plan.invalid).toBe(0);

  fixture.stored.clear();
  const preview = await planNewData(uid, parsed.plan);
  expect(preview.plan.extraSettings).toHaveLength(2);
  expect(fixture.stored.size).toBe(0);
  await expect(applyRestore(uid, preview.plan, false)).resolves.toBe(2);
  expect(fixture.stored.get(ref)).toEqual(catalog);

  const existing = {hidden:['Keep current preferences'], updatedAt:99};
  fixture.stored.set(ref, existing);
  const repeated = await planNewData(uid, parsed.plan);
  expect(repeated.alreadyExisting).toBe(2);
  expect(repeated.plan.extraSettings).toEqual([]);
  await expect(applyRestore(uid, parsed.plan, false)).resolves.toBe(0);
  expect(fixture.stored.get(ref)).toBe(existing);

  fixture.stored.set(ref, catalog);
  await setDebtHidden(uid, 'business.studio', 'Other', false);
  const saved = (fixture.stored.get(ref) as { hidden: unknown }).hidden;
  if (!isDebtCatalog(saved) || !isDebtCatalog(catalog.hidden)) throw Error('expected valid catalog');
  expect(debtCatalogForSpace(saved, 'business.studio')).toEqual({
    ...debtCatalogForSpace(catalog.hidden, 'business.studio'),
    hidden: debtCatalogForSpace(catalog.hidden, 'business.studio').hidden.filter((label) => label !== 'Other'),
  });
  for (const space of ['household', 'business.shop', 'business.new']) {
    expect(debtCatalogForSpace(saved, space)).toEqual(debtCatalogForSpace(catalog.hidden, space));
  }
  await setDebtHidden(uid, 'business.studio', 'Other', true);
  const rehidden = (fixture.stored.get(ref) as { hidden: unknown }).hidden;
  if (!isDebtCatalog(rehidden)) throw Error('expected valid catalog');
  expect(debtCatalogForSpace(rehidden, 'business.studio').hidden.filter((label) => label === 'Other')).toHaveLength(1);
});

it('rejects malformed scoped entries without overwriting the existing settings', async () => {
  const ref = `users/${uid}/settings/debtCategories`;
  const catalog = { hidden: ['Other', { space: 'business.studio', hidden: [], added: [9] }], updatedAt: 1 };
  fixture.stored.set(`users/${uid}/settings/paymentMethods`, { income: [], expense: [], updatedAt: 2 });
  fixture.stored.set(ref, catalog);
  const { backup } = await exportAllData(uid, { requireComplete: true });
  const parsed = parseBackup(JSON.stringify(backup));
  if (!parsed.ok) throw Error('expected valid envelope');
  expect(parsed.plan.extraSettings.map((item) => item.id)).toEqual(['paymentMethods']);
  expect(backup.data.settings).toContainEqual({ id: 'debtCategories', ...catalog });
  await expect(setDebtHidden(uid, 'household', 'Other', false)).rejects.toThrow('Invalid debt category catalog');
  expect(fixture.stored.get(ref)).toBe(catalog);
});

it('propagates an unavailable transaction instead of falling back to a stale write', async () => {
  const ref = `users/${uid}/settings/debtCategories`;
  const catalog = { hidden: ['Other'], updatedAt: 1 };
  fixture.stored.set(ref, catalog);
  fixture.networkError = Error('synthetic network unavailable');
  await expect(setDebtHidden(uid, 'household', 'Other', false)).rejects.toBe(fixture.networkError);
  expect(fixture.stored.get(ref)).toBe(catalog);
  expect(fixture.settingsWrites).not.toHaveBeenCalled();
});

it('restores the undo log on a clean device without duplicating it', async () => {
  const path = 'users/' + uid + '/categoryMerges/history';
  const before = { space: 'household', hidden: [], added: ['a', 'b'] };
  const merge = { id: 'history', kind: 'debt', space: 'household', at: 1, name: 'ab',
    items: ['a', 'b'].map(id => ({id, name:id})), before, after: {...before, added:['ab']}, debts: [] };
  fixture.stored.set(path, merge);
  const result = await exportAllData(uid, {requireComplete:true});
  fixture.stored.clear();
  const parsed = parseBackup(JSON.stringify(result.backup));
  if (!parsed.ok) throw Error('missing history');
  expect(await applyRestore(uid, parsed.plan, false)).toBe(1);
  expect(fixture.stored.get(path)).toEqual(merge);
  expect(await applyRestore(uid, parsed.plan, false)).toBe(0);
});

it('rejects a mixed export pass and retries until a move is observed consistently', async () => {
  const business = `users/${uid}/businessTransactions`;
  const moved = { amountAgorot: 10000, type: 'expense', businessId: 'synthetic-business' };
  const before = { amountAgorot: 10000, type: 'expense' };
  const mixed = new Map<string, unknown>([[`${household}/moved`, before], [`${business}/moved`, moved]]);
  const consistent = new Map<string, unknown>([[`${business}/moved`, moved]]);
  fixture.exportPasses.push(mixed, consistent, consistent);
  const result = await exportAllData(uid, {requireComplete:true});
  expect(fixture.exportPass).toBe(3);
  expect(result.backup.data.householdTransactions).toEqual([]);
  expect(result.backup.data.businessTransactions).toEqual([{id:'moved', ...moved}]);
  expect(result.transactions).toHaveLength(1);
});

it('fails rather than export success if successive complete passes never stabilize', async () => {
  for (const amountAgorot of [10000, 11000, 12000]) {
    fixture.exportPasses.push(new Map<string, unknown>([[`users/${uid}/householdTransactions/moved`, {amountAgorot}]]));
  }
  await expect(exportAllData(uid, {requireComplete:true})).rejects.toMatchObject({code:'app/backup-incomplete'});
  expect(fixture.exportPass).toBe(3);
});

it('requires a server-verified consistent snapshot for an online complete backup',async()=>{
  fixture.local=false;
  const moved={id:'moved',amountAgorot:10000,businessId:'synthetic-biz'};
  const same={id:'moved',amountAgorot:10000};
  const h=`users/${uid}/householdTransactions/moved`;
  const b=`users/${uid}/businessTransactions/moved`;
  fixture.exportPasses.push(new Map([[h,same],[b,moved]]),new Map([[b,moved]]));
  const hashes=await Promise.all(BACKUP_COLLECTIONS.map(col=>digestBackupRows(col==='businessTransactions'?[moved]:[])));
  fixture.signature.mockResolvedValue({data:{version:BACKUP_DIGEST_VERSION,hashes}});
  const result=await exportAllData(uid,{requireComplete:true});
  expect(result.transactions).toHaveLength(1);
  expect(result.backup.data.householdTransactions).toEqual([]);
  expect(result.backup.data.businessTransactions).toEqual([moved]);
  expect(fixture.signature).toHaveBeenCalledTimes(2);
});

it('does not claim success when the exact snapshot verification endpoint is unavailable',async()=>{
  fixture.local=false;
  fixture.signature.mockRejectedValue(Error('synthetic old server'));
  await expect(exportAllData(uid,{requireComplete:true})).rejects.toThrow('synthetic old server');
});
