/** Original byte-preserving PNG encoding. No Canvas, colour conversion or native artwork. */
const MAX_PIXELS = 4_194_304;
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc >>> 0;
});

/** PNG chunk checksum; used to check the exporter's existing image container before replacement. */
export function pngCrc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > bytes.length) throw Error('Invalid PNG checksum range.');
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

/** Filter-zero RGBA8 PNG with deterministic zlib stored blocks. Every source component is retained. */
export function encodeRgbaPng(width: number, height: number, rgba: readonly number[] | Uint8Array | Uint8ClampedArray): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096 || width * height > MAX_PIXELS || rgba.length !== width * height * 4) throw Error('Invalid original RGBA dimensions.');
  const stride = width * 4, raster = new Uint8Array((stride + 1) * height);
  let source = 0;
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1); // PNG filter byte is zero.
    for (let x = 0; x < stride; x++) {
      const descriptor = Object.getOwnPropertyDescriptor(rgba, String(source++));
      if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number' || !Number.isInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > 255) throw Error('Original RGBA must contain only owned byte values.');
      raster[row + 1 + x] = descriptor.value;
    }
  }
  const blocks = Math.ceil(raster.length / 65535), zlib = new Uint8Array(2 + blocks * 5 + raster.length + 4);
  zlib.set([0x78, 0x01]); // Deflate, 32KiB window, no compression/dictionary.
  let at = 2, input = 0;
  while (input < raster.length) {
    const length = Math.min(65535, raster.length - input), inverse = length ^ 0xffff;
    zlib.set([input + length === raster.length ? 1 : 0, length & 255, length >>> 8, inverse & 255, inverse >>> 8], at);
    at += 5; zlib.set(raster.subarray(input, input + length), at); at += length; input += length;
  }
  let a = 1, b = 0;
  for (const byte of raster) { a = (a + byte) % 65521; b = (b + a) % 65521; }
  new DataView(zlib.buffer).setUint32(at, ((b << 16) | a) >>> 0, false);
  const ihdr = new Uint8Array(13), header = new DataView(ihdr.buffer);
  header.setUint32(0, width, false); header.setUint32(4, height, false); ihdr.set([8, 6, 0, 0, 0], 8);
  const output = new Uint8Array(8 + 12 + ihdr.length + 12 + zlib.length + 12);
  output.set([137, 80, 78, 71, 13, 10, 26, 10]); at = 8;
  const view = new DataView(output.buffer);
  const chunk = (name: string, data: Uint8Array) => {
    view.setUint32(at, data.length, false);
    for (let i = 0; i < 4; i++) output[at + 4 + i] = name.charCodeAt(i);
    output.set(data, at + 8); view.setUint32(at + 8 + data.length, pngCrc32(output, at + 4, at + 8 + data.length), false); at += 12 + data.length;
  };
  chunk('IHDR', ihdr); chunk('IDAT', zlib); chunk('IEND', new Uint8Array());
  return output;
}
