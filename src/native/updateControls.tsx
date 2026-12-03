import { useEffect, useSyncExternalStore } from 'react';
import { useLang } from '../i18n/useLang';
import { translateText } from '../i18n/translate';
import { applyUpdate, canInstallUpdates, installDownloaded, readyVersion, updatePending, type UpdateInfo } from './appUpdate';

type RunnerState = 'idle' | 'busy' | 'failed' | 'permission' | 'ready';
interface Progress { key: string; state: RunnerState; percent: number | null }
let progress: Progress = { key: '', state: 'idle', percent: null };
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const snapshot = () => progress;
const keyOf = (info: UpdateInfo) => `${info.kind}:${info.version}`;

function publish(key: string, state: RunnerState, percent: number | null = null) {
  progress = { key, state, percent };
  listeners.forEach(listener => listener());
}

async function runUpdate(info: UpdateInfo): Promise<void> {
  // Download and native installation are shared by the popup, settings and notifications.
  if (progress.state === 'busy') return;
  const key = keyOf(info);
  publish(key, 'busy');
  try {
    const report = (percent: number) => publish(key, 'busy', percent);
    const result = info.kind === 'android' && readyVersion() === info.version
      ? await installDownloaded(info, report) : await applyUpdate(info, report);
    publish(key, result === 'needsPermission' ? 'permission' : result === 'ready' ? 'ready' : 'idle');
  } catch {
    publish(key, 'failed');
  }
}

export function useUpdateRunner(info: UpdateInfo | null) {
  const update = useSyncExternalStore(subscribe, snapshot, snapshot);
  const isCurrent = !!info && keyOf(info) === update.key;
  useEffect(() => {
    if (!info || info.kind !== 'android') return undefined;
    let active = true;
    const resume = async () => {
      if (updatePending() && await canInstallUpdates() && active && updatePending()) void runUpdate(info);
    };
    void resume();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void resume();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [info]);
  return {
    state: update.state === 'busy' || isCurrent ? update.state : 'idle' as const,
    percent: isCurrent ? update.percent : null,
    run: () => info ? runUpdate(info) : Promise.resolve(),
  };
}

const LEGACY_HE: Record<string, string> = {
  'Improved AI action capture, local parsing and batch confirmation.': 'שיפור רישום פעולות באמצעות AI, זיהוי מקומי ואישור פעולות מרובות.',
};

export function ReleaseChanges({ changes, changesEn }: { changes: readonly string[]; changesEn?: readonly string[] }) {
  const lang = useLang();
  const localized = lang === 'en' ? (changesEn?.length ? changesEn : changes.map(line => translateText(line, true))) : changes.map(line => LEGACY_HE[line] ?? line);
  if (!localized.length) return <p className="muted small">אין פירוט זמין לגרסה זו.</p>;
  return (
    <div>
      <strong>מה חדש בגרסה זו</strong>
      <ul className="about-list">
        {localized.map((change, index) => <li key={index} dir="auto" translate="no">{change}</li>)}
      </ul>
    </div>
  );
}

export function UpdateAction({ info, runner, onStart }: {
  info: UpdateInfo;
  runner: ReturnType<typeof useUpdateRunner>;
  onStart?: () => void;
}) {
  const { state, percent, run } = runner;
  const ready = info.kind === 'android' && readyVersion() === info.version;
  return <>
    <UpdateStatus state={state} percent={percent} />
    <button type="button" className="btn btn-primary" disabled={state === 'busy'} onClick={() => { onStart?.(); void run(); }}>
      {ready ? 'התקנה עכשיו' : 'עדכון עכשיו'}
    </button>
  </>;
}

/** הודעות המצב של ההורדה (התקדמות, אישור הרשאה, כישלון). */
function UpdateStatus({ state, percent }: { state: RunnerState; percent: number | null }) {
  return (
    <>
      {state === 'busy' ? <p role="status">{percent === null ? 'מוריד את העדכון…' : `מוריד את העדכון… ${percent}%`}</p> : null}
      {state === 'permission' ? (
        <p role="status">
          בפעם הראשונה צריך לאשר לאפליקציה להתקין עדכונים: במסך שנפתח מדליקים את המתג וחוזרים לכאן. ההורדה וההתקנה יתחילו לבד.
        </p>
      ) : null}
      {state === 'ready' ? (
        <p role="status">ההורדה הסתיימה. כשחוזרים לכאן לוחצים על "התקנה עכשיו" כדי לפתוח את מסך ההתקנה.</p>
      ) : null}
      {state === 'failed' ? (
        <p className="form-error" role="alert">
          העדכון נכשל. אפשר לנסות שוב, או להוריד את הגרסה החדשה ממסך האתר.
        </p>
      ) : null}
    </>
  );
}
