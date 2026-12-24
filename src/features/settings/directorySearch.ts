const userGroups=[
  ['חשבון ואבטחה','account','security','lang'],
  ['הבית והעסק','mode','defaults','manage','homebg'],
  ['חיבורים','engines','phone'],
  ['מידע ופעולות רגישות','about','delete']
];
const adminGroups=[
  ['תמונת מצב','summary','activity','signups','clients'],
  ['משתמשים ופניות','approval','accounts','messages','outgoing','development'],
  ['בקרה','log']
];
const hints:Record<string,string>={
  manage:'צ׳קים, מעשרות, חישובים, גיבוי ושחזור',security:'נעילה וסיסמה',mode:'ניהול עסקים, משק בית והעברת פעולות',
  defaults:'מטבע ואמצעי תשלום',engines:'מפתחות אישיים לשירותי AI',account:'שם, דוא״ל וטלפון',
  clients:'מכשירים ועדכונים',log:'היסטוריית שינויים',approval:'הרשאות כניסה והמתנה לאישור'
};

export function directorySearch(admin: boolean, query: string) {
  const groups = admin ? adminGroups : userGroups;
  const normalize = (value: string) => value.toLowerCase().replace(/[׳״'"]/g, '');
  const term = normalize(query.trim());
  const matches = ({id, title}: {id: string; title: string}) => {
    const group = groups.find(row => row.includes(id))?.[0];
    return normalize(title + ' ' + (hints[id] ?? '') + ' ' + group).includes(term);
  };
  return {groups, matches};
}
