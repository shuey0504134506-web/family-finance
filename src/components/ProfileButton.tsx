import {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {privateStorage} from '../services/devicePrivacy';
import {useReadyAuth} from '../features/auth/AuthContext';

export function ProfileButton({edit=false}:{edit?:boolean}){
  const {user,profile}=useReadyAuth();
  const navigate=useNavigate();
  const key='profile-image-'+user.uid;
  const [photo,set]=useState(()=>{try{return privateStorage.getItem(key)||'';}catch{return '';}});
  const [error,fail]=useState('');
  async function update(file?:File){
    try{
      if(!file){privateStorage.removeItem(key);set('');return;}
      if(file.size>8000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error();
      const image=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=160;
      const size=Math.min(image.width,image.height);
      canvas.getContext('2d')!.drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,160,160);
      image.close();
      const url=canvas.toDataURL('image/jpeg',0.85);
      privateStorage.setItem(key,url);set(url);fail('');
    }catch{fail('בחרו תמונת JPG, PNG או WebP עד 8 MB.');}
  }
  const avatar=photo.startsWith('data:image/jpeg;base64,')?<img style={{borderRadius:'50%'}} src={photo} width={edit?72:32} height={edit?72:32} alt=""/>:profile.firstName?.trim().slice(0,1)||'●';
  return edit?<div className="stack">
    <div className="row-between"><strong>{avatar}</strong><label className="link-btn">שינוי תמונה במכשיר זה<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{if(e.target.files?.[0])void update(e.target.files[0]);}}/></label>
      {photo&&<button className="link-btn" onClick={()=>void update()}>הסרה</button>}</div>
    {error&&<p role="alert">{error}</p>}
  </div>:<button type="button" className="icon-btn" style={{borderRadius:'50%',background:'#e0ecfc',color:'#214974',fontWeight:700}} aria-label="פרטי חשבון" onClick={()=>navigate('/settings?s=account')}>{avatar}</button>;
}
