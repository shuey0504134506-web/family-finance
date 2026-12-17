export const SECTION_PARAM = 's';

export function sectionParams(previous: URLSearchParams, id: string | null): URLSearchParams {
  const next = new URLSearchParams(previous);
  if (id) next.set(SECTION_PARAM, id);
  else next.delete(SECTION_PARAM);
  return next;
}

// A deep link (for example, a weekly backup notification) has no list entry behind it.
// Replace it when returning to the list so the next Back reaches the original screen.
export function sectionNavigation(id: string | null) {
  return { replace: id === null, state: id ? { fromList: true } : undefined };
}

export function sectionBackAction(state: unknown): 'previous-entry' | 'replace-with-list' {
  return (state as { fromList?: boolean } | null)?.fromList ? 'previous-entry' : 'replace-with-list';
}
