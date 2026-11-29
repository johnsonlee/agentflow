import {ChatSpeech,CHAT_SPEECH_RATES,readChatSpeechPreference,writeChatSpeechPreference,type ChatSpeechPort} from './chat-speech';
import type {ChatStorage} from './chat-text-size';
import type {RecentChatSnapshot} from './recent-chat';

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
  constructor(container:HTMLElement,private readonly open:()=>boolean,private readonly messages:()=>RecentChatSnapshot,
    private readonly reader:HTMLElement,private readonly storage:ChatStorage,port:ChatSpeechPort|null) {
    this.root.className='chat-read-aloud';
    this.root.setAttribute('role','group');this.root.setAttribute('aria-label','Read aloud controls');
    for(const [button,text]of [[this.read,'Read aloud'],[this.pause,'Pause reading'],[this.stopButton,'Stop reading']]as const){button.type='button';button.textContent=text;}
    this.voice.setAttribute('aria-label','Local reading voice');this.rate.setAttribute('aria-label','Reading speed');
    const voiceLabel=document.createElement('label');voiceLabel.textContent='Voice ';voiceLabel.appendChild(this.voice);
    const rateLabel=document.createElement('label');rateLabel.textContent='Speed ';
    for(const rate of CHAT_SPEECH_RATES){const option=document.createElement('option');option.value=String(rate);option.textContent=`${rate}×`;this.rate.appendChild(option);}
    rateLabel.appendChild(this.rate);
    this.status.className='chat-read-aloud-status';this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');
    this.root.append(this.read,this.pause,this.stopButton,voiceLabel,rateLabel,this.status);container.appendChild(this.root);
    let ready=false;
    this.model=new ChatSpeech(port,readChatSpeechPreference(storage),()=>{if(ready)this.render();});ready=true;
    const usable=()=>!this.disposed&&this.open()&&document.visibilityState!=='hidden';
    this.listen(this.read,'click',()=>{if(usable()){this.preferenceStatus='';this.model.start(this.messages());}});
    this.listen(this.pause,'click',()=>{if(usable())this.model.togglePause();});
    this.listen(this.stopButton,'click',()=>{if(usable())this.stop();});
    this.listen(this.voice,'change',()=>{if(!usable())return;if(this.model.selectVoice(this.voice.value))this.persist();else this.render();});
    this.listen(this.rate,'change',()=>{if(!usable())return;if(this.model.selectRate(Number(this.rate.value)))this.persist();else this.render();});
    // No speech-capable backend means no document API requirement for old inert fixtures.
    if(port){this.listen(document,'visibilitychange',()=>{if(document.visibilityState==='hidden')this.stop();});this.listen(window,'pagehide',()=>this.stop());}
    this.render();
  }
  private listen(target:EventTarget,type:string,listener:()=>void):void {
    target.addEventListener(type,listener);this.removeListeners.push(()=>target.removeEventListener(type,listener));
  }
  private persist():void {
    this.preferenceStatus=writeChatSpeechPreference(this.storage,this.model.preference)?'Preference saved.':'Applied for this session. Preference could not be saved.';
    this.render();
  }
  private disable(control:HTMLButtonElement|HTMLSelectElement,disabled:boolean):void {
    if(disabled&&this.open()&&document.activeElement===control)this.reader.focus();
    control.disabled=disabled;
  }
  private render():void {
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
    this.disable(this.read,state.owned||!matched);this.disable(this.pause,!state.owned);this.disable(this.stopButton,!state.owned);
    this.disable(this.voice,state.owned||!state.voices.length);this.disable(this.rate,state.owned);
    this.status.textContent=[state.message,this.preferenceStatus].filter(Boolean).join(' ');
  }
  refresh():void {if(!this.disposed)this.model.refresh();}
  stop():void {if(!this.disposed)this.model.stop();}
  dispose():void {
    if(this.disposed)return;this.disposed=true;
    this.model.dispose();for(const remove of this.removeListeners.splice(0))remove();this.root.remove();
  }
}
