/** מסמך מוכן לכתיבה, עם מזהה המסמך. */
export interface RestoreDoc {
  id: string;
  data: Record<string, unknown>;
}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
export const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
export const isNonEmpty = (v: unknown, max: number): v is string => isStr(v, max) && v.length > 0;
export const MAX_AGOROT = 100_000_000_000;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * משאיר רק את המפתחות שחוקי האבטחה מתירים. מחזיר null אם חסר מפתח חובה.
 * מזהה עסק (businessId) הוא אופציונלי: אם קיים הוא חייב להיות תקין, ואם חסר הוא נשאר חסר
 * (פריט ישן שייך לעסק הראשון).
 */
export function pick(source: Obj, keys: readonly string[], withBusinessId = true): Obj | null {
  const out: Obj = {};
  for (const key of keys) {
    if (!(key in source) || source[key] === undefined) return null;
    out[key] = source[key];
  }
  if (withBusinessId && 'businessId' in source && source.businessId !== undefined) {
    if (!isNonEmpty(source.businessId, 100)) return null;
    out.businessId = source.businessId;
  }
  return out;
}
