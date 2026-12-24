import { privateStorage } from '../../services/devicePrivacy';
import { useRef, useEffect, useState } from 'react';
import { collection, doc, setDoc } from 'firebase/firestore';
import { onSnapshot } from '../../firebase/cacheFirst';
import { db } from '../../firebase/config';
import { subscribeApproval } from '../../services/approvalService';
import { subscribeMyMessages } from '../../services/messageService';
import { type Notice, type Flags, type Flag } from './notificationContext';

export function useNotificationInbox(uid: string, reportFailure: (message: string) => void) {
  const [admin, setAdmin] = useState<Notice[]>([]);
  const [replies, setReplies] = useState<Notice[]>([]);
  const [events, setEvents] = useState<Notice[]>([]);
  const [flagsReady, setFlagsReady] = useState(false);
  const storageKey = 'ff.notifications.flags.' + uid;
  const [localFlags, setLocalFlags] = useState<Record<string, Flags>>(() => {
    try {
      return JSON.parse(privateStorage.getItem(storageKey) ?? '{}') ?? {};
    } catch {
      return {};
    }
  });
  const [cloudFlags, setFlags] = useState<Record<string, Flags>>({});
  const flags = { ...cloudFlags };
  for (const [id, value] of Object.entries(localFlags)) flags[id] = { ...flags[id], ...value };
  const latest = useRef(localFlags);
  useEffect(() => {
    const stopApproval = subscribeApproval(
      uid,
      ({ notices, state }) =>
        setAdmin(
          notices.map((n) => ({
            id: 'admin-' + n.id,
            title: n.title || 'הודעה מהמנהל',
            body: n.text,
            file: n.file,
            links: n.links,
            survey: state === 'approved' ? n.survey : undefined,
            date: n.createdAt ?? 0,
            admin: true,
            reply: true,
            popup: true,
          })),
        ),
      () => setAdmin([]),
    );
    const stopReplies = subscribeMyMessages(
      uid,
      (messages) =>
        setReplies(
          messages
            .filter((m) => m.reply)
            .map((m) => ({
              id: 'reply-' + m.id,
              title: 'תשובת המנהל לפנייה',
              body: m.reply,
              date: m.repliedAt ?? m.createdAt,
              admin: true,
              to: '/privacy',
            })),
        ),
      () => setReplies([]),
    );
    const stopFlags = onSnapshot(
      collection(db, 'users', uid, 'notificationState'),
      (snap) => {
        setFlagsReady(true);
        setFlags(Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as Flags])));
      },
      () => setFlagsReady(true),
    );
    const stopEvents = onSnapshot(
      collection(db, 'users', uid, 'notificationEvents'),
      (snap) => {
        setEvents(
          snap.docs.map((d) => ({
            ...(d.data() as Notice),
            id: d.id,
            update: undefined,
            links: undefined,
            survey: undefined,
          })),
        );
      },
      () => setEvents([]),
    );
    return () => {
      stopApproval();
      stopReplies();
      stopFlags();
      stopEvents();
    };
  }, [uid]);

  function mark(id: string, flag: Flag) {
    const updated = { ...latest.current, [id]: { ...latest.current[id], [flag]: true } };
    latest.current = updated;
    setLocalFlags(updated);
    try {
      privateStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      /* Storage unavailable. */
    }
    if (id.startsWith('update-') || id.startsWith('system-')) return;
    void setDoc(doc(db, 'users', uid, 'notificationState', id), { [flag]: true }, { merge: true }).catch(
      (error: { code?: string }) => {
        if (error.code !== 'permission-denied') reportFailure('לא ניתן לשמור את מצב ההתראה.');
      },
    );
  }

  return { admin, replies, events, flagsReady, flags, mark };
}
