import { afterEach,describe,expect,it,vi } from 'vitest';
import { CaspionSession } from './caspionSession';
import type { BankMovement } from './bankReview';
const sample=(connectionId:string):BankMovement=>({
  connectionId,accountId:'fixture',movementId:'test',provider:'demo',date:'2026-12-14',
  signedAgorot:-100,currency:'ILS',kind:'purchase',description:'test',status:'booked',paymentMethod:'credit',
});
function options() {
  return {confirmed:true,repeat:true,sources:['leumi','max'] as const,active:()=>true,
    read:vi.fn(async(id:string)=>[sample(id)]),publish:vi.fn(),end:vi.fn()};
}
afterEach(()=>{vi.useRealTimers();});
describe('Caspion session',()=>{
  it('requires explicit permission and foreground before reading',()=>{
    const s=new CaspionSession(), o=options();
    expect(()=>s.start({...o,confirmed:false})).toThrow();
    expect(()=>s.start({...o,active:()=>false})).toThrow();
    expect(o.read).not.toHaveBeenCalled();
  });
  it('polls after completion, once per provider, then stops on background',async()=>{
    vi.useFakeTimers();
    const s=new CaspionSession(),o=options();
    s.start(o);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(o.publish).toHaveBeenCalledWith([sample('leumi'),sample('max')]);
    expect(o.read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(o.read).toHaveBeenCalledTimes(4);
    o.active=()=>false;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(o.read).toHaveBeenCalledTimes(4);
    expect(o.end).toHaveBeenCalledWith(false);
  });
  it('does not overlap and ignores a late response after revocation',async()=>{
    vi.useFakeTimers();
    const s=new CaspionSession(),o=options();
    let release!: (rows:BankMovement[])=>void;
    o.read.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
    s.start(o);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(o.read).toHaveBeenCalledTimes(1);
    s.stop();release([sample('leumi')]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(o.publish).not.toHaveBeenCalled();
    expect(o.read).toHaveBeenCalledTimes(1);
  });
  it('does not publish a partial or mismatched batch or restart after failure',async()=>{
    vi.useFakeTimers();
    const o=options();
    o.read.mockResolvedValue([sample('leumi')]);
    new CaspionSession().start(o);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(o.end).toHaveBeenCalledWith(true);
    expect(o.publish).not.toHaveBeenCalled();
    expect(o.read).toHaveBeenCalledTimes(2);
  });
});
