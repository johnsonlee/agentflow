import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookScreen,type BookScreenServices} from '../src/ui/bookScreen';
import {ChatReadAloud} from '../src/ui/chat-read-aloud';
import {BOOK_SPEECH_KEY,type ChatSpeechPort,type ChatSpeechCallbacks,type ChatSpeechRate} from '../src/ui/chat-speech';
import {itemId,type ItemStack,type BookPhotoPage} from '@craft/engine';
import type {BookPdfServices,BookPdfResult} from '../src/assessment/book-export';
import type {ChatStorage} from '../src/ui/chat-text-size';
const pendingPhoto=vi.hoisted(()=>({value:null as Promise<BookPhotoPage>|null}));
vi.mock('../src/ui/bookPhotoPicker',()=>({prepareBookPhoto:()=>pendingPhoto.value}));
/** Explicit fixture geometry/focus/events only, not actual browser layout, keyboard,
 * accessibility, audio or native pointer simulation. */
type EditorDirection='forward'|'backward'|'none';
type CellDocument={activeElement:Cell|null};
class Cell extends EventTarget{
 hidden=false;tabIndex=-1;type='';children:Cell[]=[];parent:Cell|null=null;className='';textContent='';disabled=false;maxLength=0;src='';alt='';attrs:Record<string,string>={};
 scrollTop=0;scrollLeft=0;selectionStart:number|null;selectionEnd:number|null;selectionDirection:EditorDirection|null;
 readonly tagName:string;private textValue='';lastFocusOptions:{preventScroll?:boolean}|null=null;
 constructor(tag='div',private readonly owner:CellDocument={activeElement:null}){super();this.tagName=tag.toUpperCase();const editor=this.tagName==='INPUT'||this.tagName==='TEXTAREA';this.selectionStart=editor?0:null;this.selectionEnd=editor?0:null;this.selectionDirection=editor?'none':null;}
 get value():string{return this.textValue;}
 set value(value:string){if(value===this.textValue)return;this.textValue=value;if(this.selectionStart!==null){this.selectionStart=value.length;this.selectionEnd=value.length;this.selectionDirection='none';}}
 contains(node:Cell|null):boolean{return node!==null&&(this===node||this.children.some(child=>child.contains(node)));}
 private detach(node:Cell):void{if(node.parent)node.parent.children=node.parent.children.filter(child=>child!==node);node.parent=null;}
 append(...nodes:Cell[]):void{for(const node of nodes){this.detach(node);node.parent=this;this.children.push(node);}}
 appendChild(node:Cell):Cell{this.append(node);return node;}
 prepend(node:Cell):void{this.detach(node);node.parent=this;this.children.unshift(node);}
 replaceChildren(...nodes:Cell[]):void{if(this.children.some(child=>child.contains(this.owner.activeElement)))this.owner.activeElement=null;for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);}
 setAttribute(name:string,value:string):void{if(name==='class')this.className=value;else this.attrs[name]=value;}
 getAttribute(name:string):string|null{if(name==='class')return this.className||null;return Object.prototype.hasOwnProperty.call(this.attrs,name)?this.attrs[name]:null;}
 private matches(selector:string):boolean{
  const attribute=/^\[([\w-]+)(?:=["']([^"']*)["'])?\]$/.exec(selector);
  if(attribute){const value=this.getAttribute(attribute[1]);return value!==null&&(attribute[2]===undefined||value===attribute[2]);}
  const element=/^([a-z][\w-]*)?(?:\.([\w-]+))?$/i.exec(selector);
  if(!element||!element[0])throw Error('Unsupported test DOM selector: '+selector);
  return(!element[1]||this.tagName===element[1].toUpperCase())&&(!element[2]||this.className.split(/\s+/).includes(element[2]));
 }
 querySelectorAll(selector:string):Cell[]{const selectors=selector.split(',').map(part=>part.trim()),found:Cell[]=[];const walk=(node:Cell)=>{for(const child of node.children){if(selectors.some(part=>child.matches(part)))found.push(child);walk(child);}};walk(this);return found;}
 querySelector(selector:string):Cell|null{return this.querySelectorAll(selector)[0]??null;}
 setSelectionRange(start:number,end:number,direction:EditorDirection='none'):void{if(this.selectionStart===null)throw new DOMException('Not a text editor','InvalidStateError');const last=Math.min(end>>>0,this.value.length);this.selectionStart=Math.min(start>>>0,last);this.selectionEnd=last;this.selectionDirection=direction;}
 // No layout engine: track focus/options and scroll state without claiming native scroll/viewport behavior.
 focus(options:{preventScroll?:boolean}={}):void{if(this.disabled||this.owner.activeElement===this)return;const old=this.owner.activeElement;this.owner.activeElement=null;old?.dispatchEvent(new Event('blur'));this.owner.activeElement=this;this.lastFocusOptions={...options};}
 remove():void{this.detach(this);}
 click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
}


class Doc extends EventTarget {activeElement:Cell|null=null;visibilityState='visible';createElement(tag:string){return new Cell(tag,this);}}
class Speech implements ChatSpeechPort {
 list=[{key:'local',name:'Local',lang:'en'}];flags={pending:false,speaking:false,paused:false};calls:string[]=[];watchers=new Set<()=>void>();
 rows:Array<{text:string;rate:ChatSpeechRate;events:ChatSpeechCallbacks}>=[];
 voices(){return this.list;}state(){return{...this.flags};}
 speak(text:string,_voice:string,rate:ChatSpeechRate,events:ChatSpeechCallbacks){this.calls.push('speak');this.rows.push({text,rate,events});this.flags.pending=true;return()=>{};}
 pause(){this.calls.push('pause');this.flags.paused=true;}resume(){this.calls.push('resume');this.flags.paused=false;}
 cancel(){this.calls.push('cancel');this.flags={pending:false,speaking:false,paused:this.flags.paused};this.rows.at(-1)?.events.error('canceled');}
 subscribeVoices(listener:()=>void){this.watchers.add(listener);return()=>{this.watchers.delete(listener);};}
}
let doc:Doc,windowEvents:EventTarget;
const walk=(root:Cell):Cell[]=>[root,...root.children.flatMap(walk)];
const named=(root:Cell,label:string)=>(walk(root).find(node=>node.getAttribute('aria-label')===label)??walk(root).find(node=>node.textContent===label))!;
const trigger=(node:Cell,type:string)=>node.dispatchEvent(new Event(type,{bubbles:true,cancelable:true}));
const result=():BookPdfResult=>({blob:new Blob(['UI-only mock, not PDF bytes']),pages:1,logicalPages:1,rasterTextRuns:0,convertedPhotos:0});
function setup(storage:ChatStorage=()=>({getItem:()=>null,setItem:()=>{}}),port=new Speech()){
 const root=doc.createElement('div'),commit=vi.fn<BookScreenServices['commit']>(()=>({ok:true})),photos=vi.fn(()=>[{id:'photo',dataUrl:'data:image/jpeg;base64,/9j/2Q==',caption:'Portfolio caption',takenAt:'2026-01-01T00:00:00Z'}]);let current=true;let currentHook:(()=>void)|null=null;
 const build=vi.fn<BookPdfServices['build']>(async()=>result()),download=vi.fn<BookPdfServices['download']>(()=>()=>{});const pdf:BookPdfServices={build,download};let screen:BookScreen;
 screen=new BookScreen(root as unknown as HTMLElement,()=>{if(screen.userClose())screen.hide();},{photos,current:()=>{const hook=currentHook;currentHook=null;hook?.();return current;},exportCurrent:()=>true,commit},pdf,port,storage);
 const source:ItemStack={id:itemId('book_and_quill'),count:1,book:{pages:['Page one 👩‍🔬','Hidden page'],photoPages:{version:1,entries:[{page:0,dataUrl:'data:image/jpeg;base64,/9j/2Q==',caption:'Excluded caption',takenAt:'2026-01-01T00:00:00Z',sourcePhotoId:'old',width:480,height:360}]}}};screen.show(source);
 return{root,screen,source,port,commit,photos,pdf,build,download,node:(label:string)=>named(root,label),setCurrent:(value:boolean)=>{current=value;},onCurrent:(hook:()=>void)=>{currentHook=hook;}};
}
function choose(s:ReturnType<typeof setup>){const voice=s.node('Local reading voice');voice.value='local';trigger(voice,'change');}
function read(s:ReturnType<typeof setup>){const button=s.node('Read page text');button.focus();button.click();}
beforeEach(()=>{doc=new Doc();windowEvents=new EventTarget();vi.stubGlobal('document',doc);vi.stubGlobal('window',windowEvents);});
afterEach(()=>{pendingPhoto.value=null;vi.unstubAllGlobals();vi.restoreAllMocks();});
it('reads only currently mounted unsaved page body and never commits, exports, selects photos or mutates the source',()=>{
 const s=setup(),before=JSON.stringify(s.source),editor=s.node('Book page');editor.value='Visible <speak>raw</speak> 相片';trigger(editor,'input');choose(s);expect(s.port.calls).toEqual([]);read(s);
 expect(s.port.rows[0].text).toBe('Visible <speak>raw</speak> 相片');expect(s.port.rows[0].text).not.toContain('Hidden');expect(s.port.rows[0].text).not.toContain('caption');expect(s.commit).not.toHaveBeenCalled();expect(s.photos).not.toHaveBeenCalled();expect(s.pdf.build).not.toHaveBeenCalled();expect(s.pdf.download).not.toHaveBeenCalled();expect(JSON.stringify(s.source)).toBe(before);
 s.node('Next page').click();expect(s.port.calls).toEqual(['speak','cancel']);expect(s.port.rows).toHaveLength(1);read(s);expect(s.port.rows[1].text).toBe('Hidden page');s.screen.hide();expect(s.port.watchers.size).toBe(0);expect(JSON.stringify(s.source)).toBe(before);
});
it('supports signed body-only reading and leaves all book/photo metadata read-only on Done',()=>{
 const s=setup();const signed:ItemStack={...s.source,id:itemId('written_book'),book:{...s.source.book!,pages:['Signed body','Other signed page'],title:'Do not speak title',author:'Do not speak author'}};const before=JSON.stringify(signed);s.screen.show(signed);expect(walk(s.root).some(node=>node.getAttribute('aria-label')==='Book page')).toBe(false);expect(s.node('Book page text').tabIndex).toBe(0);choose(s);read(s);expect(s.port.rows[0].text).toBe('Signed body');s.node('Done').click();expect(s.commit).not.toHaveBeenCalled();expect(JSON.stringify(signed)).toBe(before);expect(s.port.watchers.size).toBe(0);
});
it('stops before editing/page deletion/signing/photo/PDF transitions and never auto-resumes',async()=>{
 const s=setup();choose(s);read(s);const editor=s.node('Book page');editor.value='Changed';trigger(editor,'input');expect(s.port.calls.at(-1)).toBe('cancel');expect(s.port.rows).toHaveLength(1);
 read(s);s.node('Sign').click();expect(s.port.calls.at(-1)).toBe('cancel');expect(walk(s.root).some(node=>node.textContent==='Read page text')).toBe(false);s.node('Cancel').click();expect(s.port.rows).toHaveLength(2);
 read(s);s.node('Replace photo').click();expect(s.port.calls.at(-1)).toBe('cancel');s.node('Cancel photo selection').click();expect(s.port.rows).toHaveLength(3);
 read(s);s.node('Delete page').click();expect(s.port.calls.at(-1)).toBe('cancel');expect(s.port.rows).toHaveLength(4);read(s);s.node('Download draft PDF').click();expect(s.port.calls.at(-1)).toBe('cancel');await vi.waitFor(()=>expect(s.pdf.download).toHaveBeenCalledOnce());expect(s.port.rows).toHaveLength(5);expect(s.commit).not.toHaveBeenCalled();s.screen.hide();
});
it('preserves latest editor selection and scroll through controls while failed commit keeps the detached draft',()=>{
 const s=setup();choose(s);const editor=s.node('Book page'),panel=walk(s.root).find(node=>node.className==='panel book-panel')!;editor.focus();editor.setSelectionRange(2,7,'backward');editor.scrollTop=13;editor.scrollLeft=4;panel.scrollTop=91;read(s);
 expect(doc.activeElement).toBe(editor);expect([editor.selectionStart,editor.selectionEnd,editor.selectionDirection,editor.scrollTop,editor.scrollLeft,panel.scrollTop]).toEqual([2,7,'backward',13,4,91]);s.node('Stop reading').focus();s.node('Stop reading').click();expect(doc.activeElement).toBe(editor);
 editor.setSelectionRange(8,10,'forward');s.node('Reading speed').focus();read(s);expect([editor.selectionStart,editor.selectionEnd,editor.selectionDirection]).toEqual([8,10,'forward']);
 s.commit.mockReturnValueOnce({ok:false,error:'quota'});s.node('Done').click();expect(s.screen.open).toBe(true);expect(s.node('quota')).toBeDefined();expect(s.node('Book page').value).toBe('Page one 👩‍🔬');expect(s.port.calls.at(-1)).toBe('cancel');s.screen.hide();
});
it('refuses stale owner and oversized/empty mounted bodies without repairing metadata or calling speech',()=>{
 const s=setup();choose(s);s.setCurrent(false);read(s);expect(s.port.rows).toEqual([]);s.setCurrent(true);s.node('Book page').value='x'.repeat(257); // Pure DOM negative fixture, not a native typing claim.
 s.node('Book page').dispatchEvent(new Event('input'));read(s);expect(s.port.rows).toEqual([]);expect(s.node('Book page').value.length).toBe(257);s.node('Book page').value='';trigger(s.node('Book page'),'input');read(s);expect(s.port.rows).toEqual([]);expect(s.commit).not.toHaveBeenCalled();s.screen.hide();
});
it('rechecks book session at speech callbacks and releases every listener on hide/reopen or visibility loss',()=>{
 const s=setup();choose(s);read(s);const old=s.port.rows[0].events;s.setCurrent(false);old.start();expect(s.port.calls.at(-1)).toBe('cancel');s.screen.hide();expect(s.port.watchers.size).toBe(0);s.setCurrent(true);s.screen.show(s.source);read(s);expect(s.port.rows).toHaveLength(2);old.start();old.end();old.error('stale');expect(s.port.calls.at(-1)).toBe('speak');
 doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));expect(s.port.calls.at(-1)).toBe('cancel');doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));expect(s.port.rows).toHaveLength(2);s.screen.hide();expect(s.port.watchers.size).toBe(0);
});
it('keeps book preference key separate and denied writes in-session across page changes, without cold autostart',()=>{
 const data=new Map<string,string>(),storage=()=>({getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}}),s=setup(storage);choose(s);s.node('Reading speed').value='1.25';trigger(s.node('Reading speed'),'change');expect([...data.keys()]).toEqual([BOOK_SPEECH_KEY]);s.screen.hide();const cold=setup(storage);expect(cold.node('Reading speed').value).toBe('1.25');expect(cold.port.calls).toEqual([]);cold.screen.hide();
 const denied=setup(()=>({getItem:()=>null,setItem:()=>{throw Error('denied');}}));choose(denied);denied.node('Reading speed').value='1.5';trigger(denied.node('Reading speed'),'change');denied.node('Next page').click();read(denied);expect(denied.port.rows[0].rate).toBe(1.5);denied.screen.hide();denied.screen.show(denied.source);expect(denied.node('Reading speed').value).toBe('1.5');expect(denied.port.rows).toHaveLength(1);denied.screen.hide();
});
it('shares the exact injected port lease with chat; rejected reader disposal never cancels its owner',()=>{
 const s=setup();choose(s);const chatRoot=doc.createElement('div'),focus=doc.createElement('p');const chat=new ChatReadAloud(chatRoot as unknown as HTMLElement,()=>true,()=>[{text:'chat'}],focus as unknown as HTMLElement,()=>({getItem:()=>null,setItem:()=>{}}),s.port);
 const voice=named(chatRoot,'Local reading voice');voice.value='local';trigger(voice,'change');named(chatRoot,'Read aloud').click();read(s);expect(s.port.rows.map(row=>row.text)).toEqual(['chat']);s.screen.hide();expect(s.port.calls).toEqual(['speak']);chat.stop();s.screen.show(s.source);read(s);expect(s.port.rows.map(row=>row.text)).toEqual(['chat','Page one 👩‍🔬']);chat.dispose();expect(s.port.calls).toEqual(['speak','cancel','speak']);s.screen.hide();
});

it('keeps late photo selection and old speech callbacks from changing a reopened book',async()=>{
 const s=setup();choose(s);read(s);const old=s.port.rows[0].events;let finish!:(page:BookPhotoPage)=>void;pendingPhoto.value=new Promise(resolve=>{finish=resolve;});
 s.node('Replace photo').click();s.node('Portfolio caption').click();expect(s.port.calls.at(-1)).toBe('cancel');s.screen.hide();s.screen.show({id:itemId('book_and_quill'),count:1,book:{pages:['Replacement visible']}});
 finish({page:0,dataUrl:'data:image/jpeg;base64,/9j/2Q==',caption:'stale selected photo',takenAt:'2026-01-01T00:00:00Z',sourcePhotoId:'photo',width:480,height:360});await Promise.resolve();await Promise.resolve();await Promise.resolve();old.start();old.end();expect(walk(s.root).some(node=>node.textContent==='stale selected photo')).toBe(false);expect(s.port.rows).toHaveLength(1);read(s);expect(s.port.rows[1].text).toBe('Replacement visible');expect(s.commit).not.toHaveBeenCalled();s.screen.hide();expect(s.port.watchers.size).toBe(0);
});
it('cancels reading before deferred PDF and does not let its completion restart audio in a replacement screen',async()=>{
 const s=setup();choose(s);read(s);let finish!:(value:BookPdfResult)=>void;s.build.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));s.node('Download draft PDF').click();expect(s.port.calls.at(-1)).toBe('cancel');s.screen.hide();s.screen.show({id:itemId('written_book'),count:1,book:{pages:['Signed replacement'],title:'Title',author:'Player'}});
 finish(result());await Promise.resolve();await Promise.resolve();await Promise.resolve();expect(s.download).not.toHaveBeenCalled();expect(s.port.rows).toHaveLength(1);expect(s.commit).not.toHaveBeenCalled();read(s);expect(s.port.rows[1].text).toBe('Signed replacement');s.screen.hide();
});

it('does not dispatch or abandon an old reader when current() synchronously replaces the book',()=>{
 const s=setup();choose(s);s.onCurrent(()=>s.screen.show({id:itemId('book_and_quill'),count:1,book:{pages:['Current replacement']}}));read(s);expect(s.port.rows).toEqual([]);expect(s.port.watchers.size).toBe(1);read(s);expect(s.port.rows[0].text).toBe('Current replacement');s.screen.hide();expect(s.port.watchers.size).toBe(0);
});
it('refuses old detached page input before it can stop the new page reader or alter its text',()=>{
 const s=setup();choose(s);const old=s.node('Book page');s.screen.hide();s.screen.show({id:itemId('book_and_quill'),count:1,book:{pages:['New visible']}});read(s);old.value='Detached stale';trigger(old,'input');expect(s.node('Book page').value).toBe('New visible');expect(s.port.calls).toEqual(['speak']);expect(s.port.rows[0].text).toBe('New visible');s.screen.hide();
});

// Source/model regressions for valid-entry -> stop -> current() replacement reentry.
// These use the existing public BookScreen/current seam, not a native/audio claim.
function replacementBook():ItemStack{return{id:itemId('book_and_quill'),count:1,book:{pages:['Replacement visible','Replacement second']}};}
function showAndReadReplacement(s:ReturnType<typeof setup>,replacement:ItemStack):void{s.screen.show(replacement);read(s);}
it('does not let a valid old editor continuation overwrite a replacement detached draft or cancel its explicitly started reader',()=>{
 const s=setup();choose(s);read(s);const old=s.node('Book page'),replacement=replacementBook();
 s.onCurrent(()=>showAndReadReplacement(s,replacement));old.value='Old edit must not enter B';trigger(old,'input');
 expect(s.node('Book page').value).toBe('Replacement visible');expect(s.port.rows.at(-1)?.text).toBe('Replacement visible');expect(s.port.calls.at(-1)).toBe('speak');expect(s.port.watchers.size).toBe(1);expect(s.commit).not.toHaveBeenCalled();
 // The visible editor alone cannot expose an overwritten detached draft: actually close B.
 s.node('Done').click();expect(s.commit).toHaveBeenCalledOnce();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);expect(s.port.watchers.size).toBe(0);
});
for(const action of ['Previous page','Next page','Sign','Delete page','Remove photo','Photo caption']as const){
 it(`does not continue old ${action} into replacement page, metadata, signing or reader state`,()=>{
  const s=setup();if(action==='Previous page')s.node('Next page').click();choose(s);read(s);const old=s.node(action),replacement=replacementBook();s.onCurrent(()=>showAndReadReplacement(s,replacement));
  if(action==='Photo caption'){old.value='Old caption';trigger(old,'input');}else old.click();
  expect(s.screen.open).toBe(true);expect(s.node('Book page').value).toBe('Replacement visible');expect(walk(s.root).some(node=>node.getAttribute('aria-label')==='Book title')).toBe(false);expect(s.port.rows.at(-1)?.text).toBe('Replacement visible');expect(s.port.calls.at(-1)).toBe('speak');expect(s.port.watchers.size).toBe(1);expect(s.commit).not.toHaveBeenCalled();
  s.node('Done').click();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);expect(s.port.watchers.size).toBe(0);
 });
}
it('refuses old userClose after stop reentry without committing or hiding B; a separate B Done remains legitimate',()=>{
 const s=setup();choose(s);read(s);const replacement=replacementBook();s.onCurrent(()=>showAndReadReplacement(s,replacement));expect(s.screen.userClose()).toBe(false);
 expect(s.screen.open).toBe(true);expect(s.commit).not.toHaveBeenCalled();expect(s.port.calls.at(-1)).toBe('speak');expect(s.port.watchers.size).toBe(1);s.node('Done').click();expect(s.commit).toHaveBeenCalledOnce();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);expect(s.screen.open).toBe(false);
});
for(const action of ['Download draft PDF','Replace photo']as const){
 it(`does not admit an old ${action} action for the replacement session after stop reentry`,async()=>{
  const s=setup();choose(s);read(s);const old=s.node(action),replacement=replacementBook();s.onCurrent(()=>showAndReadReplacement(s,replacement));old.click();await Promise.resolve();
  expect(s.build).not.toHaveBeenCalled();expect(s.download).not.toHaveBeenCalled();expect(s.photos).not.toHaveBeenCalled();expect(s.commit).not.toHaveBeenCalled();expect(s.node('Book page').value).toBe('Replacement visible');expect(walk(s.root).some(node=>node.textContent==='Choose Portfolio photo')).toBe(false);expect(s.port.calls.at(-1)).toBe('speak');expect(s.port.watchers.size).toBe(1);s.node('Done').click();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);
 });
}
it('does not hide a replacement opened by the commit callback after a legitimate old close',()=>{
 const s=setup(),replacement=replacementBook();s.commit.mockImplementationOnce(()=>{s.screen.show(replacement);return{ok:true};});expect(s.screen.userClose()).toBe(false);expect(s.commit).toHaveBeenCalledOnce();expect(s.screen.open).toBe(true);expect(s.node('Book page').value).toBe('Replacement visible');expect(s.port.watchers.size).toBe(1);
 s.node('Done').click();expect(s.commit).toHaveBeenCalledTimes(2);expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);expect(s.screen.open).toBe(false);
});
it('does not replace B with an old photo picker after photos() reenters with another book',()=>{
 const s=setup(),replacement=replacementBook();choose(s);read(s);s.photos.mockImplementationOnce(()=>{s.screen.show(replacement);return[];});s.node('Replace photo').click();expect(s.photos).toHaveBeenCalledOnce();expect(s.node('Book page').value).toBe('Replacement visible');expect(walk(s.root).some(node=>node.textContent==='Choose Portfolio photo')).toBe(false);expect(s.port.watchers.size).toBe(1);s.node('Done').click();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);
});

it('preserves same-session owner-refused PDF alert without building, downloading or committing',async()=>{
 const s=setup();choose(s);read(s);s.setCurrent(false);s.node('Download draft PDF').click();await Promise.resolve();
 expect(s.screen.open).toBe(true);expect(s.node('This book session is unavailable for export. Close and reopen it.').getAttribute('role')).toBe('alert');expect(s.build).not.toHaveBeenCalled();expect(s.download).not.toHaveBeenCalled();expect(s.photos).not.toHaveBeenCalled();expect(s.commit).not.toHaveBeenCalled();s.screen.hide();expect(s.port.watchers.size).toBe(0);
});
it('allows same-session signed readonly Done after owner invalidation without commit or metadata changes',()=>{
 const s=setup(),signed:ItemStack={id:itemId('written_book'),count:1,book:{pages:['Signed retained body'],title:'Retained title',author:'Teacher'}};const original=JSON.stringify(signed);s.screen.show(signed);choose(s);read(s);s.setCurrent(false);s.node('Done').click();
 expect(s.screen.open).toBe(false);expect(s.commit).not.toHaveBeenCalled();expect(s.port.calls.at(-1)).toBe('cancel');expect(s.port.watchers.size).toBe(0);expect(JSON.stringify(signed)).toBe(original);
});
it('still refuses writable same-session close when its owner is unavailable and preserves the detached draft',()=>{
 const s=setup(),editor=s.node('Book page');editor.value='Preserved detached writing';trigger(editor,'input');choose(s);read(s);s.setCurrent(false);s.node('Done').click();
 expect(s.screen.open).toBe(true);expect(s.node('Book page').value).toBe('Preserved detached writing');expect(s.node('This book owner changed. Close and reopen it.').getAttribute('role')).toBe('alert');expect(s.commit).not.toHaveBeenCalled();
 s.setCurrent(true);s.node('Done').click();expect(s.commit).toHaveBeenCalledOnce();expect(s.commit).toHaveBeenLastCalledWith(expect.objectContaining({pages:['Preserved detached writing','Hidden page']}),undefined);expect(s.screen.open).toBe(false);
});
it('never renders a writable-owner refusal or closes B when the owner check itself replaces A after idle stop',()=>{
 const s=setup(),replacement=replacementBook();choose(s);s.onCurrent(()=>showAndReadReplacement(s,replacement));expect(s.screen.userClose()).toBe(false);
 expect(s.screen.open).toBe(true);expect(s.node('Book page').value).toBe('Replacement visible');expect(walk(s.root).some(node=>node.textContent==='This book owner changed. Close and reopen it.')).toBe(false);expect(s.commit).not.toHaveBeenCalled();expect(s.port.calls.at(-1)).toBe('speak');expect(s.port.watchers.size).toBe(1);s.node('Done').click();expect(s.commit).toHaveBeenLastCalledWith(replacement.book,undefined);
});

it('stale book context while cleanup is pending does not recurse synchronize/stop or change source owners',()=>{
 vi.useFakeTimers();try{
  const port=new Speech();port.pause=()=>{port.calls.push('pause');};const s=setup(undefined,port),before=JSON.stringify(s.source);choose(s);read(s);const events=port.rows[0].events;s.node('Pause reading').click();s.setCurrent(false);for(const watcher of port.watchers)watcher();
  expect(port.calls).toEqual(['speak','pause','cancel']);expect(s.node('Stop reading').disabled).toBe(true);expect(s.node('Pause reading').disabled).toBe(true);expect(s.commit).not.toHaveBeenCalled();expect(s.build).not.toHaveBeenCalled();expect(s.photos).not.toHaveBeenCalled();expect(JSON.stringify(s.source)).toBe(before);
  for(let i=0;i<10;i++){events.start();events.pause?.();events.error('stale');}expect(port.calls).toEqual(['speak','pause','cancel']);expect(vi.getTimerCount()).toBe(1);vi.advanceTimersByTime(3000);expect(vi.getTimerCount()).toBe(0);expect(s.commit).not.toHaveBeenCalled();s.screen.hide();expect(port.watchers.size).toBe(0);
 }finally{vi.useRealTimers();}
});
it('delayed page Pause keeps Stop usable, preserves editor selection, and cancels before page navigation',()=>{
 vi.useFakeTimers();try{
  const port=new Speech();port.pause=()=>{port.calls.push('pause');};const s=setup(undefined,port);choose(s);const editor=s.node('Book page');editor.focus();editor.setSelectionRange(1,5,'backward');read(s);const pause=s.node('Pause reading');pause.focus();pause.click();expect(pause.disabled).toBe(true);expect(doc.activeElement).toBe(editor);expect([editor.selectionStart,editor.selectionEnd,editor.selectionDirection]).toEqual([1,5,'backward']);expect(s.node('Stop reading').disabled).toBe(false);
  s.node('Next page').click();expect(port.calls).toEqual(['speak','pause','cancel']);expect(s.node('Book page').value).toBe('Hidden page');expect(s.node('Read page text').disabled).toBe(true);port.flags.paused=true;vi.advanceTimersByTime(50);expect(port.calls.at(-1)).toBe('resume');vi.advanceTimersByTime(50);
  // Reopening is visual only; the old page is never replayed by cleanup.
  s.screen.hide();s.screen.show(s.source);expect(port.rows).toHaveLength(1);expect(s.node('Read page text').disabled).toBe(false);expect(s.commit).not.toHaveBeenCalled();s.screen.hide();
 }finally{vi.useRealTimers();}
});
it('a new Book model sees the same unresolved page coordinator and reload instruction, with no recovery control',()=>{
 vi.useFakeTimers();try{
  const port=new Speech();port.pause=()=>{port.calls.push('pause');};const s=setup(undefined,port);choose(s);read(s);s.node('Pause reading').click();s.screen.hide();vi.advanceTimersByTime(3000);s.screen.show(s.source);
  expect(s.node('Read page text').disabled).toBe(true);expect(walk(s.root).some(cell=>cell.textContent.includes('Reload the page before trying read aloud again.'))).toBe(true);expect(walk(s.root).some(cell=>cell.textContent==='Recover speech')).toBe(false);expect(port.calls).toEqual(['speak','pause','cancel']);expect(port.watchers.size).toBe(1);expect(s.commit).not.toHaveBeenCalled();s.screen.hide();expect(port.watchers.size).toBe(0);expect(vi.getTimerCount()).toBe(0);
 }finally{vi.useRealTimers();}
});
