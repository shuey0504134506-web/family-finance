export const BACKUP_DIGEST_VERSION: 1;
export const BACKUP_COLLECTIONS: readonly string[];
export function digestBackupRows(rows: readonly object[]): Promise<string>;
