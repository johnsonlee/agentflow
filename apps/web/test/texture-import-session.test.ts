import { expect, it } from 'vitest';
import { TextureImportQueue } from '../src/ui/textureImportQueue';
import { TextureImportSession, type TextureImportRequest } from '../src/ui/textureImportSession';
const held = <T>() => { let resolve = (_: T) => {}, reject = (_: unknown) => {}; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const request = (kind: 'png' | 'json', key = 'stone', name = 'Captured') => ({ kind, file: new File(['fixture'], kind + '.fixture'), key, name });
function fixture() {
  const queue = new TextureImportQueue(), events: unknown[] = []; let visible = true, busy = false, active = 'old-pack'; const owners = Object.freeze({ raw: 'whole-known-owner-sentinel', portfolio: 'original' });
  const session = new TextureImportSession<string>(queue, () => visible, { clear: () => events.push('clear'), candidate: c => events.push({ candidate: c }), failed: (error, phase) => events.push({ error, phase }), busy: v => { busy = v; } });
  return { queue, session, events, owners, get busy() { return busy; }, get active() { return active; }, apply: (v: string) => { active = v; }, unmount: () => { visible = false; session.invalidate(); } };
}
it('uses captured immutable key/name/File while delayed; invalidation handles same-key/name/chooser/navigation/reset changes', async () => {
  for (const change of ['key', 'name', 'same-key', 'chooser', 'reset', 'navigation']) {
    const f = fixture(), delayed = held<string>(), mutable: TextureImportRequest = request('png'), originalFile = mutable.file; let captured: Readonly<TextureImportRequest> | undefined;
    const pending = f.session.import(mutable, async r => { captured = r; return delayed.promise; }); mutable.key = 'glass'; mutable.name = 'Later'; mutable.file = new File(['later'], 'later.png');
    expect(captured?.key).toBe('stone'); expect(captured?.name).toBe('Captured'); expect(captured?.file).toBe(originalFile); expect(Object.isFrozen(captured)).toBe(true);
    if (change === 'navigation') f.unmount(); else f.session.invalidate(); delayed.resolve('stale'); await pending;
    expect(f.session.candidate).toBeNull(); expect(f.events.some(e => typeof e === 'object' && e !== null && 'candidate' in e)).toBe(false); expect(f.active).toBe('old-pack'); expect(f.owners.raw).toBe('whole-known-owner-sentinel');
  }
});
it('executes actual shared UI seam for JSON↔PNG stale success/error and latest-pending replacement after settlement', async () => {
  for (const first of ['json', 'png'] as const) for (const fails of [false, true]) {
    const f = fixture(), delayed = held<string>(), started: string[] = [];
    const old = f.session.import(request(first), async () => { started.push(first); return delayed.promise; });
    const skipped = f.session.import(request(first), async () => { started.push('skipped'); return 'wrong'; });
    const kind = first === 'json' ? 'png' : 'json', latestRequest = request(kind, 'glass', 'Visible exact tuple');
    const latest = f.session.import(latestRequest, async r => { started.push(kind); return `${r.kind}/${r.key}/${r.name}`; });
    expect(started).toEqual([first]); if (fails) delayed.reject(Error('stale native failure')); else delayed.resolve('stale'); await Promise.all([old, skipped, latest]);
    expect(started).toEqual([first, kind]); expect(f.session.candidate?.request).toEqual(latestRequest); expect(f.session.candidate?.value).toBe(`${kind}/glass/Visible exact tuple`); expect(f.events.some(e => typeof e === 'object' && e !== null && 'error' in e)).toBe(false);
    if (fails) expect(f.queue.recentDiagnostics).toHaveLength(1); // retained diagnostic, no stale feedback.
  }
});
it('commits only visible exact tuple, disables while persisting, refuses reentry, and preserves active owners/candidate on failure', async () => {
  const f = fixture(); await f.session.import(request('png', 'stone', 'Visible'), async () => 'exact-candidate'); const choice = f.session.candidate;
  expect(await f.session.commit('wrong-candidate', async () => { throw Error('must not persist'); })).toBe(false);
  const storage = held<void>(), writes: unknown[] = [];
  const saving = f.session.commit('exact-candidate', async value => { writes.push(value); await storage.promise; }); expect(f.busy).toBe(true); f.session.invalidate();
  await f.session.import(request('json'), async () => 'must-not-run'); expect(await f.session.commit(null, async () => {})).toBe(false); expect(f.session.candidate).toBe(choice);
  storage.reject(Error('actual modeled storage abort')); expect(await saving).toBe(false); expect(f.busy).toBe(false); expect(writes).toEqual(['exact-candidate']); expect(f.active).toBe('old-pack'); expect(f.owners).toEqual({ raw: 'whole-known-owner-sentinel', portfolio: 'original' }); expect(f.session.candidate).toBe(choice);
  const saved = await f.session.commit('exact-candidate', async value => { writes.push(value); }); if (saved) f.apply('exact-candidate'); expect(f.active).toBe('exact-candidate'); expect(f.owners.portfolio).toBe('original');
});
