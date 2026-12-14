import * as THREE from 'three';

// The edit grid lives only on the model material. Export uses the separate video shader.
export function panelMaterial(face, w, d, h, showGrid) {
  const floor = face === 'floor' || face === 'ceiling';
  const dims = new THREE.Vector2(['left', 'right'].includes(face) ? d : w, floor ? d : h);
  const colors = {
    front: 0x26496b,
    left: 0x1b3655,
    right: 0x205078,
    back: 0x2f475f,
    floor: 0x173047,
    ceiling: 0x374e66,
  };
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      tint: { value: new THREE.Color(colors[face]) },
      size: { value: dims },
      grid: { value: showGrid },
    },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv; uniform vec3 tint; uniform vec2 size; uniform bool grid;
      void main(){
        vec2 q=vUv*size;
        vec2 aa=max(fwidth(q),vec2(0.00001));
        vec2 edge=abs(fract(q-0.5)-0.5)/aa;
        float line=(1.-smoothstep(0.1,1.1,min(edge.x,edge.y)))*(1.-smoothstep(.04,.25,max(aa.x,aa.y)));
        vec3 base=tint*(1.24-0.45*vUv.y-.14*abs(vUv.x-.5));
        if(grid)base+=vec3(.07,.16,.24)*line*.48;
        gl_FragColor=vec4(base,1.);
        #include <colorspace_fragment>
      }`,
  });
}

export function drawDimensions(canvas, camera, state) {
  const width = canvas.clientWidth,
    height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const w = state.width / 2,
    d = state.depth / 2,
    h = state.wallHeight;
  const project = (x, y, z) => {
    const p = new THREE.Vector3(x, y, z).project(camera);
    return [((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2, p.z];
  };
  const center = project(0, h / 2, 0);
  const labels = [];
  const line = (a, b) => {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };
  function measure(a, b, length) {
    if ([a, b].some((p) => Math.abs(p[2]) > 1)) return;
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dist = Math.hypot(dx, dy);
    if (dist < 75) return;
    const sign = (a[0] - center[0]) * -dy + (a[1] - center[1]) * dx > 0 ? 1 : -1;
    const u = (-dy / dist) * sign,
      v = (dx / dist) * sign;
    const shift = (p, k) => [p[0] + u * k, p[1] + v * k];
    const mid = shift([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 24);
    const value = `${Number(length.toFixed(3))} m`;
    ctx.font = '500 12px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const box = ctx.measureText(value).width + 16;
    if (
      mid[0] < box / 2 ||
      mid[0] > width - box / 2 ||
      mid[1] < 56 ||
      mid[1] > height - 48 ||
      labels.some((p) => Math.abs(mid[0] - p[0]) < box && Math.abs(mid[1] - p[1]) < 23)
    )
      return;
    labels.push(mid);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#82bbd277';
    line(shift(a, 24), shift(b, 24));
    for (const p of [a, b]) {
      line(shift(p, 6), shift(p, 30));
      ctx.fillStyle = '#94dafe';
      ctx.beginPath();
      ctx.arc(...shift(p, 24), 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#152330';
    ctx.beginPath();
    ctx.roundRect(mid[0] - box / 2, mid[1] - 10, box, 20, 4);
    ctx.fill();
    ctx.fillStyle = '#ace0ff';
    ctx.fillText(value, mid[0], mid[1]);
  }
  // Choose a visible dimension edge on the outside of the projected volume.
  function outer(candidates, length) {
    let best,
      score = -Infinity;
    for (const [a, b, enabled] of candidates) {
      if (!enabled) continue;
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        dist = Math.hypot(dx, dy);
      const value = Math.abs((a[0] - center[0]) * dy - (a[1] - center[1]) * dx) / dist + dist * 0.08;
      if (dist >= 75 && value > score) {
        score = value;
        best = [a, b];
      }
    }
    if (best) measure(...best, length);
  }
  const widths = [],
    heights = [],
    depths = [];
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      const x = i * w,
        y = j < 0 ? 0 : h,
        z = i * d;
      const horizontal = j < 0 ? state.floor : state.ceiling;
      const side = i < 0 ? state.left : state.right;
      widths.push([project(-w, y, z), project(w, y, z), horizontal || (i < 0 ? state.front : state.back)]);
      heights.push([project(x, 0, j * d), project(x, h, j * d), side || (j < 0 ? state.front : state.back)]);
      depths.push([project(x, y, -d), project(x, y, d), side || horizontal]);
    }
  outer(widths, 2 * w);
  outer(heights, h);
  outer(depths, 2 * d);
}
