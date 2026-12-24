import { NoticeDownload } from '../admin/NoticeFile';
import { privateStorage } from '../../services/devicePrivacy';
import { useContext, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NotificationDialog } from './NotificationDialog';
import { NoticeLinks } from './NoticeLinks';
import { NoticePoll } from './NoticePoll';
import { snoozed } from './snooze';
import { tr } from '../../i18n/translate';
import { Context } from './notificationContext';
import { NotificationReply } from './NotificationReply';

export function NotificationPopup({ uid, email, now }: { now: number; uid: string; email: string | null }) {
  const { items, flags, mark } = useContext(Context);
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!/^#(shopping-|task-|debt-)tel_[a-f0-9]{32}$/.test(hash)) return;
    const reveal = () => {
      const node = document.getElementById(hash.slice(1));
      if (!node) return false;
      node.scrollIntoView({ block: 'center' });
      node.animate?.([{ outline: '2px solid currentColor' }, { outline: '2px solid transparent' }], {
        duration: 2400,
      });
      return true;
    };
    if (reveal()) return;
    const obs = new MutationObserver(() => {
      if (reveal()) obs.disconnect();
    });
    obs.observe(document.body, { subtree: true, childList: true });
    const timer = setTimeout(() => obs.disconnect(), 10000);
    return () => {
      clearTimeout(timer);
      obs.disconnect();
    };
  }, [pathname, hash]);
  const [, refresh] = useState(0);
  let seen: string | null = null;
  try {
    seen = privateStorage.getItem('ff.notice.seen.' + uid);
  } catch {
    /* storage unavailable */
  }
  const next = [...items]
    .reverse()
    .find(
      (n) =>
        n.popup &&
        !flags[n.id]?.shown &&
        !snoozed(uid, n.reminderKey ?? n.id, now) &&
        (!n.reply || seen !== n.id.slice(6)),
    );
  if (!next || /\/(edit|add|new|admin|notifications)(\/|$)/.test(pathname)) return null;
  function close() {
    if (!next) return;
    mark(next.id, 'shown');
  }
  return (
    <NotificationDialog
      key={next.id}
      title={next.phoneDraft ? tr('פעולה מהטלפון ממתינה להשלמה') : next.title}
      onClose={close}
      uid={uid}
      ids={[next.reminderKey ?? next.id]}
      onLater={() => refresh((n) => n + 1)}
    >
      <p className="notification-body">{next.body}</p>
      {next.file && <NoticeDownload file={next.file} />}
      {next.links && <NoticeLinks links={next.links} onOpen={close} />}
      {next.survey && <NoticePoll uid={uid} survey={next.survey} />}
      {next.phoneDraft && (
        <Link className="btn btn-primary" to={'/notifications#' + next.id} onClick={close}>
          השלמת הפעולה
        </Link>
      )}
      {next.reply && <NotificationReply key={uid + next.id} uid={uid} email={email} notice={next} />}
      {next.to && (
        <Link className="btn btn-primary" to={next.to} onClick={close}>
          פתיחה
        </Link>
      )}
    </NotificationDialog>
  );
}
