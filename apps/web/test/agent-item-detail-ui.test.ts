import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { CodeBuilderScreen, type CodeBuilderHost } from "../src/ui/codeBuilder";
import type { CodeProgram } from "@craft/engine";
let active: Cell | null = null, htmlWrites = 0;
class Cell extends EventTarget {
 tagName="";selected=false;
 children: Cell[]=[]; parent:Cell|null=null; className="";textContent="";hidden=false;value="";placeholder="";id="";disabled=false;draggable=false;type="";min="";max="";
 scrolledIntoView=false;
 scrollIntoView(){this.scrolledIntoView=true;}
 dataset:Record<string,string>={};attributes:Record<string,string>={};selectionStart=0;selectionEnd=0;
 append(...cells:Cell[]){for(const c of cells){this.children.push(c);c.parent=this;if(c.selected)this.value=c.value;}}
 appendChild(c:Cell){this.append(c);return c;}
 replaceChildren(...cells:Cell[]){for(const c of this.children)c.parent=null;this.children=[];this.append(...cells);}
 setAttribute(k:string,v:string){this.attributes[k]=v;}
 focus(){active=this;}
 setSelectionRange(start:number,end:number){this.selectionStart=start;this.selectionEnd=end;}
 set innerHTML(_value:string){htmlWrites++;throw Error('Source must never render as HTML');}
 override dispatchEvent(e:Event){let stopped=false;const stop=e.stopPropagation.bind(e);e.stopPropagation=()=>{stopped=true;stop();};let node:Cell|null=this;while(node){EventTarget.prototype.dispatchEvent.call(node,e);if(stopped||!e.bubbles)break;node=node.parent;}return !e.defaultPrevented;}
}
const all=(r:Cell):Cell[]=>[r,...r.children.flatMap(all)];
function fixture(programs:CodeProgram[]=[]){const parent=new Cell(),host:CodeBuilderHost={programs,run:vi.fn(),stop:vi.fn(),running:()=>false,giveHeldToAgent:vi.fn(()=>''),save:vi.fn()},closed=vi.fn(),ui=new CodeBuilderScreen(parent as unknown as HTMLElement,host,closed);ui.show();return{parent,host,closed,ui};}
const button=(r:Cell,text:string)=>all(r).find(c=>c.textContent===text)!;
const field=(r:Cell,label:string)=>all(r).find(c=>c.attributes['aria-label']===label)!;
const click=(c:Cell)=>c.dispatchEvent(new Event('click',{bubbles:true}));
const input=(c:Cell,value:string)=>{c.value=value;c.dispatchEvent(new Event('input',{bubbles:true}));};
const change=(c:Cell,value:string)=>{c.value=value;c.dispatchEvent(new Event('change',{bubbles:true}));};
const open=(r:Cell)=>click(button(r,'Create program from code'));
const oldProgram=():CodeProgram=>({name:'Old finite program',trigger:{type:'chat',command:'old'},blocks:[{type:'command',cmd:{op:'turn',side:'left'}}]});
beforeEach(()=>{active=null;htmlWrites=0;vi.stubGlobal('document',{createElement:(tag:string)=>Object.assign(new Cell(),{tagName:tag.toUpperCase()})});vi.stubGlobal('Option',class extends Cell{constructor(text:string,value:string,_defaultSelected=false,selected=false){super();this.textContent=text;this.value=value;this.selected=selected;}});});
afterEach(()=>vi.unstubAllGlobals());


import { stackId } from "@craft/engine";
it('named identity and Empty choices keep internal ID out of labels, one-based slots and inert nested branches',()=>{
 const {parent,host,ui}=fixture();click(all(parent).find(c=>c.dataset.palette==='if-item-detail')!);
 const slot=field(parent,'Item type slot'),choice=field(parent,'Equals item type');expect(slot.min).toBe('1');expect(slot.max).toBe('27');
 expect(choice.children.find(c=>c.value==='0')?.textContent).toBe('Empty');
 const iron=choice.children.find(c=>c.value===String(stackId('iron_pickaxe')))!;expect(iron.textContent).toContain('Iron Pickaxe');expect(iron.textContent).not.toContain(String(stackId('iron_pickaxe')));
 change(slot,'27');change(choice,String(stackId('iron_pickaxe')));
 const then=all(parent).find(c=>c.dataset.drop==='then')!;click(then);click(all(parent).find(c=>c.dataset.palette==='turn')!);
 const otherwise=all(parent).find(c=>c.dataset.drop==='else')!;click(otherwise);click(all(parent).find(c=>c.dataset.palette==='if-item-detail')!);
 const snapshot=ui.prepareProgramSnapshot();expect(snapshot.ok).toBe(true);if(snapshot.ok)expect(snapshot.programs[0].blocks).toMatchObject([{type:'if-item-detail',slot:26,equals:stackId('iron_pickaxe'),then:[{type:'command',cmd:{op:'turn'}}],else:[{type:'if-item-detail',slot:0,equals:0}]}]);
 expect(host.run).not.toHaveBeenCalled();expect(htmlWrites).toBe(0);
});
for(const [label,value]of[['Item type slot','0'],['Item type slot','28'],['Item type slot',''],['Equals item type',''],['Equals item type','100000'],['Equals item type','3.5']])
it(`invalid identity field ${label}/${value} preserves the saved program and refuses Run`,()=>{
 const {parent,host,ui}=fixture([oldProgram()]);click(all(parent).find(c=>c.dataset.palette==='if-item-detail')!);change(field(parent,label),value);
 expect(ui.uncommittedProgramIssue()).toBeTruthy();const snapshot=ui.prepareProgramSnapshot();expect(snapshot.ok).toBe(true);if(snapshot.ok){expect(snapshot.warning).toBeTruthy();expect(snapshot.programs).toEqual([oldProgram()]);}
 click(button(parent,'▶ Run'));expect(host.run).not.toHaveBeenCalled();
});
for(const language of['javascript','python'])it(`${language} nested identity/count/space conversion saves coherent Blocks without action`,()=>{
 const {parent,host}=fixture([oldProgram()]);open(parent);change(field(parent,'Code language'),language);
 const id=stackId('stone');input(field(parent,'Source code'),language==='javascript'?`if (agent.getItemDetail(5) === ${id}) { if (agent.getItemCount(5) === 5) { agent.turn(LEFT_TURN); } } else { if (agent.getItemSpace(1) === 64) { agent.turn(RIGHT_TURN); } }`:`if agent.get_item_detail(5) == ${id}:\n    if agent.get_item_count(5) == 5:\n        agent.turn(TurnDirection.LEFT)\nelse:\n    if agent.get_item_space(1) == 64:\n        agent.turn(TurnDirection.RIGHT)`);
 input(field(parent,'New program name'),'Identity decision');click(button(parent,'Create block program'));
 expect(host.programs).toHaveLength(2);expect(host.programs[1].blocks).toMatchObject([{type:'if-item-detail',slot:4,equals:id,then:[{type:'if-item-count'}],else:[{type:'if-item-space'}]}]);
 expect(host.save).toHaveBeenCalledTimes(1);expect(host.run).not.toHaveBeenCalled();expect(htmlWrites).toBe(0);
 expect(all(parent).find(c=>c.dataset.type==='if-item-detail')).toBeTruthy();
});
it('unsupported identity suffix retains editable source and old program, without partial action',()=>{
 const {parent,host}=fixture([oldProgram()]);open(parent);input(field(parent,'Source code'),'if (agent.getItemDetail(1) === 0) { agent.turn(LEFT_TURN); }\neval("no");');
 input(field(parent,'New program name'),'Bad tail');click(button(parent,'Create block program'));expect(host.programs).toEqual([oldProgram()]);expect(host.run).not.toHaveBeenCalled();expect(field(parent,'Source code').value).toContain('eval');expect(htmlWrites).toBe(0);
});
