import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../domain/types';
import { answerMerchantExpenses, merchantExpenseQuestion } from '../../domain/aiMerchantReview';
import { askInSession, currentSession, startNewChat } from './aiSession';

const mocks = vi.hoisted(() => ({
  askAi: vi.fn(),
  saveAiChat: vi.fn(),
  loadAiQuota: vi.fn(),
  nextId: 0,
  uid: 'demo-user',
  consent: true,
  onConsentChange: undefined as (() => void) | undefined,
}));
vi.mock('../../firebase/config', () => ({ auth: { get currentUser() { return { uid: mocks.uid }; } } }));
vi.mock('../../services/aiConsent', () => ({
  readReviewConsent: () => mocks.consent,
  subscribeReviewConsent: (_uid: string, update: () => void) => {
    mocks.onConsentChange = update;
    return () => { mocks.onConsentChange = undefined; };
  },
}));
vi.mock('../../services/ids', () => ({ newId: () => `chat-${++mocks.nextId}` }));
vi.mock('../../services/aiService', () => ({
  askAi: mocks.askAi,
  saveAiChat: mocks.saveAiChat,
  loadAiQuota: mocks.loadAiQuota,
  describeAiError: () => 'request failed',
}));
vi.mock('../../../functions/ai/calculator.mjs', () => ({ calculateQuestion: () => null }));
vi.mock('../../../functions/ai/exact-review.mjs', () => ({ exactReview: () => null }));

function pendingSave() {
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((_resolve, fail) => { reject = fail; });
  return { promise, reject };
}

describe('AI session history', () => {
  const uid = 'demo-user';
  const build = () => ({});
  const ctx = { saved: [] };
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.uid = uid;
    mocks.consent = true;
    mocks.saveAiChat.mockResolvedValue(undefined);
    startNewChat(uid);
  });

  it('allows a follow-up while history is pending without letting an older save overwrite the answer or title', async () => {
    const pending = pendingSave();
    mocks.saveAiChat.mockReturnValueOnce(pending.promise);
    mocks.askAi.mockResolvedValueOnce({ answer: 'first', title: 'First title', remaining: 4, limit: 5 });
    mocks.askAi.mockResolvedValueOnce({ answer: 'second', remaining: 3, limit: 5 });
    askInSession(uid, 'first question', build, ctx);
    await vi.waitFor(() => expect(currentSession(uid).busy).toBe(false));
    expect(currentSession(uid).messages.at(-1)?.text).toBe('first');

    askInSession(uid, 'follow-up', build, ctx);
    await vi.waitFor(() => expect(currentSession(uid).messages.at(-1)?.text).toBe('second'));
    expect(mocks.saveAiChat).toHaveBeenCalledTimes(2);
    expect(mocks.saveAiChat.mock.calls[1]?.[1]).toMatchObject({ title: 'First title' });
    pending.reject(new Error('offline'));
    await pending.promise.catch(() => undefined);
    expect(currentSession(uid).messages.at(-1)?.text).toBe('second');
    expect(currentSession(uid).error).toBe('');
  });

  it('answers a store total and the first follow-up about its purchases without a provider call', async () => {
    const transaction = (date: string, counterparty: string, amountAgorot: number, note: string): Transaction => ({
      date, counterparty, amountAgorot, note, type: 'expense', yearMonth: date.slice(0, 7),
      categoryName: 'מזון', paymentMethod: 'cash',
    } as Transaction);
    const items = [
      transaction('2026-12-10', 'סופר דוגמה שכונתי', 7545, 'קנייה ראשונה'),
      transaction('2026-12-07', 'סופר דוגמה שכונתי', 1256, 'קנייה שנייה'),
      transaction('2026-12-03', 'חנות אחרת', 9980, 'מחוץ לסינון'),
      transaction('2026-11-11', 'סופר דוגמה שכונתי', 2400, 'חודש אחר'),
    ];
    const context = { ...ctx, merchantAnswer: (q: string, history: Parameters<typeof merchantExpenseQuestion>[1]) => {
      const query = merchantExpenseQuestion(q, history);
      return query ? answerMerchantExpenses(query, items, '2026-11', '2026-12-15', 'ILS', 'he', false) : null;
    } };
    askInSession(uid, 'כמה הוצאתי בסופר דוגמה החודש?', build, context);
    await vi.waitFor(() => expect(currentSession(uid).busy).toBe(false));
    expect(currentSession(uid).messages.at(-1)?.text).toContain('88.01');

    askInSession(uid, 'תפרט לי את ההוצאות', build, context);
    await vi.waitFor(() => expect(currentSession(uid).busy).toBe(false));
    const answer = currentSession(uid).messages.at(-1)?.text;
    expect(answer).toContain('קנייה ראשונה');
    expect(answer).toContain('קנייה שנייה');
    expect(answer).not.toMatch(/מחוץ לסינון|חודש אחר/);
    expect(mocks.askAi).not.toHaveBeenCalled();
  });

  it('keeps a visible warning when the active answer could not be saved', async () => {
    mocks.saveAiChat.mockRejectedValueOnce(new Error('offline'));
    mocks.askAi.mockResolvedValueOnce({ answer: 'answer', remaining: 4, limit: 5 });
    askInSession(uid, 'question', build, ctx);
    await vi.waitFor(() => expect(currentSession(uid).error).not.toBe(''));
    expect(currentSession(uid).busy).toBe(false);
    expect(currentSession(uid).messages.at(-1)?.text).toBe('answer');
  });
  it('discards a pending answer when another tab revokes consent', async () => {
    let finish!: (answer: object) => void;
    mocks.askAi.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    askInSession(uid, 'private question', build, ctx);
    expect(currentSession(uid).busy).toBe(true);
    mocks.consent = false;
    mocks.onConsentChange?.();
    finish({ answer: 'private answer' });
    await vi.waitFor(() => expect(currentSession(uid).busy).toBe(false));
    expect(currentSession(uid).messages).toEqual([]);
    expect(mocks.saveAiChat).not.toHaveBeenCalled();
  });

  it('blocks a question from a previous account', () => {
    mocks.uid = 'different-account';
    askInSession(uid, 'private question', build, ctx);
    expect(mocks.askAi).not.toHaveBeenCalled();
  });

});
