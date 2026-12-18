import {useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {ScreenHeader} from '../../components/ScreenHeader';
import {debtCategories} from '../../domain/debt';
import {inSpace} from '../../domain/spaces';
import {validChange,type Kind,type Item} from '../../domain/categoryManagement';
import {useCategories} from '../../hooks/useCategories';
import {useDebts} from '../../hooks/useDebts';
import {useHiddenDebtCategories} from '../../hooks/useHiddenDebtCategories';
import {applyCategoryChange} from '../../services/categoryManagement';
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
    <main className="content"><Manager key={user.uid+':'+space.key}/></main>
  </div>;
}

function Manager(){
  const {user}=useReadyAuth();
  const space=useSpace();
  const [kind,select]=useState<Kind>('expense');
  const [first,pick]=useState<Item>();
  const [edit,open]=useState<Item[]>();
  const [over,highlight]=useState('');
  const [status,report]=useState('');
  const drag=useRef<Item>();
  const cats=useCategories(user.uid);
  const debts=useDebts(user.uid);
  const prefs=useHiddenDebtCategories(user.uid,space.key);
  const items:Item[]=kind==='debt'
    ?debtCategories([...debts.debts.filter(d=>inSpace(d,space)),...prefs.added.map(category=>({category}))],prefs.hidden)
      .map(name=>({id:name,name}))
    :cats.categories.filter(c=>inSpace(c,space)&&c.type===kind);
  const loading=kind==='debt'?debts.loading||prefs.loading:cats.loading;
  const failed=kind==='debt'&&(debts.error||prefs.error);
  function reset(){drag.current=undefined;highlight('');pick(undefined);report('');}
  function pair(target?:Item){
    const source=drag.current??first;
    reset();
    if(target&&source&&target.id!==source.id)open([source,target]);
  }
  function hit(e:PointerEvent){
    const id=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-category]')?.dataset.category;
    return id===undefined?undefined:items[Number(id)];
  }
  return <div className="stack category-manager">
    <div className="segmented category-tabs">
      {tabs.map(([value,title])=><button type="button" key={value} aria-pressed={kind===value}
        onClick={()=>{reset();select(value);}}>{title}</button>)}
    </div>
    {!first&&<button type="button" className="btn btn-primary" disabled={loading||failed}
      onClick={()=>{reset();open([]);}}><span aria-hidden="true">＋</span> קטגוריה חדשה</button>}
    <div className="setup-tip">
      <p><strong>שינוי שם</strong> מעדכן את כל הפעולות בקטגוריה, גם משנים קודמות.</p>
      <p><strong>לאיחוד</strong> גררו את הידית של קטגוריה אל קטגוריה אחרת, או לחצו על ״איחוד״ בשתי השורות. בחרו שם ואשרו.</p>
    </div>
    {first&&<div className="category-choice" role="status">
      <span>בחרו קטגוריה לאיחוד עם <bdi>{first.name}</bdi></span>
      <button className="link-btn" onClick={reset}>ביטול</button>
    </div>}
    {status&&<p role="status">{status}</p>}
    {failed?<p role="alert">טעינת הקטגוריות נכשלה.</p>:loading?<p>טוען…</p>:!items.length?<p>אין קטגוריות להצגה.</p>:
    <ul className="card category-list">
      {items.map((item,index)=><li key={item.id} data-category={index}
        className={over===item.id||first?.id===item.id?'picked':''}
        onDragOver={e=>{if(drag.current){e.preventDefault();highlight(item.id);}}}
        onDrop={e=>{e.preventDefault();if(drag.current)pair(item);}}>
        <span className="category-grip" aria-hidden="true" draggable
          onDragStart={e=>{reset();drag.current=item;e.dataTransfer.setData('text/plain',item.name);e.dataTransfer.effectAllowed='move';}}
          onDragEnd={reset}
          onPointerDown={e=>{if(e.pointerType!=='mouse'){e.preventDefault();reset();drag.current=item;e.currentTarget.setPointerCapture(e.pointerId);}}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)&&drag.current)highlight(hit(e)?.id??'');}}
          onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)&&drag.current)pair(hit(e));}}
          onPointerCancel={e=>{if(e.pointerType!=='mouse')reset();}}>⠿</span>
        <strong dir="auto">{item.name}</strong>
        <div>
          {!first&&<button className="link-btn" onClick={()=>{reset();open([item]);}}>שינוי שם</button>}
          {items.length>1&&<button className="link-btn" aria-pressed={first?.id===item.id}
            onClick={()=>{if(first)pair(item);else{report('');pick(item);}}}>{first?.id===item.id?'ביטול':'איחוד'}</button>}
        </div>
      </li>)}
    </ul>}
    {edit&&<Editor kind={kind} items={edit} all={items} close={()=>open(undefined)}
      save={async name=>{
        await applyCategoryChange(user.uid,isLocalAccount(user),space,{kind,items:edit,name});
        open(undefined);report(edit.length?'השינוי נשמר בכל התקופות.':'הקטגוריה נוספה בהצלחה.');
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
      {!creating&&<p>{merge?'כל הפעולות בשתי הקטגוריות יעברו לשם הנבחר. אי אפשר לבטל את האיחוד.':'השם החדש יופיע בכל הפעולות הקודמות.'}</p>}
      {kind==='expense'&&merge&&<p>התקציבים של שתי הקטגוריות יחוברו בכל תקופה.</p>}
      {error&&<p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy||!name||(items.length===1&&name===items[0].name)}>{busy?'שומר…':creating?'הוספה':merge?'אישור האיחוד':'שמירה'}</button>
      <button type="button" className="link-btn" disabled={busy} onClick={close}>ביטול</button>
    </form>
  </dialog>;
}
