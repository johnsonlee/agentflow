import {BOOK_PAGE_CHARS} from '@craft/engine';
import type {ChatStorage} from './chat-text-size';

/** UI app policies, not native Education speed/voice calibration. */
export const CHAT_SPEECH_RATES = [0.75, 1, 1.25, 1.5] as const;
export type ChatSpeechRate = typeof CHAT_SPEECH_RATES[number];
export interface ChatVoice {readonly key:string;readonly name:string;readonly lang:string}
export interface ChatSpeechCallbacks {start():void;end():void;error(code:string):void}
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
const leases=new WeakMap<ChatSpeechPort,Session>();
interface Session {token:object;release:()=>void;pausedByUs:boolean;issued:boolean}
export type ChatSpeechPhase='idle'|'starting'|'speaking'|'paused'|'error'|'unavailable';
export class ChatSpeech {
  private session:Session|null=null;
  private disposed=false;
  private generation:object={};
  private lastOperationError:string|null=null;
  private readonly unsubscribe:()=>void;
  private available:readonly ChatVoice[]=[];
  private selected:string|null;
  private speed:ChatSpeechRate;
  private currentPhase:ChatSpeechPhase='idle';
  private message='Choose a local voice, then Read aloud.';
  constructor(private readonly port:ChatSpeechPort|null,preference:ChatSpeechPreference,private readonly changed:()=>void,private readonly context:SpeechTextContext='chat') {
    this.selected=preference.voice;this.speed=preference.rate;
    this.unsubscribe=port?.subscribeVoices(()=>this.refresh())??(()=>{});
    this.refresh();
  }
  get state(){return{phase:this.currentPhase,message:this.message,voices:this.available,voice:this.selected,rate:this.speed,owned:this.session!==null,lastOperationError:this.lastOperationError};}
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
    else if(!this.session)this.report('idle',this.available.some(voice=>voice.key===this.selected)?this.context==='book-page'?'Ready to read this page.':'Ready to read recent chat.':'Choose a local voice, then Read aloud.');
    else this.emit();
  }
  selectVoice(key:string):boolean {
    if(this.disposed||this.session||!this.available.some(voice=>voice.key===key))return false;
    this.selected=key;this.report('idle',this.context==='book-page'?'Ready to read this page.':'Ready to read recent chat.');return true;
  }
  selectRate(rate:unknown):boolean {
    if(this.disposed||this.session||!isChatSpeechRate(rate))return false;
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
      const state=port.state();if(!active()||this.session)return;
      if(leases.has(port)||state.pending||state.speaking||state.paused){this.report('error','Speech is already in use. Stop it in its owning app before reading here.');return;}
      const acquired:Session={token:attempt,release:()=>{},pausedByUs:false,issued:false};session=acquired;
      this.session=acquired;leases.set(port,acquired);this.report('starting','Starting read aloud.');
      if(!this.current(acquired)){this.retire(acquired,false);return;}
      acquired.issued=true;
      const release=port.speak(text,selected,this.speed,{
        start:()=>{if(this.current(acquired))this.report(acquired.pausedByUs?'paused':'speaking',acquired.pausedByUs?'Reading paused.':this.context==='book-page'?'Reading current page text.':'Reading recent chat.');},
        end:()=>this.complete(acquired,'idle','Reading finished.'),
        error:code=>this.complete(acquired,'error',`Read aloud failed: ${code}.`)
      });
      if(this.current(acquired))acquired.release=release;else release();
    }catch(error){
      const message=this.remember(error);
      // A synchronous callback may already have ended A and explicitly started B.
      // The old call's late exception is retained, never applied to B.
      if(!active())return;
      if(session&&this.current(session)){try{this.retire(session,true);}catch(cleanup){this.remember(cleanup);}}
      if(active())this.report('error',`Read aloud could not start: ${message}.`);
    }
  }
  /** Retire only the exact acquired lease. Hold it through native cleanup, then
   * release it BEFORE notifications can explicitly start a replacement. */
  private retire(session:Session,cancel:boolean):void {
    const port=this.port;
    if(!port||this.session!==session||leases.get(port)!==session)return;
    this.session=null;
    try{
      if(cancel&&session.issued)port.cancel();
      if(session.pausedByUs){
        const state=port.state();
        // Global cancel retains pause. Never normalize another or a busy queue.
        if(leases.get(port)===session&&state.paused&&!state.pending&&!state.speaking)port.resume();
      }
    }finally{
      try{session.release();}finally{if(leases.get(port)===session)leases.delete(port);}
    }
  }
  private complete(session:Session,phase:ChatSpeechPhase,message:string):void {
    if(!this.current(session))return;
    try{this.retire(session,false);}catch(error){this.remember(error);phase='error';message='Read aloud cleanup failed.';}
    if(!this.disposed&&this.generation===session.token)this.report(phase,message);
  }
  togglePause():void {
    const session=this.session,port=this.port;if(!session||!port||!this.current(session))return;
    try{
      if(session.pausedByUs){
        port.resume();if(!this.current(session))return;
        const state=port.state();if(!this.current(session))return;
        if(state.paused)throw new Error('Resume was not confirmed');
        session.pausedByUs=false;this.report('speaking','Reading resumed.');
      }else{
        session.pausedByUs=true;port.pause();if(!this.current(session))return;
        const state=port.state();if(!this.current(session))return;
        if(!state.paused)throw new Error('Pause was not confirmed');
        this.report('paused','Reading paused.');
      }
    }catch(error){
      const message=this.remember(error);if(!this.current(session))return;
      try{this.retire(session,true);}catch(cleanup){this.remember(cleanup);}
      if(!this.disposed&&this.generation===session.token)this.report('error',`Read aloud control failed: ${message}.`);
    }
  }
  stop():void {
    const attempt={};this.generation=attempt;
    const session=this.session;if(!session)return;
    let phase:ChatSpeechPhase='idle',message='Reading stopped.';
    try{this.retire(session,true);}catch(error){this.remember(error);phase='error';message='Speech could not be stopped. Use your browser or device speech controls.';}
    if(!this.disposed&&this.generation===attempt)this.report(phase,message);
  }
  dispose():void {
    if(this.disposed)return;
    // Refuse reentrant starts during disposal, including inside cancel/release.
    this.disposed=true;this.generation={};
    const session=this.session;
    try{if(session)this.retire(session,true);}catch(error){this.remember(error);}
    finally{this.unsubscribe();}
  }
}
