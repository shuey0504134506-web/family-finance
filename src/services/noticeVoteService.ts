import { getFunctions, httpsCallable } from 'firebase/functions';
import { validSurveyChoice } from '../domain/noticeSurvey';
import { app, auth } from '../firebase/config';

export async function submitNoticeVote(uid: string, id: string, choice: number, optionCount: number): Promise<number> {
  if (!validSurveyChoice(choice, optionCount) || optionCount < 2 || optionCount > 6) throw Error('Invalid survey choice');
  const checkAccount = () => {
    if (auth.currentUser?.uid !== uid) throw Error('Account changed');
  };
  checkAccount();
  const call = httpsCallable<{ id: string; choice: number; recipientUid: string }, { choice: unknown }>(
    getFunctions(app, 'europe-west1'), 'voteNotice', { timeout: 15_000 },
  );
  const { data } = await call({ id, choice, recipientUid: uid });
  checkAccount();
  if (!validSurveyChoice(data?.choice, optionCount)) throw Error('Invalid survey answer');
  return data.choice;
}
