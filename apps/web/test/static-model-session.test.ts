import {afterEach,expect,it,vi} from 'vitest';
import {AIR,World,blockId,captureStaticRegion,type RegionBounds} from '@craft/engine';
import {buildAtlas,snapshotOriginalAtlas} from '@craft/textures';
import {allAtlasTextureNames} from '@craft/engine';
import {ModelExportSession,type ModelExportServices} from '../src/rendering/export/model-export-session';
const bounds:RegionBounds={min:{x:2,y:40,z:2},size:{x:1,y:1,z:1}};
function setup(){
 const world=new World(1),chunk=world.getChunk(0,0);chunk.blocks.fill(AIR);chunk.light.fill(0xf0);world.setBlock(2,40,2,blockId('stone'));let screen=true,source=true;
 const captured=captureStaticRegion(world,bounds),input={region:captured.snapshot,atlas:snapshotOriginalAtlas(buildAtlas(allAtlasTextureNames())),daylight:1},blob=new Blob(['a'.repeat(24)],{type:'model/gltf-binary'}),cleaned=vi.fn();
 const build=vi.fn(async()=>blob),download:ModelExportServices['download']=vi.fn((_blob:Blob,_name:string,current:()=>boolean=()=>true,onDisposed:()=>void=()=>{})=>{if(!current())throw Error('stale download');return()=>{cleaned();onDisposed();};});
 const services:ModelExportServices={prepare:vi.fn(()=>({input,current:()=>source&&captured.current()})),build,download},session=new ModelExportSession(services,()=>screen);
 return{world,blob,input,session,services,build,download,cleaned,setScreen:(v:boolean)=>{screen=v;},setSource:(v:boolean)=>{source=v;}};
}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('prepares without a download and only an explicit valid download obtains an owned URL cleanup',async()=>{
 const s=setup(),before=s.world.exportEdits(),version=s.world.blockMutationVersion;await s.session.prepare(bounds);expect(s.session.ready).toBe(true);expect(s.download).not.toHaveBeenCalled();expect(()=>s.session.download('../unsafe')).toThrow();expect(s.download).not.toHaveBeenCalled();s.session.download('My_build');expect(s.download).toHaveBeenCalledWith(s.blob,'My_build.glb',expect.any(Function),expect.any(Function));expect(s.world.exportEdits()).toEqual(before);expect(s.world.blockMutationVersion).toBe(version);s.session.dispose();expect(s.cleaned).toHaveBeenCalledOnce();expect(s.session.phase).toBe('disposed');
});
it('cancels an in-flight result and refuses late success without download or replay',async()=>{
 const s=setup();let resolve!:(blob:Blob)=>void;s.build.mockImplementationOnce(()=>new Promise<Blob>(r=>{resolve=r;}));const pending=s.session.prepare(bounds);s.session.dispose();await expect(pending).rejects.toThrow(/cancelled/);resolve(s.blob);await Promise.resolve();expect(s.session.phase).toBe('disposed');expect(s.session.ready).toBe(false);expect(s.download).not.toHaveBeenCalled();expect(s.build).toHaveBeenCalledOnce();
});
it('a replacement preparation cannot be overwritten by its older completion',async()=>{
 const s=setup();let resolve!:(blob:Blob)=>void;s.build.mockImplementationOnce(()=>new Promise<Blob>(r=>{resolve=r;}));const old=s.session.prepare(bounds);const fresh=s.session.prepare(bounds);await expect(old).rejects.toThrow();await fresh;resolve(s.blob);await Promise.resolve();expect(s.session.ready).toBe(true);expect(s.download).not.toHaveBeenCalled();s.session.dispose();
});
it('refuses source/screen/realm-lifecycle changes after encoding and before download',async()=>{
 const s=setup();await s.session.prepare(bounds);s.setSource(false);expect(()=>s.session.download('build')).toThrow(/current/);expect(s.download).not.toHaveBeenCalled();s.setSource(true);s.setScreen(false);expect(s.session.ready).toBe(false);s.session.dispose();
});
it('bounds a stalled encoder and does not auto-retry or keep the session preparing forever',async()=>{
 vi.useFakeTimers();const s=setup();s.build.mockImplementationOnce(()=>new Promise<Blob>(()=>{}));const pending=s.session.prepare(bounds);const refused=expect(pending).rejects.toThrow(/30 seconds/);await vi.advanceTimersByTimeAsync(30000);await refused;expect(s.session.phase).toBe('idle');expect(s.download).not.toHaveBeenCalled();expect(s.build).toHaveBeenCalledOnce();expect(vi.getTimerCount()).toBe(0);
});
it('preserves codec/download faults and rejects invalid codec output',async()=>{
 const s=setup();s.build.mockRejectedValueOnce(Error('codec rejected'));await expect(s.session.prepare(bounds)).rejects.toThrow('codec rejected');expect(s.session.phase).toBe('idle');s.build.mockResolvedValueOnce(new Blob(['bad'],{type:'text/plain'}));await expect(s.session.prepare(bounds)).rejects.toThrow(/invalid/);await s.session.prepare(bounds);s.services.download=()=>{throw Error('download denied');};expect(()=>s.session.download('build')).toThrow('download denied');s.session.dispose();
});
