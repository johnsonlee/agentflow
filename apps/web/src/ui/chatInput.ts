import {CHAT_TEXT_SIZES, isChatTextSize, readChatTextSize, writeChatTextSize, type ChatStorage, type ChatTextSize} from './chat-text-size';

/** Chat settings are UI-only: no world owners, save schema or command dispatch. */
export class ChatInput {
  readonly root = document.createElement('form');
  readonly input = document.createElement('input');
  private readonly settingsButton = document.createElement('button');
  private readonly settings = document.createElement('fieldset');
  private readonly size = document.createElement('select');
  private readonly status = document.createElement('p');
  private readonly listeners: Array<() => void> = [];
  private disposed = false;
  private textSize: ChatTextSize;

  constructor(container: HTMLElement, onSubmit: (text: string) => void, private readonly onClose: () => void,
    private readonly storage: ChatStorage = () => localStorage) {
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
    row.append(this.input, this.settingsButton);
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
    this.root.append(row, this.settings);
    this.root.hidden = true;
    this.textSize = readChatTextSize(storage);
    const apply = () => {
      container.style.setProperty('--chat-text-size', `${this.textSize}px`);
      this.size.value = String(this.textSize);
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
        this.settings.hidden = false;
        this.settingsButton.setAttribute('aria-expanded', 'true');
        this.size.focus();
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
      if (this.disposed || !this.open || !this.settings.hidden) return;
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
        else this.hide();
      }
    });
    for (const type of ['keyup', 'pointerdown', 'pointerup', 'click']) {
      this.listen(this.root, type, event => event.stopPropagation());
    }
    container.appendChild(this.root);
  }

  private listen(target: EventTarget, type: string, listener: (event: Event) => void): void {
    target.addEventListener(type, listener);
    this.listeners.push(() => target.removeEventListener(type, listener));
  }
  private closeSettings(): void {
    if (this.disposed || !this.open) return;
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.input.focus();
  }
  get open(): boolean { return !this.disposed && !this.root.hidden; }
  show(prefix = ''): void {
    if (this.disposed) return;
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.root.hidden = false;
    this.input.value = prefix;
    this.input.focus();
  }
  hide(): void {
    if (this.disposed) return;
    this.settings.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', 'false');
    this.root.hidden = true;
    this.input.blur();
    this.onClose();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const remove of this.listeners.splice(0)) remove();
    this.root.remove();
  }
}
