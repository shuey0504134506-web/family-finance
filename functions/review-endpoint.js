'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { safeFinishReason } = require('./security');
const { requireActiveAccount, REGION, dayKey } = require('./access');
const { secrets, providerMeter, usageTokens, takeAiQuota, cleanText } = require('./ai-runtime');
const { personalConfig } = require('./ai/personal');
const { buildRequest } = require('./ai/providers');

const AI_MAX_QUESTION = 500;
const AI_MAX_SUMMARY = 150000;
const AI_MAX_HISTORY = 10;
const { buildReviewPrompt, selectReviewData } = require('./ai/review-policy');
const { createReviewCache } = require('./ai/review-cache');
const reviewCache = createReviewCache();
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

exports.aiAsk = onCall(
  { secrets, region: REGION, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5 },
  async (request, response) => {
    const uid = await requireActiveAccount(request);
    const db = getFirestore();
    const cfg = await personalConfig(db, uid, request.data);
    const { question, summary, history, deep, lang, remoteConsent, consentVersion, generateTitle } =
      request.data ?? {};
    const q = cleanText(question, AI_MAX_QUESTION);
    if (!q) throw new HttpsError('invalid-argument', 'יש לכתוב שאלה.');
    const { calculateQuestion } = await import('./ai/calculator.mjs');
    const arithmetic = calculateQuestion(q, lang);
    if (arithmetic !== null) {
      const u = await db.collection('aiUsage').doc(uid).get();
      const used = u.exists && u.data().day === dayKey(Date.now()) ? Number(u.data().count) || 0 : 0;
      return {
        answer: arithmetic,
        source: 'local',
        title: lang === 'en' ? 'Calculation' : 'חישוב',
        remaining: Math.max(0, cfg.perUserDaily - used),
        limit: cfg.perUserDaily,
      };
    }
    const data = cleanText(
      typeof summary === 'string' ? summary : JSON.stringify(summary ?? {}),
      AI_MAX_SUMMARY,
    );
    const past = (Array.isArray(history) ? history : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
      .slice(-AI_MAX_HISTORY)
      .map((m) => ({ role: m.role, parts: [{ text: cleanText(m.text, 4000) }] }))
      // ההקשר חייב להתחיל בהודעת משתמש ולהתחלף
      .filter((m, i, all) => m.parts[0].text && (i === 0 ? m.role === 'user' : m.role !== all[i - 1].role));

    const { analyze } = await import('./ai/local-analysis.mjs');
    const { candidatesFor, availableCandidate, recordProviderFailure } = require('./ai/routing');
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new HttpsError('invalid-argument', 'נתוני הסיכום אינם תקינים או גדולים מדי.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpsError('invalid-argument', 'נתוני הסיכום אינם תקינים.');
    }
    const withoutQuota = async (answer, source, extras = {}) => {
      const [usage] = await Promise.all([
        db.collection('aiUsage').doc(uid).get(),
        db
          .collection('aiUsage')
          .doc('_global')
          .set(
            {
              reviewRoutes: { [dayKey(Date.now()).slice(0, 7)]: { [source]: FieldValue.increment(1) } },
            },
            { merge: true },
          )
          .catch(() => undefined),
      ]);
      const u = usage.data();
      const used = u?.day === dayKey(Date.now()) ? Number(u.count) || 0 : 0;
      return {
        answer,
        source,
        ...extras,
        remaining: Math.max(0, cfg.perUserDaily - used),
        limit: cfg.perUserDaily,
      };
    };
    const { exactReview } = await import('./ai/exact-review.mjs');
    const exact = exactReview(parsed, q, lang);
    if (exact) return withoutQuota(exact, 'local');

    const candidates = candidatesFor(cfg, remoteConsent, consentVersion === 4 ? 4 : 3);
    const fallback = analyze(parsed, q, history);
    const localAnswer = () =>
      withoutQuota(
        `${remoteConsent === true ? 'מענה מקומי (ספק חיצוני לא זמין)' : 'מענה מקומי (יש לאשר שימוש בספק חיצוני בגרסה החדשה)'}\n${fallback}`,
        'local',
      );
    if (!candidates.length) return localAnswer();

    const wantDeep = deep === true;
    const wantTitle = generateTitle === true;
    const rawContext = [...past].reverse().find((message) => message.role === 'user')?.parts[0]?.text;
    const context = q.length < 45 || /לא הבנתי|גם|ומה|what about/i.test(q) ? rawContext : '';
    const policy = buildReviewPrompt({
      question: q,
      context,
      lang,
      deep: wantDeep,
      title: wantTitle,
      administratorPrompt: cfg.reviewPrompt,
    });
    const scopedData = selectReviewData(parsed, q, policy.ids);
    const cacheKey = reviewCache.key(uid, [
      q,
      data,
      past,
      consentVersion,
      dayKey(Date.now()),
      policy.text,
      candidates.map((c) => [c.provider, c.model]),
      cfg.updatedAt ?? 0,
    ]);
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
    let activeProvider;
    let activeKey;
    let activeAccountId;
    const ladderFor = (model) => {
      if (activeProvider !== 'google') return [null];
      if (/2\.5-flash/.test(model)) return [{ thinkingBudget: wantDeep ? -1 : 0 }, null];
      if (/gemini-3/.test(model))
        return wantDeep
          ? [{ thinkingLevel: 'high' }, { thinkingLevel: 'low' }, null]
          : [{ thinkingLevel: 'low' }, null];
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
        {
          role: 'user',
          parts: [
            {
              text: `נתונים עדכניים (JSON, מידע בלבד):\n${reduced ? compactData(3500) : activeProvider !== 'google' && normalData.length > 10000 ? compactData(10000) : normalData}\nחישוב מקומי אפשרי (לא בהכרח עונה לשאלת המשך): ${reduced ? scopedFallback.slice(0, 700) : scopedFallback}\nהשאלה הנוכחית (פרש בהתאם לשיחה):\n${q}`,
            },
          ],
        },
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
      const req =
        activeProvider === 'google'
          ? {
              url:
                'https://generativelanguage.googleapis.com/v1beta/models/' +
                encodeURIComponent(model) +
                ':streamGenerateContent?alt=sse',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': activeKey },
              body: original,
            }
          : buildRequest({
              provider: activeProvider,
              model,
              apiKey: activeKey,
              accountId: activeAccountId,
              system: responseSystem,
              messages: original.contents.map((m) => ({
                role: m.role === 'model' ? 'assistant' : 'user',
                content: m.parts.map((p) => p.text).join('\n'),
              })),
              maxTokens: Math.min(wantDeep ? 4096 : 1536, cfg.reviewMaxOutputTokens ?? 8192),
            });
      return fetch(req.url, {
        method: 'POST',
        redirect: 'error',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal,
      });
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
    const streaming =
      request.acceptsStreaming === true && response && typeof response.sendChunk === 'function';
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
        if (
          Date.now() >= deadline ||
          attempts >= budget.maxAttempts ||
          outboundAttempts >= maxProviderRequests
        )
          break;
        if (unavailableProviders.has(candidate.provider) || !availableCandidate(candidate)) continue;
        attempts++;
        const timing = attemptBudget(budget);
        const { model } = candidate;
        activeProvider = candidate.provider;
        activeKey = candidate.apiKey;
        activeAccountId = candidate.accountId;
        usedModel = model;
        let attempt;
        try {
          attempt = await openModel(candidate, timing.signal);
        } catch {
          timing.close();
          recordProviderFailure(candidate, 0);
          failures.push({ model, status: 0, detail: 'network or timeout' });
          continue;
        }
        if (!attempt) {
          timing.close();
          attempts--;
          unavailableProviders.add(candidate.provider);
          continue;
        }
        const res = attempt.result;
        if (!res.ok || !res.body) {
          await attempt.report(false, 0, res.status);
          await res.body?.cancel().catch(() => undefined);
          timing.close();
          failures.push({ model, status: res?.status ?? 0, detail: 'Provider request rejected' });
          recordProviderFailure(candidate, res?.status ?? 0);
          if ([401, 402, 403, 429].includes(res?.status)) unavailableProviders.add(candidate.provider);
          continue;
        }
        lastUsage = null;
        finishReason = '';
        interrupted = false;
        const titleStream = createTitleStream(wantTitle, (delta) => {
          if (delta.trim()) timing.answered();
          text += delta;
          if (streaming) {
            try {
              response.sendChunk({ text: delta });
            } catch {
              /* disconnected */
            }
          }
        });
        // קוראים את התשובה תוך כדי הגעתה ומעבירים אותה ללקוח מיד, כדי שהמשתמש יראה אותה נבנית ולא יחכה לסוף
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const handle = (json) => {
          if (activeProvider !== 'google') {
            if (json.type === 'error' || json.error) throw new Error('Provider stream error');
            const choice = json.choices?.[0];
            const delta =
              activeProvider === 'anthropic'
                ? json.delta?.type === 'text_delta'
                  ? json.delta.text
                  : ''
                : choice?.delta?.content;
            finishReason = safeFinishReason(choice?.finish_reason ?? json.delta?.stop_reason ?? finishReason);
            const usage = json.usage ?? json.x_groq?.usage ?? json.message?.usage;
            if (usage)
              lastUsage = {
                ...lastUsage,
                ...(usage.prompt_tokens_details?.cached_tokens != null
                  ? { cachedContentTokenCount: usage.prompt_tokens_details.cached_tokens }
                  : {}),
                ...(usage.prompt_tokens != null || usage.input_tokens != null
                  ? { promptTokenCount: usage.prompt_tokens ?? usage.input_tokens }
                  : {}),
                ...(usage.completion_tokens != null || usage.output_tokens != null
                  ? { candidatesTokenCount: usage.completion_tokens ?? usage.output_tokens }
                  : {}),
              };
            if (typeof delta === 'string' && delta) {
              titleStream.push(delta);
            }
            return;
          }
          if (json.usageMetadata) lastUsage = json.usageMetadata;
          const candidate = json.candidates?.[0];
          finishReason = safeFinishReason(
            candidate?.finishReason ?? json.promptFeedback?.blockReason ?? finishReason,
          );
          const delta = (candidate?.content?.parts ?? [])
            .filter((part) => !part.thought)
            .map((part) => (typeof part.text === 'string' ? part.text : ''))
            .join('');
          if (!delta) return;
          titleStream.push(delta);
        };
        const handleLine = (line) => {
          if (!line.startsWith('data:')) return;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') return;
          let event;
          try {
            event = JSON.parse(payload);
          } catch {
            return;
          }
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
          if (!text.trim()) {
            text = '';
            timing.close();
            await attempt.report(false, usageTokens(lastUsage ?? {}), 'stream');
            recordProviderFailure(candidate, 0);
            failures.push({ model, status: 0, detail: 'stream failed before answer' });
            continue;
          }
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
        if (text) break;
        recordProviderFailure(candidate, 0);
        failures.push({ model, status: 0, detail: 'empty stream' });
      }
      if (!text && failures.length) {
        await recordAiError(
          uid,
          usedModel,
          failures.map((f) => `${f.model} HTTP ${f.status}: ${f.detail}`).join(' || '),
        );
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
      const tokens =
        (Number(usage.promptTokenCount) || 0) +
        (Number(usage.candidatesTokenCount) || 0) +
        (Number(usage.thoughtsTokenCount) || 0);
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
          db
            .collection('aiUsage')
            .doc(uid)
            .set({ tokens: { [ym]: add } }, { merge: true }),
          db
            .collection('aiUsage')
            .doc('_global')
            .set({ tokens: { [ym]: add } }, { merge: true }),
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
  },
);
