'use strict';
const { onRequest } = require('firebase-functions/v2/https');
const { timingSafeEqual } = require('node:crypto');
const { linesOf, linkedState, seal } = require('./lines');
const { fail, end, read } = require('./core');
const { businesses } = require('./spaces');
const { processJob } = require('./automatic');
const { checkBusinessSession } = require('./authorization');
const {
  independent,
  validatePair,
  speechEpoch,
  config,
  access,
  digits,
  random,
  today,
  allowsBusinesses,
} = require('./session');
const { download } = require('./recording');
const vaultEnabled = require('../ai/vault-mode');
const guided = require('./guided');

module.exports = function installIncoming(opts, { secrets, transcribe }) {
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
        if (!s.phase.startsWith('guided')) fail();
        await access(t, db, s.uid, false);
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
          let defaults = {};
          if (!link) {
            const guard = db.doc('phoneAttempts/' + number);
            let key, codeRef, code;
            // Every retry needs a new value name, or Yemot reuses the old answer.
            const pins = ['pin', 'pin2', 'pin3', 'pin4', 'pin5'];
            const tried = pins.findLastIndex((name) => Object.hasOwn(b, name));
            const askPin = (name, text) => 'read=t-' + text + '=' + name + ',,10,10,18,No,,,,,,Ok,none';
            if (tried < 0) {
              key = hash('invite:' + number);
              codeRef = db.doc('phoneCodes/' + key);
              code = (await t.get(codeRef)).data();
              if (code?.directId && code.until > now) {
                const confirm = 'join' + hash(code.directId + ':' + call).slice(0, 12);
                const names = [confirm, confirm + 'b', confirm + 'c'];
                const asked = names.findLastIndex((name) => Object.hasOwn(b, name));
                const answer = asked < 0 ? undefined : b[names[asked]];
                if (answer === '1') {
                  if (code.until <= Date.now()) fail();
                } else if (answer === '2') code = null;
                else if (asked < names.length - 1)
                  return read(
                    'אם ביקשתם באפליקציה לחבר את המספר הזה לחשבון שלכם בחמש הדקות האחרונות הקישו אחת לאישור.t-אם לא ביקשתם חיבור נתקו כעת.t-להקשת קוד הקישו שתיים',
                    names[asked + 1],
                  );
                else return end('המספר לא חובר');
              } else code = null;
              if (!code)
                return askPin(
                  'pin',
                  'ברוכים הבאים לניהול כספים.t-כדי לחבר את מספר הטלפון לחשבון שלכם פתחו באפליקציה את מסך הוספת פעולות באמצעות בינה מלאכותית ובחרו ברישום פעולות בטלפון.t-הפיקו קוד חד פעמי והקישו אותו כעת.t-בשיחות הבאות מהמספר הזה לא תצטרכו להקיש קוד נוסף',
                );
            } else {
              const attempt = (await t.get(guard)).data();
              const count = attempt?.until > now ? attempt.count : 0;
              if (count >= 5) return end('נסו שוב בעוד רבע שעה');
              const pin = b[pins[tried]],
                next = pins[tried + 1];
              if (typeof pin !== 'string' || !/^\d{10}$/.test(pin))
                return next ? askPin(next, 'יש להקיש קוד בן עשר ספרות') : end('המספר לא חובר');
              key = hash('code:' + pin);
              codeRef = db.doc('phoneCodes/' + key);
              code = (await t.get(codeRef)).data();
              if (!code || code.until <= now) {
                t.set(guard, { count: count + 1, until: now + 900000, expiresAt: new Date(now + 900000) });
                return next && count + 1 < 5
                  ? askPin(next, 'הקוד שגוי או פג תוקף נסו שוב')
                  : end('הקוד שגוי או פג תוקף');
              }
            }
            const owner = db.doc('phoneOwners/' + hash('uid:' + code.uid)),
              old = (await t.get(owner)).data();
            if (
              old?.pending !== key ||
              old.directId !== code.directId ||
              !(await validatePair(t, db, code.uid, old, code.epoch))
            )
              fail();
            link = { uid: code.uid, epoch: code.epoch, version: random(), speechEpoch: speechEpoch(code) };
            const lines = linesOf(old);
            lines.push({ ...seal(b.ApiPhone, number, code.uid, hash), independent: true });
            defaults = old.defaults || {};
            t.set(owner, linkedState(lines, code.epoch, defaults));
            t.create(linkRef, link);
            t.delete(codeRef);
            t.delete(guard);
          } else {
            const owner = db.doc('phoneOwners/' + hash('uid:' + link.uid));
            const old = (await t.get(owner)).data(),
              lines = linesOf(old);
            const index = lines.findIndex((line) => line.number === number);
            if (index < 0 || old.epoch !== link.epoch) fail();
            if (!(await validatePair(t, db, link.uid, old, link.epoch))) return end('יש לשייך מחדש באפליקציה');
            defaults = old.defaults || {};
            if (allowsBusinesses(link)) available = await businesses(t, db, link.uid);
            if (!lines[index].sealed || !independent(old)) {
              if (!lines[index].sealed) lines[index] = { ...lines[index], ...seal(b.ApiPhone, number, link.uid, hash) };
              for (const line of lines) line.independent = true;
              t.set(owner, { ...old, lines });
            }
          }
          const session = {
            ...link,
            call,
            phone: number,
            dry,
            id: 'tel_' + random(),
            until: now + 300000,
            expiresAt: new Date(now + 300000),
            phoneOnly: true,
            defaults,
            manualOnly: !vaultEnabled || speechEpoch(link) === null,
            sequence: 0,
          };
          session.prompt = guided.begin(session, available);
          t.create(ref, session);
          return session.prompt;
        }
        if (s.phase === 'closed') return end('השיחה הסתיימה');
        const beforeCheck = performance.now();
        await verify(t, s, linkDoc.data());
        authMs = Math.round(performance.now() - beforeCheck);
        stage = 'menu';
        const replay = !Object.hasOwn(b, s.key);
        let job;
        const previousId = s.id;
        let prompt = replay ? s.prompt : guided.guidedStep(s, b, random, today());
        // Only consult speech permissions when entering recorded entry.
        if (!replay && (s.phase === 'guidedAction' || s.id !== previousId)) {
          const expected = speechEpoch(linkDoc.data());
          const grant = expected === null ? null : (await t.get(db.doc('aiAccess/' + s.uid))).data();
          s.manualOnly =
            !vaultEnabled ||
            grant?.actionsEnabled !== true ||
            grant.personal !== true ||
            !grant.providers?.includes('groq') ||
            (grant.actionsAt || 0) !== expected;
        }
        if (s.businesses?.length && s.phase !== 'closed') {
          const current = await businesses(t, db, s.uid);
          if (
            current.length !== s.businesses.length ||
            current.some((item, i) => {
              const previous = s.businesses[i];
              return item.id !== previous.id || item.name !== previous.name || item.include !== previous.include;
            })
          ) {
            prompt = guided.refresh(s, current);
            s.prompt = prompt;
            s.until = now + 300000;
            s.expiresAt = new Date(s.until);
            t.set(ref, s);
            return prompt;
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
          prompt = guided.saved(s, dry);
        } else if (prompt.undo) {
          prompt = await guided.undo(t, db, s);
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
      return res.send(outcome);
    } catch {
      return res.send(end('לא ניתן לאשר את הפעולה בדקו באפליקציה לפני ניסיון נוסף'));
    } finally {
      const totalMs = Math.round(performance.now() - started);
      if (totalMs >= 1500)
        console.info(JSON.stringify({ event: 'slowPhoneRequest', stage, totalMs, configMs, authMs, listMs, attempts }));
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
