import {expect, it} from 'vitest';
import {directorySearch} from './directorySearch';

it.each([
  [false, '  צקים ', 'manage', true],
  [false, 'צ״קים', 'manage', true],
  [false, 'ai', 'engines', true],
  [false, 'חיבורים', 'phone', true],
  [false, 'בקרה', 'log', false],
  [true, 'בקרה', 'log', true],
  [true, 'פניות', 'accounts', true],
] as const)('searches visible titles, group labels and hints: %s %s %s', (admin, query, id, expected) => {
  expect(directorySearch(admin, query).matches({id, title: 'Example'})).toBe(expected);
});
