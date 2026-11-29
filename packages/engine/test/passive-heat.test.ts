import {expect,it,vi} from 'vitest';
import {AIR,World,Inventory,WorldDrops,blockId,stackId,placeBlock,breakBlock,createAgent,giveAgent,runAgentCommand,parseSave,serializeSave,type SaveData} from '../src/index';
import {PassiveHeatSystem,planPassiveHeat,PASSIVE_HEAT_DISCOVERY_BUDGET} from '../src/simulation/passive-heat';
const HEAT=blockId('placed_heat_block'),ICE=blockId('ice'),WATER=blockId('water');
function bed(){const w=new World(7,3);w.getChunk(0,0);for(let x=5;x<=11;x++)for(let z=5;z<=11;z++)for(let y=77;y<=83;y++)w.setBlock(x,y,z,AIR);return w;}
function advance(s:PassiveHeatSystem,seconds=2){for(let i=0;i<seconds*20;i++)s.update(.05);}
function known(){const w=bed(),s=new PassiveHeatSystem(w);w.setBlock(8,80,8,HEAT);w.setBlock(9,80,8,ICE);return{w,s};}
it('keeps existing immediate placement melting and then melts a new target without a second item debit',()=>{
 const w=bed(),s=new PassiveHeatSystem(w),bag=new Inventory();bag.setSlot(0,{id:stackId('heat_block'),count:2});w.setBlock(9,80,8,ICE);
 expect(placeBlock(w,bag,'survival',8,80,8,{x:5,y:80,z:5})).toBe(true);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);expect(bag.slots[0]?.count).toBe(1);
 w.setBlock(9,80,8,ICE);const before=bag.toJSON();advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);expect(bag.toJSON()).toEqual(before);s.dispose();
});
it('actual shared Agent placement retains remaining metadata/cargo through later passive melting',()=>{
 const w=bed(),s=new PassiveHeatSystem(w),agent=createAgent(8,80,9);giveAgent(agent,{id:stackId('heat_block'),count:2});giveAgent(agent,{id:stackId('written_book'),count:1,book:{pages:['Keep Agent'],title:'Heat',author:'Fixture'}});
 expect(runAgentCommand(w,agent,{op:'place',dir:'forward'}).ok).toBe(true);expect(agent.slots[0]?.count).toBe(1);w.setBlock(9,80,8,ICE);const before=structuredClone(agent);advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);expect(agent).toEqual(before);s.dispose();
});
it('melts supported snow forms but leaves out-of-radius and unrelated blocks unchanged',()=>{
 const{w,s}=known();w.setBlock(8,81,8,blockId('snow'));w.setBlock(8,79,8,blockId('snowy_grass'));w.setBlock(12,80,8,ICE);w.setBlock(8,80,9,blockId('stone'));advance(s);
 expect(w.getLoadedBlock(8,81,8)).toBe(AIR);expect(w.getLoadedBlock(8,79,8)).toBe(blockId('grass'));expect(w.getLoadedBlock(12,80,8)).toBe(ICE);expect(w.getLoadedBlock(8,80,9)).toBe(blockId('stone'));s.dispose();
});
it('preserves original limit while committing one coherent batch before any observer',()=>{
 const w=bed();w.setBlock(8,80,8,HEAT);for(let x=5;x<=11;x++)for(let z=5;z<=11;z++)for(let y=77;y<=83;y++)if((x-8)**2+(y-80)**2+(z-8)**2<=9&&(x!==8||y!==80||z!==8))w.setBlock(x,y,z,blockId('snow'));
 const plan=planPassiveHeat(w,8,80,8)!;expect(plan.edits).toHaveLength(64);let observed=0;const off=w.onBlockChanged(()=>{observed++;for(const[x,y,z,id]of plan.edits)expect(w.getLoadedBlock(x,y,z)).toBe(id);});expect(plan.commit()).toBe(64);expect(observed).toBe(64);expect(plan.commit()).toBe(0);off();
});
it.each(['source','target'])('conservatively respects %s Deny, then nearest Allow without generating terrain',kind=>{
 const{w,s}=known(),x=kind==='source'?8:9;w.setBlock(x,78,8,blockId('deny'));const generate=vi.spyOn(w,'getChunk');advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);expect(generate).not.toHaveBeenCalled();generate.mockRestore();w.setBlock(x,79,8,blockId('allow'));advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);s.dispose();
});
it.each(['heat','ice','permission','reload'])('one-shot plan refuses stale %s identity and never rebases target',kind=>{
 const w=bed();w.setBlock(8,80,8,HEAT);w.setBlock(9,80,8,ICE);const plan=planPassiveHeat(w,8,80,8)!;
 if(kind==='heat'){w.setBlock(8,80,8,AIR);w.setBlock(8,80,8,HEAT);}else if(kind==='ice'){w.setBlock(9,80,8,AIR);w.setBlock(9,80,8,ICE);}else if(kind==='permission'){const old=w.getLoadedBlock(9,78,8)!;w.setBlock(9,78,8,blockId('deny'));w.setBlock(9,78,8,old);}else{w.unloadChunk(0,0);w.getChunk(0,0);}
 expect(plan.commit()).toBe(0);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);expect(w.blockSourceLeaseBusy).toBe(false);
});
it('World source reservation prevents scheduling and commit, then releases for real progress',()=>{
 const{w,s}=known(),plan=planPassiveHeat(w,8,80,8)!;w.setBlock(7,80,8,blockId('stone'));const lease=w.reserveBlockBatch([[7,80,8,AIR]])!;expect(lease).toBeTruthy();advance(s,10);expect(planPassiveHeat(w,8,80,8)).toBeNull();expect(plan.commit()).toBe(0);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);lease.release();advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);s.dispose();
});
it('lifecycle refusal/throw and disposal during the guard cannot publish a plan',()=>{
 for(const mode of ['false','throw','dispose']as const){const w=bed();w.setBlock(8,80,8,HEAT);w.setBlock(9,80,8,ICE);const plan=planPassiveHeat(w,8,80,8)!;let active=true;const system=new PassiveHeatSystem(w,()=>active);expect(plan.commit(()=>{if(mode==='throw')throw Error('retired');if(mode==='dispose'){system.dispose();active=false;}return false;})).toBe(0);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);system.dispose();}
});
it('invalid/zero frame intervals and inactive-world time do not schedule or bank future work',()=>{
 const w=bed();let active=false;const s=new PassiveHeatSystem(w,()=>active);w.setBlock(8,80,8,HEAT);w.setBlock(9,80,8,ICE);advance(s,20);active=true;for(const dt of [0,-.1,NaN,Infinity,.2])s.update(dt);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);advance(s,.5);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);s.dispose();
});
it('bounded discovery finds a cold loaded Heat without generating its unknown neighbor',()=>{
 const w=new World(7,3);w.importEdits([[15,80,8,HEAT],[16,80,8,ICE]]);expect(w.loadedChunkCount()).toBe(2);expect(w.getLoadedBlock(16,80,8)).toBe(ICE);w.unloadChunk(0,0);w.unloadChunk(1,0);expect(w.loadedChunkCount()).toBe(0);const s=new PassiveHeatSystem(w);w.getChunk(0,0);const count=w.loadedChunkCount(),generate=vi.spyOn(w,'getChunk');advance(s,20);expect(w.loadedChunkCount()).toBe(count);expect(generate).not.toHaveBeenCalled();expect(w.getLoadedBlock(16,80,8)).toBeUndefined();generate.mockRestore();w.getChunk(1,0);advance(s);expect(w.getLoadedBlock(16,80,8)).toBe(WATER);s.dispose();
});
it('empty discovery does at most one fixed cell budget per pass and does not traverse all loaded chunks',()=>{
 const w=bed(),s=new PassiveHeatSystem(w),reads=vi.spyOn(w,'getLoadedBlock');advance(s,1.1);expect(reads.mock.calls.length).toBeLessThanOrEqual(PASSIVE_HEAT_DISCOVERY_BUDGET);expect(reads.mock.calls.length).toBeGreaterThan(0);s.dispose();
});
it('source removal via real mining stops later heat and causes only its ordinary drop/tool wear',()=>{
 const{w,s}=known(),bag=new Inventory();bag.setSlot(0,{id:stackId('iron_pickaxe'),count:1,damage:37});advance(s);expect(breakBlock(w,bag,'survival',8,80,8)).toBe(true);expect(bag.slots[0]?.damage).toBe(38);expect(bag.slots.some(stack=>stack?.id===stackId('heat_block')&&stack.count===1)).toBe(true);w.setBlock(9,80,8,ICE);const before=bag.toJSON();advance(s,10);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);expect(bag.toJSON()).toEqual(before);s.dispose();
});
it('cold save reconstructs from existing edits only; unrelated cargo/drop metadata survives',()=>{
 const{w,s}=known(),bag=new Inventory(),agent=createAgent(6,80,6),drops=new WorldDrops(w);bag.setSlot(0,{id:stackId('written_book'),count:1,book:{pages:['Keep cold'],title:'Heat',author:'Fixture'}});agent.slots[0]={id:stackId('iron_pickaxe'),count:1,damage:37};expect(drops.spawnBatch([{id:stackId('iron_pickaxe'),count:1,damage:11}],{x:6,y:81,z:6})).toBe(true);const fixture:SaveData={version:1,name:'Passive Heat',seed:7,generatorVersion:3,mode:'survival',timeOfDay:0,player:{position:{x:6,y:80,z:6},yaw:0,pitch:0,flying:false},inventory:bag.toJSON(),agent,worldDrops:drops.toJSON(),edits:w.exportEdits()};
 const saved=parseSave(serializeSave(fixture));s.dispose();const cold=new World(7,3);cold.importEdits(saved.edits);expect(cold.loadedChunkCount()).toBe(1);expect(cold.getLoadedBlock(8,80,8)).toBe(HEAT);cold.unloadChunk(0,0);const restored=new PassiveHeatSystem(cold);expect(cold.loadedChunkCount()).toBe(0);advance(restored,10);expect(cold.loadedChunkCount()).toBe(0);cold.getChunk(0,0);advance(restored,20);expect(cold.getLoadedBlock(9,80,8)).toBe(WATER);const next=parseSave(serializeSave({...saved,edits:cold.exportEdits()}));expect(next.inventory).toEqual(saved.inventory);expect(next.agent).toEqual(saved.agent);expect(next.worldDrops).toEqual(saved.worldDrops);expect(Object.keys(next)).not.toContain('passiveHeat');restored.dispose();
});
it('chunk-loaded subscriptions observe restored cells, isolate thrown observers and unsubscribe',()=>{
 const w=new World(7,3);w.importEdits([[8,80,8,HEAT]]);expect(w.getLoadedBlock(8,80,8)).toBe(HEAT);w.unloadChunk(0,0);expect(w.loadedChunkCount()).toBe(0);const observed:unknown[]=[];const off=w.onChunkLoaded((cx,cz)=>{observed.push([cx,cz,w.getLoadedBlock(8,80,8)]);throw Error('observer only');});expect(()=>w.getChunk(0,0)).not.toThrow();expect(observed).toEqual([[0,0,HEAT]]);w.getChunk(0,0);expect(observed).toHaveLength(1);off();w.unloadChunk(0,0);w.getChunk(0,0);expect(observed).toHaveLength(1);
});
it('dispose unsubscribes discovery/edits and prevents repeated or new Heat work',()=>{
 const{w,s}=known();s.dispose();s.dispose();advance(s,20);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);w.setBlock(10,80,8,HEAT);w.setBlock(10,81,8,blockId('snow'));advance(s,20);expect(w.getLoadedBlock(10,81,8)).toBe(blockId('snow'));
});

it('protected lava cooling consequence refuses the whole passive batch instead of bypassing a neighboring Deny',()=>{
 const{w,s}=known();w.setBlock(10,80,8,blockId('lava'));w.setBlock(10,79,8,blockId('deny'));const before=w.exportEdits();advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(ICE);expect(w.getLoadedBlock(10,80,8)).toBe(blockId('lava'));expect(w.exportEdits()).toEqual(before);w.setBlock(10,79,8,blockId('allow'));advance(s);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);expect(w.getLoadedBlock(10,80,8)).toBe(blockId('obsidian'));s.dispose();
});
it('dispose on a committed first target prevents the next detached source from proceeding',()=>{
 const w=bed(),s=new PassiveHeatSystem(w);w.setBlock(6,80,8,HEAT);w.setBlock(6,81,8,ICE);w.setBlock(11,80,8,HEAT);w.setBlock(11,81,8,ICE);const off=w.onBlockChanged((x,y,z)=>{if(x===6&&y===81&&z===8)s.dispose();});advance(s);expect(w.getLoadedBlock(6,81,8)).toBe(WATER);expect(w.getLoadedBlock(11,81,8)).toBe(ICE);off();s.dispose();
});
it('a fixed dimension World uses shared app fluid rules without touching another World at the same coordinates',()=>{
 const overworld=bed(),nether=new World(7,1,'nether'),s=new PassiveHeatSystem(nether);overworld.setBlock(8,80,8,ICE);nether.setBlock(8,80,8,HEAT);nether.setBlock(9,80,8,ICE);advance(s);expect(nether.getLoadedBlock(9,80,8)).toBe(WATER);expect(overworld.getLoadedBlock(8,80,8)).toBe(ICE);s.dispose();
});

it('constructor also discovers an ordinary cold import already loaded before subscription',()=>{
 const w=new World(7,3);w.importEdits([[8,80,8,HEAT],[9,80,8,ICE]]);expect(w.loadedChunkCount()).toBe(1);const s=new PassiveHeatSystem(w),generate=vi.spyOn(w,'getChunk');advance(s,20);expect(w.getLoadedBlock(9,80,8)).toBe(WATER);expect(generate).not.toHaveBeenCalled();expect(w.loadedChunkCount()).toBe(1);s.dispose();
});
