import {expect,it,vi} from 'vitest';
import {ChatSpeech,CHAT_SPEECH_KEY,readChatSpeechPreference,writeChatSpeechPreference,type ChatSpeechPort,type ChatSpeechCallbacks,type ChatVoice,type ChatSpeechRate} from '../src/ui/chat-speech';

/** Deliberate port model: no actual speech, voice, audio, browser clock or queue emulation. */
class Speech implements ChatSpeechPort {
  list:ChatVoice[]=[{key:'local',name:'Local voice',lang:'en'}];
  flags={pending:false,speaking:false,paused:false};
  calls:string[]=[];rows:Array<{text:string;key:string;rate:ChatSpeechRate;events:ChatSpeechCallbacks}>=[];
  watchers=new Set<()=>void>();releases=0;failSpeak=false;failCancel=false;
  voices(){return this.list;}state(){return{...this.flags};}
  speak(text:string,key:string,rate:ChatSpeechRate,events:ChatSpeechCallbacks){this.calls.push('speak');if(this.failSpeak)throw new Error('audio unavailable');this.rows.push({text,key,rate,events});this.flags.pending=true;return()=>{this.releases++;};}
  pause(){this.calls.push('pause');this.flags.paused=true;}
  resume(){this.calls.push('resume');this.flags.paused=false;}
  cancel(){this.calls.push('cancel');if(this.failCancel)throw new Error('cancel unavailable');this.flags.pending=false;this.flags.speaking=false;this.rows.at(-1)?.events.error('canceled');}
  subscribeVoices(listener:()=>void){this.watchers.add(listener);return()=>{this.watchers.delete(listener);};}
  voicesChanged(){for(const watcher of this.watchers)watcher();}
  begin(){this.flags.pending=false;this.flags.speaking=true;this.rows.at(-1)!.events.start();}
  end(){this.flags.pending=false;this.flags.speaking=false;this.rows.at(-1)!.events.end();}
}
const pref=()=>({version:1,rate:1,voice:'local'}as const);
const messages=()=>[{text:'first 👩‍🔬 相片'},{text:'second <speak>visible text</speak>'}];
it('never starts on construction, voice discovery or preference restoration; snapshots exact visible text',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn()),source=messages();p.voicesChanged();expect(p.calls).toEqual([]);
 model.start(source);source[0].text='replaced after click';source.push({text:'new message'});
 expect(p.rows[0].text).toBe('first 👩‍🔬 相片\nsecond <speak>visible text</speak>');expect(p.rows[0].rate).toBe(1);expect(model.state.phase).toBe('starting');
 p.begin();expect(model.state.phase).toBe('speaking');model.start(messages());expect(p.rows).toHaveLength(1);p.end();expect(model.state.phase).toBe('idle');expect(p.releases).toBe(1);model.dispose();expect(p.watchers.size).toBe(0);
});
it.each(['pending','speaking','paused']as const)('refuses foreign %s without any cancel, pause or resume',flag=>{
 const p=new Speech();p.flags[flag]=true;const model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());model.stop();model.dispose();expect(p.calls).toEqual([]);expect(model.state.message).toContain('already in use');
});
it('shares the same port lease between readers and never stops a rejected reader\'s owner',()=>{
 const p=new Speech(),first=new ChatSpeech(p,pref(),vi.fn()),second=new ChatSpeech(p,pref(),vi.fn());first.start(messages());second.start(messages());second.dispose();expect(p.calls).toEqual(['speak']);first.stop();expect(p.calls).toEqual(['speak','cancel']);first.dispose();
});
it('normalizes only its own paused queue after cancellation and invalidates synchronous/stale events first',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());const old=p.rows[0].events;p.begin();model.togglePause();expect(model.state.phase).toBe('paused');
 model.stop();expect(p.calls).toEqual(['speak','pause','cancel','resume']);expect(model.state.phase).toBe('idle');expect(p.flags.paused).toBe(false);
 model.start([{text:'new session'}]);old.start();old.end();old.error('late');expect(model.state.phase).toBe('starting');expect(p.rows).toHaveLength(2);model.dispose();
});
it('resumes the current session and keeps preference changes unavailable while it is owned',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());model.togglePause();model.togglePause();expect(p.calls).toEqual(['speak','pause','resume']);expect(model.selectRate(1.5)).toBe(false);expect(model.selectVoice('local')).toBe(false);
 model.stop();expect(model.selectRate(1.5)).toBe(true);model.start(messages());expect(p.rows[1].rate).toBe(1.5);model.dispose();
});
it('handles absent, delayed, vanished and unselected local voices without a default or retry',()=>{
 const missing=new ChatSpeech(null,pref(),vi.fn());missing.start(messages());expect(missing.state.owned).toBe(false);
 const p=new Speech();p.list=[];const model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());expect(p.calls).toEqual([]);p.list=[{key:'other',name:'Other',lang:'en'}];p.voicesChanged();expect(p.calls).toEqual([]);model.start(messages());expect(p.calls).toEqual([]);
 expect(model.selectVoice('other')).toBe(true);model.start(messages());p.list=[];p.voicesChanged();expect(p.calls).toEqual(['speak','cancel']);expect(model.state.phase).toBe('unavailable');p.list=[{key:'other',name:'Other',lang:'en'}];p.voicesChanged();expect(p.rows).toHaveLength(1);model.dispose();missing.dispose();
});
it('refuses empty and excessive snapshots without modifying messages or truncating text',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start([]);model.start([{text:'  \n'}]);model.start(Array.from({length:9},()=>({text:'line'})));const large=[{text:'x'.repeat(8193)}];model.start(large);expect(large[0].text.length).toBe(8193);expect(p.calls).toEqual([]);model.start([{text:'x'.repeat(8192)}]);expect(p.rows[0].text.length).toBe(8192);model.dispose();
});
it('retains actual error categories and does not retry an audio or permission failure',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());p.flags.pending=false;p.rows[0].events.error('not-allowed');expect(model.state.message).toContain('not-allowed');expect(p.rows).toHaveLength(1);expect(model.state.owned).toBe(false);
 p.failSpeak=true;model.start(messages());expect(model.state.message).toContain('audio unavailable');expect(model.state.owned).toBe(false);model.dispose();
});
it('does not let dispose during a synchronous observer notification dispatch speech',()=>{
 const p=new Speech();let model:ChatSpeech|undefined;model=new ChatSpeech(p,pref(),()=>{if(model?.state.phase==='starting')model.dispose();});model.start(messages());expect(p.rows).toEqual([]);expect(p.calls).toEqual([]);
});
it('does not report successful stop when cancel throws or resume an uncertain queue',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());model.togglePause();p.failCancel=true;model.stop();expect(model.state.message).toContain('could not be stopped');expect(p.calls).toEqual(['speak','pause','cancel']);model.start(messages());expect(p.rows).toHaveLength(1);model.dispose();
});
it('strictly restores only UI preferences, with corrupt/unknown/nonfinite/accessor and denied-write controls',()=>{
 const data=new Map<string,string>(),storage=()=>({getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}});
 expect(readChatSpeechPreference(storage)).toEqual({version:1,rate:1,voice:null});expect(writeChatSpeechPreference(storage,{version:1,rate:1.25,voice:'local'})).toBe(true);expect([...data.keys()]).toEqual([CHAT_SPEECH_KEY]);expect(readChatSpeechPreference(storage)).toEqual({version:1,rate:1.25,voice:'local'});
 for(const raw of ['no JSON','null','[]','{"version":1,"rate":2,"voice":null}','{"version":1,"rate":1,"voice":null,"extra":1}','{"version":1,"rate":1e999,"voice":null}']){data.set(CHAT_SPEECH_KEY,raw);expect(readChatSpeechPreference(storage)).toEqual({version:1,rate:1,voice:null});}
 const getter=vi.fn(()=>1);const hostile={version:1, get rate(){return getter();},voice:null};expect(writeChatSpeechPreference(storage,hostile)).toBe(false);expect(getter).not.toHaveBeenCalled();
 const denied=()=>({getItem:()=>{throw new Error('denied');},setItem:()=>{throw new Error('denied');}});expect(readChatSpeechPreference(denied)).toEqual({version:1,rate:1,voice:null});expect(writeChatSpeechPreference(denied,{version:1,rate:1.5,voice:'local'})).toBe(false);
});

it('does not resurrect an ended session from a reentrant pause callback or replay on stale cancel callbacks',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());model.start(messages());const events=p.rows[0].events;
 p.pause=()=>{p.calls.push('pause');p.flags.paused=true;p.flags.pending=false;events.error('audio-hardware');};model.togglePause();expect(model.state.phase).toBe('error');expect(model.state.owned).toBe(false);expect(model.state.message).toContain('audio-hardware');
 events.start();events.end();expect(model.state.phase).toBe('error');model.dispose();
});
it('rejects unsupported rates and unknown voice identities without changing preferences or starting speech',()=>{
 const p=new Speech(),model=new ChatSpeech(p,pref(),vi.fn());for(const rate of [NaN,Infinity,0,2,'1',null])expect(model.selectRate(rate)).toBe(false);expect(model.selectVoice('remote')).toBe(false);expect(model.preference).toEqual(pref());expect(p.calls).toEqual([]);model.dispose();
});

/** D2 review regressions. These are synchronous adversarial port/observer models,
 * not claims that native speech emitted such orderings. All remain UNRUN. */
it.each(['refresh','voices','state']as const)('does not acquire or abandon a lease after dispose during %s preparation',boundary=>{
 const p=new Speech();let armed=false,model:ChatSpeech|undefined;
 model=new ChatSpeech(p,pref(),()=>{if(armed&&boundary==='refresh'&&model?.state.phase==='idle'){armed=false;model.dispose();}});
 if(boundary==='voices'){const voices=p.voices.bind(p);p.voices=()=>{if(armed){armed=false;model!.dispose();}return voices();};}
 if(boundary==='state'){const state=p.state.bind(p);p.state=()=>{if(armed){armed=false;model!.dispose();}return state();};}
 armed=true;model.start(messages());model.dispose();expect(p.calls).toEqual([]);expect(model.state.owned).toBe(false);
 const other=new ChatSpeech(p,pref(),vi.fn());other.start([{text:'fresh owner'}]);expect(p.rows.map(row=>row.text)).toEqual(['fresh owner']);other.dispose();
});
it('keeps a reentrant replacement acquired during refresh and never commits the superseded preparation',()=>{
 const p=new Speech();let armed=false,model:ChatSpeech|undefined;
 model=new ChatSpeech(p,pref(),()=>{if(armed&&model?.state.phase==='idle'){armed=false;model.start([{text:'replacement from refresh'}]);}});
 armed=true;model.start([{text:'superseded preparation'}]);expect(p.rows.map(row=>row.text)).toEqual(['replacement from refresh']);expect(model.state.phase).toBe('starting');expect(p.calls).toEqual(['speak']);model.dispose();
});
it.each(['end','error']as const)('retains a replacement when old speak calls %s then throws late',completion=>{
 const p=new Speech();let armed=true,replace=false,model:ChatSpeech|undefined;
 model=new ChatSpeech(p,pref(),()=>{if(replace&&model&&!model.state.owned){replace=false;model.start([{text:'replacement'}]);}});
 const speak=p.speak.bind(p);p.speak=(text,key,rate,events)=>{
  if(!armed)return speak(text,key,rate,events);armed=false;p.calls.push('old speak');replace=true;
  if(completion==='end')events.end();else events.error('old synthesis error');
  throw new Error('late old speak exception');
 };
 model.start([{text:'old'}]);expect(p.rows.map(row=>row.text)).toEqual(['replacement']);expect(p.calls).toEqual(['old speak','speak']);expect(model.state.phase).toBe('starting');expect(model.state.owned).toBe(true);expect(model.state.lastOperationError).toBe('late old speak exception');
 p.begin();expect(model.state.phase).toBe('speaking');model.dispose();
});
it.each(['pause','resume']as const)('does not cancel or relabel a replacement after old %s completes then throws',operation=>{
 const p=new Speech();let replace=false,model:ChatSpeech|undefined;
 model=new ChatSpeech(p,pref(),()=>{if(replace&&model&&!model.state.owned){replace=false;model.start([{text:'replacement'}]);}});
 model.start([{text:'old'}]);const events=p.rows[0].events;
 if(operation==='resume')model.togglePause();
 p[operation]=()=>{p.calls.push(`old ${operation}`);p.flags={pending:false,speaking:false,paused:false};replace=true;events.end();throw new Error(`late old ${operation}`);};
 model.togglePause();expect(p.rows.map(row=>row.text)).toEqual(['old','replacement']);expect(p.calls).not.toContain('cancel');expect(model.state.phase).toBe('starting');expect(model.state.owned).toBe(true);expect(model.state.lastOperationError).toBe(`late old ${operation}`);
 events.error('stale old error');expect(model.state.phase).toBe('starting');model.dispose();
});
it('cleans a failed cancel before notifying, so explicit replacement survives old stop completion',()=>{
 const p=new Speech();let replace=false,model:ChatSpeech|undefined;
 model=new ChatSpeech(p,pref(),()=>{if(replace&&model?.state.phase==='error'&&!model.state.owned){replace=false;model.start([{text:'replacement after failed cancel'}]);}});
 model.start([{text:'old'}]);const events=p.rows[0].events;
 p.cancel=()=>{p.calls.push('old cancel');p.flags={pending:false,speaking:false,paused:false};events.end();events.error('stale cancel');throw new Error('late old cancel');};
 replace=true;model.stop();expect(p.rows.map(row=>row.text)).toEqual(['old','replacement after failed cancel']);expect(model.state.phase).toBe('starting');expect(model.state.owned).toBe(true);expect(model.state.lastOperationError).toBe('late old cancel');
 // Replace the deliberate failure only after proving the old stop left B intact.
 p.cancel=()=>{p.calls.push('cleanup B');p.flags={pending:false,speaking:false,paused:false};};model.dispose();
});
it('holds the exact old lease during cancel and never cancels a rejected different reader',()=>{
 const p=new Speech(),owner=new ChatSpeech(p,pref(),vi.fn()),other=new ChatSpeech(p,pref(),vi.fn());owner.start([{text:'old'}]);const events=p.rows[0].events;
 p.cancel=()=>{p.calls.push('old cancel');p.flags={pending:false,speaking:false,paused:false};events.end();other.start([{text:'too early'}]);throw new Error('cancel late failure');};
 owner.stop();expect(other.state.owned).toBe(false);expect(p.rows).toHaveLength(1);expect(p.calls).toEqual(['speak','old cancel']);
 other.start([{text:'new owner after cleanup'}]);expect(p.rows[1].text).toBe('new owner after cleanup');expect(other.state.owned).toBe(true);owner.dispose();expect(p.calls).toEqual(['speak','old cancel','speak']);
 p.cancel=()=>{p.calls.push('cleanup new owner');p.flags={pending:false,speaking:false,paused:false};};other.dispose();
});

it('keeps chat defaults while book context accepts exactly one bounded page and has its own wording',()=>{
 const p=new Speech(),book=new ChatSpeech(p,pref(),vi.fn(),'book-page');book.start([{text:'x'.repeat(257)}]);book.start([{text:'one'},{text:'two'}]);expect(p.rows).toEqual([]);book.start([]);expect(book.state.message).toBe('No page text to read.');book.start([{text:'x'.repeat(256)}]);p.begin();expect(book.state.message).toBe('Reading current page text.');book.dispose();
 const chat=new ChatSpeech(p,pref(),vi.fn());chat.start([{text:'x'.repeat(257)}]);expect(p.rows.at(-1)?.text.length).toBe(257);chat.dispose();
});
it('book UI preferences use a separate key while the original chat key and schema stay unchanged',()=>{
 const data=new Map<string,string>(),storage=()=>({getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}});
 const key='craft.ui.book-read-aloud.v1';expect(writeChatSpeechPreference(storage,{version:1,rate:1.25,voice:'book'},key)).toBe(true);expect(readChatSpeechPreference(storage)).toEqual({version:1,rate:1,voice:null});expect(readChatSpeechPreference(storage,key)).toEqual({version:1,rate:1.25,voice:'book'});expect([...data.keys()]).toEqual([key]);
});
