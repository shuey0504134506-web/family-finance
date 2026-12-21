import { useLang } from '../../../src/i18n/useLang';
import { useState, type FormEvent } from 'react';
import { Field } from '../../../src/components/Field';
import { isValidEmail } from '../../../src/features/auth/validation';
import { useController } from './useController';
import { useAction, fail } from './entryActions';

export function OnlineLogin() {
  useLang();
  const c = useController();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const a = useAction();
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!isValidEmail(email)) return a.setError('יש להזין כתובת מייל תקינה');
    if (!password) return a.setError('יש להזין סיסמה');
    void a.run(() => c.firstOnlineLogin(email, password));
  }
  return (
    <form onSubmit={submit} noValidate>
      <header className="auth-header">
        <h1>כניסה לחשבון מקוון</h1>
        <p className="muted">
          נדרש חיבור לאינטרנט בפעם הראשונה במחשב הזה. אחר כך אפשר להיכנס גם בלי חיבור, עם אותה סיסמה.
        </p>
      </header>
      <div className="card form-card">
        <Field
          label="כתובת מייל"
          type="email"
          dir="ltr"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="סיסמה"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {a.error && (
          <div className="form-error" role="alert">
            {a.error}
          </div>
        )}
        <button type="submit" className="btn btn-primary" disabled={a.busy}>
          {a.busy ? 'מתחבר ומוריד נתונים…' : 'כניסה'}
        </button>
      </div>
      <p className="auth-footer-link">
        <ResetPassword email={email} />
      </p>
    </form>
  );
}

function ResetPassword({ email }: { email: string }) {
  useLang();
  const [msg, setMsg] = useState('');
  const c = useController();
  return (
    <>
      <button
        type="button"
        className="link-btn"
        onClick={() => {
          if (!isValidEmail(email)) return setMsg('יש להזין כתובת מייל');
          void c.sendReset(email).then(
            () => setMsg('נשלח מייל לאיפוס סיסמה.'),
            (e) => setMsg(fail(e)),
          );
        }}
      >
        שכחתי סיסמה
      </button>
      {msg && (
        <span className="muted small" role="status">
          {' '}
          {msg}
        </span>
      )}
    </>
  );
}
