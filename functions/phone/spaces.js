'use strict';

// Match the legacy main business and sort order used by SpacesContext.
async function businesses(t,db,uid){
  const path='users/'+uid;
  const snap=await t.get(db.collection(path+'/businesses'));
  const list=snap.docs.map(doc=>({...doc.data(),id:doc.id}));
  list.sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt-b.createdAt||a.id.localeCompare(b.id));
  if(!list.some(b=>b.id==='main')){
    const name=(await t.get(db.doc(path))).data()?.businessName?.trim();
    if(name)list.unshift({id:'main',name});
  }
  return list.map(({id,name,excludeFromHousehold})=>({id,name,include:excludeFromHousehold!==true}));
}

function matchesCategory(cat,id){
  return id ? cat?.scope==='business'&&(cat.businessId||'main')===id : cat?.scope==='household';
}

function belongs(row,id){
  return (row.businessId||'main')===id;
}

module.exports={businesses,matchesCategory,belongs};
