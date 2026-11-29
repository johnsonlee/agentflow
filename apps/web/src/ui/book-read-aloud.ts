import {ChatReadAloud} from './chat-read-aloud';
import {BOOK_SPEECH_KEY,readChatSpeechPreference,type ChatSpeechPort,type ChatSpeechPreference} from './chat-speech';
import type {ChatStorage} from './chat-text-size';

/** One open book owns this view; it shares the page's speech port/lease, not book owners. */
export class BookReadAloud {
  readonly root=document.createElement('div');
  private readonly controls:ChatReadAloud;
  constructor(open:()=>boolean,text:()=>string,current:()=>boolean,focus:()=>void,storage:ChatStorage,
    port:ChatSpeechPort|null,preference:ChatSpeechPreference|null,onPreference:(value:ChatSpeechPreference)=>void) {
    this.root.className='book-read-aloud';
    this.controls=new ChatReadAloud(this.root,open,()=>[{text:text()}],this.root,storage,port,{
      kind:'book-page',current,focus,preference:preference??readChatSpeechPreference(storage,BOOK_SPEECH_KEY),onPreference
    });
  }
  refresh():void {this.controls.refresh();}
  stop():void {this.controls.stop();}
  dispose():void {this.controls.dispose();this.root.remove();}
}
