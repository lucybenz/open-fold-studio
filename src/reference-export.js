import { Matrix4, Vector4 } from 'three';

export function referenceSize(aspect, longEdge) {
  if (!Number.isFinite(aspect) || aspect <= 0 || !Number.isInteger(longEdge) || longEdge < 256 || longEdge > 8192) {
    throw new Error('参考图长边应为 256 至 8192 像素。');
  }
  return aspect >= 1
    ? { width: longEdge, height: Math.max(1, Math.round(longEdge / aspect)) }
    : { width: Math.max(1, Math.round(longEdge * aspect)), height: longEdge };
}

// Clip in homogeneous coordinates so guides behind the eye or beyond the
// frustum cannot create inverted or unbounded lines in the saved reference.
export function clipReferenceEdge(a, b) {
  const planes = p => [p.w + p.x, p.w - p.x, p.w + p.y, p.w - p.y, p.w + p.z, p.w - p.z];
  const from = planes(a), to = planes(b);
  let start = 0, end = 1;
  for (let i = 0; i < 6; i++) {
    if (from[i] < 0 && to[i] < 0) return null;
    if (from[i] < 0 || to[i] < 0) {
      const t = from[i] / (from[i] - to[i]);
      if (from[i] < 0) start = Math.max(start, t);
      else end = Math.min(end, t);
    }
  }
  if (start > end) return null;
  const first = a.clone().lerp(b, start), last = a.clone().lerp(b, end);
  if (first.w <= 0 || last.w <= 0) return null;
  return [first, last];
}

export function projectReferenceLines(scene, camera, width, height) {
  scene.updateMatrixWorld(true);
  const exportCamera = camera.clone();
  exportCamera.aspect = width / height;
  exportCamera.updateProjectionMatrix();
  exportCamera.updateMatrixWorld(true);
  const viewProjection = new Matrix4().multiplyMatrices(exportCamera.projectionMatrix, exportCamera.matrixWorldInverse);
  const segments = [], seen = new Set();
  scene.traverse(object => {
    if (!object.isLineLoop || !object.geometry?.attributes.position) return;
    for (let parent = object; parent; parent = parent.parent) if (!parent.visible) return;
    const matrix = new Matrix4().multiplyMatrices(viewProjection, object.matrixWorld);
    const position = object.geometry.attributes.position, index = object.geometry.index;
    const count = index ? index.count : position.count;
    const point = i => new Vector4(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(matrix);
    const pixel = p => [(p.x / p.w + 1) * width / 2, (1 - p.y / p.w) * height / 2];
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const clipped = clipReferenceEdge(point(index ? index.getX(i) : i), point(index ? index.getX(j) : j));
      if (!clipped) continue;
      const a = pixel(clipped[0]), b = pixel(clipped[1]);
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001) continue;
      const key = [a.map(n => n.toFixed(3)).join(','), b.map(n => n.toFixed(3)).join(',')].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key); segments.push([a, b]);
    }
  });
  return segments;
}

export async function createReferenceExport({ scene, camera, longEdge = 3840, background = 'white', format = 'png' }) {
  if (!['white', 'black', 'transparent'].includes(background) || !['png', 'svg'].includes(format)) throw new Error('无效的参考图格式。');
  const { width, height } = referenceSize(camera.aspect, longEdge);
  const segments = projectReferenceLines(scene, camera, width, height);
  if (!segments.length) throw new Error('当前角度没有可见轮廓线，请调整角度或开启幕面后重试。');
  const stroke = background === 'black' ? '#ffffff' : '#111111';
  const lineWidth = Math.max(1, longEdge / 1920);
  let blob;
  if (format === 'svg') {
    const backdrop = background === 'transparent' ? '' : `<rect width="${width}" height="${height}" fill="${background === 'black' ? '#000000' : '#ffffff'}"/>`;
    const paths = segments.map(([a, b]) => `M${a.map(n => n.toFixed(3)).join(' ')}L${b.map(n => n.toFixed(3)).join(' ')}`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>折幕透视参考图</title>${backdrop}<path d="${paths}" fill="none" stroke="${stroke}" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    blob = new Blob([svg], { type: 'image/svg+xml' });
  } else {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建参考图画布。');
    if (background !== 'transparent') { context.fillStyle = background === 'black' ? '#000000' : '#ffffff'; context.fillRect(0, 0, width, height); }
    context.strokeStyle = stroke; context.lineWidth = lineWidth; context.lineCap = 'round'; context.lineJoin = 'round';
    context.beginPath(); segments.forEach(([a, b]) => { context.moveTo(...a); context.lineTo(...b); }); context.stroke();
    blob = await new Promise((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('参考图生成失败。')), 'image/png'));
    canvas.width = canvas.height = 0;
  }
  return { blob, format, width, height, filename: `折幕透视参考图-${width}x${height}.${format}` };
}
