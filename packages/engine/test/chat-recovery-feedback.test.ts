import {CameraStore}from "../src/education/placed-camera";
import { PlayerStatusOwner } from "../src/simulation/status-effects";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Game } from "../../../apps/web/src/application/game";
import { ChatInput } from "../../../apps/web/src/ui/hud";
// Faithful DOM/event API boundary for the actual ChatInput, without layout simulation.
let activeCell:Cell|null=null;
class Cell extends EventTarget {
 children:Cell[]=[];parent:Cell|null=null;hidden=false;value="";className="";textContent="";
  selectionStart:number|null=0;selectionEnd:number|null=0;selectionDirection:'forward'|'backward'|'none'='none';
  scrollTop=0;scrollHeight=0;clientHeight=0;offsetTop=0;offsetHeight=0;
  setSelectionRange(start:number,end:number,direction:'forward'|'backward'|'none'='none'):void {this.selectionStart=Math.min(start,this.value.length);this.selectionEnd=Math.min(end,this.value.length);this.selectionDirection=direction;}
 attributes:Record<string,string>={};styles:Record<string,string>={};
 style={setProperty:(name:string,value:string)=>{this.styles[name]=value;}};
 appendChild(node:Cell):Cell {node.remove();node.parent=this;this.children.push(node);return node;}
 append(...nodes:Cell[]):void {for(const node of nodes)this.appendChild(node);}
 setAttribute(name:string,value:string):void {this.attributes[name]=value;}
 focus():void {if(activeCell===this)return;const old=activeCell;activeCell=null;old?.dispatchEvent(new Event('blur'));activeCell=this;}
 blur():void {if(activeCell===this){activeCell=null;this.dispatchEvent(new Event('blur'));}}
 remove():void {if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
 submit():void {this.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));}
}
beforeEach(()=>{activeCell=null;vi.stubGlobal("window",new EventTarget());vi.stubGlobal("document",{createElement:()=>new Cell(),get activeElement(){return activeCell;}});});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it.each([["player status","Damaged player status. Export a backup before using commands"],["saved items","Saved items need repair. Export a backup before using commands"]])("actual ChatInput submit publishes %s refusal once and preserves owners",(section,expected)=>{
 const g=Object.assign(Object.create(Game.prototype), { cameras:new CameraStore(), statusOwner: new PlayerStatusOwner(), statusVisualSeconds: 0, brewingStands: new Map(), brewingIssues: [], chests:new Map(),chestIssues:[] });Object.assign(g,{recoverySections:[section],hud:{setCameraAction:vi.fn(),message:vi.fn()},inventory:{slots:[{id:829,count:1}]},body:{position:{x:1,y:32,z:1}}});
 const before=JSON.stringify([g.inventory,g.body]);const close=vi.fn();const chat=new ChatInput(new Cell() as unknown as HTMLElement,text=>g.runChat(text),close);
 chat.show("  /tp 0 100 0  ");(chat.root as unknown as Cell).submit();expect(chat.open).toBe(false);expect(close).toHaveBeenCalledOnce();expect(JSON.stringify([g.inventory,g.body])).toBe(before);
 expect(g.hud.message).toHaveBeenCalledOnce();expect(g.hud.message).toHaveBeenCalledWith(expected);
});
it("actual ordinary ChatInput submit still publishes once",()=>{
 const g=Object.assign(Object.create(Game.prototype), { cameras:new CameraStore(), statusOwner: new PlayerStatusOwner(), statusVisualSeconds: 0, brewingStands: new Map(), brewingIssues: [], chests:new Map(),chestIssues:[] });Object.assign(g,{recoverySections:[],dead:false,leashes:{busy:false},balloons:{busy:false},hud:{setCameraAction:vi.fn(),message:vi.fn()}});
 const chat=new ChatInput(new Cell() as unknown as HTMLElement,text=>g.runChat(text),()=>{});chat.show(" hello ");(chat.root as unknown as Cell).submit();expect(g.hud.message).toHaveBeenCalledOnce();expect(g.hud.message).toHaveBeenCalledWith("<Player> hello");
});
