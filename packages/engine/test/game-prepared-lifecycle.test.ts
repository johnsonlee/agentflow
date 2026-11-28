import { afterEach,beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({disposed:[] as string[],failMessage:false,failRender:false,throwRendererDispose:false,throwKeyboardDispose:false,ready:true,readyCameraX:null as number|null,onKeyboardDispose:null as (()=>void)|null,rootRemoved:0,frames:0}));
vi.mock("../../../apps/web/src/rendering/renderer",()=>({WorldRenderer:class{scene={add(){}};camera={position:{x:0,y:0,z:0,set(x:number,y:number,z:number){this.x=x;this.y=y;this.z=z;}},rotation:{set(){}}};resize(){}isAreaReady(){return h.ready&&(h.readyCameraX===null||this.camera.position.x===h.readyCameraX);}updateChunks(){}render(){if(h.failRender)throw Error("target render failed");}dispose(){h.disposed.push("renderer");if(h.throwRendererDispose)throw Error("renderer dispose");}}}));
vi.mock("../../../apps/web/src/simulation/mobs",()=>({MobManager:class{mobs=[];spawning=true;dispose(){h.disposed.push("mobs");}exportState(){return {nextId:1,records:[]};}}}));
vi.mock("@craft/input",()=>({KeyboardMouseInput:class{enabled=true;reset(){}dispose(){h.disposed.push("keyboard");h.onKeyboardDispose?.();if(h.throwKeyboardDispose)throw Error("keyboard dispose");}requestPointerLock(){}},TouchControls:class{enabled=true;setVisible(){}dispose(){h.disposed.push("touch");}},mergeFrames:()=>({})}));
vi.mock("../../../apps/web/src/ui/hud",()=>({ChatInput:class{open=false;dispose(){this.open=false;h.disposed.push("chat");}},Hud:class{recentChat={snapshot:()=>[],subscribe:(_listener:unknown)=>()=>{}};setChatTranscriptVisible(_open:boolean){}setCameraAction(){}dispose(){h.disposed.push("hud");}message(){if(h.failMessage)throw Error("late HUD failure");}},InventoryScreen:class{open=false;restorePending(){return false;}pendingItems(){return [];}freezeForDeath(){}}}));
vi.mock("../../../apps/web/src/ui/screens",()=>({Portfolio:class{dropped=0;photos=[];},ChatInput:class{open=false;dispose(){this.open=false;h.disposed.push("chat");}},PortfolioScreen:class{},NpcDialog:class{},ChalkboardDialog:class{},BookScreen:class{}}));
vi.mock("../../../apps/web/src/ui/codeBuilder",()=>({CodeBuilderScreen:class{}}));
vi.mock("../../../apps/web/src/ui/chalkboards",()=>({ChalkboardViews:class{dispose(){h.disposed.push("chalk");}}}));
vi.mock("../../../apps/web/src/rendering/agentView",()=>({AgentView:class{dispose(){h.disposed.push("agent");}}}));
vi.mock("../../../apps/web/src/rendering/worldDropsView",()=>({WorldDropsView:class{dispose(){h.disposed.push("drops");}}}));
vi.mock("../../../apps/web/src/rendering/snowballProjectilesView",()=>({SnowballProjectilesView:class{dispose(){h.disposed.push("snowballs");}}}));
vi.mock("../../../apps/web/src/rendering/leash-view",()=>({LeashView:class{dispose(){h.disposed.push("leash");}}}));
vi.mock("../../../apps/web/src/rendering/balloonView",()=>({BalloonView:class{dispose(){h.disposed.push("balloon");}}}));
vi.mock("../../../apps/web/src/rendering/glow-stick-view",()=>({GlowStickView:class{dispose(){h.disposed.push("glow");}}}));
vi.mock("../../../apps/web/src/rendering/sparkler-view",()=>({SparklerView:class{dispose(){h.disposed.push("sparkler");}}}));
import { Game } from "../../../apps/web/src/application/game";
import type { TextureAtlas } from "@craft/textures";
class Element extends EventTarget{className="";hidden=false;style={};parent:Element|null=null;children:Element[]=[];appendChild(e:Element){this.children.push(e);e.parent=this;return e;}remove(){h.rootRemoved++;if(this.parent)this.parent.children=this.parent.children.filter(e=>e!==this);this.parent=null;}}
const options={name:"Lifecycle",seed:12345,mode:"survival" as const,touch:false};const events={onPause:vi.fn(),onDeath:vi.fn()};const writer=Game as unknown as {activeWriter:Game|null};
const api=Game as typeof Game&{prepare(...args:ConstructorParameters<typeof Game>):Game};
type Prepared=Game&{prepareFrame(budget?:number):boolean;commitPrepared(source:Game):boolean;discardPrepared():boolean;lifecycleCleanupErrors:readonly string[]};
let host:Element;
function game(){return new Game(host as unknown as HTMLElement,{} as TextureAtlas,options,events);}
function prepare(){return api.prepare(host as unknown as HTMLElement,{} as TextureAtlas,options,events) as Prepared;}
function saveProbe(g:Game){const spy=vi.fn(()=>"{\"owners\":1}");Object.assign(g,{savePayload:spy});return spy;}
beforeEach(()=>{Object.assign(h,{disposed:[],failMessage:false,failRender:false,throwRendererDispose:false,throwKeyboardDispose:false,ready:true,readyCameraX:null,onKeyboardDispose:null,rootRemoved:0,frames:0});host=new Element();vi.stubGlobal("document",Object.assign(new EventTarget(),{createElement:()=>new Element(),pointerLockElement:null}));vi.stubGlobal("window",Object.assign(new EventTarget(),{innerWidth:800,innerHeight:600}));vi.stubGlobal("localStorage",{getItem:()=>null,setItem:vi.fn()});vi.stubGlobal("requestAnimationFrame",vi.fn(()=>++h.frames));vi.stubGlobal("cancelAnimationFrame",vi.fn());writer.activeWriter=null;});
afterEach(()=>{writer.activeWriter=null;vi.unstubAllGlobals();vi.restoreAllMocks();});
it("baseline real Game constructor reaches public save with isolated rendering dependencies",()=>{const g=game();saveProbe(g);expect(g.save()).toBe(true);expect(host.children).toHaveLength(1);});
it("a late constructor failure cleans returned resources without revoking prior public save",()=>{const old=game();saveProbe(old);h.failMessage=true;expect(()=>game()).toThrow("late HUD failure");h.failMessage=false;expect(old.save()).toBe(true);expect(h.disposed).toEqual(expect.arrayContaining(["renderer","keyboard","mobs","agent","chalk","glow","sparkler","hud"]));expect(host.children).toHaveLength(1);});
it("stop continues every registered cleanup when one disposer throws",()=>{const g=game();saveProbe(g);h.throwRendererDispose=true;expect(()=>g.stop()).not.toThrow();expect(h.disposed).toContain("renderer");expect(h.rootRemoved).toBe(1);expect((g as Prepared).lifecycleCleanupErrors).toContain("renderer: Error: renderer dispose");expect(g.save()).toBe(false);});
it("prepared target stays detached/passive and discard never writes old storage",()=>{const old=game();saveProbe(old);const p=prepare();saveProbe(p);const writes=vi.mocked(localStorage.setItem);writes.mockClear();p.start();p.resume();p.pause();expect(h.frames).toBe(0);expect(p.save()).toBe(false);expect(host.children).toHaveLength(1);expect(p.discardPrepared()).toBe(true);expect(p.discardPrepared()).toBe(true);expect(writes).not.toHaveBeenCalled();expect(old.save()).toBe(true);});
it("commit requires current paused source and ready target; publishes once without stale source save",()=>{const old=game();const oldSave=saveProbe(old);const p=prepare();saveProbe(p);expect(p.commitPrepared(old)).toBe(false);old.paused=true;h.ready=false;expect(p.commitPrepared(old)).toBe(false);h.ready=true;expect(p.prepareFrame()).toBe(true);oldSave.mockClear();expect(p.commitPrepared(old)).toBe(true);expect(oldSave).not.toHaveBeenCalled();expect(old.save()).toBe(false);expect(p.save()).toBe(true);expect(p.commitPrepared(old)).toBe(false);expect(host.children).toHaveLength(1);});
it("throwable target attachment refuses handoff while old writer remains alive",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();const append=host.appendChild;host.appendChild=()=>{throw Error("attach refused");};expect(p.commitPrepared(old)).toBe(false);host.appendChild=append;expect(old.save()).toBe(true);expect(p.save()).toBe(false);});

it("cleanup continues beyond an early input disposer failure and blocks reentrant writer creation during commit",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();saveProbe(p);let reentryError="",targetSaveDuringCleanup:boolean|null=null;h.onKeyboardDispose=()=>{try{game();}catch(error){reentryError=String(error);}targetSaveDuringCleanup=p.save();};h.throwKeyboardDispose=true;expect(p.commitPrepared(old)).toBe(true);expect(reentryError).toContain("handoff is in progress");expect(targetSaveDuringCleanup).toBe(false);expect(h.disposed).toEqual(expect.arrayContaining(["keyboard","mobs","renderer"]));expect(host.children).toHaveLength(1);expect(old.lifecycleCleanupErrors).toContain("keyboard: Error: keyboard dispose");expect(p.save()).toBe(true);});
it("revalidates the paused source after a target DOM callback changes it",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();const append=host.appendChild;host.appendChild=function(e){old.paused=false;return append.call(this,e);};expect(p.commitPrepared(old)).toBe(false);expect(old.save()).toBe(true);expect(p.save()).toBe(false);expect(host.children).toHaveLength(1);});
it("refuses recovery or ownership-busy endpoints and a replaced source writer without retirement",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();Object.assign(old,{recoverySections:["portals"]});expect(p.commitPrepared(old)).toBe(false);Object.assign(old,{recoverySections:[]});Object.defineProperty(old.leashes,"busy",{value:true,configurable:true});expect(p.commitPrepared(old)).toBe(false);Object.defineProperty(old.leashes,"busy",{value:false,configurable:true});const other=game();saveProbe(other);expect(p.commitPrepared(old)).toBe(false);expect(other.save()).toBe(true);expect(p.discardPrepared()).toBe(true);});
it("a failing frame scheduler refuses before authority changes and releases the target",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();vi.stubGlobal("requestAnimationFrame",()=>{throw Error("frame allocation failed");});expect(p.commitPrepared(old)).toBe(false);expect(old.save()).toBe(true);expect(p.save()).toBe(false);expect(host.children).toHaveLength(1);});

it("prepared and retired public input routes cannot mutate mode, commands or camera portfolio",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();saveProbe(p);expect(()=>p.takePhoto()).not.toThrow();p.setMode("creative");expect(p.mode).toBe("survival");expect(p.runChat("/give obsidian")).toBe("World is not active.");expect(p.commitPrepared(old)).toBe(true);expect(()=>old.takePhoto()).not.toThrow();old.setMode("creative");expect(old.mode).toBe("survival");expect(old.runChat("/give obsidian")).toBe("World is not active.");});

it("a post-attachment render failure refuses before writer publication and cleans target resources",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();saveProbe(p);h.failRender=true;expect(p.commitPrepared(old)).toBe(false);h.failRender=false;expect(old.save()).toBe(true);expect(p.save()).toBe(false);expect(host.children).toHaveLength(1);expect(h.disposed).toEqual(expect.arrayContaining(["renderer","keyboard","mobs"]));});

it("commit tests destination readiness at its current body rather than an earlier prepared camera",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();saveProbe(p);expect(p.prepareFrame()).toBe(true);h.readyCameraX=p.body.position.x;p.body.position.x+=160;expect(p.commitPrepared(old)).toBe(false);expect(old.save()).toBe(true);expect(p.save()).toBe(false);h.readyCameraX=null;expect(p.prepareFrame()).toBe(true);expect(p.commitPrepared(old)).toBe(true);});
it("callback movement of a prepared body invalidates handoff before writer publication",()=>{const old=game();saveProbe(old);old.paused=true;const p=prepare();saveProbe(p);expect(p.prepareFrame()).toBe(true);h.readyCameraX=p.body.position.x;const append=host.appendChild;host.appendChild=function(e){p.body.position.x+=160;return append.call(this,e);};expect(p.commitPrepared(old)).toBe(false);expect(old.save()).toBe(true);expect(p.save()).toBe(false);expect(host.children).toHaveLength(1);});

// Exercise the actual Game start/resume/requestFrame methods. Only tick is observed:
// rendering/world simulation are outside this scheduling regression's proof boundary.
function scheduledGame() {
 const callbacks:FrameRequestCallback[]=[];
 vi.stubGlobal("requestAnimationFrame",vi.fn((callback:FrameRequestCallback)=>{callbacks.push(callback);return ++h.frames;}));
 const now=vi.spyOn(performance,"now");
 const g=game(),intervals:number[]=[],deltaEvidence:(number|null)[]=[];
 vi.spyOn(g as unknown as {tick(dt:number):void},"tick").mockImplementation(dt=>{intervals.push(dt);deltaEvidence.push(g.lastFrameDeltaSeconds);expect(g.lastFrameDeltaSeconds).toBe(dt);});
 const fire=(time:number)=>{const callback=callbacks.shift();expect(callback).toBeDefined();callback!(time);};
 return{g,now,intervals,deltaEvidence,callbacks,fire};
}
it("actual Game RAF clamps the retained negative chat-resume interval to zero and continues the next frame",()=>{
 const s=scheduledGame();s.now.mockReturnValue(11986.7);s.g.start();s.fire(12003.4);
 expect(s.intervals[0]).toBeCloseTo(.0167,12);
 s.now.mockReturnValue(12021.5);
 (s.g as unknown as {resumeInput():void}).resumeInput();
 expect((12020.1-12021.5)/1000).toBeCloseTo(-.0014,12);
 s.fire(12020.1);expect(s.intervals[1]).toBe(0);
 expect(s.callbacks).toHaveLength(1);
 s.fire(12036.8);expect(s.intervals[2]).toBeCloseTo(.0167,12);
 expect(s.intervals.every(dt=>dt>=0&&dt<=.1)).toBe(true);
});
it("actual Game start and public resume bound early, equal and long-gap RAF timestamps without duplicating scheduling",()=>{
 const s=scheduledGame();s.now.mockReturnValue(1010);s.g.start();s.g.start();
 expect(s.callbacks).toHaveLength(1);
 s.fire(1000);s.fire(1000);s.fire(1500);
 expect(s.intervals).toEqual([0,0,.1]);
 s.now.mockReturnValue(1521);s.g.resume();s.fire(1520);
 expect(s.intervals[3]).toBe(0);expect(s.callbacks).toHaveLength(1);
 s.fire(1540);expect(s.intervals[4]).toBeCloseTo(.020,12);
});

it("actual Game exposes no delta before a RAF and its read-only getter is assigned before tick receives the same Number",()=>{
 const s=scheduledGame(),property=Object.getOwnPropertyDescriptor(Game.prototype,"lastFrameDeltaSeconds");
 expect(property?.get).toBeTypeOf("function");expect(property?.set).toBeUndefined();expect(s.g.lastFrameDeltaSeconds).toBeNull();
 s.now.mockReturnValue(1010);s.g.start();expect(s.g.lastFrameDeltaSeconds).toBeNull();
 s.fire(1000);expect(s.g.lastFrameDeltaSeconds).toBe(0);
 s.fire(1016.6);s.fire(1216.6);expect(s.deltaEvidence).toEqual(s.intervals);expect(s.intervals[2]).toBe(.1);
});
it("prepared and stopped Game instances cannot fabricate a fresh RAF delta",()=>{
 const s=scheduledGame(),p=prepare();expect(p.lastFrameDeltaSeconds).toBeNull();p.start();expect(s.callbacks).toEqual([]);expect(p.lastFrameDeltaSeconds).toBeNull();
 s.now.mockReturnValue(1000);s.g.start();saveProbe(s.g);expect(s.g.stop()).toBe(true);s.fire(1020);
 expect(s.intervals).toEqual([]);expect(s.g.lastFrameDeltaSeconds).toBeNull();expect(s.callbacks).toEqual([]);
});

// Exercise the actual Game-owned Heat lifecycle predicate; rendering remains the existing fixture boundary.
import {blockId as heatBlockId,reserveInventoryMutation} from '../src/index';
function heatAdvance(g:Game):void {for(let i=0;i<40;i++)g.passiveHeat.update(.05);}
function heatBed(g:Game):void {g.world.setBlock(8,80,8,heatBlockId('placed_heat_block'));g.world.setBlock(9,80,8,heatBlockId('ice'));}
function retireHeatGame(g:Game):void {(g as unknown as{retireWithoutSave():void}).retireWithoutSave();}
it('actual Game Heat stays inert before start, while paused, recovering or inventory-leased, then proceeds without cargo change',()=>{
 const g=game();saveProbe(g);heatBed(g);const cargo=g.inventory.toJSON();
 try {
  heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));g.start();g.paused=true;heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));g.paused=false;
  // Explicit CPU-only recovery-field seam; browser tests may not inject private owners.
  Object.assign(g,{recoverySections:['fluids']});heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));Object.assign(g,{recoverySections:[]});
  const lease=reserveInventoryMutation(g.inventory)!;expect(lease).toBeTruthy();try{heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));}finally{lease.cancel();}
  heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('water'));expect(g.inventory.toJSON()).toEqual(cargo);
 }finally{retireHeatGame(g);}
});
it('actual writer replacement and retirement prevent old World Heat from modifying either world',()=>{
 const old=game();saveProbe(old);old.start();heatBed(old);const next=game();saveProbe(next);
 try{heatAdvance(old);expect(old.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));const nextEdits=next.world.exportEdits();retireHeatGame(old);heatAdvance(old);expect(old.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));expect(next.world.exportEdits()).toEqual(nextEdits);}finally{retireHeatGame(old);retireHeatGame(next);}
});
it('prepared arrival Heat does not run or discover terrain before the real handoff',()=>{
 const p=prepare();heatBed(p);const count=p.world.loadedChunkCount();try{p.start();heatAdvance(p);expect(p.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));expect(p.world.loadedChunkCount()).toBe(count);}finally{p.discardPrepared();}
});

it('actual public Game stop disposes passive Heat work and subscriptions',()=>{
 const g=game();saveProbe(g);g.start();heatBed(g);expect(g.stop()).toBe(true);heatAdvance(g);expect(g.world.getLoadedBlock(9,80,8)).toBe(heatBlockId('ice'));g.world.setBlock(9,81,8,heatBlockId('snow'));heatAdvance(g);expect(g.world.getLoadedBlock(9,81,8)).toBe(heatBlockId('snow'));
});
