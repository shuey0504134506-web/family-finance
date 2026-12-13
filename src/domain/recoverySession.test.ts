import { expect, it } from 'vitest';
import { beginRecoverySession, clearRecoverySession, unwrapRecovery, wrapRecovery } from './recoverySession';
import { createBackupRecipient, decryptBackup, encryptBackup } from './backupEncryption';

it('opens a synced backup after fresh login only for its owner, with password fallback', async () => {
  const password = 'synthetic-recovery-42';
  const login = 'synthetic-account-login';
  const recipient = await createBackupRecipient(password);
  const data = JSON.stringify({ expense: 42, receipt: 'dummy' });
  const file = await encryptBackup(data, recipient);
  beginRecoverySession('one', login);
  const box = await wrapRecovery('one', 'id', password);
  expect(JSON.stringify(box)).not.toContain(password);
  clearRecoverySession();
  await expect(unwrapRecovery('one', 'id', box)).rejects.toThrow();
  beginRecoverySession('one', login);
  await expect(decryptBackup(file, await unwrapRecovery('one', 'id', box))).resolves.toBe(data);
  await expect(unwrapRecovery('one', 'other', box)).rejects.toThrow();
  beginRecoverySession('two', login);
  await expect(unwrapRecovery('two', 'id', box)).rejects.toThrow();
  beginRecoverySession('one', 'reset-login');
  await expect(unwrapRecovery('one', 'id', box)).rejects.toThrow();
  await expect(decryptBackup(file, password)).resolves.toBe(data);
  clearRecoverySession();
}, 20000);
