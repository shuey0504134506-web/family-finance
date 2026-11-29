// Strictly bounded arithmetic. No evaluation of code or external requests.
export function calculateQuestion(question, lang = 'he') {
  if (typeof question !== 'string' || question.length > 160) return null;
  let s = question.trim().toLowerCase().replace(/[?!？]+$/u, '').trim();
  s = s.replace(/^(?:כמה זה|כמה הם|חשב(?: לי)?|חשבי(?: לי)?|what is|calculate)\s+/u, '')
    .replace(/\s*(?:ש[״"']?ח|₪|nis|ils)\s*$/iu, '').trim()
    .replace(/\s+(?:פלוס|plus)\s+/gu, '+').replace(/\s+(?:מינוס|minus)\s+/gu, '-')
    .replace(/\s+(?:כפול|times|multiplied by)\s+/gu, '*').replace(/\s+(?:חלקי|divided by)\s+/gu, '/')
    .replace(/×/gu, '*').replace(/÷/gu, '/').replace(/−/gu, '-');
  const num = '[+-]?(?:\\d{1,12}(?:\\.\\d{1,6})?|\\d{1,3}(?:,\\d{3}){1,3}(?:\\.\\d{1,6})?)';
  let m = s.match(new RegExp(`^(${num})\\s*(?:%|אחוז(?:ים)?|percent)\\s*(?:מ(?:תוך)?|of)\\s*(${num})$`, 'u'));
  const scale = 1000000n;
  const parse = value => {
    const clean = value.replace(/,/g, '');
    const [whole, fraction = ''] = clean.replace(/^[+-]/, '').split('.');
    return (BigInt(whole) * scale + BigInt(fraction.padEnd(6,'0'))) * (clean.startsWith('-') ? -1n : 1n);
  };
  let numerator, denominator;
  if (m) { numerator = parse(m[1]) * parse(m[2]); denominator = scale * scale * 100n; }
  else {
    m = s.match(new RegExp(`^(${num})\\s*([+*/-])\\s*(${num})$`, 'u'));
    if (!m) return null;
    const a = parse(m[1]), b = parse(m[3]);
    if (m[2] === '/' && b === 0n) return lang === 'en' ? 'Division by zero is undefined.' : 'אי אפשר לחלק באפס.';
    if (m[2] === '/') { numerator=a; denominator=b; }
    else if (m[2] === '*') { numerator=a*b; denominator=scale*scale; }
    else { numerator=m[2] === '+' ? a+b : a-b; denominator=scale; }
  }
  if (denominator < 0n) { numerator=-numerator; denominator=-denominator; }
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  if (absolute > denominator * 1000000000000000n) return null;
  const decimals=100000000n, scaled=absolute*decimals;
  const remainder=scaled%denominator;
  const rounded=scaled/denominator + (remainder*2n>=denominator?1n:0n);
  const whole=new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'he-IL').format(rounded/decimals);
  const fraction=String(rounded%decimals).padStart(8,'0').replace(/0+$/,'');
  return `${remainder ? '≈ ' : ''}${negative && rounded ? '-' : ''}${whole}${fraction ? '.'+fraction : ''}`;
}
