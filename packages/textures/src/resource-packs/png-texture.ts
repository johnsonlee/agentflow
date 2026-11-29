import { inspectTextureZlibStructure } from './deflate-preflight';
import { settleTextureInflate } from './native-inflate-session';
import { pngCrc32 } from '../encoding/rgba-png';
import { sha256Hex } from '../atlas/checksum';
import { MAX_PACK_NAME_LENGTH, parseLocalTexturePack, type ParsedLocalTexturePack, type SourceTile } from './resource-pack';

export const MAX_TEXTURE_PNG_BYTES = 8 * 1024 * 1024;
export const MAX_TEXTURE_IDAT_BYTES = 8192;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
export interface PngChunkProvenance { type: string; bytes: number; sha256: string }
export interface TexturePngProvenance {
  pngSha256: string; rgbaSha256: string;
  /** Raw metadata only. No profile, gamma or EXIF conversion is applied. */
  chunks: readonly PngChunkProvenance[];
  colorMetadata: Readonly<Record<string, readonly number[]>>;
}
export interface DecodedTexturePng { tile: SourceTile; provenance: TexturePngProvenance }
const need = (condition: unknown, message: string): void => { if (!condition) throw Error(message); };
const abort = (signal?: AbortSignal): void => { if (signal?.aborted) throw new DOMException('Texture import cancelled.', 'AbortError'); };
const u32 = (b: Uint8Array, at: number): number => (b[at] * 0x1000000 + (b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3])) >>> 0;
function adler(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (const value of bytes) { a = (a + value) % 65521; b = (b + a) % 65521; }
  return (b * 65536 + a) >>> 0;
}

/** Strict native zlib completion is a required browser capability, not a mockable success path.
 * IDAT<=8192 bounds conforming decoded payload to2064*N;4128 is only accepted output.
 * Do not replace this with blob()/arrayBuffer() or an accumulating output array. */
export async function inflateTextureZlib(input: Uint8Array, expected: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  abort(signal);
  need(input instanceof Uint8Array && input.length >= 6 && input.length <= MAX_TEXTURE_IDAT_BYTES && Number.isInteger(expected) && expected > 0 && expected <= 4128, 'Unsupported bounded texture zlib size.');
  const captured = Uint8Array.from(input);
  need((captured[0] & 15) === 8 && (captured[0] >>> 4) <= 7 && ((captured[0] * 256 + captured[1]) % 31) === 0 && !(captured[1] & 32), 'Invalid texture zlib header or unsupported dictionary.');
  inspectTextureZlibStructure(captured, expected);
  if (typeof DecompressionStream !== 'function') throw Error('This browser cannot import PNG textures. JSON texture packs remain available.');
  let stream: DecompressionStream;
  try { stream = new DecompressionStream('deflate'); }
  catch { throw Error('This browser cannot import PNG textures. JSON texture packs remain available.'); }
  const output = await settleTextureInflate(stream.readable.getReader(), stream.writable.getWriter(), captured, expected, signal);
  abort(signal); need(adler(output) === u32(captured, captured.length - 4), 'Texture PNG Adler32 mismatch.');
  return output;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}

/** RGBA8/16or32 square only, preserving hidden RGB and partial-alpha samples exactly. */
export async function decodeTexturePng(input: Uint8Array, signal?: AbortSignal): Promise<DecodedTexturePng> {
  abort(signal);
  need(input instanceof Uint8Array && input.byteLength > 0 && input.byteLength <= MAX_TEXTURE_PNG_BYTES, 'Choose a nonempty PNG of 8 MiB or smaller.');
  const bytes = Uint8Array.from(input);
  need(SIGNATURE.every((value, i) => bytes[i] === value), 'Invalid PNG signature.');
  let at = 8, width: 16 | 32 | undefined, count = 0, compressed = 0, ancillary = 0, idatState = 0, ended = false;
  const pieces: Uint8Array[] = [], chunks: PngChunkProvenance[] = [], color: Record<string, readonly number[]> = {};
  while (at < bytes.length) {
    need(!ended && ++count <= 64 && bytes.length - at >= 12, 'Invalid or excessive PNG chunks.');
    const length = u32(bytes, at); need(length <= bytes.length - at - 12, 'Truncated PNG chunk.');
    const typeBytes = bytes.subarray(at + 4, at + 8), type = String.fromCharCode(...typeBytes);
    need(/^[A-Za-z]{4}$/.test(type) && (typeBytes[2] & 32) === 0, 'Invalid PNG chunk name.');
    const data = bytes.subarray(at + 8, at + 8 + length);
    need(pngCrc32(bytes, at + 4, at + 8 + length) === u32(bytes, at + 8 + length), 'PNG chunk CRC mismatch.');
    if (count === 1) need(type === 'IHDR', 'PNG must begin with IHDR.');
    if (type === 'IHDR') {
      need(count === 1 && length === 13, 'Duplicate or invalid PNG IHDR.');
      const w = u32(data, 0); need((w === 16 || w === 32) && u32(data, 4) === w && data[8] === 8 && data[9] === 6 && data[10] === 0 && data[11] === 0 && data[12] === 0, 'PNG must be square 16×16 or 32×32, noninterlaced RGBA8.');
      if (w !== 16 && w !== 32) throw Error('Unsupported PNG size.'); width = w;
    } else if (type === 'IDAT') {
      need(width !== undefined && idatState !== 2, 'PNG IDAT chunks must be contiguous.');
      idatState = 1; compressed += length; need(compressed <= MAX_TEXTURE_IDAT_BYTES, 'PNG image data exceeds the supported 8192-byte compressed limit.'); pieces.push(data);
    } else if (type === 'IEND') {
      need(width !== undefined && compressed > 0 && length === 0 && at + 12 === bytes.length, 'Invalid PNG IEND or trailing bytes.'); ended = true;
    } else {
      if (idatState === 1) idatState = 2;
      need((typeBytes[0] & 32) !== 0 && !['acTL', 'fcTL', 'fdAT', 'iCCP', 'tRNS'].includes(type), 'Unsupported PNG critical, animated or profile format.');
      ancillary += length; need(ancillary <= 65536, 'PNG ancillary metadata exceeds 64 KiB.');
      if (['sRGB', 'gAMA', 'cHRM'].includes(type)) {
        need(idatState === 0 && !Object.prototype.hasOwnProperty.call(color, type), 'Duplicate or misplaced PNG color metadata.');
        if (type === 'sRGB') { need(length === 1 && data[0] <= 3, 'Invalid PNG sRGB intent.'); color[type] = [data[0]]; }
        else {
          need(length === (type === 'gAMA' ? 4 : 32), 'Invalid PNG color metadata size.');
          const values: number[] = []; for (let p = 0; p < length; p += 4) values.push(u32(data, p));
          if (type === 'gAMA') need(values[0] !== 0, 'Invalid PNG gamma.'); color[type] = values;
        }
      }
    }
    chunks.push({ type, bytes: length, sha256: sha256Hex(data) }); at += length + 12;
  }
  need(ended && width !== undefined, 'PNG is incomplete.');
  if (width === undefined) throw Error('PNG has no dimensions.');
  // Explicit application subset; not a claim that disagreement is always a normative PNG error.
  if (color.sRGB) need(!color.gAMA && !color.cHRM, 'This PNG subset does not combine sRGB with gamma/chromaticity metadata.');
  const zlib = new Uint8Array(compressed); let position = 0;
  for (const piece of pieces) { zlib.set(piece, position); position += piece.length; }
  abort(signal);
  const stride = width * 4, filtered = await inflateTextureZlib(zlib, (stride + 1) * width, signal), rgba = new Uint8ClampedArray(width * stride);
  for (let y = 0; y < width; y++) {
    const filter = filtered[y * (stride + 1)]; need(filter <= 4, 'Invalid PNG scanline filter.');
    for (let x = 0; x < stride; x++) {
      const p = y * stride + x, a = x >= 4 ? rgba[p - 4] : 0, b = y > 0 ? rgba[p - stride] : 0, c = y > 0 && x >= 4 ? rgba[p - stride - 4] : 0;
      const prediction = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : paeth(a, b, c);
      rgba[p] = (filtered[y * (stride + 1) + x + 1] + prediction) & 255;
    }
  }
  abort(signal);
  return { tile: { width, height: width, rgba }, provenance: { pngSha256: sha256Hex(bytes), rgbaSha256: sha256Hex(new Uint8Array(rgba.buffer)), chunks, colorMetadata: color } };
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes: Uint8ClampedArray): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0, n = a << 16 | b << 8 | c;
    result += alphabet[n >>> 18] + alphabet[n >>> 12 & 63] + (i + 1 < bytes.length ? alphabet[n >>> 6 & 63] : '=') + (i + 2 < bytes.length ? alphabet[n & 63] : '=');
  }
  return result;
}
export async function preparePngTexturePack(png: Uint8Array, key: string, name: string, allowedKeys: readonly string[], signal?: AbortSignal): Promise<{ bytes: Uint8Array<ArrayBuffer>; pack: ParsedLocalTexturePack; provenance: TexturePngProvenance }> {
  abort(signal); need(typeof key === 'string' && allowedKeys.includes(key), 'Choose an existing texture key.');
  need(typeof name === 'string' && name.trim().length > 0 && [...name.trim()].length <= MAX_PACK_NAME_LENGTH, 'Enter a pack name of 1 to 80 characters.');
  const capturedName = name.trim(), decoded = await decodeTexturePng(png, signal);
  const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, name: capturedName, tiles: [{ key, width: decoded.tile.width, height: decoded.tile.height, rgbaBase64: base64(decoded.tile.rgba) }] }));
  const pack = await parseLocalTexturePack(bytes, allowedKeys); abort(signal);
  return { bytes, pack, provenance: decoded.provenance };
}

export { textureInflateDiagnostics } from './native-inflate-session';
