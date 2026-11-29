/** Bounded RFC1950/1951 structural check. Counts output and finds the FIRST stream boundary;
 * it never reconstructs pixels. Native decoding and independent Adler are still mandatory. */
interface Huffman { readonly counts: Uint16Array; readonly symbols: Uint16Array; readonly maxBits: number }
type TreeKind = 'CODES' | 'LENS' | 'DISTS';
const need = (value: unknown, message: string): void => { if (!value) throw Error(`Invalid texture DEFLATE: ${message}`); };
class Bits {
  at = 16;
  constructor(readonly input: Uint8Array, readonly limit: number) {}
  take(count: number): number {
    need(Number.isInteger(count) && count >= 0 && count <= 16 && this.at + count <= this.limit, 'truncated bits');
    let value = 0;
    for (let i = 0; i < count; i++, this.at++) value |= (this.input[Math.floor(this.at / 8)] >>> (this.at % 8) & 1) << i;
    return value;
  }
  align(): void { this.at = Math.ceil(this.at / 8) * 8; need(this.at <= this.limit, 'truncated alignment'); }
}
function tree(lengths: readonly number[], kind: TreeKind): Huffman {
  need(lengths.length <= (kind === 'CODES' ? 19 : kind === 'LENS' ? 288 : 32), 'tree alphabet size');
  const counts = new Uint16Array(16); let maxBits = 0;
  for (const length of lengths) { need(Number.isInteger(length) && length >= 0 && length <= (kind === 'CODES' ? 7 : 15), 'code length'); if (length) { counts[length]++; maxBits = Math.max(maxBits, length); } }
  if (!maxBits) { need(kind === 'DISTS', 'empty tree'); return { counts, symbols: new Uint16Array(), maxBits: 0 }; }
  let remaining = 1;
  for (let length = 1; length <= 15; length++) { remaining = remaining * 2 - counts[length]; need(remaining >= 0, 'oversubscribed tree'); }
  // RFC/zlib-compatible incomplete exception: a sole one-bit literal/distance symbol.
  need(remaining === 0 || kind !== 'CODES' && maxBits === 1 && counts[1] === 1, 'incomplete tree');
  if (kind === 'LENS') need(lengths[256] > 0, 'missing end-of-block code');
  const offsets = new Uint16Array(16); let total = 0;
  for (let length = 1; length <= 15; length++) { offsets[length] = total; total += counts[length]; }
  const symbols = new Uint16Array(total);
  for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol]) symbols[offsets[lengths[symbol]]++] = symbol;
  return { counts, symbols, maxBits };
}
function symbol(bits: Bits, codes: Huffman): number {
  need(codes.maxBits > 0, 'distance referenced from empty tree');
  let code = 0, first = 0, offset = 0;
  // Huffman symbols arrive in canonical MSB order even though bytes are consumed LSB-first.
  for (let length = 1; length <= codes.maxBits; length++) {
    code = code * 2 + bits.take(1);
    const count = codes.counts[length], index = code - first;
    if (index >= 0 && index < count) return codes.symbols[offset + index];
    offset += count; first = (first + count) * 2;
  }
  throw Error('Invalid texture DEFLATE: unused Huffman branch');
}
const literalLengths = Array.from({ length: 288 }, (_, n) => n <= 143 ? 8 : n <= 255 ? 9 : n <= 279 ? 7 : 8);
const FIXED_LENS = tree(literalLengths, 'LENS'), FIXED_DISTS = tree(new Array<number>(32).fill(5), 'DISTS');
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function dynamic(bits: Bits): readonly [Huffman, Huffman] {
  const hlit = bits.take(5) + 257, hdist = bits.take(5) + 1, hclen = bits.take(4) + 4;
  need(hlit <= 286, 'reserved HLIT');
  const lengths = new Array<number>(19).fill(0);
  for (let i = 0; i < hclen; i++) lengths[ORDER[i]] = bits.take(3);
  const codes = tree(lengths, 'CODES'), combined: number[] = [], expected = hlit + hdist;
  while (combined.length < expected) {
    const value = symbol(bits, codes);
    if (value <= 15) { combined.push(value); continue; }
    let repeat: number, repeated: number;
    if (value === 16) { need(combined.length > 0, 'repeat16 without previous length'); repeated = combined[combined.length - 1]; repeat = bits.take(2) + 3; }
    else if (value === 17) { repeated = 0; repeat = bits.take(3) + 3; }
    else { need(value === 18, 'code-length symbol'); repeated = 0; repeat = bits.take(7) + 11; }
    need(repeat <= expected - combined.length, 'code-length repeat overflow');
    for (let i = 0; i < repeat; i++) combined.push(repeated);
  }
  // The combined stream intentionally permits repeat16 of zero and repeats crossing this split.
  return [tree(combined.slice(0, hlit), 'LENS'), tree(combined.slice(hlit), 'DISTS')];
}
const LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
export interface TextureDeflateBoundary { readonly dataEndByte: number; readonly outputBytes: number; readonly blocks: number }
export function inspectTextureZlibStructure(input: Uint8Array, expected: number): TextureDeflateBoundary {
  need(input instanceof Uint8Array && input.length >= 6 && input.length <= 8192 && Number.isInteger(expected) && expected > 0 && expected <= 4128, 'bounded input/output size');
  const cmf = input[0], flags = input[1];
  need((cmf & 15) === 8 && cmf >>> 4 <= 7 && (cmf * 256 + flags) % 31 === 0 && !(flags & 32), 'zlib header/dictionary');
  const window = 2 ** ((cmf >>> 4) + 8), bits = new Bits(input, (input.length - 4) * 8); let produced = 0, blocks = 0, final = false;
  const add = (count: number): void => { need(count <= expected - produced, 'output exceeds expected size'); produced += count; };
  while (!final) {
    final = bits.take(1) === 1; const type = bits.take(2); blocks++;
    if (type === 0) {
      bits.align(); const len = bits.take(16), inverse = bits.take(16); need((len ^ inverse) === 65535, 'stored LEN/NLEN');
      need(len <= expected - produced && bits.at + len * 8 <= bits.limit, 'stored payload boundary'); produced += len; bits.at += len * 8; continue;
    }
    need(type !== 3, 'reserved block type'); const [lens, dists] = type === 1 ? [FIXED_LENS, FIXED_DISTS] : dynamic(bits);
    while (true) {
      const value = symbol(bits, lens);
      if (value < 256) { add(1); continue; }
      if (value === 256) break;
      need(value <= 285, 'reserved literal/length symbol'); const index = value - 257, length = LENGTH[index] + bits.take(LENGTH_EXTRA[index]);
      const distanceCode = symbol(bits, dists); need(distanceCode < 30, 'reserved distance symbol');
      const distance = DISTANCE[distanceCode] + bits.take(DISTANCE_EXTRA[distanceCode]);
      need(distance <= window && distance <= produced, 'invalid backward distance'); add(length);
    }
  }
  const dataEndByte = Math.ceil(bits.at / 8);
  need(dataEndByte === input.length - 4, 'trailing input after first stream'); need(produced === expected, 'output size differs from expected');
  return { dataEndByte, outputBytes: produced, blocks };
}
