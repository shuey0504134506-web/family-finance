import { useEffect, useMemo, useState } from 'react';
import { importedTransactionId } from '../../domain/import/ids';

import { detectLayout, type Layout } from '../../domain/import/layout';
import { parseSheet, type ImportRow, type RejectedImportRow } from '../../domain/import/parse';
import type { Sheet } from '../../domain/import/text';
import { loadExistingForImport, type ExistingForImport } from '../../services/importService';

import type { Space } from '../../domain/spaces';

export function useImportSheets(uid: string, space: Space) {
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Layout>>({});
  const [existing, setExisting] = useState<ExistingForImport | null>(null);
  const [existingFailed, setExistingFailed] = useState(false);
  const [edits, setEdits] = useState<Record<string, Partial<Pick<ImportRow, 'date' | 'name'>>>>({});
  // פריסה וניתוח של כל גיליון
  const analyzed = useMemo(
    () =>
      sheets.map((sheet) => {
        const layout = overrides[sheet.name] ?? detectLayout(sheet.rows);
        const rejected: RejectedImportRow[] = [];
        return {
          sheet,
          layout,
          rows: layout ? parseSheet(sheet, layout, rejected) : ([] as ImportRow[]),
          rejected,
        };
      }),
    [sheets, overrides],
  );
  const sourceRows = useMemo(() => analyzed.flatMap((a) => a.rows), [analyzed]);
  const rows = useMemo(
    () => sourceRows.map((row) => ({ ...row, ...edits[importedTransactionId(space.key, row.key)] })),
    [sourceRows, edits, space.key],
  );
  const rejected = useMemo(() => analyzed.flatMap((a) => a.rejected), [analyzed]);
  const range = useMemo(() => {
    if (sourceRows.length === 0) return null;
    let min = sourceRows[0]!.date;
    let max = min;
    for (const { date } of sourceRows) {
      if (date < min) min = date;
      if (date > max) max = date;
    }
    return { min, max };
  }, [sourceRows]);

  // הפעולות הקיימות: להשוואת כפילויות וללמידת קטגוריות
  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    setExisting(null);
    setExistingFailed(false);
    const from = '1990-01-01';
    const to = '2100-12-31';
    loadExistingForImport(uid, space, from, to)
      .then((list) => !cancelled && setExisting(list))
      .catch(() => {
        if (cancelled) return;
        setExisting([]);
        setExistingFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [range, uid, space]);

  function replaceSheets(next: Sheet[]) {
    setSheets(next);
    setOverrides({});
    setEdits({});
    if (!next.length) setExisting(null);
  }
  return { analyzed, rows, rejected, range, existing, existingFailed, setOverrides, setEdits, replaceSheets };
}
