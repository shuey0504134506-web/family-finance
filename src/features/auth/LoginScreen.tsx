import {GoogleButton} from './GoogleButton';
import { auth } from '../../firebase/config';
import { chooseDevicePrivacy, isSharedDevice } from '../../services/devicePrivacy';
import { Capacitor } from '@capacitor/core';
import { AuthShell } from '../../components/AuthShell';
import { usePrivacyLabel } from '../privacy/privacyLabel';
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Field } from '../../components/Field';
import { describeError } from '../../services/authErrors';
import { forgetDeviceUser, readDeviceUser } from '../../services/deviceUser';
import { useAuth } from './AuthContext';
import { isValidEmail } from './validation';
import { useLang } from '../../i18n/useLang';

/**
 * כניסה. במכשיר שכבר השתמש בחשבון מוצג שם המשתמש ויש להקליד רק סיסמה.
 * (ההתחברות מבוססת מייל, וזהו "שם המשתמש" שהמכשיר זוכר.)
 */
export function LoginScreen() {
  useLang();
  const privacyLabel = usePrivacyLabel();
  const { login } = useAuth();
  const [remembered, setRemembered] = useState(() => readDeviceUser());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [privacyError, setPrivacyError] = useState(false);
  const shared = isSharedDevice();
  const submitting = useRef(false);

  const effectiveEmail = remembered ? remembered.email : email;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;

    if (!isValidEmail(effectiveEmail)) {
      setError('יש להזין כתובת מייל תקינה');
      return;
    }
    if (!password) {
      setError('יש להזין סיסמה');
      return;
    }

    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await login(effectiveEmail, password);
      // לאחר הצלחה, AuthContext מזהה את המשתמש והמסך מתחלף אוטומטית.
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function changeDeviceMode(enabled: boolean) {
    if (auth.currentUser || submitting.current) return;
    try {
      chooseDevicePrivacy(enabled);
      // Firebase Auth and Firestore choose persistence when the page starts.
      window.location.reload();
    } catch {
      setPrivacyError(true);
    }
  }

  function switchUser() {
    forgetDeviceUser();
    setRemembered(null);
    setPassword('');
    setError('');
  }

  return (
    <AuthShell>
      <div className="auth-column">
        <header className="auth-header">
          <h1>{import.meta.env.VITE_PHONE_ENTRY==='true' ? 'רישום הוצאה בטלפון' : remembered ? `שלום ${remembered.firstName}` : 'כניסה לחשבון'}</h1>
          {remembered ? (
            <p className="muted" dir="ltr">
              {remembered.email}
            </p>
          ) : (
            <p className="muted">יש להזין את כתובת המייל והסיסמה.</p>
          )}
        </header>

        <form className="card form-card" onSubmit={onSubmit} noValidate>
          {!remembered && (
            <Field
              label="כתובת מייל"
              type="email"
              inputMode="email"
              autoComplete="username"
              dir="ltr"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          )}
          <Field
            label="סיסמה"
            type="password"
            autoComplete="current-password"
            dir="ltr"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus={Boolean(remembered)}
          />

          {!Capacitor.isNativePlatform() && !window.desktopUpdate && <>
            <label className="check-row login-device-choice">
              <input type="checkbox" checked={shared} disabled={busy} onChange={event => changeDeviceMode(event.target.checked)} />
              <span>מכשיר משותף? אל תשמור את הכניסה שלי</span>
            </label>
            {shared && <p className="muted login-device-note">במכשיר משותף החיבור נשמר להפעלה בלבד. יש להמתין לסנכרון לפני סגירה.</p>}
            {privacyError && <p className="form-error" role="alert">לא ניתן לשנות את מצב המכשיר. יש לבדוק שהדפדפן מאפשר אחסון להפעלה.</p>}
          </>}
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'נכנס…' : 'כניסה'}
          </button>
        </form>
        <GoogleButton busy={busy} setBusy={setBusy}/>

        <p className="auth-footer-link auth-pill">
          <Link to="/forgot-password" state={{ email: effectiveEmail }}>
            שכחתי סיסמה
          </Link>
        </p>
        {remembered ? (
          <p className="auth-footer-link auth-pill">
            <button type="button" className="link-btn" onClick={switchUser}>
              כניסה עם משתמש אחר
            </button>
          </p>
        ) : null}
        <p className="auth-footer-link auth-pill">
          אין לך חשבון? <Link to="/signup">יצירת חשבון</Link>
        </p>
        {Capacitor.isNativePlatform() && <p className="auth-footer-link auth-pill">
          <button type="button" className="link-btn" onClick={() => window.location.assign(`${import.meta.env.BASE_URL}offline/index.html`)}>כניסה לחשבון לא מקוון</button>
        </p>}
        <p className="auth-footer-link auth-plain">
          <Link to="/privacy">{privacyLabel}</Link>
        </p>
      </div>
    </AuthShell>
  );
}
