/** Prepared bitwriter, NOT independently validated until Root's stdlib check.
 *1428 empty stored blocks=7140bytes;1fixed empty(10bits)+final stored header/pad=2bytes.
 * zlib2 +7140 +2 +LEN/NLEN4 +1040zero scanline bytes +Adler4 =8192.
 * Two fixed empty blocks instead yield8193. No compressor/production decoder used. */
export function boundaryZlib(fixedEmptyBlocks: 1 | 2): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [0x78, 0x01]; let partial = 0, bits = 0;
  const bit = (value: number, count: number) => { for (let i = 0; i < count; i++) { partial |= (value >>> i & 1) << bits; if (++bits === 8) { bytes.push(partial); bits = 0; partial = 0; } } };
  const align = () => { if (bits) { bytes.push(partial); bits = 0; partial = 0; } };
  for (let i = 0; i < 1428; i++) { bit(0, 1); bit(0, 2); align(); bytes.push(0, 0, 255, 255); }
  for (let i = 0; i < fixedEmptyBlocks; i++) { bit(0, 1); bit(1, 2); bit(0, 7); } // fixed EOB256 canonical7zero bits.
  bit(1, 1); bit(0, 2); align(); bytes.push(0x10, 0x04, 0xef, 0xfb, ...new Array<number>(1040).fill(0), 0x04, 0x10, 0, 1);
  return Uint8Array.from(bytes);
}
