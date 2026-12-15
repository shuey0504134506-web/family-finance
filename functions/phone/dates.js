'use strict';
const {validDate,spokenAmount}=require('../ai/action-drafts');
const months='ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר'.split(' ');
const days='ראשון שני שלישי רביעי חמישי שישי שבת'.split(' ');
const hebrewMonths=['תשרי','חשוון','כסלו','טבת','שבט','אדר','אדר א','אדר ב','ניסן','אייר','סיוון','תמוז','אב','אלול'];
const digits='א ב ג ד ה ו ז ח ט י יא יב יג יד טו טז יז יח יט כ כא כב כג כד כה כו כז כח כט ל'.split(' ');
const ones='אחד שניים שלושה ארבעה חמישה שישה שבעה שמונה תשעה עשרה'.split(' ');
const dayWords=['',...ones,...ones.map(n=>n+' עשר'),''];
dayWords[12]='שנים עשר';
dayWords[20]='עשרים';
for(let i=21;i<=29;i++)dayWords[i]='עשרים ו'+ones[i-21];
dayWords[30]='שלושים';dayWords[31]='שלושים ואחד';
const DAY=86400000;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'});
function israelToday(now=new Date()){return local.format(now);}
const calendar=new Intl.DateTimeFormat('he-IL-u-ca-hebrew',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
const strip=s=>s.replace(/['"\u05f3\u05f4“”]/g,'');
const monthKey=s=>strip(s).replace(/^חשון$/,'חשוון').replace(/^סיון$/,'סיוון').replace(/^כסליו$/,'כסלו').replace(/^ניסן?$/,'ניסן');
function hebParts(ms){
  const parts=Object.fromEntries(calendar.formatToParts(ms).map(p=>[p.type,p.value]));
  return [+parts.year,monthKey(parts.month.replace(/^ב/,'')),+parts.day];
}
function hebDate(day,month,year){
  if(!day||day>30||year<5660||year>5860)return '';
  // Sample each Hebrew month, then verify the exact civil day by round trip.
  for(let ms=Date.UTC(year-3761,7,1);ms<=Date.UTC(year-3760,9,31);ms+=25*DAY){
    const [y,m,d]=hebParts(ms);
    if(y!==year||m!==month)continue;
    const result=ms+(day-d)*DAY;
    const [yy,mm,dd]=hebParts(result);
    return yy===year&&mm===month&&dd===day?iso(result):'';
  }
  return '';
}
function hebYear(s){
  if(/^\d{4}$/.test(s))return +s;
  const chars='אבגדהוזחטיכלמנסעפצקרשת';
  return [...strip(s).replace(/^ה/,'')].reduce((n,c)=>{
    const v=chars.indexOf(c)+1;
    return n+(v<=9?v:v<=18?(v-9)*10:(v-18)*100);
  },5000);
}
const pad=n=>String(n).padStart(2,'0');
const civil=(y,m,d)=>validDate(y+'-'+pad(m)+'-'+pad(d));
function dayNumber(word){
  if(/^\d+$/.test(word))return +word;
  if(word==='ראשון')return 1;
  const n=spokenAmount(word);
  if(n&&n.length===word.length)return +n.value;
  return digits.indexOf(strip(word))+1;
}
function patterns(today){
  const [year,month]=today.split('-').map(Number);
  const base=Date.parse(today);
  const shift=n=>iso(base+n*DAY);
  const re=s=>new RegExp('(?:^|(?<=[\\s,;:!?.]))ו?(?:'+s+')(?=$|[\\s,;:!?.])','gu');
  const prefix='(?:ב?תאריך[: ]+)?(?:ב[־-]?\\s*)?(?:ה[־-]?)?';
  const names='(?:אדר (?:ראשון|שני|[אב][׳\\x27]?)|'+[...months,...hebrewMonths,'חשון','כסליו','סיון','לחודש','לחודש הזה','לחודש שעבר','לחודש הבא'].sort((a,b)=>b.length-a.length).join('|')+')';
  const words='(?:אחד|אחת|שניים|שתיים|שני|שתי|שנים|שתים|שלושה?|ארבעה?|חמישה|חמש|שישה|שש|שבעה?|שמונה|תשעה?|עשרה?|עשרים|שלושים|ראשון)';
  const num='(?:\\d{1,2}|'+words+'(?: ו?'+words+')?|[א-ל][״"׳\\x27]?[א-ת]?[׳\\x27]?)';
  return [
    [re(prefix+'(\\d{4})-(\\d{1,2})-(\\d{1,2})'),m=>civil(+m[1],+m[2],+m[3])],
    [re(prefix+'(\\d{1,2})([/.-])(\\d{1,2})(?:\\2(\\d{4}|\\d{2}))?'),m=>{
      if(m[2]==='.'&&!m[4]&&!/^ו?(?:ב|תאריך)/.test(m[0]))return undefined;
      return civil(m[4]?(m[4].length===2?2000:0)+Number(m[4]):year,+m[3],+m[1]);
    }],
    [re(prefix+'('+num+') (?:ב|ל)?('+names+')(?: (?:בשנת |שנת )?(\\d{4}|ה?תש[סעפצקר][״"׳\\x27]?[א-ט]?)(?!\\s*(?:שקל|₪)))?'),m=>{
      const n=dayNumber(m[1]),name=m[2],y=m[3];
      if(name.startsWith('לחודש')){
        const offset=name.endsWith('שעבר')?-1:name.endsWith('הבא')?1:0;
        const ref=new Date(Date.UTC(year,month-1+offset,1));
        return civil(y?+y:ref.getUTCFullYear(),ref.getUTCMonth()+1,n);
      }
      if(months.includes(name))return civil(y?+y:year,months.indexOf(name)+1,n);
      return hebDate(n,monthKey(name.replace('ראשון','א').replace('שני','ב')),y?hebYear(y):hebParts(base)[0]);
    }],
    [re('(?:ב?תאריך |ב?יום )?(אתמול|שלשום|היום|מחר|מחרתיים)'),m=>shift(({אתמול:-1,שלשום:-2,היום:0,מחר:1,מחרתיים:2})[m[1]])],
    [re('(לפני|בעוד) (יום|יומיים|שבוע|שבועיים|(?:\\d{1,3}|'+words+'(?: ו?'+words+')?) ימים)'),m=>{
      const n=({יום:1,יומיים:2,שבוע:7,שבועיים:14})[m[2]]||dayNumber(m[2].replace(/ ימים$/,''));
      return n?shift(n*(m[1]==='לפני'?-1:1)):'';
    }],
    [re('(?:ב?יום (ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי|שבת)|ב(שבת)) (האחרון|האחרונה|שעבר|שעברה|הבא|הבאה)'),m=>{
      const weekday=days.indexOf((m[1]||m[2]).replace('ששי','שישי'));
      const delta=weekday-new Date(base).getUTCDay();
      return shift(m[3].startsWith('הבא')?((delta+7)%7||7):-((-delta+7)%7||7));
    }],
    [re('ב?(תחילת|ראשית|סוף) ה?חודש(?: (שעבר|הקודם|הזה|הבא))?'),m=>{
      const offset=['שעבר','הקודם'].includes(m[2])?-1:m[2]==='הבא'?1:0;
      return iso(m[1]==='סוף'?Date.UTC(year,month+offset,0):Date.UTC(year,month-1+offset,1));
    }],
    [re('ב?תאריך (?:ה[־-]?)?(\\d{1,2}|'+words+'(?: ו?'+words+')?)'),m=>civil(year,month,dayNumber(m[1]))],
    [re('ב?תאריך(?: לא (?:ידוע|ברור))?|ב?שבוע שעבר|ב?חודש שעבר|ב?יום (?:ראשון|שני|שלישי|רביעי|חמישי|שישי)|לפני כמה ימים|לפני מספר ימים|ב?אמצע החודש|ב?יום כלשהו|ב(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)'),()=> '']
  ];
}
function datedSegments(text,today,split){
  const tokens=[];
  let source=text.replace(/[¤]/g,' ').replace(/\s+/g,' ').trim();
  for(const [pattern,resolve] of patterns(today)){
    source=source.replace(pattern,(...m)=>{
      if(tokens.length>=60)throw Error('too many date expressions');
      const date=resolve(m);
      if(date===undefined)return m[0];
      tokens.push({date,raw:m[0]});
      return '¤'+(tokens.length-1)+'¤';
    });
  }
  // A date before a verb travels with that verb, including after a comma or conjunction.
  source=source.replace(/(¤\d+¤)[,.:]?\s+(?=הוצאתי|שילמתי|קיבלתי|הכנסתי|קניתי|הוצאה|הכנסה|חוב|אני חייב|משימה|תזכורת|הוראת קבע|לוויתי|הלוויתי|רשימת קניות)/g,'$1');
  return split(source).map(segment=>{
    const dates=[];
    const plain=segment.text.replace(/¤(\d+)¤/g,(_,id)=>{dates.push(tokens[+id]);return ' ';}).replace(/\s+/g,' ').trim().replace(/[.,:]+$/,'').trim();
    const raw=segment.text.replace(/¤(\d+)¤/g,(_,id)=>tokens[+id].raw+' ').replace(/\s+/g,' ').trim();
    const chosen=dates.length?dates[0].date:today;
    const ambiguous=!chosen||dates.some(d=>d.date!==chosen);
    return {id:segment.id,text:plain||raw,raw,date:ambiguous?'':chosen,explicit:dates.length>0};
  });
}
function sayDate(date,base){
  if(!validDate(date))return 'התאריך לא ברור';
  const [year,month,day]=date.split('-').map(Number);
  return 'בתאריך '+dayWords[day]+' ב'+months[month-1]+(String(year)===base.slice(0,4)?'':' שנת '+year);
}
module.exports={israelToday,datedSegments,sayDate};
