import { describe, expect, it } from 'vitest';
import { retrievalQuestion, shouldSendOnEnter } from './aiQuestionContext';
import type { AiMessage } from './aiChats';

const history: AiMessage[] = [
  { role: 'user', text: 'כמה הוצאתי על תחבורה?' },
  { role: 'model', text: 'תשובה' },
  { role: 'user', text: 'מה אני חייב לגמח ירקות?' },
  { role: 'model', text: 'יש שתי רשומות' },
];
describe('AI follow-up retrieval', () => {
  it('treats casual status as a daily update, not keyword search', () => {
    expect(retrievalQuestion('מה המצב', history)).toBe('');
    expect(retrievalQuestion('מה חדש היום?', history)).toBe('');
    expect(retrievalQuestion('לא הבנתי', history)).toBe('מה אני חייב לגמח ירקות?');
  });
  it('keeps the latest topic for a short follow-up', () => {
    expect(retrievalQuestion('איזה מצרכים', history)).toBe('מה אני חייב לגמח ירקות? איזה מצרכים');
  });
  it('does not mix old subjects into an explicit new question', () => {
    expect(retrievalQuestion('כמה הוצאתי על שבת?', history)).toBe('כמה הוצאתי על שבת?');
  });
  it('keeps a topic over multiple short turns', () => {
    expect(retrievalQuestion('מה בסך הכל?', [...history, { role: 'user', text: 'איזה מצרכים' }, { role: 'model', text: 'ירקות' }])).toContain('לגמח ירקות');
  });
  it('works in English', () => {
    expect(retrievalQuestion('Which items?', [{ role: 'user', text: 'What do I owe the store?' }])).toBe('What do I owe the store? Which items?');
  });
});
describe('AI composer keyboard', () => {
  const enter = { key: 'Enter', shiftKey: false, isComposing: false, repeat: false };
  it('sends on Enter only once', () => {
    expect(shouldSendOnEnter(enter)).toBe(true);
    expect(shouldSendOnEnter({ ...enter, repeat: true })).toBe(false);
  });
  it('preserves multiline input and IME composition', () => {
    expect(shouldSendOnEnter({ ...enter, shiftKey: true })).toBe(false);
    expect(shouldSendOnEnter({ ...enter, isComposing: true })).toBe(false);
    expect(shouldSendOnEnter({ ...enter, keyCode: 229 })).toBe(false);
  });
});
