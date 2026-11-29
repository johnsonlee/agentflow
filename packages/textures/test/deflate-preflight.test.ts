import { expect, it, vi } from 'vitest';
import { deflateSync, inflateSync, constants } from 'node:zlib';
import { inspectTextureZlibStructure } from '../src/resource-packs/deflate-preflight';
import { inflateTextureZlib, decodeTexturePng } from '../src/resource-packs/png-texture';
import { boundaryZlib } from './png-boundary-fixture';
// Independent fixture writer. All valid custom streams must also pass actual Nodezlib when Root runs.
import { Writer, fixed, distances, wrap, stored, dynamicHeader, codeLengths } from './deflate-fixtures';
const be = (n: number) => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
function valid(input: Uint8Array, expected: Uint8Array): void {
  expect([...inflateSync(input)]).toEqual([...expected]);
  const result = inspectTextureZlibStructure(input, expected.length); expect(result.outputBytes).toBe(expected.length); expect(result.dataEndByte).toBe(input.length - 4);
}
it('independently validates stored/fixed/dynamic native-zlib vectors, byte truncations and exact8192 many-empty-block boundary', () => {
  for (const size of [1, 65, 1040, 4128]) for (const options of [{ level: 0 }, { strategy: constants.Z_FIXED }, { level: 6 }]) {
    const raw = Uint8Array.from({ length: size }, (_, i) => (i * i + i * 73) & 255), encoded = Uint8Array.from(deflateSync(raw, options)); valid(encoded, raw);
    for (let end = 0; end < encoded.length; end++) expect(() => inspectTextureZlibStructure(encoded.slice(0, end), size), `truncated-${size}-${end}`).toThrow();
  }
  valid(boundaryZlib(1), new Uint8Array(1040)); expect(() => inspectTextureZlibStructure(boundaryZlib(2), 1040)).toThrow();
});
it('handles legal empty/no-distance, single-one-bit trees and legal ignored padding', () => {
  const empty = Array(257).fill(0); empty[256] = 1;
  const first = new Writer(); dynamicHeader(first, empty, [0], false); first.symbol(256, empty); stored(first, Uint8Array.of(65), true, true); valid(wrap(first, Uint8Array.of(65)), Uint8Array.of(65));
  const lens = Array(258).fill(0); lens[65] = 1; lens[256] = lens[257] = 2;
  const second = new Writer(); dynamicHeader(second, lens, [1], true); second.symbol(65, lens); second.symbol(257, lens); second.symbol(0, [1]); second.symbol(256, lens); valid(wrap(second, Uint8Array.of(65, 65, 65, 65), 7, true), Uint8Array.of(65, 65, 65, 65));
  const literalOnly = Array(257).fill(0); literalOnly[65] = literalOnly[256] = 1;
  const third = new Writer(); dynamicHeader(third, literalOnly, [0], true); third.symbol(65, literalOnly); third.symbol(256, literalOnly); valid(wrap(third, Uint8Array.of(65)), Uint8Array.of(65));
});
it('accepts repeat16 of precedingZERO and a repeat crossing literal/distance boundary', () => {
  const lens = Array(286).fill(0); lens[65] = lens[256] = 1; const w = new Writer();
  dynamicHeader(w, lens, [0, 0, 0], true, (out, combined) => {
    for (let i = 0; i <= 257; i++) out.symbol(combined[i], codeLengths);
    for (let i = 0; i < 5; i++) { out.symbol(16, codeLengths); out.bits(3, 2); } // indices258..287 include distance entries.
    out.symbol(0, codeLengths);
  });
  w.symbol(65, lens); w.symbol(256, lens); valid(wrap(w, Uint8Array.of(65)), Uint8Array.of(65));
});
it('counts max258 overlapping matches and history across blocks, enforcing CINFO distance boundary', () => {
  const overlap = new Writer(); overlap.bits(1, 1); overlap.bits(1, 2); overlap.symbol(65, fixed); overlap.symbol(285, fixed); overlap.symbol(0, distances); overlap.symbol(256, fixed); valid(wrap(overlap, new Uint8Array(259).fill(65)), new Uint8Array(259).fill(65));
  const history = Uint8Array.from({ length: 257 }, (_, i) => i & 255);
  for (const [distance, cinfo, accept] of [[256, 0, true], [257, 1, true], [257, 0, false]] as const) {
    const w = new Writer(); stored(w, history, false); w.bits(1, 1); w.bits(1, 2); w.symbol(257, fixed);
    if (distance === 256) { w.symbol(15, distances); w.bits(63, 6); } else { w.symbol(16, distances); w.bits(0, 7); }
    w.symbol(256, fixed); const expected = Uint8Array.from([...history, ...history.slice(history.length - distance, history.length - distance + 3)]), encoded = wrap(w, expected, cinfo);
    if (accept) valid(encoded, expected); else expect(() => inspectTextureZlibStructure(encoded, expected.length)).toThrow(/distance/);
  }
});
it('rejects reserved blocks/symbols, invalid backward distance, unused single-code branches and absent distance use', () => {
  const reserved = new Writer(); reserved.bits(7, 3); expect(() => inspectTextureZlibStructure(wrap(reserved, Uint8Array.of(0)), 1)).toThrow();
  for (const kind of ['literal286', 'distance30', 'before-history']) {
    const w = new Writer(); w.bits(1, 1); w.bits(1, 2);
    if (kind === 'literal286') w.symbol(286, fixed);
    else { if (kind !== 'before-history') w.symbol(65, fixed); w.symbol(257, fixed); w.symbol(kind === 'distance30' ? 30 : 0, distances); }
    expect(() => inspectTextureZlibStructure(wrap(w, new Uint8Array(4)), 4), kind).toThrow();
  }
  for (const emptyDistance of [false, true]) {
    const lens = Array(258).fill(0); lens[65] = 1; lens[256] = lens[257] = 2; const w = new Writer(); dynamicHeader(w, lens, [emptyDistance ? 0 : 1], true); w.symbol(65, lens); w.symbol(257, lens); w.bits(1, 1);
    expect(() => inspectTextureZlibStructure(wrap(w, new Uint8Array(4)), 4)).toThrow();
  }
  const lens = Array(257).fill(0); lens[256] = 1; const unused = new Writer(); dynamicHeader(unused, lens, [0], true); unused.bits(1, 1); expect(() => inspectTextureZlibStructure(wrap(unused, Uint8Array.of(0)), 1)).toThrow(/unused/);
});
it('rejects empty/incomplete/oversubscribed code trees and missingEOB', () => {
  const good = Array(257).fill(0); good[65] = good[256] = 1;
  for (const codes of [Array(19).fill(0), Array.from({ length: 19 }, (_, i) => i === 0 ? 1 : 0), Array.from({ length: 19 }, (_, i) => [0, 1, 2].includes(i) ? 1 : 0)]) {
    const w = new Writer(); dynamicHeader(w, good, [0], true, () => {}, codes); expect(() => inspectTextureZlibStructure(wrap(w, Uint8Array.of(65)), 1)).toThrow();
  }
  for (const kind of ['lens-over', 'lens-incomplete', 'missingEOB', 'dist-over', 'dist-incomplete']) {
    const lens = good.slice(), dists = kind === 'dist-over' ? [1, 1, 1] : kind === 'dist-incomplete' ? [2, 2] : [0];
    if (kind === 'lens-over') lens[66] = 1; if (kind === 'lens-incomplete') lens[65] = lens[256] = 2; if (kind === 'missingEOB') lens[256] = 0;
    const w = new Writer(); dynamicHeader(w, lens, dists, true); expect(() => inspectTextureZlibStructure(wrap(w, Uint8Array.of(65)), 1), kind).toThrow();
  }
});
it('rejects dynamic repeat overflow/previousless16/HLITreserved and stored complement/truncation/overflow', () => {
  const lens = Array(257).fill(0); lens[65] = lens[256] = 1;
  for (const token of [16, 17, 18]) {
    const w = new Writer(); dynamicHeader(w, lens, [0], true, out => {
      if (token !== 16) for (let i = 0; i < 257; i++) out.symbol(0, codeLengths);
      out.symbol(token, codeLengths); out.bits(token === 16 ? 0 : token === 17 ? 7 : 127, token === 16 ? 2 : token === 17 ? 3 : 7);
    }); expect(() => inspectTextureZlibStructure(wrap(w, Uint8Array.of(0)), 1)).toThrow();
  }
  const reserved = new Writer(); reserved.bits(1, 1); reserved.bits(2, 2); reserved.bits(30, 5); reserved.bits(0, 5); reserved.bits(0, 4); expect(() => inspectTextureZlibStructure(wrap(reserved, Uint8Array.of(0)), 1)).toThrow(/HLIT/);
  const w = new Writer(); stored(w, Uint8Array.of(1, 2), true); const good = wrap(w, Uint8Array.of(1, 2)); const corrupt = good.slice(); corrupt[5] ^= 1; expect(() => inspectTextureZlibStructure(corrupt, 2)).toThrow(/NLEN/); expect(() => inspectTextureZlibStructure(good, 1)).toThrow(); expect(() => inspectTextureZlibStructure(good.slice(0, -1), 2)).toThrow();
});
it('rejects CRC-correct PNG concatenation before any native constructor; no pixel mock success', async () => {
  const z = Uint8Array.from(deflateSync(new Uint8Array(1040))), crc = (data: Uint8Array) => { let c = 0xffffffff; for (const b of data) { c ^= b; for (let n = 0; n < 8; n++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return (c ^ 0xffffffff) >>> 0; };
  const chunk = (name: string, data: Uint8Array) => { const body = Uint8Array.from([...name].map(c => c.charCodeAt(0)).concat([...data])); return [...be(data.length), ...body, ...be(crc(body))]; };
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', Uint8Array.from([...be(16), ...be(16), 8, 6, 0, 0, 0])), ...chunk('IDAT', Uint8Array.from([...z, ...z])), ...chunk('IEND', new Uint8Array())]);
  const constructor = vi.fn(() => { throw Error('must not construct'); }); vi.stubGlobal('DecompressionStream', constructor);
  try { await expect(decodeTexturePng(png)).rejects.toThrow(/trailing/); await expect(inflateTextureZlib(Uint8Array.from([...z, ...z]), 1040)).rejects.toThrow(/trailing/); expect(constructor).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); }
});

it('snapshots public inflater input once for structure, native bytes and final Adler despite caller mutation', async () => {
  const raw = Uint8Array.from({ length: 1040 }, (_, i) => i * 37 & 255), input = Uint8Array.from(deflateSync(raw));
  const pending = inflateTextureZlib(input, raw.length); input.fill(0);
  expect([...await pending]).toEqual([...raw]);
});
it('accepts valid repeats17/18 and rejects late repeat16 overflow', () => {
  const lens = Array(257).fill(0); lens[65] = lens[256] = 1; const w = new Writer();
  dynamicHeader(w, lens, [0], true, out => {
    out.symbol(18, codeLengths); out.bits(54, 7); out.symbol(1, codeLengths); //65zeros then literal65 length1.
    out.symbol(17, codeLengths); out.bits(7, 3); out.symbol(18, codeLengths); out.bits(127, 7); out.symbol(18, codeLengths); out.bits(31, 7); //10+138+42zeros.
    out.symbol(1, codeLengths); out.symbol(0, codeLengths);
  }); w.symbol(65, lens); w.symbol(256, lens); valid(wrap(w, Uint8Array.of(65)), Uint8Array.of(65));
  const bad = new Writer(); dynamicHeader(bad, lens, [0], true, out => { for (let i = 0; i < 257; i++) out.symbol(0, codeLengths); out.symbol(16, codeLengths); out.bits(0, 2); }); expect(() => inspectTextureZlibStructure(wrap(bad, Uint8Array.of(65)), 1)).toThrow(/repeat overflow/);
});
it('refuses finite high expansion before any native output allocation', async () => {
  const encoded = Uint8Array.from(deflateSync(new Uint8Array(1024 * 1024))); expect(encoded.length).toBeLessThanOrEqual(8192);
  const constructor = vi.fn(() => { throw Error('must not construct'); }); vi.stubGlobal('DecompressionStream', constructor);
  try { await expect(inflateTextureZlib(encoded, 1040)).rejects.toThrow(/expected size/); expect(constructor).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); }
});
