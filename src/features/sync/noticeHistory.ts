import { todayIso } from '../../domain/dates';

export const NOTICE_RETENTION_MS = 60 * 86400000;
export type Kind = 'system' | 'backup' | 'standing' | 'install' | 'inbox';
export type SystemNotice = { popup?: boolean; kind: Kind; id: string; body: string; date: number };
export function recordNotice(list: SystemNotice[], body: string, date: number, kind: Kind = 'system', popup = false): SystemNotice[] {
  const recent = list.filter(n => date - n.date < NOTICE_RETENTION_MS);
  if (recent.some(n => n.kind === kind && n.body === body && (!popup || n.popup === true) && todayIso(new Date(n.date)) === todayIso(new Date(date)))) return recent;
  return [{ id: 'system-' + crypto.randomUUID(), body, date, kind, popup }, ...recent.filter(n => !popup || n.kind !== kind || n.body !== body)].slice(0, 100);
}
