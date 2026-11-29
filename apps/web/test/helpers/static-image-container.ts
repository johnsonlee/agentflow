/** Coherent image-tail glTF fixture, not a claim that a mocked exporter emitted real app geometry. */
import {deflateSync} from 'node:zlib';
import type {OriginalAtlasSnapshot} from '@craft/textures';
export function frameImageContainer(json:object,binary:Uint8Array):ArrayBuffer {
 const text=new TextEncoder().encode(JSON.stringify(json)),jn=Math.ceil(text.length/4)*4,bn=Math.ceil(binary.length/4)*4,output=new ArrayBuffer(28+jn+bn),bytes=new Uint8Array(output),view=new DataView(output);
 view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,output.byteLength,true);view.setUint32(12,jn,true);view.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+jn);bytes.set(text,20);view.setUint32(20+jn,bn,true);view.setUint32(24+jn,0x004e4942,true);bytes.set(binary,28+jn);return output;
}
export function independentPng(width:number,height:number,rgba:Uint8Array):Uint8Array {
 const rows=Buffer.alloc((width*4+1)*height);for(let y=0;y<height;y++)rows.set(rgba.subarray(y*width*4,(y+1)*width*4),y*(width*4+1)+1);
 const chunk=(name:string,data:Uint8Array)=>{const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length,0);out.write(name,4,'ascii');out.set(data,8);let crc=0xffffffff;for(const byte of out.subarray(4,8+data.length)){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}out.writeUInt32BE((crc^0xffffffff)>>>0,8+data.length);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header.set([8,6,0,0,0],8);return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',new Uint8Array())]);
}
export function staticImageContainer(atlas:OriginalAtlasSnapshot,oldRGBA=Uint8Array.from(atlas.rgba),imageOffset=44){
 const png=independentPng(atlas.width,atlas.height,oldRGBA),oldViewLength=Math.ceil(png.length/4)*4,binary=new Uint8Array(imageOffset+oldViewLength),data=new DataView(binary.buffer);
 const positions=[0,0,0,1,0,0,0,1,0];positions.forEach((value,i)=>data.setFloat32(i*4,value,true));[0,1,2].forEach((value,i)=>data.setUint16(36+i*2,value,true));binary.set(png,imageOffset);
 const json={asset:{version:'2.0',generator:'Independent test fixture'},buffers:[{byteLength:binary.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6},{buffer:0,byteOffset:imageOffset,byteLength:oldViewLength}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},{bufferView:1,componentType:5123,count:3,type:'SCALAR'}],images:[{bufferView:2,mimeType:'image/png'}],samplers:[{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}],textures:[{sampler:0,source:0}],materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1},alphaMode:'MASK',alphaCutoff:.5,extensions:{KHR_materials_unlit:{}}}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],nodes:[{name:'Static blocks',mesh:0},{name:'App static region',children:[0],extras:{format:'agentflow-static-region-v1',bounds:{min:{x:0,y:80,z:0},size:{x:1,y:1,z:1}},dimension:'overworld',units:'one voxel is one meter (app choice)',excludes:'actors, contents, editable world, held lighting, fog'}}],scenes:[{nodes:[1]}],scene:0,extensionsUsed:['KHR_materials_unlit']};
 return{json,binary,imageOffset,png,bytes:frameImageContainer(json,binary)};
}
