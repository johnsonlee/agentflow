import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,generateTile,TILE_NAMES,hasItemTile,parseLocalTexturePack} from '../src';
const baseline=JSON.parse(readFileSync(new URL('../../engine/test/fixtures/chainmail-base-590.json',import.meta.url),'utf8'));
const rgba=JSON.parse(readFileSync(new URL('./fixtures/chainmail-base-590-rgba.json',import.meta.url),'utf8'));
const key='item_chainmail_chestplate';
it('appends one original item sprite after all936 default tilebytes/UVs and the existing345physical names',()=>{
 const names=allAtlasTextureNames(),atlas=buildAtlas(names),old=buildAtlas(baseline.atlas);expect(names).toHaveLength(937);expect(names.slice(0,936)).toEqual(baseline.atlas);expect(names[936]).toBe(key);expect(TILE_NAMES).toHaveLength(346);expect(TILE_NAMES[345]).toBe(key);
 for(const name of baseline.atlas){expect(createHash('sha256').update(generateTile(name)).digest('hex')).toBe(rgba.hashes[name]);expect(atlas.uv(name)).toEqual(old.uv(name));expect(atlas.tilePixels(name)).toEqual(old.tilePixels(name));}
 const pixels=generateTile(key);expect(pixels).toHaveLength(1024);expect(hasItemTile(key)).toBe(true);expect(pixels).toEqual(generateTile(key));expect([...pixels].some((n,i)=>i%4===3&&n===0)).toBe(true);expect([...pixels].some((n,i)=>i%4===3&&n===255)).toBe(true);expect(pixels).not.toEqual(generateTile('item_iron_chestplate'));expect(pixels).not.toEqual(generateTile('item_leather_chestplate'));expect([atlas.width,atlas.height]).toEqual([old.width,old.height]);
});
it('old936-key custom packs fall back only for the new icon and explicit override does not alter Iron',async()=>{
 const names=allAtlasTextureNames(),data=new TextEncoder().encode(JSON.stringify({version:1,name:'Generated app old936',tiles:baseline.atlas.map((k:string)=>({key:k,width:16,height:16,rgbaBase64:Buffer.from(generateTile(k)).toString('base64')}))}));const pack=await parseLocalTexturePack(data,names),atlas=buildAtlas(names,pack.tiles);expect(atlas.report.directAppliedKeys).toEqual(baseline.atlas);expect(atlas.report.fallbackKeys).toEqual([key]);const pixels=new Uint8ClampedArray(1024);pixels.fill(71);const override=buildAtlas(names,new Map([[key,{width:16,height:16,rgba:pixels}]]));expect(override.tilePixels(key)).toEqual(pixels);expect(override.tilePixels('item_iron_chestplate')).toEqual(generateTile('item_iron_chestplate'));
});
