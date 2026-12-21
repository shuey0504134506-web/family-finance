'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { requireAdmin, REGION, dayKey } = require('./access');

const MAX_USERS = 1000;
const DAY = 24 * 60 * 60 * 1000;

async function count(query) {
  const snap = await query.count().get();
  return snap.data().count;
}

function usageLevel(tx7d, lastActive, now) {
  if (tx7d >= 20) return 'high';
  if (tx7d >= 5) return 'medium';
  if (tx7d >= 1) return 'low';
  return lastActive && now - lastActive < 7 * DAY ? 'low' : 'idle';
}

async function approvalStatuses(uids) {
  const db = getFirestore();
  const out = new Map();
  for (let i = 0; i < uids.length; i += 300) {
    const refs = uids.slice(i, i + 300).map((uid) => db.collection('approvals').doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, k) => {
      const d = snap.exists ? snap.data() : {};
      out.set(uids[i + k], {
        status: d.status ?? 'none',
        payment: d.payment ?? null,
        notice: d.notice ?? null,
      });
    });
  }
  return out;
}

/** פרטי ההרשמה של כל חשבון (users/{uid}): שם, טלפון ושם העסק. נקרא בשרת בלבד ומוצג למנהל. */
async function profileDetails(uids) {
  const db = getFirestore();
  const out = new Map();
  for (let i = 0; i < uids.length; i += 300) {
    const refs = uids.slice(i, i + 300).map((uid) => db.collection('users').doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, k) => {
      const d = snap.exists ? snap.data() : {};
      out.set(uids[i + k], {
        firstName: typeof d.firstName === 'string' ? d.firstName : '',
        lastName: typeof d.lastName === 'string' ? d.lastName : '',
        phone: typeof d.phone === 'string' ? d.phone : '',
        businessName: typeof d.businessName === 'string' ? d.businessName : '',
      });
    });
  }
  return out;
}

/** הערות פרטיות של המנהל על חשבונות: adminNotes/{uid}.text. נקרא ונכתב בשרת בלבד. */
async function adminNotes(uids) {
  const db = getFirestore();
  const out = new Map();
  for (let i = 0; i < uids.length; i += 300) {
    const refs = uids.slice(i, i + 300).map((uid) => db.collection('adminNotes').doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, k) =>
      out.set(uids[i + k], snap.exists && typeof snap.data().text === 'string' ? snap.data().text : ''),
    );
  }
  return out;
}

/** ימי השימוש של כל חשבון: usage/{uid}.days = {'YYYY-MM-DD': מספר פתיחות}. */
async function usageDays(uids) {
  const db = getFirestore();
  const out = new Map();
  for (let i = 0; i < uids.length; i += 300) {
    const refs = uids.slice(i, i + 300).map((uid) => db.collection('usage').doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, k) => {
      const raw = snap.exists ? (snap.data().days ?? {}) : {};
      // סימון גרסה ופלטפורמה נשמר בתוך days כמפתח "@פלטפורמה@גרסה" עם זמן הפתיחה האחרונה (כך אין צורך בשינוי כללי Firestore)
      const days = {};
      let client = null;
      for (const [key, value] of Object.entries(raw)) {
        if (key.startsWith('@')) {
          const [, platform = '', version = ''] = key.split('@');
          const seenAt = Number(value) || 0;
          if (!client || seenAt > client.seenAt) client = { platform, version, seenAt };
        } else {
          days[key] = value;
        }
      }
      out.set(uids[i + k], { days, updatedAt: snap.exists ? Number(snap.data().updatedAt) || 0 : 0, client });
      // כללי Firestore מגבילים את days ל-800 מפתחות. סימוני גרסה ישנים (@פלטפורמה@גרסה) נצברים בכל עדכון,
      // ולכן משאירים רק את העדכני ומנקים את השאר, כדי שספירת הפתיחות לא תיפסק בשקט
      const stale = Object.keys(raw).filter(
        (key) => key.startsWith('@') && (!client || key !== `@${client.platform}@${client.version}`),
      );
      if (stale.length > 5 && snap.exists) {
        const args = stale.flatMap((key) => [new FieldPath('days', key), FieldValue.delete()]);
        snap.ref.update(...args).catch(() => undefined);
      }
    });
  }
  return out;
}

async function statsFor(user, now) {
  const base = getFirestore().collection('users').doc(user.uid);
  const since = now - 7 * DAY;
  const [b, h, b7, h7] = await Promise.all([
    count(base.collection('businessTransactions')),
    count(base.collection('householdTransactions')),
    count(base.collection('businessTransactions').where('createdAt', '>=', since)),
    count(base.collection('householdTransactions').where('createdAt', '>=', since)),
  ]);
  // כניסה אחרונה: Firebase מעדכן lastSignInTime רק בהתחברות עם סיסמה, ומי שנשאר מחובר נשאר עם זמן ההרשמה.
  // לכן לוקחים את המאוחר מבין ההתחברות, רענון האישור של המכשיר ופתיחת האפליקציה האחרונה (usage).
  const lastActive = Math.max(
    user.metadata.lastSignInTime ? Date.parse(user.metadata.lastSignInTime) || 0 : 0,
    user.metadata.lastRefreshTime ? Date.parse(user.metadata.lastRefreshTime) || 0 : 0,
  );
  const tx7d = b7 + h7;
  return {
    uid: user.uid,
    email: user.email ?? '',
    createdAt: Date.parse(user.metadata.creationTime) || 0,
    lastSignInAt: lastActive || null,
    disabled: Boolean(user.disabled),
    status: 'none',
    payment: null,
    notice: null,
    opens7d: 0,
    txTotal: b + h,
    tx7d,
    usage: usageLevel(tx7d, lastActive, now),
  };
}

// Read only totals. Keep prompts, answers and credentials out of account details.
exports.adminAiUsage = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const uid = request.data?.uid;
  if (typeof uid !== 'string' || !uid || uid.includes('/') || uid === '_global')
    throw new HttpsError('invalid-argument', 'Invalid account');
  const usage = (await getFirestore().collection('aiUsage').doc(uid).get()).data();
  const month = dayKey(Date.now()).slice(0, 7);
  return { requests: Number(usage?.months?.[month]) || 0, tokens: Number(usage?.tokens?.[month]) || 0 };
});
exports.adminOverview = onCall({ region: REGION, timeoutSeconds: 120, memory: '512MiB' }, async (request) => {
  await requireAdmin(request);
  const now = Date.now();
  const users = [];
  let pageToken;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken && users.length < MAX_USERS);

  const rows = [];
  for (let i = 0; i < users.length; i += 10) {
    const part = await Promise.all(users.slice(i, i + 10).map((u) => statsFor(u, now)));
    rows.push(...part);
  }
  const statuses = await approvalStatuses(rows.map((r) => r.uid));
  for (const r of rows) {
    const a = statuses.get(r.uid);
    r.status = a?.status ?? 'none';
    r.payment = a?.payment ?? null;
    r.notice = a?.notice ?? null;
  }
  const profiles = await profileDetails(rows.map((r) => r.uid));
  for (const r of rows)
    r.details = profiles.get(r.uid) ?? { firstName: '', lastName: '', phone: '', businessName: '' };
  const usage = await usageDays(rows.map((r) => r.uid));
  const notes = await adminNotes(rows.map((r) => r.uid));
  for (const r of rows) r.note = notes.get(r.uid) ?? '';
  const days = Array.from({ length: 14 }, (_, i) => dayKey(now - (13 - i) * DAY));
  const daily = days.map((date) => ({ date, activeAccounts: 0, opens: 0, accounts: [] }));
  for (const r of rows) {
    const u = usage.get(r.uid) ?? { days: {}, updatedAt: 0, client: null };
    r.client = u.client;
    const d = u.days;
    const lastOpen = Math.max(u.updatedAt, ...Object.keys(d).map((k) => Date.parse(`${k}T12:00:00Z`) || 0));
    if (lastOpen > (r.lastSignInAt ?? 0)) r.lastSignInAt = lastOpen;
    days.forEach((date, i) => {
      const n = Number(d[date]) || 0;
      if (n > 0) {
        daily[i].activeAccounts += 1;
        daily[i].opens += n;
        daily[i].accounts.push({ uid: r.uid, email: r.email, opens: n });
      }
      if (i >= 7) r.opens7d += n;
    });
  }
  for (const d of daily) d.accounts.sort((a, b) => b.opens - a.opens);
  rows.sort((a, b) => (b.lastSignInAt ?? 0) - (a.lastSignInAt ?? 0));

  // הרשמות לפי שבוע (12 שבועות אחרונים, מהישן לחדש) ופילוח פלטפורמה וגרסה לפי הפתיחה האחרונה
  const signups = Array.from({ length: 12 }, (_, i) => ({
    weekStart: dayKey(now - (11 - i) * 7 * DAY),
    count: 0,
  }));
  for (const r of rows) {
    const age = Math.floor((now - r.createdAt) / (7 * DAY));
    if (age >= 0 && age < 12) signups[11 - age].count += 1;
  }
  const platforms = {};
  const versions = {};
  for (const r of rows) {
    const key = r.client?.platform || 'unknown';
    platforms[key] = (platforms[key] ?? 0) + 1;
    if (r.client?.version) {
      const vk = `${key} ${r.client.version}`;
      versions[vk] = (versions[vk] ?? 0) + 1;
    }
  }
  const metaRef = getFirestore().collection('adminMeta').doc('seen');
  await metaRef.set({ at: now }, { merge: true }).catch(() => undefined);

  const activeWithin = (ms) => rows.filter((r) => r.lastSignInAt && now - r.lastSignInAt < ms).length;
  return {
    generatedAt: now,
    truncated: users.length >= MAX_USERS,
    daily,
    signups,
    platforms,
    versions,
    totals: {
      accounts: rows.length,
      disabled: rows.filter((r) => r.disabled).length,
      paymentRequired: rows.filter((r) => r.payment).length,
      pending: rows.filter((r) => r.status === 'pending').length,
      undecided: rows.filter((r) => r.status === 'none').length,
      active24h: activeWithin(DAY),
      active7d: activeWithin(7 * DAY),
      active30d: activeWithin(30 * DAY),
      newLast7d: rows.filter((r) => now - r.createdAt < 7 * DAY).length,
    },
    users: rows,
  };
});

/** מספר החשבונות שממתינים לאישור (קריאה זולה, להצגת תג ליד הכפתור בהגדרות). */
exports.adminPendingCount = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const db = getFirestore();
  const [pending, messages, answered] = await Promise.all([
    count(db.collection('approvals').where('status', '==', 'pending')),
    count(db.collection('messages')),
    count(db.collection('messages').where('repliedAt', '>', 0)),
  ]);
  // חשבונות שנרשמו מאז הביקור האחרון של המנהל במסך הניהול
  const seen = await db
    .collection('adminMeta')
    .doc('seen')
    .get()
    .catch(() => null);
  const since = seen && seen.exists ? Number(seen.data().at) || 0 : 0;
  let newAccounts = 0;
  if (since > 0) {
    let pageToken;
    let scanned = 0;
    do {
      const page = await getAuth().listUsers(1000, pageToken);
      newAccounts += page.users.filter((u) => (Date.parse(u.metadata.creationTime) || 0) > since).length;
      scanned += page.users.length;
      pageToken = page.pageToken;
    } while (pageToken && scanned < MAX_USERS);
  }
  return { pending, unanswered: Math.max(0, messages - answered), newAccounts };
});
