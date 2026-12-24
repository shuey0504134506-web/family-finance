import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoticeEditor } from './NoticeEditor';
import { checkNoticeDraft, emptyNoticeDraft } from './noticeDraft';
import { noticeLimits, parseTemplate } from '../../../functions/notice-content.mjs';

it('distinguishes an intentionally plain draft from incomplete structured content', () => {
  expect(checkNoticeDraft(emptyNoticeDraft)).toEqual({});
  expect(checkNoticeDraft({ buttons: [{ label: '', target: 'home' }] }).error).toBeTruthy();
  expect(
    checkNoticeDraft({ buttons: [], poll: { question: 'Choose', options: ['A', ' A '] } }).error,
  ).toBeTruthy();
});

it('validates manual input through the same limits and normalization as JSON', () => {
  const draft = {
    buttons: [{ label: ' Open ', target: 'HTTPS://EXAMPLE.ORG:443/help' }],
    poll: { question: ' Choose ', options: [' A ', ' B '] },
  };
  expect(checkNoticeDraft(draft).content).toEqual(
    parseTemplate(JSON.stringify({ text: 'Note', ...draft })).content,
  );
  expect(draft.buttons[0].target).toBe('HTTPS://EXAMPLE.ORG:443/help');
  expect(
    checkNoticeDraft({ ...draft, buttons: Array(noticeLimits.buttons + 1).fill(draft.buttons[0]) }).error,
  ).toBeTruthy();
  expect(
    checkNoticeDraft({
      ...draft,
      poll: {
        question: draft.poll.question,
        options: Array.from({ length: noticeLimits.maxOptions + 1 }, (_, index) => String(index)),
      },
    }).error,
  ).toBeTruthy();
});

it('renders bounded editor controls without active links or a submit action', () => {
  const html = renderToStaticMarkup(
    <NoticeEditor
      title=""
      text=""
      code={null}
      setCode={() => {}}
      change={() => {}}
      content={{
        buttons: Array.from({ length: noticeLimits.buttons }, () => ({
          label: 'Open',
          target: 'https://example.org/',
        })),
        poll: {
          question: 'Choose',
          options: Array.from({ length: noticeLimits.maxOptions }, (_, index) => String(index)),
        },
      }}
    />,
  );
  expect(html.split('</details>').at(-1)).not.toContain('href=');
  expect(html).not.toContain('<form');
  expect(html.match(/disabled=""/g)).toHaveLength(noticeLimits.maxOptions);
  expect(html.match(/placeholder="https:\/\/"/gi)).toHaveLength(noticeLimits.buttons);
  expect(html).toContain(`maxLength="${noticeLimits.buttonLabel}"`);
  expect(html).toContain(`maxLength="${noticeLimits.question}"`);
});
