'use strict';
const { onRequest } = require('firebase-functions/v2/https');
const { timingSafeEqual } = require('node:crypto');
const { linesOf, linkedState, seal } = require('./lines');
const { extract, prepare, preview } = require('./batch');
const { notice } = require('./actions');
const { fail, step, end, read } = require('./core');
const { businesses } = require('./spaces');
const { processJob } = require('./automatic');
const { checkBusinessSession } = require('./authorization');
const {
  independent,
  validatePair,
  speechEpoch,
  config,
  access,
  category,
  digits,
  random,
  today,
  catOK,
  allowsBusinesses,
} = require('./session');
const { download } = require('./recording');
const vaultEnabled = require('../ai/vault-mode');
const guided = require('./guided');

module.exports = function installIncoming(opts, { secrets, transcribe, draftActions }) {
  const phoneExpense = onRequest({ ...opts, secrets }, async (req, res) => {
    const started = performance.now();
    let stage = 'config',
      configMs = 0,
      authMs = 0,
      listMs = 0,
      attempts = 0;
    res.set('Cache-Control', 'no-store').type('text/plain');
    try {
      const b = req.body;
      if (
        req.method !== 'POST' ||
        !req.is('application/x-www-form-urlencoded') ||
        req.rawBody.length > 8192 ||
        typeof b?.secret !== 'string' ||
        !/^[a-f0-9]{64}$/.test(b.secret) ||
        !digits(b.ApiPhone) ||
        typeof b.ApiCallId !== 'string' ||
        !/^[-\w.]{1,100}$/.test(b.ApiCallId)
      )
        fail();
      const { db, c, hash } = await config();
      if (!timingSafeEqual(Buffer.from(b.secret), Buffer.from(c.hook)) || c.did !== b.ApiDID) fail();
      configMs = Math.round(performance.now() - started);
      stage = 'session';
      const number = hash('number:' + b.ApiPhone),
        call = hash('call:' + c.did + ':' + b.ApiCallId);
      const linkRef = db.doc('phoneLinks/' + number),
        ref = db.doc('phoneCalls/' + call);
      const dry = c.live !== true;
      async function verify(t, s, link) {
        if (!s || s.phone !== number || s.call !== call || s.until <= Date.now() || s.dry !== dry) fail();
        if (link?.uid !== s.uid || link.version !== s.version || link.epoch !== s.epoch) fail();
        if (s.phase.startsWith('guided') && s.phoneOnly === true) {
          if (c.guided === false) fail();
          await access(t, db, s.uid, false);
        } else if (link.epoch !== (await access(t, db, s.uid))) fail();
        checkBusinessSession(link, s);
        return true;
      }
      const outcome = await db.runTransaction(async (t) => {
        attempts++;
        const [sessionDoc, linkDoc] = await t.getAll(ref, linkRef);
        const now = Date.now(),
          s = sessionDoc.data();
        if (!s) {
          let link = linkDoc.data();
          let available = [];
          if (!link) {
            const guard = db.doc('phoneAttempts/' + number);
            let key, codeRef, code;
            if (!b.pin) {
              key = hash('invite:' + number);
              codeRef = db.doc('phoneCodes/' + key);
              code = (await t.get(codeRef)).data();
              if (code?.directId && code.until > now) {
                const confirm = 'join' + hash(code.directId + ':' + call).slice(0, 12);
                if (!Object.hasOwn(b, confirm))
                  return read(
                    'אם ביקשתם באפליקציה לחבר את המספר הזה לחשבון שלכם בחמש הדקות האחרונות הקישו אחת לאישור.t-אם לא ביקשתם חיבור נתקו כעת.t-להקשת קוד הקישו שתיים',
                    confirm,
                  );
                if (b[confirm] === '1') {
                  if (code.until <= Date.now()) fail();
                } else if (b[confirm] === '2') code = null;
                else return end('המספר לא חובר');
              } else code = null;
              if (!code)
                return 'read=t-ברוכים הבאים לניהול כספים.t-כדי לחבר את מספר הטלפון לחשבון שלכם פתחו באפליקציה את מסך הוספת פעולות באמצעות בינה מלאכותית ובחרו ברישום פעולות בטלפון.t-הפיקו קוד חד פעמי והקישו אותו כעת.t-בשיחות הבאות מהמספר הזה לא תצטרכו להקיש קוד נוסף=pin,,10,10,18,No';
            } else {
              const attempt = (await t.get(guard)).data();
              const count = attempt?.until > now ? attempt.count : 0;
              if (count >= 5) return end('נסו שוב בעוד רבע שעה');
              if (typeof b.pin !== 'string' || !/^\d{10}$/.test(b.pin)) fail();
              key = hash('code:' + b.pin);
              codeRef = db.doc('phoneCodes/' + key);
              code = (await t.get(codeRef)).data();
              if (!code || code.until <= now) {
                t.set(guard, { count: count + 1, until: now + 900000, expiresAt: new Date(now + 900000) });
                return end('הקוד שגוי או פג תוקף');
              }
            }
            const owner = db.doc('phoneOwners/' + hash('uid:' + code.uid)),
              old = (await t.get(owner)).data();
            if (
              old?.pending !== key ||
              old.directId !== code.directId ||
              !(await validatePair(t, db, code.uid, old, code.epoch, c.guided !== false))
            )
              fail();
            link = { uid: code.uid, epoch: code.epoch, version: random() };
            if (c.guided !== false) link.speechEpoch = speechEpoch(code);
            const lines = linesOf(old);
            lines.push({ ...seal(b.ApiPhone, number, code.uid, hash), independent: c.guided !== false });
            t.set(owner, linkedState(lines, code.epoch, old.defaults || {}));
            t.create(linkRef, link);
            t.delete(codeRef);
            t.delete(guard);
          } else {
            const owner = db.doc('phoneOwners/' + hash('uid:' + link.uid));
            const old = (await t.get(owner)).data(),
              lines = linesOf(old);
            const index = lines.findIndex((line) => line.number === number);
            if (index < 0 || old.epoch !== link.epoch) fail();
            if (!(await validatePair(t, db, link.uid, old, link.epoch, c.guided !== false)))
              return end('יש לשייך מחדש באפליקציה');
            if (c.guided !== false && allowsBusinesses(link)) available = await businesses(t, db, link.uid);
            if (!lines[index].sealed || (c.guided !== false && !independent(old))) {
              if (!lines[index].sealed)
                lines[index] = { ...lines[index], ...seal(b.ApiPhone, number, link.uid, hash) };
              if (c.guided !== false) for (const line of lines) line.independent = true;
              t.set(owner, { ...old, lines });
            }
          }
          const session = {
            ...link,
            call,
            phone: number,
            phase: 'agree',
            dry,
            id: 'tel_' + random(),
            until: now + 300000,
            expiresAt: new Date(now + 300000),
          };
          if (c.guided !== false) {
            session.phoneOnly = true;
            session.manualOnly = !vaultEnabled || speechEpoch(link) === null;
            session.sequence = 0;
            session.prompt = guided.begin(session, available);
          }
          t.create(ref, session);
          return (
            session.prompt ||
            read(
              (dry ? 'בדיקה ללא שמירה ' : '') +
                'ברוכים הבאים לניהול כספים.t-להוספת פעולות באמצעות בינה מלאכותית הקישו אחת',
              'agree',
            )
          );
        }
        if (s.phase === 'closed') return end('השיחה הסתיימה');
        const beforeCheck = performance.now();
        await verify(t, s, linkDoc.data());
        authMs = Math.round(performance.now() - beforeCheck);
        stage = s.phase.startsWith('guided') ? 'menu' : 'classic';
        if (s.phase.startsWith('guided')) {
          const replay = !Object.hasOwn(b, s.key);
          // Only consult speech permissions when entering recorded entry.
          if (!replay && s.phase === 'guidedMain' && b[s.key] === '1') {
            const expected = speechEpoch(linkDoc.data());
            const grant = expected === null ? null : (await t.get(db.doc('aiAccess/' + s.uid))).data();
            s.manualOnly =
              !vaultEnabled ||
              grant?.actionsEnabled !== true ||
              grant.personal !== true ||
              !grant.providers?.includes('groq') ||
              (grant.actionsAt || 0) !== expected;
          }
          let job;
          let prompt = replay ? s.prompt : guided.guidedStep(s, b, random, today());
          if (s.businesses?.length) {
            const current = await businesses(t, db, s.uid);
            if (
              current.length !== s.businesses.length ||
              current.some((item, i) => {
                const previous = s.businesses[i];
                return item.id !== previous.id || item.name !== previous.name || item.include !== previous.include;
              })
            ) {
              t.set(ref, { phase: 'closed', expiresAt: new Date(now + 86400000) });
              return end('רשימת העסקים השתנתה אנא חייגו מחדש');
            }
          }
          if (replay) return prompt;
          if (prompt.categories) prompt = await guided.categoryPrompt(t, db, s, dry);
          else if (prompt.save) {
            if (!dry && s.manualOnly) {
              t.create(db.doc('users/' + s.uid + '/notificationEvents/' + s.id), {
                title: 'פעולה מהטלפון ממתינה להשלמה',
                body: s.draft.text,
                date: now,
                popup: true,
                phoneDraft: s.draft,
              });
            } else if (!dry) {
              job = {
                uid: s.uid,
                id: s.id,
                phone: s.phone,
                version: s.version,
                epoch: s.epoch,
                draft: s.draft,
              };
              t.create(db.doc('users/' + s.uid + '/notificationEvents/' + s.id), {
                title: 'פעולה מהטלפון ממתינה להשלמה',
                body: s.draft.text,
                date: now,
                popup: false,
                phoneDraft: s.draft,
                processingUntil: now + 60000,
              });
            }
            delete s.draft;
            prompt = guided.post(
              s,
              dry
                ? 'ניסוי ללא שמירה'
                : s.manualOnly
                  ? 'הטיוטה נשלחה להשלמה באפליקציה'
                  : 'הפעולה נקלטה בהצלחה אם יידרשו פרטים נוספים תתקבל הודעה באפליקציה',
            );
          } else if (prompt.list) {
            const listStart = performance.now();
            stage = s.list.shopping ? 'shopping' : 'tasks';
            prompt = dry
              ? guided.post(s, 'השמעת רשימות אינה זמינה במצב בדיקה')
              : await guided.listPrompt(t, db, s, prompt.mark === true, now);
            listMs = Math.round(performance.now() - listStart);
          } else if (prompt.account) {
            stage = 'account';
            const message = dry
              ? 'בירור יתרה ותנועות אינו זמין במצב בדיקה'
              : await guided.accountMessage(t, db, s.uid, prompt.account, today(), s);
            prompt = prompt.account === 4 ? guided.combinedPost(s, message) : guided.post(s, message);
          }
          if (s.phase === 'closed') t.set(ref, { phase: 'closed', expiresAt: new Date(now + 86400000) });
          else {
            s.prompt = prompt;
            s.until = now + 300000;
            s.expiresAt = new Date(s.until);
            t.set(ref, s);
          }
          return job ? { job, prompt } : prompt;
        }
        const next = step(s, { ...b, ApiPhone: number, ApiCallId: call }, (x) => x, now);
        const close = () => t.set(ref, { phase: 'closed', expiresAt: new Date(now + 86400000) });
        if (next.commit) {
          const items = s.items;
          if (!items?.length) fail();
          // Firestore transactions require all reads before the first write.
          for (const { row } of items) {
            if (!row?.categoryId) continue;
            const cat = await category(t, db, s.uid, row.categoryId);
            if (!cat || cat.name !== row.categoryName || cat.type !== row.type) fail();
          }
          const base = 'users/' + s.uid + '/';
          if (!dry)
            for (const { id, kind, row, partial } of items) {
              const refEvent = db.doc(base + 'notificationEvents/' + id);
              if (partial)
                t.create(refEvent, {
                  title: 'פעולה מהטלפון ממתינה להשלמה',
                  body: partial.text,
                  date: now,
                  popup: true,
                  phoneDraft: partial,
                });
              else {
                const { collection, event } = notice(kind, row, now);
                t.create(db.doc(base + collection + '/' + id), row);
                t.create(refEvent, event);
              }
            }
          close();
          const pending = items.filter((x) => x.partial).length;
          if (dry) return end('לא נשמר דבר');
          if (items.length === 1) return end(pending ? 'הטיוטה נשלחה להשלמה במרכז ההודעות' : 'הפעולה נשמרה');
          return end(
            'נשמרו ' + (items.length - pending) + ' פעולות' + (pending ? ' ונשלחו להשלמה ' + pending : ''),
          );
        }
        if (s.phase === 'closed') close();
        else t.set(ref, s);
        return next;
      });
      if (outcome.job) {
        stage = 'saving';
        // Keep the request alive until processing ends, even if the caller hangs up.
        // Only the transaction which created the draft can reach this branch.
        try {
          await finishApproved(db, c, outcome.job);
        } catch {
          return res.send(outcome.prompt);
        }
        return res.send(outcome.prompt);
      }
      if (!outcome.file) return res.send(outcome);
      stage = 'speech';
      const check = async (t) => {
        const [sessionDoc, linkDoc] = await t.getAll(ref, linkRef);
        const s = sessionDoc.data();
        if (s?.phase !== 'working' || s.file !== outcome.file) fail();
        await verify(t, s, linkDoc.data());
        return { s };
      };
      const audio = await download(outcome.file, c.token);
      const { s } = await db.runTransaction(check);
      const { text } = await transcribe(
        { auth: { uid: s.uid }, data: { audio, consent: true, mime: 'audio/wav', lang: 'he' } },
        true,
      );
      const { cats, defaults } = await db.runTransaction(async (t) => {
        await check(t);
        const owner = (await t.get(db.doc('phoneOwners/' + hash('uid:' + s.uid)))).data();
        const cats = (await t.get(db.collection('users/' + s.uid + '/categories'))).docs
          .map((d) => ({ ...d.data(), id: d.id }))
          .filter(catOK);
        return { cats, defaults: owner?.defaults || {} };
      });
      // Provider calls and ID generation stay outside retryable transactions.
      const spokenDate = today();
      const drafts = await extract(text, spokenDate, cats, s.uid, draftActions, defaults);
      const items = drafts.map((d, i) => prepare(d, i ? 'tel_' + random() : s.id, cats, Date.now()));
      return res.send(
        await db.runTransaction(async (t) => {
          const { s } = await check(t);
          s.phase = 'review';
          s.items = items;
          s.spokenDate = spokenDate;
          t.set(ref, s);
          return preview(s, text);
        }),
      );
    } catch {
      return res.send(end('לא ניתן לאשר את הפעולה בדקו באפליקציה לפני ניסיון נוסף'));
    } finally {
      const totalMs = Math.round(performance.now() - started);
      if (totalMs >= 1500)
        console.info(
          JSON.stringify({ event: 'slowPhoneRequest', stage, totalMs, configMs, authMs, listMs, attempts }),
        );
    }
  });
  async function finishApproved(db, c, job) {
    await processJob({
      db,
      job,
      async authorize(t, job) {
        if (c.live !== true) return false;
        const link = (await t.get(db.doc('phoneLinks/' + job.phone))).data();
        if (link?.uid !== job.uid || link.version !== job.version || link.epoch !== job.epoch) return false;
        try {
          const consent = speechEpoch(link);
          if (!vaultEnabled || consent === null || (await access(t, db, job.uid)) !== consent) return false;
          return (
            !job.draft.businessId ||
            (allowsBusinesses(link) &&
              (await businesses(t, db, job.uid)).some((item) => item.id === job.draft.businessId))
          );
        } catch (error) {
          if (error.message === 'invalid phone session') return false;
          throw error;
        }
      },
      async speech(uid, file, field) {
        if (!vaultEnabled) return '';
        const audio = await download(file, c.token);
        const result = await transcribe(
          { auth: { uid }, data: { audio, consent: true, mime: 'audio/wav', lang: 'he' } },
          true,
          field,
        );
        return result.text;
      },
    });
  }
  return phoneExpense;
};
