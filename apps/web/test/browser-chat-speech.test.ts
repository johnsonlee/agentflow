import {afterEach,expect,it,vi} from 'vitest';
import {browserChatSpeech} from '../src/ui/browser-chat-speech';
import {ChatSpeech} from '../src/ui/chat-speech';

/** Public browser API fixture only: events and flags do not prove synthesis or audio. */
class Utterance extends EventTarget {
  static all:Utterance[]=[];voice:unknown=null;lang='';rate=1;
  constructor(readonly text:string){super();Utterance.all.push(this);}
}
class Synthesis extends EventTarget {
  pending=false;speaking=false;paused=false;
  list=[{voiceURI:'local-uri',name:'Local',lang:'en',localService:true},{voiceURI:'remote-uri',name:'Remote',lang:'en',localService:false}];
  sent:Utterance[]=[];getVoices(){return this.list;}
  speak(value:Utterance){this.sent.push(value);this.pending=true;}
  cancel(){this.pending=false;this.speaking=false;}pause(){this.paused=true;}resume(){this.paused=false;}
}
function setup(){const synthesis=new Synthesis();Utterance.all=[];vi.stubGlobal('window',{speechSynthesis:synthesis});vi.stubGlobal('SpeechSynthesisUtterance',Utterance);return synthesis;}
afterEach(()=>vi.unstubAllGlobals());
it('returns a shared port and only uniquely identified local voices; never uses default or remote fallback',()=>{
 const synthesis=setup(),port=browserChatSpeech()!;expect(browserChatSpeech()).toBe(port);expect(port.voices().map(voice=>voice.name)).toEqual(['Local']);
 const callbacks={start:vi.fn(),end:vi.fn(),error:vi.fn()},voice=port.voices()[0];const release=port.speak('visible <speak>text</speak> 👩‍🔬',voice.key,1.25,callbacks);
 expect(synthesis.sent[0].text).toBe('visible <speak>text</speak> 👩‍🔬');expect(synthesis.sent[0].voice).toBe(synthesis.list[0]);expect(synthesis.sent[0].rate).toBe(1.25);
 release();synthesis.list=[synthesis.list[1]];expect(()=>port.speak('text',voice.key,1,callbacks)).toThrow('no longer available');expect(synthesis.sent).toHaveLength(1);
});
it('cleans up only its utterance events and voiceschanged subscription, with actual error code retained',()=>{
 const synthesis=setup(),port=browserChatSpeech()!,changed=vi.fn(),unsubscribe=port.subscribeVoices(changed),callbacks={start:vi.fn(),end:vi.fn(),error:vi.fn()};
 const release=port.speak('text',port.voices()[0].key,1,callbacks),utterance=synthesis.sent[0];utterance.dispatchEvent(new Event('start'));const error=new Event('error');Object.assign(error,{error:'not-allowed'});utterance.dispatchEvent(error);expect(callbacks.error).toHaveBeenCalledWith('not-allowed');
 release();utterance.dispatchEvent(new Event('end'));expect(callbacks.end).not.toHaveBeenCalled();synthesis.dispatchEvent(new Event('voiceschanged'));expect(changed).toHaveBeenCalledOnce();unsubscribe();synthesis.dispatchEvent(new Event('voiceschanged'));expect(changed).toHaveBeenCalledOnce();expect(synthesis.pending).toBe(true);
});
it('refuses ambiguous same-identity voices and survives unavailable or throwing platform access',()=>{
 const synthesis=setup();synthesis.list.push({...synthesis.list[0]});expect(browserChatSpeech()!.voices()).toEqual([]);
 vi.stubGlobal('window',{});expect(browserChatSpeech()).toBe(null);vi.stubGlobal('window',{get speechSynthesis(){throw new Error('blocked');}});expect(browserChatSpeech()).toBe(null);
});

it('refuses a reentrant second default adapter client before native pending becomes true',()=>{
 const synthesis=setup(),firstPort=browserChatSpeech()!,secondPort=browserChatSpeech()!,voice=firstPort.voices()[0];expect(firstPort).toBe(secondPort);
 const preference={version:1,rate:1,voice:voice.key}as const,second=new ChatSpeech(secondPort,preference,vi.fn());let first:ChatSpeech|undefined;
 first=new ChatSpeech(firstPort,preference,()=>{if(first?.state.phase==='starting'){expect(synthesis.pending).toBe(false);second.start([{text:'second must not dispatch'}]);}});
 first.start([{text:'first'}]);expect(synthesis.sent.map(value=>value.text)).toEqual(['first']);expect(second.state.message).toContain('already in use');second.dispose();expect(synthesis.pending).toBe(true);first.dispose();expect(synthesis.pending).toBe(false);
});

it('wires and releases exact utterance pause/resume listeners without synthesizing acknowledgements',()=>{
 const synthesis=setup(),port=browserChatSpeech()!,callbacks={start:vi.fn(),end:vi.fn(),error:vi.fn(),pause:vi.fn(),resume:vi.fn()};
 const release=port.speak('text',port.voices()[0].key,1,callbacks),utterance=synthesis.sent[0];
 port.pause();port.resume();expect(callbacks.pause).not.toHaveBeenCalled();expect(callbacks.resume).not.toHaveBeenCalled();
 utterance.dispatchEvent(new Event('pause'));utterance.dispatchEvent(new Event('resume'));expect(callbacks.pause).toHaveBeenCalledOnce();expect(callbacks.resume).toHaveBeenCalledOnce();release();release();
 for(const type of ['start','end','pause','resume'])utterance.dispatchEvent(new Event(type));expect(callbacks.start).not.toHaveBeenCalled();expect(callbacks.end).not.toHaveBeenCalled();expect(callbacks.pause).toHaveBeenCalledOnce();expect(callbacks.resume).toHaveBeenCalledOnce();
});
it('removes all five listeners when native speak throws synchronously and keeps the shared default identity',()=>{
 const synthesis=setup(),port=browserChatSpeech()!,callbacks={start:vi.fn(),end:vi.fn(),error:vi.fn(),pause:vi.fn(),resume:vi.fn()};synthesis.speak=()=>{throw new Error('speak refused');};
 expect(()=>port.speak('text',port.voices()[0].key,1,callbacks)).toThrow('speak refused');for(const type of ['start','end','pause','resume'])Utterance.all[0].dispatchEvent(new Event(type));for(const listener of Object.values(callbacks))expect(listener).not.toHaveBeenCalled();expect(browserChatSpeech()).toBe(port);
});
