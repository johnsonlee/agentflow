import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {ChatInput} from '../src/ui/chatInput';
import {CHAT_TEXT_SIZE_KEY, type ChatStorage} from '../src/ui/chat-text-size';

/** Minimal event/focus fixture; does not emulate native layout, tab order or select defaults. */
class Cell extends EventTarget {
  children: Cell[]=[]; parent: Cell|null=null; className='';textContent='';hidden=false;value='';type='';
  selectionStart:number|null=0;selectionEnd:number|null=0;selectionDirection:'forward'|'backward'|'none'='none';
  scrollTop=0;scrollHeight=0;clientHeight=0;offsetTop=0;offsetHeight=0;
  setSelectionRange(start:number,end:number,direction:'forward'|'backward'|'none'='none'):void {this.selectionStart=Math.min(start,this.value.length);this.selectionEnd=Math.min(end,this.value.length);this.selectionDirection=direction;}
  attrs:Record<string,string>={};styles:Record<string,string>={};
  style={setProperty:(key:string,value:string)=>{this.styles[key]=value;}};
  append(...nodes:Cell[]):void {for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  appendChild(node:Cell):Cell {this.append(node);return node;}
  setAttribute(key:string,value:string):void {this.attrs[key]=value;}
  focus():void {if(active===this)return;const old=active;active=null;old?.dispatchEvent(new Event('blur'));active=this;}
  blur():void {if(active===this){active=null;this.dispatchEvent(new Event('blur'));}}
  remove():void {if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
}
let active:Cell|null=null;
const all=(root:Cell):Cell[]=>[root,...root.children.flatMap(all)];
function setup(storage:ChatStorage=()=>({getItem:()=>null,setItem:()=>{}})) {
  const parent=new Cell(),submit=vi.fn(),close=vi.fn();
  const chat=new ChatInput(parent as unknown as HTMLElement,submit,close,storage);
  const root=chat.root as unknown as Cell,input=chat.input as unknown as Cell;
  const named=(label:string)=>(all(parent).find(n=>n.attrs['aria-label']===label)??all(parent).find(n=>n.textContent===label))!;
  return {chat,parent,root,input,submit,close,named};
}
function send(node:Cell,type:string,fields:Record<string,unknown>={}) {
  const event=new Event(type,{cancelable:true,bubbles:true});Object.assign(event,fields);
  const stop=vi.spyOn(event,'stopPropagation');node.dispatchEvent(event);return{event,stop};
}
beforeEach(()=>{active=null;vi.stubGlobal('window',new EventTarget());vi.stubGlobal('document',{createElement:()=>new Cell(),get activeElement(){return active;}});});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it('opens settings without command dispatch, restores draft focus and closes chat only on second Escape',()=>{
  const s=setup();s.chat.show('/time set day');send(s.named('Chat text size settings'),'click');
  expect(active).toBe(s.named('Chat text size'));expect(s.named('Chat text size settings').attrs['aria-expanded']).toBe('true');
  send(s.root,'submit');expect(s.submit).not.toHaveBeenCalled();expect(s.close).not.toHaveBeenCalled();
  const first=send(s.root,'keydown',{key:'Escape'});expect(first.event.defaultPrevented).toBe(true);expect(active).toBe(s.input);expect(s.input.value).toBe('/time set day');expect(s.chat.open).toBe(true);
  send(s.root,'keydown',{key:'Escape'});expect(s.chat.open).toBe(false);expect(s.close).toHaveBeenCalledOnce();expect(s.submit).not.toHaveBeenCalled();
});
it('changes size immediately, persists only preference, and cold construction restores/reset restores default',()=>{
  const data=new Map<string,string>();const storage=()=>({getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}});
  const s=setup(storage);s.chat.show();send(s.named('Chat text size settings'),'click');const select=s.named('Chat text size');select.value='24';send(select,'change');
  expect(s.parent.styles['--chat-text-size']).toBe('24px');expect([...data.keys()]).toEqual([CHAT_TEXT_SIZE_KEY]);
  s.chat.dispose();const cold=setup(storage);expect(cold.parent.styles['--chat-text-size']).toBe('24px');cold.chat.show();send(cold.named('Chat text size settings'),'click');send(cold.named('Reset text size'),'click');
  expect(cold.parent.styles['--chat-text-size']).toBe('13px');expect(setup(storage).parent.styles['--chat-text-size']).toBe('13px');expect(cold.submit).not.toHaveBeenCalled();
});
it('write denial retains session size and reports refusal without a world operation or command',()=>{
  const s=setup(()=>({getItem:()=>null,setItem:()=>{throw new Error('quota');}}));s.chat.show();send(s.named('Chat text size settings'),'click');const select=s.named('Chat text size');select.value='20';send(select,'change');
  expect(s.parent.styles['--chat-text-size']).toBe('20px');expect(all(s.parent).find(n=>n.attrs.role==='status')?.textContent).toContain('could not be saved');expect(s.submit).not.toHaveBeenCalled();expect(s.close).not.toHaveBeenCalled();
});
it('isolates gameplay events without canceling native typing/tab/select/touch defaults',()=>{
  const s=setup();s.chat.show();
  for(const [type,fields]of [['keydown',{key:'w'}],['keydown',{key:'Tab'}],['keyup',{key:'w'}],['pointerdown',{}],['pointerup',{}],['click',{}]] as const){
    const result=send(s.root,type,fields);expect(result.stop).toHaveBeenCalledOnce();expect(result.event.defaultPrevented).toBe(false);
  }
  s.input.value=' /say one ';send(s.root,'submit');expect(s.submit).toHaveBeenCalledOnce();expect(s.submit).toHaveBeenCalledWith('/say one');expect(s.close).toHaveBeenCalledOnce();
});
it('rejects invalid select values and queued hidden or disposed actions; dispose never resumes input',()=>{
  const writes=vi.fn();const s=setup(()=>({getItem:()=>null,setItem:writes}));s.chat.show();send(s.named('Chat text size settings'),'click');const select=s.named('Chat text size'),reset=s.named('Reset text size'),toggle=s.named('Chat text size settings');
  select.value='999';send(select,'change');expect(select.value).toBe('13');expect(writes).not.toHaveBeenCalled();
  s.chat.hide();select.value='24';send(select,'change');send(reset,'click');expect(writes).not.toHaveBeenCalled();
  s.chat.show('/code keep');s.chat.dispose();s.chat.dispose();send(toggle,'click');send(select,'change');send(reset,'click');send(s.root,'submit');s.chat.show();
  expect(s.parent.children).toEqual([]);expect(s.chat.open).toBe(false);expect(s.submit).not.toHaveBeenCalled();expect(writes).not.toHaveBeenCalled();expect(s.close).toHaveBeenCalledOnce();
});
