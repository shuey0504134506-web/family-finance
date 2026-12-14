/** Per-session, per-connection opt-in. Never restored from a backup or persisted. */
export class CaspionConsent {
  private revision = 0;
  private allowed = false;
  begin(confirmed: boolean): number {
    this.revoke();
    if (confirmed !== true) throw new Error('caspion-consent-required');
    this.allowed = true;
    return this.revision;
  }
  revoke(): void {
    this.allowed = false;
    this.revision++;
  }
  current(): number { return this.revision; }
  permits(revision: number): boolean { return this.allowed && this.revision === revision; }
}
