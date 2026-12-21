import { normalizeName } from './match';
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

export function applyMerchantCategory(
  planned: readonly PlannedRow[],
  prev: Choices,
  source: PlannedRow,
  categoryId: string,
): Choices {
  const name = normalizeName(source.row.name);
  const next = { ...prev, [source.id]: { ...prev[source.id], categoryId } };
  for (const p of planned) {
    if (next[p.id]?.categoryId !== undefined || p.row.type !== source.row.type) continue;
    if (normalizeName(p.row.name) === name) next[p.id] = { ...next[p.id], categoryId };
  }
  return next;
}

export function selectReviewedRows(
  planned: readonly PlannedRow[],
  prev: Choices,
  select: (row: PlannedRow, choice: RowChoice) => boolean,
): Choices {
  const next = { ...prev };
  for (const p of planned) {
    const { choice, pending } = reviewChoice(p, prev[p.id]);
    if (!pending) next[p.id] = { ...next[p.id], selected: select(p, choice) };
  }
  return next;
}

export function assignMissingCategories(
  planned: readonly PlannedRow[],
  prev: Choices,
  type: 'income' | 'expense',
  categoryId: string,
): Choices {
  if (!categoryId) return prev;
  const next = { ...prev };
  for (const p of planned) {
    if (p.row.type === type && !reviewChoice(p, prev[p.id]).choice.categoryId)
      next[p.id] = { ...next[p.id], categoryId };
  }
  return next;
}
