import {expect,it} from 'vitest';
import {inflateSync} from 'node:zlib';
import {allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,encodeRgbaPng,pngCrc32} from '../src';

/** Independent bit-at-a-time checksum and Node zlib decoder, not an encoder self-roundtrip. */
function decode(bytes:Uint8Array){
 expect([...bytes.subarray(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),parts:Uint8Array[]=[];let at=8,width=0,height=0;const names:string[]=[];
 while(at<bytes.length){const length=view.getUint32(at,false),name=String.fromCharCode(...bytes.subarray(at+4,at+8));let crc=0xffffffff;
  for(const byte of bytes.subarray(at+4,at+8+length)){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  expect((crc^0xffffffff)>>>0).toBe(view.getUint32(at+8+length,false));names.push(name);
  if(name==='IHDR'){width=view.getUint32(at+8,false);height=view.getUint32(at+12,false);expect([...bytes.subarray(at+16,at+21)]).toEqual([8,6,0,0,0]);}
  if(name==='IDAT')parts.push(bytes.slice(at+8,at+8+length));at+=12+length;
 }
 expect(at).toBe(bytes.length);expect(names).toEqual(['IHDR','IDAT','IEND']);const raw=inflateSync(Buffer.concat(parts)),rgba=new Uint8Array(width*height*4);
 expect(raw.length).toBe((width*4+1)*height);
 for(let y=0;y<height;y++){expect(raw[y*(width*4+1)]).toBe(0);rgba.set(raw.subarray(y*(width*4+1)+1,(y+1)*(width*4+1)),y*width*4);}
 return {width,height,rgba};
}
it('retains all256alpha values, asymmetric rows and hidden RGB exactly without Canvas',()=>{
 const width=128,height=2,rgba=Uint8Array.from({length:width*height*4},(_,i)=>i%4===3?Math.floor(i/4):(i*37+19)%256),before=rgba.slice();
 const encoded=encodeRgbaPng(width,height,rgba),read=decode(encoded);expect(read.width).toBe(width);expect(read.height).toBe(height);expect(read.rgba).toEqual(rgba);expect(read.rgba[0]).not.toBe(0);expect(read.rgba[3]).toBe(0);expect(rgba).toEqual(before);expect(encodeRgbaPng(width,height,rgba)).toEqual(encoded);
 encoded.fill(0);expect(rgba).toEqual(before);
});
it.each([[128,127],[129,127],[256,256]])('decodes exact data across stored-deflate block boundaries %ix%i',(width,height)=>{
 const rgba=Uint8Array.from({length:width*height*4},(_,i)=>(i*17+Math.floor(i/1024))%256);expect(decode(encodeRgbaPng(width,height,rgba)).rgba).toEqual(rgba);
});
it('encodes the entire actual original atlas with unchanged937keys/raw RGBA and addresses',()=>{
 const names=allAtlasTextureNames(),atlas=buildAtlas(names),before=atlas.data.slice(),uv=atlas.uv('crafting_table_top');expect(names).toHaveLength(937);
 expect(decode(encodeRgbaPng(atlas.width,atlas.height,atlas.data)).rgba).toEqual(new Uint8Array(before));expect(atlas.data).toEqual(before);expect(atlas.uv('crafting_table_top')).toEqual(uv);
});
it('rejects invalid dimensions, length, non-byte/sparse/accessor components before accepting output',()=>{
 for(const [w,h]of[[0,1],[1,0],[-1,1],[1.5,1],[Infinity,1],[4096,4096]])expect(()=>encodeRgbaPng(w,h,[0,0,0,0])).toThrow();
 for(const rgba of [[0,0,0],[-1,0,0,0],[256,0,0,0],[NaN,0,0,0],[.5,0,0,0],new Array<number>(4)])expect(()=>encodeRgbaPng(1,1,rgba)).toThrow();
 const rgba=[0,0,0,0],get=()=>{throw Error('Must not invoke input accessor');};Object.defineProperty(rgba,'1',{get});expect(()=>encodeRgbaPng(1,1,rgba)).toThrow(/owned byte/);
 expect(pngCrc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);expect(()=>pngCrc32(new Uint8Array(1),0,2)).toThrow();
});
