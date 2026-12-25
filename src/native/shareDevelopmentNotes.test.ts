import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  native: true,
  writeFile: vi.fn(),
  readdir: vi.fn(),
  rmdir: vi.fn(),
  share: vi.fn(),
  canShare: vi.fn(),
  suppressLock: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({Capacitor:{isNativePlatform:()=>mock.native}}));
vi.mock('@capacitor/filesystem', () => ({Directory:{Cache:'CACHE'}, Filesystem:{writeFile:mock.writeFile,readdir:mock.readdir,rmdir:mock.rmdir}}));
vi.mock('@capacitor/share', () => ({Share:{share:mock.share, canShare:mock.canShare}}));
vi.mock('../services/lockSuppress', () => ({suppressLock:mock.suppressLock}));
vi.mock('../i18n/translate', () => ({tr:(value:string)=>value}));
import {shareDevelopmentNotes} from './shareDevelopmentNotes';
const jpeg='data:image/jpeg;base64,YQ==';
beforeEach(() => {
  vi.clearAllMocks();
  mock.native=true;
  mock.canShare.mockResolvedValue({value:true});
  mock.readdir.mockResolvedValue({files:[]});
  mock.rmdir.mockResolvedValue(undefined);
  mock.writeFile.mockImplementation(async ({path}:{path:string})=>({uri:'file:///'+path}));
  mock.share.mockResolvedValue({});
});
it('provides separate native files and note text without relying on web share', async () => {
  await shareDevelopmentNotes('synthetic notes',[jpeg,jpeg]);
  const writes=mock.writeFile.mock.calls.map(([options])=>options);
  expect(writes).toHaveLength(2);
  expect(writes[0].path).toMatch(/^exports\/development-.*\/screen-1\.jpg$/);
  expect(writes[1].path).toMatch(/^exports\/development-.*\/screen-2\.jpg$/);
  expect(mock.share).toHaveBeenCalledExactlyOnceWith({
    text:'synthetic notes', files:writes.map(w=>'file:///'+w.path), dialogTitle:'שיתוף הערות לפיתוח',
  });
});
it('rejects unsupported input before writing or sharing', async () => {
  await expect(shareDevelopmentNotes('synthetic',['data:text/plain;base64,YQ=='])).rejects.toThrow('invalid-image');
  expect(mock.writeFile).not.toHaveBeenCalled();
  expect(mock.share).not.toHaveBeenCalled();
});

it('prunes only expired development share cache, leaving other exports untouched', async () => {
  const expired='development-12345678-1234-1234-1234-123456789abc';
  mock.readdir.mockResolvedValue({files:[
    {name:expired,type:'directory',mtime:Date.now()-7200000},
    {name:'old-backup.json',type:'file',mtime:Date.now()-7200000},
    {name:'development-87654321-1234-1234-1234-123456789abc',type:'directory',mtime:Date.now()},
  ]});
  await shareDevelopmentNotes('synthetic',[jpeg]);
  expect(mock.rmdir).toHaveBeenCalledExactlyOnceWith({path:'exports/'+expired,directory:'CACHE',recursive:true});
});
