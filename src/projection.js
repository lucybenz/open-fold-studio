import * as THREE from 'three';

export const faceKeys = ['left', 'front', 'right', 'back', 'ceiling', 'floor'];
export const rectKeys = ['LeftRect', 'FrontRect', 'RightRect', 'BackRect', 'TopRect', 'BottomRect'];

export function calculateLayout(s) {
  const panels = faceKeys.filter((k) => s[k]);
  const widths = {
    left: s.depth,
    front: s.width,
    right: s.depth,
    back: s.width,
    ceiling: s.width,
    floor: s.width,
  };
  const walls = panels.filter((k) => !['ceiling', 'floor'].includes(k));
  const wallWidth = walls.reduce((n, k) => n + widths[k], 0);
  const extraHeight = (s.floor ? s.depth : 0) + (s.ceiling ? s.depth : 0);
  const width = Math.max(wallWidth, s.floor || s.ceiling ? s.width : 0, 0.1);
  const height = Math.max((walls.length ? s.wallHeight : 0) + extraHeight, 0.1);
  const rects = Object.fromEntries(faceKeys.map((k) => [k, [0, 0, 0, 0]]));
  let x = 0;
  for (const k of walls) {
    rects[k] = [x / width, 0, (x + widths[k]) / width, s.wallHeight / height];
    x += widths[k];
  }
  const anchor = walls.includes('front') ? rects.front[0] * width : (width - s.width) / 2;
  let y = walls.length ? s.wallHeight : 0;
  for (const k of ['floor', 'ceiling'])
    if (s[k]) {
      rects[k] = [anchor / width, y / height, (anchor + s.width) / width, (y + s.depth) / height];
      y += s.depth;
    }
  return { rects, aspect: width / height };
}

export function readRects(s) {
  if (s.outputAuto) return calculateLayout(s).rects;
  return Object.fromEntries(faceKeys.map((k, i) => [k, String(s[rectKeys[i]]).split(',').map(Number)]));
}

// A packed pair of 16-bit source coordinates uses all four color channels.
// 65535 signals an unmapped pixel. Preview and export share the same geometry.
const sampling = `
#ifdef COORDINATES
uniform vec2 sourceSize;
uniform vec2 outputSize;
uniform vec2 tileOrigin;
#define BLANK vec4(1.)
#else
#define BLANK vec4(0.,0.,0.,1.)
#endif
uniform sampler2D source;
uniform float hasVideo;
uniform vec3 eye;
uniform float mode;
uniform float fov;
uniform float rotation;
uniform vec2 offset;
uniform vec4 crop;
const float PI = 3.141592653589793;
vec4 projectVideo(vec3 p) {
  if(hasVideo<0.5) return BLANK;
  vec3 ray=normalize(p-eye);
  float longitude=atan(ray.x,-ray.z)+rotation;
  longitude=mod(longitude+PI,2.*PI)-PI;
  float latitude=asin(clamp(ray.y,-1.,1.));
  vec2 st;
  if(mode>1.5){
    float denom=max(-ray.z,0.0001);
    float lens=tan(min(fov,3.10)*0.5);
    st=vec2(0.5+ray.x/(denom*lens)*0.5,0.5+ray.y/(denom*lens)*0.5);
    if(ray.z>=0.)return BLANK;
  } else {
    st=vec2(0.5+longitude/fov,0.5+latitude/PI);
    if(mode>0.5)st.x=fract(st.x);
  }
  st+=offset;
  if(any(lessThan(st,vec2(0.)))||any(greaterThan(st,vec2(1.))))return BLANK;
  st=vec2(crop.x+(1.-crop.x-crop.z)*st.x,crop.w+(1.-crop.y-crop.w)*st.y);
  #ifdef COORDINATES
  vec2 px=clamp(floor(vec2(st.x,1.-st.y)*sourceSize),vec2(0.),sourceSize-1.);
  return vec4(floor(px.x/256.),mod(px.x,256.),floor(px.y/256.),mod(px.y,256.))/255.;
  #else
  return texture2D(source,st);
  #endif
}
`;

export class Projection {
  constructor(s, video) {
    this.state = s;
    this.video = video;
    this.texture = new THREE.VideoTexture(video);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.uniforms = {
      source: { value: this.texture },
      hasVideo: { value: 0 },
      eye: { value: new THREE.Vector3() },
      mode: { value: 0 },
      fov: { value: Math.PI },
      rotation: { value: 0 },
      offset: { value: new THREE.Vector2() },
      crop: { value: new THREE.Vector4() },
    };
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const uniforms = { ...this.uniforms, dimensions: { value: new THREE.Vector3() } };
    for (let i = 0; i < 6; i++) uniforms[`r${i}`] = { value: new THREE.Vector4() };
    this.outputUniforms = uniforms;
    this.material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 vUv; ${sampling}
      uniform vec3 dimensions; ${faceKeys.map((k, i) => `uniform vec4 r${i};`).join('\n')}
      bool inside(vec2 q,vec4 r){return r.z>r.x && r.w>r.y && q.x>=r.x&&q.x<=r.z&&q.y>=r.y&&q.y<=r.w;}
      void main(){
      #ifdef COORDINATES
      vec2 q=(gl_FragCoord.xy+tileOrigin)/outputSize;
      #else
      vec2 q=vec2(vUv.x,1.-vUv.y);
      #endif
      vec3 p=vec3(0.);vec2 t;float w=dimensions.x;float d=dimensions.y;float h=dimensions.z;
      ${faceKeys
        .map(
          (k, i) =>
            `${i ? 'else ' : ''}if(inside(q,r${i})){t=(q-r${i}.xy)/(r${i}.zw-r${i}.xy);p=${
              [
                'vec3(-w/2.,h*(1.-t.y),d/2.-d*t.x)',
                'vec3(-w/2.+w*t.x,h*(1.-t.y),-d/2.)',
                'vec3(w/2.,h*(1.-t.y),-d/2.+d*t.x)',
                'vec3(w/2.-w*t.x,h*(1.-t.y),d/2.)',
                'vec3(-w/2.+w*t.x,h,-d/2.+d*t.y)',
                'vec3(-w/2.+w*t.x,0.,-d/2.+d*t.y)',
              ][i]
            };}`,
        )
        .join('\n')}
      else{gl_FragColor=BLANK;return;}gl_FragColor=projectVideo(p);}`,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x000000);
    this.renderer.domElement.setAttribute('aria-label', '折幕展开输出');
    this.update();
  }
  update() {
    const s = this.state,
      u = this.uniforms;
    u.hasVideo.value = this.video.readyState >= 2 ? 1 : 0;
    u.eye.value.set(s.eyeX, s.eyeY, -s.eyeZ);
    u.mode.value = s.mediaType === '平面视频' ? 2 : s.mediaType === '全景360度' ? 1 : 0;
    u.fov.value = THREE.MathUtils.degToRad(s.mediaType === '全景360度' ? 360 : s.fov);
    u.rotation.value = THREE.MathUtils.degToRad(s.rotate);
    u.offset.value.set(s.mediaX / 360, -s.mediaY / 180);
    u.crop.value.set(s.cropLeft / 100, s.cropTop / 100, s.cropRight / 100, s.cropBottom / 100);
    this.outputUniforms.dimensions.value.set(s.width, s.depth, s.wallHeight);
    const rects = readRects(s);
    faceKeys.forEach((k, i) => this.outputUniforms[`r${i}`].value.fromArray(s[k] ? rects[k] : [0, 0, 0, 0]));
  }
  faceMaterial() {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: this.uniforms,
      vertexShader:
        'varying vec3 worldPoint; void main(){vec4 p=modelMatrix*vec4(position,1.);worldPoint=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `varying vec3 worldPoint; ${sampling} void main(){gl_FragColor=projectVideo(worldPoint);}`,
    });
  }
  async writeMapping(width, height, write, cancelled) {
    this.update();
    const material = new THREE.ShaderMaterial({
      defines: { COORDINATES: 1 },
      vertexShader: this.material.vertexShader,
      fragmentShader: this.material.fragmentShader,
      uniforms: {
        ...this.outputUniforms,
        hasVideo: { value: 1 },
        sourceSize: { value: new THREE.Vector2(this.video.videoWidth, this.video.videoHeight) },
        outputSize: { value: new THREE.Vector2(width, height) },
        tileOrigin: { value: new THREE.Vector2() },
      },
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(this.scene.children[0].geometry, material));
    const renderer = this.renderer;
    const rows = Math.min(height, Math.max(1, Math.floor(1048576 / width)));
    const target = new THREE.WebGLRenderTarget(width, rows, { depthBuffer: false });
    const previous = renderer.getRenderTarget();
    try {
      if (width > renderer.capabilities.maxTextureSize)
        throw new Error('此设备不支持所选宽度，请降低输出宽度。');
      for (let y = 0; y < height; y += rows) {
        if (cancelled()) return;
        const count = Math.min(rows, height - y),
          pixels = new Uint8Array(width * count * 4);
        material.uniforms.tileOrigin.value.y = y;
        renderer.setRenderTarget(target);
        renderer.render(scene, this.camera);
        renderer.readRenderTargetPixels(target, 0, 0, width, count, pixels);
        renderer.setRenderTarget(previous);
        if (renderer.getContext().isContextLost()) throw new Error('绘制设备不可用，请重新打开项目。');
        await write(pixels.buffer, (y + count) / height);
      }
    } finally {
      renderer.setRenderTarget(previous);
      target.dispose();
      material.dispose();
    }
  }
  render() {
    this.update();
    this.renderer.render(this.scene, this.camera);
  }
  resize(w, h) {
    this.renderer.setSize(w, h);
  }
}
