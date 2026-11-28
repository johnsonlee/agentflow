import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ChatInput} from '../src/ui/chatInput';
import {Hud,type HudCallbacks} from '../src/ui/hud';
import {RecentChat} from '../src/ui/recent-chat';
import type {TextureAtlas} from '@craft/textures';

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
function setup(source=new RecentChat()) {
  const parent=new Cell(),submit=vi.fn(),close=vi.fn(),visibility=vi.fn();
  const chat=new ChatInput(parent as unknown as HTMLElement,submit,close,()=>({getItem:()=>null,setItem:()=>{}}),source,visibility);
  const root=chat.root as unknown as Cell,input=chat.input as unknown as Cell;
  const named=(label:string)=>(cells(parent).find(cell=>cell.attrs['aria-label']===label)??cells(parent).find(cell=>cell.textContent===label))!;
  const reader=named('Recent chat (last 8 messages)');
  return{source,chat,parent,root,input,submit,close,visibility,named,reader};
}
beforeEach(()=>{active=null;ReaderResize.instances=[];viewportEvents=new EventTarget();fontEvents=new EventTarget();vi.stubGlobal('window',viewportEvents);vi.stubGlobal('ResizeObserver',ReaderResize);vi.stubGlobal('document',{createElement:()=>new Cell(),fonts:fontEvents,get activeElement(){return active;}});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
it('hydrates history once per open, appends only new text nodes and keeps the reader isolated from commands',()=>{
  const source=new RecentChat();source.append('before constructor');const s=setup(source);source.append('welcome after constructor');
  expect(s.reader.children).toEqual([]);s.chat.show('/say draft');expect(s.reader.children.map(cell=>cell.textContent)).toEqual(['before constructor','welcome after constructor']);
  const first=s.reader.children[0];source.append('<script>plain text</script>');expect(s.reader.children[0]).toBe(first);expect(s.reader.children[2].children).toEqual([]);
  send(s.named('Read recent chat'),'click');expect(active).toBe(s.reader);send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();
  const enter=send(s.root,'keydown',{key:'Enter'});expect(enter.event.defaultPrevented).toBe(false);expect(enter.stop).toHaveBeenCalledOnce();
  expect(s.reader.attrs.role).toBe('log');expect(s.reader.attrs['aria-live']).toBe('polite');
  s.chat.hide();source.append('while closed');expect(s.reader.children).toHaveLength(3);expect(s.reader.attrs['aria-live']).toBe('off');
  s.chat.show();expect(s.reader.children).toHaveLength(4);expect(s.reader.children[0]).toBe(first);expect(s.submit).not.toHaveBeenCalled();
});
it('restores the draft caret through reader/settings Escape layers and only input submit dispatches once',()=>{
  const s=setup();s.chat.show('/say draft');s.input.setSelectionRange(2,6,'backward');
  send(s.named('Read recent chat'),'click');send(s.root,'keydown',{key:'Escape'});
  expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd,s.input.selectionDirection]).toEqual([2,6,'backward']);expect(s.close).not.toHaveBeenCalled();
  send(s.named('Chat text size settings'),'click');expect(active).toBe(s.named('Chat text size'));send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();
  send(s.root,'keydown',{key:'Escape'});expect(active).toBe(s.input);expect(s.chat.open).toBe(true);
  send(s.named('Latest'),'click');s.named('Latest').focus();send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();
  send(s.named('Back to chat'),'click');expect(active).toBe(s.input);send(s.root,'submit');send(s.root,'submit');
  expect(s.submit).toHaveBeenCalledOnce();expect(s.submit).toHaveBeenCalledWith('/say draft');expect(s.close).toHaveBeenCalledOnce();
  s.chat.show('');send(s.named('Read recent chat'),'click');send(s.root,'keydown',{key:'Escape'});send(s.root,'keydown',{key:'Escape'});expect(s.chat.open).toBe(false);expect(s.close).toHaveBeenCalledTimes(2);
});
it('preserves a retained reading anchor, reports eviction and follows only explicit Latest or the existing bottom',()=>{
  const s=setup();for(let i=0;i<8;i++)s.source.append(`line ${i}`);s.chat.show();
  s.reader.clientHeight=40;s.reader.scrollHeight=160;s.reader.children.forEach((cell,i)=>{cell.offsetTop=i*20;cell.offsetHeight=20;});
  s.reader.scrollTop=40;send(s.reader,'scroll');expect(s.named('Latest').disabled).toBe(false);
  const retained=s.reader.children[2];s.source.append('line 8');expect(s.reader.children[1]).toBe(retained);expect(s.reader.scrollTop).toBe(40);
  // Explicit fixture positions stand in for the post-removal layout shift; no layout is simulated.
  s.reader.children.forEach((cell,i)=>{cell.offsetTop=i*20;cell.offsetHeight=20;});s.reader.scrollTop=0;
  s.source.append('line 9');expect(s.reader.scrollTop).toBe(0);expect(cells(s.parent).find(cell=>cell.className==='chat-reader-status')?.textContent).toContain('Oldest message removed');
  send(s.named('Latest'),'click');expect(s.reader.scrollTop).toBe(160);expect(s.named('Latest').disabled).toBe(true);
  s.reader.scrollTop=120;s.source.append('line 10');expect(s.reader.scrollTop).toBe(160);expect(s.reader.children).toHaveLength(8);
});
it('retains native reader keys and pointer defaults, refuses hidden/disposed work and unsubscribes',()=>{
  const s=setup();s.chat.show('draft');send(s.named('Read recent chat'),'click');
  for(const [type,fields]of [['keydown',{key:'ArrowDown'}],['keydown',{key:'PageDown'}],['keydown',{key:'Tab'}],['keyup',{}],['pointerdown',{}],['pointerup',{}]]as const){const result=send(s.root,type,fields);expect(result.event.defaultPrevented).toBe(false);expect(result.stop).toHaveBeenCalledOnce();}
  s.chat.hide();const read=s.named('Read recent chat'),latest=s.named('Latest'),focus=vi.spyOn(s.reader,'focus');send(read,'click');expect(focus).not.toHaveBeenCalled();s.chat.dispose();s.chat.dispose();
  s.source.append('after dispose');send(s.root,'submit');send(latest,'click');s.chat.show();
  expect(s.parent.children).toEqual([]);expect(s.reader.children).toEqual([]);expect(s.submit).not.toHaveBeenCalled();expect(s.close).toHaveBeenCalledOnce();
  expect(s.visibility.mock.calls.map(call=>call[0])).toEqual([true,false,false]);expect(setup().source.snapshot()).toEqual([]);
});
it('keeps closed HUD fade/remove deadlines while open reader retains the current-session messages',()=>{
  vi.useFakeTimers();const parent=new Cell();const callbacks:HudCallbacks={onSelectSlot:vi.fn(),onOpenInventory:vi.fn(),onPause:vi.fn(),onChat:vi.fn(),onCamera:vi.fn(),onPortfolio:vi.fn(),onCodeBuilder:vi.fn(),onShakeGlow:vi.fn(),onLightSparkler:vi.fn(),onSwapOffhand:vi.fn()};
  const hud=new Hud(parent as unknown as HTMLElement,{}as TextureAtlas,callbacks,false);
  const chat=new ChatInput(parent as unknown as HTMLElement,vi.fn(),vi.fn(),()=>({getItem:()=>null,setItem:()=>{}}),hud.recentChat,open=>hud.setChatTranscriptVisible(open));
  hud.message('long Unicode 相片 👩‍🔬');const log=cells(parent).find(cell=>cell.className==='chat-log')!,line=log.children[0];
  vi.advanceTimersByTime(5999);expect(line.className).toBe('chat-line');vi.advanceTimersByTime(1);expect(line.className).toContain('fade');
  chat.show();expect(log.hidden).toBe(true);vi.advanceTimersByTime(1000);expect(log.children).toEqual([]);
  const reader=cells(parent).find(cell=>cell.className==='chat-transcript')!;expect(reader.children.map(cell=>cell.textContent)).toEqual(['long Unicode 相片 👩‍🔬']);
  chat.hide();expect(log.hidden).toBe(false);chat.dispose();hud.dispose();hud.message('late');expect(hud.recentChat.snapshot()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
});
it('invalidates Latest after font-size and settings changes without a message or scroll event',()=>{
  const s=setup();s.source.append('wrapped message');s.reader.clientHeight=40;s.reader.scrollHeight=20;s.chat.show('draft');s.reader.scrollTop=0;expect(s.named('Latest').disabled).toBe(true);
  // Explicit geometry represents newly opened settings reducing the available reader height.
  s.reader.clientHeight=10;send(s.named('Chat text size settings'),'click');expect(s.named('Latest').disabled).toBe(false);
  s.reader.clientHeight=40;s.reader.scrollHeight=120;const size=s.named('Chat text size');size.value='24';send(size,'change');
  expect(s.parent.styles['--chat-text-size']).toBe('24px');expect(s.named('Latest').disabled).toBe(false);expect(s.reader.scrollTop).toBe(0);
  s.reader.scrollHeight=20;size.value='13';send(size,'change');expect(s.named('Latest').disabled).toBe(true);
  s.reader.clientHeight=10;send(s.named('Close text settings'),'click');expect(s.named('Latest').disabled).toBe(false);expect(active).toBe(s.input);
  send(s.named('Latest'),'click');expect(s.reader.scrollTop).toBe(20);expect(s.named('Latest').disabled).toBe(true);expect(s.submit).not.toHaveBeenCalled();
});
it('observes fixed-box content growth, viewport and webfont completion and releases all layout observers',()=>{
  const s=setup();for(let i=0;i<8;i++)s.source.append(`line ${i}`);s.reader.clientHeight=40;s.reader.scrollHeight=20;s.chat.show();const resize=ReaderResize.instances[0];
  expect(resize.observed.has(s.reader as unknown as Element)).toBe(true);expect(resize.observed.size).toBe(9);expect(s.named('Latest').disabled).toBe(true);
  s.reader.scrollHeight=120;resize.deliver();expect(s.named('Latest').disabled).toBe(false);expect(s.reader.scrollTop).toBe(20);
  s.reader.clientHeight=140;viewportEvents.dispatchEvent(new Event('resize'));expect(s.named('Latest').disabled).toBe(true);
  s.reader.scrollHeight=200;fontEvents.dispatchEvent(new Event('loadingdone'));expect(s.named('Latest').disabled).toBe(false);
  const evicted=s.reader.children[0];s.source.append('new tail');expect(resize.observed.has(evicted as unknown as Element)).toBe(false);expect(resize.observed.size).toBe(9);
  const latest=s.named('Latest');s.chat.hide();s.reader.scrollHeight=0;resize.deliver();viewportEvents.dispatchEvent(new Event('resize'));fontEvents.dispatchEvent(new Event('loadingdone'));expect(latest.disabled).toBe(false);
  s.chat.dispose();expect(resize.disconnected).toBe(true);expect(resize.observed.size).toBe(0);resize.deliver();viewportEvents.dispatchEvent(new Event('resize'));fontEvents.dispatchEvent(new Event('loadingdone'));expect(latest.disabled).toBe(false);
});
it('captures the latest caret on native input focus leave after an earlier reader roundtrip',()=>{
  const s=setup();s.chat.show('/say draft');s.input.setSelectionRange(2,6,'backward');send(s.named('Read recent chat'),'click');send(s.named('Back to chat'),'click');
  s.input.setSelectionRange(9,9);const tab=send(s.root,'keydown',{key:'Tab'});expect(tab.event.defaultPrevented).toBe(false);
  // Fixture focus() emits the actual input blur boundary; it does not emulate native Tab order.
  s.named('Latest').focus();send(s.root,'keydown',{key:'Escape'});expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd]).toEqual([9,9]);
  s.input.setSelectionRange(1,4,'backward');s.named('Back to chat').focus();send(s.named('Back to chat'),'click');
  expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd,s.input.selectionDirection]).toEqual([1,4,'backward']);expect(s.input.value).toBe('/say draft');expect(s.submit).not.toHaveBeenCalled();
  s.chat.hide();s.input.dispatchEvent(new Event('blur'));s.chat.show('new');send(s.named('Read recent chat'),'click');send(s.root,'keydown',{key:'Escape'});expect([s.input.selectionStart,s.input.selectionEnd]).toEqual([3,3]);
  s.chat.dispose();s.input.setSelectionRange(0,0);s.input.dispatchEvent(new Event('blur'));send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();expect(s.close).toHaveBeenCalledOnce();
});

/** Records the focus at the actual disabled assignment; this fixture does not emulate
 * a browser moving focus away from a newly disabled native button. */
function disablingFocus(button:Cell):Array<Cell|null> {
  let disabled=button.disabled;const observed:Array<Cell|null>=[];
  Object.defineProperty(button,'disabled',{configurable:true,enumerable:true,get:()=>disabled,set(value:boolean){if(value)observed.push(active);disabled=value;}});
  return observed;
}
function overflowingLatest() {
  const s=setup();s.source.append('retained line');s.reader.clientHeight=40;s.reader.scrollHeight=160;s.chat.show('/say draft');
  s.input.setSelectionRange(2,6,'backward');s.reader.scrollTop=0;send(s.reader,'scroll');expect(s.named('Latest').disabled).toBe(false);return s;
}
it('moves focused Latest into the reader before disabling and restores the draft through Escape',()=>{
  const s=overflowingLatest(),latest=s.named('Latest'),observed=disablingFocus(latest);latest.focus();
  send(latest,'click');expect(s.reader.scrollTop).toBe(160);expect(latest.disabled).toBe(true);expect(observed).toEqual([s.reader]);expect(active).toBe(s.reader);
  const tab=send(s.root,'keydown',{key:'Tab'});expect(tab.event.defaultPrevented).toBe(false);send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();
  const escape=send(s.root,'keydown',{key:'Escape'});expect(escape.event.defaultPrevented).toBe(true);expect(active).toBe(s.input);
  expect([s.input.selectionStart,s.input.selectionEnd,s.input.selectionDirection]).toEqual([2,6,'backward']);expect(s.input.value).toBe('/say draft');expect(s.chat.open).toBe(true);expect(s.close).not.toHaveBeenCalled();expect(s.submit).not.toHaveBeenCalled();
  s.input.setSelectionRange(1,4,'forward');send(s.named('Read recent chat'),'click');send(s.named('Back to chat'),'click');expect(active).toBe(s.input);expect([s.input.selectionStart,s.input.selectionEnd]).toEqual([1,4]);expect(s.submit).not.toHaveBeenCalled();
});
it.each(['viewport','webfont','message render']as const)('repairs focused Latest before a %s update disables it without a click',trigger=>{
  const s=overflowingLatest(),latest=s.named('Latest'),observed=disablingFocus(latest);latest.focus();s.reader.clientHeight=180;
  if(trigger==='viewport')viewportEvents.dispatchEvent(new Event('resize'));
  else if(trigger==='webfont')fontEvents.dispatchEvent(new Event('loadingdone'));
  else s.source.append('new current-session line');
  expect(observed).toEqual([s.reader]);expect(latest.disabled).toBe(true);expect(active).toBe(s.reader);expect(s.chat.open).toBe(true);expect(s.close).not.toHaveBeenCalled();expect(s.submit).not.toHaveBeenCalled();
});
it.each(['entry','settings']as const)('does not steal %s focus when Latest becomes disabled',target=>{
  const s=overflowingLatest();if(target==='settings')send(s.named('Chat text size settings'),'click');const expected=active,focus=vi.spyOn(s.reader,'focus');s.reader.clientHeight=180;
  viewportEvents.dispatchEvent(new Event('resize'));expect(s.named('Latest').disabled).toBe(true);expect(active).toBe(expected);expect(focus).not.toHaveBeenCalled();expect(s.submit).not.toHaveBeenCalled();expect(s.close).not.toHaveBeenCalled();
});
it('never repairs Latest focus from hidden or disposed layout and source callbacks',()=>{
  const s=overflowingLatest();s.named('Latest').focus();const focus=vi.spyOn(s.reader,'focus');s.chat.hide();const outside=new Cell();outside.focus();s.reader.clientHeight=180;
  ReaderResize.instances[0].deliver();viewportEvents.dispatchEvent(new Event('resize'));fontEvents.dispatchEvent(new Event('loadingdone'));s.source.append('while hidden');expect(active).toBe(outside);expect(focus).not.toHaveBeenCalled();
  s.chat.dispose();ReaderResize.instances[0].deliver();viewportEvents.dispatchEvent(new Event('resize'));fontEvents.dispatchEvent(new Event('loadingdone'));s.source.append('after dispose');expect(active).toBe(outside);expect(focus).not.toHaveBeenCalled();expect(s.submit).not.toHaveBeenCalled();expect(s.close).toHaveBeenCalledOnce();
});
