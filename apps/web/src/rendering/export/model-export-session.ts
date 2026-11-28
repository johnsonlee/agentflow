import type {RegionBounds} from '@craft/engine';
import {downloadBlob} from '../../platform/download';
import type {StaticModelInput} from './static-region-glb';
export interface PreparedStaticModel {readonly input:StaticModelInput;current():boolean}
export interface ModelExportServices {
 prepare(bounds:RegionBounds):PreparedStaticModel;
 build(input:StaticModelInput,current:()=>boolean,signal:AbortSignal):Promise<Blob>;
 download:typeof downloadBlob;
}
export const defaultModelBuilder:ModelExportServices['build']=async(input,current,signal)=>{
 if(!current()||signal.aborted)throw Error('Model export cancelled.');const codec=await import('./static-region-glb');if(!current()||signal.aborted)throw Error('Model export cancelled.');return codec.buildStaticRegionGlb(input,current,signal);
};
/** Screen-owned generation, result and URLs; no implicit download or retry. */
export class ModelExportSession {
 private generation=0;private disposed=false;private abort:AbortController|null=null;
 private result:{blob:Blob;current:()=>boolean}|null=null;private phaseValue:'idle'|'preparing'|'ready'|'disposed'='idle';
 private readonly downloads=new Set<()=>void>();
 constructor(private readonly services:ModelExportServices,private readonly screenCurrent:()=>boolean){}
 get phase():typeof this.phaseValue{return this.phaseValue;}
 get ready():boolean{return this.phaseValue==='ready'&&!!this.result?.current();}
 reset():void {
  this.generation++;this.abort?.abort();this.abort=null;this.result=null;
  for(const cleanup of this.downloads)cleanup();this.downloads.clear();if(!this.disposed)this.phaseValue='idle';
 }
 async prepare(bounds:RegionBounds):Promise<{blocks:number}> {
  if(this.disposed||!this.screenCurrent())throw Error('The model export screen is no longer current.');this.reset();const generation=this.generation,abort=new AbortController();this.abort=abort;this.phaseValue='preparing';
  let timer:ReturnType<typeof setTimeout>|undefined,rejectAbort:((reason:Error)=>void)|undefined;
  const onAbort=()=>rejectAbort?.(Error('Model preparation was cancelled or exceeded 30 seconds.'));
  try{
   const prepared=this.services.prepare(bounds),current=()=>!this.disposed&&this.generation===generation&&!abort.signal.aborted&&this.screenCurrent()&&prepared.current();
   if(!current())throw Error('The selected world changed. Retry.');
   const cancelled=new Promise<never>((_,reject)=>{rejectAbort=reject;abort.signal.addEventListener('abort',onAbort,{once:true});});
   timer=setTimeout(()=>abort.abort(),30000);
   const blob=await Promise.race([this.services.build(prepared.input,current,abort.signal),cancelled]);
   if(!current())throw Error('The selected world changed. Retry.');if(blob.type!=='model/gltf-binary'||blob.size<20||blob.size>16*1024*1024)throw Error('The model file is invalid or exceeds the 16 MiB app limit.');
   this.result={blob,current};this.phaseValue='ready';return{blocks:prepared.input.region.blocks};
  }catch(error){if(this.generation===generation)this.reset();throw error;}
  finally{if(timer!==undefined)clearTimeout(timer);abort.signal.removeEventListener('abort',onAbort);rejectAbort=undefined;}
 }
 download(name:string):void {
  const result=this.result;if(!result||!this.ready)throw Error('Prepare a current model before downloading.');
  const safe=name.trim();if(!/^[a-zA-Z0-9_-]{1,64}$/.test(safe))throw Error('Use 1 to 64 letters, numbers, underscores or hyphens for the file name.');
  let cleanup:(()=>void)|undefined,ended=false;
  const disposed=()=>{ended=true;if(cleanup)this.downloads.delete(cleanup);};
  try{cleanup=this.services.download(result.blob,safe+'.glb',result.current,disposed);}catch(error){if(!result.current())throw Error('The model export was cancelled.');throw error;}
  if(!result.current()){cleanup();throw Error('The model export was cancelled.');}if(!ended)this.downloads.add(cleanup);
 }
 dispose():void {if(this.disposed)return;this.disposed=true;this.reset();this.phaseValue='disposed';}
}
export {downloadBlob};
