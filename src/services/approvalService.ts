import { doc, getDoc, setDoc, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';
import { parseNoticeSurvey, type NoticeSurvey } from '../domain/noticeSurvey';
import { parseNoticeLinks, type NoticeLink } from '../domain/noticeLinks';

/**
 * אישור חשבון על ידי המנהל. approvals/{uid} = {status: 'pending' | 'approved' | 'blocked'}.
 * המשתמש יכול רק ליצור בקשה ממתינה לעצמו; אישור וחסימה נכתבים בשרת בלבד (כללי Firestore).
 */
export type ApprovalState = 'approved' | 'pending' | 'blocked' | 'none';

export interface PaymentNotice {
  dueAt: number;
  amountText: string;
  url: string;
  message: string;
}

export interface AdminNotice {
  links?: NoticeLink[];
  survey?: NoticeSurvey;
  file?:{id:string;name:string};
  createdAt?: number;
  id: string;
  title: string;
  text: string;
}

export interface ApprovalSnapshot {
  state: ApprovalState;
  payment: PaymentNotice | null;
  notice: AdminNotice | null;
  notices: AdminNotice[];
}

function parseNotice(raw: unknown, votes: unknown): AdminNotice | null {
  const n = raw as (Partial<AdminNotice> & { content?: unknown }) | null | undefined;
  if (!n || typeof n.id !== 'string' || typeof n.text !== 'string' || !n.text) return null;
  const links = parseNoticeLinks(n.content);
  const survey = parseNoticeSurvey(n.id, n.content, votes);
  return { id: n.id, title: typeof n.title === 'string' ? n.title : '', text: n.text,
    createdAt: n.createdAt, file: n.file ?? undefined, ...(links ? { links } : {}), ...(survey ? { survey } : {}) };
}

function parsePayment(raw: unknown): PaymentNotice | null {
  const p = raw as Partial<PaymentNotice> | null | undefined;
  if (!p || typeof p.dueAt !== 'number') return null;
  return {
    dueAt: p.dueAt,
    amountText: typeof p.amountText === 'string' ? p.amountText : '',
    url: typeof p.url === 'string' ? p.url : '',
    message: typeof p.message === 'string' ? p.message : '',
  };
}

function parse(status: unknown): ApprovalState {
  return status === 'approved' || status === 'pending' || status === 'blocked' ? status : 'none';
}

/**
 * יוצר בקשת אישור אם אין. לא נכשל: בכללים הישנים (לפני פרסום כללי האישור) הכתיבה נדחית,
 * וזה תקין, כי אז אין עדיין דרישת אישור.
 */
export async function ensureApprovalRequest(uid: string): Promise<void> {
  try {
    const ref = doc(db, 'approvals', uid);
    const existing = await getDoc(ref);
    if (existing.exists()) return;
    await setDoc(ref, { status: 'pending', createdAt: Date.now() });
  } catch {
    // ראו את ההערה למעלה
  }
}

/**
 * מאזין למצב האישור. שגיאת הרשאה (כללים ישנים, בלי אישור חשבונות) או כל שגיאה אחרת מדווחות כ-'unavailable',
 * וה-UI ממשיך כרגיל: ההגנה האמיתית היא בכללי השרת ולא כאן.
 */
export function subscribeApproval(
  uid: string,
  onState: (snapshot: ApprovalSnapshot) => void,
  onUnavailable: () => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'approvals', uid),
    (snap) => {
      // בלי רשת, מסמך שלא נשמר במכשיר עדיין נראה "לא קיים". זה לא אומר שהחשבון ממתין, ולכן לא מחליטים על סמך זה.
      if (snap.metadata.fromCache && !snap.exists()) {
        onUnavailable();
        return;
      }
      const data = snap.data();
      const state = snap.exists() ? parse(data?.status) : 'none';
      const votes: unknown = data?.noticeVotes;
      const notice = parseNotice(data?.notice, votes);
      const history: unknown[] = Array.isArray(data?.noticeHistory) ? data.noticeHistory : [];
      const notices = Array.from(new Map([...history.map(raw => parseNotice(raw, votes)), notice].filter((n): n is AdminNotice => n !== null).map(n => [n.id, n])).values());
      onState({
        state,
        payment: snap.exists() ? parsePayment(snap.data().payment) : null,
        notice,
        notices,
      });
    },
    () => onUnavailable(),
  );
}

/**
 * האם נדרש אישור מנהל לחשבון חדש. config/approval = {required: true}. כבוי כברירת מחדל (אין מסמך).
 * שגיאת קריאה (למשל כללי שרת ישנים שעוד לא כוללים את ההגדרה) מדווחת כ"נדרש", כדי לשמור על ההתנהגות הקודמת.
 * מסמך שלא נשמר במכשיר ובלי רשת לא נחשב "לא קיים", ולכן מחכים לתשובת השרת.
 */
export function subscribeApprovalRequired(onValue: (required: boolean) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'config', 'approval'),
    (snap) => {
      if (snap.metadata.fromCache && !snap.exists()) return;
      onValue(snap.exists() && snap.data().required === true);
    },
    () => onValue(true),
  );
}

/** המנהל בלבד (כללי Firestore): מפעיל או מכבה את דרישת האישור לחשבונות חדשים. */
export async function setApprovalRequired(required: boolean): Promise<void> {
  await setDoc(doc(db, 'config', 'approval'), { required, updatedAt: Date.now() });
}
