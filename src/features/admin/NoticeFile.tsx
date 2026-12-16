import {useState} from 'react';
import {httpsCallable,getFunctions} from 'firebase/functions';
import {app,auth} from '../../firebase/config';
import {suppressLock} from '../../services/lockSuppress';
import {saveToDownloads} from '../../native/fileSaver';
import {saveBrowserBlob} from '../../native/saveFile';

export type FileInfo={id:string;name:string};
type Payload={name:string;mime:string;data:string};
export function filePayload(file?:File):Promise<Payload|null>{
  if(!file)return Promise.resolve(null);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=reader.onabort=()=>reject(Error('file'));
    reader.onload=()=>resolve({name:file.name,mime:file.type,data:String(reader.result).split(',')[1]!});
    reader.readAsDataURL(file);
  });
}
export function FilePicker({file,choose,busy}:{file?:File;choose:(file?:File)=>void;busy:boolean}){
  const [error,set]=useState(false);
  return <div className="notice-file">
    <label>צירוף קובץ · PDF, JPG או PNG עד 700 ק״ב
    <input type="file" disabled={busy} accept="application/pdf,image/png,image/jpeg" onClick={()=>suppressLock()} onChange={e=>{
      const input=e.target.files?.[0];e.target.value='';
      if(!input)return;
      const invalid=input.size>700*1024||!input.size||!['application/pdf','image/png','image/jpeg'].includes(input.type);
      set(invalid);choose(invalid?undefined:input);
    }}/></label>
    {file&&<button type="button" className="link-btn" disabled={busy} onClick={()=>choose()}>{file.name} · הסרה</button>}
    {error&&<p role="alert">בדקו את סוג הקובץ ואת הגודל שלו.</p>}
  </div>;
}
export function NoticeDownload({file}:{file:FileInfo}){
  const [busy,wait]=useState(false);
  const [message,notify]=useState('');
  async function save(){
    const uid=auth.currentUser?.uid;
    if(!uid||busy)return;
    wait(true);notify('');
    try{
      const {data}=await httpsCallable<unknown,Payload>(getFunctions(app,'europe-west1'),'downloadNoticeFile')({id:file.id});
      if(auth.currentUser?.uid!==uid)return;
      if(!await saveToDownloads(data.name,data.data,data.mime,true)){
        const bytes=Uint8Array.from(atob(data.data),c=>c.charCodeAt(0));
        if(await saveBrowserBlob(new Blob([bytes],{type:data.mime}),data.name)==='cancelled')return;
      }
      notify('הקובץ הועבר להורדה.');
    }catch{notify('לא ניתן להוריד את הקובץ. בדקו את החיבור ונסו שוב.');}
    finally{wait(false);}
  }
  return <div className="notice-file"><button type="button" className="link-btn" disabled={busy} onClick={()=>void save()}>הורדת קובץ · <bdi>{file.name}</bdi></button>{message&&<p role="status">{message}</p>}</div>;
}
