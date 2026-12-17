import {expect,it,vi} from 'vitest';
const data=vi.hoisted(()=>({currentUser:{uid:'a'} as null|{uid:string}, change:(_:null|{uid:string})=>{void _;}}));
vi.mock('firebase/auth',()=>({
  onAuthStateChanged:(_:unknown,fn:typeof data.change)=>{data.change=fn;return ()=>undefined;},
}));
vi.mock('../firebase/config',()=>({auth:data}));
import {sessionPayload,mergeSessionKeys,setSessionKeys} from './sessionAi';
it('session keys cannot follow a user switch or survive sign out',()=>{
  setSessionKeys('a',{google:'synthetic'});
  expect(sessionPayload().sessionOwner).toBe('a');
  expect(mergeSessionKeys('a',{google:null,groq:'synthetic2'})).toEqual({groq:'synthetic2'});
  data.currentUser={uid:'b'};
  expect(sessionPayload()).toEqual({});
  expect(()=>mergeSessionKeys('a',{})).toThrow();
  expect(()=>setSessionKeys('a',{google:'stale'})).toThrow();
  data.change(data.currentUser);
  data.currentUser={uid:'a'};
  expect(sessionPayload()).toEqual({});
  setSessionKeys('a',{google:'synthetic'});
  data.change(null);
  expect(sessionPayload()).toEqual({});
});

it('keeps the selected Cloudflare account only with its matching session key',()=>{
  const id='a'.repeat(32);
  setSessionKeys('a',{cloudflare:'first'},id);
  setSessionKeys('a',mergeSessionKeys('a',{groq:'second'}));
  expect(sessionPayload().cloudflareAccountId).toBe(id);
  setSessionKeys('a',{cloudflare:'replacement'});
  expect(sessionPayload().cloudflareAccountId).toBeUndefined();
  setSessionKeys('a',{});
});
