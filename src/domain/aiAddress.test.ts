import { describe, expect, it } from 'vitest';
import { aiAddress, aiAddressText, addressSuggestion } from './aiAddress';
import { translateText } from '../i18n/translate';

describe('AI address', () => {
  it.each(['שועי ואביגיל', 'שועי ו אביגיל', 'שועי, אביגיל', 'שועי & אביגיל', 'שועי אביגיל'])('addresses %s in plural', name => {
    expect(aiAddress(name)).toBe('plural');
    expect(aiAddressText[aiAddress(name)].question).toBe('מה תרצו לשאול היום?');
  });
  it('uses singular forms and avoids guessing ambiguous names', () => {
    expect(aiAddress('שועי')).toBe('masculine');
    expect(aiAddress('אביגיל')).toBe('feminine');
    expect(aiAddress('דניאל')).toBe('neutral');
    expect(aiAddress('')).toBe('neutral');
  });
  it('translates all forms to English', () => {
    for (const text of Object.values(aiAddressText)) {
      expect(translateText(text.question, true)).toBe('What would you like to ask today?');
      expect(translateText(text.hint, true)).toBe('Tap to ask');
      expect(translateText(text.placeholder, true)).toBe('Ask a question…');
    }
  });
  it('adapts the exact example question without changing its meaning', () => {
    const question = 'איזו צורת תשלום אני משתמש בה הכי הרבה?';
    expect(addressSuggestion(question, 'plural')).toBe('איזו צורת תשלום אנחנו משתמשים בה הכי הרבה?');
    expect(addressSuggestion(question, 'feminine')).toBe('איזו צורת תשלום אני משתמשת בה הכי הרבה?');
    expect(addressSuggestion(question, 'masculine')).toBe(question);
  });
});
