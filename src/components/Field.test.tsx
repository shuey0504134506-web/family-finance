import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Field } from './Field';

it('renders a masked password with a non-submit visibility control by default', () => {
  const screen = renderToStaticMarkup(<Field label="סיסמה" type="password" autoComplete="current-password" />);
  expect(screen).toContain('type="password"');
  expect(screen).toContain('autoComplete="current-password"');
  expect(screen).toMatch(/<button type="button"[^>]*aria-label="הצגת סיסמה"[^>]*aria-pressed="false"/);
  expect(renderToStaticMarkup(<Field label="שם" type="text" />)).not.toContain('password-eye');
});
