'use strict';
const { safeFinishReason } = require('../security');

function acceptEvent(json, activeProvider, titleStream, state) {
  if (activeProvider !== 'google') {
    if (json.type === 'error' || json.error) throw new Error('Provider stream error');
    const choice = json.choices?.[0];
    const delta =
      activeProvider === 'anthropic'
        ? json.delta?.type === 'text_delta'
          ? json.delta.text
          : ''
        : choice?.delta?.content;
    state.finishReason = safeFinishReason(choice?.finish_reason ?? json.delta?.stop_reason ?? state.finishReason);
    const usage = json.usage ?? json.x_groq?.usage ?? json.message?.usage;
    if (usage)
      state.lastUsage = {
        ...state.lastUsage,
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
  if (json.usageMetadata) state.lastUsage = json.usageMetadata;
  const candidate = json.candidates?.[0];
  state.finishReason = safeFinishReason(
    candidate?.finishReason ?? json.promptFeedback?.blockReason ?? state.finishReason,
  );
  const delta = (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
  if (!delta) return;
  titleStream.push(delta);
}

// Keep usage accumulated before an interruption for the caller's failure report.
async function readReviewStream(reader, activeProvider, titleStream, state) {
  const decoder = new TextDecoder();
  let buffer = '';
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
    acceptEvent(event, activeProvider, titleStream, state);
  };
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
}
module.exports = { readReviewStream };
