import { expect, it } from 'vitest';
import { TextureImportQueue } from '../src/ui/textureImportQueue';
const deferred = () => { let release = () => {}; const promise = new Promise<void>(resolve => { release = resolve; }); return { release, promise }; };
it('waits for aborted active pipeline settlement, replaces pending without running it, and runs only latest', async () => {
  const q = new TextureImportQueue(), held = deferred(), calls: string[] = []; let activeSignal: AbortSignal | undefined;
  const old = q.submit(async signal => { activeSignal = signal; calls.push('old'); await held.promise; calls.push('old-settled'); return 'stale'; });
  const skipped = q.submit(async () => { calls.push('skipped'); return 'bad'; });
  const latest = q.submit(async () => { calls.push('latest'); return 'current'; });
  expect(activeSignal?.aborted).toBe(true); expect(calls).toEqual(['old']); expect(await skipped).toBeUndefined();
  held.release(); expect(await old).toBeUndefined(); expect(await latest).toBe('current'); expect(calls).toEqual(['old', 'old-settled', 'latest']);
});
it('unmount invalidation drops pending and waits active work; subsequent screen still shares serial pipeline', async () => {
  const q = new TextureImportQueue(), held = deferred(), calls: string[] = [];
  const first = q.submit(async () => { await held.promise; calls.push('settled'); }); const pending = q.submit(async () => { calls.push('obsolete'); }); q.invalidate();
  const next = q.submit(async () => { calls.push('new-screen'); }); expect(calls).toEqual([]); expect(await pending).toBeUndefined(); held.release(); await first; await next; expect(calls).toEqual(['settled', 'new-screen']);
});
it('normal errors propagate and do not prevent latest task after settlement', async () => {
  const q = new TextureImportQueue(); await expect(q.submit(async () => { throw Error('invalid PNG'); })).rejects.toThrow('invalid PNG'); expect(await q.submit(async () => 'JSON')).toBe('JSON');
});
