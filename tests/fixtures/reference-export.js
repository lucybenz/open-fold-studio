import * as THREE from 'three';
import { createPreviewOutline } from '../../src/preview-outline.js';
import { createReferenceExport } from '../../src/reference-export.js';
window.testReferenceExport=async()=>{
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(42,16/9,0.1,100);
  camera.position.set(9,7,12);camera.lookAt(0,2,0);camera.updateMatrixWorld();
  const corners=[[-3.5,0,-2.5],[3.5,0,-2.5],[3.5,4,-2.5],[-3.5,4,-2.5],[-3.5,0,2.5],[3.5,0,2.5],[3.5,4,2.5],[-3.5,4,2.5]].map(p=>new THREE.Vector3(...p));
  for(const face of [[0,1,2,3],[4,0,3,7],[1,5,6,2],[4,5,1,0]])scene.add(createPreviewOutline(face.map(i=>corners[i])));
  const results=[];
  for(const background of ['white','black','transparent']){
    const result=await createReferenceExport({scene,camera,longEdge:3840,background,format:'png'});
    const bitmap=await createImageBitmap(result.blob);
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let ink=0,clear=0;
    for(let i=0;i<pixels.length;i+=4){if(pixels[i+3]===0)clear++;else if(background==='black'?pixels[i]>60:pixels[i]<150)ink++;}
    results.push({background,width:canvas.width,height:canvas.height,ink,clear,bytes:Array.from(new Uint8Array(await result.blob.arrayBuffer()))});
  }
  const svg=await createReferenceExport({scene,camera,longEdge:3840,background:'transparent',format:'svg'});
  return {images:results,svg:await svg.blob.text()};
};
