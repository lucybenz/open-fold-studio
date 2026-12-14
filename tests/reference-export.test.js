import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { createPreviewOutline } from '../src/preview-outline.js';
import { referenceSize, clipReferenceEdge, projectReferenceLines, createReferenceExport } from '../src/reference-export.js';

test('Reference size keeps landscape and portrait proportions',()=>{
  assert.deepEqual(referenceSize(16/9,3840),{width:3840,height:2160});
  assert.deepEqual(referenceSize(9/16,3840),{width:2160,height:3840});
  for(const value of [0,255,8193,3840.5,NaN])assert.throws(()=>referenceSize(16/9,value));
});
test('Reference lines crossing the frustum are clipped; lines behind the eye are rejected',()=>{
  const clipped=clipReferenceEdge(new Vector4(-2,0,0,1),new Vector4(0,0,0,1));
  assert(clipped);assert.equal(clipped[0].x,-1);assert.equal(clipped[1].x,0);
  assert.equal(clipReferenceEdge(new Vector4(0,0,0,-1),new Vector4(0.5,0,0,-1)),null);
});
test('Reference projection preserves the camera and scene and deduplicates shared edges',async()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(60,16/9,0.1,100);
  camera.position.set(0,0,5);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const points=[[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0]].map(p=>new Vector3(...p));
  const line=createPreviewOutline(points);scene.add(line);scene.add(createPreviewOutline(points));
  const before={position:camera.position.toArray(),aspect:camera.aspect,color:line.material.color.getHex(),visible:line.visible};
  const segments=projectReferenceLines(scene,camera,1920,1080);assert.equal(segments.length,4);
  assert(segments.flat(2).every(Number.isFinite));
  const result=await createReferenceExport({scene,camera,format:'svg',background:'transparent',longEdge:3840});
  const svg=await result.blob.text();assert.match(svg,/width="3840" height="2160"/);assert.doesNotMatch(svg,/<rect/);assert.match(svg,/stroke="#111111"/);
  assert.deepEqual({position:camera.position.toArray(),aspect:camera.aspect,color:line.material.color.getHex(),visible:line.visible},before);
});
test('No reference is exported when all outlines are hidden',async()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(60,1,0.1,100);
  await assert.rejects(()=>createReferenceExport({scene,camera,format:'svg'}),/没有可见轮廓线/);
});
