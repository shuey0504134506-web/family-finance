import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth } from '../firebase/config';

export interface AdminPollResult {
  id: string;
  title: string;
  question: string;
  options: string[];
  counts: number[];
  createdAt: number;
}

export async function loadAdminPollResults(uid: string): Promise<AdminPollResult[]> {
  const checkAccount = () => {
    if (auth.currentUser?.uid !== uid) throw Error('Account changed');
  };
  checkAccount();
  const getResults = httpsCallable<{ adminUid: string }, AdminPollResult[]>(
    getFunctions(app, 'europe-west1'), 'adminNoticePolls', { timeout: 15_000 },
  );
  const { data } = await getResults({ adminUid: uid });
  checkAccount();
  if (!Array.isArray(data) || data.length > 50) throw Error('Invalid poll results');
  return data;
}
