import { promises as fs } from 'node:fs';
import path from 'node:path';
const MAX=5*1024*1024;

/** Only called with a path granted by the native picker, never a renderer-provided path. */
export async function readCaspionFile(file:string):Promise<string>{
  if(path.extname(file).toLowerCase()!=='.json') throw new Error('invalid-export');
  const initial=await fs.lstat(file);
  if(!initial.isFile()||initial.isSymbolicLink()||initial.size>MAX) throw new Error('invalid-export');
  const handle=await fs.open(file,'r');
  try{
    const before=await handle.stat();
    if(!before.isFile()||before.size>MAX||before.ino!==initial.ino||before.dev!==initial.dev) throw new Error('invalid-export');
    const bytes=Buffer.alloc(before.size+1);
    const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
    const after=await handle.stat();
    if(bytesRead!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs) throw new Error('export-changing');
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,bytesRead));
  }finally{await handle.close();}
}
