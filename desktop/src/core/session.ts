import { LocalDb, type DbState } from '../db/localDb';
import type { RecoveryQuestion } from './recovery';
import {
  changeVaultPassword, createVault, DEFAULT_ITERATIONS, recoverVaultKey, sealVault, setVaultRecovery, unlockVault, type VaultFile,
} from './vault';

export interface AccountMeta {
  /** מזהה הקובץ. בחשבון מקוון זה ה-uid של Firebase, ובאופליין local-<uuid>. */
  id: string;
  uid: string;
  email: string;
  displayName: string;
  kind: 'online' | 'offline';
}

export interface Storage {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

interface Payload { meta: AccountMeta; db: DbState; lastSync: number | null; recoveryAnswers?: string[] }

const INDEX = 'accounts.json';
const vaultName = (id: string) => `vault-${id}.json`;

export class WrongPassword extends Error {}

export class Unlocked {
  private closing: Promise<void> | null = null;
  private mutations: Promise<void> = Promise.resolve();
  private revision = 0;
  private chain: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  lastSync: number | null;
  onSaveError: (failed: boolean) => void = () => undefined;
  /** התשובות לשאלות השחזור, שמורות רק בתוך הכספת המוצפנת, כדי לרענן שאלות נגזרות בכל כניסה */
  recoveryAnswers: string[] | null = null;

  constructor(
    readonly meta: AccountMeta,
    readonly db: LocalDb,
    private file: VaultFile,
    private dataKey: Uint8Array,
    private readonly storage: Storage,
    lastSync: number | null,
    private readonly debounceMs: number,
  ) {
    this.lastSync = lastSync;
    db.onChange = () => { this.revision++; this.schedule(); };
    db.onDurableWrite = () => this.flushLatest();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush().catch(() => undefined); }, this.debounceMs);
  }

  private async persistSnapshot(): Promise<void> {
    const payload: Payload = {
      meta: this.meta,
      db: this.db.state,
      lastSync: this.lastSync,
      ...(this.recoveryAnswers ? { recoveryAnswers: this.recoveryAnswers } : {}),
    };
    this.file = await sealVault(this.file, this.dataKey, JSON.stringify(payload));
    await this.storage.write(vaultName(this.meta.id), JSON.stringify(this.file));
    this.onSaveError(false);
  }

  /** כותב את כל המצב לקובץ (מוצפן, בכתיבה אטומית). */
  flush(): Promise<void> {
    return this.closing ?? this.enqueueWrite();
  }

  private enqueueWrite(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    // Capture state when this queued write starts, not when it is enqueued.
    this.chain = this.chain
      .catch(() => undefined)
      .then(() => this.persistSnapshot())
      .catch((error) => { this.onSaveError(true); throw error; });
    return this.chain;
  }

  async flushLatest(): Promise<void> {
    // A local edit or sync acknowledgement may arrive while encryption or
    // disk I/O is in flight; persist again before confirming window close.
    let revision: number;
    do { revision = this.revision; await this.flush(); } while (revision !== this.revision);
  }

  private mutate(task: () => Promise<void>): Promise<void> {
    if (this.closing) return Promise.reject(new Error('Vault locked'));
    this.mutations = this.mutations.catch(() => undefined).then(task);
    return this.mutations;
  }

  changePassword(newPassword: string): Promise<void> {
    return this.mutate(async () => {
      await this.enqueueWrite();
      this.file = await changeVaultPassword(this.file, this.dataKey, newPassword);
      await this.enqueueWrite();
    });
  }

  setRecovery(questions: readonly RecoveryQuestion[], answers: readonly string[]): Promise<void> {
    return this.mutate(async () => {
      // Finish any queued data encryption before replacing the recovery wrapper;
      // otherwise an older flush may overwrite the newly generated wrapper.
      await this.enqueueWrite();
      this.file = await setVaultRecovery(this.file, this.dataKey, questions, answers);
      this.recoveryAnswers = [...answers];
      await this.enqueueWrite();
    });
  }

  get recoveryQuestions(): RecoveryQuestion[] | null {
    return this.file.recovery?.questions ?? null;
  }

  /** Explicit offline recovery copy; never returns decrypted ledger or outbox content. */
  async exportEncryptedVault(): Promise<string> {
    if (this.closing) throw Error('Vault locked');
    await this.flushLatest();
    if (this.closing) throw Error('Vault locked');
    const raw = await this.storage.read(vaultName(this.meta.id));
    if (!raw || this.closing) throw Error('Vault unavailable');
    return raw;
  }

  /** האם הסיסמה נכונה (לאימות מחדש לפני פעולות רגישות). */
  async verifyPassword(password: string): Promise<boolean> {
    try { await unlockVault(this.file, password); return true; } catch { return false; }
  }

  async updateMeta(patch: Partial<Pick<AccountMeta, 'email' | 'displayName'>>): Promise<void> {
    return this.mutate(async () => {
      Object.assign(this.meta, patch);
      await this.enqueueWrite();
    });
  }

  async lock(): Promise<void> {
    if (this.closing) return this.closing;
    const resume = this.db.freezeWrites();
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.closing = this.mutations.then(async () => {
      await this.enqueueWrite();
      this.db.onChange = null;
      this.db.onDurableWrite = null;
      this.dataKey.fill(0);
    }).catch(error => {
      this.closing = null;
      this.mutations = Promise.resolve();
      resume();
      throw error;
    });
    return this.closing;
  }
}

export class Session {
  private readonly creating = new Set<string>();

  constructor(private readonly storage: Storage, private readonly opts: { iterations?: number; debounceMs?: number } = {}) {}

  async list(): Promise<AccountMeta[]> {
    const raw = await this.storage.read(INDEX);
    return raw ? (JSON.parse(raw) as AccountMeta[]) : [];
  }

  async hasVault(id: string): Promise<boolean> {
    return (await this.storage.read(vaultName(id))) !== null;
  }

  async updateIndex(meta: AccountMeta): Promise<void> {
    await this.addToIndex(meta);
  }

  private async addToIndex(meta: AccountMeta): Promise<void> {
    const rest = (await this.list()).filter((m) => m.id !== meta.id);
    await this.storage.write(INDEX, JSON.stringify([...rest, meta]));
  }

  private open(meta: AccountMeta, state: DbState | undefined, file: VaultFile, dataKey: Uint8Array, lastSync: number | null, answers?: string[]): Unlocked {
    const db = new LocalDb(state, meta.kind === 'online');
    const u = new Unlocked(meta, db, file, dataKey, this.storage, lastSync, this.opts.debounceMs ?? 400);
    u.recoveryAnswers = answers ?? null;
    return u;
  }

  /** חשבון מנותק: לא מסונכרן לעולם. מאשרים אותו מקומית כדי שמסך האישור לא יחסום. */
  async createOffline(input: { email: string; displayName: string }, password: string): Promise<Unlocked> {
    const id = `local-${crypto.randomUUID()}`;
    const meta: AccountMeta = { id, uid: id, email: input.email, displayName: input.displayName, kind: 'offline' };
    const state: DbState = { docs: { [`approvals/${id}`]: { status: 'approved', createdAt: Date.now() } }, outbox: {} };
    return this.create(meta, state, password);
  }

  /** נקרא אחרי כניסה מוצלחת מול הענן בפעם הראשונה במחשב הזה. */
  createOnline(info: { uid: string; email: string; displayName: string }, password: string): Promise<Unlocked> {
    return this.create({ id: info.uid, uid: info.uid, email: info.email, displayName: info.displayName, kind: 'online' }, { docs: {}, outbox: {} }, password);
  }

  private async create(meta: AccountMeta, state: DbState, password: string): Promise<Unlocked> {
    const exists = () => Object.assign(new Error('Local vault already exists'), { code: 'app/local-password-required' });
    if (this.creating.has(meta.id)) throw exists();
    this.creating.add(meta.id);
    try {
      // The index is not proof that a vault is absent. A crash between writing
      // the encrypted vault and its index must not let a subsequent login overwrite it.
      if (await this.hasVault(meta.id)) throw exists();
      const payload: Payload = { meta, db: state, lastSync: null };
      const { file, dataKey } = await createVault(password, JSON.stringify(payload), this.opts.iterations ?? DEFAULT_ITERATIONS);
      try {
        if (await this.hasVault(meta.id)) throw exists();
        await this.storage.write(vaultName(meta.id), JSON.stringify(file));
        await this.addToIndex(meta);
        return this.open(meta, state, file, dataKey, null);
      } catch (error) {
        dataKey.fill(0);
        throw error;
      }
    } finally {
      this.creating.delete(meta.id);
    }
  }

  private async load(id: string): Promise<VaultFile> {
    const raw = await this.storage.read(vaultName(id));
    if (!raw) throw new Error('vault-missing');
    return JSON.parse(raw) as VaultFile;
  }

  async unlock(id: string, password: string): Promise<Unlocked> {
    const file = await this.load(id);
    let r;
    try { r = await unlockVault(file, password); } catch { throw new WrongPassword(); }
    const p = this.readPayload(id, r.plaintext, r.dataKey);
    return this.open(p.meta, p.db, file, r.dataKey, p.lastSync, p.recoveryAnswers);
  }

  private readPayload(id: string, plaintext: string, dataKey: Uint8Array): Payload {
    try {
      const p = JSON.parse(plaintext) as Payload;
      if (p.meta?.id !== id || p.meta.uid !== id) throw new Error('Vault account mismatch');
      return p;
    } catch (error) {
      dataKey.fill(0);
      throw error;
    }
  }

  async recoveryQuestions(id: string): Promise<RecoveryQuestion[] | null> {
    return (await this.load(id)).recovery?.questions ?? null;
  }

  /** שחזור: שלוש תשובות נכונות פותחות את החשבון וקובעות סיסמה חדשה. */
  async recover(id: string, answers: readonly string[], newPassword: string): Promise<Unlocked> {
    const file = await this.load(id);
    let r;
    try { r = await recoverVaultKey(file, answers); } catch { throw new WrongPassword(); }
    const p = this.readPayload(id, r.plaintext, r.dataKey);
    const reset = await changeVaultPassword(file, r.dataKey, newPassword);
    await this.storage.write(vaultName(id), JSON.stringify(reset));
    return this.open(p.meta, p.db, reset, r.dataKey, p.lastSync, p.recoveryAnswers);
  }

  /** מחיקת חשבון מקומי מהמחשב הזה (הקובץ והרשומה באינדקס). */
  async remove(id: string): Promise<void> {
    await this.storage.remove(vaultName(id));
    await this.storage.write(INDEX, JSON.stringify((await this.list()).filter((m) => m.id !== id)));
  }
}
