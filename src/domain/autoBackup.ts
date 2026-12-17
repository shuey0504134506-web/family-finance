/** גיבוי אוטומטי שבועי: גיבויים נפרדים, ללא דריסה. */
export const BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AutoBackupState {
  enabled: boolean;
  /** מתי הושלם הגיבוי האחרון (ms), או null אם עוד לא היה */
  lastAt: number | null;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupState = { enabled: false, lastAt: null };

export function isBackupDue(state: AutoBackupState, now: number): boolean {
  if (!state.enabled) return false;
  if (state.lastAt === null) return true;
  // שעון שהוזז אחורה: מגבים מיד במקום להמתין שנים
  if (state.lastAt > now) return true;
  return now - state.lastAt >= BACKUP_INTERVAL_MS;
}

/** Only a completed copy for the current recipient satisfies the weekly schedule. */
export function isManagedBackupDue(
  enabled: boolean,
  latest: { at: number; recipientSalt?: string } | null,
  recipientSalt: string,
  now: number,
): boolean {
  const lastAt = latest?.recipientSalt === recipientSalt ? latest.at : null;
  return isBackupDue({ enabled, lastAt }, now);
}
