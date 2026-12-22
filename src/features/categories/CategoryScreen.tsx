import {PencilIcon,TrashIcon} from '../../components/icons';
import {updateCategory} from '../../services/categoryService';
import {setDebtHidden} from '../../services/debtCategoriesService';
import type {Space} from '../../domain/spaces';
import {useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {ScreenHeader} from '../../components/ScreenHeader';
import {debtCategories} from '../../domain/debt';
import {inSpace} from '../../domain/spaces';
import {validChange,type Kind,type Item} from '../../domain/categoryManagement';
import {useCategories} from '../../hooks/useCategories';
import {useDebts} from '../../hooks/useDebts';
import {useHiddenDebtCategories} from '../../hooks/useHiddenDebtCategories';
import {applyCategoryChange,mergeHistory,splitMerge,type Merge} from '../../services/categoryManagement';
import {isLocalAccount} from '../../services/localAccount';
import {useReadyAuth} from '../auth/AuthContext';
import {useSpace} from '../spaces/SpaceRoute';
import {useSpaces} from '../spaces/SpacesContext';
import './categories.css';

const tabs=[['expense','הוצאות'],['income','הכנסות'],['debt','חובות']] as const;

export function CategoryScreen(){
  const {user}=useReadyAuth();
  const space=useSpace();
  const {nameOf}=useSpaces();
  return <div className={'app-shell scope-'+space.scope}>
    <ScreenHeader title={`ניהול קטגוריות · ${nameOf(space)}`}/>
    <main className="content"><Manager space={space} key={user.uid+':'+space.key}/></main>
  </div>;
}

export function SetupCategories(){
  const {spaces,nameOf}=useSpaces();
  const [key,select]=useState('');
  const space=spaces.find(s=>s.key===key)??spaces[0];
  if(!space)return null;
  return <div className="stack">
    <p className="setup-tip">אפשר להמשיך עם כל קטגוריות המערכת או להתאים את הרשימה. בחרו אילו קטגוריות להציג, שנו שמות והוסיפו משלכם. השינויים נשמרים מיד וניתנים לשינוי בכל עת בניהול קטגוריות.</p>
    {spaces.length>1&&<div className="segmented">{spaces.map(s=><button key={s.key} aria-pressed={space.key===s.key} onClick={()=>select(s.key)}>{nameOf(s)}</button>)}</div>}
    <Manager space={space} key={space.key} setup/>
  </div>;
}

function Manager({space,setup=false}:{space:Space;setup?:boolean}){
  const {user}=useReadyAuth();
  const [kind,select]=useState<Kind>('expense');
  const [first,pick]=useState<Item>();
  const [edit,open]=useState<Item[]>();
  const [over,highlight]=useState('');
  const [status,report]=useState('');
  const [history,show]=useState<Merge[]>();
  const [busy,wait]=useState(false);
  const [ghost,lift]=useState<{item:Item;x:number;y:number;width:number;dx:number;dy:number}>();
  async function historyAction(id?:string){
    if(busy||id&&!window.confirm('לפרק את האיחוד? פעולות שנוספו אחריו יישארו בקטגוריה הראשית.'))return;
    wait(true);report('');
    try{
      if(id)await splitMerge(user.uid,isLocalAccount(user),space,id);
      show(await mergeHistory(user.uid,isLocalAccount(user),space));
    }catch{report('בדקו את החיבור. אם הקטגוריות או התקציבים השתנו, יש לפתור את ההתנגשות או לפרק קודם את האיחוד המאוחר.');}
    finally{wait(false);}
  }
  const drag=useRef<Item>();
  const point=useRef({clientX:0,clientY:0});
  const listRef=useRef<HTMLUListElement>(null);
  const dragging=!!ghost;
  useLayoutEffect(()=>{
    if(!dragging||!listRef.current)return;
    const list=listRef.current;
    const parents:Element[]=[];
    for(let el:Element|null=list;el;el=el.parentElement){
      if(/auto|scroll/.test(getComputedStyle(el).overflowY))parents.push(el);
    }
    const root=document.scrollingElement;
    if(root&&!parents.includes(root))parents.push(root);
    let frame=0;
    let last=performance.now();
    function scroll(now:number){
      if(!drag.current)return;
      const y=point.current.clientY;
      const delta=Math.min(32,now-last);
      last=now;
      for(const el of parents){
        if(el.scrollHeight<=el.clientHeight)continue;
        const box=el.getBoundingClientRect();
        const top=el===root?0:Math.max(0,box.top);
        const bottom=el===root?innerHeight:Math.min(innerHeight,box.bottom);
        const edge=Math.min(76,(bottom-top)/4);
        const speed=y>bottom-edge?1:y<top+edge?-1:0;
        if(!speed)continue;
        const before=el.scrollTop;
        el.scrollTop+=speed*delta*.52;
        if(before!==el.scrollTop){
          const row=document.elementFromPoint(point.current.clientX,y)?.closest<HTMLElement>('[data-category]');
          highlight(row&&list.contains(row)?row.dataset.id??'':'');
          break;
        }
      }
      frame=requestAnimationFrame(scroll);
    }
    frame=requestAnimationFrame(scroll);
    return ()=>cancelAnimationFrame(frame);
  },[dragging]);
  const cats=useCategories(user.uid,space);
  const debts=useDebts(user.uid);
  const prefs=useHiddenDebtCategories(user.uid,space.key);
  const all:Item[]=kind==='debt'
    ?debtCategories([...debts.debts.filter(d=>inSpace(d,space)),...prefs.added.map(category=>({category}))],[])
      .map(name=>({id:name,name}))
    :cats.categories.filter(c=>inSpace(c,space)&&c.type===kind);
  const hidden=kind==='debt'?prefs.hidden:cats.categories.filter(c=>!c.active).map(c=>c.id);
  const items=all.filter(item=>!hidden.includes(item.id));
  const removed=all.filter(item=>hidden.includes(item.id));
  async function toggle(item:Item,hide:boolean){
    if(busy)return;
    if(hide&&!setup&&!window.confirm('למחוק את הקטגוריה מהרשימה? הפעולות הקיימות יישמרו וניתן לשחזר את הקטגוריה.'))return;
    reset();wait(true);
    try{
      if(kind==='debt')await setDebtHidden(user.uid,space.key,item.name,hide);
      else await updateCategory(user.uid,cats.categories.find(c=>c.id===item.id)!,{active:!hide});
    }catch{report('השינוי לא נשמר. בדקו את החיבור ורעננו את הרשימה.');}
    finally{wait(false);}
  }
  const loading=kind==='debt'?debts.loading||prefs.loading:cats.loading;
  const failed=kind==='debt'&&(debts.error||prefs.error);
  function reset(){lift(undefined);drag.current=undefined;highlight('');pick(undefined);report('');}
  function pair(target?:Item){
    const source=drag.current??first;
    reset();
    if(target&&source&&target.id!==source.id)open([source,target]);
  }
  function hit(e:Pick<PointerEvent,"clientX"|"clientY">){
    const id=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-category]')?.dataset.category;
    return id===undefined?undefined:items[Number(id)];
  }
  return <div className="stack category-manager">
    <div className="segmented category-tabs">
      {tabs.map(([value,title])=><button type="button" key={value} aria-pressed={kind===value}
        onClick={()=>{reset();select(value);}}>{title}</button>)}
    </div>
    {!first&&<button type="button" className="btn btn-primary" disabled={loading||failed}
      onClick={()=>{reset();open([]);}}>הוספת קטגוריה</button>}
    {!setup&&<div className="setup-tip">
      <p><strong>שינוי שם</strong> מעדכן את כל הפעולות בקטגוריה, גם משנים קודמות.</p>
      <p><strong>לאיחוד</strong> גררו את הידית של קטגוריה אל קטגוריה אחרת, או לחצו על סמל החצים המתאחדים בשתי השורות. בחרו שם ואשרו.</p>
    </div>}
    {first&&<div className="category-choice" role="status">
      <span>בחרו קטגוריה לאיחוד עם <bdi>{first.name}</bdi></span>
      <button className="link-btn" onClick={reset}>ביטול</button>
    </div>}
    {status&&<p role="status">{status}</p>}
    {failed?<p role="alert">טעינת הקטגוריות נכשלה.</p>:loading?<p>טוען…</p>:!items.length?<p>אין קטגוריות להצגה.</p>:
    <ul ref={listRef} className="category-list">
      {items.map((item,index)=><li key={item.id} data-category={index} data-id={item.id}
        className={over===item.id||first?.id===item.id?'picked':''}
        style={{opacity:ghost?.item.id===item.id?0.35:1}}>
        {setup?<input type="checkbox" aria-label={item.name} checked disabled={busy} onChange={()=>void toggle(item,true)}/>:<span className="category-grip" aria-hidden="true"
          onPointerDown={e=>{
            if(!e.isPrimary||e.button!==0)return;
            e.preventDefault();reset();point.current={clientX:e.clientX,clientY:e.clientY};drag.current=item;e.currentTarget.setPointerCapture(e.pointerId);
            const {x,y,width}=e.currentTarget.parentElement!.getBoundingClientRect();
            lift({item,x,y,width,dx:e.clientX-x,dy:e.clientY-y});
          }}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId)||!drag.current)return;
            const {clientX:x,clientY:y}=e;
            lift(g=>g&&{...g,x:x-g.dx,y:y-g.dy});
            point.current={clientX:x,clientY:y};
            highlight(hit(e)?.id??'');
          }}
          onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)&&drag.current)pair(hit(e));}}
          onLostPointerCapture={()=>{if(drag.current)reset();}} onPointerCancel={reset}>⠿</span>}
        <strong dir="auto">{item.name}</strong>
        <div>
          {!first&&<button className="txc-icon" title="שינוי שם" aria-label={`שינוי שם: ${item.name}`} onClick={()=>{reset();open([item]);}}><PencilIcon/></button>}
          {!setup&&!first&&<button type="button" className="txc-icon" disabled={busy} aria-label={`מחיקה: ${item.name}`} onClick={()=>void toggle(item,true)}><TrashIcon/></button>}
          {!setup&&items.length>1&&<button className="txc-icon" title="איחוד" aria-label={`${first?.id===item.id?"ביטול":"איחוד"}: ${item.name}`} aria-pressed={first?.id===item.id}
            onClick={()=>{if(first)pair(item);else{report('');pick(item);}}}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={first?.id===item.id?'M6 6l12 12M18 6L6 18':'M5 21v-3c0-5 7-4 7-10V3m7 18v-3c0-5-7-4-7-10M7 8l5-5 5 5'}/></svg></button>}
        </div>
      </li>)}
    </ul>}
    {removed.length>0&&<details open={setup||undefined}>
      <summary>קטגוריות שהוסרו</summary>
      <div className="category-bubbles">{removed.map(item=><button className="chip-option" key={item.id} type="button" disabled={busy} onClick={()=>void toggle(item,false)}>+ {item.name}</button>)}</div>
    </details>}
    {ghost&&<ul aria-hidden="true" className="category-list category-ghost" style={{left:ghost.x,top:ghost.y,width:ghost.width}}>
      <li><span className="category-grip">⠿</span><strong>{ghost.item.name}</strong><div>שינוי שם  איחוד</div></li>
    </ul>}
    {!setup&&<button type="button" className="link-btn" disabled={busy} aria-expanded={!!history}
      onClick={()=>history?show(undefined):void historyAction()}>היסטוריית איחודים</button>}
    {history&&<div className="card stack">
      {!history.length&&<p>אין איחודים מתועדים במרחב הזה.</p>}
      {history.map(m=><div className="row-between" key={m.id}>
        <div>{m.items.map(x=>x.name).join(' + ')} ← {m.name}<br/><small>{tabs.find(t=>t[0]===m.kind)?.[1]} · {new Date(m.at).toLocaleDateString('he-IL')}</small></div>
        <button type="button" className="link-btn" disabled={busy} onClick={()=>void historyAction(m.id)}>פירוק איחוד</button>
      </div>)}
    </div>}
    {edit&&<Editor kind={kind} items={edit} all={all} close={()=>open(undefined)}
      save={async name=>{
        await applyCategoryChange(user.uid,isLocalAccount(user),space,{kind,items:edit,name});
        show(undefined);open(undefined);report(edit.length?'השינוי נשמר בכל התקופות.':'הקטגוריה נוספה בהצלחה.');
      }}/>}
  </div>;
}

function Editor({kind,items,all,close,save}:{kind:Kind;items:Item[];all:Item[];close:()=>void;save:(name:string)=>Promise<void>}){
  const dialog=useRef<HTMLDialogElement>(null);
  const creating=items.length===0;
  const merge=items.length===2;
  const [choice,choose]=useState(merge?0:-1);
  const [draft,set]=useState(items.length===1?items[0].name:'');
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const lock=useRef(false);
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const name=choice<0?draft.trim():items[choice].name;
  async function submit(){
    if(lock.current)return;
    if(creating&&all.some(x=>x.name.trim().toLowerCase()===name.toLowerCase()))return fail('כבר קיימת קטגוריה בשם הזה.');
    if(!validChange({kind,items,name},all))return fail(creating?'שם לא תקין.':'בדקו שהשם תקין ופנוי ושהקטגוריות עדיין קיימות.');
    lock.current=true;wait(true);fail('');
    try{await save(name);}
    catch(e){fail(e instanceof Error&&e.message==='budget-conflict'
      ?'לא ניתן לחבר תקציבים במטבעות שונים או בסכום גבוה מהמותר.'
      :'השינוי לא נשמר. בדקו את החיבור ורעננו את הרשימה.');}
    finally{lock.current=false;wait(false);}
  }
  return <dialog ref={dialog} className="setup-dialog category-editor" aria-labelledby="category-title"
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <form className="stack" onSubmit={e=>{e.preventDefault();void submit();}}>
      <h2 id="category-title">{creating?'קטגוריה חדשה':merge?'בחרו את שם הקטגוריה המאוחדת':'שינוי שם'}</h2>
      {merge&&<div className="choice-rows">{[...items,{id:'',name:'שם חדש'}].map((item,i)=>{
        const index=i===2?-1:i;
        return <label className="check-row" key={item.id}>
          <input type="radio" name="category" disabled={busy} checked={choice===index} onChange={()=>{choose(index);fail('');}}/>
          <bdi>{item.name}</bdi>
        </label>;
      })}</div>}
      {choice<0&&<label>שם הקטגוריה<input className="input" required disabled={busy}
        value={draft} maxLength={kind==='debt'?40:60} onChange={e=>{set(e.target.value);fail('');}}/></label>}
      {!creating&&<p>{merge?'כל הפעולות בשתי הקטגוריות יעברו לשם הנבחר. ניתן לפרק את האיחוד בהיסטוריית האיחודים.':'השם החדש יופיע בכל הפעולות הקודמות.'}</p>}
      {kind==='expense'&&merge&&<p>התקציבים של שתי הקטגוריות יחוברו בכל תקופה.</p>}
      {error&&<p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy||!name||(items.length===1&&name===items[0].name)}>{busy?'שומר…':creating?'הוספה':merge?'אישור האיחוד':'שמירה'}</button>
      <button type="button" className="link-btn" disabled={busy} onClick={close}>ביטול</button>
    </form>
  </dialog>;
}
