import { type RestoreDoc, isObj, pick, isNonEmpty, isInt } from './restoreFields';

const TASK_KEYS = ['id', 'scope', 'title', 'done', 'remind', 'remindDate', 'createdAt', 'updatedAt'] as const;
const ITEM_KEYS = ['id', 'scope', 'name', 'bought', 'createdAt', 'updatedAt'] as const;

export function cleanTask(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, TASK_KEYS);
  if (!d) return null;
  const dateOk =
    typeof d.remindDate === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.remindDate);
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    isNonEmpty(d.title, 200) &&
    typeof d.done === 'boolean' &&
    ['none', 'every-open', 'daily', 'date'].includes(d.remind as string) &&
    (d.remind === 'date' ? dateOk : d.remindDate === '') &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}

export function cleanItem(raw: unknown): RestoreDoc | null {
  if (!isObj(raw)) return null;
  const d = pick(raw, ITEM_KEYS);
  if (!d) return null;
  const ok =
    isNonEmpty(d.id, 100) &&
    (d.scope === 'business' || d.scope === 'household') &&
    isNonEmpty(d.name, 120) &&
    typeof d.bought === 'boolean' &&
    isInt(d.createdAt) &&
    isInt(d.updatedAt);
  return ok ? { id: d.id as string, data: d } : null;
}
