import { describe, expect, it } from 'vitest';
import { BACKUP_INTERVAL_MS, isBackupDue, isManagedBackupDue } from './autoBackup';

describe('isBackupDue', () => {
  const now = 1_000_000_000_000;
  it('כבוי: אף פעם לא', () => {
    expect(isBackupDue({ enabled: false, lastAt: null }, now)).toBe(false);
  });
  it('מופעל ועוד לא גובה: מגבים', () => {
    expect(isBackupDue({ enabled: true, lastAt: null }, now)).toBe(true);
  });
  it('פחות משבוע: לא; שבוע ויותר: כן', () => {
    expect(isBackupDue({ enabled: true, lastAt: now - BACKUP_INTERVAL_MS + 1 }, now)).toBe(false);
    expect(isBackupDue({ enabled: true, lastAt: now - BACKUP_INTERVAL_MS }, now)).toBe(true);
  });
  it('תאריך גיבוי בעתיד (שעון שהוזז): מגבים', () => {
    expect(isBackupDue({ enabled: true, lastAt: now + 5 }, now)).toBe(true);
  });
});

describe('isManagedBackupDue', () => {
  const now = 1_000_000_000_000;
  const current = { at: now - 1, recipientSalt: 'synthetic-current' };

  it('keeps the weekly deadline for a recent copy with the current recipient', () => {
    expect(isManagedBackupDue(true, current, 'synthetic-current', now)).toBe(false);
    expect(isManagedBackupDue(true, { ...current, at: now - BACKUP_INTERVAL_MS }, 'synthetic-current', now)).toBe(true);
  });

  it('does not let a recent copy for the previous recipient postpone replacement', () => {
    expect(isManagedBackupDue(true, current, 'synthetic-new', now)).toBe(true);
  });

  it('treats a legacy copy with an unknown recipient like a missing copy', () => {
    expect(isManagedBackupDue(true, { at: now - 1 }, 'synthetic-current', now)).toBe(true);
    expect(isManagedBackupDue(true, null, 'synthetic-current', now)).toBe(true);
  });

  it('never schedules while disabled, even when a replacement would be due', () => {
    expect(isManagedBackupDue(false, current, 'synthetic-new', now)).toBe(false);
  });
});
