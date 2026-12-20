export const destinations = {
  home: 'בית', budget: 'תקציב', shopping: 'רשימת קניות', tasks: 'משימות',
  debts: 'חובות', standing: 'הוראות קבע', ai: 'סקירת AI', 'ai-actions': 'הוספת פעולות באמצעות AI',
  '/settings': 'הגדרות', '/summary': 'סיכום', '/help': 'עזרה', '/search': 'חיפוש'
};

function fields(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw Error('מבנה הודעה לא תקין');
}
function line(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw Error('יש למלא את השדות עד ' + max + ' תווים לכל שדה');
  return value.trim();
}
export function parseContent(value) {
  fields(value, ['buttons', 'poll']);
  const { buttons = [], poll } = value;
  if (!Array.isArray(buttons) || buttons.length > 4) throw Error('אפשר להוסיף עד 4 כפתורים');
  const result = { buttons: buttons.map(b => {
    fields(b, ['label','target']);
    const label = line(b.label, 48);
    const target = line(b.target, 600);
    if (Object.hasOwn(destinations, target)) return { label, target };
    if (!/^https:\/\/[^/\s\\]/i.test(target) || /[\s\\\u0000-\u001f]/.test(target))
      throw Error('יש לבחור מסך או להזין קישור HTTPS מלא');
    let url;
    try { url = new URL(target); } catch { throw Error('קישור לא תקין'); }
    if (url.username || url.password || url.href.length > 600) throw Error('קישור לא תקין');
    return { label, target: url.href };
  }) };
  if (poll !== undefined) {
    fields(poll, ['question','options']);
    if (!Array.isArray(poll.options) || poll.options.length < 2 || poll.options.length > 6)
      throw Error('יש להזין 2 עד 6 תשובות');
    const options = poll.options.map(o => line(o, 80));
    if (new Set(options).size !== options.length) throw Error('יש להזין תשובות שונות');
    result.poll = { question: line(poll.question, 160), options };
  }
  return result;
}
export function parseTemplate(source) {
  let data;
  try { data = JSON.parse(source); } catch { throw Error('קוד JSON לא תקין'); }
  fields(data, ['title','text','buttons','poll']);
  const { title = '', text, ...content } = data;
  if (typeof title !== 'string' || title.length > 80) throw Error('כותרת עד 80 תווים');
  return { title, text: line(text, 1000), content: parseContent(content) };
}
