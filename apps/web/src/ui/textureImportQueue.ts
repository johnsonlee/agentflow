/** One application-wide import pipeline, including file read, native decode and atlas preparation.
 * Invalidation aborts active work but never starts its replacement until that work settles. */
export class TextureImportQueue {
  private active: AbortController | null = null;
  private pending: { run: (signal: AbortSignal) => Promise<void>; cancelled: () => void } | null = null;
  private draining = false;
  private diagnostics: unknown[] = [];
  /** Most recent16 failed imports, including stale/aborted work. UI feedback remains current-only. */
  get recentDiagnostics(): readonly unknown[] { return this.diagnostics.slice(); }
  invalidate(): void {
    this.active?.abort();
    this.pending?.cancelled(); this.pending = null;
  }
  submit<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    this.invalidate();
    const result = new Promise<T | undefined>((resolve, reject) => {
      this.pending = {
        cancelled: () => resolve(undefined),
        run: async signal => {
          try { const value = await task(signal); resolve(signal.aborted ? undefined : value); }
          catch (error) { this.diagnostics.push(error); if (this.diagnostics.length > 16) this.diagnostics.shift(); if (signal.aborted) resolve(undefined); else reject(error); }
        },
      };
    });
    void this.drain(); return result;
  }
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.pending) {
        const next = this.pending; this.pending = null;
        const controller = new AbortController(); this.active = controller;
        await next.run(controller.signal); // Includes decoder cancellation/close settlement.
        this.active = null;
      }
    } finally { this.draining = false; }
  }
}
