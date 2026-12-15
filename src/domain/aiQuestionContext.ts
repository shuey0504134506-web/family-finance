import type { AiMessage } from './aiChats';
import { merchantExpenseQuestion } from './aiMerchantReview';

// Retrieval is intentionally conservative: only carry older search terms into
// a likely follow-up, never into an explicitly new question about another topic.
export function retrievalQuestion(question: string, history: readonly AiMessage[]): string {
  const q = question.trim();
  const merchant = merchantExpenseQuestion(q, history);
  if (merchant) return merchant.merchant;
  if (/^(?:מה (?:המצב|חדש)(?: היום)?|מה קורה(?: היום)?|עדכון יומי|מה קרה היום|what(?:'s| is) (?:new|the status)(?: today)?|how are things|daily update)[?!.\s]*$/iu.test(q)) return '';
  if (/^(?:לא הבנתי|לא ברור|תסביר(?: לי)?|תסבירי(?: לי)?|explain|i don.t understand)[?!.\s]*$/iu.test(q)) return history.filter(m => m.role === 'user').slice(-1)[0]?.text ?? '';
  const followup = /^(?:ו?מה|ו?איזה|ו?אילו|ו?כמה|למה|מדוע|איך|תן לי|תני לי|סכם|סכמי|פרט|פרטי|which|what|how|why|and|summari[sz]e|list)(?:\s|[?!.]|$)/iu.test(q)
    && (q.split(/\s+/).length <= 2 || /(?:מצרכים|פריטים|מוצרים|בסך|סה[״"']?כ|סיכום|פירוט|האלה|האלו|אותם|שלו|שלה|items|products|total|summary|details|those|them)/iu.test(q));
  const explicitTopic = /(?:הוצאתי|הוצאנו|הכנסתי|שילמתי|קניתי|חייב ל|חייבים לי|תקציב|הוראת קבע|הכנסות|הוצאות|spent|paid|owe|income|expenses|budget)/iu.test(q);
  const previous = history.filter(m => m.role === 'user').slice(-5).map(m => m.text.trim()).filter(Boolean);
  if (!followup || explicitTopic || q.length > 100 || !previous.length) return q;
  const anchor = [...previous].reverse().find(p => /(?:חייב|חוב|הלוואה|הוצאתי|הוצאנו|הכנסתי|שילמתי|קניתי|תקציב|הכנסות|הוצאות|owe|debt|spent|paid|income|expenses|budget)/iu.test(p));
  return [anchor ?? previous[previous.length - 1], q].join(' ');
}

export function shouldSendOnEnter(event: { key: string; shiftKey: boolean; isComposing: boolean; keyCode?: number; repeat: boolean }): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && !event.repeat;
}
