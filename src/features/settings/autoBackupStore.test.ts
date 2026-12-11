import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readAutoBackup, writeAutoBackup } from './autoBackupStore';
import type { BackupRecipient } from '../../domain/backupEncryption';
const recipient = { publicKey: { kty: 'RSA', n: 'demo' }, privateKey: { salt: 'demo' } } as BackupRecipient;
describe('active automatic backup configuration', () => {
  let storage: Map<string, string>;
  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) });
    vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('defaults to disabled for missing, broken, or legacy configuration', () => {
    for (const contents of [null, '{{', '{"enabled":true,"lastAt":5}', '{"enabled":"yes"}']) {
      if (contents !== null) storage.set('ff.autoBackup.v2.demo', contents);
      expect(readAutoBackup('demo')).toEqual({ enabled: false, lastAt: null });
    }
  });
  it('stores and clears an encrypted recipient only for the selected account', () => {
    writeAutoBackup('demo', recipient);
    expect(readAutoBackup('demo')).toEqual({ enabled: true, lastAt: null, recipient });
    expect(readAutoBackup('other').enabled).toBe(false);
    writeAutoBackup('demo', null);
    expect(readAutoBackup('demo').enabled).toBe(false);
  });
});
