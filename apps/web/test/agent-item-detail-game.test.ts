// Actual Game ray/effect/owner regressions. DOM/renderer/input are fixtures; World, Inventory and save receipts are real.
import { afterEach,beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({disposed:[] as string[],failMessage:false,failRender:false,throwRendererDispose:false,throwKeyboardDispose:false,ready:true,readyCameraX:null as number|null,onKeyboardDispose:null as (()=>void)|null,rootRemoved:0,frames:0,shown:[] as unknown[]}));
vi.mock("../src/rendering/renderer",async()=>{const {Scene}=await import("three");return {WorldRenderer:class{scene=new Scene();camera={position:{x:0,y:0,z:0,set(x:number,y:number,z:number){this.x=x;this.y=y;this.z=z;}},rotation:{set(){}}};resize(){}isAreaReady(){return h.ready&&(h.readyCameraX===null||this.camera.position.x===h.readyCameraX);}updateChunks(){}render(){if(h.failRender)throw Error("target render failed");}dispose(){h.disposed.push("renderer");if(h.throwRendererDispose)throw Error("renderer dispose");}}};});
vi.mock("@craft/input",()=>({KeyboardMouseInput:class{enabled=true;reset(){}dispose(){h.disposed.push("keyboard");h.onKeyboardDispose?.();if(h.throwKeyboardDispose)throw Error("keyboard dispose");}requestPointerLock(){}},TouchControls:class{enabled=true;setVisible(){}dispose(){h.disposed.push("touch");}},mergeFrames:()=>({})}));
vi.mock("../src/ui/hud",()=>({ChatInput:class{open=false;hide(){this.open=false;}dispose(){this.open=false;h.disposed.push("chat");}},Hud:class{recentChat={snapshot:()=>[],subscribe:(_listener:unknown)=>()=>{}};setChatTranscriptVisible(_open:boolean){}setCameraAction(){}flashDamage(){}dispose(){h.disposed.push("hud");}message(){if(h.failMessage)throw Error("late HUD failure");}},InventoryScreen:class{open=false;show(...args:unknown[]){this.open=true;h.shown=args;}refresh(){}hide(){this.open=false;}restorePending(){return false;}pendingItems(){return [];}freezeForDeath(){}}}));
vi.mock("../src/ui/screens",()=>({Portfolio:class{dropped=0;photos=[];},ChatInput:class{open=false;hide(){this.open=false;}dispose(){this.open=false;h.disposed.push("chat");}},PortfolioScreen:class{hide(){}},NpcDialog:class{hide(){}},ChalkboardDialog:class{hide(){}},BookScreen:class{open=false;show(){this.open=true;}hide(){this.open=false;}}}));
vi.mock("../src/ui/codeBuilder",()=>({CodeBuilderScreen:class{hide(){}}}));
vi.mock("../src/ui/chalkboards",()=>({ChalkboardViews:class{dispose(){h.disposed.push("chalk");}}}));
vi.mock("../src/rendering/agentView",()=>({AgentView:class{moveTo(){}snap(){}dispose(){h.disposed.push("agent");}}}));
vi.mock("../src/rendering/worldDropsView",()=>({WorldDropsView:class{dispose(){h.disposed.push("drops");}}}));
vi.mock("../src/rendering/snowballProjectilesView",()=>({SnowballProjectilesView:class{impact(){}dispose(){h.disposed.push("snowballs");}}}));
vi.mock("../src/rendering/leash-view",()=>({LeashView:class{dispose(){h.disposed.push("leash");}}}));
vi.mock("../src/rendering/balloonView",()=>({BalloonView:class{dispose(){h.disposed.push("balloon");}}}));
vi.mock("../src/rendering/glow-stick-view",()=>({GlowStickView:class{dispose(){h.disposed.push("glow");}}}));
vi.mock("../src/rendering/sparkler-view",()=>({SparklerView:class{dispose(){h.disposed.push("sparkler");}}}));
import { Game } from "../src/application/game";
import type { TextureAtlas } from "@craft/textures";
class Element extends EventTarget{getContext(){return {fillStyle:"",fillRect(){}};}className="";hidden=false;style={};parent:Element|null=null;children:Element[]=[];appendChild(e:Element){this.children.push(e);e.parent=this;return e;}remove(){h.rootRemoved++;if(this.parent)this.parent.children=this.parent.children.filter(e=>e!==this);this.parent=null;}}
import { Inventory } from "../../../packages/engine/src/ownership/inventory";
import { parseSave,type SaveData } from "../../../packages/engine/src/persistence/save";
import { stackId } from "../../../packages/engine/src/catalog/items";
import { blockId } from "../../../packages/engine/src/catalog/blocks";
import { SAVE_KEY } from "../src/application/game";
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
function construct(save:SaveData){return new Game(new Element() as unknown as HTMLElement,{} as TextureAtlas,{name:save.name,seed:save.seed,mode:save.mode,touch:false,save},{onPause:vi.fn(),onDeath:vi.fn()});}
import {serializeSave} from '@craft/engine';
type EffectGame=Pick<Game,keyof Game>&{interact(breaking:boolean,place:boolean,using:boolean,pick:boolean,dt:number):void;stepAgent(dt:number):void;};


import {reserveInventoryMutation} from '../../../packages/engine/src/ownership/inventory-lease';
function seed(count=2,mode:'survival'|'creative'='survival'):SaveData{
 const bag=new Inventory();bag.slots[0]={id:211,count};bag.slots[1]={id:214,count:3};
 const save:SaveData={version:1,name:'Slab actual Game fixture',seed:7,generatorVersion:3,mode,timeOfDay:.25,player:{position:{x:.5,y:80,z:3.5},yaw:0,pitch:Math.atan2(-1.62,3),flying:false},inventory:bag.toJSON(),playerState:{health:20},edits:[],mobs:{nextId:1,records:[]},gamerules:{doMobSpawning:false,doDaylightCycle:false}};
 for(let x=-3;x<=4;x++)for(let z=-1;z<=5;z++){save.edits.push([x,79,z,blockId('stone')]);for(let y=80;y<=84;y++)save.edits.push([x,y,z,0]);}
 return save;
}
const unique=(s:SaveData)=>{s.edits=[...new Map(s.edits.map(e=>[e.slice(0,3).join(','),e])).values()];return s;};
function active(raw=seed(),original?:string){stored=original??serializeSave(raw);const g=construct(parseSave(stored))as unknown as EffectGame;g.world.getChunk(0,0);g.start();return g;}
const use=(g:EffectGame)=>g.interact(false,true,false,false,.26),retire=(g:EffectGame)=>(g as unknown as{retireWithoutSave():void}).retireWithoutSave();
function aim(g:EffectGame,x:number,y:number,z:number){const dx=x-g.body.position.x,dy=y-g.body.position.y-1.62,dz=z-g.body.position.z;g.body.yaw=Math.atan2(-dx,-dz);g.body.pitch=Math.atan2(dy,Math.hypot(dx,dz));}

import{createAgent,farmlandId,wheatId,type CodeProgram,type AgentCommand,type AgentDirection,type ItemStack}from'@craft/engine';
function farmRaw(count=1,agentSeed=false):SaveData{const raw=seed();const inv=new Inventory();inv.slots[0]={id:agentSeed?blockId('stone'):stackId('wheat_seeds'),count:agentSeed?1:count};inv.slots[1]={id:blockId('stone'),count:1};raw.inventory=inv.toJSON();raw.agent=createAgent(agentSeed?0:3,80,agentSeed?0:4);raw.agent.slots[0]={id:blockId('stone'),count:1};raw.agent.slots[26]={id:stackId('wheat_seeds'),count};raw.agent.selected=26;raw.edits.push([0,79,0,farmlandId(0)]);return unique(raw);}
const cmd=(op:'move'|'place'|'till',dir:AgentDirection):CodeProgram['blocks'][number]=>({type:'command',cmd:{op,dir}as AgentCommand});
function run(g:EffectGame,commands:CodeProgram['blocks']){expect(g.runProgram({name:'Actual finite farming commands',trigger:{type:'run'},blocks:commands})).toBe(true);}

function transferRaw(){const raw=farmRaw(1,true);raw.agent!.slots[26]=null;raw.agent!.slots[4]={id:stackId('stone'),count:5};return raw;}
const transferCommand:CodeProgram['blocks']=[{type:'command',cmd:{op:'transfer',quantity:5,sourceSlot:4,destinationSlot:0}}];


function identity(equals=stackId('stone'),slot=4):CodeProgram['blocks'][number]{return{type:'if-item-detail',slot,equals,then:[{type:'command',cmd:{op:'turn',side:'left'}}],else:[{type:'command',cmd:{op:'turn',side:'right'}}]};}
const identityCases: ReadonlyArray<readonly [string, ItemStack|null]> = [['stone',{id:stackId('stone'),count:5}],['dirt',{id:stackId('dirt'),count:5}],['tool',{id:stackId('iron_pickaxe'),count:1,damage:37}],['book',{id:stackId('written_book'),count:1,book:{title:'Keep',author:'Fixture',pages:['identity is inert']}}],['empty',null]];
for(const [name,stack]of identityCases)
it(`actual Game ${name} identity callback selects correct branch and preserves all cargo metadata`,()=>{
 const raw=transferRaw();raw.agent!.slots[4]=stack;const g=active(raw);try{const before=structuredClone(g.agent.slots),slots=g.agent.slots,bag=g.inventory.toJSON(),facing=g.agent.facing;
 run(g,[identity(name==='empty'?0:stackId('stone'))]);g.stepAgent(1);const matches=name==='stone'||name==='empty';expect(g.agent.facing).toBe((facing+(matches?3:1))%4);expect(g.agent.slots).toBe(slots);expect(g.agent.slots).toEqual(before);expect(g.inventory.toJSON()).toEqual(bag);
 }finally{retire(g);}
});
it('actual Game identity sees committed transfer, count and space via distinct captured callbacks',()=>{
 const raw=transferRaw();raw.agent!.slots[0]=null;const g=active(raw);try{
 run(g,[...transferCommand,identity(0),identity(stackId('stone'),0),{type:'if-item-count',slot:0,equals:5,then:[{type:'command',cmd:{op:'turn',side:'right'}}],else:[]},{type:'if-item-space',slot:4,equals:64,then:[{type:'command',cmd:{op:'turn',side:'right'}}],else:[]}]);
 const start=g.agent.facing;g.stepAgent(1);expect(g.agent.slots[4]).toBeNull();expect(g.agent.slots[0]).toEqual({id:stackId('stone'),count:5});
 g.stepAgent(1);expect(g.agent.facing).toBe((start+3)%4);g.stepAgent(1);expect(g.agent.facing).toBe((start+2)%4);g.stepAgent(1);expect(g.agent.facing).toBe((start+3)%4);g.stepAgent(1);expect(g.agent.facing).toBe(start);
 }finally{retire(g);}
});
for(const which of['agent','world','mode','runner','dead','paused','recovery','stopped']as const)
it(`actual identity session refuses late ${which} change before either branch action`,()=>{
 const g=active(transferRaw()),state=g as unknown as {screenOpen():boolean;agent:typeof g.agent;world:typeof g.world;mode:typeof g.mode;runner:unknown;dead:boolean;paused:boolean;recoverySections:string[];stopped:boolean};const original={agent:g.agent,world:g.world,mode:g.mode};
 try{run(g,[identity()]);const facing=g.agent.facing,before=structuredClone(g.agent.slots);vi.spyOn(state,'screenOpen').mockImplementation(()=>{if(which==='agent')state.agent=createAgent(0,80,0);if(which==='world')state.world=Object.create(original.world);if(which==='mode')state.mode='creative';if(which==='runner')state.runner=null;if(which==='dead')state.dead=true;if(which==='paused')state.paused=true;if(which==='recovery')state.recoverySections.push('code workspace');if(which==='stopped')state.stopped=true;return false;});
 g.stepAgent(1);expect(original.agent.facing).toBe(facing);expect(original.agent.slots).toEqual(before);expect(g.programRunning).toBe(false);
 }finally{Object.assign(state,original,{dead:false,paused:false,stopped:false});state.recoverySections.length=0;vi.restoreAllMocks();retire(g);}
});
it('actual busy Agent defers identity without cancelling real lease, and Stop prevents subsequent action',()=>{
 const g=active(transferRaw());try{run(g,[identity()]);const before=structuredClone(g.agent),lease=reserveInventoryMutation(g.agent)!;g.stepAgent(1);expect(lease.valid()).toBe(true);expect(g.agent).toEqual(before);expect(g.programRunning).toBe(true);g.stopProgram();lease.cancel();g.stepAgent(1);expect(g.agent).toEqual(before);expect(g.programRunning).toBe(false);}finally{retire(g);}
});
