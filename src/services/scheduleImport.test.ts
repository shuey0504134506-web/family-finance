import {it, expect} from 'vitest';
import {utils, write} from '@e965/xlsx';
import {readSchedule} from './scheduleImport';

function fixture(count: number) {
  const book = utils.book_new();
  for (let i=0; i<count; i++) {
    utils.book_append_sheet(book, utils.aoa_to_sheet([
      ['Payment date','Principal','Interest','Total'],
      ['01/02/2027',10,0.25,10.25],
    ]), 'Demo'+i);
  }
  return new File([write(book, {type:'array', bookType:'xlsx'})], 'demo.xlsx');
}

it('loads minor units from a single sheet and rejects multiple sheets and wrong principal', async () => {
  await expect(readSchedule(fixture(1),1000)).resolves.toEqual([{date:'2027-02-01',principal:1000,interest:25}]);
  await expect(readSchedule(fixture(2),1000)).rejects.toThrow();
  await expect(readSchedule(fixture(1),999)).rejects.toThrow();
});
