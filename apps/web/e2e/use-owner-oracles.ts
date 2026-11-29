import type {Page,JSHandle} from '@playwright/test';
export interface SelectionRow {phase:'pre'|'post';slot:3|1;trusted:boolean;sameGame:boolean;sameWaterSource:boolean;ownerNull:boolean;originalOwner:boolean;partialOriginal:boolean;heldSame:boolean}
export interface SelectionEvidence {rows:SelectionRow[];away:{selected:number;ownerNull:boolean;nonDrinkSource:boolean;sameGame:boolean;sameWaterSource:boolean};returned:{selected:number;ownerNull:boolean;distinctNewOwner:boolean;sameGame:boolean;sameWaterSource:boolean}}
export function assertSelectionEvidence(q:SelectionEvidence):void {
 const keys=['pre:3','post:3','pre:1','post:1'];
 if(q.rows.length!==4||q.rows.some((r,i)=>r.phase+':'+r.slot!==keys[i]||!r.trusted||!r.sameGame||!r.sameWaterSource||!r.heldSame)||!q.rows[0].partialOriginal||!q.rows[0].originalOwner||!q.rows[1].ownerNull||!q.rows[2].ownerNull||!q.rows[3].ownerNull)throw Error('Exact real selection cancellation boundary missing');
 if(q.away.selected!==3||!q.away.ownerNull||!q.away.nonDrinkSource||!q.away.sameGame||!q.away.sameWaterSource)throw Error('Selection away must expose NULL owner and original non-drink slot');
 if(q.returned.selected!==1||!q.returned.sameGame||!q.returned.sameWaterSource||!(q.returned.ownerNull||q.returned.distinctNewOwner))throw Error('Returning selection must not continue the cancelled owner');
}
export async function releaseOracle(close:()=>Promise<unknown>,dispose:()=>Promise<unknown>,primary:unknown):Promise<void>{const errors:string[]=[];for(const action of[close,dispose])try{await action();}catch(e){errors.push(String(e));}if(errors.length){if(primary===null)throw Error('Own oracle cleanup: '+errors.join('; '));console.error('Secondary own oracle cleanup',...errors);}}
interface SelectionSession {away():SelectionEvidence['away'];returned():SelectionEvidence['returned'];finish():SelectionRow[];close():void}
/** Readonly own closure only; real input remains in the original route. */
export async function withSelectionOracle(page:Page,mobile:boolean,action:(read:{away():Promise<void>;returned():Promise<void>})=>Promise<void>):Promise<SelectionEvidence>{
 const handle=await page.evaluateHandle(({mobile})=>{
  const g=window.__craft.game;if(!g)throw Error('No original Game');const inventory=g.inventory,slots=inventory.slots,water=slots[1],other=slots[3];if(!water||!other||water.id===other.id)throw Error('Original water/non-drink fixture required');
  type Owner={source:unknown;slot:number;elapsed:number};type Touch={look:{breaking:boolean}|null};const read=()=>g as unknown as{drinkOwner:Owner|null;touch:Touch|null};
  let original:Owner|null=null,held:unknown=null,closed=false;const rows:SelectionRow[]=[],listeners:Array<{target:EventTarget;type:string;fn:EventListener;capture:boolean}>=[];
  const same=()=>window.__craft.game===g&&g.inventory===inventory&&inventory.slots===slots;
  const waterSame=()=>slots[1]===water&&water.id===window.__craft.stackId('water_bottle')&&water.count===1;
  const observe=(phase:'pre'|'post',slot:3|1,event:Event)=>{if(closed)return;const owner=read().drinkOwner;if(phase==='pre'&&slot===3){original=owner;held=read().touch?.look??null;}
   rows.push({phase,slot,trusted:event.isTrusted,sameGame:same(),sameWaterSource:waterSame(),ownerNull:owner===null,originalOwner:owner!==null&&owner===original,partialOriginal:original!==null&&original.source===water&&original.slot===1&&original.elapsed>0,heldSame:!mobile||(held!==null&&read().touch?.look===held&&(held as{breaking:boolean}).breaking===true)});if(rows.length>4)throw Error('Unexpected extra selection event');};
  const targets=([3,1]as const).map(slot=>({slot,target:mobile?document.querySelector(`.hotbar [data-slot="${slot}"]`):window}));if(targets.some(q=>!q.target))throw Error('Missing original selection target');
  for(const {slot,target}of targets){if(!target)throw Error('Missing original selection target');for(const phase of['pre','post']as const){const fn:EventListener=e=>{if(!mobile&&((e as KeyboardEvent).code!==(slot===3?'Digit4':'Digit2')||(e as KeyboardEvent).repeat))return;observe(phase,slot,e);};target.addEventListener(mobile?'pointerdown':'keydown',fn,{capture:phase==='pre',passive:true});listeners.push({target,type:mobile?'pointerdown':'keydown',fn,capture:phase==='pre'});}}
  const close=()=>{if(closed)return;closed=true;for(const l of listeners)l.target.removeEventListener(l.type,l.fn,l.capture);};
  return{away:()=>({selected:inventory.selected,ownerNull:read().drinkOwner===null,nonDrinkSource:slots[3]===other&&other.id!==water.id,sameGame:same(),sameWaterSource:waterSame()}),returned:()=>({selected:inventory.selected,ownerNull:read().drinkOwner===null,distinctNewOwner:read().drinkOwner!==null&&read().drinkOwner!==original&&read().drinkOwner!.source===water&&read().drinkOwner!.slot===1&&Number.isFinite(read().drinkOwner!.elapsed)&&read().drinkOwner!.elapsed>=0,sameGame:same(),sameWaterSource:waterSame()}),finish:()=>{close();return rows;},close};
 },{mobile})as JSHandle<SelectionSession>;
 let primary:unknown=null;const captured:{away?:SelectionEvidence['away'];returned?:SelectionEvidence['returned']}={};
 try{await action({away:async()=>{const away=await handle.evaluate(s=>s.away());captured.away=away;if(away.selected!==3||!away.ownerNull||!away.nonDrinkSource||!away.sameGame||!away.sameWaterSource)throw Error('Original away-selection cancellation failed');},returned:async()=>{captured.returned=await handle.evaluate(s=>s.returned());}});const rows=await handle.evaluate(s=>s.finish());if(!captured.away||!captured.returned)throw Error('Missing original selection reads');const evidence={rows,away:captured.away,returned:captured.returned};assertSelectionEvidence(evidence);return evidence;}
 catch(e){primary=e;throw e;}finally{await releaseOracle(()=>handle.evaluate(s=>s.close()),()=>handle.dispose(),primary);}
}
export interface CureEvidence {remaining:number;beforeClock:number;afterClock:number;afterDelta:number;sameOwners:boolean;sourceStableBefore:boolean;expectedBottle:boolean;poisonAbsent:boolean;absentBeforeBottle:boolean}
export function assertCureEvidence(q:CureEvidence):void{
 if(![q.remaining,q.beforeClock,q.afterClock,q.afterDelta].every(Number.isFinite)||q.remaining<=0||q.afterClock<q.beforeClock||q.afterDelta<0||!q.sameOwners||!q.sourceStableBefore||!q.expectedBottle||!q.poisonAbsent||q.absentBeforeBottle)throw Error('Unknown cure owner/clock/transition');
 if(!(q.remaining-(q.afterClock-q.beforeClock)-q.afterDelta>1e-10))throw Error('Cure before natural expiry not proved by source clock');
}
interface CureSession {finish():CureEvidence;close():void}
/** O(1) retained witness. No source clock, status, inventory or native input is changed. */
export async function withCureOracle(page:Page,action:()=>Promise<void>):Promise<CureEvidence>{
 const handle=await page.evaluateHandle(()=>{
  const g=window.__craft.game;if(!g)throw Error('No original Game');const inventory=g.inventory,slots=inventory.slots,source=slots[0],antidote=window.__craft.stackId('antidote'),bottle=window.__craft.stackId('glass_bottle');if(!source||source.id!==antidote||source.count!==1)throw Error('Original singleton Antidote required');
  type PrivateRead={statusOwner:unknown;clock:number};const read=()=>({statusOwner:(g as unknown as PrivateRead).statusOwner,clock:(g as unknown as PrivateRead).clock,lastFrameDeltaSeconds:g.lastFrameDeltaSeconds}),brand=read().statusOwner;if(!brand||typeof brand!=='object')throw Error('Missing original status-owner brand');let raf=0,closed=false,error:string|null=null,last:{remaining:number;clock:number}|null=null,witness:CureEvidence|null=null,absentBeforeBottle=false;
  const same=()=>window.__craft.game===g&&g.inventory===inventory&&inventory.slots===slots&&read().statusOwner===brand;
  const sample=()=>{if(closed||witness||error)return;try{if(!same())throw Error('Original cure owners replaced');const clock=read().clock,dt=read().lastFrameDeltaSeconds;if(typeof clock!=='number'||typeof dt!=='number'||!Number.isFinite(clock)||!Number.isFinite(dt)||dt<0||last&&clock<last.clock)throw Error('Unknown source clock');const current=slots[0],poison=g.playerStatus.poison;if(inventory.selected!==0||source.id!==antidote||source.count!==1)throw Error('Original Antidote source changed before transition');
    if(current!==source){witness={remaining:last?.remaining??NaN,beforeClock:last?.clock??NaN,afterClock:clock,afterDelta:dt,sameOwners:same(),sourceStableBefore:true,expectedBottle:current?.id===bottle&&current.count===1,poisonAbsent:poison===undefined,absentBeforeBottle};return;}
    if(source.id!==antidote||source.count!==1||inventory.selected!==0)throw Error('Original Antidote source changed before consumption');if(poison){if(!Number.isFinite(poison.remaining)||poison.remaining<=0)throw Error('Unknown positive Poison');last={remaining:poison.remaining,clock};}else absentBeforeBottle=true;
   }catch(e){error=String(e);}};
  const frame=()=>{raf=0;sample();if(!closed&&!witness&&!error)raf=requestAnimationFrame(frame);};const close=()=>{if(closed)return;closed=true;if(raf){cancelAnimationFrame(raf);raf=0;}};
  sample();if(!last||error){close();throw Error(error??'No live positive Poison before original Antidote use');}raf=requestAnimationFrame(frame);
  return{finish:()=>{sample();close();if(error)throw Error(error);if(!witness)throw Error('Missing actual Antidote-to-bottle witness');return witness;},close};
 })as JSHandle<CureSession>;
 let primary:unknown=null;try{await action();const evidence=await handle.evaluate(s=>s.finish());assertCureEvidence(evidence);return evidence;}catch(e){primary=e;throw e;}finally{await releaseOracle(()=>handle.evaluate(s=>s.close()),()=>handle.dispose(),primary);}
}
