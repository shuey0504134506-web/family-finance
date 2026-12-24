import { privateStorage } from '../../services/devicePrivacy';

export function nextMonth(now: number) {
  const date = new Date(now);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  date.setDate(Math.min(day, end.getDate()));
  return date.getTime();
}

const key = (uid: string) => 'ff.remindLater.' + uid;
const fallback = new Map<string, Record<string, number>>();
function deadlines(uid: string): Record<string, number> {
  if (fallback.has(uid)) return fallback.get(uid)!;
  try {
    const values = JSON.parse(privateStorage.getItem(key(uid)) ?? '{}');
    return Object.fromEntries(Object.entries(values).filter(([, v]) => Number.isFinite(v))) as Record<string, number>;
  } catch { return {}; }
}

export function snoozed(uid: string, id: string, now = Date.now()) {
  return deadlines(uid)[id] > now;
}

function setReminders(values: Record<string, number>, ids: readonly string[], now: number): void {
  for (const id in values) if (values[id] <= now) delete values[id];
  if (!ids.length) return;
  const until = nextMonth(now);
  for (const id of ids) values[id] = until;
}

function storeDeadlines(uid: string, values: Record<string, number>): void {
  try {
    privateStorage.setItem(key(uid), JSON.stringify(values));
    fallback.delete(uid);
  } catch {
    fallback.set(uid, values);
  }
}

export function snooze(uid: string, ids: string[], now = Date.now()) {
  const values = deadlines(uid);
  setReminders(values, ids, now);
  storeDeadlines(uid, values);
}
