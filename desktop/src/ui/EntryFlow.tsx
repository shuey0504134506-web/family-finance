import { useLang } from '../../../src/i18n/useLang';
import { useState } from 'react';
import { AuthShell } from '../../../src/components/AuthShell';
import { PRIVACY_LABEL_FULL } from '../../../src/features/privacy/privacyLabel';
import { DesktopPrivacyBody } from './DesktopPrivacy';
import { ChevronRight } from '../../../src/components/icons';
import { useUi } from './useController';
import { type View } from './entryActions';
import { Unlock, Recover, RemoveAccount } from './LocalAccountAccess';
import { OnlineLogin } from './OnlineLogin';
import { Signup } from './Signup';
import { AccountList } from './AccountList';

/** מסך הכניסה של התוכנה: לוח צד עם המותג, ובצד השני הטופס. */
export function EntryFlow() {
  useLang();
  const ui = useUi();
  const [view, setView] = useState<View>({ name: 'list' });
  const back = () => setView({ name: 'list' });

  return (
    <AuthShell
      width={480}
      scroll={
        view.name === 'privacy' ||
        view.name === 'signup-offline' ||
        view.name === 'signup-online' ||
        view.name === 'recover'
      }
    >
      <div className="entry-panel">
        {view.name !== 'list' && (
          <button type="button" className="entry-back" onClick={back}>
            <ChevronRight />
            חזור
          </button>
        )}
        {view.name === 'list' && <AccountList accounts={ui.accounts} online={ui.online} go={setView} />}
        {view.name === 'unlock' && <Unlock account={view.account} go={setView} />}
        {view.name === 'recover' && <Recover account={view.account} />}
        {view.name === 'online-login' && <OnlineLogin />}
        {view.name === 'signup-online' && <Signup kind="online" />}
        {view.name === 'signup-offline' && <Signup kind="offline" />}
        {view.name === 'remove' && <RemoveAccount account={view.account} back={back} />}
        {view.name === 'privacy' && <DesktopPrivacyBody kind={null} />}
        {view.name !== 'privacy' && (
          <p className="auth-footer-link">
            <button type="button" className="link-btn" onClick={() => setView({ name: 'privacy' })}>
              {PRIVACY_LABEL_FULL}
            </button>
          </p>
        )}
      </div>
    </AuthShell>
  );
}
