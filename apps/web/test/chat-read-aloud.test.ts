import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ChatInput} from '../src/ui/chatInput';
import {RecentChat} from '../src/ui/recent-chat';
import type {ChatSpeechPort,ChatSpeechCallbacks,ChatSpeechRate} from '../src/ui/chat-speech';
import {CHAT_SPEECH_KEY} from '../src/ui/chat-speech';
import type {ChatStorage} from '../src/ui/chat-text-size';

/** Event/focus/parent/selection fixture. Geometry is explicit test data, not native layout,
 * bubbling, keyboard defaults, accessibility-tree or native touch-scroll emulation. */
let active:Cell|null=null;
let viewportEvents:EventTarget,fontEvents:EventTarget;
/** Delivers observer notifications only when the test requests one; it computes no layout. */
class ReaderResize {
  static instances:ReaderResize[]=[];readonly observed=new Set<Element>();disconnected=false;
  constructor(private readonly callback:ResizeObserverCallback){ReaderResize.instances.push(this);}
  observe(target:Element):void {this.observed.add(target);}
  unobserve(target:Element):void {this.observed.delete(target);}
  disconnect():void {this.disconnected=true;this.observed.clear();}
  deliver():void {this.callback([],this as unknown as ResizeObserver);}
}

class Cell extends EventTarget {
  children:Cell[]=[];parent:Cell|null=null;className='';textContent='';hidden=false;disabled=false;value='';type='';tabIndex=-1;
  attrs:Record<string,string>={};dataset:Record<string,string>={};styles:Record<string,string>={};
  style={setProperty:(key:string,value:string)=>{this.styles[key]=value;}};
  classList={add:(value:string)=>{if(!this.className.split(' ').includes(value))this.className+=` ${value}`;}};
  selectionStart:number|null=0;selectionEnd:number|null=0;selectionDirection:'forward'|'backward'|'none'='none';
  scrollTop=0;scrollHeight=0;clientHeight=0;offsetTop=0;offsetHeight=0;
  get firstChild():Cell|null{return this.children[0]??null;}
  append(...nodes:Cell[]):void {for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  appendChild(node:Cell):Cell {this.append(node);return node;}
  prepend(...nodes:Cell[]):void {for(const node of [...nodes].reverse()){node.remove();node.parent=this;this.children.unshift(node);}}
  setAttribute(key:string,value:string):void {this.attrs[key]=value;}
  focus():void {if(active===this)return;const old=active;active=null;old?.dispatchEvent(new Event('blur'));active=this;}blur():void {if(active===this){active=null;this.dispatchEvent(new Event('blur'));}}
  setSelectionRange(start:number,end:number,direction:'forward'|'backward'|'none'='none'):void {this.selectionStart=Math.min(start,this.value.length);this.selectionEnd=Math.min(end,this.value.length);this.selectionDirection=direction;}
  remove():void {if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
}
const cells=(root:Cell):Cell[]=>[root,...root.children.flatMap(cells)];
function send(node:Cell,type:string,fields:Record<string,unknown>={}) {
  const event=new Event(type,{bubbles:true,cancelable:true});Object.assign(event,fields);
  const stop=vi.spyOn(event,'stopPropagation');node.dispatchEvent(event);return{event,stop};
}
class Speech extends EventTarget implements ChatSpeechPort {
  list=[{key:'local',name:'Local',lang:'en'}];flags={pending:false,speaking:false,paused:false};calls:string[]=[];
  rows:Array<{text:string;rate:ChatSpeechRate;events:ChatSpeechCallbacks}>=[];
  voices(){return this.list;}state(){return{...this.flags};}
  speak(text:string,_key:string,rate:ChatSpeechRate,events:ChatSpeechCallbacks){this.calls.push('speak');this.rows.push({text,rate,events});this.flags.pending=true;return()=>{};}
  pause(){this.calls.push('pause');this.flags.paused=true;}resume(){this.calls.push('resume');this.flags.paused=false;}
  cancel(){this.calls.push('cancel');this.flags.pending=false;this.flags.speaking=false;}
  subscribeVoices(listener:()=>void){this.addEventListener('voices',listener);return()=>this.removeEventListener('voices',listener);}
}
let documentEvents:EventTarget;let hidden=false;
function setup(source=new RecentChat(),speech=new Speech(),storage:ChatStorage=()=>({getItem:()=>null,setItem:()=>{}})) {
  const parent=new Cell(),submit=vi.fn(),close=vi.fn(),visibility=vi.fn();
  const chat=new ChatInput(parent as unknown as HTMLElement,submit,close,storage,source,visibility,speech);
  const root=chat.root as unknown as Cell,input=chat.input as unknown as Cell;
  const named=(label:string)=>(cells(parent).find(cell=>cell.attrs['aria-label']===label)??cells(parent).find(cell=>cell.textContent===label))!;
  const reader=named('Recent chat (last 8 messages)');
  return{source,speech,chat,parent,root,input,submit,close,visibility,named,reader};
}
beforeEach(()=>{active=null;ReaderResize.instances=[];viewportEvents=new EventTarget();fontEvents=new EventTarget();vi.stubGlobal('window',viewportEvents);vi.stubGlobal('ResizeObserver',ReaderResize);documentEvents=new EventTarget();hidden=false;Object.defineProperties(documentEvents,{createElement:{value:()=>new Cell()},fonts:{value:fontEvents},activeElement:{get:()=>active},visibilityState:{get:()=>hidden?'hidden':'visible'}});vi.stubGlobal('document',documentEvents);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});

function choose(s:ReturnType<typeof setup>){const voice=s.named('Local reading voice');voice.value='local';send(voice,'change');}
it('speaks retained visible messages only after explicit selection/click, preserving draft and input-only submit',()=>{
 const s=setup();s.source.append('visible 相片');s.chat.show('/say draft');s.input.setSelectionRange(2,6,'backward');expect(s.speech.calls).toEqual([]);
 choose(s);const read=s.named('Read aloud');read.focus();send(read,'click');expect(s.speech.rows[0].text).toBe('visible 相片');expect(active).toBe(s.reader);expect(read.disabled).toBe(true);
 s.source.append('later message');expect(s.speech.rows).toHaveLength(1);send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();send(s.root,'keydown',{key:'Escape'});
 expect(s.speech.calls).toEqual(['speak','cancel']);expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd,s.input.selectionDirection]).toEqual([2,6,'backward']);expect(s.input.value).toBe('/say draft');expect(s.chat.open).toBe(true);expect(s.submit).not.toHaveBeenCalled();s.chat.dispose();
});
it('transfers focused Stop before disabling, restores caret via Back and preserves native defaults',()=>{
 const s=setup();s.source.append('line');s.chat.show('draft');s.input.setSelectionRange(1,4,'forward');choose(s);send(s.named('Read aloud'),'click');const stop=s.named('Stop reading');stop.focus();
 let disabled=stop.disabled;const focusAtDisable:Array<Cell|null>=[];Object.defineProperty(stop,'disabled',{get:()=>disabled,set(value:boolean){if(value)focusAtDisable.push(active);disabled=value;}});
 send(stop,'click');expect(focusAtDisable).toEqual([s.reader]);expect(active).toBe(s.reader);send(s.named('Back to chat'),'click');expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd]).toEqual([1,4]);
 for(const key of ['Tab','ArrowDown','PageDown']){const result=send(s.root,'keydown',{key});expect(result.event.defaultPrevented).toBe(false);expect(result.stop).toHaveBeenCalledOnce();}expect(s.submit).not.toHaveBeenCalled();s.chat.dispose();
});
it('stops on document hide/pagehide/close/dispose and never resumes on visibility return or cold preference restore',()=>{
 const data=new Map<string,string>(),storage=()=>({getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}}),s=setup(new RecentChat(),new Speech(),storage);s.source.append('line');s.chat.show();choose(s);const rate=s.named('Reading speed');rate.value='1.25';send(rate,'change');send(s.named('Read aloud'),'click');expect(s.speech.rows[0].rate).toBe(1.25);
 hidden=true;documentEvents.dispatchEvent(new Event('visibilitychange'));expect(s.speech.calls).toEqual(['speak','cancel']);hidden=false;documentEvents.dispatchEvent(new Event('visibilitychange'));expect(s.speech.rows).toHaveLength(1);
 send(s.named('Read aloud'),'click');viewportEvents.dispatchEvent(new Event('pagehide'));expect(s.speech.calls.at(-1)).toBe('cancel');send(s.named('Read aloud'),'click');s.chat.hide();expect(s.speech.calls.at(-1)).toBe('cancel');s.chat.show();expect(s.speech.rows).toHaveLength(3);s.chat.dispose();
 const cold=setup(new RecentChat(),new Speech(),storage);cold.chat.show();expect(cold.named('Reading speed').value).toBe('1.25');expect(cold.named('Local reading voice').value).toBe('local');expect(cold.speech.calls).toEqual([]);expect([...data.keys()]).toEqual([CHAT_SPEECH_KEY]);cold.chat.dispose();
});
it('keeps denied preferences in session and refuses hidden/disposed control callbacks without stealing focus',()=>{
 const s=setup(new RecentChat(),new Speech(),()=>({getItem:()=>null,setItem:()=>{throw new Error('denied');}}));s.source.append('line');s.chat.show('draft');choose(s);expect(cells(s.parent).find(cell=>cell.className==='chat-read-aloud-status')?.textContent).toContain('could not be saved');
 const rate=s.named('Reading speed');rate.value='1.5';send(rate,'change');send(s.named('Read aloud'),'click');expect(s.speech.rows[0].rate).toBe(1.5);s.chat.hide();const outside=new Cell();outside.focus();send(s.named('Read aloud'),'click');send(s.named('Pause reading'),'click');expect(s.speech.rows).toHaveLength(1);expect(active).toBe(outside);
 s.chat.dispose();documentEvents.dispatchEvent(new Event('visibilitychange'));viewportEvents.dispatchEvent(new Event('pagehide'));send(rate,'change');expect(active).toBe(outside);expect(s.parent.children).toEqual([]);expect(s.submit).not.toHaveBeenCalled();
});
it('shows unavailable local voices without changing existing reader text or command behavior',()=>{
 const speech=new Speech();speech.list=[];const s=setup(new RecentChat(),speech);s.source.append('still readable');s.chat.show('draft');expect(s.reader.children.map(cell=>cell.textContent)).toEqual(['still readable']);expect(s.named('Read aloud').disabled).toBe(true);expect(speech.calls).toEqual([]);
 send(s.named('Back to chat'),'click');send(s.root,'submit');expect(s.submit).toHaveBeenCalledWith('draft');expect(speech.calls).toEqual([]);s.chat.dispose();
});

it('keeps pause/resume/stop as non-submit controls and stops on disposal without late UI focus',()=>{
 const s=setup();s.source.append('line');s.chat.show('/say keep');choose(s);for(const label of ['Read aloud','Pause reading','Stop reading'])expect(s.named(label).type).toBe('button');
 s.named('Read aloud').focus();send(s.named('Read aloud'),'click');const pause=s.named('Pause reading');pause.focus();send(pause,'click');expect(s.named('Resume reading')).toBe(pause);expect(s.speech.calls).toEqual(['speak','pause']);send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();send(pause,'click');expect(s.speech.calls).toEqual(['speak','pause','resume']);
 const stale=s.speech.rows[0].events;s.chat.dispose();const outside=new Cell();outside.focus();stale.start();stale.end();stale.error('late');expect(s.speech.calls).toEqual(['speak','pause','resume','cancel']);expect(active).toBe(outside);expect(s.submit).not.toHaveBeenCalled();expect(s.parent.children).toEqual([]);
});

it('shows pending Pause truthfully, moves focus before disabling it, leaves Stop usable and preserves Escape draft',()=>{
 vi.useFakeTimers();const speech=new Speech();speech.pause=()=>{speech.calls.push('pause');};const s=setup(new RecentChat(),speech);s.source.append('visible');s.chat.show('/say retained');s.input.setSelectionRange(2,7,'backward');choose(s);send(s.named('Read aloud'),'click');const pause=s.named('Pause reading');pause.focus();send(pause,'click');
 expect(pause.disabled).toBe(true);expect(active).toBe(s.reader);expect(s.named('Stop reading').disabled).toBe(false);expect(cells(s.parent).find(cell=>cell.className==='chat-read-aloud-status')?.textContent).toContain('Pausing');send(pause,'click');expect(speech.calls).toEqual(['speak','pause']);
 send(s.root,'keydown',{key:'Escape'});expect(active).toBe(s.input);expect(s.input.value).toBe('/say retained');expect([s.input.selectionStart,s.input.selectionEnd,s.input.selectionDirection]).toEqual([2,7,'backward']);expect(s.submit).not.toHaveBeenCalled();expect(speech.calls).toEqual(['speak','pause','cancel']);
 speech.flags.paused=true;vi.advanceTimersByTime(50);expect(speech.calls.at(-1)).toBe('resume');vi.advanceTimersByTime(50);expect(s.named('Read aloud').disabled).toBe(false);expect(speech.rows).toHaveLength(1);s.chat.dispose();
});
it('surfaces reload-only quarantine across reopen without native retries or additional preference writes',()=>{
 vi.useFakeTimers();const speech=new Speech();speech.pause=()=>{speech.calls.push('pause');};const writes=vi.fn(),s=setup(new RecentChat(),speech,()=>({getItem:()=>null,setItem:writes}));s.source.append('line');s.chat.show();choose(s);send(s.named('Read aloud'),'click');send(s.named('Pause reading'),'click');send(s.named('Stop reading'),'click');const before=writes.mock.calls.length;vi.advanceTimersByTime(3000);
 s.chat.hide();s.chat.show();expect(s.named('Read aloud').disabled).toBe(true);expect(s.named('Stop reading').disabled).toBe(true);expect(cells(s.parent).some(cell=>cell.textContent.includes('Reload the page before trying read aloud again.'))).toBe(true);expect(cells(s.parent).some(cell=>cell.textContent==='Recover speech')).toBe(false);expect(speech.calls).toEqual(['speak','pause','cancel']);expect(writes.mock.calls.length).toBe(before);s.chat.dispose();expect(vi.getTimerCount()).toBe(0);
});
