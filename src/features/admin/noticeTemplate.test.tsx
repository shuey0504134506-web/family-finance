import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import {
  destinations,
  MAX_TEMPLATE_LENGTH,
  parseContent,
  parseTemplate,
} from '../../../functions/notice-content.mjs';
import { NoticeEditor } from './NoticeEditor';
import instructions from './Family-Finance-Messages.txt?raw';

it('keeps all three released examples and every destination aligned with validation', () => {
  const lines = instructions.trim().split('\n');
  const examples = lines.filter((line) => line.startsWith('{'));
  expect(examples).toHaveLength(3);
  for (const source of examples) expect(parseTemplate(source).text).toBeTruthy();
  for (const target of Object.keys(destinations)) {
    expect(lines.some((line) => line.startsWith(target + ' - '))).toBe(true);
    expect(parseContent({ buttons: [{ label: 'Open', target }] }).buttons).toEqual([{ label: 'Open', target }]);
  }
});

it('accepts plain JSON and canonicalizes both poll and HTTPS actions consistently', () => {
  expect(parseTemplate('{"text":"  Hello  "}')).toEqual({ title: '', text: 'Hello', content: { buttons: [] } });
  expect(
    parseTemplate(
      JSON.stringify({
        title: 'Title',
        text: 'Hi\nagain',
        buttons: [{ label: ' Details ', target: 'HTTPS://EXAMPLE.ORG:443/details' }],
        poll: { question: ' Pick one ', options: [' A ', ' B '] },
      }),
    ),
  ).toEqual({
    title: 'Title',
    text: 'Hi\nagain',
    content: {
      buttons: [{ label: 'Details', target: 'https://example.org/details' }],
      poll: { question: 'Pick one', options: ['A', 'B'] },
    },
  });
});

it('bounds templates and cannot set recipients or add buttons outside the action contract', () => {
  for (const source of [
    '[]',
    '{}',
    '{"text":"note","uid":"all"}',
    '{"text":"note","attachmentId":"one"}',
    JSON.stringify({ text: 'a'.repeat(1001) }),
    JSON.stringify({ text: 'Hello', title: 't'.repeat(81) }),
    ' '.repeat(MAX_TEMPLATE_LENGTH + 1),
  ])
    expect(() => parseTemplate(source)).toThrow();
  for (const target of ['/admin', 'http://example.org', '//example.org']) {
    expect(() => parseContent({ buttons: [{ label: 'Open', target }] })).toThrow();
  }
  for (const options of [['a'], ['a', ' a '], ['a', ''], Array(7).fill('x')]) {
    expect(() => parseContent({ poll: { question: 'Choose', options } })).toThrow();
  }
});

it('renders author text as text and cannot open links, send, or vote from a preview', () => {
  const html = renderToStaticMarkup(
    <NoticeEditor
      change={() => {}}
      code={null}
      setCode={() => {}}
      {...parseTemplate(
        JSON.stringify({
          title: 'Only preview',
          text: '<strong>Text</strong>',
          buttons: [
            { label: 'Budget', target: 'budget' },
            { label: 'Details', target: 'https://example.org' },
          ],
          poll: { question: 'Choose', options: ['A', 'B'] },
        }),
      )}
    />,
  );
  expect(html).toContain('&lt;strong&gt;Text&lt;/strong&gt;');
  expect(html).toContain('example.org ↗');
  expect(html.split('</details>').at(-1)).not.toContain('href=');
  expect(html).not.toContain('<form');
  expect(html.match(/disabled=""/g)).toHaveLength(2);
});
