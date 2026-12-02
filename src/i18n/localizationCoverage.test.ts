import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import '../../desktop/src/i18n/desktopEn';
import { EN } from './en';

// Runtime protocol strings, user-authored content and the deliberately native language selector.
const exempt = new Set([
  'עברית', 'חישוב', 'סיכום חודשי', 'שיחה',
  'תגובה להודעה "{0}" ({1}) {2}',
  'useController מחוץ ל-ControllerContext',
]);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.tsx?$/.test(path) && !path.includes('.test.') ? [path] : [];
  });
}

it('requires English coverage of app-authored UI strings across web and desktop', () => {
  const missing = new Set<string>();
  const paths = ['src/components', 'src/features', 'src/native', 'desktop/src/ui'].flatMap(files);
  paths.push('src/services/authErrors.ts');
  for (const path of paths) {
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      const text = ts.isStringLiteral(node) || ts.isJsxText(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text
        : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join('') : '';
      if (/[א-ת]/.test(text)) {
        const normalized = text.trim().replace(/\s+/g, ' ').replace(/&quot;/g, '"');
        if (normalized && !exempt.has(normalized) && !Object.hasOwn(EN, normalized)) missing.add(`${path}: ${normalized}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect([...missing]).toEqual([]);
});
