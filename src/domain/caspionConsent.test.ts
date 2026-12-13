import { describe, expect, it } from 'vitest';
import { CaspionConsent } from './caspionConsent';
describe('Caspion connection consent', () => {
  it('requires a fresh explicit confirmation for each connection', () => {
    const gate = new CaspionConsent();
    expect(gate.permits(gate.current())).toBe(false);
    expect(() => gate.begin(false)).toThrow('caspion-consent-required');
    const first = gate.begin(true);
    expect(gate.permits(first)).toBe(true);
    const next = gate.begin(true);
    expect(gate.permits(first)).toBe(false);
    expect(gate.permits(next)).toBe(true);
    expect(() => gate.begin(false)).toThrow();
    expect(gate.permits(next)).toBe(false);
  });
  it('invalidates in-flight work on disconnection and cannot survive a new session', () => {
    const gate = new CaspionConsent();
    const revision = gate.begin(true);
    gate.revoke();
    expect(gate.permits(revision)).toBe(false);
    expect(new CaspionConsent().permits(revision)).toBe(false);
  });
});
