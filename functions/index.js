'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { verifiedAdminSession, bulkApprovalUpdate, safeFinishReason } = require('./security');

initializeApp();

/**
 * מסך המנהל: פונקציות שרת בלבד. כל פונקציה בודקת בשרת שהקורא הוא המנהל.
 * הנתונים המוחזרים כלליים בלבד (מספרים ותאריכים): בלי סכומים, שמות עסקים או תוכן פעולות.
 */
const REGION = 'europe-west1';
const ADMIN_EMAILS = ['shuey0504134506@gmail.com'];
const MAX_USERS = 1000;
const DAY = 24 * 60 * 60 * 1000;

async function requireAdmin(request) {
  const auth = request.auth;
  if (!auth?.uid || auth.token?.email_verified !== true
      || !ADMIN_EMAILS.includes(String(auth.token.email ?? '').toLowerCase())) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
  let current;
  try {
    current = await getAuth().getUser(auth.uid);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') throw new HttpsError('permission-denied', 'אין הרשאה.');
    throw new HttpsError('unavailable', 'לא ניתן לאמת הרשאת מנהל כרגע.');
  }
  if (!verifiedAdminSession(auth.token, current, ADMIN_EMAILS)) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
}

/** יומן פעולות מנהל: נכתב בשרת בלבד (הכללים חוסמים כל גישה ישירה). לא נכשל אם הכתיבה נכשלת. */
async function logAction(action, uid, email, detail) {
  try {
    await getFirestore().collection('adminLog').add({ at: Date.now(), action, uid: uid ?? '', email: email ?? '', detail: detail ?? '' });
  } catch {
    // היומן הוא עזר בלבד
  }
}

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
      out.set(uids[i + k], { status: d.status ?? 'none', payment: d.payment ?? null, notice: d.notice ?? null });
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
    snaps.forEach((snap, k) => out.set(uids[i + k], snap.exists && typeof snap.data().text === 'string' ? snap.data().text : ''));
  }
  return out;
}

const TZ = 'Asia/Jerusalem';
const dayKey = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));

/** ימי השימוש של כל חשבון: usage/{uid}.days = {'YYYY-MM-DD': מספר פתיחות}. */
async function usageDays(uids) {
  const db = getFirestore();
  const out = new Map();
  for (let i = 0; i < uids.length; i += 300) {
    const refs = uids.slice(i, i + 300).map((uid) => db.collection('usage').doc(uid));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, k) => {
      const raw = snap.exists ? snap.data().days ?? {} : {};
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
      const stale = Object.keys(raw).filter((key) => key.startsWith('@') && (!client || key !== `@${client.platform}@${client.version}`));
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
  for (const r of rows) r.details = profiles.get(r.uid) ?? { firstName: '', lastName: '', phone: '', businessName: '' };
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
  const signups = Array.from({ length: 12 }, (_, i) => ({ weekStart: dayKey(now - (11 - i) * 7 * DAY), count: 0 }));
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

const STATUSES = ['approved', 'pending', 'blocked'];

/**
 * אישור, חסימה או החזרה להמתנה של חשבון. הכתיבה לרשומת האישור נעשית בשרת בלבד
 * (כללי Firestore אוסרים על המשתמש לשנות אותה). חסימה גם משביתה את הכניסה ומנתקת מכשירים מחוברים.
 */
exports.adminSetStatus = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, status } = request.data ?? {};
  if (typeof uid !== 'string' || !uid || !STATUSES.includes(status)) {
    throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  }
  const target = await getAuth().getUser(uid).catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר לשנות את חשבון המנהל.');
  }
  await getFirestore().collection('approvals').doc(uid).set(
    { status, createdAt: Date.now(), decidedAt: Date.now() },
    { merge: true },
  );
  await getAuth().updateUser(uid, { disabled: status === 'blocked' });
  if (status === 'blocked') await getAuth().revokeRefreshTokens(uid);
  await logAction(`status:${status}`, uid, target.email, '');
  return { ok: true };
});

/**
 * חד-פעמי, לפני הפעלת דרישת האישור: מאשר את כל החשבונות שעדיין בלי החלטה (קיימים מלפני הכלל),
 * ואת אלה שממתינים. חשבונות חסומים לא משתנים.
 */
exports.adminApproveExisting = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request);
  const users = [];
  let pageToken;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken);
  const db = getFirestore();
  const refs = users.filter((u) => !u.disabled).map((u) => db.collection('approvals').doc(u.uid));
  let approved = 0;
  for (let i = 0; i < refs.length; i += 200) {
    const chunk = refs.slice(i, i + 200);
    approved += await db.runTransaction(async (tx) => {
      const snapshots = await tx.getAll(...chunk);
      const now = Date.now();
      let changed = 0;
      for (const snapshot of snapshots) {
        const update = bulkApprovalUpdate(snapshot.data(), now);
        if (!update) continue;
        tx.set(snapshot.ref, update, { merge: true });
        changed += 1;
      }
      return changed;
    });
  }
  await logAction('approve-existing', '', '', `${approved} חשבונות`);
  return { approved };
});

/**
 * דרישת תשלום לחשבון: מועד (נעילה אוטומטית אחריו), סכום, קישור ומלל חופשי.
 * הכללים בשרת חוסמים את הגישה לנתונים אחרי המועד. dueAt = null מסיר את הדרישה.
 */
exports.adminSetPayment = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, dueAt, amountText, url, message } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const target = await getAuth().getUser(uid).catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר להגדיר תשלום לחשבון המנהל.');
  }
  const ref = getFirestore().collection('approvals').doc(uid);
  if (dueAt === null) {
    await ref.set({ payment: FieldValue.delete() }, { merge: true });
    await logAction('payment:remove', uid, target.email, '');
    return { ok: true };
  }
  if (typeof dueAt !== 'number' || !Number.isFinite(dueAt) || dueAt <= 0) {
    throw new HttpsError('invalid-argument', 'מועד לא תקין.');
  }
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const link = text(url, 500);
  if (link) {
    let ok = false;
    try {
      ok = new URL(link).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpsError('invalid-argument', 'קישור התשלום חייב להתחיל ב-https://');
  }
  const payment = { dueAt: Math.round(dueAt), amountText: text(amountText, 60), url: link, message: text(message, 1000) };
  await ref.set({ payment }, { merge: true });
  await logAction('payment:set', uid, target.email, `${payment.amountText} עד ${new Date(payment.dueAt).toISOString().slice(0, 10)}`);
  return { ok: true };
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
  const seen = await db.collection('adminMeta').doc('seen').get().catch(() => null);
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

/**
 * מחיקת חשבון סופית: כל הנתונים, רשומות האישור והשימוש, וההתחברות. אין שחזור.
 */
exports.adminDeleteAccount = onCall({ region: REGION, timeoutSeconds: 300 }, async (request) => {
  await requireAdmin(request);
  const { uid } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const target = await getAuth().getUser(uid).catch(() => null);
  if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
  if (uid === request.auth.uid || ADMIN_EMAILS.includes(String(target.email ?? '').toLowerCase())) {
    throw new HttpsError('failed-precondition', 'אי אפשר למחוק את חשבון המנהל.');
  }
  const db = getFirestore();
  await db.recursiveDelete(db.collection('users').doc(uid));
  const msgs = await db.collection('messages').where('uid', '==', uid).get();
  await Promise.all([
    db.collection('approvals').doc(uid).delete(),
    db.collection('usage').doc(uid).delete(),
    // שאריות שנשמרות מחוץ לתיקיית המשתמש: הערת מנהל, גישת AI ושימוש ב-AI
    db.collection('adminNotes').doc(uid).delete(),
    db.collection('aiAccess').doc(uid).delete(),
    db.collection('aiUsage').doc(uid).delete(),
    ...msgs.docs.map((d) => d.ref.delete()),
  ]);
  await getAuth().deleteUser(uid);
  await logAction('delete-account', uid, target.email, '');
  return { ok: true };
});

/**
 * הודעה שקופצת אצל המשתמש ברגע שהוא פותח את האפליקציה (או מיד, אם היא פתוחה).
 * uid = 'all' שולח לכל החשבונות המאושרים. text ריק = הסרת ההודעה מחשבון אחד.
 */
exports.adminSendNotice = onCall({ region: REGION, timeoutSeconds: 120 }, async (request) => {
  await requireAdmin(request);
  const { uid, uids, title, text } = request.data ?? {};
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const body = clean(text, 1000);
  const db = getFirestore();
  

  // קבוצה נבחרת (למשל אחרי סינון ברשימת החשבונות): רשימת מזהים
  if (Array.isArray(uids)) {
    if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
    const list = uids.filter((x) => typeof x === 'string' && x).slice(0, 500);
    const adminUids = new Set();
    for (const email of ADMIN_EMAILS) {
      const u = await getAuth().getUserByEmail(email).catch(() => null);
      if (u) adminUids.add(u.uid);
    }
    const targets = list.filter((x) => !adminUids.has(x));
    const notice = { id: db.collection("approvals").doc().id, title: clean(title, 80), text: body, createdAt: Date.now() };
    for (let i = 0; i < targets.length; i += 400) {
      const batch = db.batch();
      targets.slice(i, i + 400).forEach((x) => batch.set(db.collection('approvals').doc(x), { notice, noticeHistory: FieldValue.arrayUnion(notice) }, { merge: true }));
      await batch.commit();
    }
    await logAction('notice:group', '', '', `${targets.length} חשבונות`);
    return { sent: targets.length };
  }
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');

  if (uid !== 'all') {
    const target = await getAuth().getUser(uid).catch(() => null);
    if (!target) throw new HttpsError('not-found', 'החשבון לא נמצא.');
    const ref = db.collection('approvals').doc(uid);
    if (!body) {
      await ref.set({ notice: FieldValue.delete() }, { merge: true });
      return { sent: 0 };
    }
    const notice = { id: db.collection("approvals").doc().id, title: clean(title, 80), text: body, createdAt: Date.now() };
    await ref.set({ notice, noticeHistory: FieldValue.arrayUnion(notice) }, { merge: true });
    await logAction('notice:one', uid, target.email, '');
    return { sent: 1 };
  }

  if (!body) throw new HttpsError('invalid-argument', 'יש לכתוב הודעה.');
  const adminUids = new Set();
  for (const email of ADMIN_EMAILS) {
    const u = await getAuth().getUserByEmail(email).catch(() => null);
    if (u) adminUids.add(u.uid);
  }
  const snap = await db.collection('approvals').where('status', '==', 'approved').get();
  const notice = { id: db.collection("approvals").doc().id, title: clean(title, 80), text: body, createdAt: Date.now() };
  const docs = snap.docs.filter((d) => !adminUids.has(d.id));
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach((d) => batch.set(d.ref, { notice, noticeHistory: FieldValue.arrayUnion(notice) }, { merge: true }));
    await batch.commit();
  }
  await logAction('notice:all', '', '', `${docs.length} חשבונות`);
  return { sent: docs.length };
});

async function emailsFor(uids) {
  const out = new Map();
  for (let i = 0; i < uids.length; i += 100) {
    const res = await getAuth().getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
    res.users.forEach((u) => out.set(u.uid, u.email ?? ''));
  }
  return out;
}

/** הודעות ממשתמשים (200 האחרונות), עם האימייל של השולח. */
exports.adminListMessages = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const snap = await getFirestore().collection('messages').orderBy('createdAt', 'desc').limit(200).get();
  const emails = await emailsFor([...new Set(snap.docs.map((d) => d.data().uid))]);
  return {
    messages: snap.docs.map((d) => {
      const m = d.data();
      return {
        id: d.id,
        uid: m.uid,
        email: emails.get(m.uid) ?? '',
        text: m.text ?? '',
        createdAt: m.createdAt ?? 0,
        reply: m.reply ?? '',
        repliedAt: m.repliedAt ?? null,
      };
    }),
  };
});

/** מענה להודעה: נשמר בהודעה, ובנוסף קופץ אצל המשתמש כשהוא פותח את האפליקציה. */
exports.adminReplyMessage = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { id, text } = request.data ?? {};
  const reply = typeof text === 'string' ? text.trim().slice(0, 1000) : '';
  if (typeof id !== 'string' || !id || !reply) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const db = getFirestore();
  const ref = db.collection('messages').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'ההודעה לא נמצאה.');
  const now = Date.now();
  await ref.update({ reply, repliedAt: now });
  // ההודעה קופצת אצל המשתמש רק אם החשבון עדיין קיים (בלי ליצור רשומת אישור יתומה לחשבון שנמחק)
  const approvalRef = db.collection('approvals').doc(snap.data().uid);
  if ((await approvalRef.get()).exists) {
    await approvalRef.set({ notice: { id: `reply-${id}-${now}`, title: 'תשובה מהמנהל', text: reply, createdAt: now } }, { merge: true });
  }
  return { ok: true };
});

exports.adminDeleteMessage = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { id } = request.data ?? {};
  if (typeof id !== 'string' || !id) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  await getFirestore().collection('messages').doc(id).delete();
  return { ok: true };
});


/** הערה פרטית של המנהל על חשבון. טקסט ריק מוחק. */
exports.adminSetNote = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, text } = request.data ?? {};
  if (typeof uid !== 'string' || !uid) throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const body = typeof text === 'string' ? text.trim().slice(0, 500) : '';
  const ref = getFirestore().collection('adminNotes').doc(uid);
  if (!body) await ref.delete();
  else await ref.set({ text: body, updatedAt: Date.now() });
  return { ok: true };
});

/** יומן פעולות המנהל (100 האחרונות). */
exports.adminListLog = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const snap = await getFirestore().collection('adminLog').orderBy('at', 'desc').limit(100).get();
  return { entries: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
});

// ---------- סקירת AI ----------
// הפנייה למודל נעשית בשרת בלבד: מפתח ה-API נשמר ב-aiConfig/main (הכללים חוסמים כל גישה ישירה אליו),
// הגישה ניתנת למשתמש ספציפי ע"י המנהל (aiAccess/{uid}), ולכל משתמש ולכל המערכת יש מכסה יומית קשיחה (aiUsage).
const { buildRequest } = require('./ai/providers');
const { canDraftActions } = require('./ai/action-drafts');
const AI_PROVIDERS = ['google', 'openai', 'xai', 'anthropic', 'deepseek', 'openrouter', 'groq'];
const AI_DEFAULTS = { provider: 'google', model: 'auto', perUserDaily: 10, globalDaily: 200, enabled: true, actionsEnabled: false };
const AI_MAX_QUESTION = 500;
const AI_MAX_SUMMARY = 150000;
const AI_MAX_HISTORY = 10;
const { CORE: AI_SYSTEM_PROMPT, buildReviewPrompt, selectReviewData } = require('./ai/review-policy');
const { createReviewCache } = require('./ai/review-cache');
const reviewCache = createReviewCache();

async function requireAiAccount(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'יש להתחבר.');
  const uid = request.auth.uid;
  const db = getFirestore();
  const [approval, config] = await Promise.all([
    db.collection('approvals').doc(uid).get(),
    db.collection('config').doc('approval').get(),
  ]);
  const account = approval.data();
  const allowed = account?.status === 'approved'
    || (account?.status === 'pending' && config.get('required') !== true);
  if (!allowed || (account.payment && !(account.payment.dueAt > Date.now()))) {
    throw new HttpsError('permission-denied', 'אין הרשאה.');
  }
  return uid;
}

const { createProviderMeter } = require('./ai/meter');
const { FREE_MODELS, configuredProviders } = require('./ai/routing');
const providerMeter = () => createProviderMeter(getFirestore(), FieldValue.increment, dayKey);
const usageTokens = (usage = {}) => Number(usage.totalTokenCount ?? usage.total_tokens)
  || (Number(usage.promptTokenCount ?? usage.prompt_tokens) || 0)
  + (Number(usage.candidatesTokenCount ?? usage.completion_tokens) || 0)
  + (Number(usage.thoughtsTokenCount) || 0);

async function aiConfig() {
  const snap = await getFirestore().collection('aiConfig').doc('main').get();
  return { ...AI_DEFAULTS, ...(snap.exists ? snap.data() : {}) };
}

exports.aiDraftActions = onCall({ region: REGION, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5 }, request => draftActions(request));
async function draftActions(request,phoneSegments) {
  const uid = await requireAiAccount(request);
  const [access,cfg]=await Promise.all([getFirestore().collection('aiAccess').doc(uid).get(),aiConfig()]);
  if (!canDraftActions(access.data(), cfg)) throw new HttpsError('permission-denied','אין לך גישה ליצירת פעולות באמצעות AI.');
  const raw=request.data??{};
  if(raw.consent!==true) throw new HttpsError('failed-precondition','יש לאשר שליחת הטקסט לספק AI.');
  const { requestDrafts, prepareActionInput, structuredCandidate, validDate, MAX_DRAFTS } = require('./ai/action-drafts');
  const text = cleanText(raw.text, 3000);
  if (!text || raw.text.length > 3000 || !validDate(raw.date) || !['ILS','USD','EUR','GBP'].includes(raw.currency)) {
    throw new HttpsError('invalid-argument', 'יש להזין תיאור של עד 3,000 תווים ותאריך תקין.');
  }
  const cleanList = (rows, key, max) => Array.isArray(rows)
    ? rows.slice(0, max).filter(x => x && ['income','expense'].includes(x.type) && typeof x[key] === 'string' && typeof x.name === 'string')
      .map(x => ({ type:x.type, [key]:cleanText(x[key],150), name:cleanText(x.name,120) })) : [];
  const input = { text, date:raw.date, currency:raw.currency, categories:cleanList(raw.categories,'id',500), payments:cleanList(raw.payments,'key',50) };
  const local = phoneSegments ? {drafts:[], segments:phoneSegments} : prepareActionInput(input);
  if (local.overLimit) throw new HttpsError('invalid-argument', 'אפשר להכין עד 20 פעולות בכל בקשה.');
  if (!local.segments.length) return { drafts:local.drafts, unresolved:[], provider:'local' };

  const { candidatesFor, availableCandidate, recordProviderFailure } = require('./ai/routing');
  const candidates = candidatesFor(cfg, true, 4).sort((a, b) => Number(structuredCandidate(b)) - Number(structuredCandidate(a)));
  const partial = { drafts:local.drafts, unresolved:local.segments.map(s => s.text), provider:'local' };
  if (!candidates.some(c => availableCandidate(c))) {
    if (local.drafts.length) return partial;
    throw new HttpsError('unavailable','אין ספק AI זמין כרגע.');
  }
  const quota = await takeAiQuota(uid, cfg).catch(error => {
    if (error.code === 'resource-exhausted' && local.drafts.length) return null;
    throw error;
  });
  if (!quota) return partial;

  let calls = 0;
  let best = null;
  const requestInput = { ...input, segments:local.segments };
  for (const candidate of candidates) {
    if (calls >= (phoneSegments ? 2 : 3)) break;
    if (!availableCandidate(candidate)) continue;
    try {
      const attempt = await providerMeter().run(candidate, () => {
        calls++;
        return requestDrafts(candidate, requestInput, AbortSignal.timeout(phoneSegments ? 7000 : 12000));
      });
      if (!attempt) continue;
      const { result } = attempt;
      const tokens = usageTokens(result.usage ?? {});
      await attempt.report(result.status === 200 && result.drafts.length > 0, tokens, result.status);
      if (tokens > 0) {
        const ym = dayKey(Date.now()).slice(0,7);
        const add = FieldValue.increment(tokens);
        await Promise.all([getFirestore().collection('aiUsage').doc(uid).set({tokens:{[ym]:add}},{merge:true}), getFirestore().collection('aiUsage').doc('_global').set({tokens:{[ym]:add}},{merge:true})]).catch(()=>undefined);
      }
      if (result.status !== 200) {
        if (result.status !== 422) recordProviderFailure(candidate, result.status);
        continue;
      }
      if (!result.drafts.length) continue;
      if (!best || result.unresolved.length < best.result.unresolved.length ||
          (result.unresolved.length === best.result.unresolved.length && result.drafts.length > best.result.drafts.length)) {
        best = { result, candidate };
      }
      if (!result.unresolved.length) break;
    } catch {
      recordProviderFailure(candidate, 0);
    }
  }
  if (!best) {
    if (local.drafts.length) return partial;
    throw new HttpsError('unavailable','לא הצלחנו להכין פעולות באמצעות AI. אפשר לנסות שוב או להזין ידנית.');
  }
  const drafts = [...local.drafts, ...best.result.drafts].sort((a,b) => a.sourceId - b.sourceId);
  if (drafts.length > MAX_DRAFTS) throw new HttpsError('invalid-argument', 'זוהו יותר מ־20 פעולות. יש לפצל את התיאור.');
  return { drafts, unresolved:best.result.unresolved.map(s => s.text), provider:best.candidate.provider, model:best.candidate.model, remaining:quota.remaining };
}

exports.aiTranscribeAction = onCall({region:REGION,timeoutSeconds:60,maxInstances:5},request=>transcribeAction(request,false));
Object.assign(exports,require('./phone/bridge')({region:REGION,transcribe:transcribeAction,draftActions}));
async function transcribeAction(request,internalWav,field){
  const uid = await requireAiAccount(request);
  const [access,cfg]=await Promise.all([getFirestore().collection('aiAccess').doc(uid).get(),aiConfig()]);
  if(!canDraftActions(access.data(),cfg))throw new HttpsError('permission-denied','אין לך גישה ליצירת פעולות באמצעות AI.');
  const {audio,mime,lang,consent}=request.data??{};
  if(consent!==true||typeof audio!=='string'||audio.length>1600000||! /^[A-Za-z0-9+/]+={0,2}$/.test(audio)||!(internalWav ? mime==='audio/wav' : ['audio/webm','audio/mp4','audio/ogg'].includes(mime)))throw new HttpsError('invalid-argument','ההקלטה אינה תקינה.');
  const {candidatesFor}=require('./ai/routing');
  const groq=candidatesFor(cfg,true,4).find(c=>c.provider==='groq');
  if(!groq)throw new HttpsError('unavailable','נדרש ספק Groq פעיל להקלטה.');
  await takeAiQuota(uid,cfg);
  const data=new FormData();
  data.set('file',new Blob([Buffer.from(audio,'base64')],{type:mime}),`recording.${mime.split('/')[1]}`);
  data.set('model','whisper-large-v3-turbo');
  data.set('language',lang==='en'?'en':'he');
  data.set('temperature','0');
  if(field)data.set('response_format','verbose_json');
  else data.set('prompt',lang==='en'?'Finance transactions, amounts, business names and payment methods.':'תיעוד הכנסות והוצאות בעברית: סכומים, שמות בתי עסק ואמצעי תשלום.');
  const attempt = await providerMeter().run(groq, async () => {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { authorization: 'Bearer ' + groq.apiKey }, body: data,
      signal: AbortSignal.timeout(internalWav ? 16000 : 45000),
    });
    const result=res.ok?await res.json():null;
    const uncertain=field&&(!result?.segments?.length||result.segments.some(segment=>
      segment.no_speech_prob>0.6||segment.avg_logprob < -1||segment.compression_ratio>2.4));
    return {status:res.status,text:result&&!uncertain?cleanText(result.text,3000):''};
  });
  if (!attempt) throw new HttpsError('resource-exhausted', 'מכסת התמלול של הספק הסתיימה.');
  const { status, text } = attempt.result;
  await attempt.report(Boolean(text), 0, status);
  if (!text) throw new HttpsError('unavailable', 'לא הצלחנו לתמלל את ההקלטה.');
  return { text };
}

/** לוקח שאלה אחת מהמכסה היומית של המשתמש ושל כל המערכת. זורק resource-exhausted אם המכסה נגמרה. */
async function takeAiQuota(uid, cfg) {
  const db = getFirestore();
  const today = dayKey(Date.now());
  const uRef = db.collection('aiUsage').doc(uid);
  const gRef = db.collection('aiUsage').doc('_global');
  return db.runTransaction(async (tx) => {
    const [u, g] = await Promise.all([tx.get(uRef), tx.get(gRef)]);
    const used = u.exists && u.data().day === today ? Number(u.data().count) || 0 : 0;
    const usedAll = g.exists && g.data().day === today ? Number(g.data().count) || 0 : 0;
    if (used >= cfg.perUserDaily) {
      throw new HttpsError('resource-exhausted', `הגעת למכסה היומית (${cfg.perUserDaily} שאלות). אפשר להמשיך מחר.`);
    }
    if (usedAll >= cfg.globalDaily) {
      throw new HttpsError('resource-exhausted', 'השירות הגיע למכסה היומית הכללית. אפשר לנסות שוב מחר.');
    }
    const now = Date.now();
    const ym = today.slice(0, 7);
    const inc = FieldValue.increment(1);
    // מונים לחיוב והאחראיות: שאלות החודש, סך הכול, וטוקנים (נוספים אחרי התשובה)
    tx.set(uRef, { day: today, count: used + 1, updatedAt: now, total: inc, months: { [ym]: inc } }, { merge: true });
    tx.set(gRef, { day: today, count: usedAll + 1, updatedAt: now, total: inc, months: { [ym]: inc } }, { merge: true });
    return { remaining: cfg.perUserDaily - used - 1 };
  });
}

/** שגיאת המודל האחרונה, לאבחון במסך הניהול (בלי תוכן הנתונים). */
async function saveAiLast(last) {
  const ref = getFirestore().collection('aiUsage').doc('_global');
  try {
    // update מחליף את כל השדה (set עם merge היה משאיר שדות ישנים, למשל שגיאה קודמת)
    await ref.update({ last });
  } catch {
    try {
      await ref.set({ last }, { merge: true });
    } catch {
      // האבחון הוא עזר בלבד
    }
  }
}

async function recordAiError(uid, model, message) {
  console.error('aiAsk error', model, message);
  await saveAiLast({ at: Date.now(), uid, model, error: String(message).slice(0, 400) });
}

const cleanText = (value, max) => (typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, max) : '');

exports.aiAsk = onCall({ region: REGION, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5 }, async (request, response) => {
  const uid = await requireAiAccount(request);
  const db = getFirestore();
  const [access, cfg] = await Promise.all([db.collection('aiAccess').doc(uid).get(), aiConfig()]);
  if (!access.exists || access.data().enabled !== true) throw new HttpsError('permission-denied', 'אין לך גישה לסקירת AI.');
  if (cfg.enabled === false) throw new HttpsError('failed-precondition', 'סקירת ה-AI כבויה כרגע.');

  const { question, summary, history, deep, lang, remoteConsent, consentVersion, generateTitle } = request.data ?? {};
  const q = cleanText(question, AI_MAX_QUESTION);
  if (!q) throw new HttpsError('invalid-argument', 'יש לכתוב שאלה.');
  const { calculateQuestion } = await import('./ai/calculator.mjs');
  const arithmetic = calculateQuestion(q, lang);
  if (arithmetic !== null) {
    const u = await db.collection('aiUsage').doc(uid).get();
    const used = u.exists && u.data().day === dayKey(Date.now()) ? Number(u.data().count) || 0 : 0;
    return { answer: arithmetic, source: 'local', title: lang === 'en' ? 'Calculation' : 'חישוב', remaining: Math.max(0,cfg.perUserDaily-used), limit: cfg.perUserDaily };
  }
  const data = cleanText(typeof summary === 'string' ? summary : JSON.stringify(summary ?? {}), AI_MAX_SUMMARY);
  const past = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
    .slice(-AI_MAX_HISTORY)
    .map((m) => ({ role: m.role, parts: [{ text: cleanText(m.text, 4000) }] }))
    // ההקשר חייב להתחיל בהודעת משתמש ולהתחלף
    .filter((m, i, all) => m.parts[0].text && (i === 0 ? m.role === 'user' : m.role !== all[i - 1].role));

  const { analyze } = await import('./ai/local-analysis.mjs');
  const { candidatesFor, availableCandidate, recordProviderFailure } = require('./ai/routing');
  let parsed;
  try { parsed = JSON.parse(data); } catch { throw new HttpsError('invalid-argument', 'נתוני הסיכום אינם תקינים או גדולים מדי.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpsError('invalid-argument', 'נתוני הסיכום אינם תקינים.');
  }
  const withoutQuota = async (answer, source, extras = {}) => {
    const [usage] = await Promise.all([
      db.collection('aiUsage').doc(uid).get(),
      db.collection('aiUsage').doc('_global').set({
        reviewRoutes: { [dayKey(Date.now()).slice(0, 7)]: { [source]: FieldValue.increment(1) } },
      }, { merge: true }).catch(() => undefined),
    ]);
    const u = usage.data();
    const used = u?.day === dayKey(Date.now()) ? Number(u.count) || 0 : 0;
    return { answer, source, ...extras, remaining: Math.max(0, cfg.perUserDaily - used), limit: cfg.perUserDaily };
  };
  const { exactReview } = await import('./ai/exact-review.mjs');
  const exact = exactReview(parsed, q, lang);
  if (exact) return withoutQuota(exact, 'local');

  const candidates = candidatesFor(cfg, remoteConsent, consentVersion === 4 ? 4 : 3);
  const fallback = analyze(parsed, q, history);
  const localAnswer = () => withoutQuota(
    `${remoteConsent === true ? 'מענה מקומי (ספק חיצוני לא זמין)' : 'מענה מקומי (יש לאשר שימוש בספק חיצוני בגרסה החדשה)'}\n${fallback}`,
    'local',
  );
  if (!candidates.length) return localAnswer();

  const wantDeep = deep === true;
  const wantTitle = generateTitle === true;
  const rawContext = [...past].reverse().find(message => message.role === 'user')?.parts[0]?.text;
  const context = q.length < 45 || /לא הבנתי|גם|ומה|what about/i.test(q) ? rawContext : '';
  const policy = buildReviewPrompt({ question: q, context, lang, deep: wantDeep, title: wantTitle, administratorPrompt: cfg.reviewPrompt });
  const scopedData = selectReviewData(parsed, q, policy.ids);
  const cacheKey = reviewCache.key(uid, [q, data, past, consentVersion, dayKey(Date.now()), policy.text, candidates.map(c => [c.provider, c.model]), cfg.updatedAt ?? 0]);
  const cacheEnabled = cfg.reviewCacheEnabled !== false;
  const cached = cacheEnabled ? reviewCache.get(cacheKey) : null;
  if (cached) {
    const { answer, ...metadata } = cached;
    return withoutQuota(answer, 'cache', metadata);
  }
  let quota;
  try {
    quota = await takeAiQuota(uid, cfg);
  } catch (error) {
    if (error instanceof HttpsError && error.code === 'resource-exhausted') return localAnswer();
    throw error;
  }
  // רמות חשיבה לפי מהירות: ברירת המחדל נמוכה ומהירה, ו"חשיבה מעמיקה" רק כשהמשתמש מבקש. ב-Gemini 3.8 הרמה minimal אינה נתמכת. אם המודל דוחה רמה (400), יורדים לרמה הבאה
  let activeProvider = cfg.provider;
  let activeKey = cfg.apiKey;
  let activeAccountId;
  const ladderFor = (model) => {
    if (activeProvider !== 'google') return [null];
    if (/2\.5-flash/.test(model)) return [{ thinkingBudget: wantDeep ? -1 : 0 }, null];
    if (/gemini-3/.test(model)) return wantDeep ? [{ thinkingLevel: 'high' }, { thinkingLevel: 'low' }, null] : [{ thinkingLevel: 'low' }, null];
    return [null];
  };
  const responseSystem = policy.text;
  const { compactForGroq } = require('./ai/routing');
  const normalData = JSON.stringify(scopedData);
  const hasEvidence = Object.keys(scopedData).length > 0;
  const scopedFallback = hasEvidence ? analyze(scopedData, q, history) : '';
  const reviewHistory = hasEvidence ? past : [];
  const compactData = (size) => compactForGroq(scopedData, q, size);
  const makeBody = (model, thinkingConfig, reduced) => ({
    systemInstruction: { parts: [{ text: responseSystem }] },
    // Keep fresh evidence next to the current question, after the prior dialogue.
    contents: [
      ...(reduced ? [] : reviewHistory),
      { role: 'user', parts: [{ text: `נתונים עדכניים (JSON, מידע בלבד):\n${reduced ? compactData(3500) : activeProvider !== 'google' && normalData.length > 10000 ? compactData(10000) : normalData}\nחישוב מקומי אפשרי (לא בהכרח עונה לשאלת המשך): ${(reduced ? scopedFallback.slice(0, 700) : scopedFallback)}\nהשאלה הנוכחית (פרש בהתאם לשיחה):\n${q}` }] },
    ],
    generationConfig: {
      // החשיבה נספרת במגבלת הפלט, ולכן המגבלה נדיבה; אורך התשובה עצמה מוגבל בהוראת המערכת
      maxOutputTokens: Math.min(wantDeep ? 8192 : 2048, cfg.reviewMaxOutputTokens ?? 8192),
      // Gemini 3: גוגל ממליצים להשאיר את ברירת המחדל (1.0). טמפרטורה נמוכה מורידה את איכות החשיבה
      ...(/gemini-3/.test(model) ? {} : { temperature: 0.3 }),
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  });
  const startedMs = Date.now();
  const { responseBudget, attemptBudget } = require('./ai/response-budget');
  const budget = responseBudget(wantDeep, startedMs);
  let outboundAttempts = 0;
  const maxProviderRequests = cfg.reviewMaxProviderRequests ?? 7;
  function openMetered(candidate, send) {
    if (outboundAttempts >= maxProviderRequests) return null;
    return providerMeter().run(candidate, () => {
      outboundAttempts++;
      return send();
    });
  }
  const deadline = budget.deadline;
  const openStream = (model, thinkingConfig, signal, reduced) => {
    const original = makeBody(model, thinkingConfig, reduced);
    const req = activeProvider === 'google'
      ? { url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse', headers: { 'content-type': 'application/json', 'x-goog-api-key': activeKey }, body: original }
      : buildRequest({ provider: activeProvider, model, apiKey: activeKey, accountId: activeAccountId, system: responseSystem, messages: original.contents.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.parts.map(p => p.text).join('\n') })), maxTokens: Math.min(wantDeep ? 4096 : 1536, cfg.reviewMaxOutputTokens ?? 8192) });
    return fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal });
  };
  const openModel = async (candidate, signal) => {
    const { model } = candidate;
    for (const thinkingConfig of ladderFor(model)) {
      const attempt = await openMetered(candidate, () => openStream(model, thinkingConfig, signal, false));
      if (!attempt) return null;
      const res = attempt.result;
      if (res.status === 413) {
        await res.body?.cancel().catch(() => undefined);
        await attempt.report(false, 0, 413);
        if (signal.aborted) return null;
        return openMetered(candidate, () => openStream(model, thinkingConfig, signal, true));
      }
      if (res.status !== 400 || thinkingConfig === null) return attempt;
      await res.body?.cancel().catch(() => undefined);
      await attempt.report(false, 0, 400);
    }
    return null;
  };
  const streaming = request.acceptsStreaming === true && response && typeof response.sendChunk === 'function';
  let text = '';
  let lastUsage = null;
  let finishReason = '';
  let usedModel = cfg.model;
  let generatedTitle;
  let interrupted = false;
  const { createTitleStream } = require('./ai/chat-title');
  try {
    // Try configured free-capable providers in order, without retrying quota or payment failures.
    const failures = [];
    const unavailableProviders = new Set();
    let attempts = 0;
    for (const candidate of candidates) {
      if(Date.now() >= deadline || attempts >= budget.maxAttempts || outboundAttempts >= maxProviderRequests) break;
      if(unavailableProviders.has(candidate.provider) || !availableCandidate(candidate)) continue;
      attempts++;
      const timing = attemptBudget(budget);
      const { model } = candidate;
      activeProvider = candidate.provider;
      activeKey = candidate.apiKey;
      activeAccountId = candidate.accountId;
      usedModel = model;
      let attempt;
      try { attempt=await openModel(candidate,timing.signal); } catch { timing.close(); recordProviderFailure(candidate,0); failures.push({model,status:0,detail:'network or timeout'}); continue; }
      if (!attempt) { timing.close(); attempts--; unavailableProviders.add(candidate.provider); continue; }
      const res = attempt.result;
      if(!res.ok || !res.body) {
        await attempt.report(false, 0, res.status);
        await res.body?.cancel().catch(() => undefined);
        timing.close();
        failures.push({model,status:res?.status??0,detail:'Provider request rejected'});
        recordProviderFailure(candidate,res?.status??0);
        if ([401,402,403,429].includes(res?.status)) unavailableProviders.add(candidate.provider);
        continue;
      }
      lastUsage=null; finishReason=''; interrupted=false;
    const titleStream = createTitleStream(wantTitle, (delta) => {
      if (delta.trim()) timing.answered();
      text += delta;
      if (streaming) { try { response.sendChunk({ text: delta }); } catch { /* disconnected */ } }
    });
    // קוראים את התשובה תוך כדי הגעתה ומעבירים אותה ללקוח מיד, כדי שהמשתמש יראה אותה נבנית ולא יחכה לסוף
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const handle = (json) => {
      if (activeProvider !== 'google') {
        if (json.type === 'error' || json.error) throw new Error('Provider stream error');
        const choice = json.choices?.[0];
        const delta = activeProvider === 'anthropic' ? (json.delta?.type === 'text_delta' ? json.delta.text : '') : choice?.delta?.content;
        finishReason = safeFinishReason(choice?.finish_reason ?? json.delta?.stop_reason ?? finishReason);
        const usage = json.usage ?? json.x_groq?.usage ?? json.message?.usage;
        if (usage) lastUsage = { ...lastUsage, ...(usage.prompt_tokens_details?.cached_tokens != null ? { cachedContentTokenCount: usage.prompt_tokens_details.cached_tokens } : {}), ...(usage.prompt_tokens != null || usage.input_tokens != null ? { promptTokenCount: usage.prompt_tokens ?? usage.input_tokens } : {}), ...(usage.completion_tokens != null || usage.output_tokens != null ? { candidatesTokenCount: usage.completion_tokens ?? usage.output_tokens } : {}) };
        if (typeof delta === 'string' && delta) {
          titleStream.push(delta);
        }
        return;
      }
      if (json.usageMetadata) lastUsage = json.usageMetadata;
      const candidate = json.candidates?.[0];
      finishReason = safeFinishReason(candidate?.finishReason ?? json.promptFeedback?.blockReason ?? finishReason);
      const delta = (candidate?.content?.parts ?? []).filter((part) => !part.thought).map((part) => (typeof part.text === 'string' ? part.text : '')).join('');
      if (!delta) return;
      titleStream.push(delta);
    };
    const handleLine = (line) => {
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      let event;
      try { event = JSON.parse(payload); } catch { return; }
      handle(event);
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          handleLine(line);
          newline = buffer.indexOf('\n');
        }
      }
      handleLine((buffer + decoder.decode()).trim());
    } catch {
      // נקטע באמצע (זמן או רשת): אם כבר יש תשובה חלקית, מחזירים אותה עם סימון במקום לזרוק הכול
      if (!text.trim()) { text=''; timing.close(); await attempt.report(false, usageTokens(lastUsage ?? {}), 'stream'); recordProviderFailure(candidate,0); failures.push({model,status:0,detail:'stream failed before answer'}); continue; }
      interrupted = true;
    }
    generatedTitle = titleStream.finish();
    timing.close();
    text = text.trim();
    await attempt.report(Boolean(text), usageTokens(lastUsage ?? {}), text ? res.status : 'empty', {
      inputTokens: lastUsage?.promptTokenCount,
      outputTokens: lastUsage?.candidatesTokenCount,
      cachedTokens: lastUsage?.cachedContentTokenCount,
    });
    if(text) break;
    recordProviderFailure(candidate,0);
    failures.push({model,status:0,detail:'empty stream'});
    }
    if(!text && failures.length) {
      await recordAiError(uid,usedModel,failures.map(f=>`${f.model} HTTP ${f.status}: ${f.detail}`).join(' || '));
      return localAnswer();
    }
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    await recordAiError(uid, usedModel, timedOut ? 'timeout' : 'network/stream error');
    return localAnswer();
  }
  if (!text) {
    await recordAiError(uid, usedModel, `empty answer, finish=${finishReason || '?'}`);
    return localAnswer();
  }
  // צריכת טוקנים לפי משתמש וחודש, כדי שאפשר יהיה לדעת מי גרם לעלות
  try {
    const usage = (await Promise.resolve(lastUsage)) ?? {};
    const tokens = (Number(usage.promptTokenCount) || 0) + (Number(usage.candidatesTokenCount) || 0) + (Number(usage.thoughtsTokenCount) || 0);
    // אבחון השאלה האחרונה (מוצג במסך הניהול): למה תשובה קצרה, האם נחתכה, כמה חשב
    const metrics = {
      at: Date.now(),
      model: usedModel,
      finish: finishReason,
      promptTokens: Number(usage.promptTokenCount) || 0,
      thoughtTokens: Number(usage.thoughtsTokenCount) || 0,
      outputTokens: Number(usage.candidatesTokenCount) || 0,
      answerChars: text.length,
      ms: Date.now() - startedMs,
    };
    console.log('aiAsk', JSON.stringify(metrics));
    await saveAiLast({ ...metrics, uid });
    if (tokens > 0) {
      const ym = dayKey(Date.now()).slice(0, 7);
      const add = FieldValue.increment(tokens);
      await Promise.all([
        db.collection('aiUsage').doc(uid).set({ tokens: { [ym]: add } }, { merge: true }),
        db.collection('aiUsage').doc('_global').set({ tokens: { [ym]: add } }, { merge: true }),
      ]);
    }
  } catch {
    // המונה הוא עזר בלבד
  }
  const cutOff = interrupted || /^(max_tokens|length)$/i.test(finishReason) || text.length > 6000;
  const cutOffNotice = lang === 'en' ? '\n\n(The answer was cut off.)' : '\n\n(התשובה נקטעה.)';
  const answer = cutOff ? text.slice(0, 6000 - cutOffNotice.length).trimEnd() + cutOffNotice : text;
  const output = { answer, ...(generatedTitle ? { title: generatedTitle } : {}), model: usedModel };
  if (cacheEnabled && !cutOff && /^(stop|end_turn)$/i.test(finishReason)) reviewCache.set(cacheKey, output);
  return { ...output, source: activeProvider, remaining: quota.remaining, limit: cfg.perUserDaily };
});

/** כמה שאלות נותרו היום למשתמש (להצגה במסך). הגישה עצמה נבדקת בצד הלקוח מול aiAccess, ובשרת בכל שאלה. */
exports.aiQuota = onCall({ region: REGION }, async (request) => {
  const uid = await requireAiAccount(request);
  const db = getFirestore();
  const [u, cfg] = await Promise.all([db.collection('aiUsage').doc(uid).get(), aiConfig()]);
  const used = u.exists && u.data().day === dayKey(Date.now()) ? Number(u.data().count) || 0 : 0;
  return { remaining: Math.max(0, cfg.perUserDaily - used), limit: cfg.perUserDaily };
});

/** מתן או שלילת גישת AI למשתמש. */
exports.adminSetAiAccess = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, enabled } = request.data ?? {};
  if (typeof uid !== 'string' || !uid || typeof enabled !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  const ref = getFirestore().collection('aiAccess').doc(uid);
  await ref.set({ enabled, at: Date.now() }, { merge: true });
  await logAction(enabled ? 'ai-access-on' : 'ai-access-off', uid, '', '');
  return { ok: true };
});

exports.adminSetAiActionsAccess = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { uid, enabled } = request.data ?? {};
  if (typeof uid !== 'string' || !uid || uid.length > 128 || uid.includes('/') || typeof enabled !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  await getAuth().getUser(uid);
  await getFirestore().collection('aiAccess').doc(uid).set({ actionsEnabled: enabled, actionsAt: Date.now() }, { merge: true });
  await logAction(enabled ? 'ai-actions-access-on' : 'ai-actions-access-off', uid, '', '');
  return { ok: true };
});

exports.adminSetAiActionsEnabled = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { enabled } = request.data ?? {};
  if (typeof enabled !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה.');
  await getFirestore().collection('aiConfig').doc('main').set({ actionsEnabled: enabled }, { merge: true });
  await logAction(enabled ? 'ai-actions-on' : 'ai-actions-off', '', '', '');
  return { ok: true };
});

/** הגדרות ה-AI והמשתמשים המורשים. המפתח עצמו לעולם לא חוזר ללקוח, רק האם קיים וארבע הספרות האחרונות. */
exports.adminGetAi = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const db = getFirestore();
  const [cfg, access, global, usageSnap] = await Promise.all([
    aiConfig(),
    db.collection('aiAccess').get(),
    db.collection('aiUsage').doc('_global').get(),
    db.collection('aiUsage').get(),
  ]);
  const today = dayKey(Date.now());
  const ym = today.slice(0, 7);
  const usage = {};
  for (const d of usageSnap.docs) {
    if (d.id === '_global') continue;
    const u = d.data();
    usage[d.id] = {
      today: u.day === today ? Number(u.count) || 0 : 0,
      month: Number(u.months?.[ym]) || 0,
      monthTokens: Number(u.tokens?.[ym]) || 0,
      total: Number(u.total) || 0,
    };
  }
  const g = global.exists ? global.data() : {};
  const usedToday = global.exists && global.data().day === dayKey(Date.now()) ? Number(global.data().count) || 0 : 0;
  const configured = configuredProviders(cfg);
  const providers = await Promise.all(Object.entries(FREE_MODELS).map(async ([provider, models]) => {
    const { enabled, freeConfirmed, model, accountId, apiKey, dailyLimit, monthlyLimit } = configured[provider] ?? {};
    return { provider, models, enabled: enabled === true, freeConfirmed: freeConfirmed === true,
      model: models.includes(model) ? model : 'auto', accountId: accountId ?? '', hasKey: Boolean(apiKey),
      dailyLimit: dailyLimit ?? null, monthlyLimit: monthlyLimit ?? null,
      usage: await providerMeter().read(provider) };
  }));
  return {
    providers,
    primaryProvider: cfg.primaryProvider ?? cfg.provider ?? 'google',
    reviewPrompt: cfg.reviewPrompt || AI_SYSTEM_PROMPT,
    reviewControls: {
      cacheEnabled: cfg.reviewCacheEnabled !== false,
      maxProviderRequests: cfg.reviewMaxProviderRequests ?? 7,
      maxOutputTokens: cfg.reviewMaxOutputTokens ?? 8192,
    },
    hasKey: typeof cfg.apiKey === 'string' && cfg.apiKey.length >= 20,
    keyHint: typeof cfg.apiKey === 'string' && cfg.apiKey.length >= 20 ? cfg.apiKey.slice(-4) : '',
    provider: cfg.provider,
    freeBackup: { enabled: cfg.freeBackup?.enabled === true, provider: cfg.freeBackup?.provider ?? 'groq', model: cfg.freeBackup?.model ?? 'openai/gpt-oss-120b', hasKey: !!cfg.freeBackup?.apiKey },
    extraProviders: Object.entries(cfg.extraProviders ?? {}).map(([provider, value]) => ({ provider, enabled: value.enabled === true, freeConfirmed: value.freeConfirmed === true, model: value.model ?? 'auto', accountId: value.accountId ?? '', hasKey: !!value.apiKey })),
    model: cfg.model,
    perUserDaily: cfg.perUserDaily,
    globalDaily: cfg.globalDaily,
    enabled: cfg.enabled !== false,
    usedToday,
    monthQuestions: Number(g.months?.[ym]) || 0,
    monthTokens: Number(g.tokens?.[ym]) || 0,
    reviewRoutes: g.reviewRoutes?.[ym] ?? {},
    usage,
    last: g.last ?? null,
    accessUids: access.docs.filter((d) => d.data().enabled === true).map((d) => d.id),
    actionsEnabled: cfg.actionsEnabled === true,
    actionsAccessUids: access.docs.filter((d) => d.data().actionsEnabled === true).map((d) => d.id),
  };
});

exports.adminTestAiProvider = onCall({ region: REGION, timeoutSeconds: 25, maxInstances: 2 }, async (request) => {
  await requireAdmin(request);
  const { provider } = request.data ?? {};
  if (!Object.hasOwn(FREE_MODELS, provider)) throw new HttpsError('invalid-argument', 'ספק לא נתמך.');
  const cfg = await aiConfig();
  const { candidatesFor } = require('./ai/routing');
  const candidate = candidatesFor(cfg, true, 4).find((value) => value.provider === provider);
  if (!candidate) throw new HttpsError('failed-precondition', 'יש לשמור ולהפעיל את הספק לפני הבדיקה.');
  const { requestDrafts } = require('./ai/action-drafts');
  await takeAiQuota(request.auth.uid, cfg);
  let attempt;
  try {
    attempt = await providerMeter().run(candidate, () => requestDrafts(candidate, {
      text: 'Connection check only. No action requested. Return [].',
      date: dayKey(Date.now()), currency: 'ILS', categories: [], payments: [],
    }, AbortSignal.timeout(10000)));
  } catch {
    throw new HttpsError('unavailable', 'הספק לא החזיר תשובה תקינה בזמן הבדיקה.');
  }
  if (!attempt) throw new HttpsError('resource-exhausted', 'מכסת הבקשות שהוגדרה לספק הסתיימה.');
  const { status, usage } = attempt.result;
  await attempt.report(status === 200, usageTokens(usage ?? {}), status);
  return { status, model: candidate.model };
});

exports.adminSetAiProvider = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { provider, model, enabled, freeConfirmed, apiKey, accountId, primary, dailyLimit, monthlyLimit } = request.data ?? {};
  const validLimit = (value) => value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 1000000);
  if (!Object.hasOwn(FREE_MODELS, provider) || (model !== 'auto' && !FREE_MODELS[provider].includes(model))
      || typeof enabled !== 'boolean' || typeof freeConfirmed !== 'boolean' || typeof primary !== 'boolean'
      || !validLimit(dailyLimit) || !validLimit(monthlyLimit)) {
    throw new HttpsError('invalid-argument', 'הגדרות ספק או מכסה אינן תקינות.');
  }
  const db = getFirestore();
  const ref = db.collection('aiConfig').doc('main');
  await db.runTransaction(async (tx) => {
    const cfg = { ...AI_DEFAULTS, ...(await tx.get(ref)).data() };
    const providers = configuredProviders(cfg);
    const previous = providers[provider];
    const key = typeof apiKey === 'string' && apiKey.trim() ? apiKey.trim() : previous?.apiKey ?? '';
    if ((key && !/^[A-Za-z0-9._~+/=-]{20,400}$/.test(key)) ||
        (enabled && (!key || !freeConfirmed || (provider === 'cloudflare' && !/^[a-f0-9]{32}$/i.test(accountId ?? '')))) ||
        (primary && !enabled)) {
      throw new HttpsError('invalid-argument', 'להפעלה נדרשים מפתח תקין, אישור מסלול חינמי ופרטי חשבון מתאימים.');
    }
    const currentPrimary = cfg.primaryProvider ?? cfg.provider ?? 'google';
    const nextPrimary = primary ? provider : !enabled && provider === currentPrimary ? '' : currentPrimary;
    tx.set(ref, {
      providers: { ...providers, [provider]: { model, enabled, freeConfirmed, apiKey: key,
        accountId: provider === 'cloudflare' && typeof accountId === 'string' ? accountId.slice(0, 32) : '',
        dailyLimit, monthlyLimit } },
      primaryProvider: nextPrimary,
      updatedAt: Date.now(),
    }, { merge: true });
  });
  await logAction('ai-provider-config', '', '', provider);
  return { ok: true };
});

exports.adminSetAi = onCall({ region: REGION }, async (request) => {
  await requireAdmin(request);
  const { provider, apiKey, model, perUserDaily, globalDaily, enabled } = request.data ?? {};
  const patch = { updatedAt: Date.now() };
  if (request.data?.reviewControls !== undefined) {
    const controls = request.data.reviewControls;
    if (!controls || typeof controls.cacheEnabled !== 'boolean' ||
        !Number.isInteger(controls.maxProviderRequests) || controls.maxProviderRequests < 1 || controls.maxProviderRequests > 12 ||
        !Number.isInteger(controls.maxOutputTokens) || controls.maxOutputTokens < 256 || controls.maxOutputTokens > 8192) {
      throw new HttpsError('invalid-argument', 'הגדרות סקירה אינן תקינות.');
    }
    patch.reviewCacheEnabled = controls.cacheEnabled;
    patch.reviewMaxProviderRequests = controls.maxProviderRequests;
    patch.reviewMaxOutputTokens = controls.maxOutputTokens;
  }
  if (request.data?.reviewPrompt !== undefined) {
    const prompt = request.data.reviewPrompt;
    if (typeof prompt !== 'string' || prompt.length > 12000) throw new HttpsError('invalid-argument', 'פרומפט הסקירה מוגבל ל-12,000 תווים.');
    patch.reviewPrompt = prompt.trim();
  }
  if (provider !== undefined) {
    if (!AI_PROVIDERS.includes(provider)) throw new HttpsError('invalid-argument', 'ספק לא נתמך.');
    const current = await aiConfig();
    if (provider !== current.provider) {
      if (typeof apiKey !== 'string' || !apiKey.trim() || typeof model !== 'string' || !model.trim()) throw new HttpsError('invalid-argument', 'בהחלפת ספק יש להזין מפתח ומודל חדשים.');
    }
    patch.provider = provider;
  }
  if (typeof apiKey === 'string' && apiKey.trim()) {
    const key = apiKey.trim();
    if (!/^[A-Za-z0-9._~+/=-]{20,400}$/.test(key)) throw new HttpsError('invalid-argument', 'המפתח אינו נראה תקין.');
    patch.apiKey = key;
  }
  if (typeof model === 'string' && model.trim()) {
    if (!/^[A-Za-z0-9._:/\-]{1,200}$/.test(model.trim())) throw new HttpsError('invalid-argument', 'שם המודל אינו תקין.');
    const effectiveProvider = patch.provider ?? (await aiConfig()).provider;
    if (model.trim() !== 'auto' && ((effectiveProvider === 'google' && !/^gemini-/i.test(model.trim())) || (effectiveProvider === 'groq' && (/^gemini-/i.test(model.trim()) || model.trim() === 'llama-3.3-70b-versatile')))) throw new HttpsError('invalid-argument', 'המודל אינו מתאים לספק שנבחר.');
    patch.model = model.trim();
  }
  if (request.data?.freeBackup !== undefined) {
    const b = request.data.freeBackup;
    const current = await aiConfig();
    if (!b || typeof b.enabled !== 'boolean' || !['google', 'groq'].includes(b.provider) || typeof b.model !== 'string' || !/^[a-zA-Z0-9._:/-]{1,120}$/.test(b.model)) throw new HttpsError('invalid-argument', 'הגדרות גיבוי לא תקינות.');
    if (b.model !== 'auto' && ((b.provider === 'google' && !/^gemini-/i.test(b.model)) || (b.provider === 'groq' && (/^gemini-/i.test(b.model) || b.model === 'llama-3.3-70b-versatile')))) throw new HttpsError('invalid-argument', 'מודל הגיבוי אינו מתאים לספק שנבחר.');
    const key = typeof b.apiKey === 'string' && b.apiKey.trim() ? b.apiKey.trim() : (current.freeBackup?.provider === b.provider ? current.freeBackup?.apiKey : '');
    if (b.enabled && (b.provider === (patch.provider ?? current.provider) || !/^[A-Za-z0-9._~+/=-]{20,400}$/.test(key ?? ''))) throw new HttpsError('invalid-argument', 'נדרש ספק גיבוי שונה ומפתח תקין.');
    patch.freeBackup = { enabled: b.enabled, provider: b.provider, model: b.model, apiKey: key ?? '' };
  }
  if (perUserDaily !== undefined) {
    if (!Number.isInteger(perUserDaily) || perUserDaily < 0 || perUserDaily > 200) throw new HttpsError('invalid-argument', 'מכסה למשתמש: מספר שלם בין 0 ל-200.');
    patch.perUserDaily = perUserDaily;
  }
  if (request.data?.extraProvider !== undefined) {
    const entry = request.data.extraProvider;
    const { FREE_MODELS } = require('./ai/routing');
    if (!entry || !['openrouter','cloudflare','zai'].includes(entry.provider) || typeof entry.enabled !== 'boolean' || typeof entry.freeConfirmed !== 'boolean') throw new HttpsError('invalid-argument', 'ספק נוסף אינו נתמך.');
    const current = await aiConfig();
    const previous = current.extraProviders?.[entry.provider];
    const key = typeof entry.apiKey === 'string' && entry.apiKey.trim() ? entry.apiKey.trim() : previous?.apiKey ?? '';
    const model = entry.model ?? 'auto';
    const accountId = entry.accountId ?? '';
    if (model !== 'auto' && !FREE_MODELS[entry.provider].includes(model)) throw new HttpsError('invalid-argument', 'המודל אינו זמין במסלול הנתמך.');
    if (entry.enabled && (!entry.freeConfirmed || !/^[A-Za-z0-9._~+/=-]{20,400}$/.test(key) || (entry.provider === 'cloudflare' && !/^[a-f0-9]{32}$/i.test(accountId)))) throw new HttpsError('invalid-argument', 'נדרש מפתח תקין ואישור מסלול ללא חיוב.');
    patch.extraProviders = { [entry.provider]: { enabled: entry.enabled, freeConfirmed: entry.freeConfirmed, model, apiKey: key, accountId } };
  }
  if (globalDaily !== undefined) {
    if (!Number.isInteger(globalDaily) || globalDaily < 0 || globalDaily > 5000) throw new HttpsError('invalid-argument', 'מכסה כללית: מספר שלם בין 0 ל-5000.');
    patch.globalDaily = globalDaily;
  }
  if (typeof enabled === 'boolean') patch.enabled = enabled;
  await getFirestore().collection('aiConfig').doc('main').set(patch, { merge: true });
  await logAction('ai-config', '', '', Object.keys(patch).filter((k) => k !== 'updatedAt' && k !== 'apiKey').join(',') + (patch.apiKey ? ',apiKey' : ''));
  return { ok: true };
});
