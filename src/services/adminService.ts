import { getFunctions, httpsCallable } from 'firebase/functions';
import { collection, limit, orderBy, query, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { app, db } from '../firebase/config';
export { setApprovalRequired, subscribeApprovalRequired } from './approvalService';

export type ApprovalStatus = 'approved' | 'pending' | 'blocked' | 'none';

export interface PaymentRequest {
  /** מועד הנעילה (אלפיות שנייה) */
  dueAt: number;
  amountText: string;
  url: string;
  message: string;
}

export interface AdminNoticeInfo {
  id: string;
  title: string;
  text: string;
  createdAt: number;
}

export type UsageLevel = 'high' | 'medium' | 'low' | 'idle';

export interface AdminUserRow {
  uid: string;
  email: string;
  createdAt: number;
  lastSignInAt: number | null;
  disabled: boolean;
  status: ApprovalStatus;
  payment: PaymentRequest | null;
  notice: AdminNoticeInfo | null;
  /** פתיחות האפליקציה ב-7 הימים האחרונים */
  opens7d: number;
  txTotal: number;
  tx7d: number;
  usage: UsageLevel;
  /** פלטפורמה וגרסה בפתיחה האחרונה (חסר לחשבון שלא נפתח מאז שנוסף הנתון) */
  client?: { platform: string; version: string; seenAt: number } | null;
  /** הערה פרטית של המנהל */
  note?: string;
  /** פרטי ההרשמה (חסר אם הפונקציה בשרת עוד לא עודכנה). */
  details?: { firstName: string; lastName: string; phone: string; businessName: string };
}

export interface AdminOverview {
  generatedAt: number;
  truncated: boolean;
  /** 14 הימים האחרונים: כמה חשבונות פתחו את האפליקציה וכמה פתיחות היו */
  daily: { date: string; activeAccounts: number; opens: number; accounts?: { uid: string; email: string; opens: number }[] }[];
  /** הרשמות לפי שבוע, 12 שבועות אחרונים */
  signups?: { weekStart: string; count: number }[];
  /** כמה חשבונות לפי פלטפורמה (פתיחה אחרונה), ולפי "פלטפורמה גרסה" */
  platforms?: Record<string, number>;
  versions?: Record<string, number>;
  totals: {
    accounts: number;
    disabled: number;
    pending: number;
    paymentRequired: number;
    undecided: number;
    active24h: number;
    active7d: number;
    active30d: number;
    newLast7d: number;
  };
  users: AdminUserRow[];
}

/** סקירת כל החשבונות. הבדיקה שהקורא הוא המנהל נעשית בשרת. */
export async function loadAdminOverview(): Promise<AdminOverview> {
  const call = httpsCallable<void, AdminOverview>(getFunctions(app, 'europe-west1'), 'adminOverview');
  return (await call()).data;
}

const functions = () => getFunctions(app, 'europe-west1');

/** אישור, חסימה או החזרה להמתנה. */
export async function setAccountStatus(uid: string, status: 'approved' | 'pending' | 'blocked'): Promise<void> {
  await httpsCallable(functions(), 'adminSetStatus')({ uid, status });
}

/** חד-פעמי: אישור כל החשבונות הקיימים שעדיין בלי החלטה. מחזיר כמה אושרו. */
export async function approveExistingAccounts(): Promise<number> {
  const result = await httpsCallable<void, { approved: number }>(functions(), 'adminApproveExisting')();
  return result.data.approved;
}

/** הגדרת דרישת תשלום לחשבון. payment = null מסיר אותה. */
export async function setPaymentRequest(uid: string, payment: PaymentRequest | null): Promise<void> {
  await httpsCallable(functions(), 'adminSetPayment')(payment ? { uid, ...payment } : { uid, dueAt: null });
}

/** מספר החשבונות הממתינים לאישור (לתג בהגדרות). */
export async function loadPendingCount(): Promise<{ pending: number; unanswered: number; newAccounts?: number }> {
  const result = await httpsCallable<void, { pending: number; unanswered: number; newAccounts?: number }>(functions(), 'adminPendingCount')();
  return result.data;
}

export interface AdminMessage {
  id: string;
  uid: string;
  email: string;
  text: string;
  createdAt: number;
  reply: string;
  repliedAt: number | null;
}

/**
 * הודעות המשתמשים בזמן אמת (200 האחרונות). הקריאה מותרת בכללי Firestore לחשבון המנהל בלבד.
 * email נשמר בהודעה בעת השליחה (והכללים מוודאים שהוא האימייל של השולח).
 */
export function subscribeAdminMessages(onData: (list: AdminMessage[]) => void, onError: () => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'messages'), orderBy('createdAt', 'desc'), limit(200)),
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const m = d.data();
          return {
            id: d.id,
            uid: typeof m.uid === 'string' ? m.uid : '',
            email: typeof m.email === 'string' ? m.email : '',
            text: typeof m.text === 'string' ? m.text : '',
            createdAt: typeof m.createdAt === 'number' ? m.createdAt : 0,
            reply: typeof m.reply === 'string' ? m.reply : '',
            repliedAt: typeof m.repliedAt === 'number' ? m.repliedAt : null,
          };
        }),
      ),
    () => onError(),
  );
}

/** מענה להודעה. התשובה גם קופצת אצל המשתמש. */
export async function replyToMessage(id: string, text: string): Promise<void> {
  await httpsCallable(functions(), 'adminReplyMessage')({ id, text });
}

export async function deleteMessage(id: string): Promise<void> {
  await httpsCallable(functions(), 'adminDeleteMessage')({ id });
}

/** מחיקה סופית של חשבון וכל הנתונים שלו. */
export async function deleteAccountByAdmin(uid: string): Promise<void> {
  await httpsCallable(functions(), 'adminDeleteAccount')({ uid });
}

/** שליחת הודעה שקופצת אצל המשתמש. uid='all' = לכל החשבונות המאושרים. text ריק = הסרה מחשבון אחד. */
export async function sendNotice(uid: string | 'all', title: string, text: string): Promise<number> {
  const result = await httpsCallable<unknown, { sent: number }>(functions(), 'adminSendNotice')({ uid, title, text });
  return result.data.sent;
}

/** הודעה לקבוצת חשבונות נבחרת (עד 500). */
export async function sendNoticeToGroup(uids: string[], title: string, text: string): Promise<number> {
  const result = await httpsCallable<unknown, { sent: number }>(functions(), 'adminSendNotice')({ uids, title, text });
  return result.data.sent;
}

/** הערה פרטית על חשבון. טקסט ריק מוחק. */
export async function setAccountNote(uid: string, text: string): Promise<void> {
  await httpsCallable(functions(), 'adminSetNote')({ uid, text });
}

export interface AdminLogEntry {
  id: string;
  at: number;
  action: string;
  uid: string;
  email: string;
  detail: string;
}

/** יומן פעולות המנהל (100 האחרונות). */
export async function loadAdminLog(): Promise<AdminLogEntry[]> {
  const result = await httpsCallable<void, { entries: AdminLogEntry[] }>(functions(), 'adminListLog')();
  return result.data.entries;
}

export type AiProvider = 'google' | 'openai' | 'xai' | 'anthropic' | 'deepseek' | 'openrouter' | 'groq';
export type ExtraAiProvider = 'openrouter' | 'cloudflare' | 'zai';
export interface ExtraAiConfig { provider: ExtraAiProvider; enabled: boolean; freeConfirmed: boolean; model: string; accountId: string; hasKey: boolean }

export type ManagedAiProvider = 'google' | 'groq' | ExtraAiProvider;
export interface ProviderUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  completed?: number;
  totalMs?: number;
  models?: Record<string, { completed: number; successes?: number; failures?: number; tokens?: number }>;
  requests?: number;
  successes?: number;
  failures?: number;
  tokens?: number;
  lastStatus?: string | number;
  lastAt?: number;
}
export interface ManagedProvider extends Omit<ExtraAiConfig, 'provider'> {
  provider: ManagedAiProvider;
  models: string[];
  dailyLimit: number | null;
  monthlyLimit: number | null;
  usage: { day: ProviderUsage; month: ProviderUsage };
}

export async function testManagedProvider(provider: ManagedAiProvider) {
  return (await httpsCallable<{ provider: ManagedAiProvider }, { status: number; model: string }>(
    functions(), 'adminTestAiProvider',
  )({ provider })).data;
}

export async function saveManagedProvider(patch: Pick<ManagedProvider, 'provider' | 'enabled' | 'freeConfirmed' | 'model' | 'accountId' | 'dailyLimit' | 'monthlyLimit'> & { apiKey: string; primary: boolean }): Promise<void> {
  await httpsCallable(functions(), 'adminSetAiProvider')(patch);
}

export interface ReviewControls { cacheEnabled: boolean; maxProviderRequests: number; maxOutputTokens: number }

export interface AdminAiInfo {
  reviewControls?: ReviewControls;
  reviewRoutes?: { local?: number; cache?: number };
  providers?: ManagedProvider[];
  primaryProvider?: ManagedAiProvider | '';
  reviewPrompt?: string;
  provider?: AiProvider;
  extraProviders?: ExtraAiConfig[];
  freeBackup?: { enabled: boolean; provider: 'google' | 'groq'; model: string; hasKey: boolean };
  hasKey: boolean;
  /** ארבע הספרות האחרונות של המפתח השמור (המפתח עצמו לא חוזר מהשרת) */
  keyHint: string;
  model: string;
  perUserDaily: number;
  globalDaily: number;
  enabled: boolean;
  usedToday: number;
  /** שאלות וטוקנים בחודש הנוכחי, לכל המשתמשים ביחד (חסר אם הפונקציה בשרת עוד לא עודכנה) */
  monthQuestions?: number;
  monthTokens?: number;
  /** צריכה לפי משתמש: היום, החודש (שאלות וטוקנים) וסך הכול */
  usage?: Record<string, { today: number; month: number; monthTokens: number; total: number }>;
  /** אבחון השאלה האחרונה שנשלחה למודל */
  last?: { at: number; uid: string; model: string; error?: string; finish?: string; promptTokens?: number; thoughtTokens?: number; outputTokens?: number; answerChars?: number; ms?: number } | null;
  accessUids: string[];
  actionsEnabled?: boolean;
  actionsAccessUids?: string[];
}

export async function loadAdminAi(): Promise<AdminAiInfo> {
  return (await httpsCallable<void, AdminAiInfo>(functions(), 'adminGetAi')()).data;
}

export async function saveAdminAi(patch: { reviewControls?: ReviewControls; reviewPrompt?: string;  extraProvider?: Omit<ExtraAiConfig, 'hasKey'> & { apiKey?: string }; freeBackup?: { enabled: boolean; provider: 'google' | 'groq'; model: string; apiKey?: string }; provider?: AiProvider; apiKey?: string; model?: string; perUserDaily?: number; globalDaily?: number; enabled?: boolean }): Promise<void> {
  await httpsCallable(functions(), 'adminSetAi')(patch);
}

export async function setAiAccess(uid: string, enabled: boolean): Promise<void> {
  await httpsCallable(functions(), 'adminSetAiAccess')({ uid, enabled });
}

export async function setAiActionsAccess(uid: string, enabled: boolean): Promise<void> {
  await httpsCallable(functions(), 'adminSetAiActionsAccess')({ uid, enabled });
}

export async function setAiActionsEnabled(enabled: boolean): Promise<void> {
  await httpsCallable(functions(), 'adminSetAiActionsEnabled')({ enabled });
}
