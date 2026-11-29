import type {ChatSpeechPort,ChatVoice} from './chat-speech';

const ports=new WeakMap<SpeechSynthesis,ChatSpeechPort>();
function voiceKey(voice:SpeechSynthesisVoice):string {
  return JSON.stringify([voice.voiceURI,voice.name,voice.lang]);
}
/** Public APIs only. localService is browser-reported, not a network privacy proof. */
export function browserChatSpeech():ChatSpeechPort|null {
  try{return createBrowserChatSpeech();}catch{return null;}
}
function createBrowserChatSpeech():ChatSpeechPort|null {
  if(typeof window==='undefined'||!('speechSynthesis'in window)||typeof SpeechSynthesisUtterance==='undefined')return null;
  const synthesis=window.speechSynthesis;
  const existing=ports.get(synthesis);if(existing)return existing;
  const localVoices=()=>{
    const voices=synthesis.getVoices().filter(voice=>voice.localService===true);
    // Ambiguous identities are unavailable rather than silently choosing a voice.
    return voices.filter(voice=>voices.filter(other=>voiceKey(other)===voiceKey(voice)).length===1);
  };
  const port:ChatSpeechPort={
    voices:():readonly ChatVoice[]=>localVoices().map(voice=>({key:voiceKey(voice),name:voice.name,lang:voice.lang})),
    state:()=>({pending:synthesis.pending,speaking:synthesis.speaking,paused:synthesis.paused}),
    speak:(text,key,rate,callbacks)=>{
      const voice=localVoices().find(candidate=>voiceKey(candidate)===key);
      if(!voice)throw new Error('Selected local voice is no longer available');
      const utterance=new SpeechSynthesisUtterance(text);
      utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=rate;
      const start=()=>callbacks.start(),end=()=>callbacks.end(),error=(event:SpeechSynthesisErrorEvent)=>callbacks.error(event.error);
      const pause=()=>callbacks.pause?.(),resume=()=>callbacks.resume?.();
      const release=()=>{utterance.removeEventListener('pause',pause);utterance.removeEventListener('resume',resume);utterance.removeEventListener('start',start);utterance.removeEventListener('end',end);utterance.removeEventListener('error',error);};
      utterance.addEventListener('pause',pause);utterance.addEventListener('resume',resume);utterance.addEventListener('start',start);utterance.addEventListener('end',end);utterance.addEventListener('error',error);
      try{synthesis.speak(utterance);}catch(error){release();throw error;}
      // The returned closure retains the utterance until the owner releases it.
      return release;
    },
    pause:()=>synthesis.pause(),resume:()=>synthesis.resume(),cancel:()=>synthesis.cancel(),
    subscribeVoices:listener=>{synthesis.addEventListener('voiceschanged',listener);return()=>synthesis.removeEventListener('voiceschanged',listener);}
  };
  ports.set(synthesis,port);return port;
}
