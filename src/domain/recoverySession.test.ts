import { expect, it } from 'vitest';
import { beginRecoverySession, clearRecoverySession, rewrapRecoveryBoxes, unwrapRecovery, wrapRecovery } from './recoverySession';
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

it('rewraps same-owner backup boxes without replacing the active recovery session', async () => {
  const uid = 'synthetic-rotate-owner';
  const oldLogin = 'synthetic-old-login';
  const newLogin = 'synthetic-new-login';
  const phrase = 'גיבוי סינתטי';
  beginRecoverySession(uid, oldLogin);
  const box = await wrapRecovery(uid, 'original', phrase);
  try {
    const rows = await rewrapRecoveryBoxes(uid, oldLogin, newLogin, [
      { id: 'original', box }, { id: 'other-record', box },
    ]);
    expect(rows.map(row => row.id)).toEqual(['original', 'other-record']);
    expect(rows[0]?.box).toEqual(box);
    expect(rows[1]).toEqual({ id: 'other-record', box, replacement: null });
    const replacement = rows[0]?.replacement;
    expect(replacement).toBeTruthy();
    if (!replacement) throw Error('Expected a replacement box');
    expect(replacement.createdAt).toBe(box.createdAt);
    await expect(unwrapRecovery(uid, 'original', box)).resolves.toBe(phrase);
    await expect(unwrapRecovery(uid, 'original', replacement)).rejects.toThrow();
    beginRecoverySession(uid, newLogin);
    await expect(unwrapRecovery(uid, 'original', replacement)).resolves.toBe(phrase);
    await expect(unwrapRecovery(uid, 'original', box)).rejects.toThrow();
  } finally {
    clearRecoverySession();
  }
}, 20000);

it('does not return a decrypted recovery phrase after switching accounts', async () => {
  const uid = 'synthetic-previous-owner';
  const login = 'synthetic-login';
  beginRecoverySession(uid, login);
  const box = await wrapRecovery(uid, 'original', 'synthetic-secret');
  try {
    const result = unwrapRecovery(uid, 'original', box);
    beginRecoverySession('synthetic-next-owner', login);
    await expect(result).rejects.toThrow('Session changed');
  } finally {
    clearRecoverySession();
  }
}, 20000);
