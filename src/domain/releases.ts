/** בחירת קובץ ההתקנה העדכני (תוכנת חלונות או APK) מרשימת הגרסאות ב-GitHub. */
export const RELEASES_PAGE = 'https://github.com/shuey0504134506-web/family-finance/releases';
export const RELEASES_API = 'https://api.github.com/repos/shuey0504134506-web/family-finance/releases?per_page=100';

export interface ReleaseAsset { name: string; browser_download_url: string }
export interface ReleaseInfo { tag_name: string; draft?: boolean; prerelease?: boolean; body?: string | null; assets?: ReleaseAsset[] }

export type InstallerKind = 'windows' | 'android';

export function installerUrl(kind: InstallerKind, version: string): string {
  const asset = kind === 'windows' ? `desktop-v${version}/finance-desktop-${version}-x64.exe` : `android-v${version}/family-finance-${version}.apk`;
  return `${RELEASES_PAGE}/download/${asset}`;
}

/** Render plain text only and keep CI metadata out of the user-facing list. */
export function releaseChanges(body: unknown, language?: 'he' | 'en'): string[] {
  if (typeof body !== 'string') return [];
  const lines = body.slice(0, 8000).split(/\r?\n/);
  const he = /^#{1,6}\s+מה חדש\s*:?\s*$/i;
  const en = /^#{1,6}\s+(?:what[’']?s new|release notes)\s*:?\s*$/i;
  if (language === 'en' && !lines.some(line => en.test(line))) return [];
  const heIndex = lines.findIndex(line => he.test(line));
  const section = language === 'en' ? lines.findIndex(line => en.test(line)) : heIndex >= 0 ? heIndex : lines.findIndex(line => en.test(line));
  const items = [];
  for (const line of lines.slice(section + 1)) {
    const text = line.trim();
    if (section >= 0 && /^#{1,6}\s/.test(text)) break;
    if (!text || /^#{1,6}\s|^---+$|^published from verified candidate|^(?:sha-?256|\*\*full changelog)|^[a-f0-9]{64}$/i.test(text)) continue;
    const note = text.replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, '').trim();
    if (note) items.push(note.slice(0, 500));
    if (items.length === 12) break;
  }
  return items;
}

/** "desktop-v1.0.13" -> [1, 0, 13]. תג בלי מספרי גרסה מקבל [0]. */
function versionOf(tag: string): number[] {
  const m = /(\d+(?:\.\d+)*)\s*$/.exec(tag);
  return m ? m[1].split('.').map(Number) : [0];
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * הקובץ מהגרסה הגבוהה ביותר, לא מהראשונה ברשימה (GitHub ממיין לפי תאריך יצירה,
 * ולכן גרסה ישנה יכולה להופיע לפני גרסה חדשה).
 */
export function latestRelease(releases: ReleaseInfo[], kind: InstallerKind): { version: string; url: string; changes: string[]; changesEn?: string[] } | null {
  const ext = kind === 'windows' ? '.exe' : '.apk';
  const prefix = kind === 'windows' ? 'desktop' : 'android';
  let best: { v: number[]; url: string; version: string; body: ReleaseInfo['body'] } | null = null;
  for (const r of releases) {
    if (r.draft || r.prerelease) continue;
    if (!r.tag_name.toLowerCase().startsWith(prefix)) continue;
    const asset = (r.assets ?? []).find((a) => a.name.toLowerCase().endsWith(ext) && !/portable/i.test(a.name));
    if (!asset) continue;
    const v = versionOf(r.tag_name);
    if (!best || compareVersions(v, best.v) > 0) best = { v, url: asset.browser_download_url, version: v.join('.'), body: r.body };
  }
  if (!best) return null;
  const changesEn = releaseChanges(best.body, 'en');
  return { version: best.version, url: best.url, changes: releaseChanges(best.body), ...(changesEn.length ? { changesEn } : {}) };
}

export function pickInstaller(releases: ReleaseInfo[], kind: 'windows' | 'android'): string | null {
  return latestRelease(releases, kind)?.url ?? null;
}

/** האם a חדשה מ-b. גרסאות כמו "1.0.19" או "desktop-v1.0.19"; גרסה לא מובנת נחשבת ישנה. */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = versionOf(a);
  const pb = versionOf(b);
  if (pa[0] === 0 && pa.length === 1) return false;
  return compareVersions(pa, pb) > 0;
}
