/** Prepared independent bitwriter fixtures. No production parser or native decoder dependency. */
export class Writer {
  bytes: number[] = []; partial = 0; count = 0;
  bits(value: number, count: number): void { for (let i = 0; i < count; i++) { this.partial |= (value >>> i & 1) << this.count; if (++this.count === 8) { this.bytes.push(this.partial); this.partial = this.count = 0; } } }
  align(ones = false): void { if (this.count) { if (ones) this.partial |= 255 << this.count & 255; this.bytes.push(this.partial); this.partial = this.count = 0; } }
  symbol(value: number, lengths: readonly number[]): void {
    const counts = Array(16).fill(0), next = Array(16).fill(0); for (const length of lengths) if (length) counts[length]++;
    let code = 0; for (let n = 1; n <= 15; n++) { code = (code + counts[n - 1]) * 2; next[n] = code; }
    for (let symbol = 0; symbol < lengths.length; symbol++) if (lengths[symbol]) { const assigned = next[lengths[symbol]]++; if (symbol === value) { for (let n = lengths[symbol] - 1; n >= 0; n--) this.bits(assigned >>> n & 1, 1); return; } }
    throw Error('Fixture symbol is absent.');
  }
}
export const fixed = Array.from({ length: 288 }, (_, n) => n <= 143 ? 8 : n <= 255 ? 9 : n <= 279 ? 7 : 8), distances = Array(32).fill(5);
const be = (n: number) => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255];
export function wrap(w: Writer, output: Uint8Array, cinfo = 7, padOnes = false): Uint8Array {
  w.align(padOnes); let a = 1, b = 0; for (const byte of output) { a = (a + byte) % 65521; b = (b + a) % 65521; }
  const cmf = cinfo * 16 + 8, flags = (31 - cmf * 256 % 31) % 31;
  return Uint8Array.from([cmf, flags, ...w.bytes, ...be(b * 65536 + a)]);
}
export function stored(w: Writer, bytes: Uint8Array, final: boolean, padOnes = false): void {
  w.bits(final ? 1 : 0, 1); w.bits(0, 2); w.align(padOnes); w.bytes.push(bytes.length & 255, bytes.length >>> 8, ~bytes.length & 255, ~bytes.length >>> 8 & 255, ...bytes);
}
const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
export const codeLengths = Array.from({ length: 19 }, (_, i) => i === 0 || i === 1 ? 2 : [2, 16, 17, 18].includes(i) ? 3 : 0);
export function dynamicHeader(w: Writer, lens: number[], dists: number[], final: boolean, emit?: (w: Writer, combined: number[]) => void, codes = codeLengths): void {
  w.bits(final ? 1 : 0, 1); w.bits(2, 2); w.bits(lens.length - 257, 5); w.bits(dists.length - 1, 5); w.bits(14, 4); // HCLEN18
  for (let i = 0; i < 18; i++) w.bits(codes[order[i]], 3);
  if (emit) emit(w, [...lens, ...dists]); else for (const length of [...lens, ...dists]) w.symbol(length, codes);
}
