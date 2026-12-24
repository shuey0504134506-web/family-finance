import { httpsCallable, getFunctions } from 'firebase/functions';
import { app } from '../firebase/config';

export type ListArea = 'development' | 'drafts';
export type Row = { id: string; updatedAt: number; text: string };
export async function workspace<T>(
  area: ListArea | 'sent',
  action: 'list' | 'save' | 'remove',
  args: object = {},
) {
  const call = httpsCallable<unknown, T>(getFunctions(app, 'europe-west1'), 'adminWorkspace', { timeout: 300000 });
  return (await call({ area, action, ...args })).data;
}
