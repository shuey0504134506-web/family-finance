import { describe, expect, it } from 'vitest';
import { createBackupRecipient, decryptBackup, encryptBackup, isEncryptedBackup } from './backupEncryption';

const password = 'synthetic-recovery-password';
const data = JSON.stringify({ format: 'family-finance-backup', data: { attachments: [{ image: 'data:image/png;base64,AA==' }], merchant: 'חנות בדיקה' } });

describe('encrypted backups', () => {
  it('round trips images and Hebrew without exposing contents, and rejects wrong passwords and corruption', async () => {
    const file = await encryptBackup(data, password);
    expect(isEncryptedBackup(data)).toBe(false);
    expect(isEncryptedBackup(file)).toBe(true);
    expect(file).not.toContain('חנות בדיקה');
    expect(file).not.toContain(password);
    await expect(decryptBackup(file, password)).resolves.toBe(data);
    await expect(decryptBackup(file, 'different-password')).rejects.toThrow();
    const broken = JSON.parse(file);
    broken.data = (broken.data[0] === 'A' ? 'B' : 'A') + broken.data.slice(1);
    await expect(decryptBackup(JSON.stringify(broken), password)).rejects.toThrow();
  });

  it('creates unattended backups using only public encryption material and restores from the file and password alone', async () => {
    const recipient = JSON.parse(JSON.stringify(await createBackupRecipient(password)));
    expect(JSON.stringify(recipient)).not.toContain(password);
    const file = await encryptBackup(data, recipient);
    await expect(decryptBackup(file, password)).resolves.toBe(data);
    await expect(decryptBackup(file, 'different-password')).rejects.toThrow();
  }, 12000);
});
