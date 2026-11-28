import {replaceStaticAtlasImage} from './exact-atlas-image';
import * as THREE from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {meshStaticRegion,type MeshData,type StaticRegionSnapshot} from '@craft/engine';
import {originalAtlasUV,requireOriginalAtlas,type OriginalAtlasSnapshot} from '@craft/textures';
export const MAX_MODEL_BYTES=16*1024*1024;
export interface StaticModelInput {readonly region:StaticRegionSnapshot;readonly atlas:OriginalAtlasSnapshot;readonly daylight:number}
/** Matches the app shader's static (shade/AO, sky, block) encoding, without held light/fog. */
export function bakeStaticColors(encoded:Float32Array,daylight:number):Float32Array {
 if(!Number.isFinite(daylight)||daylight<0||daylight>1||encoded.length%3)throw Error('Invalid model lighting.');
 const rgb=new Float32Array(encoded.length);
 for(let i=0;i<encoded.length;i+=3){const shade=encoded[i],sky=encoded[i+1],block=encoded[i+2];if(![shade,sky,block].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('Invalid model vertex lighting.');const level=Math.max(sky*daylight,block),dark=1-level,value=shade*(.05+.95*level/(dark*3+1));rgb[i]=rgb[i+1]=rgb[i+2]=value;}
 return rgb;
}
/** Bounded framing check; independent glTF schema/geometry/image validation remains required. */
export function validateStaticGlb(bytes:ArrayBuffer):void {
 if(bytes.byteLength<20||bytes.byteLength>MAX_MODEL_BYTES)throw Error('The model exceeds the 16 MiB app limit or is incomplete.');const view=new DataView(bytes);
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.byteLength)throw Error('The generated file is not a complete GLB 2 model.');
 let offset=12,index=0;
 while(offset<bytes.byteLength){if(offset+8>bytes.byteLength)throw Error('Incomplete model chunk.');const size=view.getUint32(offset,true),type=view.getUint32(offset+4,true);if(size%4||offset+8+size>bytes.byteLength||index===0&&type!==0x4e4f534a||index>1||index===1&&type!==0x004e4942)throw Error('Invalid model chunk.');
  if(index===0){const json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(bytes,offset+8,size)));if(json?.asset?.version!=='2.0')throw Error('Invalid model asset version.');}
  offset+=8+size;index++;
 }
 if(!index||offset!==bytes.byteLength)throw Error('Incomplete model.');
}
/** New group only: no live renderer/scene/world or owner data enters this adapter. */
export async function buildStaticRegionGlb(input:StaticModelInput,current:()=>boolean,signal:AbortSignal):Promise<Blob> {
 const check=()=>{if(signal.aborted||!current())throw Error('The model export was cancelled because the world or screen changed.');};check();requireOriginalAtlas(input.atlas);
 const data=meshStaticRegion(input.region,name=>originalAtlasUV(input.atlas,name));const group=new THREE.Group(),resources:Array<{dispose():void}>=[];let disposed=false;
 const dispose=()=>{if(disposed)return;disposed=true;for(const resource of resources)resource.dispose();group.clear();};signal.addEventListener('abort',dispose,{once:true});
 try{
  const texture=new THREE.DataTexture(Uint8Array.from(input.atlas.rgba),input.atlas.width,input.atlas.height,THREE.RGBAFormat);resources.push(texture);texture.colorSpace=THREE.SRGBColorSpace;texture.flipY=false;texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.needsUpdate=true;
  const append=(name:string,source:MeshData,transparent:boolean,alphaTest:number)=>{
   if(!source.indices.length)return;const geometry=new THREE.BufferGeometry();resources.push(geometry);geometry.setAttribute('position',new THREE.BufferAttribute(source.positions,3));geometry.setAttribute('normal',new THREE.BufferAttribute(source.normals,3));geometry.setAttribute('uv',new THREE.BufferAttribute(source.uvs,2));geometry.setAttribute('color',new THREE.BufferAttribute(bakeStaticColors(source.colors,input.daylight),3));geometry.setIndex(new THREE.BufferAttribute(source.indices,1));
   const material=new THREE.MeshBasicMaterial({map:texture,vertexColors:true,transparent,alphaTest,depthWrite:!transparent,side:transparent?THREE.DoubleSide:THREE.FrontSide});resources.push(material);const mesh=new THREE.Mesh(geometry,material);mesh.name=name;group.add(mesh);
  };
  append('Static blocks',data.solid,false,.5);append('Static translucent blocks',data.translucent,true,.01);append('Static water',data.liquid,true,0);
  group.name='App static region';group.userData={format:'agentflow-static-region-v1',bounds:input.region.bounds,dimension:input.region.dimension,units:'one voxel is one meter (app choice)',excludes:'actors, contents, editable world, held lighting, fog'};
  check();const bytes=await new GLTFExporter().parseAsync(group,{binary:true,onlyVisible:true});check();if(!(bytes instanceof ArrayBuffer))throw Error('The generated file is not a binary model.');const exact=replaceStaticAtlasImage(bytes,input.atlas,()=>!signal.aborted&&current());check();validateStaticGlb(exact);return new Blob([exact],{type:'model/gltf-binary'});
 }finally{signal.removeEventListener('abort',dispose);dispose();}
}
