import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { detectDevice, installerFor } from '../domain/device';
import { pickInstaller, RELEASES_API, RELEASES_PAGE, type ReleaseInfo } from '../domain/releases';
import { isInstalledApp, promptInstall } from '../native/installPrompt';
import { Modal } from './Modal';

export function AppDownloads({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);

  if (Capacitor.isNativePlatform() || window.desktopUpdate) return null;

  return <>
    <button
      type="button"
      className={compact ? 'btn btn-secondary app-downloads-compact' : 'icon-btn app-downloads-header'}
      aria-label="אפשרויות הורדה והתקנה"
      aria-haspopup="dialog"
      onClick={() => setOpen(true)}
    >
      {compact ? 'הורדה והתקנה' : (
        <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
        </svg>
      )}
    </button>
    {open && createPortal(<DownloadOptions onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function DownloadOptions({ onClose }: { onClose: () => void }) {
  const kind = detectDevice(navigator);
  const installer = installerFor(kind);
  const webInstalled = isInstalledApp();
  const showWindows = webInstalled || installer === 'windows';
  const showAndroid = webInstalled || installer === 'android';
  const [releases, setReleases] = useState<ReleaseInfo[] | null>(null);
  const [installing, setInstalling] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    if (!showWindows && !showAndroid) return;
    const controller = new AbortController();
    fetch(RELEASES_API, { signal: controller.signal })
      .then(async response => {
        if (response.ok) setReleases(await response.json() as ReleaseInfo[]);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [showWindows, showAndroid]);

  const windows = showWindows && releases ? pickInstaller(releases, 'windows') : null;
  const android = showAndroid && releases ? pickInstaller(releases, 'android') : null;

  async function installWebApp() {
    setInstalling(true);
    try {
      if (await promptInstall()) {
        onClose();
        return;
      }
      setShowInstructions(true);
    } catch {
      setShowInstructions(true);
    } finally {
      setInstalling(false);
    }
  }

  return <Modal title="אפשרויות הורדה והתקנה" onClose={onClose}>
    <div className="stack">
      {!webInstalled && <button type="button" className="btn btn-primary" disabled={installing} onClick={() => void installWebApp()}>
        התקנת האתר כאפליקציה
      </button>}
      {showInstructions && <p role="status">
        {kind === 'ios'
          ? 'באייפון ובאייפד: לוחצים על כפתור השיתוף בדפדפן Safari ובוחרים "הוספה למסך הבית".'
          : kind === 'mac'
            ? 'במק: ב-Safari בוחרים "קובץ" ואז "הוספה ל-Dock". ב-Chrome לוחצים על סמל ההתקנה בשורת הכתובת.'
            : 'בדפדפן: לוחצים על סמל ההתקנה בשורת הכתובת, או בתפריט הדפדפן בוחרים "התקנת אפליקציה".'}
      </p>}
      {windows && <a className="btn btn-secondary" href={windows}>הורדת התוכנה ל-Windows</a>}
      {android && <a className="btn btn-secondary" href={android}>הורדת האפליקציה לאנדרואיד (APK)</a>}
      {((showWindows && !windows) || (showAndroid && !android)) &&
        <a className="btn btn-secondary" href={RELEASES_PAGE} target="_blank" rel="noopener noreferrer">פתיחת דף ההורדות ב-GitHub</a>}
      <button type="button" className="btn btn-secondary" onClick={onClose}>סגירה</button>
    </div>
  </Modal>;
}
