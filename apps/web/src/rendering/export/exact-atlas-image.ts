import {encodeRgbaPng, pngCrc32, requireOriginalAtlas, type OriginalAtlasSnapshot} from '@craft/textures';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };
const LIMIT = 16 * 1024 * 1024;
function need(value: unknown, message: string): asserts value { if (!value) throw Error(message); }
const object = (value: Json | undefined): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value: Json | undefined): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
function keys(value: JsonObject, allowed: readonly string[]): void { need(Object.keys(value).every(key => allowed.includes(key)), 'Unsupported model image reference.'); }

/** Duplicate-key/nonfinite/depth guarded JSON, rather than accepting a lossy parse/rewrite. */
function readJson(text: string): Json {
  let at = 0, nodes = 0;
  const space = () => { while (at < text.length && /[\t\n\r ]/.test(text[at])) at++; };
  const string = (): string => {
    need(text[at] === '"', 'Invalid model JSON string.'); const start = at++;
    while (at < text.length) {
      const character = text[at++];
      if (character === '"') { const value: unknown = JSON.parse(text.slice(start, at)); need(typeof value === 'string', 'Invalid model string.'); return value; }
      if (character === '\\') at++;
    }
    throw Error('Incomplete model JSON string.');
  };
  const literals: ReadonlyArray<readonly [string, boolean | null]> = [['true', true], ['false', false], ['null', null]];
  const value = (depth: number): Json => {
    need(depth <= 64 && ++nodes <= 200000, 'Model JSON exceeds its bounded shape.'); space();
    if (text[at] === '"') return string();
    if (text[at] === '{') {
      at++; space(); const result: JsonObject = {}, seen = new Set<string>();
      if (text[at] === '}') { at++; return result; }
      while (at < text.length) {
        space(); const key = string(); need(!seen.has(key), 'Duplicate model JSON key.'); seen.add(key); space(); need(text[at++] === ':', 'Invalid model JSON object.');
        Object.defineProperty(result, key, {value: value(depth + 1), enumerable: true, writable: true, configurable: true}); space();
        const next = text[at++]; if (next === '}') return result; need(next === ',', 'Invalid model JSON object.');
      }
    } else if (text[at] === '[') {
      at++; space(); const result: Json[] = []; if (text[at] === ']') { at++; return result; }
      while (at < text.length) { result.push(value(depth + 1)); space(); const next = text[at++]; if (next === ']') return result; need(next === ',', 'Invalid model JSON array.'); }
    } else {
      for (const [word, result] of literals) if (text.startsWith(word, at)) { at += word.length; return result; }
      const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(at));
      if (match) { at += match[0].length; const number = Number(match[0]); need(Number.isFinite(number), 'Nonfinite model JSON.'); return number; }
    }
    throw Error('Invalid or incomplete model JSON.');
  };
  const result = value(0); space(); need(at === text.length, 'Trailing model JSON data.'); return result;
}

/** Check the old PNG container only; its Canvas-produced colour bytes are never the new source. */
function checkOldImage(bytes: Uint8Array, width: number, height: number): void {
  need(bytes.length >= 45 && [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b), 'Unexpected original embedded PNG.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let at = 8, first = true, idat = false, endedIdat = false;
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at, false); need(length <= LIMIT && at + 12 + length <= bytes.length, 'Invalid original PNG chunk.');
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    need(pngCrc32(bytes, at + 4, at + 8 + length) === view.getUint32(at + 8 + length, false), 'Original PNG checksum failed.');
    if (first) {
      need(name === 'IHDR' && length === 13 && view.getUint32(at + 8, false) === width && view.getUint32(at + 12, false) === height && bytes[at + 16] === 8 && bytes[at + 17] === 6 && bytes[at + 18] === 0 && bytes[at + 19] === 0 && bytes[at + 20] === 0, 'Original atlas PNG layout changed.'); first = false;
    } else if (name === 'IDAT') { need(!endedIdat, 'Nonconsecutive PNG image data.'); idat = true; }
    else if (name === 'IEND') {
      const end = at + 12; need(length === 0 && idat && bytes.length - end <= 3 && (bytes.length === end || bytes.length % 4 === 0 && bytes.length - end === (-end & 3)) && bytes.subarray(end).every(b => b === 0), 'Invalid original PNG end.'); return;
    } else { need(name !== 'IHDR' && (bytes[at + 4] & 32) !== 0 && !['tRNS', 'acTL', 'fcTL', 'fdAT'].includes(name), 'Unsupported original PNG chunk.'); if (idat) endedIdat = true; }
    at += 12 + length;
  }
  throw Error('Incomplete original embedded PNG.');
}

/**
 * Replace only the exclusive terminal image of the current static exporter layout.
 * The source atlas, all other JSON values and every non-image BIN byte remain exact.
 */
export function replaceStaticAtlasImage(input: ArrayBuffer, atlas: OriginalAtlasSnapshot, current: () => boolean): ArrayBuffer {
  need(current(), 'The model export was cancelled because the source changed.'); requireOriginalAtlas(atlas);
  need(input.byteLength >= 28 && input.byteLength <= LIMIT, 'Invalid bounded model container.');
  const source = new Uint8Array(input), header = new DataView(input);
  need(header.getUint32(0, true) === 0x46546c67 && header.getUint32(4, true) === 2 && header.getUint32(8, true) === input.byteLength, 'Invalid model header.');
  const jsonLength = header.getUint32(12, true), binHeader = 20 + jsonLength;
  need(jsonLength % 4 === 0 && jsonLength <= 4 * 1024 * 1024 && binHeader + 8 <= input.byteLength && header.getUint32(16, true) === 0x4e4f534a, 'Invalid model JSON chunk.');
  const binLength = header.getUint32(binHeader, true), binStart = binHeader + 8;
  need(header.getUint32(binHeader + 4, true) === 0x004e4942 && binLength % 4 === 0 && binStart + binLength === input.byteLength, 'Expected exactly one model BIN chunk.');
  const json = readJson(new TextDecoder('utf-8', {fatal: true}).decode(source.subarray(20, binHeader))); need(object(json), 'Invalid model JSON root.');
  keys(json, ['asset', 'buffers', 'bufferViews', 'accessors', 'images', 'textures', 'samplers', 'materials', 'meshes', 'nodes', 'scenes', 'scene', 'extensionsUsed', 'extensionsRequired']);
  need(object(json.asset) && json.asset.version === '2.0', 'Invalid static model asset.');
  for (const field of ['extensionsUsed', 'extensionsRequired']) if (Object.hasOwn(json, field)) need(Array.isArray(json[field]) && json[field].every(name => name === 'KHR_materials_unlit'), 'Unsupported model extension.');
  const buffers = json.buffers, views = json.bufferViews, accessors = json.accessors, images = json.images, textures = json.textures;
  need(Array.isArray(buffers) && buffers.length === 1 && object(buffers[0]), 'Expected one self-contained buffer.'); const buffer = buffers[0]; keys(buffer, ['byteLength', 'name']);
  need(integer(buffer.byteLength) && buffer.byteLength <= binLength && binLength - buffer.byteLength <= 3 && source.subarray(binStart + buffer.byteLength).every(b => b === 0), 'Invalid declared model buffer.');
  const oldBufferLength = buffer.byteLength;
  need(Array.isArray(views) && views.length >= 1 && views.length <= 256 && Array.isArray(images) && images.length === 1 && object(images[0]), 'Expected one bounded original atlas image.');
  const image = images[0]; keys(image, ['bufferView', 'mimeType', 'name']); need(image.mimeType === 'image/png' && integer(image.bufferView) && image.bufferView === views.length - 1, 'Original atlas must be the last image view.');
  const imageIndex = image.bufferView, imageView = views[imageIndex]; need(object(imageView), 'Invalid original atlas view.'); keys(imageView, ['buffer', 'byteOffset', 'byteLength']);
  const offset = Object.hasOwn(imageView, 'byteOffset') ? imageView.byteOffset : 0; need(imageView.buffer === 0 && integer(offset) && offset % 4 === 0 && integer(imageView.byteLength) && imageView.byteLength > 0 && offset + imageView.byteLength === oldBufferLength, 'Atlas must occupy the exclusive terminal buffer tail.');
  views.forEach((entry, index) => {
    need(object(entry), 'Invalid model buffer view.'); keys(entry, ['buffer', 'byteOffset', 'byteLength', 'byteStride', 'target', 'name']);
    const start = Object.hasOwn(entry, 'byteOffset') ? entry.byteOffset : 0; need(entry.buffer === 0 && integer(start) && start % 4 === 0 && integer(entry.byteLength) && entry.byteLength > 0 && start + entry.byteLength <= oldBufferLength, 'Model view out of bounds.');
    if (index !== imageIndex) need(start + entry.byteLength <= offset, 'Another view overlaps the image tail.');
  });
  need(Array.isArray(accessors) && accessors.length <= 256, 'Expected bounded model accessors.');
  for (const accessor of accessors) {
    need(object(accessor), 'Invalid model accessor.'); keys(accessor, ['bufferView', 'byteOffset', 'componentType', 'count', 'type', 'min', 'max', 'normalized', 'name']);
    need(integer(accessor.bufferView) && accessor.bufferView < views.length && accessor.bufferView !== imageIndex, 'An accessor references the atlas image.');
  }
  need(Array.isArray(textures) && textures.length >= 1 && textures.length <= 3, 'Expected original atlas textures.');
  for (const texture of textures) { need(object(texture), 'Invalid model texture.'); keys(texture, ['sampler', 'source', 'name']); need(texture.source === 0, 'Unexpected model image source.'); }
  // Refuse unclassified references rather than silently moving hidden extension payloads.
  const inspect = (value: Json, path: string): void => {
    if (Array.isArray(value)) { value.forEach((item, i) => inspect(item, path + '/' + i)); return; }
    if (!object(value)) return;
    for (const [key, item] of Object.entries(value)) {
      need(key !== 'uri' && key !== 'sparse', 'External or sparse image references are unsupported.');
      if (key === 'bufferView') need(/^\/(accessors|images)\/\d+$/.test(path), 'Unclassified model buffer reference.');
      if (key === 'extensions') { need(/^\/materials\/\d+$/.test(path) && object(item), 'Unclassified model extension.'); keys(item, ['KHR_materials_unlit']); need(object(item.KHR_materials_unlit) && Object.keys(item.KHR_materials_unlit).length === 0, 'Unsupported material extension.'); }
      inspect(item, path + '/' + key);
    }
  };
  inspect(json, ''); checkOldImage(source.subarray(binStart + offset, binStart + oldBufferLength), atlas.width, atlas.height);
  need(current(), 'The model export was cancelled because the source changed.');
  const png = encodeRgbaPng(atlas.width, atlas.height, atlas.rgba), declared = offset + png.length;
  imageView.byteLength = png.length; buffer.byteLength = declared;
  const encoded = new TextEncoder().encode(JSON.stringify(json)), paddedJson = Math.ceil(encoded.length / 4) * 4, paddedBin = Math.ceil(declared / 4) * 4, length = 28 + paddedJson + paddedBin;
  need(length <= LIMIT && current(), 'The model exceeds 16 MiB or its source changed.');
  const output = new ArrayBuffer(length), bytes = new Uint8Array(output), view = new DataView(output);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, length, true); view.setUint32(12, paddedJson, true); view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, 20 + paddedJson); bytes.set(encoded, 20); view.setUint32(20 + paddedJson, paddedBin, true); view.setUint32(24 + paddedJson, 0x004e4942, true);
  bytes.set(source.subarray(binStart, binStart + offset), 28 + paddedJson); bytes.set(png, 28 + paddedJson + offset);
  need(current(), 'The model export was cancelled because the source changed.'); return output;
}
