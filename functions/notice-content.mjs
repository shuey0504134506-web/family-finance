export const destinations = Object.freeze({
  home: 'בית', budget: 'תקציב', shopping: 'רשימת קניות', tasks: 'משימות',
  debts: 'חובות', standing: 'הוראות קבע', ai: 'סקירת AI', 'ai-actions': 'הוספת פעולות באמצעות AI',
  '/settings': 'הגדרות', '/summary': 'סיכום', '/help': 'עזרה', '/search': 'חיפוש',
});
export const MAX_TEMPLATE_LENGTH = 20000;
export const MAX_ATOMIC_NOTICE_GROUP = 250;
export const MAX_NOTICE_GROUP_SELECTION = 500;
export const noticeLimits = Object.freeze({
  buttons: 4, buttonLabel: 48, target: 600, minOptions: 2, maxOptions: 6, option: 80, question: 160,
});

function fields(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw Error('מבנה הודעה לא תקין');
}

function line(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw Error('יש למלא את השדות עד ' + max + ' תווים לכל שדה');
  }
  return value.trim();
}

export function normalizeNoticeTarget(value) {
  if (typeof value !== 'string') return;
  const target = value.trim();
  if (!target || target.length > noticeLimits.target) return;
  if (Object.hasOwn(destinations, target)) return target;
  if (!/^https:\/\/[^/\s\\]/i.test(target) || /[\s\\]/.test(target) ||
      Array.from(target).some(char => char.charCodeAt(0) < 32)) return;
  try {
    const url = new URL(target);
    if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= noticeLimits.target) return url.href;
  } catch { /* Invalid targets are never previewed as actions. */ }
}

export function parseNoticeButtons(value) {
  if (!Array.isArray(value) || value.length > noticeLimits.buttons) throw Error('אפשר להוסיף עד 4 כפתורים');
  return Array.from(value, button => {
    fields(button, ['label', 'target']);
    const label = line(button.label, noticeLimits.buttonLabel);
    const target = normalizeNoticeTarget(button.target);
    if (!target) throw Error('יש לבחור מסך או להזין קישור HTTPS מלא');
    return { label, target };
  });
}

export function parseNoticePoll(value) {
  fields(value, ['question', 'options']);
  if (!Array.isArray(value.options) || value.options.length < noticeLimits.minOptions || value.options.length > noticeLimits.maxOptions) {
    throw Error('יש להזין 2 עד 6 תשובות');
  }
  const options = Array.from(value.options, option => line(option, noticeLimits.option));
  if (new Set(options).size !== options.length) throw Error('יש להזין תשובות שונות');
  return { question: line(value.question, noticeLimits.question), options };
}

export function parseContent(value) {
  fields(value, ['buttons', 'poll']);
  const { buttons = [], poll } = value;
  const parsed = parseNoticeButtons(buttons);
  return poll === undefined ? { buttons: parsed } : { buttons: parsed, poll: parseNoticePoll(poll) };
}

export function parseTemplate(source) {
  if (typeof source !== 'string' || source.length > MAX_TEMPLATE_LENGTH) throw Error('קוד ההודעה ארוך מדי');
  let data;
  try { data = JSON.parse(source); } catch { throw Error('קוד JSON לא תקין'); }
  fields(data, ['title', 'text', 'buttons', 'poll']);
  const { title = '', text, ...content } = data;
  if (typeof title !== 'string' || title.length > 80) throw Error('כותרת עד 80 תווים');
  return { title, text: line(text, 1000), content: parseContent(content) };
}
