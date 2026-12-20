const SCOPED_ROUTES = new Set(['home', 'budget', 'shopping', 'tasks', 'debts', 'standing', 'ai', 'ai-actions']);
const GLOBAL_ROUTES = new Set(['/settings', '/summary', '/help', '/search']);

export interface NoticeLink {
  label: string;
  target: string;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function normalizeTarget(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const target = value.trim();
  if (!target || target.length > 600) return;
  if (SCOPED_ROUTES.has(target) || GLOBAL_ROUTES.has(target)) return target;
  if (!/^https:\/\/[^/\s\\]/i.test(target) || /[\s\\]/.test(target) ||
    Array.from(target).some(char => char.charCodeAt(0) < 32)) return;

  try {
    const url = new URL(target);
    if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 600) return url.href;
  } catch { /* Keep the text notice without its invalid actions. */ }
}

/** Read only the link slice of a structured notice; polling is not handled here. */
export function parseNoticeLinks(content: unknown): NoticeLink[] | undefined {
  const data = record(content);
  if (!data || Object.keys(data).some(key => key !== 'buttons' && key !== 'poll')) return;
  const { buttons } = data;
  if (!Array.isArray(buttons) || buttons.length < 1 || buttons.length > 4) return;
  const links: NoticeLink[] = [];
  for (const button of buttons) {
    const value = record(button);
    if (!value || Object.keys(value).some(key => key !== 'label' && key !== 'target')) return;
    const label = typeof value.label === 'string' ? value.label.trim() : '';
    const target = normalizeTarget(value.target);
    if (!label || label.length > 48 || !target) return;
    links.push({ label, target });
  }
  return links;
}

export function noticeDestination(target: string, spaceKey: string):
  | { kind: 'app'; to: string }
  | { kind: 'external'; href: string; host: string }
  | undefined {
  if (SCOPED_ROUTES.has(target)) return { kind: 'app', to: '/' + spaceKey + (target === 'home' ? '' : '/' + target) };
  if (GLOBAL_ROUTES.has(target)) return { kind: 'app', to: target };
  const href = normalizeTarget(target);
  if (href?.startsWith('https://')) return { kind: 'external', href, host: new URL(href).host };
}
