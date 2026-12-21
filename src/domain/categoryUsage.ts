import type {Category,Transaction} from './types';
import {businessIdOf,inSpace,type Space} from './spaces';

export function rankCategories(categories:readonly Category[],rows:readonly Transaction[],space:Space){
  const counts=new Map<string,number>();
  for(const t of rows){
    if(space.scope==='business'&&businessIdOf(t)!==space.businessId)continue;
    const key=t.type+'/'+t.categoryId;
    counts.set(key,(counts.get(key)??0)+1);
  }
  const score=(c:Category)=>inSpace(c,space)?counts.get(c.type+'/'+c.id)??0:0;
  return [...categories].sort((a,b)=>score(b)-score(a)||a.sortOrder-b.sortOrder);
}
