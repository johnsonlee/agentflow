import {staticImageContainer} from './helpers/static-image-container';
import {afterEach,expect,it,vi} from 'vitest';
import * as THREE from 'three';
const encoder=vi.hoisted(()=>({parse:vi.fn()}));
vi.mock('three/addons/exporters/GLTFExporter.js',()=>({GLTFExporter:class{parseAsync(...args:unknown[]){return encoder.parse(...args);}}}));
import {AIR,World,blockId,captureStaticRegion,allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,snapshotOriginalAtlas} from '@craft/textures';
import {bakeStaticColors,buildStaticRegionGlb,validateStaticGlb} from '../src/rendering/export/static-region-glb';
/** Tiny valid framing fixture, not proof of the real exporter, PNG encoding or disk viewing. */
function framed(version='2.0'){const json=new TextEncoder().encode(JSON.stringify({asset:{version}})),size=Math.ceil(json.length/4)*4,bytes=new ArrayBuffer(20+size),view=new DataView(bytes);view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,bytes.byteLength,true);view.setUint32(12,size,true);view.setUint32(16,0x4e4f534a,true);new Uint8Array(bytes,20).fill(32);new Uint8Array(bytes,20,json.length).set(json);return bytes;}
function input(){const w=new World(1),c=w.getChunk(0,0);c.blocks.fill(AIR);c.light.fill(0xf0);w.setBlock(2,40,2,blockId('stone'));w.setBlock(3,40,2,blockId('water'));const captured=captureStaticRegion(w,{min:{x:2,y:40,z:2},size:{x:2,y:1,z:1}});return{region:captured.snapshot,atlas:snapshotOriginalAtlas(buildAtlas(allAtlasTextureNames())),daylight:1};}
afterEach(()=>{encoder.parse.mockReset();vi.restoreAllMocks();});
it('bakes encoded shade/sky/block values with the current app shader formula rather than treating them as RGB',()=>{
 const rgb=bakeStaticColors(new Float32Array([1,0,0,.5,1,0,1,0,1]),1);expect(Array.from(rgb)).toEqual([expect.closeTo(.05),expect.closeTo(.05),expect.closeTo(.05),.5,.5,.5,1,1,1]);
 const dark=bakeStaticColors(new Float32Array([1,1,0]),.5);expect(dark[0]).toBeCloseTo(.05+.95*.5/2.5);expect(dark[0]).toBe(dark[1]);expect(dark[1]).toBe(dark[2]);expect(()=>bakeStaticColors(new Float32Array([NaN,1,0]),1)).toThrow();expect(()=>bakeStaticColors(new Float32Array([1,1,0]),Infinity)).toThrow();
});
it('rejects malformed framing, version, length, chunk order, alignment and asset version',()=>{
 expect(()=>validateStaticGlb(framed())).not.toThrow();for(const offset of [0,4,8,12,16]){const b=framed();new DataView(b).setUint32(offset,1,true);expect(()=>validateStaticGlb(b)).toThrow();}expect(()=>validateStaticGlb(new ArrayBuffer(20))).toThrow();expect(()=>validateStaticGlb(framed('1.0'))).toThrow();
});
it('constructs only a detached static group and disposes its resources on encoder success',async()=>{
 const model=input();const geometry=vi.spyOn(THREE.BufferGeometry.prototype,'dispose'),material=vi.spyOn(THREE.Material.prototype,'dispose'),texture=vi.spyOn(THREE.Texture.prototype,'dispose');let saved:THREE.Group|undefined;
 encoder.parse.mockImplementation((group:THREE.Group,options:unknown)=>{saved=group;expect(options).toEqual({binary:true,onlyVisible:true});expect(group.children.map(c=>c.name)).toEqual(['Static blocks','Static water']);expect(Object.keys(group.userData).sort()).toEqual(['bounds','dimension','excludes','format','units']);for(const owner of ['inventory','agent','chests','slots'])expect(Object.hasOwn(group.userData,owner)).toBe(false);const mesh=group.children[0]as THREE.Mesh;const colors=mesh.geometry.getAttribute('color');expect(colors.getX(0)).toBe(colors.getY(0));expect(colors.getY(0)).toBe(colors.getZ(0));return Promise.resolve(staticImageContainer(model.atlas).bytes);});
 const blob=await buildStaticRegionGlb(model,()=>true,new AbortController().signal);expect(blob.type).toBe('model/gltf-binary');expect(saved?.children).toEqual([]);expect(geometry).toHaveBeenCalledTimes(2);expect(material).toHaveBeenCalledTimes(2);expect(texture).toHaveBeenCalledOnce();
});
it('releases owned resources on abort while an encoder is pending and refuses its late result',async()=>{
 let resolve!:(bytes:ArrayBuffer)=>void;encoder.parse.mockImplementation(()=>new Promise<ArrayBuffer>(r=>{resolve=r;}));const disposed=vi.spyOn(THREE.Texture.prototype,'dispose'),abort=new AbortController(),pending=buildStaticRegionGlb(input(),()=>true,abort.signal);abort.abort();expect(disposed).toHaveBeenCalledOnce();resolve(framed());await expect(pending).rejects.toThrow(/cancelled/);expect(disposed).toHaveBeenCalledOnce();
});
it('cleans up an encoder failure without accepting a partial file',async()=>{
 encoder.parse.mockRejectedValueOnce(Error('encoder failure'));const disposed=vi.spyOn(THREE.Texture.prototype,'dispose');await expect(buildStaticRegionGlb(input(),()=>true,new AbortController().signal)).rejects.toThrow('encoder failure');expect(disposed).toHaveBeenCalledOnce();
});

it('refuses a framed but non-image-tail exporter result and still releases every owned resource',async()=>{
 encoder.parse.mockResolvedValueOnce(framed());const disposed=vi.spyOn(THREE.Texture.prototype,'dispose');await expect(buildStaticRegionGlb(input(),()=>true,new AbortController().signal)).rejects.toThrow();expect(disposed).toHaveBeenCalledOnce();
});
