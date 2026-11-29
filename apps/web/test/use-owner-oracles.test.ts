import {describe,it,expect,vi} from 'vitest';
import {assertSelectionEvidence,assertCureEvidence,releaseOracle,type SelectionEvidence,type CureEvidence} from '../e2e/use-owner-oracles';
const selection=():SelectionEvidence=>({rows:([{phase:'pre',slot:3},{phase:'post',slot:3},{phase:'pre',slot:1},{phase:'post',slot:1}]as const).map((r,i)=>({...r,trusted:true,sameGame:true,sameWaterSource:true,ownerNull:i!==0,originalOwner:i===0,partialOriginal:true,heldSame:true})),away:{selected:3,ownerNull:true,nonDrinkSource:true,sameGame:true,sameWaterSource:true},returned:{selected:1,ownerNull:false,distinctNewOwner:true,sameGame:true,sameWaterSource:true}});
const cure=():CureEvidence=>({remaining:2.3000999999999947,beforeClock:8.899500000000018,afterClock:8.916300000000017,afterDelta:.016799999999999274,sameOwners:true,sourceStableBefore:true,expectedBottle:true,poisonAbsent:true,absentBeforeBottle:false});
describe('selection cancellation meaning rather than later restarted elapsed',()=>{
 it('accepts exact NULL boundary followed by a distinct new owner, or NULL after return',()=>{const q=selection();expect(()=>assertSelectionEvidence(q)).not.toThrow();q.returned.ownerNull=true;q.returned.distinctNewOwner=false;expect(()=>assertSelectionEvidence(q)).not.toThrow();});
 for(const [label,mutate]of[
  ['old owner continues',(q:SelectionEvidence)=>{q.rows[1].ownerNull=false;}],
  ['original owner reused after return',(q:SelectionEvidence)=>{q.returned.distinctNewOwner=false;}],
  ['untrusted selection',(q:SelectionEvidence)=>{q.rows[1].trusted=false;}],
  ['missing boundary',(q:SelectionEvidence)=>{q.rows.pop();}],
  ['reordered boundary',(q:SelectionEvidence)=>{q.rows.reverse();}],
  ['wrong original water source',(q:SelectionEvidence)=>{q.rows[2].sameWaterSource=false;}],
  ['replaced Game',(q:SelectionEvidence)=>{q.away.sameGame=false;}],
  ['not actually selected non-drink away',(q:SelectionEvidence)=>{q.away.selected=1;}],
  ['held input changed',(q:SelectionEvidence)=>{q.rows[3].heldSame=false;}],
 ]as const)it('rejects '+label,()=>{const q=selection();mutate(q);expect(()=>assertSelectionEvidence(q)).toThrow();});
});
describe('cure witnessed before source-clock natural expiry',()=>{
 it('accepts actual positive conservative bound independently of wall time/status-object pointer',()=>{expect(()=>assertCureEvidence(cure())).not.toThrow();});
 for(const [label,mutate]of[
  ['natural expiry',(q:CureEvidence)=>{q.afterClock=q.beforeClock+q.remaining;}],
  ['exact source deletion epsilon',(q:CureEvidence)=>{q.remaining=1e-10;q.afterClock=q.beforeClock;q.afterDelta=0;}],
  ['positive but below source deletion epsilon',(q:CureEvidence)=>{q.remaining=5e-11;q.afterClock=q.beforeClock;q.afterDelta=0;}],
  ['same last dt but large unseen cumulative gap',(q:CureEvidence)=>{q.afterClock=q.beforeClock+10;}],
  ['nonfinite clock',(q:CureEvidence)=>{q.afterClock=NaN;}],
  ['backwards clock',(q:CureEvidence)=>{q.afterClock=q.beforeClock-1;}],
  ['negative dt',(q:CureEvidence)=>{q.afterDelta=-1;}],
  ['replaced owner brand',(q:CureEvidence)=>{q.sameOwners=false;}],
  ['Antidote source changed early',(q:CureEvidence)=>{q.sourceStableBefore=false;}],
  ['wrong output',(q:CureEvidence)=>{q.expectedBottle=false;}],
  ['already expired before bottle',(q:CureEvidence)=>{q.absentBeforeBottle=true;}],
 ]as const)it('rejects '+label,()=>{const q=cure();mutate(q);expect(()=>assertCureEvidence(q)).toThrow();});
});
describe('held own cleanup, no global replacement cleanup',()=>{
 it('reentrant replacement never changes exact held close/dispose targets',async()=>{const calls:string[]=[];let current='A';const held={close:async()=>{calls.push('A.close');current='B';},dispose:async()=>{calls.push('A.dispose');}};await releaseOracle(()=>held.close(),()=>held.dispose(),null);expect(current).toBe('B');expect(calls).toEqual(['A.close','A.dispose']);});
 it('attempts dispose and retains both cleanup errors',async()=>{const calls:string[]=[];await expect(releaseOracle(async()=>{calls.push('close');throw Error('close failed');},async()=>{calls.push('dispose');throw Error('dispose failed');},null)).rejects.toThrow('close failed; Error: dispose failed');expect(calls).toEqual(['close','dispose']);});
 it('does not overwrite an original action failure with cleanup failures',async()=>{const log=vi.spyOn(console,'error').mockImplementation(()=>{});try{const primary=Error('original native action');await expect(releaseOracle(async()=>{throw Error('own close');},async()=>{throw Error('own dispose');},primary)).resolves.toBeUndefined();expect(log).toHaveBeenCalledWith('Secondary own oracle cleanup','Error: own close','Error: own dispose');}finally{log.mockRestore();}});
});

import {withCureOracle} from '../e2e/use-owner-oracles';
it('installs the actual cure reader using source public lastFrameDeltaSeconds getter only',async()=>{
 const source={id:846,count:1},inventory={slots:[source]as Array<{id:number;count:number}|null>,selected:0},brand={},status={poison:{remaining:2.3000999999999947,elapsed:.1999}};
 let getterReads=0,disposed=0,cancelled=0;const scheduled:Array<()=>void>=[];
 const game={inventory,statusOwner:brand,clock:8.899500000000018,playerStatus:status as {poison?:{remaining:number;elapsed:number}},get lastFrameDeltaSeconds():number|null{getterReads++;return .016799999999999274;}};
 expect(Object.hasOwn(game,'lastFrameDelta')).toBe(false);expect(Object.getOwnPropertyDescriptor(game,'lastFrameDeltaSeconds')?.set).toBeUndefined();
 vi.stubGlobal('window',{__craft:{game,stackId:(name:string)=>{if(name==='antidote')return 846;if(name==='glass_bottle')return 830;throw Error('Unknown model item key');}}});
 vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{scheduled.push(fn);return scheduled.length;});vi.stubGlobal('cancelAnimationFrame',()=>{cancelled++;});
 const page={evaluateHandle:async(fn:()=>{finish():CureEvidence;close():void})=>{const session=fn();return{evaluate:async<T>(reader:(value:typeof session)=>T)=>reader(session),dispose:async()=>{disposed++;}};}}as unknown as Parameters<typeof withCureOracle>[0];
 try{
  let originalActionCalls=0;const evidence=await withCureOracle(page,async()=>{originalActionCalls++;expect(inventory.slots[0]).toBe(source);expect(game.clock).toBe(8.899500000000018);expect(game.playerStatus).toBe(status);expect(game.statusOwner).toBe(brand);inventory.slots[0]={id:830,count:1};game.clock=8.916300000000017;game.playerStatus={};});
  expect(originalActionCalls).toBe(1);expect(getterReads).toBeGreaterThanOrEqual(2);expect(evidence.expectedBottle).toBe(true);expect(evidence.sameOwners).toBe(true);expect(evidence.afterDelta).toBe(.016799999999999274);expect(disposed).toBe(1);expect(cancelled).toBe(1);expect(source).toEqual({id:846,count:1});expect(game.statusOwner).toBe(brand);
 }finally{vi.unstubAllGlobals();}
});
