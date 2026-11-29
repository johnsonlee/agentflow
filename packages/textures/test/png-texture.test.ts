import { boundaryZlib } from './png-boundary-fixture';
import { expect, it, vi } from 'vitest';
import { deflateSync, constants } from 'node:zlib';
import { allAtlasTextureNames } from '@craft/engine';
import { buildAtlas, decodeTexturePng, inflateTextureZlib, preparePngTexturePack, parseLocalTexturePack, MAX_TEXTURE_PNG_BYTES } from '../src/index';
// Independent fixture container/checksums and Node zlib; no production encoder dependency.
const crc = (b: Uint8Array): number => { let c = 0xffffffff; for (const v of b) { c ^= v; for (let n = 0; n < 8; n++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return (c ^ 0xffffffff) >>> 0; };
const be = (n: number) => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
const concat = (...pieces: Uint8Array[]) => Uint8Array.from(pieces.flatMap(p => [...p]));
const chunk = (name: string, data: Uint8Array) => { const body = concat(Uint8Array.from([...name].map(c => c.charCodeAt(0))), data); return Uint8Array.from([...be(data.length), ...body, ...be(crc(body))]); };
const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
const rgba = (size: 16 | 32) => Uint8Array.from({ length: size * size * 4 }, (_, i) => i % 4 === 3 ? (i >>> 2) & 255 : (i * 59 + 19) & 255);
function scanlines(size: 16 | 32, pixels: Uint8Array, filter: number): Uint8Array {
  const out = new Uint8Array((size * 4 + 1) * size), stride = size * 4;
  for (let y = 0; y < size; y++) {
    out[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const p = y * stride + x, a = x >= 4 ? pixels[p - 4] : 0, b = y ? pixels[p - stride] : 0, c = y && x >= 4 ? pixels[p - stride - 4] : 0, prediction = a + b - c;
      const paeth = Math.abs(prediction - a) <= Math.abs(prediction - b) && Math.abs(prediction - a) <= Math.abs(prediction - c) ? a : Math.abs(prediction - b) <= Math.abs(prediction - c) ? b : c;
      out[y * (stride + 1) + x + 1] = pixels[p] - (filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : paeth);
    }
  }
  return out;
}
const png = (size: 16 | 32, zipped: Uint8Array, extras: Uint8Array[] = [], split = false) => concat(signature, chunk('IHDR', Uint8Array.from([...be(size), ...be(size), 8, 6, 0, 0, 0])), ...extras, ...(split ? [chunk('IDAT', zipped.slice(0, 3)), chunk('IDAT', zipped.slice(3))] : [chunk('IDAT', zipped)]), chunk('IEND', new Uint8Array()));

it('preserves all RGBA bytes including hidden RGB and256 alpha values for both sizes/all5 filters/3 zlib strategies', async () => {
  for (const size of [16, 32] as const) for (let filter = 0; filter <= 4; filter++) for (const options of [{ level: 0 }, { strategy: constants.Z_FIXED }, { level: 6 }]) {
    const pixels = rgba(size), input = png(size, deflateSync(scanlines(size, pixels, filter), options), [], true), before = input.slice(), pending = decodeTexturePng(input); input.fill(0);
    const result = await pending; expect(result.tile).toEqual({ width: size, height: size, rgba: new Uint8ClampedArray(pixels) }); expect(result.provenance.pngSha256).not.toBe(result.provenance.rgbaSha256); expect(before[0]).toBe(137);
  }
});
it('strictly rejects every truncated small zlib stream', async () => {
  const source = new Uint8Array(1040), z = Uint8Array.from(deflateSync(source));
  for (let end = 0; end < z.length; end++) await expect(inflateTextureZlib(z.slice(0, end), source.length)).rejects.toThrow();
});
it.each(['bad-Adler', 'dictionary', 'trailing-zero', 'trailing-255', 'concatenated-nonempty', 'concatenated-empty'] as const)('strictly rejects named zlib case %s', async name => {
  const source = new Uint8Array(1040), z = Uint8Array.from(deflateSync(source)), badAdler = z.slice(); badAdler[badAdler.length - 1] ^= 1;
  const vectors = { 'bad-Adler': badAdler, dictionary: Uint8Array.from(deflateSync(source, { dictionary: Uint8Array.of(1, 2, 3) })), 'trailing-zero': concat(z, Uint8Array.of(0)), 'trailing-255': concat(z, Uint8Array.of(255)), 'concatenated-nonempty': concat(z, z), 'concatenated-empty': concat(z, deflateSync(new Uint8Array())) };
  await expect(inflateTextureZlib(vectors[name], source.length)).rejects.toThrow();
});
it('refuses exact-size overflow/underflow and unsupported compressed8193 before native construction', async () => {
  await expect(inflateTextureZlib(deflateSync(new Uint8Array(1041)), 1040)).rejects.toThrow();
  await expect(inflateTextureZlib(deflateSync(new Uint8Array(1039)), 1040)).rejects.toThrow();
  const forbidden = vi.fn(() => { throw Error('must not construct'); }); vi.stubGlobal('DecompressionStream', forbidden);
  try { await expect(inflateTextureZlib(new Uint8Array(8193), 1040)).rejects.toThrow(); expect(forbidden).not.toHaveBeenCalled(); }
  finally { vi.unstubAllGlobals(); }
});
it('refuses CRC, trailing PNG, chunks, unsupported layouts, invalid filter and encoded size without candidate success', async () => {
  const z = deflateSync(scanlines(16, rgba(16), 0)), good = png(16, z), crcBad = good.slice(); crcBad[crcBad.length - 1] ^= 1;
  for (const input of [crcBad, concat(good, Uint8Array.of(0)), good.slice(0, -12), png(16, z, [chunk('acTL', new Uint8Array(8))]), png(16, z, [chunk('iCCP', new Uint8Array())]), png(16, z, [chunk('PLTE', new Uint8Array())]), new Uint8Array(MAX_TEXTURE_PNG_BYTES + 1)]) await expect(decodeTexturePng(input)).rejects.toThrow();
  const badFilter = scanlines(16, rgba(16), 0); badFilter[0] = 5; await expect(decodeTexturePng(png(16, deflateSync(badFilter)))).rejects.toThrow(/filter/);
  const nonRGBA = good.slice(); nonRGBA[25] = 2; nonRGBA.set(be(crc(nonRGBA.subarray(12, 29))), 29); await expect(decodeTexturePng(nonRGBA)).rejects.toThrow(/RGBA8/);
  const hugeChunk = good.slice(); hugeChunk.set([255, 255, 255, 255], 8); await expect(decodeTexturePng(hugeChunk)).rejects.toThrow(/Truncated/);
});
it('records color provenance without conversion and refuses the explicit conflicting supported-subset combination', async () => {
  const pixels = rgba(16), z = deflateSync(scanlines(16, pixels, 2));
  const result = await decodeTexturePng(png(16, z, [chunk('gAMA', Uint8Array.from(be(45455)))])); expect(result.provenance.colorMetadata).toEqual({ gAMA: [45455] }); expect([...result.tile.rgba]).toEqual([...pixels]);
  await expect(decodeTexturePng(png(16, z, [chunk('sRGB', Uint8Array.of(0)), chunk('gAMA', Uint8Array.from(be(45455)))]))).rejects.toThrow(/subset/);
});
it('rejects unknown key before native decode and creates generic detached canonical packs with exact default neighbors/UVs', async () => {
  const names = allAtlasTextureNames(), pixels = rgba(32), input = png(32, deflateSync(scanlines(32, pixels, 4)));
  const native = globalThis.DecompressionStream, forbidden = vi.fn(() => { throw Error('must not construct'); }); vi.stubGlobal('DecompressionStream', forbidden);
  try { await expect(preparePngTexturePack(input, 'stone.png', 'Local', names)).rejects.toThrow(/key/); expect(forbidden).not.toHaveBeenCalled(); } finally { vi.stubGlobal('DecompressionStream', native); vi.unstubAllGlobals(); }
  const original = buildAtlas(names);
  for (const key of ['stone', 'element_block_1_H']) {
    const converted = await preparePngTexturePack(input, key, '  Local 🧪  ', names), cold = await parseLocalTexturePack(converted.bytes, names), atlas = buildAtlas(names, cold.tiles);
    expect(cold.name).toBe('Local 🧪'); expect([...cold.tiles.get(key)!.rgba]).toEqual([...pixels]); expect(cold.contentSha256).not.toBe(converted.provenance.pngSha256); expect(atlas.report.directAppliedKeys).toEqual([key]); expect([...atlas.sourceTile('glass').rgba]).toEqual([...original.sourceTile('glass').rgba]); expect(atlas.uv(key)).toHaveLength(4); expect([...atlas.tiles.keys()]).toEqual([...original.tiles.keys()]);
  }
});
it('pre-aborted and unavailable native capability fail without accepting decoded pixels', async () => {
  const controller = new AbortController(); controller.abort(); await expect(decodeTexturePng(png(16, deflateSync(new Uint8Array(1040))), controller.signal)).rejects.toThrow(/cancelled/);
  vi.stubGlobal('DecompressionStream', undefined);
  try { await expect(inflateTextureZlib(deflateSync(new Uint8Array(1040)), 1040)).rejects.toThrow(/JSON texture packs/); } finally { vi.unstubAllGlobals(); }
});

it('accepts prepared valid exact8192 stream and rejects aggregate8193 PNG before native construction', async () => {
  // Root must independently verify this bitwriter against stdlib zlib before claiming native proof.
  const exact = boundaryZlib(1), over = boundaryZlib(2); expect(exact).toHaveLength(8192); expect(over).toHaveLength(8193);
  const decoded = await decodeTexturePng(png(16, exact)); expect([...decoded.tile.rgba]).toEqual(new Array(1024).fill(0));
  const constructor = vi.fn(() => { throw Error('must not construct for8193'); }); vi.stubGlobal('DecompressionStream', constructor);
  try { await expect(decodeTexturePng(png(16, over))).rejects.toThrow(/8192/); expect(constructor).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); }
});
it('rejects noncontiguous/missing/duplicate/reserved/latecolor/chunkcount/ancillary bounds', async () => {
  const z = deflateSync(scanlines(16, rgba(16), 0)), header = chunk('IHDR', Uint8Array.from([...be(16), ...be(16), 8, 6, 0, 0, 0])), end = chunk('IEND', new Uint8Array()), idat = chunk('IDAT', z);
  const malformed = [concat(signature, header, idat, chunk('tEXt', Uint8Array.of(65)), idat, end), concat(signature, header, end), concat(signature, header, header, idat, end), concat(signature, header, chunk('abca', new Uint8Array()), idat, end), concat(signature, header, idat, chunk('gAMA', Uint8Array.from(be(45455))), end), png(16, z, Array.from({ length: 63 }, () => chunk('tEXt', new Uint8Array()))), png(16, z, [chunk('tEXt', new Uint8Array(65537))]), concat(signature, idat, end)];
  const constructor = vi.fn(() => { throw Error('malformed must fail before inflate'); }); vi.stubGlobal('DecompressionStream', constructor);
  try { for (const input of malformed) await expect(decodeTexturePng(input)).rejects.toThrow(); expect(constructor).not.toHaveBeenCalled(); } finally { vi.unstubAllGlobals(); }
});
