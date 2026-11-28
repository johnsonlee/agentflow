import {validateRegionBounds,type RegionBounds} from '@craft/engine';
import {ModelExportSession,type ModelExportServices} from '../rendering/export/model-export-session';
export interface ModelExportScreenOptions {initial:RegionBounds;current():boolean;services:ModelExportServices;onClose():void}
/** A separate paused-world dialog; native form/Tab/pan behavior stays intact. */
export function showModelExport(container:HTMLElement,options:ModelExportScreenOptions):()=>void {
 const root=document.createElement('div');root.className='screen model-export-screen';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Export 3D model');
 const panel=document.createElement('form');panel.className='panel model-export-panel';const title=document.createElement('h2');title.textContent='Export 3D model';
 const explanation=document.createElement('p');explanation.textContent='A static model of blocks in this region, using original app textures. Actors, chest contents and editable world data are not included. This file does not load a structure back into the game.';
 const grid=document.createElement('div');grid.className='model-export-bounds';const fields=new Map<string,HTMLInputElement>();
 for(const kind of ['Minimum','Size']as const)for(const axis of ['x','y','z']as const){const label=document.createElement('label');label.textContent=kind+' '+axis.toUpperCase();const input=document.createElement('input');input.type='number';input.step='1';input.required=true;input.value=String(kind==='Minimum'?options.initial.min[axis]:options.initial.size[axis]);if(kind==='Size'){input.min='1';input.max='16';}input.setAttribute('aria-label',label.textContent);label.appendChild(input);grid.appendChild(label);fields.set(kind+axis,input);}
 const fileLabel=document.createElement('label');fileLabel.textContent='File name';const file=document.createElement('input');file.value='my-build';file.maxLength=64;file.required=true;file.pattern='[A-Za-z0-9_-]{1,64}';file.setAttribute('aria-label','Model file name');fileLabel.appendChild(file);
 const preview=document.createElement('p');preview.className='model-export-preview';preview.setAttribute('aria-label','Region bounds preview');
 const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');const actions=document.createElement('div');actions.className='model-export-actions';
 const prepare=document.createElement('button');prepare.type='submit';prepare.className='mc-button primary';prepare.textContent='Prepare model';
 const download=document.createElement('button');download.type='button';download.className='mc-button';download.textContent='Download GLB';download.disabled=true;
 const back=document.createElement('button');back.type='button';back.className='mc-button';back.textContent='Back to game menu';const heading=document.createElement('div');heading.className='model-export-heading';heading.append(title,back);actions.append(prepare,download);panel.append(heading,explanation,grid,fileLabel,preview,actions,status);root.appendChild(panel);container.appendChild(root);
 let disposed=false,busy=false;const listeners:Array<()=>void>=[];const current=()=>!disposed&&root.isConnected&&options.current();const session=new ModelExportSession(options.services,current);
 const listen=(target:EventTarget,type:string,fn:(e:Event)=>void)=>{target.addEventListener(type,fn);listeners.push(()=>target.removeEventListener(type,fn));};
 const bounds=():RegionBounds=>{const value=(kind:string,axis:string)=>{const raw=fields.get(kind+axis)!.value;if(!raw.trim())throw Error('Complete every region coordinate and size.');return Number(raw);};return validateRegionBounds({min:{x:value('Minimum','x'),y:value('Minimum','y'),z:value('Minimum','z')},size:{x:value('Size','x'),y:value('Size','y'),z:value('Size','z')}});};
 const setBusy=(value:boolean)=>{busy=value;for(const input of fields.values())input.disabled=value;file.disabled=value;prepare.disabled=value;download.disabled=value||!session.ready;};
 const update=()=>{session.reset();download.disabled=true;status.textContent='';try{const b=bounds();preview.textContent=`Region: X ${b.min.x}–${b.min.x+b.size.x-1}, Y ${b.min.y}–${b.min.y+b.size.y-1}, Z ${b.min.z}–${b.min.z+b.size.z-1}. ${b.size.x} × ${b.size.y} × ${b.size.z} cells; each size can be 1–16.`;}catch(error){preview.textContent=error instanceof Error?error.message:'Choose valid region bounds.';}};
 const dispose=()=>{if(disposed)return;disposed=true;session.dispose();observer?.disconnect();for(const remove of listeners)remove();root.remove();};
 const close=()=>{if(disposed)return;dispose();options.onClose();};
 const observer=typeof MutationObserver==='undefined'?null:new MutationObserver(()=>{if(!root.isConnected)dispose();});observer?.observe(container,{childList:true});
 listen(window,'pagehide',dispose);listen(root,'keydown',event=>{event.stopPropagation();if((event as KeyboardEvent).key==='Escape'){event.preventDefault();close();}});
 for(const type of ['keyup','pointerdown','pointerup','click'])listen(root,type,event=>event.stopPropagation());
 listen(panel,'input',()=>{if(!busy&&current())update();});
 listen(panel,'submit',event=>{event.preventDefault();event.stopPropagation();if(busy||!current())return;let chosen:RegionBounds;try{chosen=bounds();}catch(error){status.textContent=error instanceof Error?error.message:'Choose valid bounds.';return;}
  setBusy(true);status.textContent='Preparing a static block model…';void session.prepare(chosen).then(result=>{if(current())status.textContent=`Ready: ${result.blocks} blocks. Download GLB to save the model on this device.`;}).catch(error=>{if(current())status.textContent=error instanceof Error?error.message:'The model could not be prepared.';}).finally(()=>{if(current())setBusy(false);});
 });
 listen(download,'click',()=>{if(!current()||busy)return;try{session.download(file.value);status.textContent='Download requested. Keep the downloaded GLB file before leaving.';}catch(error){status.textContent=error instanceof Error?error.message:'The download could not start.';download.disabled=!session.ready;}});
 listen(back,'click',close);update();fields.get('Minimumx')!.focus();return dispose;
}
