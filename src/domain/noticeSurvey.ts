import { parseNoticePoll, type NoticePollContent } from '../../functions/notice-content.mjs';

export interface NoticeSurvey extends NoticePollContent {
  id: string;
  choice?: number;
}

export function validSurveyChoice(value: unknown, count: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function parseNoticeSurvey(id: string, content: unknown, votes: unknown): NoticeSurvey | undefined {
  if (!/^[a-zA-Z0-9]{20}$/.test(id)) return;
  const raw = record(content)?.poll;
  if (raw === undefined) return;
  try {
    const poll = parseNoticePoll(raw);
    const map = record(votes);
    const choice = map && Object.hasOwn(map, id) ? map[id] : undefined;
    return { id, ...poll, ...(validSurveyChoice(choice, poll.options.length) ? { choice } : {}) };
  } catch { /* Keep older or plain-text notices without a poll. */ }
}
