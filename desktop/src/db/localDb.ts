/**
 * מסד מסמכים מקומי בזיכרון, בצורה של Firestore: נתיבים כמו users/<uid>/householdTransactions/<id>.
 * כל המצב ניתן לסריאליזציה ל-JSON (state), ושינויים מדווחים דרך onChange כדי שהמארח ישמור לקובץ.
 * outbox: רשימת נתיבים שנכתבו או נמחקו מקומית ועוד לא סונכרנו לענן (רק בחשבון מסונכרן).
 */
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type DocData = { [k: string]: Json };

import { createGroup, encodedGroupBytes, type OutboxGroup, type ReadBase, type GroupWrite } from './outbox';

export class IncrementValue {
  constructor(readonly by: number) {}
}

export interface DbState {
  docs: Record<string, DocData>;
  outbox: Record<string, 'set' | 'delete'>;
  groups?: OutboxGroup[];
  legacyOutbox?: Record<string, 'set' | 'delete'>;
}

export type Where = { field: string; op: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains'; value: unknown };
export interface QuerySpec {
  collection: string;
  wheres: Where[];
  orders: { field: string; dir: 'asc' | 'desc' }[];
  max?: number;
}
export interface DocEntry {
  path: string;
  id: string;
  data: DocData;
  pending: boolean;
}

type Listener = () => void;

export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
export const idOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof IncrementValue);
}

function resolve(existing: unknown, incoming: unknown): Json | undefined {
  if (incoming === undefined) return undefined;
  if (incoming instanceof IncrementValue) return (typeof existing === 'number' ? existing : 0) + incoming.by;
  if (isPlain(incoming)) {
    const out: DocData = {};
    for (const [k, v] of Object.entries(incoming)) {
      const r = resolve(undefined, v);
      if (r !== undefined) out[k] = r;
    }
    return out;
  }
  return incoming as Json;
}

function mergeInto(target: DocData, patch: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (isPlain(v) && isPlain(target[k])) {
      mergeInto(target[k] as DocData, v);
    } else {
      const r = resolve(target[k], v);
      if (r !== undefined) target[k] = r;
    }
  }
}

function setPath(target: DocData, dotted: string, value: unknown): void {
  const parts = dotted.split('.');
  let node = target;
  for (const p of parts.slice(0, -1)) {
    if (!isPlain(node[p])) node[p] = {};
    node = node[p] as DocData;
  }
  const last = parts[parts.length - 1]!;
  const r = resolve(node[last], value);
  if (r === undefined) delete node[last];
  else node[last] = r;
}

export function getField(data: DocData, field: string): unknown {
  let node: unknown = data;
  for (const p of field.split('.')) {
    if (!isPlain(node)) return undefined;
    node = node[p];
  }
  return node;
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

function matches(data: DocData, w: Where): boolean {
  const v = getField(data, w.field);
  switch (w.op) {
    case '==': return v === w.value;
    case '!=': return v !== w.value;
    case '<': return v !== undefined && v !== null && compare(v, w.value) < 0;
    case '<=': return v !== undefined && v !== null && compare(v, w.value) <= 0;
    case '>': return v !== undefined && v !== null && compare(v, w.value) > 0;
    case '>=': return v !== undefined && v !== null && compare(v, w.value) >= 0;
    case 'in': return Array.isArray(w.value) && w.value.includes(v);
    case 'array-contains': return Array.isArray(v) && v.includes(w.value);
  }
}

export class LocalDb {
  private frozen = false;
  freezeWrites(): () => void {
    this.assertWritable();
    this.frozen = true;
    return () => { this.frozen = false; };
  }

  private assertWritable(): void {
    if (this.frozen) throw new Error('Vault locked');
  }

  private collections = new Map<string,Set<string>>();
  private indexPath(path:string){
    const key=parentOf(path);
    let paths=this.collections.get(key);
    if(!paths){paths=new Set();this.collections.set(key,paths);}
    paths.add(path);
  }
  private docs = new Map<string, DocData>();
  private outbox = new Map<string, 'set' | 'delete'>();
  private groups: OutboxGroup[] = [];
  private groupBytes = 0;
  private legacyOutbox = new Map<string, 'set' | 'delete'>();
  private draft: { bases: Map<string, ReadBase>; writes: Map<string, GroupWrite> } | null = null;

  private listeners = new Set<Listener>();
  /** onChange נקרא אחרי כל שינוי מקומי או מרוחק, כדי לשמור לקובץ. */
  onChange: (() => void) | null = null;
  /** Vault owner wires this to encrypted persistence; a user write is not acknowledged before it. */
  onDurableWrite: (() => Promise<void>) | null = null;

  persistLocalWrite(): Promise<void> { return this.onDurableWrite?.() ?? Promise.resolve(); }
  /** false עד שהמשיכה הראשונה מהענן הסתיימה (חשבון מקוון חדש במחשב). עד אז אסור להסיק שמסמך "חסר". */
  hydrated = true;

  constructor(state?: DbState, private readonly trackOutbox = false) {
    if (state) {
      for (const [p, d] of Object.entries(state.docs)) {this.docs.set(p, d);this.indexPath(p);}
      // Old vaults contain final paths but no atomic grouping or preconditions.
      // Keep their complete local data and queue, never infer an original server state.
      this.groups = structuredClone(state.groups ?? []);
      this.groupBytes = this.groups.reduce((sum, group) => sum + encodedGroupBytes(group), 0);
      const legacy = state.legacyOutbox ?? (state.groups === undefined ? state.outbox : {});
      this.legacyOutbox = new Map(Object.entries(legacy));
      this.rebuildOutbox();
      // Any unexpected old pending path is also quarantined.
      for (const [p, op] of Object.entries(state.outbox ?? {})) {
        if (!this.outbox.has(p)) this.legacyOutbox.set(p, op);
      }
      this.rebuildOutbox();
    }
  }

  get state(): DbState {
    return {
      docs: Object.fromEntries(this.docs), outbox: Object.fromEntries(this.outbox),
      ...(this.groups.length || this.legacyOutbox.size
        ? { groups: structuredClone(this.groups), legacyOutbox: Object.fromEntries(this.legacyOutbox) } : {}),
    };
  }

  get syncing(): boolean {
    return this.trackOutbox;
  }

  // ---- קריאה ----
  get(path: string): DocEntry | null {
    const data = this.docs.get(path);
    return data ? this.entry(path, data) : null;
  }

  private entry(path: string, data: DocData): DocEntry {
    return { path, id: idOf(path), data: structuredClone(data), pending: this.outbox.has(path) };
  }

  list(spec: QuerySpec): DocEntry[] {
    let rows: DocEntry[] = [];
    for (const path of this.collections.get(spec.collection)??[]) {
      const data=this.docs.get(path)!;
      if (!spec.wheres.every((w) => matches(data, w))) continue;
      rows.push(this.entry(path, data));
    }
    // Firestore מחזיר רק מסמכים שיש להם את שדה המיון
    rows = rows.filter((r) => spec.orders.every((o) => getField(r.data, o.field) !== undefined));
    rows.sort((a, b) => {
      for (const o of spec.orders) {
        const c = compare(getField(a.data, o.field), getField(b.data, o.field));
        if (c !== 0) return o.dir === 'desc' ? -c : c;
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return spec.max === undefined ? rows : rows.slice(0, spec.max);
  }

  private recordChange(path: string, value: DocData | null): OutboxGroup | null {
    if (!this.trackOutbox) return null;
    const base = { path, known: this.hydrated, value: this.get(path)?.data ?? null };
    const write = { path, value: structuredClone(value) };
    if (this.draft) {
      if (!this.draft.bases.has(path)) this.draft.bases.set(path, base);
      this.draft.writes.set(path, write);
      return null;
    }
    const group = createGroup([base], [write]);
    this.assertQueueCapacity(group);
    return group;
  }

  private assertQueueCapacity(group: OutboxGroup): void {
    // Bound local queue growth; if full retain the existing encrypted queue and
    // reject the next mutation, rather than allow unbounded snapshots or data loss.
    if (this.groups.length >= 2000 || this.groupBytes + encodedGroupBytes(group) > 32 * 1024 * 1024)
      throw new Error('Pending sync queue full; export recovery copy before continuing');
  }

  private commitChange(group: OutboxGroup | null): void {
    if (group) {
      this.groups.push(group);
      this.groupBytes += encodedGroupBytes(group);
      for (const write of group.writes) this.outbox.set(write.path, write.value === null ? 'delete' : 'set');
    }
    this.touched();
  }

  // ---- כתיבה (מקומית) ----
  set(path: string, data: Record<string, unknown>, merge = false): void {
    this.assertWritable();
    const base: DocData = merge && this.docs.has(path) ? structuredClone(this.docs.get(path)!) : {};
    mergeInto(base, data);
    const group = this.recordChange(path, base);
    this.docs.set(path, base);this.indexPath(path);
    this.commitChange(group);
  }

  update(path: string, patch: Record<string, unknown>): void {
    this.assertWritable();
    const cur = this.docs.get(path);
    if (!cur) throw Object.assign(new Error('not-found'), { code: 'not-found' });
    const next = structuredClone(cur);
    for (const [k, v] of Object.entries(patch)) setPath(next, k, v);
    const group = this.recordChange(path, next);
    this.docs.set(path, next);
    this.commitChange(group);
  }

  delete(path: string): void {
    this.assertWritable();
    if (!this.docs.has(path)) return;
    const group = this.recordChange(path, null);
    this.docs.delete(path);this.collections.get(parentOf(path))?.delete(path);
    this.commitChange(group);
  }

  /** Atomic local batch; a real server commit receives all writes plus all read prerequisites. */
  batch(ops: (() => void)[], reads: readonly ReadBase[] = []): void {
    this.assertWritable();
    if (this.silent) throw new Error('Nested batch');
    const snapshot = this.state;
    let group: OutboxGroup | null = null;
    try {
      this.silent = true;
      if (this.trackOutbox) this.draft = { bases: new Map(reads.map(read => [read.path, structuredClone(read)])), writes: new Map() };
      for (const op of ops) op();
      if (this.draft?.writes.size) {
        group = createGroup([...this.draft.bases.values()], [...this.draft.writes.values()]);
        this.assertQueueCapacity(group);
      }
    } catch (e) {
      this.docs = new Map(Object.entries(snapshot.docs));
      this.collections.clear();for(const path of this.docs.keys())this.indexPath(path);
      throw e;
    } finally {
      this.draft = null;
      this.silent = false;
    }
    this.commitChange(group);
  }
  private silent = false;

  private rebuildOutbox(): void {
    this.outbox = new Map(this.legacyOutbox);
    for (const group of this.groups) for (const write of group.writes)
      this.outbox.set(write.path, write.value === null ? 'delete' : 'set');
  }

  get pendingGroupCount(): number { return this.groups.length; }
  hasLegacyPending(): boolean { return this.legacyOutbox.size > 0; }
  nextGroup(): OutboxGroup | undefined { return structuredClone(this.groups[0]); }

  /** Acknowledge only the immutable FIFO group that the cloud committed. */
  ackGroup(id: string): void {
    this.assertWritable();
    if (this.groups[0]?.id !== id) throw new Error('Outbox group changed');
    this.groupBytes -= encodedGroupBytes(this.groups.shift()!);
    this.rebuildOutbox();
    this.touched();
  }

  // ---- יישום שינויים מהענן (בלי לסמן כממתין) ----
  applyRemote(path: string, data: DocData | null): void {
    this.assertWritable();
    if (this.outbox.has(path)) return; // שינוי מקומי שעוד לא עלה גובר
    if (data === null) {this.docs.delete(path);this.collections.get(parentOf(path))?.delete(path);}
    else {this.docs.set(path, data);this.indexPath(path);}
    this.touched();
  }

  pendingPaths(): [string, 'set' | 'delete'][] {
    return [...this.outbox];
  }

  get pendingCount(): number {
    return this.outbox.size;
  }

  /** Snapshot direct children because reconciliation may delete them as it iterates. */
  collectionPaths(collection: string): string[] {
    return [...(this.collections.get(collection) ?? [])];
  }

  // ---- האזנה ----
  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private touched(): void {
    if (this.silent) return;
    for (const l of [...this.listeners]) l();
    this.onChange?.();
  }
}
