import {expect,it,vi} from 'vitest';
import {AIR,World,Chunk,blockId,captureStaticRegion,meshStaticRegion,meshChunk,type RegionBounds} from '../src';
import {legacyMeshChunk} from './helpers/legacy-mesher-before-static-export';
const uv=()=>[0,1,1,0]as const;
const bounds:RegionBounds={min:{x:2,y:40,z:2},size:{x:2,y:2,z:2}};
function world(){const w=new World(1);for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++){const c=w.getChunk(x,z);c.blocks.fill(AIR);c.light.fill(0xf0);}return w;}
it('preserves every old chunk attribute and index across mixed block geometry and chunk edges',()=>{
 const w=world();const names=['stone','glass','water','oak_fence','oak_slab','torch','composter','brewing_stand','door_wooden_lower_0_0','hay_block_x'];
 names.forEach((name,i)=>w.setBlock(i+1,40,3,blockId(name)));w.setBlock(0,40,3,blockId('oak_fence'));w.setBlock(16,40,3,blockId('stone'));
 const before=legacyMeshChunk(w,0,0,uv),after=meshChunk(w,0,0,uv);for(const kind of ['solid','translucent','liquid']as const)for(const key of ['positions','normals','uvs','colors','indices']as const)expect(after[kind][key]).toEqual(before[kind][key]);
});
it('captures detached immutable cells without loading chunks or changing world state',()=>{
 const w=world();w.setBlock(2,40,2,blockId('stone'));const edits=w.exportEdits(),version=w.blockMutationVersion,count=w.loadedChunkCount(),get=vi.spyOn(w,'getChunk'),source={min:{...bounds.min},size:{...bounds.size}};
 const captured=captureStaticRegion(w,source);source.min.x=999;expect(captured.snapshot.bounds.min.x).toBe(2);expect(Reflect.set(captured.snapshot.ids,'0',42)).toBe(false);expect(Reflect.set(captured.snapshot.bounds.min,'x',123)).toBe(false);expect(captured.current()).toBe(true);meshStaticRegion(captured.snapshot,uv);
 expect(get).not.toHaveBeenCalled();expect(w.exportEdits()).toEqual(edits);expect(w.blockMutationVersion).toBe(version);expect(w.loadedChunkCount()).toBe(count);
});
it('exports crop caps but retains outside fence shape connections through a distinct halo accessor',()=>{
 const w=world();w.setBlock(2,40,2,blockId('oak_fence'));const b={min:{x:2,y:40,z:2},size:{x:1,y:1,z:1}};const alone=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);
 w.setBlock(1,40,2,blockId('stone'));const linked=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(linked.solid.positions.length).toBeGreaterThan(alone.solid.positions.length);expect(Math.min(...linked.solid.positions)).toBeGreaterThanOrEqual(0);expect(Math.max(...linked.solid.positions)).toBeLessThanOrEqual(1);
 w.setBlock(2,40,2,blockId('stone'));const capped=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(capped.solid.indices).toHaveLength(36);
});
it('culls selected shared faces and retains slab/door/water shapes rather than replacing them with cubes',()=>{
 const w=world(),b={min:{x:2,y:40,z:2},size:{x:2,y:1,z:1}};w.setBlock(2,40,2,blockId('stone'));w.setBlock(3,40,2,blockId('stone'));expect(meshStaticRegion(captureStaticRegion(w,b).snapshot,uv).solid.indices).toHaveLength(60);
 w.setBlock(2,40,2,blockId('oak_slab'));w.setBlock(3,40,2,AIR);const slab=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(Math.max(...Array.from(slab.solid.positions).filter((_,i)=>i%3===1))).toBe(.5);
 w.setBlock(2,40,2,blockId('door_wooden_lower_0_0'));w.setBlock(2,41,2,blockId('door_wooden_upper_0_0'));expect(meshStaticRegion(captureStaticRegion(w,b).snapshot,uv).solid.indices).toHaveLength(36);
 w.setBlock(2,40,2,blockId('water'));const water=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(water.liquid.indices.length).toBeGreaterThan(0);expect(water.solid.indices).toHaveLength(0);
});
it('invalidates captures after ABA, light-only change, source lease and unload/reload',()=>{
 const w=world();w.setBlock(2,40,2,blockId('stone'));const a=captureStaticRegion(w,bounds);w.setBlock(2,40,2,blockId('dirt'));w.setBlock(2,40,2,blockId('stone'));expect(a.current()).toBe(false);
 const b=captureStaticRegion(w,bounds),version=w.blockMutationVersion;w.getChunk(0,0).light[Chunk.index(2,40,2)]^=1;expect(w.blockMutationVersion).toBe(version);expect(b.current()).toBe(false);
 const c=captureStaticRegion(w,bounds),lease=w.reserveBlockBatch([[2,40,2,blockId('dirt')]])!;expect(lease).not.toBeNull();expect(c.current()).toBe(false);expect(()=>captureStaticRegion(w,bounds)).toThrow();lease.release();
 const d=captureStaticRegion(w,bounds);w.unloadChunk(0,0);w.getChunk(0,0);expect(d.current()).toBe(false);
});
it('refuses empty, unsupported, unknown, unloaded, nonfinite, oversized and forged captures',()=>{
 const w=world();expect(()=>captureStaticRegion(w,bounds)).toThrow(/at least one/);w.setBlock(2,40,2,blockId('chalkboard_slate'));expect(()=>captureStaticRegion(w,bounds)).toThrow(/cannot be exported/);
 w.getChunk(0,0).blocks[Chunk.index(2,40,2)]=32767;expect(()=>captureStaticRegion(w,bounds)).toThrow(/unknown/);w.setBlock(2,40,2,blockId('stone'));
 for(const size of [0,17,NaN,Infinity,1.5])expect(()=>captureStaticRegion(w,{...bounds,size:{x:size,y:1,z:1}})).toThrow();
 w.unloadChunk(0,0);const count=w.loadedChunkCount();expect(()=>captureStaticRegion(w,bounds)).toThrow(/loaded/);expect(w.loadedChunkCount()).toBe(count);
 const forged=Object.freeze({version:1 as const,bounds,dimension:'overworld'as const,ids:[],lights:[],blocks:1});expect(()=>meshStaticRegion(forged,uv)).toThrow(/captured/);
});

it('caps the crop bottom at the world floor while leaving the legacy chunk floor unchanged',()=>{const w=world();w.setBlock(2,0,2,blockId('stone'));const b={min:{x:2,y:0,z:2},size:{x:1,y:1,z:1}};expect(meshStaticRegion(captureStaticRegion(w,b).snapshot,uv).solid.indices).toHaveLength(36);expect(meshChunk(w,0,0,uv).solid.indices).toHaveLength(30);});

it('uses the halo for liquid height while emitting an explicit selected top cut face',()=>{const w=world(),b={min:{x:2,y:40,z:2},size:{x:1,y:1,z:1}};w.setBlock(2,40,2,blockId('water'));w.setBlock(2,41,2,blockId('water'));const cut=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(Math.max(...Array.from(cut.liquid.positions).filter((_,i)=>i%3===1))).toBe(1);w.setBlock(2,41,2,AIR);const surface=meshStaticRegion(captureStaticRegion(w,b).snapshot,uv);expect(Math.max(...Array.from(surface.liquid.positions).filter((_,i)=>i%3===1))).toBe(.875);});
