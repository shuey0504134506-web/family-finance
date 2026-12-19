import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import { changeLang } from '../../i18n/lang';
import { ActionMethod } from './ActionMethod';

function view(phone: boolean, voice: boolean, phoneReady = true, disabled = false) {
  return renderToStaticMarkup(<ActionMethod {...{ phone, voice, phoneReady, disabled }} onChange={() => {}} />);
}

afterEach(() => changeLang('he'));

it('places entry hints below the selector and only suggests voice when available', () => {
  const typed = view(false, false);
  expect(typed.indexOf('setup-tip')).toBeGreaterThan(typed.lastIndexOf('</button>'));
  expect(typed.match(/role="status"/g)).toHaveLength(1);
  expect(typed).toContain('זיהוי פעולות');
  expect(typed).not.toContain('הכתיבו');
  expect(view(false, true)).toContain('הכתיבו');
  expect(view(true, true)).toContain('חייגו מהמספר המחובר');
  expect(view(true, true)).not.toContain('זיהוי פעולות');
});

it('does not offer linking instructions when trial phone setup is unavailable', () => {
  const blocked = view(true, true, false);
  expect(blocked).toContain('Groq');
  expect(blocked).not.toContain('חייגו');
});

it('keeps active and disabled controls accessible and translates status copy', () => {
  changeLang('en');
  const phone = view(true, false, true, true);
  expect(phone).toMatch(/aria-pressed="false" disabled="">Use the app/);
  expect(phone).toMatch(/aria-pressed="true" disabled="">Use the phone line/);
  expect(phone).toContain('Call from the linked number');
  expect(view(false, true)).toContain('Type or dictate one transaction per line');
  expect(view(false, false)).toContain('Type one transaction per line');
  expect(view(true, false, false)).toContain('Add a Groq key');
});
