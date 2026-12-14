// Stable Caspion IDs, not display names. Registry membership allows export parsing,
// never live access. A newly discovered company needs explicit review and testing.
export const caspionProviders = [
  ['leumi','bank','בנק לאומי','Bank Leumi'],
  ['max','card','MAX','MAX'],
  ['hapoalim','bank','בנק הפועלים','Bank Hapoalim'],
  ['beinleumi','bank','הבינלאומי','First International Bank'],
  ['union','bank','בנק אגוד','Union Bank'],
  ['otsarHahayal','bank','אוצר החייל','Otsar Hahayal'],
  ['discount','bank','דיסקונט','Discount Bank'],
  ['mercantile','bank','מרכנתיל','Mercantile'],
  ['mizrahi','bank','מזרחי טפחות','Mizrahi Tefahot'],
  ['massad','bank','מסד','Massad'],
  ['yahav','bank','יהב','Yahav'],
  ['oneZero','bank','ONE ZERO','ONE ZERO'],
  ['pagi','bank','פאג״י','PAGI'],
  ['amex','card','אמריקן אקספרס','American Express'],
  ['isracard','card','ישראכרט','Isracard'],
  ['visaCal','card','כאל','CAL'],
  ['behatsdaa','card','בהצדעה','Behatsdaa'],
  ['beyahadBishvilha','card','ביחד בשבילך','Beyahad Bishvilha'],
] as const;

export type CaspionId = typeof caspionProviders[number][0];
export function providerLabel(id:string, language:string):string|undefined {
  return caspionProviders.find(([key])=>key===id)?.[language==='en'?3:2];
}
