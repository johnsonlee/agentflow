import { TextureImportQueue } from './textureImportQueue';
export interface TextureImportRequest { kind: 'json' | 'png'; file: File; key?: string; name?: string }
export interface TextureImportChoice<T> { readonly value: T; readonly request: Readonly<TextureImportRequest>; readonly attempt: number }
/** Actual title UI state seam: one captured tuple and one candidate, shared by both chooser paths. */
export class TextureImportSession<T> {
  private attempt = 0;
  private selected: TextureImportChoice<T> | null = null;
  private saving = false;
  constructor(private readonly queue: TextureImportQueue, private readonly visible: () => boolean, private readonly hooks: {
    clear(): void; candidate(choice: TextureImportChoice<T>): void; failed(error: unknown, phase: 'prepare' | 'persist'): void; busy(value: boolean): void;
  }) {}
  get candidate(): TextureImportChoice<T> | null { return this.selected; }
  get busy(): boolean { return this.saving; }
  invalidate(): void {
    if (this.saving) return;
    ++this.attempt; this.queue.invalidate(); this.selected = null; this.hooks.clear();
  }
  async import(request: TextureImportRequest, prepare: (captured: Readonly<TextureImportRequest>, signal: AbortSignal) => Promise<T | undefined>): Promise<void> {
    if (this.saving || !this.visible()) return;
    this.invalidate(); const attempt = this.attempt, captured = Object.freeze({ ...request });
    try {
      const value = await this.queue.submit(signal => prepare(captured, signal));
      if (value === undefined || attempt !== this.attempt || !this.visible()) return;
      const choice = Object.freeze({ value, request: captured, attempt }); this.selected = choice; this.hooks.candidate(choice);
    } catch (error) {
      if (attempt !== this.attempt || !this.visible()) return;
      this.selected = null; this.hooks.failed(error, 'prepare');
    }
  }
  /** Storage failure preserves candidate and active application state; only true authorizes apply. */
  async commit(value: T | null, persist: (captured: T | null) => Promise<void>): Promise<boolean> {
    const selected = this.selected;
    if (this.saving || !this.visible() || value !== null && (selected === null || selected.value !== value || selected.attempt !== this.attempt)) return false;
    const captured = value; this.queue.invalidate(); this.saving = true; this.hooks.busy(true);
    try { await persist(captured); return true; }
    catch (error) { this.hooks.failed(error, 'persist'); return false; }
    finally { this.saving = false; this.hooks.busy(false); }
  }
}
