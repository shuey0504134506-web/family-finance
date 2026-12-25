/**
 * החיבור האמיתי ל-Firebase. נטען רק כאן (דרך הכינוי firebase-real), כדי שקוד האפליקציה,
 * שמייבא firebase/*, ימשיך לעבוד מול המסד המקומי בלבד.
 */
import { initializeApp, type FirebaseApp } from 'firebase-real/app';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, getAuth, reauthenticateWithCredential, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, updatePassword, updateProfile, verifyBeforeUpdateEmail, reload, getIdToken, sendEmailVerification, type Auth,
} from 'firebase-real/auth';
import { collection, deleteDoc, doc, getDocsFromServer, getDocFromServer, getFirestore, onSnapshot, query, runTransaction, serverTimestamp, setDoc, where, type Firestore } from 'firebase-real/firestore';
import { getFunctions, httpsCallable } from 'firebase-real/functions';
import type { DocData } from '../db/localDb';
import type { Cloud, Remote, Target } from './engine';
import { applyAtomicGroup, assertOwnedGroup } from './atomicCommit';
import { assertGroup, groupDigest, stableJson, syncConflict } from '../db/outbox';
import { getLang } from '../../../src/i18n/lang';

export interface CloudUser { uid: string; email: string; displayName: string }

export interface CloudAuth {
  configured: boolean;
  signIn(email: string, password: string): Promise<CloudUser>;
  signUp(email: string, password: string, displayName: string): Promise<CloudUser>;
  signOut(): Promise<void>;
  reauth(password: string): Promise<void>;
  changePassword(newPassword: string): Promise<void>;
  resetEmail(email: string): Promise<void>;
  changeEmail(newEmail: string): Promise<void>;
  deleteAccount(uid: string): Promise<void>;
  verifyEmail(uid: string, send: boolean): Promise<'verified' | 'sent' | 'pending'>;
  call(name: string, data: unknown): Promise<unknown>;
  store(): Cloud;
}

const env = import.meta.env;

export function createFirebaseCloud(): CloudAuth {
  const configured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID);
  let app: FirebaseApp | null = null;
  let auth: Auth | null = null;
  let fs: Firestore | null = null;

  const init = (): { auth: Auth; fs: Firestore; app: FirebaseApp } => {
    if (!configured) throw Object.assign(new Error('not-configured'), { code: 'auth/not-configured' });
    app ??= initializeApp({
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    });
    auth ??= getAuth(app);
    fs ??= getFirestore(app);
    return { auth, fs, app };
  };
  const user = (): NonNullable<Auth['currentUser']> => {
    const u = init().auth.currentUser;
    if (!u) throw Object.assign(new Error('no-user'), { code: 'auth/requires-recent-login' });
    return u;
  };
  const info = (u: { uid: string; email: string | null; displayName: string | null }): CloudUser => ({ uid: u.uid, email: u.email ?? '', displayName: u.displayName ?? '' });

  const queryOf = (t: Extract<Target, { kind: 'collection' }>) => {
    const c = collection(init().fs, t.path);
    return t.where ? query(c, where(t.where.field, '==', t.where.value)) : c;
  };

  const store: Cloud = {
    async read(t) {
      const { fs } = init();
      if (t.kind === 'doc') {
        const s = await getDocFromServer(doc(fs, t.path));
        return s.exists() ? [{ path: t.path, data: s.data() as DocData }] : [];
      }
      const s = await getDocsFromServer(queryOf(t));
      return s.docs.map((d): Remote => ({ path: d.ref.path, data: d.data() as DocData }));
    },
    write: (path, data) => setDoc(doc(init().fs, path), data),
    remove: (path) => deleteDoc(doc(init().fs, path)),
    async commitGroup(uid, group) {
      const { fs } = init();
      const checkAccount = () => { if (user().uid !== uid) throw syncConflict('Account changed'); };
      checkAccount();
      assertGroup(group);
      // Approval bootstrap and write-only usage telemetry are intentionally separate
      // singleton operations, never a fallback for financial or multi-doc writes.
      const only = group.writes.length === 1 && group.reads.length === 1 ? group.writes[0] : undefined;
      if (only?.path === `approvals/${uid}` && only.value?.status === 'pending') {
        const ref = doc(fs, only.path);
        await runTransaction(fs, async tx => {
          const current = await tx.get(ref);
          checkAccount();
          if (!current.exists()) tx.set(ref, only.value!);
        });
        return;
      }
      if (only?.path === `usage/${uid}` && only.value) {
        await setDoc(doc(fs, only.path), only.value);
        return;
      }
      if (only?.path.startsWith('messages/') && only.path.split('/').length === 2 && only.value?.uid === uid
          && group.reads[0]?.known && group.reads[0].value === null) {
        // Message IDs are stable. Existing rows may have a server-only reply.
        // Missing rows are not readable under the message rules, but create-only
        // setDoc cannot overwrite an existing row even if its read was denied.
        const ref = doc(fs, only.path);
        try {
          const snapshot = await getDocFromServer(ref);
          checkAccount();
          if (snapshot.exists()) {
            const body = Object.fromEntries(Object.entries(snapshot.data() as DocData).filter(([key])=>['uid','email','text','createdAt'].includes(key)));
            if (stableJson(body) !== stableJson(only.value)) throw syncConflict('Message ID already used');
            return;
          }
        } catch (error) {
          if ((error as {code?:string})?.code !== 'permission-denied') throw error;
        }
        checkAccount();
        await setDoc(ref, only.value);
        return;
      }
      assertOwnedGroup(uid, group);
      const digest = await groupDigest(group);
      checkAccount();
      await runTransaction(fs, tx => applyAtomicGroup({
        async read(path) {
          const snap = await tx.get(doc(fs, path));
          return snap.exists() ? snap.data() as DocData : null;
        },
        write: (path, value) => { tx.set(doc(fs, path), value); },
        remove: path => { tx.delete(doc(fs, path)); },
        receipt: (path, value) => { tx.set(doc(fs, path), {digest:value, createdAt:serverTimestamp()}); },
      }, uid, group, digest, checkAccount));
    },
    watch(t, onList, onError) {
      const { fs } = init();
      if (t.kind === 'doc') {
        return onSnapshot(doc(fs, t.path), (s) => { if (!s.metadata.fromCache) onList(s.exists() ? [{ path: t.path, data: s.data() as DocData }] : []); }, onError);
      }
      return onSnapshot(queryOf(t), (s) => { if (!s.metadata.fromCache) onList(s.docs.map((d) => ({ path: d.ref.path, data: d.data() as DocData }))); }, onError);
    },
  };

  return {
    configured,
    async signIn(email, password) { return info((await signInWithEmailAndPassword(init().auth, email.trim(), password)).user); },
    async signUp(email, password, displayName) {
      const cred = await createUserWithEmailAndPassword(init().auth, email.trim(), password);
      try { await updateProfile(cred.user, { displayName }); } catch { /* שם תצוגה אינו קריטי */ }
      return info({ ...cred.user, displayName });
    },
    async signOut() { if (auth) await signOut(auth); },
    async reauth(password) { const u = user(); await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email ?? '', password)); },
    changePassword: (p) => updatePassword(user(), p),
    resetEmail: (e) => { const { auth } = init(); auth.languageCode = getLang(); return sendPasswordResetEmail(auth, e.trim()); },
    changeEmail: (e) => { init().auth.languageCode = getLang(); return verifyBeforeUpdateEmail(user(), e); },
    async deleteAccount(uid) {
      if (user().uid !== uid) throw new Error('auth/user-changed');
      await httpsCallable(getFunctions(init().app,'europe-west1'),'deleteOwnAccount',{timeout:310000})({uid});
    },
    async verifyEmail(uid, send) {
      const u = user();
      if (u.uid !== uid) throw new Error('auth/user-changed');
      await reload(u);
      if (user() !== u) throw new Error('auth/user-changed');
      if (u.emailVerified) { await getIdToken(u, true); return 'verified'; }
      if (!send) return 'pending';
      init().auth.languageCode = getLang();
      await sendEmailVerification(u);
      return 'sent';
    },
    async call(name, data) { const { app } = init(); return (await httpsCallable(getFunctions(app, 'europe-west1'), name)(data)).data; },
    store: () => store,
  };
}
