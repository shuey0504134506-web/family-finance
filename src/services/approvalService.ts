import { parseContent, type Content } from '../../functions/notice-content.mjs';
import { doc, getDoc, setDoc, type Unsubscribe } from 'firebase/firestore';
import { onSnapshot } from '../firebase/cacheFirst';
import { db } from '../firebase/config';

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
  content?: Content;
  choice?: number;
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

function parseNotice(raw: unknown): AdminNotice | null {
  const n = raw as Partial<AdminNotice> | null | undefined;
  if (!n || typeof n.id !== 'string' || typeof n.text !== 'string' || !n.text) return null;
  let content: Content | undefined;
  try { if (n.content) content = parseContent(n.content); } catch { /* keep readable text */ }
  return { content, id: n.id, title: typeof n.title === 'string' ? n.title : '', text: n.text, createdAt: n.createdAt,file:n.file??undefined };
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
      const notice = parseNotice(data?.notice);
      const history: unknown[] = Array.isArray(data?.noticeHistory) ? data.noticeHistory : [];
      const notices = Array.from(new Map([...history.map(parseNotice), notice].filter((n): n is AdminNotice => n !== null).map(n => [n.id, n])).values());
      onState({
        state: snap.exists() ? parse(snap.data().status) : 'none',
        payment: snap.exists() ? parsePayment(snap.data().payment) : null,
        notice,
        notices: notices.map(n => ({ ...n, choice: data?.noticeVotes?.[n.id] })),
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
