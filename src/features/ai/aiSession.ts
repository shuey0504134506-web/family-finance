import { auth } from '../../firebase/config';
import { readReviewConsent, subscribeReviewConsent } from '../../services/aiConsent';
import { useSyncExternalStore } from "react";
import { newId } from "../../services/ids";
import { chatTitle } from "../../domain/aiChats";
import { retrievalQuestion } from "../../domain/aiQuestionContext";
import { exactReview } from "../../../functions/ai/exact-review.mjs";
import { calculateQuestion } from "../../../functions/ai/calculator.mjs";
import {
  askAi,
  describeAiError,
  loadAiQuota,
  saveAiChat,
  type AiChat,
  type AiMessage,
} from "../../services/aiService";

/**
 * השיחה הנוכחית עם ה-AI. היא חיה מחוץ למסך, ולכן יציאה מהמסך (לבית, להיסטוריה) לא עוצרת שאלה שבדרך:
 * התשובה מגיעה ונשמרת, וכשחוזרים היא כבר שם.
 */
export interface AiSessionState {
  uid: string;
  chatId: string;
  createdAt: number;
  title?: string;
  messages: AiMessage[];
  busy: boolean;
  /** מתי נשלחה השאלה שממתינה לתשובה */
  startedAt: number | null;
  /** התשובה שמגיעה כרגע, מילה אחרי מילה (ריק כשלא מתקבלת תשובה) */
  partial: string;
  error: string;
  /** שאלה שנכשלה: מוחזרת לשורת הכתיבה */
  failedDraft: string;
  quota: { remaining: number; limit: number } | null;
  /** יש תשובה חדשה שעוד לא נראתה (כשהמשתמש יצא מהמסך באמצע) */
  unread: boolean;
}

let state: AiSessionState | null = null;
const listeners = new Set<() => void>();

function set(next: AiSessionState): void {
  state = next;
  listeners.forEach((l) => l());
}

const empty = (uid: string): AiSessionState => ({
  uid,
  chatId: newId(),
  createdAt: Date.now(),
  messages: [],
  busy: false,
  startedAt: null,
  partial: "",
  error: "",
  failedDraft: "",
  quota: null,
  unread: false,
});

/** מחזיר את השיחה של המשתמש (ויוצר חדשה למשתמש אחר). */
export function currentSession(uid: string): AiSessionState {
  if (!state || state.uid !== uid) set(empty(uid));
  return state as AiSessionState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAiSession(uid: string): AiSessionState {
  useSyncExternalStore(subscribe, () => state);
  return currentSession(uid);
}

/** האם יש שאלה בדרך או תשובה שלא נראתה (לחיווי על כפתור הכניסה). */
export function useAiActivity(uid: string): "busy" | "unread" | null {
  const s = useSyncExternalStore(subscribe, () => state);
  if (!s || s.uid !== uid) return null;
  return s.busy ? "busy" : s.unread ? "unread" : null;
}

export function markSeen(uid: string): void {
  const s = currentSession(uid);
  if (s.unread) set({ ...s, unread: false });
}

export function setQuota(
  uid: string,
  quota: { remaining: number; limit: number } | null,
): void {
  set({ ...currentSession(uid), quota });
}

/** מחזיר את השאלה שנכשלה (פעם אחת) כדי להחזיר אותה לשורת הכתיבה. */
export function takeFailedDraft(uid: string): string {
  const s = currentSession(uid);
  if (!s.failedDraft) return "";
  set({ ...s, failedDraft: "" });
  return s.failedDraft;
}

export function startNewChat(uid: string): void {
  const s = currentSession(uid);
  set({ ...empty(uid), quota: s.quota });
}

/** פותח שיחה שמורה. שאלה שעוד בדרך בשיחה אחרת תסתיים ותישמר שם. */
export function openChat(uid: string, chat: AiChat): void {
  const s = currentSession(uid);
  if (s.chatId === chat.id) return;
  set({
    ...empty(uid),
    chatId: chat.id,
    createdAt: chat.createdAt,
    title: chat.title,
    messages: chat.messages,
    quota: s.quota,
  });
}

export interface AskContext {
  saved: readonly AiChat[];
  merchantAnswer?: (question: string, history: readonly AiMessage[], lang: string) => string | null;
}

export function askInSession(
  uid: string,
  question: string,
  build: (question: string) => unknown,
  ctx: AskContext,
  options: { deep?: boolean; lang?: string; remoteConsent?: boolean } = {},
): void {
  const s = currentSession(uid);
  const q = question.trim();
  if (!q || s.busy || auth.currentUser?.uid !== uid || !readReviewConsent(uid)) return;
  const { chatId, createdAt } = s;
  const before = s.messages;
  const withQuestion: AiMessage[] = [...before, { role: "user", text: q }];
  set({
    ...s,
    messages: withQuestion,
    busy: true,
    startedAt: Date.now(),
    partial: "",
    error: "",
    failedDraft: "",
    unread: false,
  });

  const stillHere = () =>
    state !== null && state.uid === uid && state.chatId === chatId;
  const controller = new AbortController();
  const stopWatching = subscribeReviewConsent(uid, () => {
    if (!readReviewConsent(uid)) controller.abort();
  });
  const validateConsent = () => {
    if (controller.signal.aborted || auth.currentUser?.uid !== uid || !readReviewConsent(uid)) {
      throw Object.assign(new Error('בוטלה ההסכמה לסקירת AI.'), { code: 'functions/permission-denied' });
    }
  };
  void (async () => {
    try {
      validateConsent();
      const arithmetic = calculateQuestion(q, options.lang);
      const merchant = arithmetic === null ? ctx.merchantAnswer?.(q, before, options.lang ?? "he") : null;
      const summary = arithmetic === null && merchant == null ? build(retrievalQuestion(q, before)) : null;
      const local = arithmetic ?? merchant ?? exactReview(summary, q, options.lang);
      const result = local !== null ? { answer: local, title: before.length === 0 && merchant == null ? (arithmetic === null ? (options.lang === 'en' ? 'Monthly summary' : 'סיכום חודשי') : options.lang === 'en' ? 'Calculation' : 'חישוב') : undefined, remaining: s.quota?.remaining, limit: s.quota?.limit } : await askAi(q, summary, before, {
        ...options,
        generateTitle: before.length === 0,
        validateConsent,
        signal: controller.signal,
        onText: (partial) => {
          if (stillHere() && state) set({ ...state, partial });
        },
      });
      validateConsent();
      const next: AiMessage[] = [
        ...withQuestion,
        { role: "model", text: result.answer },
      ];
      const existing = ctx.saved.find((c) => c.id === chatId);
      const suggested = typeof result.title === "string" ? result.title.trim().slice(0, 55) : "";
      const title = existing?.title ?? s.title ?? (suggested || chatTitle(next.find((m) => m.role === "user")?.text ?? "שיחה"));
      // הזנת השאלה הבאה אינה תלויה באישור שמירת ההיסטוריה מהשרת.
      // saveAiChat ממשיכה לשמור בסדר השליחה, גם אחרי יציאה מהמסך.
      const save = saveAiChat(uid, {
        id: chatId,
        title,
        pinned: existing?.pinned ?? false,
        messages: next,
        createdAt,
        updatedAt: Date.now(),
      });
      if (stillHere() && state) {
        set({
          ...state,
          title,
          messages: next,
          busy: false,
          startedAt: null,
          partial: "",
          quota: typeof result.remaining === "number" && typeof result.limit === "number"
            ? { remaining: result.remaining, limit: result.limit }
            : state.quota,
          unread: true,
        });
      }
      void save.catch(() => {
        if (stillHere() && state?.messages === next) {
          set({ ...state, error: "לא ניתן היה להשלים את שמירת השיחה בהיסטוריה. בדוק את החיבור ואת מקום השמירה." });
        }
      });
    } catch (caught) {
      if (stillHere() && state) {
        set({
          ...state,
          messages: before,
          busy: false,
          startedAt: null,
          partial: "",
          error: describeAiError(caught),
          failedDraft: q,
        });
      }
      if (controller.signal.aborted || auth.currentUser?.uid !== uid || !readReviewConsent(uid)) return;
      void loadAiQuota()
        .then((quota) => { if (stillHere() && state?.messages === before) setQuota(uid, quota); })
        .catch(() => undefined);
    } finally {
      stopWatching();
    }
  })();
}
