import type { DocData } from '../db/localDb';
import { assertGroup, syncConflict, verifyGroupBases, type OutboxGroup } from '../db/outbox';

const OWNER_COLLECTIONS = new Set(['backupSecrets','settings','businessProfile','householdProfile','businesses','categories',
  'categoryMerges','businessTransactions','householdTransactions','attachments','debts','standingOrders','notificationState',
  'notificationEvents','budgets','tasks','shoppingItems','aiChats','aiMeta','appearance']);

/** Initial registration is limited to known-absent profile/default setup records. */
export function isBootstrapGroup(uid: string, group: OutboxGroup): boolean {
  return group.reads.length === group.writes.length && group.reads.every(read => read.known && read.value === null)
    && group.writes.some(write => write.path === `users/${uid}` && write.value?.privacyPolicyVersion === 1)
    && group.writes.every(write => {
      if (write.value === null) return false;
      if (write.path === `users/${uid}`) return true;
      const parts = write.path.split('/');
      return parts.length === 4 && parts[0] === 'users' && parts[1] === uid
        && (parts[2] === 'categories' || parts[2] === 'businesses'
          || (parts[2] === 'settings' && ['firstRun','main'].includes(parts[3]!))
          || (['businessProfile','householdProfile'].includes(parts[2]!) && parts[3] === 'main'));
    });
}

function ownedPath(uid: string, path: string): boolean {
  const parts = path.split('/');
  return parts.length === 2 ? parts[0] === 'users' && parts[1] === uid
    : parts.length === 4 && parts[0] === 'users' && parts[1] === uid && OWNER_COLLECTIONS.has(parts[2]!) && !!parts[3];
}

export function assertOwnedGroup(uid: string, group: OutboxGroup): void {
  assertGroup(group);
  if (group.reads.some(read => !ownedPath(uid, read.path) && read.path !== `approvals/${uid}` && read.path !== `aiAccess/${uid}`
      && !(read.path.split('/').length === 2 && read.path.startsWith('messages/') && (read.value === null || read.value.uid === uid))) ||
      group.writes.some(write => !ownedPath(uid, write.path)
      && !(write.path.split('/').length === 2 && write.path.startsWith('messages/') && write.value?.uid === uid)))
    throw syncConflict('Unsupported or foreign group path');
}

export interface AtomicTransaction {
  read(path: string): Promise<DocData | null>;
  write(path: string, value: DocData): void;
  remove(path: string): void;
  receipt(path: string, digest: string): void;
}

/** Called only inside the real Firestore transaction, never returns partial writes. */
export async function applyAtomicGroup(tx: AtomicTransaction, uid: string, group: OutboxGroup, digest: string, checkAccount: () => void): Promise<void> {
  assertOwnedGroup(uid, group);
  const receipt = `users/${uid}/desktopSyncReceipts/${group.id}`;
  const existing = await tx.read(receipt);
  if (existing) {
    checkAccount();
    if (existing.digest !== digest) throw syncConflict('Outbox receipt mismatch');
    return;
  }
  if (isBootstrapGroup(uid, group)) {
    // Pending accounts cannot read missing initial child docs. The server rules
    // allow create-only registration in this transaction, guarded by absent profile.
    // Re-read approval/config transactionally so an approval change forces retry.
    const [approval, config] = await Promise.all([tx.read(`approvals/${uid}`), tx.read('config/approval')]);
    if (approval?.status === 'pending' && config?.required === true) {
      const profile = await tx.read(`users/${uid}`);
      checkAccount();
      if (profile !== null) throw syncConflict('Registration already exists');
      for (const write of group.writes) tx.write(write.path, write.value!);
      tx.receipt(receipt, digest);
      return;
    }
  }
  const snapshots = new Map(await Promise.all(group.reads.map(async read => [read.path, await tx.read(read.path)] as const)));
  checkAccount();
  verifyGroupBases(group, snapshots);
  for (const write of group.writes) {
    if (write.value === null) tx.remove(write.path);
    else tx.write(write.path, write.value);
  }
  tx.receipt(receipt, digest);
}
