'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {datedSegments,israelToday,sayDate}=require('../functions/phone/dates');
const {segmentsOf}=require('../functions/phone/commands');
const parse=(s,day='2026-12-16')=>datedSegments(s,day,segmentsOf);
test('dates are isolated from amounts and relative to Jerusalem',()=>{
  assert.equal(israelToday(new Date('2026-12-15T22:01:00Z')),'2026-12-16');
  assert.equal(israelToday(new Date('2026-07-15T21:01:00Z')),'2026-07-16');
  for(const [phrase,expected] of Object.entries({
    'בעשרה בדצמבר':'12-10','בתחילת החודש':'12-01','בסוף החודש שעבר':'11-30',
    'לפני שלושה ימים':'12-13','ביום חמישי האחרון':'12-10','בתאריך 15 לחודש':'12-15',
    'בכ״ה בכסלו תשפ״ז':'12-05','בכ״ה בכסלו':'12-05','ב-15/12/26':'12-15'
  })){
    const [item]=parse(phrase+' הוצאתי 15.50 שקל');
    assert.equal(item.date,'2026-'+expected,phrase);
    assert.equal(item.text,'הוצאתי 15.50 שקל');
  }
  assert.equal(parse('אתמול שילמתי 50','2026-01-01')[0].date,'2025-12-31');
  assert.match(sayDate('2025-12-31','2026-01-01'),/שלושים ואחד בדצמבר שנת 2025/);
});
test('separate actions and ambiguous dates',()=>{
  assert.deepEqual(parse('אתמול הוצאתי 25, ושלשום שילמתי 30 והיום קיבלתי 20').map(x=>x.date),['2026-12-15','2026-12-14','2026-12-16']);
  for(const phrase of ['ביום שני','ב-31/02','לפני כמה ימים','אתמול היום','בכ״ה באדר']){
    assert.equal(parse('הוצאתי 60 '+phrase)[0].date,'',phrase);
  }
});
