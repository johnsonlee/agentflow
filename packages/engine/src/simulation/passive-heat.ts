import {AIR, blockId} from '../catalog/blocks';
import {EFFECT_LIMIT, EFFECT_RADIUS} from '../crafting/labeffects';
import {planFluidChanges} from './fluids';
import {CHUNK_SIZE, WORLD_HEIGHT} from '../world/chunk';
import type {BlockEdit, World, WorldCellSnapshot} from '../world/world';

const HEAT = blockId('placed_heat_block');
const ALLOW = blockId('allow'), DENY = blockId('deny');
const MELT = new Map([[blockId('snow'), AIR], [blockId('snowy_grass'), blockId('grass')], [blockId('ice'), blockId('water')]]);
/** Explicit app scheduling, not native cadence, random-tick or torch/light calibration. */
export const PASSIVE_HEAT_INTERVAL = 1;
export const PASSIVE_HEAT_SOURCE_BUDGET = 16;
export const PASSIVE_HEAT_DISCOVERY_BUDGET = 4096;
const OFFSETS: ReadonlyArray<readonly [number,number,number]> = (() => {
  const offsets: [number,number,number,number][] = [];
  for (let y=-EFFECT_RADIUS;y<=EFFECT_RADIUS;y++) for (let z=-EFFECT_RADIUS;z<=EFFECT_RADIUS;z++) for (let x=-EFFECT_RADIUS;x<=EFFECT_RADIUS;x++) {
    const d=x*x+y*y+z*z; if (d<=EFFECT_RADIUS*EFFECT_RADIUS) offsets.push([x,y,z,d]);
  }
  offsets.sort((a,b)=>a[3]-b[3]);
  return offsets.map(([x,y,z])=>Object.freeze([x,y,z] as const));
})();

/** Conservative passive app policy: nearest loaded Allow/Deny below wins, even in Creative.
 * All permission cells join the stale-plan proof; this never generates a column. */
function permitted(world:World,x:number,y:number,z:number,expected:WorldCellSnapshot[]):boolean {
  for (let by=y-1;by>=0;by--) {
    const cell=world.captureCell(x,by,z); if (!cell) return false;
    expected.push(Object.freeze(cell));
    if (cell.id===ALLOW) return true;
    if (cell.id===DENY) return false;
  }
  return true;
}
export interface PassiveHeatPlan {
  readonly edits: ReadonlyArray<readonly [number,number,number,number]>;
  /** One-shot atomic primary conversions; shared World fluid/portal rules may add consequences. */
  commit(lifecycleValid?:()=>boolean):number;
}
/** Existing placement melting remains separate and unchanged. This plan is loaded-only,
 * source-anchored and item-free, for ice/snow arriving beside an already placed Heat Block. */
export function planPassiveHeat(world:World,x:number,y:number,z:number):PassiveHeatPlan|null {
  if (world.blockSourceLeaseBusy || ![x,y,z].every(Number.isSafeInteger)) return null;
  const source=world.captureCell(x,y,z);
  if (!source || source.id!==HEAT || !world.portals.canChange(x,y,z)) return null;
  const expected:WorldCellSnapshot[]=[Object.freeze(source)];
  if (!permitted(world,x,y,z,expected)) return null;
  const edits:BlockEdit[]=[];
  for (const [dx,dy,dz] of OFFSETS) {
    if (edits.length>=EFFECT_LIMIT) break;
    const cell=world.captureCell(x+dx,y+dy,z+dz); if (!cell) continue;
    const to=MELT.get(cell.id); if (to===undefined) continue;
    const permission:WorldCellSnapshot[]=[];
    if (!permitted(world,cell.x,cell.y,cell.z,permission) || !world.portals.canChange(cell.x,cell.y,cell.z)) continue;
    expected.push(Object.freeze(cell),...permission);
    edits.push([cell.x,cell.y,cell.z,to]);
  }
  if (!edits.length) return null;
  // Ice→water can cool neighboring lava. Protect the shared finite expansion too,
  // rather than allowing an authorized primary cell to bypass a protected neighbor.
  const fluid=planFluidChanges(world,edits);
  expected.push(...fluid.snapshots.map(cell=>Object.freeze(cell)));
  for (const [cx,cy,cz] of fluid.edits) {
    if (!permitted(world,cx,cy,cz,expected) || !world.portals.canChange(cx,cy,cz)) return null;
  }
  const detached=Object.freeze(edits.map(e=>Object.freeze([...e] as [number,number,number,number])));
  let used=false;
  return Object.freeze({edits:detached,commit(lifecycleValid:()=>boolean=()=>true):number {
    if (used) return 0; used=true;
    try {
      const valid=()=>lifecycleValid()===true&&fluid.valid();
      if (world.blockSourceLeaseBusy || !valid() || expected.some(cell=>!world.cellUnchanged(cell))) return 0;
      return world.commitBlockBatch(edits,undefined,expected,valid) ? edits.length : 0;
    } catch { return 0; }
  }});
}

interface Discovery {cx:number;cz:number;offset:number;chunk:WorldCellSnapshot['chunk']|null}
/** Per-World, bounded loaded discovery and round-robin heat processing. No saved queue,
 * offline catch-up, RNG, item owners or global terrain scan. Cold discovery may take several passes. */
export class PassiveHeatSystem {
  private readonly sources=new Map<string,readonly [number,number,number]>();
  private readonly discovery=new Map<string,Discovery>();
  private readonly unsubscribe:ReadonlyArray<()=>void>;
  private elapsed=0; private updating=false; private disposed=false;
  constructor(private readonly world:World,private readonly lifecycleValid:()=>boolean=()=>true) {
    const queue=(cx:number,cz:number)=>{
      const key=`${cx},${cz}`;
      if (!this.disposed && world.hasChunk(cx,cz) && !this.discovery.has(key)) this.discovery.set(key,{cx,cz,offset:0,chunk:null});
    };
    for (const [cx,cz] of world.loadedChunkCoordinates()) queue(cx,cz);
    this.unsubscribe=[world.onChunkLoaded(queue),world.onBlockChanged((x,y,z,id)=>{
      if (this.disposed) return;
      const key=`${x},${y},${z}`;
      if (id===HEAT) this.sources.set(key,[x,y,z]); else this.sources.delete(key);
    })];
  }
  private valid():boolean {
    if (this.disposed) return false;
    try { return this.lifecycleValid()===true; } catch { return false; }
  }
  private discover():void {
    let budget=PASSIVE_HEAT_DISCOVERY_BUDGET;
    while (budget>0 && this.discovery.size && this.valid()) {
      const entry=this.discovery.entries().next().value as [string,Discovery]|undefined; if (!entry) break;
      const [key,scan]=entry,anchor=this.world.captureCell(scan.cx*CHUNK_SIZE,0,scan.cz*CHUNK_SIZE);
      if (!anchor) {this.discovery.delete(key);continue;}
      if (scan.chunk!==anchor.chunk) {scan.chunk=anchor.chunk;scan.offset=0;}
      const count=Math.min(budget,CHUNK_SIZE*CHUNK_SIZE*WORLD_HEIGHT-scan.offset);
      for (let n=0;n<count;n++,scan.offset++) {
        const x=scan.cx*CHUNK_SIZE+scan.offset%CHUNK_SIZE;
        const z=scan.cz*CHUNK_SIZE+Math.floor(scan.offset/CHUNK_SIZE)%CHUNK_SIZE;
        const y=Math.floor(scan.offset/(CHUNK_SIZE*CHUNK_SIZE));
        if (this.world.getLoadedBlock(x,y,z)===HEAT) this.sources.set(`${x},${y},${z}`,[x,y,z]);
      }
      budget-=count;
      if (scan.offset===CHUNK_SIZE*CHUNK_SIZE*WORLD_HEIGHT) this.discovery.delete(key);
    }
  }
  update(dt:number):void {
    if (this.updating || this.world.blockSourceLeaseBusy || !Number.isFinite(dt) || dt<=0 || dt>.1 || !this.valid()) return;
    this.elapsed=Math.min(PASSIVE_HEAT_INTERVAL,this.elapsed+dt);
    if (this.elapsed<PASSIVE_HEAT_INTERVAL) return;
    this.elapsed=0;this.updating=true;
    try {
      this.discover();
      const count=Math.min(this.sources.size,PASSIVE_HEAT_SOURCE_BUDGET);
      for (let i=0;i<count && this.valid();i++) {
        const entry=this.sources.entries().next().value as [string,readonly [number,number,number]]|undefined; if (!entry) break;
        const [key,at]=entry;this.sources.delete(key);
        const id=this.world.getLoadedBlock(...at);
        if (id!==undefined && id!==HEAT) continue;
        this.sources.set(key,at); // Unknown/unloaded retries rotate behind other sources.
        if (id===HEAT) planPassiveHeat(this.world,...at)?.commit(()=>this.valid());
      }
    } finally {this.updating=false;}
  }
  dispose():void {
    if (this.disposed) return;this.disposed=true;
    for (const off of this.unsubscribe) off();
    this.sources.clear();this.discovery.clear();
  }
}
