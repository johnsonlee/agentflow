/** Failure-only test seam also used by the genuine native decoder; never a pixel-success substitute. */
export interface TextureReadPort {
  read(): Promise<ReadableStreamReadResult<Uint8Array>>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}
export interface TextureWritePort {
  write(bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
  releaseLock(): void;
}
export interface TextureNativeFailure {
  operation: string;
  error: unknown;
  relation: 'primary' | 'same-primary-reason' | 'requested-stop-reason' | 'distinct-secondary';
}
export class TextureInflateError extends Error {
  constructor(readonly failures: readonly TextureNativeFailure[]) {
    super('PNG decompression failed. Your current textures are unchanged.', { cause: failures[0]?.error });
    this.name = 'TextureInflateError';
  }
}
export function textureInflateDiagnostics(error: unknown): readonly { operation: string; relation: string; name: string; message: string }[] {
  if (!(error instanceof TextureInflateError)) return [{ operation: 'import', relation: 'primary', name: error instanceof Error ? error.name : typeof error, message: error instanceof Error ? error.message : String(error) }];
  return error.failures.map(row => ({ operation: row.operation, relation: row.relation, name: row.error instanceof Error ? row.error.name : typeof row.error, message: row.error instanceof Error ? row.error.message : String(row.error) }));
}
/** Observe all read/write/close/cancel/abort/release outcomes. No cleanup exception replaces the primary. */
export async function settleTextureInflate(reader: TextureReadPort, writer: TextureWritePort, input: Uint8Array<ArrayBuffer>, expected: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const output = new Uint8Array(expected), failures: TextureNativeFailure[] = []; let offset = 0;
  const requestedStop = new DOMException('Texture import cancelled.', 'AbortError');
  let stopRequested = false, shuttingDown: Promise<void> | null = null;
  const record = (operation: string, error: unknown): void => {
    const relation = failures.length === 0 ? 'primary' : error === failures[0].error ? 'same-primary-reason' : stopRequested && error === requestedStop ? 'requested-stop-reason' : 'distinct-secondary';
    failures.push({ operation, error, relation });
  };
  const operation = async (name: string, action: () => Promise<void>): Promise<void> => { try { await action(); } catch (error) { record(name, error); } };
  const shutdown = (): Promise<void> => {
    if (!shuttingDown) shuttingDown = Promise.all([
      operation('reader.cancel', () => reader.cancel(stopRequested ? requestedStop : failures[0]?.error)),
      operation('writer.abort', () => writer.abort(stopRequested ? requestedStop : failures[0]?.error)),
    ]).then(() => undefined);
    return shuttingDown;
  };
  const checkStop = (): void => { if (stopRequested) throw requestedStop; };
  const onAbort = (): void => { stopRequested = true; record('signal.abort', requestedStop); void shutdown(); };
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) onAbort();
  try {
    const reading = (async () => {
      try {
        checkStop();
        while (true) {
          const { value, done } = await reader.read(); checkStop(); if (done) break;
          if (!(value instanceof Uint8Array) || value.byteLength > expected - offset) throw Error('Texture PNG inflated beyond its exact scanline size.');
          output.set(value, offset); offset += value.byteLength;
        }
        if (offset !== expected) throw Error('Texture PNG scanline data is incomplete.');
      } catch (error) { record('reader.read', error); await shutdown(); }
    })();
    const writing = (async () => {
      let phase = 'writer.write';
      try { checkStop(); await writer.write(input); checkStop(); phase = 'writer.close'; await writer.close(); }
      catch (error) { record(phase, error); await shutdown(); }
    })();
    // Both tasks handle and retain their actual failures; no first-rejection shortcut.
    await Promise.all([reading, writing]);
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await shutdown();
    try { reader.releaseLock(); } catch (error) { record('reader.releaseLock', error); }
    try { writer.releaseLock(); } catch (error) { record('writer.releaseLock', error); }
  }
  if (failures.length) throw new TextureInflateError(failures);
  return output;
}
