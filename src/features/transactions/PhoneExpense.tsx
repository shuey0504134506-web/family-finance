import { requestPhoneTicket as call, type Ticket } from '../../services/phoneTicket';
import { reconcilePairingStatus } from './phonePairingStatus';
import { phoneDefaults } from '../../services/phoneDefaults';
import { useEffect, useState } from 'react';
import { isLocalAccount } from '../../services/localAccount';
import { useReadyAuth } from '../auth/AuthContext';
export { type PhoneDraft, PhoneCorrection } from './PhoneCorrection';

export function PhoneSettings({ uid }: { uid: string }) {
  return <PhoneExpense key={uid} uid={uid} />;
}
export function PhoneAccess() {
  const { user } = useReadyAuth();
  const allowed = !isLocalAccount(user);
  return allowed ? (
    <PhoneSettings key={user.uid} uid={user.uid} />
  ) : (
    <p role="status">הקו זמין בחשבון מקוון בלבד.</p>
  );
}
export function PhoneExpense({ uid }: { uid: string }) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const [consent, approve] = useState(false);
  const [phone, setPhone] = useState('');
  const [byCode, setByCode] = useState(false);
  const number = phone.replace(/[ ()-]/g, '').replace(/^\+972/, '0');
  const validNumber = /^0(?:[57]\d{8}|[23489]\d{7})$/.test(number);
  const direct = ticket?.directSupported && !byCode;
  const [allowLine, setAllowLine] = useState('');
  const [disconnect, setDisconnect] = useState('');
  useEffect(() => {
    if (busy) return;
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const r = await call(uid, { status: true });
        if (!active) return;
        notify('');
        setTicket((old) => reconcilePairingStatus(old, r, Date.now()));
        if (r.pending) timer = window.setTimeout(refresh, 7000);
      } catch {
        if (active) notify('לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.');
      }
    }
    if (!ticket) void refresh();
    else if (ticket.pending)
      timer = window.setTimeout(
        refresh,
        Math.min(7000, Math.max(500, (ticket.until ?? Date.now() + 7000) - Date.now())),
      );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [busy, ticket, uid]);
  async function request(
    mode: 'direct' | 'issue' | 'cancelCode' | 'disconnect' | 'refresh' | 'business',
    lineId?: string,
    businessAccess?: boolean,
  ) {
    if (busy) return;
    setBusy(true);
    notify('');
    try {
      if (mode === 'issue' || mode === 'direct') {
        const r = await call(uid, {
          consent,
          additional: true,
          defaults: phoneDefaults(),
          ...(mode === 'direct' ? { addNumber: number } : {}),
        });
        setTicket(r);
        approve(false);
        setPhone('');
      } else {
        if (mode === 'business') await call(uid, { lineId, businessAccess });
        if (mode === 'disconnect') await call(uid, { cancel: true, lineId: disconnect });
        if (mode === 'cancelCode') await call(uid, { cancelCode: true });
        const r = await call(uid, { status: true });
        setTicket((old) => reconcilePairingStatus(old, r, Date.now()));
        if (mode === 'disconnect') notify('המספר נותק והקוד בוטל.');
      }
      setAllowLine('');
      setDisconnect('');
    } catch {
      notify(
        mode === 'direct'
          ? 'לא ניתן לחבר את המספר כרגע. בדקו את המספר או נסו חיבור בקוד.'
          : mode === 'issue'
            ? 'לא ניתן להפיק קוד כעת.'
            : 'לא ניתן לבדוק את השיוך. בדקו את החיבור ואת הרשאת הפעולות בחשבון ונסו שוב.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <a className="btn btn-secondary" href="tel:0772293354">
        <bdi>077-229-3354</bdi>
      </a>
      <section className="stack" aria-live="polite">
        <h3 className="subhead">מספרים מחוברים</h3>
        {message ? <p role="status">{message}</p> : !ticket && <p>בודקים אילו מספרים מחוברים…</p>}
        {!ticket && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => void request('refresh')}
          >
            בדיקת השיוך
          </button>
        )}
        {ticket && !ticket.linked && <p className="muted">עדיין אין מספר מחובר לחשבון הזה.</p>}
        {ticket?.lines?.map((line) => (
          <div key={line.id} className="card stack">
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="chip tone-income">מחובר</span>
              <strong dir="ltr" translate="no">
                {line.phone?.replace(/^(0[0-9]{1,2})([0-9]{3})([0-9]{4})$/, '$1-$2-$3') ?? '•••-•••-' + line.last}
              </strong>
            </div>
            {!line.phone && <small>המספר המלא יוצג אחרי השיחה הבאה ממנו.</small>}
            {ticket?.guided &&
              line.businessAccess !== undefined &&
              (line.businessAccess ? (
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-secondary"
                  onClick={() => void request('business', line.id, false)}
                >
                  ביטול גישה לעסקים
                </button>
              ) : allowLine === line.id ? (
                <div className="stack">
                  <p>
                    מי שמתקשר מהמספר הזה יוכל לשמוע יתרות ותנועות ולהוסיף פעולות בכל העסקים בחשבון, כולל עסקים
                    שיתווספו בעתיד.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-primary"
                    onClick={() => void request('business', line.id, true)}
                  >
                    אישור גישה לעסקים
                  </button>
                  <button type="button" className="link-btn" onClick={() => setAllowLine('')}>
                    ביטול
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => setAllowLine(line.id)}
                >
                  גישה לעסקים מהמספר הזה
                </button>
              ))}
            {disconnect === line.id ? (
              <>
                <button
                  className="btn btn-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void request('disconnect')}
                >
                  אישור ניתוק המספר וביטול הקוד
                </button>
                <button className="link-btn" type="button" onClick={() => setDisconnect('')}>
                  ביטול
                </button>
              </>
            ) : (
              <button type="button" className="link-btn" disabled={busy} onClick={() => setDisconnect(line.id)}>
                ניתוק המספר
              </button>
            )}
          </div>
        ))}
      </section>
      <h3 className="subhead">{ticket?.linked ? 'חיבור מספר נוסף' : 'חיבור מספר טלפון'}</h3>
      {ticket?.transcription === false && (
        <p>התמלול האוטומטי אינו זמין כרגע. פעולות שדורשות פענוח של הקלטה ימתינו להשלמה בהתראות.</p>
      )}
      {!ticket && (
        <button type="button" className="btn btn-primary" disabled>
          הפקת קוד חד־פעמי
        </button>
      )}
      {ticket?.directLast ? (
        <div className="card stack" role="status">
          <strong>ממתינים לשיחה מהמספר שמסתיים בספרות</strong>
          <bdi dir="ltr">{ticket.directLast}</bdi>
          <p>חייגו מהמספר שהוספתם תוך חמש דקות עם זיהוי מתקשר גלוי. הקישו 1 לאישור החיבור.</p>
          <a className="btn btn-primary" href={'tel:' + ticket.did}>
            <bdi>{ticket.did}</bdi>
          </a>
        </div>
      ) : (
        <>
          {ticket?.directSupported && !ticket.pin && (
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setByCode(!byCode);
                approve(false);
                notify('');
              }}
            >
              {direct ? 'חיבור באמצעות קוד במקום מספר' : 'חיבור בהזנת מספר ללא קוד'}
            </button>
          )}
          {direct && !ticket?.pin ? (
            <div className="stack">
              <label>
                מספר הטלפון לחיבור
                <input
                  className="input"
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  autoComplete="off"
                  maxLength={24}
                  placeholder="050-1234567"
                  value={phone}
                  disabled={busy}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    approve(false);
                  }}
                />
              </label>
              {phone && !validNumber && <small>הזינו מספר ישראלי מלא כולל קידומת.</small>}
              <p>לאחר ההוספה חייגו מהמספר הזה לקו והקישו 1 לאישור. אין צורך בקוד.</p>
            </div>
          ) : (
            <p>
              הפיקו קוד כאן והתקשרו לקו מהמספר החדש עם זיהוי מתקשר גלוי. הקשת הקוד תחבר את המספר לחשבון הזה ותשאיר
              את שאר המספרים מחוברים.
            </p>
          )}
          {ticket?.pin ? (
            <div className="card stack" role="status">
              <strong
                style={{ fontSize: '1.35rem', textAlign: 'center', overflowWrap: 'anywhere' }}
                translate="no"
                dir="ltr"
              >
                {ticket.pin}
              </strong>
              <p>הקוד תקף לחמש דקות ולשימוש אחד. אל תשתפו אותו.</p>
            </div>
          ) : (
            ticket && (
              <>
                {ticket.pending && <p>בקשת חיבור חדשה תבטל את הקוד הקודם.</p>}
                <p>
                  {ticket.businessDefault
                    ? 'מספר חדש יקבל גישה למשק הבית ולכל העסקים בחשבון, גם לעסקים שיתווספו בהמשך. כל מי שמתקשר ממנו יוכל להוסיף פעולות ולשמוע יתרות ותנועות ללא קוד נוסף. אפשר לבטל גישה לעסקים לכל מספר בנפרד.'
                    : 'כל מי שמתקשר ממספר מחובר יוכל להוסיף פעולות ולשמוע את יתרת משק הבית והתנועות האחרונות ללא קוד נוסף.'}
                </p>
                {ticket.guided && ticket.directSupported && (
                  <p>מספר מחובר יוכל גם לשמוע קניות ומשימות פתוחות בחשבונות שהורשו לו.</p>
                )}
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={busy}
                    onChange={(e) => approve(e.target.checked)}
                  />
                  {ticket.transcription === false
                    ? 'אני מסכים לשמירת ההקלטות בימות המשיח לצורך השמעה והשלמת הפעולה באפליקציה. עותקים עשויים להישמר גם לאחר ביטול.'
                    : ticket.guided
                      ? 'אני מסכים לשמירת הקלטות בימות המשיח ולתמלול באמצעות Groq אחרי אישור בטלפון לצורך שמירה אוטומטית. עותקים עשויים להישמר גם לאחר ביטול.'
                      : 'אני מסכים להקלטה בימות המשיח לתמלול באמצעות Groq ולניתוח התמלול ושמות הקטגוריות באמצעות ספקי ה־AI של המערכת. עותקים עשויים להישמר גם לאחר ביטול.'}
                </label>
                {direct ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || !consent || !validNumber}
                    onClick={() => void request('direct')}
                  >
                    הוספת מספר ללא קוד
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || !consent}
                    onClick={() => void request('issue')}
                  >
                    {ticket.linked ? 'הפקת קוד למספר נוסף' : 'הפקת קוד חד־פעמי'}
                  </button>
                )}
              </>
            )
          )}
        </>
      )}
      {ticket?.pending && (
        <button type="button" className="link-btn" disabled={busy} onClick={() => void request('cancelCode')}>
          {ticket.directLast ? 'ביטול בקשת החיבור' : 'ביטול הקוד'}
        </button>
      )}
      {ticket && (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => void request('refresh')}
        >
          בדיקת השיוך
        </button>
      )}
      {ticket?.guided !== false ? (
        <ol style={{ paddingInlineStart: '1.3em' }}>
          <li>לאחר החיבור אפשר לחייג ממספר גלוי ולבחור פעולה מיד.</li>
          <li>
            להוספה הקישו 1. הזינו את הסכום, הקליטו את השם וסיימו בסולמית. להכנסה או להוצאה בחרו קטגוריה בהקשה לפי
            הרשימה שתושמע.
          </li>
          <li>
            {ticket?.transcription === false
              ? 'הקישו 1 לאישור. פתחו את ההתראות באפליקציה כדי להאזין להקלטה ולהשלים פרטים חסרים.'
              : 'הקישו 1 לאישור. אפשר לנתק מיד. הפעולה תישמר אוטומטית אחרי התמלול. אם חסר פרט או שהזיהוי אינו ברור, תקבלו הודעה להשלמה עם ההקלטות.'}
          </li>
          {ticket?.lines?.some((line) => line.businessAccess) && (
            <li>
              בתפריט הבחירה הקישו 1 למשק הבית או בחרו עסק לפי שמו. בתפריטים הקישו 0 להחלפת חשבון. היתרה המשולבת
              כוללת את משק הבית ואת העסקים שנכללים בסיכום.
            </li>
          )}
          <li>הקישו 2 ליתרת החודש בחשבון שנבחר, 3 להוצאות אחרונות או 4 להכנסות אחרונות.</li>
          {ticket?.directSupported && (
            <li>
              הקישו 5 לשמיעת רשימת הקניות או 6 למשימות פתוחות. במהלך ההשמעה הקישו 1 לחזרה, 2 לתפריט הראשי או 3
              לסיום.
            </li>
          )}
        </ol>
      ) : (
        <ol style={{ paddingInlineStart: '1.3em' }}>
          <li>לאחר החיבור אפשר לחייג ממספר גלוי ולבחור פעולה מיד.</li>
          <li>
            הקישו 1 להקלטה. אפשר לומר כמה פעולות בהקלטה אחת. למשל, הוצאתי 50 שקל במכולת במזומן בקטגוריה מזון
            ושילמתי 80 שקל בתחנת הדלק באשראי בקטגוריה תחבורה. בסיום הקישו סולמית (#).
          </li>
          <li>
            אמרו את שם הקטגוריה. אם לא ציינתם אמצעי תשלום, הקו ישתמש בברירת המחדל הרגילה שהגדרתם למשק הבית. אפשר
            לומר גם משימה להתקשר לבנק, חוב מצרכים לדוד שלוש ביצים, חוב כספי לדוד עשרה שקלים או תוסיף לרשימת קניות
            חלב, ביצים וגבינה.
          </li>
          <li>
            הקשיבו לתמלול ולפירוט. הקישו 1 פעם אחת לאישור כל הפעולות, 2 להקלטה מחדש או 3 לביטול. אם חסרים פרטים, 1
            ישמור את הפעולות המלאות וישלח רק את החסרות להשלמה במרכז ההודעות.
          </li>
        </ol>
      )}
    </div>
  );
}
