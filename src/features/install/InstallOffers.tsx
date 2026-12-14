import { useSyncNotice } from '../sync/SyncNotice';
import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { NotificationDialog } from '../notifications/NotificationDialog';
import { nextMonth, snoozed } from '../notifications/snooze';
import { Modal } from '../../components/Modal';
import { detectDevice, installerFor } from '../../domain/device';
import { pickInstaller, RELEASES_API, RELEASES_PAGE, type ReleaseInfo } from '../../domain/releases';
import { useIsWide } from '../../hooks/useIsWide';
import { isInstalledApp, onInstallPromptChange, promptInstall } from '../../native/installPrompt';

const REMINDER_KEY = 'ff.installOffer';
let backupPreference: string | null = null;

function preference() {
  try { return localStorage.getItem(REMINDER_KEY) ?? backupPreference; }
  catch { return backupPreference; }
}

function remember(value: string) {
  backupPreference = value;
  try { localStorage.setItem(REMINDER_KEY, value); } catch { /* Keep the preference for this session. */ }
}

function useOptions() {
  const [installed, setInstalled] = useState(isInstalledApp);
  useEffect(() => onInstallPromptChange(() => setInstalled(isInstalledApp())), []);
  const kind = detectDevice(navigator);
  const native = Capacitor.isNativePlatform() || !!window.desktopUpdate;
  return { kind, web: !native && !installed, installer: native ? null : installerFor(kind) };
}

export function InstallOfferButton({ header = false, landing = false }: { header?: boolean; landing?: boolean }) {
  const options = useOptions();
  const wide = useIsWide();
  const [open, setOpen] = useState(false);
  if ((!options.web && !options.installer) || (header && !wide)) return null;
  return <>
    <button type="button" className={header ? 'icon-btn' : landing ? 'btn btn-secondary landing-download' : 'btn btn-secondary'} aria-label="הורדה והתקנה" onClick={() => setOpen(true)}>
      {(header || landing) && <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" /></svg>}
      {!header && <span>הורדה והתקנה</span>}
    </button>
    {open && <InstallDialog options={options} onClose={() => setOpen(false)} />}
  </>;
}

function InstallDialog({ options, onClose, reminder }: { options: ReturnType<typeof useOptions>; onClose: () => void; reminder?: () => void }) {
  const { kind, installer } = options;
  const [showHow, setShowHow] = useState(false);
  const [web, setWeb] = useState(options.web);
  const [href, setHref] = useState(RELEASES_PAGE);

  useEffect(() => {
    if (!installer) return;
    const controller = new AbortController();
    void fetch(RELEASES_API, { signal: controller.signal })
      .then(async response => response.ok ? pickInstaller(await response.json() as ReleaseInfo[], installer) : null)
      .then(url => { if (url) setHref(url); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [installer]);

  async function installWeb() {
    try {
      if (await promptInstall()) {
        setWeb(false);
        setShowHow(false);
        return;
      }
    } catch { /* Show browser instructions when prompting fails. */ }
    setShowHow(true);
  }

  const content = (
    <div className="stack">
      {web && options.web && <div className="install-option">
        <button type="button" className="btn btn-primary" onClick={() => void installWeb()}>
          <span>התקנת אפליקציית הווב</span>
          <span className="install-recommended">מומלץ</span>
        </button>
        <p className="muted">פותחים ממסך הבית או משולחן העבודה, בלי להוריד קובץ התקנה.</p>
      </div>}
      {showHow && <p role="status">{kind === 'ios'
        ? 'ב־Safari פותחים את תפריט השיתוף ובוחרים „הוספה למסך הבית”.'
        : kind === 'mac'
          ? 'ב־Safari בוחרים „קובץ” ואז „הוספה ל־Dock”. ב־Chrome לוחצים על סמל ההתקנה בשורת הכתובת.'
          : 'בתפריט הדפדפן בוחרים „התקנת אפליקציה” או „הוספה למסך הבית”.'}</p>}
      {installer && <div className="install-option">
        <a className="btn btn-secondary" href={href} onClick={onClose}>
          {installer === 'windows' ? 'הורדת התוכנה ל־Windows' : 'הורדת האפליקציה ל־Android'}
        </a>
        <p className="muted">ההורדה מיועדת למי שרוצה לנהל חשבון לא מקוון שנשמר רק במכשיר.</p>
      </div>}
      {reminder ? <>
        <button type="button" className="btn btn-secondary" onClick={reminder}>אל תציג שוב</button>
      </> : <button type="button" className="btn btn-secondary" onClick={onClose}>סגירה</button>}
    </div>
  );
  return createPortal(reminder
    ? <NotificationDialog title="הורדה והתקנה" uid="device" ids={['install']} onClose={onClose} onLater={onClose}>{content}</NotificationDialog>
    : <Modal title="הורדה והתקנה" onClose={onClose}>{content}</Modal>, document.body);
}

export function InstallReminder() {
  const options = useOptions();
  const { pathname } = useLocation();
  const { record } = useSyncNotice();
  const [offer, setOffer] = useState(false);
  const eligible = options.web || options.installer !== null;
  const home = /^\/(household|business(?:\.[^/]+)?)\/?$/.test(pathname);
  useEffect(() => {
    if (!eligible || !home) return;
    function check() {
      if (document.visibilityState !== 'visible' || document.querySelector('[aria-modal="true"]')) return;
      const current = preference();
      if (current === 'never' || snoozed('device', 'install')) return;
      const now = Date.now();
      if (Number(current) > now) return;
      remember(String(nextMonth(now)));
      record('אפשר להתקין את האפליקציה במסך אודות.', 'install');
      setOffer(true);
    }
    const delay = window.setTimeout(check, 3000);
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(delay);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [eligible, home, record]);
  if (!offer || !eligible || !home) return null;
  return <InstallDialog options={options} onClose={() => { remember(String(nextMonth(Date.now()))); setOffer(false); }}
    reminder={() => { remember('never'); setOffer(false); }} />;
}
