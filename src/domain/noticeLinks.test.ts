import { expect, it } from 'vitest';
import { noticeDestination, parseNoticeLinks } from './noticeLinks';

it('resolves scoped and global destinations without taking routes from arbitrary text', () => {
  expect(noticeDestination('home', 'business-demo')).toEqual({ kind: 'app', to: '/business-demo' });
  expect(noticeDestination('shopping', 'household')).toEqual({ kind: 'app', to: '/household/shopping' });
  expect(noticeDestination('/summary', 'household')).toEqual({ kind: 'app', to: '/summary' });
  expect(noticeDestination('/not-in-catalog', 'household')).toBeUndefined();
});

it('normalizes and labels an HTTPS destination', () => {
  const target = 'HTTPS://example.test:443/support?q=one';
  expect(parseNoticeLinks({ buttons: [{ label: ' Help ', target }] }))
    .toEqual([{ label: 'Help', target: 'https://example.test/support?q=one' }]);
  expect(noticeDestination(target, 'household'))
    .toEqual({ kind: 'external', href: 'https://example.test/support?q=one', host: 'example.test' });
});

it('accepts only bounded, complete actions and does not need a poll', () => {
  const action = { label: 'Home', target: 'home' };
  expect(parseNoticeLinks(undefined)).toBeUndefined();
  expect(parseNoticeLinks({ buttons: [], poll: {} })).toBeUndefined();
  expect(parseNoticeLinks({ buttons: Array(5).fill(action) })).toBeUndefined();
  expect(parseNoticeLinks({ buttons: [action, { ...action, label: 'x'.repeat(49) }] })).toBeUndefined();
  expect(parseNoticeLinks({ buttons: [{ label: 'Unsecured resource', target: 'http://example.test' }] })).toBeUndefined();
  expect(parseNoticeLinks({ buttons: Array(4).fill(action) })).toHaveLength(4);
});
