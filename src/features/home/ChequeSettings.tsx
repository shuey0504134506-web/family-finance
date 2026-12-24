import { Link } from 'react-router-dom';

import { useMode } from '../../hooks/useCheques';
import { saveChequeMode } from '../../services/cheques';
import { useReadyAuth } from '../auth/AuthContext';
import { useSpaces } from '../spaces/SpacesContext';
import { useSyncNotice } from '../sync/SyncNotice';

export function ChequeSettings() {
  const { user } = useReadyAuth();
  const mode = useMode(user.uid);
  const { spaces, nameOf } = useSpaces();
  const { reportFailure } = useSyncNotice();
  return (
    <section className="stack">
      <div className="segmented">
        {(
          [
            ['immediate', 'רישום מיידי'],
            ['automatic', 'בתאריך הפירעון'],
            ['manual', 'אישור ידני'],
          ] as const
        ).map(([key, name]) => (
          <button
            type="button"
            key={key}
            disabled={!mode}
            aria-pressed={mode === key}
            onClick={() => {
              if (key === mode) return;
              if (
                key === 'automatic' &&
                !window.confirm('להפעיל רישום אוטומטי בכל המרחבים, כולל צ׳קים שמועד הפירעון שלהם כבר עבר?')
              )
                return;
              void saveChequeMode(user.uid, key).catch(() => reportFailure('שמירת ההגדרה נכשלה.'));
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="setup-tip">
        {mode === 'immediate'
          ? 'צ׳קים חדשים יירשמו מיד בתאריך הפעולה, כמו באשראי. אישור הפירעון יסיים את המעקב בלי לרשום אותם שוב.'
          : mode === 'automatic'
            ? 'בפתיחת האפליקציה צ׳קים שהגיע מועד פירעונם נרשמים לפי התאריך שנקבע, ללא אימות מול הבנק.'
            : 'הצ׳ק יירשם רק כשתאשרו שנפרע. אפשר לעדכן את המועד לפני האישור.'}
      </p>
      {spaces.map((s) => (
        <Link className="btn btn-secondary" key={s.key} to={'/' + s.key + '/future?checks=1'}>
          תאריכי פירעון צ׳קים · {nameOf(s)}
        </Link>
      ))}
    </section>
  );
}
