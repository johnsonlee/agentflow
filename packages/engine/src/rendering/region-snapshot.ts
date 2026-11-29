import {AIR,isKnownBlockId,tryBlockById} from '../catalog/blocks';
import {WORLD_BORDER} from '../core/math';
import {WORLD_HEIGHT,Chunk,toLocalCoord} from '../world/chunk';
import type {World,WorldCellSnapshot} from '../world/world';

export interface RegionBounds {readonly min:{readonly x:number;readonly y:number;readonly z:number};readonly size:{readonly x:number;readonly y:number;readonly z:number}}
export interface StaticRegionSnapshot {
 readonly version:1;readonly bounds:RegionBounds;readonly dimension:'overworld'|'nether';
 /** Frozen detached halo arrays; no World, Chunk, station contents or other owner. */
 readonly ids:readonly number[];readonly lights:readonly number[];readonly blocks:number;
}
export interface StaticRegionCapture {readonly snapshot:StaticRegionSnapshot;current():boolean}
const snapshots=new WeakSet<object>();
export function validateRegionBounds(raw:RegionBounds):RegionBounds {
 const min={...raw?.min},size={...raw?.size};
 if(![min.x,min.y,min.z,size.x,size.y,size.z].every(Number.isSafeInteger)||![size.x,size.y,size.z].every(n=>n>=1&&n<=16)||size.x*size.y*size.z>4096||min.y<0||min.y+size.y>WORLD_HEIGHT||Math.abs(min.x)>WORLD_BORDER||Math.abs(min.z)>WORLD_BORDER||Math.abs(min.x+size.x-1)>WORLD_BORDER||Math.abs(min.z+size.z-1)>WORLD_BORDER)throw Error('Choose whole-number bounds inside the world, with each size from 1 to 16.');
 return Object.freeze({min:Object.freeze(min),size:Object.freeze(size)});
}
/** Copies only already-loaded cells. It never generates, reserves, commits, or saves. */
export function captureStaticRegion(world:World,raw:RegionBounds):StaticRegionCapture {
 const bounds=validateRegionBounds(raw),version=world.blockMutationVersion,dimension=world.dimension,ids:number[]=[],lights:number[]=[],cells:Array<{cell:WorldCellSnapshot;light:number}>=[];let blocks=0;
 const available=()=>!world.blockSourceLeaseBusy&&!world.composters.busy;
 if(!available())throw Error('The world is being updated. Retry after the current action.');
 for(let y=-1;y<=bounds.size.y;y++)for(let z=-1;z<=bounds.size.z;z++)for(let x=-1;x<=bounds.size.x;x++){
  const wx=bounds.min.x+x,wy=bounds.min.y+y,wz=bounds.min.z+z;
  if(wy<0||wy>=WORLD_HEIGHT){ids.push(AIR);lights.push(wy<0?0:0xf0);continue;}
  const cell=world.captureCell(wx,wy,wz);if(!cell)throw Error('The selected region and its neighboring cells must already be loaded. Move closer or choose a smaller region.');
  if(!isKnownBlockId(cell.id))throw Error('The region contains an unknown block.');
  const light=cell.chunk.light[Chunk.index(toLocalCoord(wx),wy,toLocalCoord(wz))];if(!Number.isSafeInteger(light)||light<0||light>255)throw Error('The region has unreadable lighting.');
  const selected=x>=0&&x<bounds.size.x&&y>=0&&y<bounds.size.y&&z>=0&&z<bounds.size.z;
  if(selected&&cell.id!==AIR){if(tryBlockById(cell.id)?.shape==='none')throw Error('This region contains a block that cannot be exported, such as a Chalkboard. Choose a region without it.');blocks++;}
  ids.push(cell.id);lights.push(light);cells.push({cell,light});
 }
 if(!blocks)throw Error('Choose a region containing at least one block.');
 const current=()=>available()&&world.dimension===dimension&&world.blockMutationVersion===version&&cells.every(({cell,light})=>world.cellUnchanged(cell)&&cell.chunk.light[Chunk.index(toLocalCoord(cell.x),cell.y,toLocalCoord(cell.z))]===light);
 if(!current())throw Error('The region changed while it was being captured. Retry.');
 const snapshot:StaticRegionSnapshot=Object.freeze({version:1,bounds,dimension,ids:Object.freeze(ids),lights:Object.freeze(lights),blocks});snapshots.add(snapshot);
 return Object.freeze({snapshot,current});
}
export function requireStaticRegion(snapshot:StaticRegionSnapshot):void {if(!snapshots.has(snapshot))throw Error('A detached captured region is required.');}
/** The halo preserves shape/connection context even at the crop boundary. */
export function regionShapeCell(s:StaticRegionSnapshot,x:number,y:number,z:number):number {
 const d=s.bounds.size;if(x< -1||x>d.x||y< -1||y>d.y||z< -1||z>d.z)return AIR;
 return s.ids[((y+1)*(d.z+2)+(z+1))*(d.x+2)+(x+1)];
}
/** Crop faces are explicit cut surfaces; outside geometry cannot occlude them. */
export function regionOcclusionCell(s:StaticRegionSnapshot,x:number,y:number,z:number):number {const d=s.bounds.size;return x<0||x>=d.x||y<0||y>=d.y||z<0||z>=d.z?AIR:regionShapeCell(s,x,y,z);}
export function regionPackedLight(s:StaticRegionSnapshot,x:number,y:number,z:number):number {
 const d=s.bounds.size;if(x< -1||x>d.x||y< -1||y>d.y||z< -1||z>d.z)throw Error('Light lookup is outside the captured halo.');
 return s.lights[((y+1)*(d.z+2)+(z+1))*(d.x+2)+(x+1)];
}
