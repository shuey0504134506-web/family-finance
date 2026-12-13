import { detectLayout, type Layout } from '../domain/import/layout';
import { parseSheet, type ImportRow } from '../domain/import/parse';
import type { Sheet } from '../domain/import/text';

// Test-only workbook fixture adapter: production handles per-sheet overrides and rejected rows.
export interface ParsedSheet {
  sheet: Sheet;
  layout: Layout;
  rows: ImportRow[];
}

/** מזהה פריסה לכל גיליון שנראה כרשימת תנועות ומפרק אותו. גיליונות אחרים מדולגים. */
export function parseWorkbook(sheets: readonly Sheet[]): { parsed: ParsedSheet[]; skipped: string[] } {
  const parsed: ParsedSheet[] = [];
  const skipped: string[] = [];
  for (const sheet of sheets) {
    const layout = detectLayout(sheet.rows);
    if (!layout) {
      skipped.push(sheet.name);
      continue;
    }
    const rows = parseSheet(sheet, layout);
    if (rows.length === 0 && layout.confidence === 'guess') {
      skipped.push(sheet.name);
      continue;
    }
    parsed.push({ sheet, layout, rows });
  }
  return { parsed, skipped };
}

