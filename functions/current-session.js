'use strict';
const { HttpsError } = require('firebase-functions/v2/https');

const INACTIVE_SESSION = new Set([
  'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found',
  'auth/id-token-expired', 'auth/invalid-id-token', 'auth/argument-error',
]);

async function verifySession(request, getAuth) {
  const uid = request.auth?.uid;
  const authorization = request.rawRequest?.get('Authorization');
  const token = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/i.exec(authorization)?.[1] : undefined;
  if (!uid || !token) throw new HttpsError('unauthenticated', 'נדרשת כניסה');
  let decoded;
  try {
    // The callable's initial token check does not check current disablement or revocation.
    decoded = await getAuth().verifyIdToken(token, true);
  } catch (error) {
    if (INACTIVE_SESSION.has(error?.code)) throw new HttpsError('unauthenticated', 'יש להתחבר מחדש');
    throw new HttpsError('unavailable', 'לא ניתן לאמת את החשבון כרגע');
  }
  if (decoded.uid !== uid) throw new HttpsError('unauthenticated', 'יש להתחבר מחדש');
  return uid;
}

module.exports = { verifySession };
