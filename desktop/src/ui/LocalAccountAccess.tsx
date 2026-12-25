import { useEffect, useState, type FormEvent } from 'react';
import { Field } from '../../../src/components/Field';
import { MIN_PASSWORD_LENGTH } from '../../../src/features/auth/validation';
import { WrongPassword, type AccountMeta } from '../core/session';
import type { RecoveryQuestion } from '../core/recovery';
import { useController } from './useController';
import { type View, useAction, ph } from './entryActions';

export function Unlock({ account, go }: { account: AccountMeta; go: (v: View) => void }) {
  const c = useController();
  const [password, setPassword] = useState('');
  const a = useAction();
  const [hasQuestions, setHasQuestions] = useState<boolean | null>(null);
  useEffect(() => {
    void c.recoveryQuestions(account.id).then((q) => setHasQuestions(q !== null));
  }, [c, account.id]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return a.setError('יש להזין סיסמה');
    void a.run(() => c.unlock(account.id, password));
  }
  return (
    <form onSubmit={submit} noValidate>
      <header className="auth-header">
        <h1>שלום {account.displayName || ''}</h1>
        <p className="muted">
          {account.kind === 'offline' ? ph('חשבון מנותק: הנתונים נמצאים במחשב הזה בלבד.') : account.email}
        </p>
      </header>
      <div className="card form-card">
        <Field
          label="סיסמה"
          type="password"
          dir="ltr"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={a.error}
        />
        <button type="submit" className="btn btn-primary" disabled={a.busy}>
          {a.busy ? 'פותח…' : 'כניסה'}
        </button>
      </div>
      <p className="auth-footer-link">
        {hasQuestions ? (
          <button type="button" className="link-btn" onClick={() => go({ name: 'recover', account })}>
            שכחתי סיסמה, שחזור בעזרת שאלות
          </button>
        ) : hasQuestions === false && account.kind === 'offline' ? (
          <span className="muted small">לא הוגדרו שאלות שחזור לחשבון הזה, ולכן אי אפשר לשחזר סיסמה.</span>
        ) : null}
      </p>
      <p className="auth-footer-link">
        <button type="button" className="link-btn" onClick={() => go({ name: 'remove', account })}>
          {ph('הסרת החשבון מהמחשב')}
        </button>
      </p>
    </form>
  );
}

export function Recover({ account }: { account: AccountMeta }) {
  const c = useController();
  const [questions, setQuestions] = useState<RecoveryQuestion[] | null>(null);
  const [answers, setAnswers] = useState<string[]>(['', '', '']);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const a = useAction();
  useEffect(() => {
    void c.recoveryQuestions(account.id).then(setQuestions);
  }, [c, account.id]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pw.length < MIN_PASSWORD_LENGTH)
      return a.setError(`הסיסמה החדשה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`);
    if (pw !== pw2) return a.setError('אימות הסיסמה אינו תואם');
    void a.run(async () => {
      try {
        await c.recover(account.id, answers, pw);
      } catch (err) {
        if (err instanceof WrongPassword) throw Object.assign(new Error('x'), { code: 'recovery/wrong' });
        throw err;
      }
    });
  }
  if (!questions) return <p className="muted">טוען…</p>;
  return (
    <form onSubmit={submit} noValidate>
      <header className="auth-header">
        <h1>שחזור סיסמה</h1>
        <p className="muted">יש לענות נכון על שלוש השאלות, ואז לקבוע סיסמה חדשה. הנתונים נשמרים כמו שהם.</p>
      </header>
      <div className="card form-card">
        {questions.map((q, i) => (
          <Field
            key={i}
            label={q.text}
            value={answers[i]}
            autoComplete="off"
            onChange={(e) => setAnswers((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))}
          />
        ))}
        <Field
          label="סיסמה חדשה"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          hint={`לפחות ${MIN_PASSWORD_LENGTH} תווים`}
        />
        <Field
          label="אימות סיסמה חדשה"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
        />
        {a.error && (
          <div className="form-error" role="alert">
            {a.error === 'אירעה שגיאה לא צפויה. יש לנסות שוב.'
              ? 'אחת או יותר מהתשובות שגויה. אפשר לנסות שוב.'
              : a.error}
          </div>
        )}
        <button type="submit" className="btn btn-primary" disabled={a.busy}>
          {a.busy ? 'משחזר…' : 'שחזור וקביעת סיסמה'}
        </button>
      </div>
    </form>
  );
}

export function RemoveAccount({ account, back }: { account: AccountMeta; back: () => void }) {
  const c = useController();
  const [text, setText] = useState('');
  const a = useAction();
  const [password, setPassword] = useState('');
  const word = 'מחיקה';
  return (
    <>
      <header className="auth-header">
        <h1>{ph('הסרת החשבון מהמחשב')}</h1>
        <p className="muted">
          {account.kind === 'offline'
            ? 'זה חשבון מנותק: אין לו עותק בשום מקום אחר. המחיקה סופית וכל הנתונים יאבדו.'
            : 'הקובץ המקומי יימחק. הנתונים שכבר סונכרנו נשארים בענן, אבל שינויים שעוד לא סונכרנו יאבדו. אם יש שינויים ממתינים, חזרו לחשבון ושמרו עותק מוצפן לפני ההסרה.'}
        </p>
      </header>
      <div className="card form-card">
        <Field
          label={`להקלדת "${word}" לאישור`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
        <Field
          label="סיסמת הנעילה המקומית (לא סיסמת הענן)"
          type="password"
          revealPassword
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        {a.error && (
          <div className="form-error" role="alert">
            {a.error}
          </div>
        )}
        <button
          type="button"
          className="btn btn-primary btn-danger"
          disabled={a.busy || text.trim() !== word || !password}
          onClick={() =>
            void a.run(async () => {
              await c.removeLocal(account.id, password);
              back();
            })
          }
        >
          הסרה סופית
        </button>
      </div>
    </>
  );
}
