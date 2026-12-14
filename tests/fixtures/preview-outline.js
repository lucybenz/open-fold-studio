import * as THREE from 'three';
import { createPreviewOutline } from '../../src/preview-outline.js';

window.runPreviewRegression = () => {
  const size = 640;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.setClearColor(0x000000);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  const corners = [
    [-3.5,0,-2.5], [3.5,0,-2.5], [3.5,4,-2.5], [-3.5,4,-2.5],
    [-3.5,0,2.5], [3.5,0,2.5], [3.5,4,2.5], [-3.5,4,2.5],
  ].map(p => new THREE.Vector3(...p));
  const faces = [[0,1,2,3], [4,0,3,7], [1,5,6,2], [4,5,1,0], [5,4,7,6], [3,2,6,7]];
  const lines = [];
  const samples = [];
  for (const face of faces) {
    const points = face.map(i => corners[i]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,1,2,0,2,3].flatMap(i => points[i].toArray()),3));
    scene.add(new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({ color:0x000000, side:THREE.DoubleSide })));
    const line = createPreviewOutline(points);
    scene.add(line); lines.push(line);
    points.forEach((point,i) => {
      for (const t of [0.2,0.35,0.5,0.65,0.8]) samples.push(point.clone().lerp(points[(i+1)%4],t));
    });
  }
  const gl = renderer.getContext();
  const pixels = new Uint8Array(size*size*4);
  const composite = document.createElement('canvas');
  composite.width=size*2; composite.height=size;
  const context = composite.getContext('2d');
  const measurements = [];
  for (const fixed of [false,true]) {
    lines.forEach(line => {
      line.material.depthTest = !fixed;
      line.material.depthWrite = !fixed;
      line.renderOrder = fixed ? 10 : 0;
    });
    for (const pitch of [-45,0,45]) for (let yaw=0;yaw<360;yaw+=15) {
      const phi=THREE.MathUtils.degToRad(90-pitch);
      camera.position.copy(new THREE.Vector3().setFromSpherical(new THREE.Spherical(18,phi,THREE.MathUtils.degToRad(yaw))).add(new THREE.Vector3(0,2,0)));
      camera.lookAt(0,2,0);camera.updateMatrixWorld();
      renderer.render(scene,camera);
      gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let missing=0;
      for (const sample of samples) {
        const p=sample.clone().project(camera);
        const x=Math.floor((p.x+1)*size/2), y=Math.floor((p.y+1)*size/2);
        let visible=false;
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
          const px=x+dx,py=y+dy;if(px<0||px>=size||py<0||py>=size)continue;
          if(pixels[(py*size+px)*4]>60)visible=true;
        }
        if(!visible)missing++;
      }
      measurements.push({ fixed, yaw, pitch, missing, samples:samples.length });
      if(yaw===135&&pitch===45)context.drawImage(renderer.domElement,fixed?size:0,0);
    }
  }
  const result = {
    viewsPerVersion: measurements.length/2,
    samplesPerView: samples.length,
    baselineMissing: measurements.filter(x=>!x.fixed).reduce((sum,x)=>sum+x.missing,0),
    fixedMissing: measurements.filter(x=>x.fixed).reduce((sum,x)=>sum+x.missing,0),
    failures: measurements.filter(x=>x.fixed&&x.missing>0),
    comparison: composite.toDataURL('image/png'),
  };
  renderer.dispose();
  return result;
};
