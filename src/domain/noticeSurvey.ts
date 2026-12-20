export interface NoticeSurvey {
  id: string;
  question: string;
  options: string[];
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
  const raw = record(record(content)?.poll);
  if (!raw || Object.keys(raw).some(key => key !== 'question' && key !== 'options')) return;
  const question = typeof raw.question === 'string' ? raw.question.trim() : '';
  if (!question || question.length > 160 || !Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > 6) return;
  const options = Array.from(raw.options, option => typeof option === 'string' ? option.trim() : '');
  if (options.some(option => !option || option.length > 80) || new Set(options).size !== options.length) return;
  const map = record(votes);
  const choice = map && Object.hasOwn(map, id) ? map[id] : undefined;
  return { id, question, options, ...(validSurveyChoice(choice, options.length) ? { choice } : {}) };
}
