/** Session-only bounded app reader, not native chat-history or narration calibration. */
export interface RecentChatMessage {readonly id:number;readonly text:string}
export type RecentChatSnapshot=ReadonlyArray<RecentChatMessage>;
export interface RecentChatSource {
  snapshot():RecentChatSnapshot;
  subscribe(listener:(messages:RecentChatSnapshot)=>void):()=>void;
}
export class RecentChat implements RecentChatSource {
  private messages:RecentChatMessage[]=[];
  private readonly listeners=new Set<(messages:RecentChatSnapshot)=>void>();
  private nextId=1;private publishing=false;private disposed=false;private errors=0;
  get observerErrors():number{return this.errors;}
  snapshot():RecentChatSnapshot{return Object.freeze([...this.messages]);}
  subscribe(listener:(messages:RecentChatSnapshot)=>void):()=>void {
    if(this.disposed)return()=>{};
    this.listeners.add(listener);return()=>{this.listeners.delete(listener);};
  }
  append(text:string):void {
    if(this.disposed||typeof text!=='string')return;
    this.messages.push(Object.freeze({id:this.nextId,text}));
    this.nextId=this.nextId===Number.MAX_SAFE_INTEGER?1:this.nextId+1;
    if(this.messages.length>8)this.messages.shift();
    // A reentrant append updates bounded state but never recursively broadcasts.
    // Later listeners read the latest snapshot in this same finite notification pass.
    if(this.publishing)return;
    this.publishing=true;
    try {
      for(const listener of [...this.listeners]){
        if(this.disposed)break;if(!this.listeners.has(listener))continue;
        try{listener(this.snapshot());}catch{this.errors=Math.min(Number.MAX_SAFE_INTEGER,this.errors+1);}
      }
    }finally{this.publishing=false;}
  }
  dispose():void {
    if(this.disposed)return;this.disposed=true;this.listeners.clear();this.messages=[];
  }
}
