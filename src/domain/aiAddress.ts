/** Grammatical address only. Unknown or ambiguous names use neutral wording. */
export type AiAddress = 'plural' | 'masculine' | 'feminine' | 'neutral';

const masculine = new Set(['שועי', 'משה', 'אברהם', 'יצחק', 'יעקב', 'יוסף', 'דוד', 'שמואל', 'אהרן', 'שלמה', 'יהודה', 'חיים', 'ישראל', 'מאיר', 'בנימין', 'אליהו']);
const feminine = new Set(['אביגיל', 'שרה', 'רבקה', 'רחל', 'לאה', 'מרים', 'חנה', 'אסתר', 'רות', 'דבורה', 'תמר', 'שירה', 'יעל', 'מיכל', 'נועה', 'דנה', 'הדסה']);

export function aiAddress(name: string): AiAddress {
  const normalized = name.trim().replace(/\s+/g, ' ');
  if (/(?:\s+ו\s*[^\s]+|\s*[&,/+]\s*[^\s]+)/u.test(normalized)) return 'plural';
  const parts = normalized.split(' ');
  if (parts.length > 1 && parts.every(part => masculine.has(part) || feminine.has(part)) && parts.some(part => masculine.has(part)) && parts.some(part => feminine.has(part))) return 'plural';
  if (masculine.has(normalized)) return 'masculine';
  if (feminine.has(normalized)) return 'feminine';
  return 'neutral';
}

export const aiAddressText = {
  plural: { question: 'מה תרצו לשאול היום?', hint: 'לחצו לשאול', placeholder: 'שאלו שאלה…' },
  masculine: { question: 'מה תרצה לשאול היום?', hint: 'לחץ לשאול', placeholder: 'שאל שאלה…' },
  feminine: { question: 'מה תרצי לשאול היום?', hint: 'לחצי לשאול', placeholder: 'שאלי שאלה…' },
  neutral: { question: 'מה אפשר לשאול היום?', hint: 'לחיצה לשאול', placeholder: 'כתיבת שאלה…' },
} as const;

/** Suggested questions are authored by the app, not by the user. Keep their
 * financial meaning while adapting first-person wording to a shared account. */
export function addressSuggestion(question: string, address: AiAddress): string {
  if (address === 'plural') {
    return question.replace(/אני משתמש בה/g, 'אנחנו משתמשים בה')
      .replace(/אני מוסיף/g, 'אנחנו מוסיפים').replace(/אני יכול/g, 'אנחנו יכולים')
      .replace(/אני בדרך/g, 'אנחנו בדרך').replace(/הוצאתי/g, 'הוצאנו')
      .replace(/^תן לי/g, 'תן לנו').replace(/^תסביר לי/g, 'תסביר לנו')
      .replace(/שלי/g, 'שלנו').replace(/ לי(?=\s|[?.!,]|$)/g, ' לנו');
  }
  if (address === 'feminine') return question.replace(/אני משתמש בה/g, 'אני משתמשת בה').replace(/אני מוסיף/g, 'אני מוסיפה').replace(/אני יכול/g, 'אני יכולה');
  if (address === 'neutral') return question.replace(/אני משתמש בה/g, 'בשימוש אצלי').replace(/אני מוסיף/g, 'מוסיפים').replace(/אני יכול לראות/g, 'אפשר לראות');
  return question;
}
