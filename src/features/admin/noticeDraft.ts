import { parseContent, type Content } from '../../../functions/notice-content.mjs';

export const emptyNoticeDraft: Content = { buttons: [] };

type DraftCheck = { content?: Content; error?: never } | { content?: never; error: string };

export function checkNoticeDraft(draft: Content): DraftCheck {
  if (!draft.buttons.length && !draft.poll) return {};
  try { return { content: parseContent(draft) }; }
  catch (error) { return { error: error instanceof Error ? error.message : 'מבנה הודעה לא תקין' }; }
}
