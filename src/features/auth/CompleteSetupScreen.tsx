import { PrivacyPolicyBody } from '../privacy/PrivacyScreen';
import { PrivacyConsent } from '../privacy/PrivacyConsent';
import { PRIVACY_CONSENT_REQUIRED } from '../../domain/privacyPolicy';
import { AuthShell } from '../../components/AuthShell';
import { useRef, useState, type FormEvent } from 'react';
import { Field } from '../../components/Field';
import { describeErrorWithCode } from '../../services/authErrors';
import { BusinessesFields } from './BusinessesFields';
import { isValidPhone, normalizePhone } from './validation';
import { useAuth } from './AuthContext';
import { useLang } from '../../i18n/useLang';

/**
 * מסך התאוששות: המשתמש נוצר ב-Firebase Authentication, אך יצירת רשומות
 * החשבון נקטעה (למשל נפל האינטרנט). ההשלמה בטוחה לשליחה חוזרת.
 */
export function CompleteSetupScreen() {
  useLang();
  const { state, completeSetup, signOutUser } = useAuth();
  const parts=state.status==='needsSetup'?state.user.displayName?.trim().split(/\s+/)??[]:[];
  const [firstName, setFirstName] = useState(parts[0]??'');
  const [lastName, setLastName] = useState(parts.slice(1).join(' '));
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [extraBusinesses, setExtraBusinesses] = useState<string[]>([]);
  const [householdName, setHouseholdName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const submitting = useRef(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    if (!privacyAccepted) {
      setError(PRIVACY_CONSENT_REQUIRED);
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError('יש למלא את השם הפרטי ושם המשפחה');
      return;
    }
    if (!phone.trim() || !isValidPhone(phone)) {
      setError('יש להזין מספר טלפון תקין');
      return;
    }
    if ([businessName, householdName, ...extraBusinesses].some((n) => n.trim().length > 60)) {
      setError('אחד השמות ארוך מדי (עד 60 תווים)');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await completeSetup({
        firstName,
        lastName,
        phone: normalizePhone(phone),
        businessName,
        accountMode: 'both',
        privacyAccepted,
        extraBusinessNames: extraBusinesses.map((n) => n.trim()).filter(Boolean),
        householdName: householdName.trim(),
      });
    } catch (caught) {
      setError(describeErrorWithCode(caught));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <div className="auth-column">
        <header className="auth-header">
          <h1>השלמת הגדרת החשבון</h1>
          <p className="muted">
            עוד כמה פרטים כדי להשלים את ההרשמה. אפשר להוסיף עסק גם בהמשך.
          </p>
        </header>
        <form className="card form-card" onSubmit={onSubmit} noValidate>
          <Field
            label="שם פרטי"
            autoComplete="given-name"
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
          />
          <Field
            label="שם משפחה"
            autoComplete="family-name"
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
          />
          <Field
            label="מספר טלפון"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Field
            label="שם העסק (לא חובה)"
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
          />
          <BusinessesFields
            householdName={householdName}
            onHouseholdName={setHouseholdName}
            extras={extraBusinesses}
            onExtras={setExtraBusinesses}
          />
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <PrivacyConsent checked={privacyAccepted} onChange={setPrivacyAccepted} policy={<PrivacyPolicyBody showContactForm={false} />} />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'שומר…' : 'השלמת הגדרה'}
          </button>
        </form>
        <p className="auth-footer-link">
          <button type="button" className="link-btn" onClick={() => void signOutUser()}>
            יציאה
          </button>
        </p>
      </div>
    </AuthShell>
  );
}
