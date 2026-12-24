import { PrivacyConsent } from '../../../src/features/privacy/PrivacyConsent';
import { PRIVACY_CONSENT_REQUIRED } from '../../../src/domain/privacyPolicy';
import { useMemo, useState, type FormEvent } from 'react';
import { Field } from '../../../src/components/Field';
import { DEFAULT_BUSINESS_ID } from '../../../src/domain/spaces';
import { LogoControl } from '../../../src/features/settings/LogoControl';
import { saveLogo } from '../../../src/services/logoService';
import { BusinessesFields } from '../../../src/features/auth/BusinessesFields';
import {
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  normalizePhone,
  validateSignup,
  type SignupValues,
} from '../../../src/features/auth/validation';
import { DesktopPrivacyBody } from './DesktopPrivacy';
import type { NewAccount } from './controller';
import { RecoveryEditor } from './RecoveryEditor';
import { useController } from './useController';
import { useAction, ph } from './entryActions';

export function Signup({ kind }: { kind: 'online' | 'offline' }) {
  const c = useController();
  const [values, setValues] = useState<SignupValues>({
    firstName: '',
    lastName: '',
    businessName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [extras, setExtras] = useState<string[]>([]);
  const [household, setHousehold] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const saveChosenLogo = () => {
    const me = c.getState().me;
    if (logo && me) saveLogo(me.uid, DEFAULT_BUSINESS_ID, logo).catch(() => undefined);
  };
  const [errors, setErrors] = useState<Partial<Record<keyof SignupValues, string>>>({});
  const [step, setStep] = useState<'details' | 'recovery'>('details');
  const a = useAction();
  const set = (f: keyof SignupValues) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [f]: e.target.value }));
  const offline = kind === 'offline';
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  const validate = useMemo(
    () => () => {
      if (!offline) return validateSignup(values);
      const found: Partial<Record<keyof SignupValues, string>> = {};
      if (!values.firstName.trim()) found.firstName = 'יש להזין שם פרטי';
      if (!values.lastName.trim()) found.lastName = 'יש להזין שם משפחה';
      if (values.email.trim() && !isValidEmail(values.email)) found.email = 'כתובת המייל אינה תקינה';
      if (values.password.length < MIN_PASSWORD_LENGTH)
        found.password = `הסיסמה חייבת להכיל לפחות ${MIN_PASSWORD_LENGTH} תווים`;
      if (values.confirmPassword !== values.password) found.confirmPassword = 'אימות הסיסמה אינו תואם';
      return found;
    },
    [offline, values],
  );

  const input = (): NewAccount & Record<string, unknown> => ({
    firstName: values.firstName,
    lastName: values.lastName,
    email: values.email,
    phone: offline ? '' : normalizePhone(values.phone),
    businessName: values.businessName,
    accountMode: 'both',
    privacyAccepted,
    extraBusinessNames: extras.map((n) => n.trim()).filter(Boolean),
    householdName: household.trim(),
  });

  function next(e: FormEvent) {
    e.preventDefault();
    if (!offline && !privacyAccepted) return a.setError(PRIVACY_CONSENT_REQUIRED);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (offline) setStep('recovery');
    else
      void a.run(async () => {
        await c.signUpOnline(input(), values.password);
        saveChosenLogo();
      });
  }

  if (step === 'recovery') {
    return (
      <>
        <header className="auth-header">
          <h1>שחזור סיסמה</h1>
          <p className="muted">
            חשבון מנותק לא נשמר בשום שרת, ולכן אם הסיסמה תישכח הדרך היחידה להיכנס היא לענות על שלוש שאלות שתקבעו
            עכשיו. כעבור זמן אפשר להחליף חלק מהן בשאלות מהפעולות שתרשמו.
          </p>
        </header>
        <RecoveryEditor
          derived={[]}
          submitLabel="יצירת החשבון"
          busy={a.busy}
          error={a.error}
          onSubmit={(qs, ans) =>
            void a.run(async () => {
              await c.signUpOffline(input(), values.password);
              await c.setRecovery(qs, ans);
              saveChosenLogo();
            })
          }
        />
        <p className="auth-footer-link">
          <button type="button" className="link-btn" onClick={() => setStep('details')}>
            חזרה לפרטים
          </button>
        </p>
      </>
    );
  }

  return (
    <form onSubmit={next} noValidate>
      <header className="auth-header">
        <h1>{offline ? 'יצירת חשבון מנותק' : 'יצירת חשבון מקוון'}</h1>
        <p className="muted">
          {offline
            ? ph('הנתונים נשמרים במחשב הזה בלבד, מוצפנים, ולעולם לא יסונכרנו, גם כשיש אינטרנט.')
            : 'הנתונים נשמרים במחשב ומסונכרנים לענן כשיש חיבור. נדרש אינטרנט ליצירה.'}
        </p>
      </header>
      <div className="card form-card form-grid">
        <Field
          label="שם פרטי"
          autoComplete="given-name"
          value={values.firstName}
          onChange={set('firstName')}
          error={errors.firstName}
        />
        <Field
          label="שם משפחה"
          autoComplete="family-name"
          value={values.lastName}
          onChange={set('lastName')}
          error={errors.lastName}
        />
        <Field
          label="שם העסק (לא חובה)"
          value={values.businessName}
          onChange={set('businessName')}
          error={errors.businessName}
        />
        <LogoControl data={logo} onChange={setLogo} />
        <BusinessesFields
          householdName={household}
          onHouseholdName={setHousehold}
          extras={extras}
          onExtras={setExtras}
        />
        {!offline && (
          <Field
            label="מספר טלפון"
            type="tel"
            dir="ltr"
            value={values.phone}
            onChange={set('phone')}
            error={errors.phone}
            hint="מוצג למנהל האפליקציה בלבד"
          />
        )}
        <Field
          label={offline ? 'כתובת מייל (לא חובה)' : 'כתובת מייל'}
          type="email"
          dir="ltr"
          value={values.email}
          onChange={set('email')}
          error={errors.email}
        />
        <Field
          label="סיסמה"
          type="password"
          revealPassword
          dir="ltr"
          autoComplete="new-password"
          value={values.password}
          onChange={set('password')}
          error={errors.password}
          hint={`לפחות ${MIN_PASSWORD_LENGTH} תווים`}
        />
        <Field
          label="אימות סיסמה"
          type="password"
          revealPassword
          dir="ltr"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={set('confirmPassword')}
          error={errors.confirmPassword}
        />
        {!offline && (
          <PrivacyConsent
            checked={privacyAccepted}
            onChange={setPrivacyAccepted}
            policy={<DesktopPrivacyBody kind="online" showContactForm={false} />}
          />
        )}
        {a.error && (
          <div className="form-error" role="alert">
            {a.error}
          </div>
        )}
        <button type="submit" className="btn btn-primary" disabled={a.busy}>
          {a.busy ? 'יוצר חשבון…' : offline ? 'המשך לשאלות שחזור' : 'יצירת חשבון'}
        </button>
      </div>
    </form>
  );
}
