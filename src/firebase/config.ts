import { signOut, type User } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { isSharedDevice } from '../services/devicePrivacy';
import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, signInWithPopup, reauthenticateWithPopup, browserPopupRedirectResolver, browserLocalPersistence, browserSessionPersistence, getIdToken, indexedDBLocalPersistence, initializeAuth, reload, sendEmailVerification } from 'firebase/auth';
import {
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { installFastAuthStart } from './fastAuthStart';
import { getLang } from '../i18n/lang';

/**
 * אתחול Firebase. כל הערכים מגיעים ממשתני Environment (קובץ .env מקומי,
 * או משתני הסביבה של מערכת הפריסה). אין מפתחות בקוד.
 */
const env = import.meta.env;

const values = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

/** האם כל הערכים הנדרשים הוגדרו. כשלא, האפליקציה מציגה מסך הנחיות הגדרה. */
export const firebaseReady = Boolean(
  values.apiKey && values.authDomain && values.projectId && values.appId,
);

/** שמות משתני הסביבה שחסרים (להצגה במסך ההגדרה). */
export const missingFirebaseVars: string[] = [
  ['VITE_FIREBASE_API_KEY', values.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', values.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', values.projectId],
  ['VITE_FIREBASE_APP_ID', values.appId],
]
  .filter(([, value]) => !value)
  .map(([name]) => name as string);

// כשההגדרה חסרה משתמשים בערכי מקום, כדי שהייבוא לא יקרוס. האפליקציה
// לא מרכיבה שום רכיב שמשתמש ב-Firebase לפני שבדקה את firebaseReady.
installFastAuthStart();

export const app = initializeApp({
  apiKey: values.apiKey ?? 'not-configured',
  authDomain: values.authDomain ?? 'not-configured.firebaseapp.com',
  projectId: values.projectId ?? 'not-configured',
  storageBucket: values.storageBucket,
  messagingSenderId: values.messagingSenderId,
  appId: values.appId ?? 'not-configured',
}, isSharedDevice() ? 'shared-session' : undefined);

// Keep the popup resolver out of startup.
export const auth = initializeAuth(app, { persistence: isSharedDevice() ? browserSessionPersistence : [indexedDBLocalPersistence, browserLocalPersistence] });

/**
 * Firestore עם מטמון מקומי מתמיד (IndexedDB), שעובד גם בכמה לשוניות.
 * פעולה שנכתבת בלי אינטרנט נשמרת במכשיר ומסונכרנת אוטומטית כשהחיבור חוזר.
 */
export const db = initializeFirestore(app, {
  localCache: isSharedDevice() ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});


export const canVerifyAdminEmail = true;

export async function verifyAdminEmail(uid: string, send: boolean): Promise<'verified' | 'sent' | 'pending'> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw new Error('auth/user-changed');
  await reload(user);
  if (auth.currentUser !== user) throw new Error('auth/user-changed');
  if (user.emailVerified) {
    await getIdToken(user, true);
    return 'verified';
  }
  if (!send) return 'pending';
  auth.languageCode = getLang();
  await sendEmailVerification(user);
  return 'sent';
}

// Only load the popup resolver on an explicit user gesture. Local startup remains network-independent.
export function googleOnly(user: import('firebase/auth').User){
  return user.providerData?.some(p=>p.providerId==='google.com')&&!user.providerData.some(p=>p.providerId==='password');
}
export async function googleLogin(){
  const provider=new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  return (await signInWithPopup(auth,provider,browserPopupRedirectResolver)).user.uid;
}
export async function verifyGoogle(uid:string){
  const user=auth.currentUser;
  if(!user||user.uid!==uid||!googleOnly(user))throw Error('auth/user-mismatch');
  const provider=new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  const result=await reauthenticateWithPopup(user,provider,browserPopupRedirectResolver);
  if(result.user.uid!==uid||auth.currentUser!==user)throw Error('auth/user-mismatch');
}

export async function deleteCloudAccount(user: User) {
  await httpsCallable(getFunctions(app,'europe-west1'),'deleteOwnAccount',{timeout:310000})({uid:user.uid});
  if(auth.currentUser?.uid===user.uid)await signOut(auth);
}
