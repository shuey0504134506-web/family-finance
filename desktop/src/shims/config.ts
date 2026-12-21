/** תחליף ל-src/firebase/config.ts של האפליקציה: בתוכנה אין צורך במשתני סביבה, והמסד מקומי. */
import { getAuth } from './auth';
import { initializeFirestore } from './firestore';

export const firebaseReady = true;
export const missingFirebaseVars: string[] = [];
export const app = {};
export const auth = getAuth();
export const db = initializeFirestore();


export const canVerifyAdminEmail = true;
export { verifyAdminEmail } from './auth';
export const googleOnly = () => false;
export async function verifyGoogle():Promise<void>{throw Error('auth/operation-not-supported');}

export { deleteUser as deleteCloudAccount } from './auth';
