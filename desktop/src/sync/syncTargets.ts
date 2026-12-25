import type { DocData } from '../db/localDb';
import type { OutboxGroup } from '../db/outbox';

/**
 * סנכרון בין המסד המקומי לענן. כללים:
 * 1. כתיבה מקומית שעוד לא עלתה (outbox) תמיד גוברת על מה שהענן מחזיר.
 * 2. מסמך שחסר בענן ואין עליו כתיבה ממתינה נמחק מקומית (נמחק במכשיר אחר).
 * 3. Atomic groups compare their read prerequisites against the server; conflicts stay pending.
 * חשבון אופליין אינו מקבל מנוע סנכרון בכלל.
 */
export type Target =
  { kind: 'doc'; path: string } | { kind: 'collection'; path: string; where?: { field: string; value: string } };
export interface Remote {
  path: string;
  data: DocData;
}

export interface Cloud {
  read(target: Target): Promise<Remote[]>;
  write(path: string, data: DocData): Promise<void>;
  remove(path: string): Promise<void>;
  commitGroup?(uid: string, group: OutboxGroup): Promise<void>;
  /** האזנה בזמן אמת. מחזיר ביטול. onList מקבל את כל התוצאה הנוכחית. */
  watch(target: Target, onList: (list: Remote[]) => void, onError: (e: unknown) => void): () => void;
}

export type SyncStatus =
  | { kind: 'idle'; pending: number; lastSync: number | null }
  | { kind: 'syncing'; pending: number; lastSync: number | null }
  | { kind: 'offline'; pending: number; lastSync: number | null }
  | { kind: 'error'; pending: number; lastSync: number | null; failed: number; conflict?: 'legacy' | 'changed' };

/** usage/{uid} נכתב בלבד: הכללים אוסרים קריאה (allow read: if false), ולכן הוא אינו יעד למשיכה. */
export function targetsFor(uid: string): Target[] {
  const sub = [
    'backupSecrets',
    'settings',
    'businessProfile',
    'householdProfile',
    'businesses',
    'categories',
    'categoryMerges',
    'businessTransactions',
    'householdTransactions',
    'attachments',
    'debts',
    'standingOrders',
    'notificationState',
    'notificationEvents',
    'budgets',
    'tasks',
    'shoppingItems',
    'aiChats',
    'aiMeta',
  ];
  return [
    { kind: 'doc', path: `users/${uid}` },
    { kind: 'doc', path: `users/${uid}/appearance/photo` },
    { kind: 'doc', path: `users/${uid}/appearance/background` },
    { kind: 'doc', path: `approvals/${uid}` },
    { kind: 'doc', path: `aiAccess/${uid}` },
    ...sub.map((name) => ({ kind: 'collection' as const, path: `users/${uid}/${name}` })),
    { kind: 'collection', path: 'messages', where: { field: 'uid', value: uid } },
  ];
}
