import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { setLangForTest } from '../../i18n/lang';
import type { StoredAiChat } from '../../services/aiService';
import { AiChatHistory } from './AiChatHistory';

afterEach(() => setLangForTest('he'));

const mockChats = (n: number): StoredAiChat[] => Array.from({ length: n }, (_, i) => ({
  id: 'demo-' + i, title: 'Demo chat ' + i, pinned: false, messages: [], createdAt: i, updatedAt: i,
}));

it.each(['he', 'en'] as const)('places the consent action last for empty and long history in %s', lang => {
  setLangForTest(lang);
  for (const length of [0, 60]) {
    for (const open of [false, true]) {
      const html = renderToStaticMarkup(<AiChatHistory chats={mockChats(length)} active="" open={open}
        onClose={vi.fn()} onNew={vi.fn()} onOpen={vi.fn()} onPin={vi.fn()} onDelete={vi.fn(async () => {})}
        busy={false} onRevoke={vi.fn()} />);
      const label = lang === 'he' ? 'ביטול הסכמה לסקירת AI' : 'Revoke AI review consent';
      expect(html.match(/class="ai-history-row/g) ?? []).toHaveLength(length);
      expect(html).toContain('ai-history-panel' + (open ? ' is-open' : ''));
      expect(html).toMatch(new RegExp('ai-history-revoke"[^>]*>' + label + '</button></aside>$'));
    }
  }
});

it('does not render the revoke action without consent', () => {
  const html = renderToStaticMarkup(<AiChatHistory chats={[]} active="" open onClose={vi.fn()} onNew={vi.fn()}
    onOpen={vi.fn()} onPin={vi.fn()} onDelete={vi.fn(async () => {})} busy={false} />);
  expect(html).not.toContain('ai-history-revoke');
});
