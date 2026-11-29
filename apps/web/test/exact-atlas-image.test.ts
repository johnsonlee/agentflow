import {expect,it} from 'vitest';
import {inflateSync} from 'node:zlib';
import {allAtlasTextureNames} from '@craft/engine';
import {buildAtlas,snapshotOriginalAtlas} from '@craft/textures';
import {replaceStaticAtlasImage} from '../src/rendering/export/exact-atlas-image';
import {frameImageContainer,staticImageContainer} from './helpers/static-image-container';
const atlas=()=>snapshotOriginalAtlas(buildAtlas(allAtlasTextureNames()));
function chunks(bytes:ArrayBuffer){const view=new DataView(bytes),jn=view.getUint32(12,true),start=28+jn;return{json:JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,jn))),binary:new Uint8Array(bytes,start),view};}
function independentlyDecodeImage(binary:Uint8Array,offset:number,length:number,width:number,height:number){
 const png=binary.subarray(offset,offset+length),v=new DataView(png.buffer,png.byteOffset,png.length),idat:Uint8Array[]=[];let at=8;
 while(at<png.length){const n=v.getUint32(at,false),name=String.fromCharCode(...png.subarray(at+4,at+8));if(name==='IDAT')idat.push(png.subarray(at+8,at+8+n));at+=12+n;}
 expect(at).toBe(png.length);const raw=inflateSync(Buffer.concat(idat)),rgba=new Uint8Array(width*height*4);expect(raw.length).toBe((width*4+1)*height);
 for(let y=0;y<height;y++){expect(raw[y*(width*4+1)]).toBe(0);rgba.set(raw.subarray(y*(width*4+1)+1,(y+1)*(width*4+1)),y*width*4);}return rgba;
}
it('replaces only two JSON lengths and image tail; source RGBA/nonimage geometry/index/light/UV metadata stay exact',()=>{
 const a=atlas(),old=Uint8Array.from(a.rgba),partial=old.findIndex((value,i)=>i%4===3&&value>0&&value<255);expect(partial).toBeGreaterThan(0);old[partial-3]^=1;
 const f=staticImageContainer(a,old),before=f.bytes.slice(0),source=[...a.rgba],output=replaceStaticAtlasImage(f.bytes,a,()=>true),read=chunks(output),expected=structuredClone(f.json);
 expected.bufferViews[2].byteLength=read.json.bufferViews[2].byteLength;expected.buffers[0].byteLength=read.json.buffers[0].byteLength;
 expect(read.json).toEqual(expected);expect(read.binary.subarray(0,f.imageOffset)).toEqual(f.binary.subarray(0,f.imageOffset));expect(read.json.bufferViews[2].byteOffset).toBe(f.imageOffset);
 expect(independentlyDecodeImage(read.binary,f.imageOffset,read.json.bufferViews[2].byteLength,a.width,a.height)).toEqual(Uint8Array.from(a.rgba));expect(a.rgba).toEqual(source);expect(f.bytes).toEqual(before);
 expect(read.binary.subarray(read.json.buffers[0].byteLength).every(value=>value===0)).toBe(true);expect(output.byteLength).toBeLessThanOrEqual(16*1024*1024);
});
it('refuses foreign/unclassified image ownership, URI/extension/sparse/overlap references and malformed containers',()=>{
 const a=atlas(),f=staticImageContainer(a);
 const mutations:Array<(q:typeof f.json)=>void>=[
  q=>{q.images.push({bufferView:2,mimeType:'image/png'});},q=>{q.images[0].bufferView=1;},q=>{q.textures[0].source=1;},q=>{q.accessors[0].bufferView=2;},q=>{q.bufferViews[0].byteLength=f.imageOffset+1;},q=>{q.bufferViews[2].byteOffset++;},q=>{q.bufferViews[2].byteLength--;},q=>{q.buffers[0].byteLength--;},
  q=>{Object.assign(q.buffers[0],{uri:'outside.bin'});},q=>{Object.assign(q.images[0],{uri:'data:image/png;base64,unapproved'});},q=>{Object.assign(q.accessors[0],{sparse:{}});},q=>{Object.assign(q.nodes[0],{extensions:{UNKNOWN:{bufferView:2}}});},q=>{Object.assign(q.nodes[0],{extras:{bufferView:2}});},q=>{Object.assign(q.bufferViews[2],{target:34962});},q=>{Object.assign(q.bufferViews[0],{byteOffset:null});},q=>{Object.assign(q.images[0],{bufferView:true});},q=>{q.extensionsUsed.push('UNKNOWN');},
 ];
 for(const change of mutations){const q=structuredClone(f.json);change(q);expect(()=>replaceStaticAtlasImage(frameImageContainer(q,f.binary),a,()=>true)).toThrow();}
 const corrupted=f.binary.slice();corrupted[f.imageOffset+20]^=1;expect(()=>replaceStaticAtlasImage(frameImageContainer(f.json,corrupted),a,()=>true)).toThrow(/checksum/);
 for(const offset of[0,4,8,12,16]){const bytes=f.bytes.slice(0);new DataView(bytes).setUint32(offset,1,true);expect(()=>replaceStaticAtlasImage(bytes,a,()=>true)).toThrow();}
 expect(()=>replaceStaticAtlasImage(f.bytes.slice(0,-1),a,()=>true)).toThrow();
});
it('refuses oversized replacement and stale source before/after encoding without altering its input',()=>{
 const a=atlas(),f=staticImageContainer(a),before=f.bytes.slice(0);expect(()=>replaceStaticAtlasImage(f.bytes,a,()=>false)).toThrow(/cancelled/);
 let reads=0;expect(()=>replaceStaticAtlasImage(f.bytes,a,()=>++reads<3)).toThrow(/source changed/);expect(f.bytes).toEqual(before);
 const large=staticImageContainer(a,Uint8Array.from(a.rgba),15*1024*1024);expect(large.bytes.byteLength).toBeLessThanOrEqual(16*1024*1024);expect(()=>replaceStaticAtlasImage(large.bytes,a,()=>true)).toThrow(/16 MiB/);
});
it('rejects duplicate JSON keys/nonfinite values instead of losing semantics during reserialization',()=>{
 const a=atlas(),f=staticImageContainer(a),text=JSON.stringify(f.json);for(const altered of [text.replace('"version":"2.0"','"version":"2.0","version":"2.0"'),text.replace('"byteLength":36','"byteLength":1e999')]){
  const encoded=new TextEncoder().encode(altered),jn=Math.ceil(encoded.length/4)*4,bytes=new ArrayBuffer(28+jn+f.binary.length),v=new DataView(bytes),out=new Uint8Array(bytes);v.setUint32(0,0x46546c67,true);v.setUint32(4,2,true);v.setUint32(8,bytes.byteLength,true);v.setUint32(12,jn,true);v.setUint32(16,0x4e4f534a,true);out.fill(32,20,20+jn);out.set(encoded,20);v.setUint32(20+jn,f.binary.length,true);v.setUint32(24+jn,0x004e4942,true);out.set(f.binary,28+jn);expect(()=>replaceStaticAtlasImage(bytes,a,()=>true)).toThrow();
 }
});
