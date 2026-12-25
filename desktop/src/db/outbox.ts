import type { DocData, Json } from './localDb';

export interface ReadBase { path: string; known: boolean; value: DocData | null }
export interface GroupWrite { path: string; value: DocData | null }
export interface OutboxGroup {
  id: string;
  reads: ReadBase[];
  writes: GroupWrite[];
}

export function stableJson(v: Json): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableJson(v[k]!)).join(',') + '}';
}

export const encodedGroupBytes = (group: OutboxGroup): number => new TextEncoder().encode(JSON.stringify(group)).length;

export function assertGroup(group: OutboxGroup): void {
  if (!/^[0-9a-f-]{36}$/.test(group.id) || group.writes.length < 1 || group.writes.length > 400 ||
      group.reads.length > 800 || new Set(group.reads.map(r => r.path)).size !== group.reads.length ||
      new Set(group.writes.map(w => w.path)).size !== group.writes.length ||
      group.writes.some(w => !group.reads.some(r => r.path === w.path))) throw Error('Invalid outbox group');
  // Conservative payload bound: includes both preconditions and writes.
  if (encodedGroupBytes(group) > 4 * 1024 * 1024) throw Error('Outbox group too large');
}

export function createGroup(reads: ReadBase[], writes: GroupWrite[]): OutboxGroup {
  const group = { id: crypto.randomUUID(), reads: structuredClone(reads), writes: structuredClone(writes) };
  assertGroup(group);
  return group;
}

export function syncConflict(reason: string): Error {
  return Object.assign(new Error(reason), {code:'app/sync-conflict'});
}

export function verifyGroupBases(group: OutboxGroup, current: ReadonlyMap<string, DocData | null>): void {
  for (const read of group.reads) {
    if (!read.known || !current.has(read.path) || stableJson(current.get(read.path)!) !== stableJson(read.value))
      throw syncConflict('Remote prerequisite changed or unknown');
  }
}

export async function groupDigest(group: OutboxGroup): Promise<string> {
  assertGroup(group);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableJson(group as unknown as Json)));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
