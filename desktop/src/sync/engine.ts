import type { LocalDb } from '../db/localDb';

import { type SyncStatus, type Cloud, targetsFor, type Target, type Remote } from './syncTargets';
import { isNetwork, isPermanent, DROP_ON_DENIED } from './syncErrors';
export { type Target, type Remote, type Cloud, type SyncStatus, targetsFor } from './syncTargets';

export class SyncEngine {
  private unsubs: (() => void)[] = [];
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private offDb: (() => void) | null = null;
  private failed = new Set<string>();
  private stopped = true;
  private disposed = false;
  status: SyncStatus;
  private listeners = new Set<(s: SyncStatus) => void>();
  online = true;

  constructor(
    private readonly db: LocalDb,
    private readonly cloud: Cloud,
    private readonly uid: string,
    private lastSync: number | null,
    private readonly onSynced: (at: number) => void = () => undefined,
    private readonly pushDelayMs = 1200,
  ) {
    this.status = { kind: 'idle', pending: db.pendingCount, lastSync };
  }

  onStatus(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.status);
    return () => this.listeners.delete(fn);
  }
  private set(kind: SyncStatus['kind']): void {
    const pending = this.db.pendingCount;
    this.status =
      kind === 'error'
        ? { kind, pending, lastSync: this.lastSync, failed: this.failed.size }
        : ({ kind, pending, lastSync: this.lastSync } as SyncStatus);
    for (const l of [...this.listeners]) l(this.status);
  }

  start(): void {
    if (!this.stopped) return;
    this.disposed = false;
    this.stopped = false;
    this.offDb = this.db.subscribe(() => {
      this.set(this.status.kind);
      if (this.db.pendingCount > 0) this.schedulePush();
    });
    void this.syncNow().then(() => this.watch());
  }

  stop(): void {
    this.stopped = true;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.offDb?.();
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  /** נקרא כשהרשת חוזרת או נעלמת. */
  setOnline(on: boolean): void {
    this.online = on;
    if (on && !this.stopped) {
      void this.syncNow().then(() => {
        if (this.unsubs.length === 0) this.watch();
      });
    } else if (!on) this.set('offline');
  }

  private schedulePush(): void {
    if (this.timer || this.stopped || !this.online) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, this.pushDelayMs);
  }

  private watch(): void {
    if (this.stopped || !this.online || this.unsubs.length) return;
    for (const t of targetsFor(this.uid)) {
      this.unsubs.push(
        this.cloud.watch(
          t,
          (list) => this.applyList(t, list),
          (e) => {
            if (isNetwork(e)) this.set('offline');
          },
        ),
      );
    }
  }

  /** דחיפה ואז משיכה. אם כבר רץ, ירוץ שוב מיד אחרי שיסתיים. */
  syncNow(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (!this.online) {
      this.set('offline');
      return Promise.resolve();
    }
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    this.set('syncing');
    try {
      do {
        this.again = false;
        await this.push();
        for (const t of targetsFor(this.uid)) {
          if (this.disposed) return;
          try {
            const list = await this.cloud.read(t);
            if (this.disposed) return;
            this.applyList(t, list);
          } catch (e) {
            // יעד שנדחה בכללי האבטחה לא יעצור את משיכת שאר הנתונים
            if (!isNetwork(e) && isPermanent(e)) continue;
            throw e;
          }
        }
      } while (this.again && !this.stopped);
      if (this.disposed) return;
      this.lastSync = Date.now();
      this.onSynced(this.lastSync);
      this.db.hydrated = true;
      this.set(this.failed.size > 0 ? 'error' : 'idle');
    } catch (e) {
      this.set(isNetwork(e) ? 'offline' : 'error');
    }
  }

  private async push(): Promise<void> {
    for (const [path, op] of this.db.pendingPaths()) {
      if (this.disposed) return;
      // The queue may have changed while an earlier asynchronous write was in flight.
      if (this.db.pendingOperation(path) !== op) continue;
      const revision = this.db.pendingRevision(path);
      try {
        if (op === 'set') {
          const cur = this.db.get(path);
          if (cur) await this.cloud.write(path, cur.data);
          else {
            this.db.ack(path, 'set', revision);
            continue;
          }
        } else {
          await this.cloud.remove(path);
        }
        if (this.disposed) return;
        this.failed.delete(path);
        this.db.ack(path, op, revision);
      } catch (e) {
        if (this.disposed) return;
        if (isNetwork(e)) throw e;
        if (isPermanent(e) && DROP_ON_DENIED(path)) {
          this.db.ack(path, op, revision);
          continue;
        }
        this.failed.add(path);
      }
    }
  }

  private applyList(target: Target, list: Remote[]): void {
    if (this.disposed) return;
    const seen = new Set<string>();
    for (const r of list) {
      seen.add(r.path);
      this.db.applyRemote(r.path, r.data);
    }
    if (target.kind === 'doc') {
      if (!seen.has(target.path)) this.db.applyRemote(target.path, null);
      return;
    }
    for (const path of this.db.collectionPaths(target.path)) {
      if (seen.has(path)) continue;
      if (target.where && this.db.get(path)?.data[target.where.field] !== target.where.value) continue;
      this.db.applyRemote(path, null);
    }
  }
}
