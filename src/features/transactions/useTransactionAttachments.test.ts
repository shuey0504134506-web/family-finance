import { beforeEach, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as unknown[],
  pendingEffects: [] as (() => void)[],
  getAttachments: vi.fn<() => Promise<string[]>>(),
  saveAttachments: vi.fn<(_uid: string, _id: string, _images: string[]) => Promise<void>>(),
}));
const equalDeps = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((entry, index) => Object.is(entry, b[index]));

// Small lifecycle fixture. No DOM or real React scheduler is required to model a
// callback that retains the preceding render's public hook values.
vi.mock('react', () => ({
  useMemo: <T>(factory: () => T, deps: readonly unknown[]) => {
    const i = harness.cursor++;
    const old = harness.slots[i] as { deps: readonly unknown[]; value: T } | undefined;
    if (old && equalDeps(old.deps, deps)) return old.value;
    const value = factory();
    harness.slots[i] = { deps, value };
    return value;
  },
  useState: <T>(initial: () => T) => {
    const i = harness.cursor++;
    if (!(i in harness.slots)) harness.slots[i] = initial();
    return [harness.slots[i], (value: T) => { harness.slots[i] = value; }];
  },
  useRef: <T>(initial: T) => {
    const i = harness.cursor++;
    if (!(i in harness.slots)) harness.slots[i] = { current: initial };
    return harness.slots[i];
  },
  useLayoutEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => {
    const i = harness.cursor++;
    const old = harness.slots[i] as { deps: readonly unknown[]; cleanup?: () => void } | undefined;
    if (old && equalDeps(old.deps, deps)) return;
    harness.pendingEffects.push(() => {
      old?.cleanup?.();
      harness.slots[i] = { deps, cleanup: effect() };
    });
  },
}));
vi.mock('../../services/attachmentService', () => ({
  getAttachments: harness.getAttachments,
  saveAttachments: harness.saveAttachments,
}));
import { useTransactionAttachments } from './useTransactionAttachments';

const reveal = vi.fn();
const report = vi.fn();
function render(uid = 'synthetic-owner', tx = 'synthetic-entry', editing = false) {
  harness.cursor = 0;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- hooks are replaced by the lifecycle fixture above
  const value = useTransactionAttachments(uid, tx, editing, reveal, report);
  for (const effect of harness.pendingEffects.splice(0)) effect();
  return value;
}
beforeEach(() => {
  harness.slots.length = 0;
  harness.pendingEffects.length = 0;
  vi.clearAllMocks();
  harness.getAttachments.mockResolvedValue([]);
  harness.saveAttachments.mockResolvedValue(undefined);
});

it('checks pending conversion synchronously even through an earlier render', () => {
  const beforeRate = render();
  const duringRate = render();
  duringRate.setProcessing(true);
  expect(beforeRate.canSave()).toBe(false);
  beforeRate.queueSave();
  expect(harness.saveAttachments).not.toHaveBeenCalled();
  duringRate.setImages(['synthetic-new-image']);
  duringRate.setProcessing(false);
  expect(beforeRate.canSave()).toBe(true);
  beforeRate.queueSave();
  expect(harness.saveAttachments).toHaveBeenCalledExactlyOnceWith('synthetic-owner', 'synthetic-entry', ['synthetic-new-image']);
});

it('keeps a prior identity from saving images after account or transaction change', () => {
  const previous = render();
  previous.setProcessing(true);
  const current = render('another-synthetic-owner', 'another-entry');
  previous.setImages(['old']);
  previous.setProcessing(false);
  expect(previous.canSave()).toBe(false);
  previous.queueSave();
  current.setImages(['current']);
  expect(current.canSave()).toBe(true);
  current.queueSave();
  expect(harness.saveAttachments).toHaveBeenCalledExactlyOnceWith('another-synthetic-owner', 'another-entry', ['current']);
});

it('does not infer deletion from a failed attachment read', async () => {
  harness.getAttachments.mockRejectedValueOnce(Error('synthetic failure'));
  const old = render('synthetic-owner', 'existing', true);
  await Promise.resolve();
  await Promise.resolve();
  const current = render('synthetic-owner', 'existing', true);
  expect(current.failed).toBe(true);
  expect(old.canSave()).toBe(true);
  old.queueSave();
  expect(harness.saveAttachments).not.toHaveBeenCalled();
});
