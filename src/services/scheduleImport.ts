import {parseSchedule} from '../domain/repayment';

export async function readSchedule(file: File, amount: number) {
  if (!amount || file.size > 5_000_000) throw Error('Invalid schedule input');
  const {read, utils} = await import('@e965/xlsx');
  const book = read(await file.arrayBuffer(), {type:'array', raw:true, dateNF:'yyyy-mm-dd', sheetRows:550});
  if (book.SheetNames.length !== 1) throw Error('Expected one sheet');
  const sheet = book.Sheets[book.SheetNames[0]];
  if (sheet['!fullref'] || !sheet['!ref'] || utils.decode_range(sheet['!ref']).e.c > 100) {
    throw Error('Invalid sheet dimensions');
  }
  return parseSchedule(utils.sheet_to_json<string[]>(sheet, {header:1, raw:false, defval:''}), amount);
}
