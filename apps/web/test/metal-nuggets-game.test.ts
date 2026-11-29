import { afterEach,beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({disposed:[] as string[],failMessage:false,failRender:false,throwRendererDispose:false,throwKeyboardDispose:false,ready:true,readyCameraX:null as number|null,onKeyboardDispose:null as (()=>void)|null,rootRemoved:0,frames:0,shown:[] as unknown[]}));
vi.mock("../../../apps/web/src/rendering/renderer",async()=>{const {Scene}=await import("three");return {WorldRenderer:class{scene=new Scene();camera={position:{x:0,y:0,z:0,set(x:number,y:number,z:number){this.x=x;this.y=y;this.z=z;}},rotation:{set(){}}};resize(){}isAreaReady(){return h.ready&&(h.readyCameraX===null||this.camera.position.x===h.readyCameraX);}updateChunks(){}render(){if(h.failRender)throw Error("target render failed");}dispose(){h.disposed.push("renderer");if(h.throwRendererDispose)throw Error("renderer dispose");}}};});
vi.mock("@craft/input",()=>({KeyboardMouseInput:class{enabled=true;reset(){}dispose(){h.disposed.push("keyboard");h.onKeyboardDispose?.();if(h.throwKeyboardDispose)throw Error("keyboard dispose");}requestPointerLock(){}},TouchControls:class{enabled=true;setVisible(){}dispose(){h.disposed.push("touch");}},mergeFrames:()=>({})}));
vi.mock("../../../apps/web/src/ui/hud",()=>({ChatInput:class{open=false;hide(){this.open=false;}dispose(){this.open=false;h.disposed.push("chat");}},Hud:class{recentChat={snapshot:()=>[],subscribe:(_listener:unknown)=>()=>{}};setChatTranscriptVisible(_open:boolean){}setCameraAction(){}flashDamage(){}dispose(){h.disposed.push("hud");}message(){if(h.failMessage)throw Error("late HUD failure");}},InventoryScreen:class{open=false;show(...args:unknown[]){this.open=true;h.shown=args;}refresh(){}hide(){this.open=false;}restorePending(){return false;}pendingItems(){return [];}freezeForDeath(){}clearTransferredPending(){}resumePending(){return false;}}}));
vi.mock("../../../apps/web/src/ui/screens",()=>({Portfolio:class{dropped=0;photos=[];},ChatInput:class{open=false;hide(){this.open=false;}dispose(){this.open=false;h.disposed.push("chat");}},PortfolioScreen:class{hide(){}},NpcDialog:class{hide(){}},ChalkboardDialog:class{hide(){}},BookScreen:class{open=false;show(){this.open=true;}hide(){this.open=false;}}}));
vi.mock("../../../apps/web/src/ui/codeBuilder",()=>({CodeBuilderScreen:class{hide(){}}}));
vi.mock("../../../apps/web/src/ui/chalkboards",()=>({ChalkboardViews:class{dispose(){h.disposed.push("chalk");}}}));
vi.mock("../../../apps/web/src/rendering/agentView",()=>({AgentView:class{moveTo(){}snap(){}dispose(){h.disposed.push("agent");}}}));
vi.mock("../../../apps/web/src/rendering/worldDropsView",()=>({WorldDropsView:class{dispose(){h.disposed.push("drops");}}}));
vi.mock("../../../apps/web/src/rendering/snowballProjectilesView",()=>({SnowballProjectilesView:class{impact(){}dispose(){h.disposed.push("snowballs");}}}));
vi.mock("../../../apps/web/src/rendering/leash-view",()=>({LeashView:class{dispose(){h.disposed.push("leash");}}}));
vi.mock("../../../apps/web/src/rendering/balloonView",()=>({BalloonView:class{dispose(){h.disposed.push("balloon");}}}));
vi.mock("../../../apps/web/src/rendering/glow-stick-view",()=>({GlowStickView:class{dispose(){h.disposed.push("glow");}}}));
vi.mock("../../../apps/web/src/rendering/sparkler-view",()=>({SparklerView:class{dispose(){h.disposed.push("sparkler");}}}));
import { Game } from "../../../apps/web/src/application/game";
import type { TextureAtlas } from "@craft/textures";
class Element extends EventTarget{getContext(){return {fillStyle:"",fillRect(){}};}className="";hidden=false;style={};parent:Element|null=null;children:Element[]=[];appendChild(e:Element){this.children.push(e);e.parent=this;return e;}remove(){h.rootRemoved++;if(this.parent)this.parent.children=this.parent.children.filter(e=>e!==this);this.parent=null;}}
import { Inventory } from "../../../packages/engine/src/ownership/inventory";
import { parseSave,type SaveData } from "../../../packages/engine/src/persistence/save";
import { stackId } from "../../../packages/engine/src/catalog/items";
import { blockId } from "../../../packages/engine/src/catalog/blocks";
import { SAVE_KEY } from "../../../apps/web/src/application/game";
import { captureDimensionWorld } from "../../../packages/engine/src/persistence/dimension-world";
import { NetherGenerator } from "../../../packages/engine/src/world/nether-generator";
const writer=Game as unknown as {activeWriter:Game|null};
const blobs:Blob[]=[];let stored:string|null=null;
beforeEach(()=>{
 Object.assign(h,{disposed:[],failMessage:false,failRender:false,throwRendererDispose:false,throwKeyboardDispose:false,ready:true,readyCameraX:null,onKeyboardDispose:null,rootRemoved:0,frames:0});
 blobs.length=0;stored=null;vi.useFakeTimers();
 vi.stubGlobal("document",Object.assign(new EventTarget(),{createElement:()=>Object.assign(new Element(),{click(){},download:"",href:""}),pointerLockElement:null}));
 vi.stubGlobal("window",Object.assign(new EventTarget(),{innerWidth:800,innerHeight:600}));
 vi.stubGlobal("localStorage",{getItem:(key:string)=>key===SAVE_KEY?stored:null,setItem:(key:string,value:string)=>{if(key===SAVE_KEY)stored=value;}});
 vi.stubGlobal("URL",{createObjectURL:(blob:Blob)=>{blobs.push(blob);return "blob:test";},revokeObjectURL:vi.fn()});
 vi.stubGlobal("requestAnimationFrame",vi.fn(()=>++h.frames));vi.stubGlobal("cancelAnimationFrame",vi.fn());writer.activeWriter=null;
});
afterEach(()=>{vi.runOnlyPendingTimers();vi.useRealTimers();writer.activeWriter=null;vi.unstubAllGlobals();vi.restoreAllMocks();});
function saved():SaveData{
 const bag=new Inventory();bag.slots[0]={id:stackId("diamond_pickaxe"),count:1,damage:12};
 return {version:1,name:"Archived world",seed:7,generatorVersion:2,mode:"survival",timeOfDay:.1,player:{position:{x:.5,y:80,z:.5},yaw:0,pitch:0,flying:false},edits:[],inventory:bag.toJSON(),playerState:{health:7},dimensions:{version:1,active:"overworld",inactive:{nether:{seed:9,generatorVersion:1,player:{position:{x:12.5,y:45,z:13.5},yaw:0,pitch:0,flying:false},edits:[[12,44,13,blockId("stone")]],worldDrops:{nextKey:1,records:[]}}},links:[]}};
}
function construct(save:SaveData){return new Game(new Element() as unknown as HTMLElement,{} as TextureAtlas,{name:save.name,seed:save.seed,mode:save.mode,touch:false,save},{onPause:vi.fn(),onDeath:vi.fn()});}


import{createFurnace,tickFurnace,setFurnaceInput,createAgent,type ItemStack,type DropSink}from '@craft/engine';
const item=(name:string,count=1):ItemStack=>({id:stackId(name),count});
function recyclingSave(){const raw=saved();delete raw.dimensions;raw.generatorVersion=3;raw.name='Recyclable equipment owners';raw.playerState={health:20};raw.gamerules={doMobSpawning:false,doDaylightCycle:false};raw.edits=[];for(let x=-2;x<=2;x++)for(let z=-2;z<=2;z++){raw.edits.push([x,79,z,blockId('stone')]);for(let y=80;y<=84;y++)raw.edits.push([x,y,z,x===0&&y===80&&z===-1?blockId('furnace'):0]);}const f=createFurnace();f.input={...item('iron_pickaxe'),damage:7};f.fuel=item('coal');f.output=item('iron_nugget',5);f.progress=.5;f.progressInputId=stackId('iron_pickaxe');f.burnLeft=5;f.burnTotal=80;raw.furnaces=[{x:0,y:80,z:-1,state:f}];for(let i=1;i<36;i++)raw.inventory.slots[i]=item('cobblestone',64);raw.agent=createAgent(0,80,0,2);for(let i=0;i<27;i++)raw.agent.slots[i]=item('cobblestone',64);return raw;}
it.each(['player','Agent'])('actualGame %s Furnace release refuses reentrant clock/input until one complete receipt and cold cannotreplay',actor=>{
 const raw=recyclingSave(),g=construct(raw);g.start();const f=g.furnaces.get('0,80,-1')!,original=structuredClone(f),bag=structuredClone(g.inventory.toJSON()),agent=structuredClone(g.agent);const inner=g as unknown as{dropSink:DropSink;breakAt(h:unknown):void;stepAgent(dt:number):void};let calls=0;const normal=inner.dropSink;
 const act=()=>{if(actor==='player')inner.breakAt({x:0,y:80,z:-1,id:blockId('furnace'),normal:{x:0,y:0,z:1}});else{expect(g.runProgram({name:'Recycling source',trigger:{type:'run'},blocks:[{type:'command',cmd:{op:'destroy',dir:'forward'}}]})).toBe(true);inner.stepAgent(.31);inner.stepAgent(.31);}};
 inner.dropSink=()=>{calls++;expect(g.save()).toBe(false);tickFurnace(f,10);const offered={...item('golden_boots'),damage:7};expect(setFurnaceInput(f,offered)).toBe(offered);return null;};act();expect(calls).toBe(1);expect(g.world.getLoadedBlock(0,80,-1)).toBe(blockId('furnace'));expect(f).toEqual(original);expect(g.inventory.toJSON()).toEqual(bag);expect(g.agent).toEqual(agent);expect(g.worldDrops.records).toEqual([]);
 inner.dropSink=(stacks,at,velocity)=>{calls++;expect(stacks).toEqual([item('furnace'),{...item('iron_pickaxe'),damage:7},item('coal'),item('iron_nugget',5)]);const batch=normal(stacks,at,velocity)!;return{commit:()=>{tickFurnace(f,10);expect(f).toEqual(original);return batch.commit();}};};act();expect(calls).toBe(2);expect(g.furnaces.has('0,80,-1')).toBe(false);expect(g.world.getLoadedBlock(0,80,-1)).toBe(0);expect(g.worldDrops.records.map(r=>r.stack)).toEqual([item('furnace'),{...item('iron_pickaxe'),damage:7},item('coal'),item('iron_nugget',5)]);expect(g.inventory.slots[0]?.damage).toBe(actor==='player'?13:12);const receipt=g.worldDrops.toJSON();expect(g.save()).toBe(true);const cold=parseSave(stored!);expect(cold.worldDrops).toEqual(receipt);expect(cold.furnaces).toEqual([]);g.stop();const restored=construct(cold);restored.start();expect(restored.worldDrops.toJSON()).toEqual(receipt);expect(restored.furnaces.size).toBe(0);restored.stop();
});
it.each(['inventory','furnace'])('actualGame unsupported ownenchantments in%s freezes writes/autosave/program and exports byteexactraw acrossreload',async where=>{
 const raw=recyclingSave(),gear={...item('iron_pickaxe'),damage:7,enchantments:[{id:'efficiency',level:1}]};if(where==='inventory')raw.inventory.slots[1]=gear;else raw.furnaces![0].state.input=gear;const original='\n'+JSON.stringify(raw,null,2)+'\n';stored=original;const parsed=parseSave(original);expect(parsed.recyclingOwnershipIssues?.length).toBe(1);const g=construct(parsed);g.start();expect(g.loadErrors.some(e=>e.includes('enchantments')&&e.includes('original save preserved'))).toBe(true);expect((g as unknown as{actionsNeedRecovery:boolean}).actionsNeedRecovery).toBe(true);expect(g.save()).toBe(false);expect(g.runProgram({name:'Frozen',trigger:{type:'run'},blocks:[{type:'command',cmd:{op:'move',dir:'forward'}}]})).toBe(false);vi.advanceTimersByTime(31_000);expect(stored).toBe(original);g.exportSaveBackup();expect(JSON.parse(await blobs.at(-1)!.text()).recoveryOriginalSave).toBe(original);expect(stored).toBe(original);g.stop();const again=construct(parseSave(stored!));again.start();expect(again.save()).toBe(false);again.exportSaveBackup();expect(JSON.parse(await blobs.at(-1)!.text()).recoveryOriginalSave).toBe(original);expect(stored).toBe(original);again.stop();
});
it('actualGame validworn recycledinput and ordinarynuggetoutput roundtrip withoutaddinga persisteddiagnosticfield',()=>{const raw=recyclingSave();raw.furnaces![0].state.output=null;raw.furnaces![0].state.progress=0;raw.furnaces![0].state.burnLeft=0;raw.furnaces![0].state.burnTotal=0;delete raw.furnaces![0].state.progressInputId;const g=construct(raw);g.start();const f=g.furnaces.get('0,80,-1')!;tickFurnace(f,4);expect(f.input).toEqual({...item('iron_pickaxe'),damage:7});expect(g.save()).toBe(true);const first=parseSave(stored!);expect(first.recyclingOwnershipIssues).toBeUndefined();expect(stored).not.toContain('recyclingOwnershipIssues');g.stop();const cold=construct(first);cold.start();tickFurnace(cold.furnaces.get('0,80,-1')!,6);expect(cold.furnaces.get('0,80,-1')!.input).toBeNull();expect(cold.furnaces.get('0,80,-1')!.output).toEqual(item('iron_nugget'));expect(cold.save()).toBe(true);expect(parseSave(stored!).furnaces![0].state.output).toEqual(item('iron_nugget'));cold.stop();});

it.each(['inventory','furnace'])('actualGame unsafe Chainmail in%s preserves whitespaceexactRAW through autosave/programrefusal/backup/reload',async where=>{
 const raw=recyclingSave(),gear={...item('chainmail_chestplate'),damage:239,enchantments:[{id:'efficiency',level:1}]};
 if(where==='inventory')raw.inventory.slots[1]=gear;else raw.furnaces![0].state.input=gear;
 const original=' \n'+JSON.stringify(raw,null,2)+'\n  ';stored=original;const parsed=parseSave(original);expect(parsed.recyclingOwnershipIssues).toEqual([{path:where==='inventory'?'inventory.slots[1]':'furnaces[0].state.input',reason:'Unsupported recycling equipment enchantments'}]);
 const g=construct(parsed);g.start();expect(g.loadErrors.some(e=>e.includes('enchantments')&&e.includes('original save preserved'))).toBe(true);expect(g.save()).toBe(false);
 const before={bag:g.inventory.toJSON(),agent:structuredClone(g.agent),position:{...g.body.position}};
 expect(g.runProgram({name:'Frozen Chainmail',trigger:{type:'run'},blocks:[{type:'command',cmd:{op:'move',dir:'forward'}}]})).toBe(false);vi.advanceTimersByTime(31_000);expect(stored).toBe(original);
 expect({bag:g.inventory.toJSON(),agent:structuredClone(g.agent),position:{...g.body.position}}).toEqual(before);
 g.exportSaveBackup();expect(JSON.parse(await blobs.at(-1)!.text()).recoveryOriginalSave).toBe(original);g.stop();
 const again=construct(parseSave(stored!));again.start();expect(again.save()).toBe(false);vi.advanceTimersByTime(31_000);expect(stored).toBe(original);again.exportSaveBackup();expect(JSON.parse(await blobs.at(-1)!.text()).recoveryOriginalSave).toBe(original);again.stop();
});
