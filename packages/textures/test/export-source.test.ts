import {expect,it} from 'vitest';
import {allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,snapshotOriginalAtlas,originalAtlasUV,type SourceTile} from '../src';
it('copies original raster and immutable UVs without changing packer/source pixels',()=>{
 const atlas=buildAtlas(allAtlasTextureNames()),before=atlas.data.slice(),captured=snapshotOriginalAtlas(atlas),name=allAtlasTextureNames()[0],uv=atlas.uv(name);
 expect(captured.rgba).toEqual(Array.from(before));expect(originalAtlasUV(captured,name)).toEqual(uv);expect(Reflect.set(captured.rgba,'0',123)).toBe(false);expect(Reflect.set(captured.uvs[name],'0',.9)).toBe(false);
 atlas.data[0]^=255;expect(captured.rgba[0]).toBe(before[0]);expect(()=>snapshotOriginalAtlas(atlas)).toThrow(/default/);expect(()=>originalAtlasUV(captured,'unknown-export-texture')).toThrow();
});
it('refuses real overriding texture packs even when their raster is small and never changes the active atlas',()=>{
 const name=allAtlasTextureNames()[0],rgba=new Uint8ClampedArray(1024);rgba.fill(255);const atlas=buildAtlas(allAtlasTextureNames(),new Map<string,SourceTile>([[name,{width:16,height:16,rgba}]]));const before=atlas.data.slice();expect(()=>snapshotOriginalAtlas(atlas)).toThrow(/default/);expect(atlas.data).toEqual(before);expect(atlas.report.appliedKeys).toContain(name);
});
