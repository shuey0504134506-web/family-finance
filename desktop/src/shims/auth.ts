/* eslint-disable @typescript-eslint/no-unused-vars -- חתימות התחליפים משקפות במכוון את חתימות Firebase, כולל פרמטרים שאינם בשימוש */
/**
 * תחליף ל-firebase/auth. המצב האמיתי (מי מחובר, סיסמאות, חשבון מקוון מול אופליין)
 * מנוהל בשכבת ה-session של התוכנה, שמתחברת לכאן דרך setAuthBackend.
 */
export interface User {
  readonly providerData?: {providerId:string}[];
  readonly uid: string;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly emailVerified: boolean;
  readonly offlineOnly: boolean;
  readonly metadata: { lastSignInTime?: string; creationTime?: string };
}
export interface Auth { currentUser: User | null; languageCode?: string | null; authStateReady(): Promise<void> }
export interface UserCredential { user: User }

export interface AuthBackend {
  signIn(email: string, password: string): Promise<User>;
  signUp(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  updateDisplayName(name: string): Promise<void>;
  reauthenticate(password: string): Promise<void>;
  changePassword(newPassword: string): Promise<void>;
  resetEmail(email: string): Promise<void>;
  changeEmail(newEmail: string): Promise<void>;
  deleteAccount(): Promise<void>;
  verifyEmail(uid: string, send: boolean): Promise<'verified' | 'sent' | 'pending'>;
}

const auth: Auth = { currentUser: null, authStateReady: () => ready ? Promise.resolve() : new Promise<void>(resolve => {
  const unsubscribe = onAuthStateChanged(auth, () => { unsubscribe(); resolve(); });
}) };
const listeners = new Set<(u: User | null) => void>();
let ready = false;
let backend: AuthBackend | null = null;

export const getAuth = (..._args: unknown[]): Auth => auth;
export const initializeAuth = (..._args: unknown[]): Auth => auth;
export const indexedDBLocalPersistence = {};
export const browserLocalPersistence = {};
export const browserSessionPersistence = {};
export const setAuthBackend = (b: AuthBackend): void => { backend = b; };

/** נקרא על ידי ה-session בכניסה, ביציאה ובסיום האתחול. */
export function publishUser(user: User | null): void {
  auth.currentUser = user;
  ready = true;
  for (const l of [...listeners]) l(user);
}

export function onAuthStateChanged(_a: Auth, cb: (u: User | null) => void): () => void {
  listeners.add(cb);
  if (ready) queueMicrotask(() => cb(auth.currentUser));
  return () => listeners.delete(cb);
}

const need = (): AuthBackend => {
  if (!backend) throw Object.assign(new Error('auth/internal-error'), { code: 'auth/internal-error' });
  return backend;
};

export const signInWithEmailAndPassword = async (_a: Auth, email: string, password: string): Promise<UserCredential> => ({ user: await need().signIn(email, password) });
export const createUserWithEmailAndPassword = async (_a: Auth, email: string, password: string): Promise<UserCredential> => ({ user: await need().signUp(email, password) });
export const signOut = (_a: Auth): Promise<void> => need().signOut();
export const updateProfile = (_u: User, p: { displayName?: string | null }): Promise<void> => (p.displayName ? need().updateDisplayName(p.displayName) : Promise.resolve());
export const sendPasswordResetEmail = (_a: Auth, email: string): Promise<void> => need().resetEmail(email);
export const EmailAuthProvider = { credential: (email: string, password: string) => ({ email, password }) };
export const reauthenticateWithCredential = (_u: User, c: { password: string }): Promise<void> => need().reauthenticate(c.password);
export const updatePassword = (_u: User, p: string): Promise<void> => need().changePassword(p);
export const verifyBeforeUpdateEmail = (_u: User, e: string): Promise<void> => need().changeEmail(e);
export const deleteUser = (_u: User): Promise<void> => need().deleteAccount();


export function verifyAdminEmail(uid: string, send: boolean): Promise<'verified' | 'sent' | 'pending'> {
  if (auth.currentUser?.uid !== uid || auth.currentUser.offlineOnly) return Promise.reject(new Error('auth/operation-not-supported'));
  return need().verifyEmail(uid, send);
}

// The actual verification runs through the online session adapter above.
export const reload = (_u: User): Promise<void> => Promise.reject(new Error('auth/operation-not-supported'));
export const sendEmailVerification = reload;
export const getIdToken = (_u: User, _forceRefresh?: boolean): Promise<string> =>
  Promise.reject(new Error('auth/operation-not-supported'));

// Shared browser config is type-checked here. Desktop login uses its own entry flow.
export declare const GoogleAuthProvider: typeof import('firebase-real/auth').GoogleAuthProvider;
export declare const browserPopupRedirectResolver: unknown;
export async function signInWithPopup(..._args:unknown[]):Promise<UserCredential>{throw Error('auth/operation-not-supported');}
export const reauthenticateWithPopup=signInWithPopup;
