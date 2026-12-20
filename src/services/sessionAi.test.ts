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

it('keeps a validated account choice only for its matching temporary key and owner',()=>{
  const id='a'.repeat(32);
  const keys={cloudflare:'synthetic-first'};
  setSessionKeys('a',keys,id);
  keys.cloudflare='unrelated-value';
  expect(sessionPayload()).toMatchObject({sessionKeys:{cloudflare:'synthetic-first'},cloudflareAccountId:id});
  setSessionKeys('a',mergeSessionKeys('a',{groq:'synthetic-groq'}));
  expect(sessionPayload().cloudflareAccountId).toBe(id);
  setSessionKeys('a',mergeSessionKeys('a',{cloudflare:'replacement'}));
  expect(sessionPayload()).not.toHaveProperty('cloudflareAccountId');
  setSessionKeys('a',mergeSessionKeys('a',{cloudflare:'replacement'}),id);
  setSessionKeys('a',mergeSessionKeys('a',{cloudflare:null}));
  expect(sessionPayload()).not.toHaveProperty('cloudflareAccountId');
  data.currentUser={uid:'b'};
  expect(sessionPayload()).toEqual({});
  data.change(data.currentUser);
  data.currentUser={uid:'a'};
  expect(sessionPayload()).toEqual({});
});
