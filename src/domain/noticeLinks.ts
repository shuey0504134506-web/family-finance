import {
  destinations, normalizeNoticeTarget, parseNoticeButtons, type NoticeButton,
} from '../../functions/notice-content.mjs';

export type NoticeLink = NoticeButton;

/** Read only the link slice; an invalid poll must not hide valid links or text. */
export function parseNoticeLinks(content: unknown): NoticeLink[] | undefined {
  if (!content || typeof content !== 'object' || Array.isArray(content) ||
      Object.keys(content).some(key => key !== 'buttons' && key !== 'poll')) return;
  const { buttons } = content as Record<string, unknown>;
  if (buttons === undefined) return;
  try {
    const links = parseNoticeButtons(buttons);
    return links.length ? links : undefined;
  } catch { /* Keep the text notice without its invalid actions. */ }
}

export function noticeDestination(target: string, spaceKey: string):
  | { kind: 'app'; to: string }
  | { kind: 'external'; href: string; host: string }
  | undefined {
  if (Object.hasOwn(destinations, target)) {
    const to = target.startsWith('/') ? target : '/' + spaceKey + (target === 'home' ? '' : '/' + target);
    return { kind: 'app', to };
  }
  const href = normalizeNoticeTarget(target);
  if (href?.startsWith('https://')) return { kind: 'external', href, host: new URL(href).host };
}
