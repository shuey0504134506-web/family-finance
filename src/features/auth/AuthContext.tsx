import { clearRecoverySession } from '../../domain/recoverySession';
import { clearNewAccount, markNewAccount, markSignedIn } from '../../services/lockSuppress';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ensureApprovalRequest } from '../../services/approvalService';
import { auth } from '../../firebase/config';
import type { UserProfile } from '../../domain/types';
import { assertRequiredProfile } from './validation';
import { loginWithEmail, logout, registerAccount } from '../../services/authService';
import { syncProfileEmail } from '../../services/accountService';
import { rememberPasswordForLock } from '../../services/lockPassword';
import { saveDeviceUser } from '../../services/deviceUser';
import { clearOptimistic, optimisticUser, readOptimistic, saveOptimistic } from '../../services/optimisticUser';
import {
  createUserRecords,
  subscribeUserProfile,
  type NewAccountInput,
  type ProfileSnapshot,
} from '../../services/profileService';

export type AuthState =
  /** עדיין לא ידוע אם יש משתמש מחובר */
  | { status: 'loading' }
  | { status: 'signedOut' }
  /** מחובר, אך אי אפשר לדעת אם החשבון הושלם (אין חיבור ואין מטמון) */
  | { status: 'checking'; user: User }
  /** מחובר, אך רשומות החשבון לא נוצרו (יצירה שנקטעה) */
  | { status: 'needsSetup'; user: User }
  | { status: 'ready'; user: User; profile: UserProfile };

interface AuthContextValue {
  state: AuthState;
  /** true מיד אחרי הרשמה, עד שהמשתמש לוחץ "מעבר ליומן שלי" */
  justRegistered: boolean;
  register: (input: NewAccountInput, password: string) => Promise<string>;
  login: (email: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  completeSetup: (input: Omit<NewAccountInput, 'email'>) => Promise<void>;
  dismissWelcome: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // undefined = עדיין בודקים, null = אין משתמש מחובר
  const [authUser, setAuthUser] = useState<User | null | undefined>(undefined);
  const [profileSnapshot, setProfileSnapshot] = useState<{
    uid: string;
    snapshot: ProfileSnapshot;
  } | null>(null);
  const [registering, setRegistering] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);
  // מי היה מחובר בפעם הקודמת: מאפשר לפתוח את האפליקציה מיד גם כש-Firebase Auth עוד לא סיים לאמת (פתיחה קרה בלי אינטרנט)
  const [saved] = useState(readOptimistic);

  useEffect(
    () =>
      onAuthStateChanged(auth, (user) => {
        if (!user) { clearOptimistic(); clearRecoverySession(); }
        // A new Google identity has no approval row yet. The initial profile
        // listener would otherwise terminate with a permission error.
        if(user?.providerData?.some(p=>p.providerId==='google.com')){
          void ensureApprovalRequest(user.uid).then(()=>{
            if(auth.currentUser===user)setAuthUser(user);
          });
        }else setAuthUser(user);
      }),
    [],
  );

  const uid = authUser?.uid ?? (authUser === undefined ? saved?.uid ?? null : null);
  useEffect(() => {
    if (!uid) {
      setProfileSnapshot(null);
      return;
    }
    let active = true;
    const unsubscribe = subscribeUserProfile(
      uid,
      (snapshot) => { if (active) setProfileSnapshot({ uid, snapshot }); },
      // שגיאת קריאה אינה הוכחה שהחשבון חסר, ולכן "לא ידוע" ולא "חסר".
      () => { if (active) setProfileSnapshot({ uid, snapshot: { kind: 'unknown' } }); },
    );
    return () => { active = false; unsubscribe(); };
  }, [uid]);

  const state: AuthState = useMemo(() => {
    if (authUser === undefined) {
      if (!saved || registering) return { status: 'loading' };
      const fresh = profileSnapshot?.uid === saved.uid && profileSnapshot.snapshot.kind === 'found' ? profileSnapshot.snapshot.profile : saved.profile;
      return { status: 'ready', user: optimisticUser(saved), profile: fresh };
    }
    // בזמן הרשמה נשארים במצב "לא מחובר" כדי שטופס ההרשמה יישאר מוצג
    // עד שכל רשומות החשבון נשמרו.
    if (authUser === null || registering) return { status: 'signedOut' };
    if (!profileSnapshot || profileSnapshot.uid !== authUser.uid) {
      // Firestore עוד לא ענה (למשל בפתיחה קרה בלי אינטרנט): ממשיכים עם הפרופיל השמור במקום לחזור למסך טעינה
      if (saved && saved.uid === authUser.uid) return { status: 'ready', user: authUser, profile: saved.profile };
      return { status: 'loading' };
    }
    const { snapshot } = profileSnapshot;
    // אין תשובה מהשרת ואין בגלל זה פרופיל במטמון: אם יש פרופיל שמור לאותו חשבון, ממשיכים איתו
    if (snapshot.kind === 'unknown' && saved && saved.uid === authUser.uid) {
      return { status: 'ready', user: authUser, profile: saved.profile };
    }
    if (snapshot.kind === 'found') {
      return { status: 'ready', user: authUser, profile: snapshot.profile };
    }
    if (snapshot.kind === 'missing') return { status: 'needsSetup', user: authUser };
    return { status: 'checking', user: authUser };
  }, [authUser, profileSnapshot, registering, saved]);

  // זוכרים במכשיר מי המשתמש, כדי שבכניסה הבאה יוצג שמו ויידרש רק סיסמה.
  useEffect(() => {
    if (state.status === 'ready') {
      if (authUser) saveOptimistic(authUser, state.profile);
      saveDeviceUser({
        email: state.user.email ?? state.profile.email,
        firstName: state.profile.firstName,
      });
    }
  }, [state, authUser]);

  // אחרי שינוי מייל מאומת, הכתובת ב-Authentication משתנה. מעדכנים גם את הפרופיל.
  useEffect(() => {
    if (state.status !== 'ready') return;
    const authEmail = state.user.email;
    if (authEmail && authEmail !== state.profile.email) {
      syncProfileEmail(state.user.uid, authEmail).catch(() => {
        // לא קריטי: ננסה שוב בפתיחה הבאה.
      });
    }
  }, [state]);

  const readyUid = state.status === 'ready' ? state.user.uid : '';
  useEffect(() => {
    if (readyUid && auth.currentUser?.uid === readyUid) {
      void import('../../services/phoneDefaults').then(({syncPhoneDefaults}) => syncPhoneDefaults(readyUid)).catch(() => undefined);
    }
  }, [readyUid]);

  const register = useCallback(async (input: NewAccountInput, password: string) => {
    setRegistering(true);
    try {
      const newUid = await registerAccount(input, password);
      rememberPasswordForLock(newUid, password);
      markNewAccount(newUid);
      markSignedIn(newUid);
      setJustRegistered(true);
      return newUid;
    } finally {
      setRegistering(false);
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const signedInUid = await loginWithEmail(email, password);
    rememberPasswordForLock(signedInUid, password);
    markSignedIn(signedInUid);
  }, []);

  const signOutUser = useCallback(async () => {
    await logout();
    setJustRegistered(false);
    clearNewAccount();
    clearOptimistic();
  }, []);

  const completeSetup = useCallback(
    async (input: Omit<NewAccountInput, 'email'>) => {
      if (state.status !== 'needsSetup') return;
      assertRequiredProfile(input);
      await createUserRecords(state.user.uid, { ...input, email: state.user.email ?? '' });
    },
    [state],
  );

  const dismissWelcome = useCallback(() => setJustRegistered(false), []);

  const value = useMemo<AuthContextValue>(
    () => ({ state, justRegistered, register, login, signOutUser, completeSetup, dismissWelcome }),
    [state, justRegistered, register, login, signOutUser, completeSetup, dismissWelcome],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** לשימוש במסכים שמוגנים: מחזיר את המשתמש והפרופיל, וזורק שגיאה אם אין. */
export function useReadyAuth(): { user: User; profile: UserProfile } {
  const { state } = useAuth();
  if (state.status !== 'ready') throw new Error('useReadyAuth used outside a signed-in screen');
  return { user: state.user, profile: state.profile };
}
