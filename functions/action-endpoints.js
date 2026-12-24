'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { requireActiveAccount, requirePhoneAccount, REGION, dayKey } = require('./access');
const { secrets, providerMeter, usageTokens, takeAiQuota, cleanText } = require('./ai-runtime');
const { personalConfig } = require('./ai/personal');

exports.aiDraftActions = onCall(
  { secrets, region: REGION, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5 },
  (request) => draftActions(request),
);
async function draftActions(request, phoneSegments, authorize = requireActiveAccount) {
  const uid = await authorize(request);
  const cfg = await personalConfig(getFirestore(), uid, request.data);
  const raw = request.data ?? {};
  if (raw.consent !== true) throw new HttpsError('failed-precondition', 'יש לאשר שליחת הטקסט לספק AI.');
  const {
    requestDrafts,
    prepareActionInput,
    structuredCandidate,
    validDate,
    MAX_DRAFTS,
  } = require('./ai/action-drafts');
  const text = cleanText(raw.text, 3000);
  if (
    !text ||
    raw.text.length > 3000 ||
    !validDate(raw.date) ||
    !['ILS', 'USD', 'EUR', 'GBP'].includes(raw.currency)
  ) {
    throw new HttpsError('invalid-argument', 'יש להזין תיאור של עד 3,000 תווים ותאריך תקין.');
  }
  const cleanList = (rows, key, max) =>
    Array.isArray(rows)
      ? rows
          .slice(0, max)
          .filter(
            (x) =>
              x &&
              ['income', 'expense'].includes(x.type) &&
              typeof x[key] === 'string' &&
              typeof x.name === 'string',
          )
          .map((x) => ({ type: x.type, [key]: cleanText(x[key], 150), name: cleanText(x.name, 120) }))
      : [];
  const input = {
    text,
    date: raw.date,
    currency: raw.currency,
    categories: cleanList(raw.categories, 'id', 500),
    payments: cleanList(raw.payments, 'key', 50),
  };
  const local = phoneSegments ? { drafts: [], segments: phoneSegments } : prepareActionInput(input);
  if (local.overLimit) throw new HttpsError('invalid-argument', 'אפשר להכין עד 20 פעולות בכל בקשה.');
  if (!local.segments.length) return { drafts: local.drafts, unresolved: [], provider: 'local' };

  const { candidatesFor, availableCandidate, recordProviderFailure } = require('./ai/routing');
  const candidates = candidatesFor(cfg, true, 4).sort(
    (a, b) => Number(structuredCandidate(b)) - Number(structuredCandidate(a)),
  );
  const partial = { drafts: local.drafts, unresolved: local.segments.map((s) => s.text), provider: 'local' };
  if (!candidates.some((c) => availableCandidate(c))) {
    if (local.drafts.length) return partial;
    throw new HttpsError('unavailable', 'אין ספק AI זמין כרגע.');
  }
  const quota = await takeAiQuota(uid, cfg).catch((error) => {
    if (error.code === 'resource-exhausted' && local.drafts.length) return null;
    throw error;
  });
  if (!quota) return partial;

  let calls = 0;
  let best = null;
  const requestInput = { ...input, segments: local.segments };
  for (const candidate of candidates) {
    if (calls >= (phoneSegments ? 2 : 5)) break;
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
        const ym = dayKey(Date.now()).slice(0, 7);
        const add = FieldValue.increment(tokens);
        await Promise.all([
          getFirestore()
            .collection('aiUsage')
            .doc(uid)
            .set({ tokens: { [ym]: add } }, { merge: true }),
          getFirestore()
            .collection('aiUsage')
            .doc('_global')
            .set({ tokens: { [ym]: add } }, { merge: true }),
        ]).catch(() => undefined);
      }
      if (result.status !== 200) {
        if (result.status !== 422) recordProviderFailure(candidate, result.status);
        continue;
      }
      if (!result.drafts.length) continue;
      if (
        !best ||
        result.unresolved.length < best.result.unresolved.length ||
        (result.unresolved.length === best.result.unresolved.length &&
          result.drafts.length > best.result.drafts.length)
      ) {
        best = { result, candidate };
      }
      if (!result.unresolved.length) break;
    } catch {
      recordProviderFailure(candidate, 0);
    }
  }
  if (!best) {
    if (local.drafts.length) return partial;
    throw new HttpsError('unavailable', 'לא הצלחנו להכין פעולות באמצעות AI. אפשר לנסות שוב או להזין ידנית.');
  }
  const drafts = [...local.drafts, ...best.result.drafts].sort((a, b) => a.sourceId - b.sourceId);
  if (drafts.length > MAX_DRAFTS)
    throw new HttpsError('invalid-argument', 'זוהו יותר מ־20 פעולות. יש לפצל את התיאור.');
  return {
    drafts,
    unresolved: best.result.unresolved.map((s) => s.text),
    provider: best.candidate.provider,
    model: best.candidate.model,
    remaining: quota.remaining,
  };
}

exports.aiTranscribeAction = onCall(
  { secrets, region: REGION, timeoutSeconds: 60, maxInstances: 5 },
  (request) => transcribeAction(request, false),
);
Object.assign(
  exports,
  require('./phone/bridge')({ secrets, region: REGION, transcribe: (req, wav, field) => transcribeAction(req, wav, field, requirePhoneAccount),
    draftActions: (req, segments) => draftActions(req, segments, requirePhoneAccount) }),
);
async function transcribeAction(request, internalWav, field, authorize = requireActiveAccount) {
  const uid = await authorize(request);
  const cfg = await personalConfig(getFirestore(), uid, request.data);
  const { audio, mime, lang, consent } = request.data ?? {};
  if (
    consent !== true ||
    typeof audio !== 'string' ||
    audio.length > 1600000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(audio) ||
    !(internalWav ? mime === 'audio/wav' : ['audio/webm', 'audio/mp4', 'audio/ogg'].includes(mime))
  )
    throw new HttpsError('invalid-argument', 'ההקלטה אינה תקינה.');
  const { candidatesFor } = require('./ai/routing');
  const groq = candidatesFor(cfg, true, 4).find((c) => c.provider === 'groq');
  if (!groq) throw new HttpsError('unavailable', 'נדרש ספק Groq פעיל להקלטה.');
  await takeAiQuota(uid, cfg);
  const data = new FormData();
  data.set(
    'file',
    new Blob([Buffer.from(audio, 'base64')], { type: mime }),
    `recording.${mime.split('/')[1]}`,
  );
  data.set('model', 'whisper-large-v3-turbo');
  data.set('language', lang === 'en' ? 'en' : 'he');
  data.set('temperature', '0');
  if (field) data.set('response_format', 'verbose_json');
  else
    data.set(
      'prompt',
      lang === 'en'
        ? 'Finance transactions, amounts, business names and payment methods.'
        : 'תיעוד הכנסות והוצאות בעברית: סכומים, שמות בתי עסק ואמצעי תשלום.',
    );
  const attempt = await providerMeter().run(groq, async () => {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      redirect: 'error',
      headers: { authorization: 'Bearer ' + groq.apiKey },
      body: data,
      signal: AbortSignal.timeout(internalWav ? 16000 : 45000),
    });
    const result = res.ok ? await res.json() : null;
    const uncertain =
      field &&
      (!result?.segments?.length ||
        result.segments.some(
          (segment) =>
            segment.no_speech_prob > 0.6 || segment.avg_logprob < -1 || segment.compression_ratio > 2.4,
        ));
    return { status: res.status, text: result && !uncertain ? cleanText(result.text, 3000) : '' };
  });
  if (!attempt) throw new HttpsError('resource-exhausted', 'מכסת התמלול של הספק הסתיימה.');
  const { status, text } = attempt.result;
  await attempt.report(Boolean(text), 0, status);
  if (!text) throw new HttpsError('unavailable', 'לא הצלחנו לתמלל את ההקלטה.');
  return { text };
}
