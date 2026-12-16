import {sessionPayload,useSessionProviders} from './sessionAi';
import { privateStorage } from './devicePrivacy';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { collection, deleteDoc, doc, getDocsFromServer, writeBatch, type Unsubscribe } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { onSnapshot } from '../firebase/cacheFirst';
import { app, db } from '../firebase/config';
import { MAX_CHAT_MESSAGES, splitChatHistory, type AiChat, type AiMessage } from '../domain/aiChats';

export type { AiChat, AiMessage } from '../domain/aiChats';

/** סקירת AI באתר, באנדרואיד המקוון וב-Windows המחובר; מעולם לא בחשבון מקומי. */
export const AI_SUPPORTED = typeof window !== 'undefined' && import.meta.env.VITE_TARGET !== 'phone';

const functions = () => getFunctions(app, 'europe-west1');

export interface AiAnswer {
  answer: string;
  title?: string;
  source?: string;
  model?: string;
  remaining: number;
  limit: number;
}

export interface AskOptions {
  generateTitle?: boolean;
  validateConsent?: () => void;
  signal?: AbortSignal;
  remoteConsent?: boolean;
  /** חשיבה מעמיקה: איטית יותר, לשאלות מורכבות */
  deep?: boolean;
  /** שפת הממשק, כדי שהתשובה תהיה באותה שפה */
  lang?: string;
  /** נקרא בכל קטע טקסט שמגיע, כדי להציג את התשובה תוך כדי כתיבתה */
  onText?: (soFar: string) => void;
}

type StreamingCall = {
  stream?: (data: unknown, options?: { signal?: AbortSignal }) => Promise<{ stream: AsyncIterable<{ text?: string }>; data: Promise<{ data: AiAnswer } | AiAnswer> }>;
};

/** שאלה למודל. ההגבלות (גישה, מכסה, נושא) נאכפות בשרת. */
export async function askAi(question: string, summary: unknown, history: readonly AiMessage[], options: AskOptions = {}): Promise<AiAnswer> {
  options.validateConsent?.();
  const call = httpsCallable<unknown, AiAnswer>(functions(), 'aiAsk', { timeout: 125_000 });
  const payload = { ...sessionPayload(), question, summary: JSON.stringify(summary), history: history.slice(-10), deep: options.deep === true, lang: options.lang ?? 'he', remoteConsent: options.remoteConsent === true, consentVersion: 4, generateTitle: options.generateTitle === true };
  const streamer = (call as unknown as StreamingCall).stream;
  if (typeof streamer === 'function' && options.onText) {
    try {
      const result = await streamer.call(call, payload, { signal: options.signal });
      let soFar = '';
      for await (const chunk of result.stream) {
        options.validateConsent?.();
        if (chunk && typeof chunk.text === 'string') {
          soFar += chunk.text;
          options.onText(soFar);
        }
      }
      const final = (await result.data) as { data?: AiAnswer } & Partial<AiAnswer>;
      options.validateConsent?.();
      const answer = (final.data ?? final) as AiAnswer;
      if (answer && typeof answer.answer === 'string') return answer;
    } catch (error) {
      // שגיאה אמיתית מהשרת (מכסה, הרשאה, עומס) מוצגת כמו שהיא; רק כשההזרמה עצמה לא נתמכת עוברים לקריאה רגילה
      const code = (error as { code?: string })?.code;
      // The server may already have accepted the request. Never replay an
      // ambiguous streaming failure: a replay can consume another quota slot.
      if (code && code.startsWith('functions/')) throw error;
      throw error;
    }
  }
  options.validateConsent?.();
  const result = await call(payload);
  options.validateConsent?.();
  return result.data;
}

export async function loadAiQuota(): Promise<{ remaining: number; limit: number }> {
  const call = httpsCallable<unknown, { remaining: number; limit: number }>(functions(), 'aiQuota');
  return (await call(sessionPayload())).data;
}

/** הודעת שגיאה בעברית מתוך תשובת השרת. */
export function describeAiError(error: unknown): string {
  const e = error as { code?: string; message?: string };
  const known = ['functions/permission-denied', 'functions/resource-exhausted', 'functions/failed-precondition', 'functions/unavailable', 'functions/invalid-argument'];
  if (e?.code && known.includes(e.code) && e.message) return e.message;
  if (e?.code === 'functions/deadline-exceeded') return 'התשובה לקחה יותר מדי זמן. אפשר לנסות שוב, או לשאול שאלה ממוקדת יותר.';
  return 'לא הצלחנו לקבל תשובה. יש לבדוק את החיבור ולנסות שוב.';
}

/** האם יש למשתמש גישת AI (לפי המפתחות האישיים). */
export function useAiAccess(uid: string, offlineOnly = false): boolean {
  return useAiFeatureAccess(uid, offlineOnly, 'enabled');
}

export function useAiActionAccess(uid: string, offlineOnly = false): boolean {
  return useAiFeatureAccess(uid, offlineOnly, 'actionsEnabled');
}

function useAiFeatureAccess(uid: string, offlineOnly: boolean, field: 'enabled' | 'actionsEnabled'): boolean {
  const [access, setAccess] = useState<{ uid: string; allowed: boolean } | null>(null);
  useEffect(() => {
    if (!AI_SUPPORTED || offlineOnly) return undefined;
    return onSnapshot(
      doc(db, 'aiAccess', uid),
      (snap) => setAccess({ uid, allowed: snap.exists() && snap.data()?.personal === true && snap.data()?.[field] === true }),
      () => setAccess({ uid, allowed: false }),
    );
  }, [uid, offlineOnly, field]);
  const transient=useSessionProviders(uid);
  return AI_SUPPORTED && !offlineOnly && (transient.length>0 || (access?.uid === uid && access.allowed));
}

const chatsCollection = (uid: string) => collection(db, 'users', uid, 'aiChats');
const archiveKey = (uid: string) => `ff.ai.archive.v1.${uid}`;
const archiveEvent = 'ff-ai-archive-changed';
export type StoredAiChat = AiChat & { local?: true };

function readArchive(uid: string): AiChat[] {
  const raw = privateStorage.getItem(archiveKey(uid));
  if (!raw) return [];
  const items: unknown = JSON.parse(raw);
  if (!Array.isArray(items)) throw new Error('Invalid AI archive');
  return items as AiChat[];
}
function writeArchive(uid: string, chats: AiChat[]) {
  privateStorage.setItem(archiveKey(uid), JSON.stringify(chats));
  window.dispatchEvent(new Event(archiveEvent));
}

/** Serialize writes within a device so simultaneous answers cannot evict one another. */
const queues = new Map<string, Promise<unknown>>();
function serialize(uid: string, work: () => Promise<void>): Promise<void> {
  const result = (queues.get(uid) ?? Promise.resolve()).catch(() => undefined).then(work);
  queues.set(uid, result);
  return result;
}

export function subscribeAiChats(uid: string, onChange: (chats: StoredAiChat[]) => void, onError: () => void): Unsubscribe {
  let cloud: AiChat[] = [];
  const publish = () => {
    try {
      const local = readArchive(uid).filter(c => !cloud.some(s => s.id === c.id));
      onChange([...cloud, ...local.map(c => ({ ...c, local: true as const }))].sort((a,b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)));
    } catch { onChange(cloud); onError(); }
  };
  window.addEventListener(archiveEvent, publish);
  window.addEventListener('storage', publish);
  publish();
  const stop = onSnapshot(
    chatsCollection(uid),
    (snap) => {
      cloud = snap.docs.map((d) => ({ ...(d.data() as AiChat), id: d.id }));
      publish();
    },
    () => onError(),
  );
  return () => { stop(); window.removeEventListener(archiveEvent, publish); window.removeEventListener('storage', publish); };
}

export function saveAiChat(uid: string, chat: AiChat): Promise<void> {
  return serialize(uid, async () => {
    const { id, title, pinned, messages, createdAt, updatedAt } = chat;
    const clean: AiChat = { id, title, pinned, messages: messages.slice(-MAX_CHAT_MESSAGES), createdAt, updatedAt };
    const archive = readArchive(uid);
    const snapshot = await getDocsFromServer(chatsCollection(uid));
    const existing = snapshot.docs.map(d => ({ ...(d.data() as AiChat), id: d.id }));
    const { cloud, local } = splitChatHistory([...existing, clean]);
    // Make the archive durable before removing any cloud copy. If storage is
    // full or blocked, no destructive cloud write is attempted.
    const nextArchive = new Map(archive.map(c => [c.id, c]));
    for (const c of local) nextArchive.set(c.id, c);
    if (local.length) writeArchive(uid, [...nextArchive.values()]);
    const batch = writeBatch(db);
    if (cloud.some(c => c.id === id)) batch.set(doc(chatsCollection(uid), id), clean);
    for (const c of local) if (existing.some(e => e.id === c.id)) batch.delete(doc(chatsCollection(uid), c.id));
    await batch.commit();
    // A reopened old conversation is promoted to the cloud when answered.
    for (const c of cloud) nextArchive.delete(c.id);
    if (archive.length || local.length) writeArchive(uid, [...nextArchive.values()]);
  });
}

export function deleteAiChat(uid: string, id: string): Promise<void> {
  return serialize(uid, async () => {
    const archive = readArchive(uid);
    if (archive.some(c => c.id === id)) {
      writeArchive(uid, archive.filter(c => c.id !== id));
    }
    await deleteDoc(doc(chatsCollection(uid), id));
  });
}

export function toggleAiChatPin(uid: string, chat: StoredAiChat): Promise<void> {
  if (!chat.local) return saveAiChat(uid, { ...chat, pinned: !chat.pinned });
  return serialize(uid, async () => {
    writeArchive(uid, readArchive(uid).map(c => c.id === chat.id ? { ...c, pinned: !c.pinned } : c));
  });
}
