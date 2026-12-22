import type { Sheet } from './text';

const clean = (v: unknown) => String(v ?? '').replace(/[\u200e\u200f\ufeff]/g, '').trim().replace(/\s+/g, ' ');
export const shoppingKey = (name: string) => clean(name).toLowerCase();
const product = /^(מוצר|מצרך|פריט|שם (ה)?(מוצר|מצרך|פריט)|רכיב|item|product|ingredient|item name|product name)$/i;

export function shoppingPreview(sheets: Sheet[]) {
  const names = new Set<string>();
  const lines: string[] = [];
  let skipped = 0;
  let matched = 0;
  for (const { rows } of sheets) {
    const index = rows.slice(0, 15).findIndex(row => row.some(v => product.test(clean(v))));
    if (index < 0 && (sheets.length !== 1 || !rows.every(row => row.slice(1).every(v => !clean(v))))) continue;
    const header = index < 0 ? ['product'] : rows[index]!.map(clean);
    const col = (pattern: RegExp) => header.findIndex(s => pattern.test(s));
    const qty = col(/^(כמות( נדרשת| לקנייה| לקניה| כוללת)?|quantity|qty)$/i);
    const unit = col(/^(יחידת מידה|יחידה|יחידות|units?)$/i);
    const have = col(/^(יש לי( בבית)?|קיים בבית|נקנה|bought|have|already have)\??$/i);
    if (col(/תאריך|חובה|זכות|יתרה|date|debit|credit|balance/i) >= 0 && qty < 0 && have < 0) continue;
    matched++;
    const item = col(product);
    for (const row of rows.slice(index + 1)) {
      const name = clean(row[item]);
      const amount = clean(row[qty]);
      const suffix = [amount, clean(row[unit])].filter(Boolean).join(' ');
      const line = suffix ? name + ' — ' + suffix : name;
      if (!name || product.test(name) || /^(סה["״]?כ|total)$/i.test(name)
        || /^(כן|יש לי|נקנה|✓|✔️?|☑️?|✅|1|true|yes|x)$/i.test(clean(row[have]))
        || /^0([.,]0+)?$/.test(amount) || names.has(shoppingKey(line))) {
        skipped++;
        continue;
      }
      names.add(shoppingKey(line));
      lines.push(line);
    }
  }
  return matched ? { lines, skipped, ignored: sheets.length - matched } : null;
}
