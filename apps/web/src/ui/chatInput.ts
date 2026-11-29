import {ChatReadAloud} from './chat-read-aloud';
import {browserChatSpeech} from './browser-chat-speech';
import type {ChatSpeechPort} from './chat-speech';
import {RecentChat,type RecentChatSource,type RecentChatSnapshot} from './recent-chat';
import {CHAT_TEXT_SIZES, isChatTextSize, readChatTextSize, writeChatTextSize, type ChatStorage, type ChatTextSize} from './chat-text-size';

/** Chat settings are UI-only: no world owners, save schema or command dispatch. */
export class ChatInput {
  readonly root = document.createElement('form');
  readonly input = document.createElement('input');
  private readonly settingsButton = document.createElement('button');
  private readonly settings = document.createElement('fieldset');
  private readonly size = document.createElement('select');
  private readonly status = document.createElement('p');
  private readonly reader=document.createElement('div');
  private readonly readerStatus=document.createElement('p');
  private readonly readButton=document.createElement('button');
  private readonly latestButton=document.createElement('button');
  private readonly rendered=new Map<number,HTMLElement>();
  private readonly recent:RecentChatSource;
  private readonly ownedRecent:RecentChat|null;
  private readonly stopRecent:()=>void;
  private readonly readerResize:ResizeObserver|null;
  private messages:RecentChatSnapshot=[];
  private draftSelection:{start:number;end:number;direction:'forward'|'backward'|'none'}|null=null;
  private readonly listeners: Array<() => void> = [];
  private disposed = false;
  private textSize: ChatTextSize;
  private readonly readAloud:ChatReadAloud;

  constructor(container: HTMLElement, onSubmit: (text: string) => void, private readonly onClose: () => void,
    private readonly storage: ChatStorage = () => localStorage, recent?:RecentChatSource,
    private readonly onTranscriptVisible:(open:boolean)=>void=()=>{},
    speech:ChatSpeechPort|null=browserChatSpeech()) {
    this.ownedRecent=recent?null:new RecentChat();
    this.recent=recent??this.ownedRecent!;
    this.root.className = 'chat-input';
    this.input.type = 'text';
    this.input.placeholder = 'Type a command, e.g. /time set night';
    this.input.autocomplete = 'off';
    this.input.setAttribute('aria-label', 'Chat');
    this.settingsButton.type = 'button';
    this.settingsButton.className = 'chat-settings-toggle';
    this.settingsButton.textContent = 'Text size';
    this.settingsButton.setAttribute('aria-label', 'Chat text size settings');
    this.settingsButton.setAttribute('aria-expanded', 'false');
    const row = document.createElement('div');
    row.className = 'chat-entry-row';
    this.readButton.type='button';this.readButton.textContent='Read recent chat';
    this.readButton.setAttribute('aria-label','Read recent chat');
    row.append(this.input, this.settingsButton, this.readButton);
    const readerControls=document.createElement('div');readerControls.className='chat-reader-controls';
    const title=document.createElement('span');title.textContent='Recent chat · last 8 messages';
    this.latestButton.type='button';this.latestButton.textContent='Latest';
    const back=document.createElement('button');back.type='button';back.textContent='Back to chat';
    readerControls.append(title,this.latestButton,back);
    this.reader.className='chat-transcript';this.reader.tabIndex=0;
    this.reader.setAttribute('role','log');this.reader.setAttribute('aria-label','Recent chat (last 8 messages)');
    this.reader.setAttribute('aria-live','off');this.reader.setAttribute('aria-relevant','additions');
    this.readerStatus.className='chat-reader-status';this.readerStatus.setAttribute('role','status');this.readerStatus.setAttribute('aria-live','polite');
    const legend = document.createElement('legend');
    legend.textContent = 'Chat text size';
    const label = document.createElement('label');
    label.textContent = 'Text size ';
    this.size.setAttribute('aria-label', 'Chat text size');
    for (const size of CHAT_TEXT_SIZES) {
      const option = document.createElement('option');
      option.value = String(size);
      option.textContent = `${size} px${size === 13 ? ' (default)' : ''}`;
      this.size.appendChild(option);
    }
    label.appendChild(this.size);
    const reset = document.createElement('button');
    reset.type = 'button'; reset.textContent = 'Reset text size';
    const done = document.createElement('button');
    done.type = 'button'; done.textContent = 'Close text settings';
    this.status.className = 'chat-settings-status';
    this.status.setAttribute('role', 'status');
    this.status.setAttribute('aria-live', 'polite');
    this.settings.className = 'chat-text-settings';
    this.settings.append(legend, label, reset, done, this.status);
    this.settings.hidden = true;
    this.root.append(readerControls,this.reader,row,this.settings,this.readerStatus);
    this.root.hidden = true;
    this.textSize = readChatTextSize(storage);
    const apply = () => {
      container.style.setProperty('--chat-text-size', `${this.textSize}px`);
      this.size.value = String(this.textSize);
      // Font changes can grow scrollHeight without changing the fixed reader box.
      if(this.open)this.updateLatest();
    };
    const change = (size: ChatTextSize) => {
      if (this.disposed || !this.open || this.settings.hidden) return;
      this.textSize = size; apply();
      this.status.textContent = writeChatTextSize(this.storage, size)
        ? `Chat text size ${size} pixels saved.`
        : `Chat text size ${size} pixels applied for this session. Preference could not be saved.`;
    };
    apply();
    this.listen(this.settingsButton, 'click', () => {
      if (this.disposed || !this.open) return;
      if (this.settings.hidden) {
        this.captureSelection();
        this.settings.hidden = false;
        this.settingsButton.setAttribute('aria-expanded', 'true');
        this.size.focus();this.updateLatest();
      } else this.closeSettings();
    });
    this.listen(this.size, 'change', () => {
      const size = Number(this.size.value);
      if (isChatTextSize(size)) change(size);
      else this.size.value = String(this.textSize);
    });
    this.listen(reset, 'click', () => change(13));
    this.listen(done, 'click', () => this.closeSettings());
    this.listen(this.root, 'submit', event => {
      event.preventDefault(); event.stopPropagation();
      if (this.disposed || !this.open || !this.settings.hidden || document.activeElement!==this.input) return;
      const text = this.input.value.trim();
      this.hide();
      if (text) onSubmit(text);
    });
    // Preserve native typing/select/tab/touch defaults while isolating gameplay input.
    this.listen(this.root, 'keydown', event => {
      event.stopPropagation();
      if ((event as KeyboardEvent).key === 'Escape' && !this.disposed && this.open) {
        event.preventDefault();
        if (!this.settings.hidden) this.closeSettings();
        else if(document.activeElement!==this.input){this.readAloud.stop();this.restoreDraftFocus();}
        else this.hide();
      }
    });
    for (const type of ['keyup', 'pointerdown', 'pointerup', 'click']) {
      this.listen(this.root, type, event => event.stopPropagation());
    }
    this.listen(this.readButton,'click',()=>{if(this.disposed||!this.open)return;this.captureSelection();this.settings.hidden=true;this.settingsButton.setAttribute('aria-expanded','false');this.reader.focus();this.updateLatest();});
    this.listen(back,'click',()=>{if(!this.disposed&&this.open){this.readAloud.stop();this.restoreDraftFocus();}});
    this.listen(this.latestButton,'click',()=>{if(this.disposed||!this.open||this.latestButton.disabled)return;this.reader.scrollTop=this.reader.scrollHeight;this.readerStatus.textContent='';this.updateLatest();});
    this.listen(this.reader,'scroll',()=>{if(this.open)this.updateLatest();});
    // Native Tab/pointer focus leaves the input without clicking Read/settings.
    this.listen(this.input,'blur',()=>{if(this.open)this.captureSelection();});
    const layoutChanged=()=>{if(this.open)this.updateLatest();};
    this.listen(window,'resize',layoutChanged);
    if(document.fonts)this.listen(document.fonts,'loadingdone',layoutChanged);
    // Observe both the scroll box and its lines: fixed-height overflow can change
    // when a webfont or wrapping changes only content height. No polling or scroll.
    this.readerResize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(layoutChanged);
    this.readerResize?.observe(this.reader);
    this.messages=this.recent.snapshot();
    this.stopRecent=this.recent.subscribe(messages=>{if(this.disposed)return;this.messages=messages;if(this.open)this.renderMessages(false);});
    this.readAloud=new ChatReadAloud(this.root,()=>this.open,()=>this.messages,this.reader,this.storage,speech);
    container.appendChild(this.root);
  }

  private captureSelection():void {
    const start=this.input.selectionStart,end=this.input.selectionEnd;
    this.draftSelection=start===null||end===null?null:{start,end,direction:this.input.selectionDirection??'none'};
  }
  private restoreDraftFocus():void {
    this.input.focus();const selection=this.draftSelection;
    if(selection)this.input.setSelectionRange(selection.start,selection.end,selection.direction);
  }
  private updateLatest():void {
    const disabled=this.reader.scrollTop+this.reader.clientHeight>=this.reader.scrollHeight;
    // Keep Escape/Back reachable when the focused control leaves the tab order.
    if(disabled&&this.open&&document.activeElement===this.latestButton)this.reader.focus();
    this.latestButton.disabled=disabled;
  }
  private renderMessages(initial:boolean):void {
    // Only an explicit Latest/open follows the end. Incoming messages preserve a retained
    // visible anchor; eviction of that anchor moves to the new oldest and reports the cap.
    const atBottom=initial||this.reader.scrollTop+this.reader.clientHeight>=this.reader.scrollHeight;
    const anchor=atBottom?undefined:[...this.rendered].find(([,node])=>node.offsetTop+node.offsetHeight>this.reader.scrollTop);
    const offset=anchor?anchor[1].offsetTop-this.reader.scrollTop:0;
    const ids=new Set(this.messages.map(message=>message.id));
    for(const [id,node]of this.rendered)if(!ids.has(id)){this.readerResize?.unobserve(node);node.remove();this.rendered.delete(id);}
    for(const message of this.messages)if(!this.rendered.has(message.id)){
      const line=document.createElement('p');line.className='chat-reader-line';line.textContent=message.text;
      this.reader.appendChild(line);this.rendered.set(message.id,line);this.readerResize?.observe(line);
    }
    if(atBottom)this.reader.scrollTop=this.reader.scrollHeight;
    else if(anchor&&this.rendered.has(anchor[0]))this.reader.scrollTop=anchor[1].offsetTop-offset;
    else if(anchor){this.reader.scrollTop=0;this.readerStatus.textContent='Oldest message removed. Showing the last 8.';}
    if(!this.messages.length)this.readerStatus.textContent='No recent chat.';
    else if(initial||this.readerStatus.textContent==='No recent chat.')this.readerStatus.textContent='';
    this.updateLatest();
  }
  private listen(target: EventTarget, type: string, listener: (event: Event) => void): void {
    target.addEventListener(type, listener);
    this.listeners.push(() => target.removeEventListener(type, listener));
  }
  private closeSettings(): void {
    if (this.disposed || !this.open) return;
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.restoreDraftFocus();this.updateLatest();
  }
  get open(): boolean { return !this.disposed && !this.root.hidden; }
  show(prefix = ''): void {
    if (this.disposed) return;
    this.readAloud.refresh();
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.messages=this.recent.snapshot();
    this.reader.setAttribute('aria-live','off');
    this.renderMessages(true);
    this.root.hidden = false;
    this.onTranscriptVisible(true);
    this.reader.scrollTop=this.reader.scrollHeight;this.updateLatest();
    this.reader.setAttribute('aria-live','polite');
    this.input.value = prefix;this.draftSelection=null;
    this.input.focus();this.input.setSelectionRange(prefix.length,prefix.length);
  }
  hide(): void {
    if (this.disposed) return;
    this.readAloud.stop();
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.root.hidden = true;
    this.reader.setAttribute('aria-live','off');
    this.onTranscriptVisible(false);
    this.draftSelection=null;this.input.blur();
    this.onClose();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.readAloud.dispose();
    this.stopRecent();this.ownedRecent?.dispose();this.readerResize?.disconnect();
    this.onTranscriptVisible(false);
    this.rendered.clear();this.messages=[];
    for (const remove of this.listeners.splice(0)) remove();
    this.root.remove();
  }
}
