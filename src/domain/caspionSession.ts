import type { CaspionId } from './caspionProviders';
import { validBankMovement, type BankMovement } from './bankReview';
import { CaspionConsent } from './caspionConsent';

// One revocable session, independent of React, notification permissions and storage.
// Each round is atomic. Do not publish partial results or retry a failed read silently.
export class CaspionSession {
  private readonly gate = new CaspionConsent();
  private timer?: ReturnType<typeof setTimeout>;

  stop() {
    this.gate.revoke();
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  start(options: {
    confirmed: boolean;
    repeat: boolean;
    sources: readonly CaspionId[];
    read: (id: CaspionId) => Promise<BankMovement[]>;
    active: () => boolean;
    publish: (batch: BankMovement[]) => void;
    end: (failed: boolean) => void;
  }) {
    this.stop();
    const sources = [...new Set(options.sources)];
    if (!sources.length || !options.active()) throw Error('inactive-session');
    const revision = this.gate.begin(options.confirmed);
    const finish = (failed:boolean) => {
      if (!this.gate.permits(revision)) return;
      this.stop();
      options.end(failed);
    };
    const round = async () => {
      if (!this.gate.permits(revision)) return;
      if (!options.active()) return finish(false);
      try {
        const batch:BankMovement[] = [];
        for (const id of sources) {
          const rows = await options.read(id);
          if (!this.gate.permits(revision)) return;
          if (!options.active()) return finish(false);
          if (rows.some(m=>m.provider!=='demo'||m.connectionId!==id||!validBankMovement(m)))
            throw Error('unexpected-source');
          batch.push(...rows);
        }
        options.publish(batch);
        if (!this.gate.permits(revision)) return;
        if (!options.repeat) return finish(false);
        this.timer = setTimeout(()=>void round(),60_000);
      } catch { finish(true); }
    };
    void round();
  }
}
