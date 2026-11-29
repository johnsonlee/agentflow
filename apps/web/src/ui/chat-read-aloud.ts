import {ChatSpeech,CHAT_SPEECH_RATES,readChatSpeechPreference,writeChatSpeechPreference,BOOK_SPEECH_KEY,type ChatSpeechPort,type ChatSpeechPreference} from './chat-speech';
import type {ChatStorage} from './chat-text-size';

export interface BookReadAloudContext {
  kind:'book-page';current():boolean;focus():void;preference:ChatSpeechPreference;onPreference(value:ChatSpeechPreference):void;
}

/** View-only addition to the existing reader. Never dispatches chat or touches a world. */
export class ChatReadAloud {
  private readonly root=document.createElement('div');
  private readonly read=document.createElement('button');
  private readonly pause=document.createElement('button');
  private readonly stopButton=document.createElement('button');
  private readonly voice=document.createElement('select');
  private readonly rate=document.createElement('select');
  private readonly status=document.createElement('p');
  private readonly options:HTMLOptionElement[]=[];
  private voiceKeys='';
  private preferenceStatus='';
  private readonly model:ChatSpeech;
  private readonly removeListeners:Array<()=>void>=[];
  private disposed=false;
  constructor(container:HTMLElement,private readonly open:()=>boolean,private readonly messages:()=>readonly {readonly text:string}[],
    private readonly reader:HTMLElement,private readonly storage:ChatStorage,port:ChatSpeechPort|null,private readonly context?:BookReadAloudContext) {
    this.root.className='chat-read-aloud';
    this.root.setAttribute('role','group');this.root.setAttribute('aria-label','Read aloud controls');
    for(const [button,text]of [[this.read,context?'Read page text':'Read aloud'],[this.pause,'Pause reading'],[this.stopButton,'Stop reading']]as const){button.type='button';button.textContent=text;}
    this.voice.setAttribute('aria-label','Local reading voice');this.rate.setAttribute('aria-label','Reading speed');
    const voiceLabel=document.createElement('label');voiceLabel.textContent='Voice ';voiceLabel.appendChild(this.voice);
    const rateLabel=document.createElement('label');rateLabel.textContent='Speed ';
    for(const rate of CHAT_SPEECH_RATES){const option=document.createElement('option');option.value=String(rate);option.textContent=`${rate}×`;this.rate.appendChild(option);}
    rateLabel.appendChild(this.rate);
    this.status.className='chat-read-aloud-status';this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');
    this.root.append(this.read,this.pause,this.stopButton,voiceLabel,rateLabel,this.status);container.appendChild(this.root);
    let ready=false;
    this.model=new ChatSpeech(port,context?.preference??readChatSpeechPreference(storage),()=>{if(ready)this.synchronize();},context?.kind??'chat');ready=true;
    const usable=()=>{const valid=!this.disposed&&this.open()&&document.visibilityState!=='hidden'&&this.contextCurrent();if(!valid&&!this.disposed){this.model.stop();this.synchronize();}return valid&&!this.disposed;};
    this.listen(this.read,'click',()=>{if(usable()){this.preferenceStatus='';const snapshot=this.messages();if(usable())this.model.start(snapshot);}});
    this.listen(this.pause,'click',()=>{if(usable())this.model.togglePause();});
    this.listen(this.stopButton,'click',()=>{if(usable())this.stop();});
    this.listen(this.voice,'change',()=>{if(!usable())return;if(this.model.selectVoice(this.voice.value))this.persist();else this.render();});
    this.listen(this.rate,'change',()=>{if(!usable())return;if(this.model.selectRate(Number(this.rate.value)))this.persist();else this.render();});
    // No speech-capable backend means no document API requirement for old inert fixtures.
    if(port){this.listen(document,'visibilitychange',()=>{if(document.visibilityState==='hidden')this.stop();});this.listen(window,'pagehide',()=>this.stop());}
    this.synchronize();
  }
  private contextCurrent():boolean {
    if(this.disposed)return false;
    try{return !this.context||this.context.current()===true;}catch{return false;}
  }
  private synchronize():void {
    if(this.disposed)return;const valid=this.contextCurrent();if(this.disposed)return;
    if(!valid&&this.model.state.active)this.model.stop();if(!this.disposed)this.render(valid);
  }
  private listen(target:EventTarget,type:string,listener:()=>void):void {
    target.addEventListener(type,listener);this.removeListeners.push(()=>target.removeEventListener(type,listener));
  }
  private persist():void {
    this.preferenceStatus=writeChatSpeechPreference(this.storage,this.model.preference,this.context?BOOK_SPEECH_KEY:undefined)?'Preference saved.':'Applied for this session. Preference could not be saved.';
    this.context?.onPreference(this.model.preference);this.synchronize();
  }
  private disable(control:HTMLButtonElement|HTMLSelectElement,disabled:boolean,valid=true):void {
    if(this.disposed)return;
    if(disabled&&valid&&this.open()&&document.activeElement===control){if(this.context)this.context.focus();else this.reader.focus();}
    if(!this.disposed)control.disabled=disabled;
  }
  private render(valid=true):void {
    if(this.disposed)return;
    const state=this.model.state,keys=JSON.stringify(state.voices);
    if(keys!==this.voiceKeys){
      for(const option of this.options.splice(0))option.remove();
      const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=state.voices.length?'Choose a local voice':'No local voice available';
      this.voice.appendChild(placeholder);this.options.push(placeholder);
      for(const voice of state.voices){const option=document.createElement('option');option.value=voice.key;option.textContent=`${voice.name} (${voice.lang})`;this.voice.appendChild(option);this.options.push(option);}
      this.voiceKeys=keys;
    }
    const matched=state.voices.some(voice=>voice.key===state.voice);
    this.voice.value=matched?state.voice??'':'';this.rate.value=String(state.rate);
    this.pause.textContent=state.phase==='paused'?'Resume reading':'Pause reading';
    this.disable(this.read,!valid||state.blocked||!matched,valid);this.disable(this.pause,!valid||!state.active||state.controlPending,valid);this.disable(this.stopButton,!state.active,valid);
    this.disable(this.voice,!valid||state.blocked||!state.voices.length,valid);this.disable(this.rate,!valid||state.blocked,valid);
    this.status.textContent=[valid?state.message:'This book page is unavailable for reading. Close and reopen it.',this.preferenceStatus].filter(Boolean).join(' ');
  }
  refresh():void {if(!this.disposed){this.model.refresh();this.synchronize();}}
  stop():void {if(!this.disposed)this.model.stop();}
  dispose():void {
    if(this.disposed)return;this.disposed=true;
    this.model.dispose();for(const remove of this.removeListeners.splice(0))remove();this.root.remove();
  }
}
