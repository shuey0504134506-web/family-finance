import type { Space } from '../../domain/spaces';

export function menuRows(space: Space, { allowAi = false, allowAiActions = false, allowRecovery = false } = {}) {
  const key = space.key;
  const rows: { to: string; label: string; state?: { spaceKey: string } | { fromAiActionMenu: true } }[] = [
    { to: '/search', label: 'חיפוש' },
    { to: `/${key}/list/income`, label: 'הכנסות' },
    { to: `/${key}/list/expense`, label: 'הוצאות' },
    ...(allowAi ? [{ to: `/${key}/ai`, label: 'סקירת AI' }] : []),
    ...(allowAiActions ? [{ to: `/${key}/ai-actions`, label: 'הוספת פעולות באמצעות AI', state: { fromAiActionMenu: true as const } }] : []),
    { to: `/${key}/budget`, label: 'תקציב' },
    { to: `/${key}/categories`, label: 'ניהול קטגוריות' },
    { to: '/summary', label: 'סיכומים והשוואות', state: { spaceKey: key } },
    { to: `/${key}/debts`, label: 'חובות' },
    { to: `/${key}/future`, label: 'הוצאות והכנסות עתידיות' },
    { to: `/${key}/standing`, label: 'הוראות הקבע שלי' },
    { to: `/${key}/import`, label: 'ייבוא נתונים' },
    ...(space.scope === 'household' ? [{ to: '/tithes', label: 'מעשרות' }] : []),
    { to: `/${key}/tasks`, label: 'רשימת משימות' },
    { to: `/${key}/shopping`, label: 'רשימת קניות' },
    ...(allowRecovery ? [{ to: '/recovery', label: 'שחזור סיסמה' }] : []),
    { to: '/help', label: 'עזרה' },
    { to: '/notifications', label: 'התראות והודעות' },
  ];
  return rows;
}

export function menuGroups<T extends {to:string}>(rows:T[]){
  const topics=[
    ['פעולות שוטפות','overview','expense','income','search','ai-actions'],
    ['תכנון ומעקב','budget','future','summary','ai','debts','standing','tithes'],
    ['משימות וקניות','tasks','shopping'],
    ['ארגון הנתונים','categories','import'],
    ['כללי','notifications','settings','recovery','help','admin']
  ];
  const pending=new Set(rows);
  return topics.map(([title,...keys],i)=>{
    const items=keys.flatMap(key=>rows.filter(r=>key==='overview'?'end' in r:r.to.endsWith('/'+key)));
    items.forEach(item=>pending.delete(item));
    if(i===topics.length-1)items.push(...pending);
    return {title,items};
  }).filter(g=>g.items.length);
}
