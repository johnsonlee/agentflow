import {BOOK_PAGE_CHARS} from '@craft/engine';
import type {ChatStorage} from './chat-text-size';

/** UI app policies, not native Education speed/voice calibration. */
export const CHAT_SPEECH_RATES = [0.75, 1, 1.25, 1.5] as const;
export type ChatSpeechRate = typeof CHAT_SPEECH_RATES[number];
export interface ChatVoice {readonly key:string;readonly name:string;readonly lang:string}
export interface ChatSpeechCallbacks {start():void;end():void;error(code:string):void;pause?():void;resume?():void}
export interface ChatSpeechPort {
  voices():readonly ChatVoice[];
  state():{pending:boolean;speaking:boolean;paused:boolean};
  /** Releases event listeners/references only; cancel remains an explicit global operation. */
  speak(text:string,voiceKey:string,rate:ChatSpeechRate,callbacks:ChatSpeechCallbacks):()=>void;
  pause():void;resume():void;cancel():void;
  subscribeVoices(listener:()=>void):()=>void;
}
export const CHAT_SPEECH_KEY='craft.ui.chat-read-aloud.v1';
export const BOOK_SPEECH_KEY='craft.ui.book-read-aloud.v1';
export type SpeechPreferenceKey=typeof CHAT_SPEECH_KEY|typeof BOOK_SPEECH_KEY;
export type SpeechTextContext='chat'|'book-page';
export interface ChatSpeechPreference {version:1;rate:ChatSpeechRate;voice:string|null}
const defaultPreference=():ChatSpeechPreference=>({version:1,rate:1,voice:null});
export function isChatSpeechRate(value:unknown):value is ChatSpeechRate {
  return typeof value==='number'&&CHAT_SPEECH_RATES.some(rate=>rate===value);
}
function validPreference(value:unknown):value is ChatSpeechPreference {
  if(typeof value!=='object'||value===null||Array.isArray(value))return false;
  const keys=Object.keys(value);
  if(keys.length!==3||!keys.includes('version')||!keys.includes('rate')||!keys.includes('voice'))return false;
  const descriptors=Object.getOwnPropertyDescriptors(value);
  for(const key of keys)if(!('value'in descriptors[key]))return false;
  const version:unknown=descriptors.version.value,rate:unknown=descriptors.rate.value,voice:unknown=descriptors.voice.value;
  return version===1&&isChatSpeechRate(rate)&&(voice===null||(typeof voice==='string'&&voice.length>0&&voice.length<=2048));
}
export function readChatSpeechPreference(storage:ChatStorage,key:SpeechPreferenceKey=CHAT_SPEECH_KEY):ChatSpeechPreference {
  try{const raw=storage().getItem(key);if(raw===null)return defaultPreference();const value:unknown=JSON.parse(raw);return validPreference(value)?{version:1,rate:value.rate,voice:value.voice}:defaultPreference();}catch{return defaultPreference();}
}
export function writeChatSpeechPreference(storage:ChatStorage,value:unknown,key:SpeechPreferenceKey=CHAT_SPEECH_KEY):boolean {
  if(!validPreference(value))return false;
  try{storage().setItem(key,JSON.stringify(value));return true;}catch{return false;}
}
/** One coordinator lease per actual browser port. Foreign code can still use the public
 * global API; it cannot be enumerated/owned by this app. No universal isolation claim. */
export interface ChatSpeechScheduler {now():number;schedule(callback:()=>void,delay:number):()=>void}
const realScheduler:ChatSpeechScheduler={now:()=>performance.now(),schedule:(callback,delay)=>{const id=setTimeout(callback,delay);return()=>clearTimeout(id);}};
const ACK_MS=1500,CLEANUP_MS=2000,INTERVAL_MS=50,ACK_READS=32,CLEANUP_READS=42;
const RELOAD_MESSAGE='Speech controls did not settle. Reload the page before trying read aloud again.';
interface Task {cancel:(()=>void)|null;fired:boolean}
interface Request {kind:'pause'|'resume';deadline:number;reads:number;task:Task|null}
interface Session {kind:'active';token:object;release:()=>void;pausedByUs:boolean;issued:boolean;pauseOutstanding:boolean;resumeOutstanding:boolean;request:Request|null}
interface Cleanup {kind:'cleanup';closed:boolean;owner:object;session:Session;deadline:number;reads:number;task:Task|null;resumed:boolean;phase:ChatSpeechPhase;message:string;notify:object}
/** No utterance, listener, text, UI callback or model reference survives quarantine. */
interface Quarantine {kind:'unresolved';pauseOutstanding:boolean;resumeOutstanding:boolean}
type Lease=Session|Cleanup|Quarantine;
const leases=new WeakMap<ChatSpeechPort,Lease>();
const listeners=new WeakMap<ChatSpeechPort,Set<{owner:object;notify:()=>void}>>();
function notifyCoordinator(port:ChatSpeechPort,except:object):void {
  for(const entry of [...(listeners.get(port)??[])])if(entry.owner!==except){try{entry.notify();}catch{/* Isolate UI observers. */}}
}
function readState(port:ChatSpeechPort):{pending:boolean;speaking:boolean;paused:boolean} {
  const value:unknown=port.state();
  if(typeof value!=='object'||value===null)throw new Error('Speech state is unavailable');
  const fields=Object.getOwnPropertyDescriptors(value);
  const pending=fields.pending,speaking=fields.speaking,paused=fields.paused;
  if(!pending||!speaking||!paused||!('value'in pending)||!('value'in speaking)||!('value'in paused)||typeof pending.value!=='boolean'||typeof speaking.value!=='boolean'||typeof paused.value!=='boolean')throw new Error('Speech state is malformed');
  return{pending:pending.value,speaking:speaking.value,paused:paused.value};
}
export type ChatSpeechPhase='idle'|'starting'|'speaking'|'paused'|'pausing'|'resuming'|'stopping'|'error'|'unavailable';
export class ChatSpeech {
  private session:Session|null=null;
  private readonly owner={};
  private disposed=false;
  private generation:object={};
  private lastOperationError:string|null=null;
  private readonly unsubscribe:()=>void;
  private readonly unsubscribeCoordinator:()=>void;
  private available:readonly ChatVoice[]=[];
  private selected:string|null;
  private speed:ChatSpeechRate;
  private currentPhase:ChatSpeechPhase='idle';
  private message='Choose a local voice, then Read aloud.';
  constructor(private readonly port:ChatSpeechPort|null,preference:ChatSpeechPreference,private readonly changed:()=>void,private readonly context:SpeechTextContext='chat',private readonly scheduler:ChatSpeechScheduler=realScheduler) {
    this.selected=preference.voice;this.speed=preference.rate;
    if(port){
      const entries=listeners.get(port)??new Set<{owner:object;notify:()=>void}>();
      const entry={owner:this.owner,notify:()=>this.emit()};entries.add(entry);listeners.set(port,entries);
      this.unsubscribeCoordinator=()=>{entries.delete(entry);if(!entries.size)listeners.delete(port);};
    }else this.unsubscribeCoordinator=()=>{};
    try{this.unsubscribe=port?.subscribeVoices(()=>this.refresh())??(()=>{});}catch(error){this.unsubscribeCoordinator();throw error;}
    this.refresh();
  }
  get state(){
    const lease=this.port?leases.get(this.port):undefined,cleanup=lease?.kind==='cleanup'&&lease.owner===this.owner;
    const unresolved=lease?.kind==='unresolved';
    return{phase:unresolved?'error' as const:cleanup?'stopping' as const:this.currentPhase,message:unresolved?RELOAD_MESSAGE:this.message,
      voices:this.available,voice:this.selected,rate:this.speed,owned:this.session!==null||cleanup,active:this.session!==null,
      controlPending:this.session?.request!==null&&this.session!==null,blocked:lease!==undefined,lastOperationError:this.lastOperationError};
  }
  get preference():ChatSpeechPreference{return{version:1,rate:this.speed,voice:this.selected};}
  private emit():void {if(!this.disposed){try{this.changed();}catch{/* A UI observer cannot escape a speech callback. */}}}
  private report(phase:ChatSpeechPhase,message:string):void {this.currentPhase=phase;this.message=message;this.emit();}
  refresh():void {
    if(this.disposed)return;
    const generation=this.generation,session=this.session;
    const unchanged=()=>!this.disposed&&this.generation===generation&&this.session===session;
    try{
      const voices=Object.freeze((this.port?.voices()??[]).map(voice=>Object.freeze({...voice})));
      if(!unchanged())return;this.available=voices;
    }catch(error){
      this.remember(error);if(!unchanged())return;this.available=[];
      try{if(session)this.retire(session,true);}catch(cleanup){this.remember(cleanup);}
      if(!this.disposed&&this.generation===generation&&!this.session)this.report('error','Local voices could not be read.');return;
    }
    if(session&&!this.available.some(voice=>voice.key===this.selected)){
      try{this.retire(session,true);}catch(error){this.remember(error);if(!this.disposed&&this.generation===generation)this.report('error','Read aloud cleanup failed.');return;}
      if(this.disposed||this.generation!==generation||this.session)return;
    }
    if(!this.port||!this.available.length)this.report('unavailable','Read aloud is unavailable: no local voice is available.');
    else if(!this.session&&!this.blocked())this.report('idle',this.available.some(voice=>voice.key===this.selected)?this.context==='book-page'?'Ready to read this page.':'Ready to read recent chat.':'Choose a local voice, then Read aloud.');
    else this.emit();
  }
  selectVoice(key:string):boolean {
    if(this.disposed||this.blocked()||!this.available.some(voice=>voice.key===key))return false;
    this.selected=key;this.report('idle',this.context==='book-page'?'Ready to read this page.':'Ready to read recent chat.');return true;
  }
  selectRate(rate:unknown):boolean {
    if(this.disposed||this.blocked()||!isChatSpeechRate(rate))return false;
    this.speed=rate;this.emit();return true;
  }
  private current(session:Session):boolean {
    return !this.disposed&&this.generation===session.token&&this.session===session&&this.port!==null&&leases.get(this.port)===session;
  }
  private remember(error:unknown):string {
    const message=error instanceof Error?error.message:'unknown error';this.lastOperationError=message;return message;
  }
  start(messages:readonly {readonly text:string}[]):void {
    if(this.disposed||this.session)return;
    if(this.blocked()){this.report('error',this.port&&leases.get(this.port)?.kind==='unresolved'?RELOAD_MESSAGE:'Speech is already in use. Stop it in its owning app before reading here.');return;}
    const attempt={};this.generation=attempt;
    const active=()=>!this.disposed&&this.generation===attempt;
    let session:Session|null=null;
    try{
      // refresh and state can synchronously notify/reenter/dispose. No lease may be
      // committed using lifecycle observations from before those boundaries.
      this.refresh();if(!active()||this.session)return;
      const port=this.port,selected=this.selected;
      if(!port||selected===null||!this.available.some(voice=>voice.key===selected)){this.report('unavailable','Choose an available local voice to read aloud.');return;}
      if(messages.length>(this.context==='book-page'?1:8)){this.report('error',this.context==='book-page'?'Only the current page text can be read.':'Only the current last eight messages can be read.');return;}
      const text=messages.map(message=>message.text).join('\n');
      if(!active()||this.session)return;
      if(!text.trim()){this.report('idle',this.context==='book-page'?'No page text to read.':'No recent chat to read.');return;}
      if(text.length>(this.context==='book-page'?BOOK_PAGE_CHARS:8192)){this.report('error',this.context==='book-page'?'This page text is too long to read aloud. Your book is unchanged.':'Recent chat is too long to read aloud. The visual reader is unchanged.');return;}
      const state=readState(port);if(!active()||this.session)return;
      if(leases.has(port)||state.pending||state.speaking||state.paused){this.report('error','Speech is already in use. Stop it in its owning app before reading here.');return;}
      const acquired:Session={kind:'active',token:attempt,release:()=>{},pausedByUs:false,issued:false,pauseOutstanding:false,resumeOutstanding:false,request:null};session=acquired;
      this.session=acquired;leases.set(port,acquired);this.report('starting','Starting read aloud.');
      if(!this.current(acquired)){this.retire(acquired,false);return;}
      acquired.issued=true;
      const release=port.speak(text,selected,this.speed,{
        start:()=>{if(this.current(acquired)&&!acquired.request)this.report(acquired.pausedByUs?'paused':'speaking',acquired.pausedByUs?'Reading paused.':this.context==='book-page'?'Reading current page text.':'Reading recent chat.');},
        pause:()=>this.wake(acquired),resume:()=>this.wake(acquired),
        end:()=>this.complete(acquired,'idle','Reading finished.'),
        error:code=>this.complete(acquired,'error',`Read aloud failed: ${code}.`)
      });
      if(this.current(acquired))acquired.release=release;else release();
    }catch(error){
      const message=this.remember(error);
      // A synchronous callback may already have ended A and explicitly started B.
      // The old call's late exception is retained, never applied to B.
      if(!active())return;
      if(session&&this.current(session)){try{this.retire(session,true,'error',`Read aloud could not start: ${message}.`);}catch(cleanup){this.remember(cleanup);}}
      if(active()&&!this.blocked())this.report('error',`Read aloud could not start: ${message}.`);
    }
  }
  private blocked():boolean {return this.port!==null&&leases.has(this.port);}
  private clearTask(target:{task:Task|null}):void {
    const task=target.task;target.task=null;
    if(task?.cancel){try{task.cancel();}catch(error){this.remember(error);}}
  }
  private clearRequest(session:Session):void {if(session.request){this.clearTask(session.request);session.request=null;}}
  /** Reserve task identity before calling the scheduler: even a hostile synchronous
   * scheduler cannot publish a stale handle or grow an unbounded observation loop. */
  private schedule(target:{task:Task|null},valid:()=>boolean,observe:()=>void):void {
    if(target.task||!valid())return;
    const task:Task={cancel:null,fired:false};target.task=task;
    try{
      const cancel=this.scheduler.schedule(()=>{task.fired=true;if(target.task!==task||!valid())return;target.task=null;observe();},INTERVAL_MS);
      if(target.task===task&&!task.fired&&valid())task.cancel=cancel;else cancel();
    }catch(error){if(target.task===task)target.task=null;throw error;}
  }
  private cleanupCurrent(cleanup:Cleanup):boolean {return !cleanup.closed&&this.port!==null&&leases.get(this.port)===cleanup;}
  private wake(session:Session):void {
    // Capture the exact request/cleanup BEFORE the callback-capable scheduler.
    const request=this.current(session)?session.request:null;
    const lease=this.port?leases.get(this.port):undefined;
    const cleanup=lease?.kind==='cleanup'&&lease.session===session?lease:null;
    try{
      if(request){this.schedule(request,()=>this.current(session)&&session.request===request,()=>this.observeRequest(session,request));return;}
      if(cleanup)this.schedule(cleanup,()=>this.cleanupCurrent(cleanup),()=>this.observeCleanup(cleanup));
    }catch(error){
      this.remember(error);
      if(cleanup&&this.cleanupCurrent(cleanup))this.quarantine(cleanup);
      else if(request)this.controlFailure(session,request,'Speech control observation could not be scheduled');
    }
  }
  private observeRequest(session:Session,request:Request):void {
    const port=this.port;if(!port||!this.current(session)||session.request!==request)return;
    try{
      const now=this.scheduler.now();
      if(!this.current(session)||session.request!==request)return;
      if(request.reads>=ACK_READS||now>=request.deadline){this.controlFailure(session,request,'Speech control acknowledgement timed out');return;}
      request.reads++;
      const state=readState(port);if(!this.current(session)||session.request!==request)return;
      if(request.kind==='pause'?state.paused:!state.paused){
        if(request.kind==='pause'){session.pauseOutstanding=false;session.pausedByUs=true;}else{session.resumeOutstanding=false;session.pausedByUs=false;}
        this.clearRequest(session);
        if(this.current(session))this.report(request.kind==='pause'?'paused':state.speaking?'speaking':'starting',request.kind==='pause'?'Reading paused.':'Reading resumed.');return;
      }
      this.schedule(request,()=>this.current(session)&&session.request===request,()=>this.observeRequest(session,request));
    }catch(error){this.remember(error);if(this.current(session)&&session.request===request)this.controlFailure(session,request,'Speech control could not be observed');}
  }
  private controlFailure(session:Session,request:Request,message:string):void {
    if(!this.current(session)||session.request!==request)return;
    this.remember(new Error(message));this.retire(session,true,'error',`Read aloud control failed: ${message}.`);
  }
  /** Detach only this exact active lease, then hold cleanup authority independently
   * of disposed UI. Repeated stop during cleanup is deliberately a true no-op. */
  private retire(session:Session,cancel:boolean,phase:ChatSpeechPhase='idle',message='Reading stopped.'):void {
    const port=this.port;if(!port||this.session!==session||leases.get(port)!==session)return;
    this.session=null;
    const cleanup:Cleanup={kind:'cleanup',closed:false,owner:this.owner,session,deadline:0,reads:0,task:null,resumed:false,phase,message,notify:this.generation};
    leases.set(port,cleanup);
    this.clearRequest(session);
    if(!this.cleanupCurrent(cleanup))return;
    try{cleanup.deadline=this.scheduler.now()+CLEANUP_MS;}catch(error){this.remember(error);this.quarantine(cleanup);return;}
    if(!this.cleanupCurrent(cleanup))return;
    if(cancel&&session.issued){
      try{port.cancel();}catch(error){
        this.remember(error);cleanup.phase='error';cleanup.message='Speech could not be stopped. Use your browser or device speech controls.';
      }
    }
    if(this.cleanupCurrent(cleanup))this.observeCleanup(cleanup);
  }
  private releaseEvents(session:Session):boolean {
    const release=session.release;session.release=()=>{};
    try{release();return true;}catch(error){this.remember(error);return false;}
  }
  private settle(cleanup:Cleanup):void {
    const port=this.port;if(!port||!this.cleanupCurrent(cleanup))return;
    cleanup.closed=true;this.clearTask(cleanup);
    const released=this.releaseEvents(cleanup.session);
    if(leases.get(port)!==cleanup)return;
    leases.delete(port);
    if(!this.disposed&&this.generation===cleanup.notify)this.report(released?cleanup.phase:'error',released?cleanup.message:'Read aloud cleanup failed.');
    notifyCoordinator(port,this.owner);
  }
  private quarantine(cleanup:Cleanup):void {
    const port=this.port;if(!port||!this.cleanupCurrent(cleanup))return;
    cleanup.closed=true;this.clearTask(cleanup);this.releaseEvents(cleanup.session);
    if(leases.get(port)!==cleanup)return;
    leases.set(port,{kind:'unresolved',pauseOutstanding:cleanup.session.pauseOutstanding,resumeOutstanding:cleanup.session.resumeOutstanding});
    if(!this.disposed&&this.generation===cleanup.notify)this.report('error',RELOAD_MESSAGE);
    notifyCoordinator(port,this.owner);
  }
  private observeCleanup(cleanup:Cleanup):void {
    const port=this.port;if(!port||!this.cleanupCurrent(cleanup))return;
    try{
      if(cleanup.reads>=CLEANUP_READS||this.scheduler.now()>=cleanup.deadline){this.quarantine(cleanup);return;}
      if(!this.cleanupCurrent(cleanup))return;
      cleanup.reads++;
      const state=readState(port);if(!this.cleanupCurrent(cleanup))return;
      const session=cleanup.session;
      // An observed paused state acknowledges our outstanding Pause. An empty,
      // unpaused snapshot alone cannot acknowledge a never-observed late Pause.
      if(session.pauseOutstanding&&state.paused){session.pauseOutstanding=false;session.pausedByUs=true;}
      if(session.resumeOutstanding&&!state.paused){session.resumeOutstanding=false;session.pausedByUs=false;}
      if(!state.pending&&!state.speaking){
        if(!state.paused&&!session.pauseOutstanding&&!session.resumeOutstanding){this.settle(cleanup);return;}
        if(state.paused&&session.pausedByUs&&!session.pauseOutstanding&&!session.resumeOutstanding&&!cleanup.resumed){
          cleanup.resumed=true;session.resumeOutstanding=true;
          port.resume();if(!this.cleanupCurrent(cleanup))return;
          // One observation can settle synchronous ports without another action.
          this.observeCleanup(cleanup);return;
        }
      }
      if(!this.disposed&&this.generation===cleanup.notify&&this.currentPhase!=='stopping')this.report('stopping',cleanup.message);
      this.schedule(cleanup,()=>this.cleanupCurrent(cleanup),()=>this.observeCleanup(cleanup));
    }catch(error){this.remember(error);if(this.cleanupCurrent(cleanup))this.quarantine(cleanup);}
  }
  private complete(session:Session,phase:ChatSpeechPhase,message:string):void {
    if(this.current(session))this.retire(session,false,phase,message);
  }
  togglePause():void {
    const session=this.session,port=this.port;if(!session||!port||!this.current(session)||session.request)return;
    const kind=session.pausedByUs?'resume':'pause';
    const request:Request={kind,deadline:0,reads:0,task:null};
    try{
      session.request=request;
      request.deadline=this.scheduler.now()+ACK_MS;
      if(!this.current(session)||session.request!==request)return;
      this.report(kind==='pause'?'pausing':'resuming',kind==='pause'?'Pausing reading.':'Resuming reading.');
      if(!this.current(session)||session.request!==request)return;
      if(kind==='pause'){session.pauseOutstanding=true;port.pause();}else{session.resumeOutstanding=true;port.resume();}
      if(this.current(session)&&session.request===request)this.observeRequest(session,request);
    }catch(error){
      const message=this.remember(error);if(!this.current(session)||session.request!==request)return;
      this.retire(session,true,'error',`Read aloud control failed: ${message}.`);
    }
  }
  stop():void {
    // No generation churn or emit when cleanup is already pending/unresolved.
    const session=this.session;if(!session)return;
    this.generation={};this.retire(session,true);
  }
  dispose():void {
    if(this.disposed)return;
    this.disposed=true;this.generation={};
    const session=this.session;
    try{if(session)this.retire(session,true);}finally{this.unsubscribeCoordinator();this.unsubscribe();}
  }
}
