'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');
const { requireActiveAccount, REGION, dayKey } = require('./access');
const { vaultEnabled, secrets } = require('./ai-runtime');
const { personalConfig, savePersonal } = require('./ai/personal');

// Personal keys are encrypted outside the user tree and are never returned to clients.
const vaultAvailable = () =>
  vaultEnabled && Buffer.from(process.env.AI_VAULT_KEY || '', 'base64').length === 32;
exports.saveAiKeys = onCall({ region: REGION, secrets, maxInstances: 3 }, async (request) => {
  const uid = await requireActiveAccount(request);
  if (request.data?.uid !== uid) throw new HttpsError('permission-denied', 'החשבון התחלף.');
  if (request.data.checkOnly) return { persistent: vaultAvailable() };
  if (request.data.temporary === true) {
    const checked = await require('./ai/personal').changes(
      request.data.keys,
      request.data.cloudflareAccountId,
    );
    return {
      providers: Object.keys(checked).filter((id) => checked[id]),
      revision: 0,
      ...(checked.cloudflare ? { cloudflareAccountId: checked.cloudflare.accountId } : {}),
    };
  }
  if (!vaultAvailable()) throw new HttpsError('failed-precondition', 'שמירת מפתחות מוצפנת אינה זמינה כעת.');
  return savePersonal(getFirestore(), uid, request.data);
});

/** כמה שאלות נותרו היום למשתמש (להצגה במסך). הגישה עצמה נבדקת בצד הלקוח מול aiAccess, ובשרת בכל שאלה. */
exports.aiQuota = onCall({ region: REGION, secrets }, async (request) => {
  const uid = await requireActiveAccount(request);
  const db = getFirestore();
  const [u, cfg] = await Promise.all([
    db.collection('aiUsage').doc(uid).get(),
    personalConfig(db, uid, request.data),
  ]);
  const used = u.exists && u.data().day === dayKey(Date.now()) ? Number(u.data().count) || 0 : 0;
  return { remaining: Math.max(0, cfg.perUserDaily - used), limit: cfg.perUserDaily };
});

// Account removal from the app deletes its profile, including for older clients.
const { onDocumentDeleted } = require('firebase-functions/v2/firestore');
if (vaultEnabled)
  exports.cleanupAiKeys = onDocumentDeleted(
    { document: 'users/{uid}', region: REGION, retry: true },
    async (event) => {
      const db = getFirestore(),
        uid = event.params.uid;
      await db.runTransaction(async (tx) => {
        if ((await tx.get(db.collection('users').doc(uid))).exists) return;
        for (const name of ['aiAccess', 'aiVault']) tx.delete(db.collection(name).doc(uid));
      });
    },
  );
