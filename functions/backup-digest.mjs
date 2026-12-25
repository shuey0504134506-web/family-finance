// Shared canonical format for verifying a client's backup against a server
// read-only transaction. New fields/collections require a protocol change.
export const BACKUP_DIGEST_VERSION = 1;
export const BACKUP_COLLECTIONS = Object.freeze([
  'businessTransactions', 'householdTransactions', 'businesses', 'categories',
  'budgets', 'tasks', 'shoppingItems', 'settings', 'debts', 'standingOrders',
  'categoryMerges', 'attachments',
]);

const byId = (a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export async function digestBackupRows(rows) {
  const ordered = [...rows].sort(byId);
  if (ordered.some((row, i) => typeof row.id !== 'string' || !row.id || (i && ordered[i-1].id === row.id)))
    throw Error('invalid backup rows');
  const canonical = JSON.stringify(ordered, (_key, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('invalid number');
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const out = Object.create(null);
      for (const k of Object.keys(value).sort()) out[k] = value[k];
      return out;
    }
    return value;
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
}
