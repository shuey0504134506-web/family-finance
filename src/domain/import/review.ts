import { reviewChoice, rowProblem, type PlannedRow, type RowChoice } from './plan';

export type Filter = 'all' | 'new' | 'dups' | 'nocat' | 'rejected';
type Choices = Record<string, Partial<RowChoice>>;
export function reviewStats(planned: readonly PlannedRow[], choices: Choices, categoryIds: ReadonlySet<string>) {
  const pending: PlannedRow[] = [];
  let selected = 0;
  let ready = 0;
  let missing = 0;
  let dups = 0;
  for (const p of planned) {
    const { choice: c, pending: needsDecision } = reviewChoice(p, choices[p.id]);
    if (needsDecision) pending.push(p);
    if (p.match.level !== 'none') dups++;
    if (!c.selected) continue;
    selected++;
    if (rowProblem(p, c, categoryIds)) missing++;
    else ready++;
  }
  return { pending, selected, ready, missing, dups };
}

export function filterImportRows(
  planned: readonly PlannedRow[],
  choices: Choices,
  categoryIds: ReadonlySet<string>,
  filter: Filter,
) {
  return planned.filter((p) => {
    const c = reviewChoice(p, choices[p.id]).choice;
    if (filter === 'new') return p.match.level === 'none' && !rowProblem(p, c, categoryIds);
    if (filter === 'rejected') return !!rowProblem(p, c, categoryIds);
    if (filter === 'dups')
      return p.match.level === 'exact' || p.match.level === 'likely' || p.match.level === 'possible';
    if (filter === 'nocat') return !c.categoryId && p.row.currency !== null;
    return true;
  });
}
