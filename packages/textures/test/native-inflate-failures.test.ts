import { expect, it } from 'vitest';
import { settleTextureInflate, TextureInflateError, type TextureReadPort, type TextureWritePort } from '../src/resource-packs/native-inflate-session';
// Controlled failures only. None of these ports proves native decoding/pixels/conformance.
it('retains independent read/write/cancel/abort/release failures without cleanup replacing primary', async () => {
  const a = Error('read'), b = Error('write'), c = Error('cancel'), d = Error('abort'), e = Error('release-read'), f = Error('release-write');
  const read: TextureReadPort = { read: async () => { throw a; }, cancel: async () => { throw c; }, releaseLock: () => { throw e; } };
  const write: TextureWritePort = { write: async () => { throw b; }, close: async () => {}, abort: async () => { throw d; }, releaseLock: () => { throw f; } };
  try { await settleTextureInflate(read, write, new Uint8Array(1), 1); throw Error('must fail'); }
  catch (error) { expect(error).toBeInstanceOf(TextureInflateError); if (!(error instanceof TextureInflateError)) throw error; expect(error.failures[0].error).toBe(a); expect(error.cause).toBe(a); expect(error.failures.map(row => row.error)).toEqual(expect.arrayContaining([a, b, c, d, e, f])); expect(error.failures.filter(row => row.relation === 'distinct-secondary').length).toBe(5); }
});
it('retains actual close failure even after exact output and observes all cleanup', async () => {
  const failure = Error('close'), observed: string[] = []; let first = true;
  const read: TextureReadPort = { read: async () => first ? (first = false, { done: false, value: Uint8Array.of(7) }) : { done: true, value: undefined }, cancel: async () => { observed.push('cancel'); }, releaseLock: () => { observed.push('read-release'); } };
  const write: TextureWritePort = { write: async () => {}, close: async () => { throw failure; }, abort: async () => { observed.push('abort'); }, releaseLock: () => { observed.push('write-release'); } };
  await expect(settleTextureInflate(read, write, new Uint8Array(1), 1)).rejects.toMatchObject({ failures: expect.arrayContaining([expect.objectContaining({ operation: 'writer.close', error: failure })]) }); expect(observed).toEqual(expect.arrayContaining(['cancel', 'abort', 'read-release', 'write-release']));
});
it('marks repeated requested stop reason without hiding distinct cleanup faults and waits abort settlement', async () => {
  const signal = new AbortController(), cleanupFault = Error('distinct abort cleanup'); let rejectRead = (_: unknown) => {}, rejectWrite = (_: unknown) => {}, finishAbort = () => {};
  const readPending = new Promise<ReadableStreamReadResult<Uint8Array>>((_, reject) => { rejectRead = reject; }), writePending = new Promise<void>((_, reject) => { rejectWrite = reject; }), abortPending = new Promise<void>((_, reject) => { finishAbort = () => reject(cleanupFault); });
  const read: TextureReadPort = { read: () => readPending, cancel: async reason => { rejectRead(reason); }, releaseLock: () => {} };
  const write: TextureWritePort = { write: () => writePending, close: async () => {}, abort: reason => { rejectWrite(reason); return abortPending; }, releaseLock: () => {} };
  let finished = false; const result = settleTextureInflate(read, write, new Uint8Array(1), 1, signal.signal).finally(() => { finished = true; });
  signal.abort(); await Promise.resolve(); expect(finished).toBe(false); finishAbort();
  try { await result; throw Error('must fail'); } catch (error) { if (!(error instanceof TextureInflateError)) throw error; expect(error.failures[0].operation).toBe('signal.abort'); expect(error.failures.some(row => row.relation === 'same-primary-reason')).toBe(true); expect(error.failures.some(row => row.error === cleanupFault && row.relation === 'distinct-secondary')).toBe(true); }
});
