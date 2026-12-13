import { describe,expect,it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCaspionFile } from './caspionFile';
describe('Caspion local file grant reader',()=>{
  it('reads JSON only, refuses symlinks and oversized files',async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'caspion-test-'));
    try{
      const f=path.join(dir,'export.json');
      await fs.writeFile(f,'[]');
      expect(await readCaspionFile(f)).toBe('[]');
      await fs.symlink(f,path.join(dir,'link.json'));
      await expect(readCaspionFile(path.join(dir,'link.json'))).rejects.toThrow();
      await fs.writeFile(path.join(dir,'export.txt'),'[]');
      await expect(readCaspionFile(path.join(dir,'export.txt'))).rejects.toThrow();
      await fs.truncate(f,6*1024*1024);
      await expect(readCaspionFile(f)).rejects.toThrow();
    }finally{await fs.rm(dir,{recursive:true,force:true});}
  });
});
