import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, afterEach } from 'vitest';
import { setLangForTest } from '../../i18n/lang';
import { AiCard } from './AiCard';

afterEach(() => setLangForTest('he'));

describe('shared AI entry card', () => {
  it('preserves the review activity marker and decorative icons', () => {
    const html = renderToStaticMarkup(<AiCard title="סקירת AI" description="יש תשובה חדשה" activity="unread" onClick={() => {}} />);
    expect(html).toContain('data-activity="unread"');
    expect(html).toContain('class="card ai-card"');
    expect(html).toContain('סקירת AI');
    expect(html).toContain('יש תשובה חדשה');
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
    expect(html).not.toContain('disabled=""');
  });
  it('keeps a loading action card disabled, without a review activity marker', () => {
    const html = renderToStaticMarkup(<AiCard title="יצירת פעולות באמצעות AI" description="בקול, בהקלדה או בטלפון" disabled onClick={() => {}} />);
    expect(html).toContain('disabled=""');
    expect(html).not.toContain('data-activity');
    expect(html).toContain('יצירת פעולות באמצעות AI');
  });
  it('translates the same title and description in English', () => {
    setLangForTest('en');
    const html = renderToStaticMarkup(<AiCard title="סקירת AI" description="יש תשובה חדשה" onClick={() => {}} />);
    expect(html).not.toContain('סקירת AI');
    expect(html).not.toContain('יש תשובה חדשה');
  });
});
