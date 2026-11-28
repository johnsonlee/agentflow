import {allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,type TextureAtlas,type UvRect} from './atlas';
export interface OriginalAtlasSnapshot {readonly width:number;readonly height:number;readonly rgba:readonly number[];readonly uvs:Readonly<Record<string,UvRect>>}
const originalSnapshots=new WeakSet<object>();
/** Only the original procedural source is exported; a pack report alone is no rights grant. */
export function snapshotOriginalAtlas(atlas:TextureAtlas):OriginalAtlasSnapshot {
 const names=allAtlasTextureNames(),original=buildAtlas(names);
 if(atlas.report.appliedKeys.length||atlas.report.source32Count||atlas.width!==original.width||atlas.height!==original.height||atlas.tileSize!==16||atlas.data.length!==original.data.length||atlas.data.some((value,i)=>value!==original.data[i]))throw Error('Choose the default app textures before exporting a 3D model. Other texture packs are not included.');
 const uvs:Record<string,UvRect>=Object.create(null);
 for(const name of names){const actual=atlas.uv(name),expected=original.uv(name);if(actual.some((value,i)=>value!==expected[i]))throw Error('The texture layout changed. Retry with the default app textures.');uvs[name]=Object.freeze([expected[0],expected[1],expected[2],expected[3]]as const);}
 const snapshot=Object.freeze({width:original.width,height:original.height,rgba:Object.freeze(Array.from(original.data)),uvs:Object.freeze(uvs)});originalSnapshots.add(snapshot);return snapshot;
}
export function requireOriginalAtlas(snapshot:OriginalAtlasSnapshot):void {if(!originalSnapshots.has(snapshot))throw Error('A detached original app atlas is required.');}
export function originalAtlasUV(snapshot:OriginalAtlasSnapshot,name:string):UvRect {requireOriginalAtlas(snapshot);const uv=snapshot.uvs[name];if(!uv)throw Error('The block references an unavailable original texture.');return uv;}
