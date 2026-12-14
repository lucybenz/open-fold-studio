import * as THREE from 'three';
import { Projection, calculateLayout, faceKeys, rectKeys, readRects } from './projection.js';
import { validateProject } from './project.js';
import { createPreviewOutline } from './preview-outline.js';
import { createReferenceExport, referenceSize } from './reference-export.js';
import './style.css';
import './workflow.css';
import { shell, tabLabels, properties, layoutPreview } from './workbench.js';
import { panelMaterial, drawDimensions } from './model-view.js';

const initial = {
  type: '自由Cave',
  front: true,
  left: true,
  right: true,
  back: false,
  ceiling: false,
  floor: true,
  width: 7,
  depth: 5,
  wallHeight: 4,
  eyeX: 0,
  eyeY: 1.7,
  eyeZ: -2.5,
  yaw: 9,
  pitch: 17,
  mediaPath: '',
  mediaType: '全景180度',
  fov: 180,
  mediaX: 0,
  mediaY: 0,
  cropTop: 0,
  cropBottom: 0,
  cropLeft: 0,
  cropRight: 0,
  rotate: 0,
  outputAuto: true,
  outputWidth: 7680,
  outputHeight: 4066,
  aspectLock: true,
};
const state = {
  ...initial,
  tab: 'model',
  playing: false,
  mediaUrl: '',
  mediaName: '',
  duration: 0,
  currentTime: 0,
};
state.decoder = '自动';
let exportJob = null;
let liveHeading = 0,
  livePitch = 0;
const layout = calculateLayout(state);
faceKeys.forEach((key, i) => (state[rectKeys[i]] = layout.rects[key].map((n) => +n.toFixed(6)).join(', ')));
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const root = document.querySelector('#app');

root.innerHTML = shell;
const propHost = document.querySelector('#properties');
const contentArea = document.querySelector('.viewport-wrap');
const guides = document.querySelector('#annotations');
const gridButton = document.querySelector('#grid-guide');
const sizeButton = document.querySelector('#size-guide');
let category = 0,
  alphabetical = false,
  showGrid = true,
  showSize = true;
function updateInfo() {
  document.querySelector('#media-info').textContent = state.mediaName || '未载入视频';
  document.querySelector('#output-info').textContent =
    `输出  ${state.outputWidth} × ${state.outputHeight} px`;
  document.querySelector('#empty-model').hidden = state.tab !== 'model' || faceKeys.some((k) => state[k]);
}
function showCategory(index) {
  category = index;
  document
    .querySelectorAll('[data-category]')
    .forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.category === category)));
  propHost.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = +p.dataset.panel !== category));
  propHost.scrollTop = 0;
}
function renderProperties() {
  const scroll = propHost.scrollTop;
  const closed = [...propHost.querySelectorAll('details')].map((g) => !g.open);
  propHost.innerHTML = properties(state, faceKeys, rectKeys, escapeHtml);
  propHost.querySelectorAll('details').forEach((g, i) => {
    g.open = !closed[i];
    if (alphabetical) {
      const rows = [...g.querySelectorAll('.prop-row')];
      rows.sort((a, b) => a.textContent.localeCompare(b.textContent, 'zh'));
      const body = g.querySelector('.group-body');
      body.querySelectorAll('.trio,.angles,.faces').forEach((el) => el.remove());
      body.append(...rows);
    }
  });
  showCategory(category);
  propHost.scrollTop = scroll;
  updateInfo();
}
document
  .querySelectorAll('[data-category]')
  .forEach((b) => (b.onclick = () => showCategory(+b.dataset.category)));
document.querySelector('[data-property-order]').onclick = (event) => {
  alphabetical = !alphabetical;
  const button = event.currentTarget;
  button.setAttribute('aria-pressed', String(alphabetical));
  button.title = alphabetical ? '恢复分组排列' : '按名称排列';
  button.setAttribute('aria-label', button.title);
  renderProperties();
};
document.querySelector('[data-collapse-all]').onclick = (event) => {
  const groups = [...propHost.querySelectorAll('[data-panel]:not([hidden]) details')],
    open = groups.some((g) => g.open);
  groups.forEach((g) => (g.open = !open));
  event.currentTarget.title = open ? '展开全部' : '折叠全部';
  event.currentTarget.setAttribute('aria-label', event.currentTarget.title);
};
renderProperties();
const sourceVideo = document.querySelector('#source-video');
sourceVideo.crossOrigin = 'anonymous';
const projection = new Projection(state, sourceVideo);
const outputView = document.createElement('div');
outputView.id = 'output-view';
outputView.hidden = true;
outputView.append(projection.renderer.domElement);
document.querySelector('.viewport-wrap').append(outputView);
const layoutGuide = document.createElement('div');
layoutGuide.id = 'layout-preview';
outputView.append(layoutGuide);
const liveCamera = new THREE.PerspectiveCamera(90, 1, 0.05, 10000);
const liveOverview = document.createElement('div');
liveOverview.id = 'live-overview';
liveOverview.hidden = true;
document.querySelector('.viewport-wrap').append(liveOverview);
const liveRenderer = new THREE.WebGLRenderer({ antialias: true });
liveOverview.append(liveRenderer.domElement);
for (const [i, label] of ['模型预览', '输入视频', '现场预览', '输出视频'].entries()) {
  const element = document.createElement('span');
  element.className = `overview-label overview-label-${i}`;
  element.textContent = label;
  document.querySelector('.viewport-wrap').append(element);
}
function notify(message) {
  document.querySelector('#status-message').textContent = message;
}
const dialogs = document.createElement('div');
dialogs.innerHTML = `<dialog id="export-dialog"><form id="export-form"><header>导出折幕视频<button type="button" data-dialog-close aria-label="关闭">×</button></header><div class="dialog-body"><p id="export-source"></p><label>输出格式 <select name="format"><option value="mp4" selected>MP4 视频（默认）</option><option value="webm">WebM 视频</option></select></label><label>输出宽度 <input name="width" aria-label="导出宽度" type="number" min="64" max="16384" step="2" required></label><label>输出高度 <input name="height" aria-label="导出高度" type="number" min="64" max="16384" step="2" required></label><label>帧率 <select name="fps"><option>25</option><option selected>30</option><option>60</option></select></label><label>开始时间（秒） <input name="start" type="number" min="0" step="0.01" required></label><label>结束时间（秒） <input name="end" type="number" min="0" step="0.01" required></label><label>编码质量 <select name="quality"><option value="8">标准（8 Mbps）</option><option value="20" selected>高（20 Mbps）</option><option value="40">最高（40 Mbps）</option></select></label><p class="dialog-note">导出展开画面和源视频音轨。导出期间请保持应用打开。</p><p id="export-error" role="alert"></p></div><footer><button type="button" data-dialog-close>取消</button><button type="submit">开始导出</button></footer></form></dialog><dialog id="export-progress"><header>正在导出折幕视频</header><div class="dialog-body"><progress max="100" value="0"></progress><p id="export-progress-text" role="status">准备中…</p><button id="cancel-export">取消导出</button></div></dialog><dialog id="about-dialog"><header>关于开源折幕终结者<button data-dialog-close aria-label="关闭">×</button></header><div class="dialog-body"><strong>开源折幕终结者 0.1</strong><p>配置幕面和观察视点，预览投影效果，导出展开视频与透视参考图。</p><p>Ctrl + O　打开项目<br>Ctrl + S　保存项目<br>空格　播放或暂停</p></div><footer><button data-dialog-close>确定</button></footer></dialog>`;
root.append(dialogs);
const referenceDialog = document.createElement('dialog');
referenceDialog.id = 'reference-dialog';
referenceDialog.innerHTML = `<form id="reference-form"><header>导出透视图<button type="button" data-dialog-close aria-label="关闭">×</button></header><div class="dialog-body"><label>透视角度<select name="view"><option value="model">当前模型角度</option><option value="live">当前现场视点</option></select></label><label>文件格式<select name="format"><option value="png">PNG 图片</option><option value="svg">SVG 矢量线稿</option></select></label><label>背景<select name="background"><option value="white">白底黑线</option><option value="black">黑底白线</option><option value="transparent">透明底黑线</option></select></label><label>图片长边（像素）<input name="longEdge" type="number" value="3840" min="256" max="8192" step="1" required></label><p id="reference-size" class="dialog-note"></p><p class="dialog-note">保留当前透视角度和画面比例，仅输出幕面轮廓线，便于叠加到制作画面中。无需载入视频。</p><p id="reference-error" role="alert"></p></div><footer><button type="button" data-dialog-close>取消</button><button type="submit">保存参考图</button></footer></form>`;
root.append(referenceDialog);
document
  .querySelectorAll('[data-dialog-close]')
  .forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
const evenSize = (n) => Math.min(16384, Math.max(64, Math.round(n / 2) * 2));
// Update values in place: replacing the form during blur loses the next click or Tab.
function refreshLayoutFields() {
  for (const key of [...rectKeys, 'outputHeight', 'outputWidth']) {
    propHost.querySelector(`#prop-${key}`).value = state[key];
  }
  propHost.querySelector('#prop-outputAuto').checked = state.outputAuto;
  propHost.querySelector('[data-panel="0"] summary small').textContent =
    `${faceKeys.filter((k) => state[k]).length} / 6`;
  updateInfo();
}
function recalculateOutput() {
  const layout = calculateLayout(state);
  faceKeys.forEach(
    (key, i) => (state[rectKeys[i]] = layout.rects[key].map((n) => Number(n.toFixed(7))).join(', ')),
  );
  if (state.aspectLock && faceKeys.some((k) => state[k]))
    state.outputHeight = evenSize(state.outputWidth / layout.aspect);
  refreshLayoutFields();
  projection.update();
  resizeRenderer();
  notify('输出区域已重新计算');
}

const scene = new THREE.Scene();
scene.background = null;
const camera = new THREE.PerspectiveCamera(42, 1, 0.001, 100000);
camera.position.set(10, 7, 11);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));

renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute('aria-label', '折幕三维模型预览');
document.querySelector('#three-view').append(renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff, 1.7));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
keyLight.position.set(5, 9, 8);
scene.add(keyLight);
const room = new THREE.Group();
scene.add(room);
let drag = null;

function rebuildRoom() {
  while (room.children.length) {
    const obj = room.children[0];
    room.remove(obj);
    obj.geometry?.dispose();
    if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
    else obj.material?.dispose();
  }
  const w = Number(state.width),
    d = Number(state.depth),
    h = Number(state.wallHeight);
  const addPanel = (name, points, active) => {
    if (!active) return;
    const faceGeometry = new THREE.BufferGeometry();
    faceGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          ...points[0].toArray(),
          ...points[1].toArray(),
          ...points[2].toArray(),
          ...points[0].toArray(),
          ...points[2].toArray(),
          ...points[3].toArray(),
        ],
        3,
      ),
    );
    faceGeometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2),
    );
    faceGeometry.computeVertexNormals();
    const faceMaterial =
      state.tab === 'model' ? panelMaterial(name, w, d, h, showGrid) : projection.faceMaterial();
    room.add(new THREE.Mesh(faceGeometry, faceMaterial));
    const outline = createPreviewOutline(points);
    if (state.tab === 'model') outline.material.color.set(0xb9e9ff);
    room.add(outline);
  };
  // A three-sided projection cave viewed from the open audience side.
  addPanel(
    'floor',
    [
      new THREE.Vector3(-w / 2, 0, -d / 2),
      new THREE.Vector3(w / 2, 0, -d / 2),
      new THREE.Vector3(w / 2, 0, d / 2),
      new THREE.Vector3(-w / 2, 0, d / 2),
    ],
    state.floor,
  );
  addPanel(
    'front',
    [
      new THREE.Vector3(-w / 2, 0, -d / 2),
      new THREE.Vector3(w / 2, 0, -d / 2),
      new THREE.Vector3(w / 2, h, -d / 2),
      new THREE.Vector3(-w / 2, h, -d / 2),
    ],
    state.front,
  );
  addPanel(
    'left',
    [
      new THREE.Vector3(-w / 2, 0, d / 2),
      new THREE.Vector3(-w / 2, 0, -d / 2),
      new THREE.Vector3(-w / 2, h, -d / 2),
      new THREE.Vector3(-w / 2, h, d / 2),
    ],
    state.left,
  );
  addPanel(
    'right',
    [
      new THREE.Vector3(w / 2, 0, -d / 2),
      new THREE.Vector3(w / 2, 0, d / 2),
      new THREE.Vector3(w / 2, h, d / 2),
      new THREE.Vector3(w / 2, h, -d / 2),
    ],
    state.right,
  );
  addPanel(
    'back',
    [
      new THREE.Vector3(-w / 2, 0, d / 2),
      new THREE.Vector3(w / 2, 0, d / 2),
      new THREE.Vector3(w / 2, h, d / 2),
      new THREE.Vector3(-w / 2, h, d / 2),
    ],
    state.back,
  );
  addPanel(
    'ceiling',
    [
      new THREE.Vector3(-w / 2, h, -d / 2),
      new THREE.Vector3(w / 2, h, -d / 2),
      new THREE.Vector3(w / 2, h, d / 2),
      new THREE.Vector3(-w / 2, h, d / 2),
    ],
    state.ceiling,
  );
  projection.update();
}
const controlsTarget = new THREE.Vector3();
const spherical = new THREE.Spherical();
const viewport = document.querySelector('#three-view');
const presets = [
  [9, 17],
  [0, 0],
  [0, 89.99],
  [90, 0],
];
let pending = false,
  autoFit = true;
function invalidate() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(draw);
  }
}
function positionCamera() {
  camera.position.setFromSpherical(spherical).add(controlsTarget);
  camera.lookAt(controlsTarget);
  state.yaw = +THREE.MathUtils.radToDeg(spherical.theta).toFixed(2);
  state.pitch = +(90 - THREE.MathUtils.radToDeg(spherical.phi)).toFixed(2);
  for (const key of ['yaw', 'pitch']) propHost.querySelector(`#prop-${key}`).value = state[key];
  document
    .querySelectorAll('[data-viewpoint]')
    .forEach((b, i) =>
      b.setAttribute('aria-pressed', String(presets[i][0] === state.yaw && presets[i][1] === state.pitch)),
    );
  invalidate();
}
function fitCamera() {
  controlsTarget.set(0, state.wallHeight / 2, 0);
  const v = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const inverse = camera.quaternion.clone().invert();
  let radius = 0;
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const p = new THREE.Vector3(
          (x * state.width) / 2,
          (y * state.wallHeight) / 2,
          (z * state.depth) / 2,
        ).applyQuaternion(inverse);
        radius = Math.max(
          radius,
          p.z +
            Math.max(
              Math.abs(p.x) / (v * camera.aspect * 0.76),
              Math.abs(p.y) / (v * (viewport.clientHeight < 470 ? 0.6 : 0.68)),
            ),
        );
      }
  spherical.radius = Math.max(0.01, radius);
  positionCamera();
}
function setAngles(yaw, pitch) {
  spherical.theta = THREE.MathUtils.degToRad(yaw);
  spherical.phi = THREE.MathUtils.degToRad(90 - THREE.MathUtils.clamp(pitch, -89.99, 89.99));
  positionCamera();
  if (autoFit) fitCamera();
}
function resetCamera(index = 0) {
  autoFit = true;
  setAngles(...presets[index]);
}
document.querySelectorAll('[data-viewpoint]').forEach((button, i) => (button.onclick = () => resetCamera(i)));
gridButton.onclick = () => {
  showGrid = !showGrid;
  gridButton.setAttribute('aria-pressed', String(showGrid));
  rebuildRoom();
  invalidate();
};
sizeButton.onclick = () => {
  showSize = !showSize;
  sizeButton.setAttribute('aria-pressed', String(showSize));
  invalidate();
};
function resizeRenderer() {
  const { width, height } = viewport.getBoundingClientRect();
  if (width && height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    liveCamera.aspect = camera.aspect;
    liveCamera.updateProjectionMatrix();
    if (autoFit) fitCamera();
  }
  const box = outputView.getBoundingClientRect();
  if (box.width && box.height && !exportJob) {
    const ratio = state.outputWidth / state.outputHeight;
    const w = Math.min(box.width, box.height * ratio);
    projection.resize(Math.max(2, Math.round(w)), Math.max(2, Math.round(w / ratio)));
  }
  invalidate();
}
function draw() {
  pending = false;
  if (exportJob) return;
  const overview = state.tab === 'unified',
    model = state.tab === 'model',
    live = state.tab === 'live';
  const output = overview || state.tab === 'output';
  layoutGuide.hidden = sourceVideo.readyState >= 2;
  if (output && !layoutGuide.hidden) layoutPreview(layoutGuide, state, faceKeys, readRects(state));
  if (output && layoutGuide.hidden) projection.render();
  else if (live || overview) projection.update();
  guides.hidden = !model || !showSize;
  if (overview || model || live) {
    renderer.setClearAlpha(model ? 0 : 1);
    if (overview || live) {
      liveCamera.position.set(state.eyeX, state.eyeY, -state.eyeZ);
      liveCamera.lookAt(
        state.eyeX + Math.sin(liveHeading) * Math.cos(livePitch),
        state.eyeY + Math.sin(livePitch),
        -state.eyeZ - Math.cos(liveHeading) * Math.cos(livePitch),
      );
    }
    renderer.render(scene, live ? liveCamera : camera);
    if (!guides.hidden) drawDimensions(guides, camera, state);
  }
  if (overview) {
    const { width, height } = liveOverview.getBoundingClientRect();
    if (width && height) {
      if (
        liveRenderer.domElement.width !== Math.round(width) ||
        liveRenderer.domElement.height !== Math.round(height)
      )
        liveRenderer.setSize(width, height, false);
      liveCamera.aspect = width / height;
      liveCamera.updateProjectionMatrix();
      liveRenderer.render(scene, liveCamera);
    }
  }
  if (!sourceVideo.paused && !sourceVideo.ended && (live || overview || state.tab === 'output')) invalidate();
}

// A covered window can suspend animation frames. Drive recording separately, using
// the media timestamp for the end point, and submit a frame before starting playback.
function captureFrame(job) {
  if (job !== exportJob || job.stopping) return;
  try {
    projection.texture.needsUpdate = true;
    projection.render();
    job.stream.getVideoTracks()[0]?.requestFrame?.();
    const time = sourceVideo.currentTime;
    document.querySelector('#export-progress progress').value = Math.max(
      0,
      Math.min(100, (100 * (time - job.start)) / (job.end - job.start)),
    );
    const label = `${fmt(time)} / ${fmt(job.end)}`;
    const text = document.querySelector('#export-progress-text');
    if (text.textContent !== label) text.textContent = label;
    if (sourceVideo.error) throw new Error('无法继续读取视频');
    if (time >= job.end || sourceVideo.ended) finishExport(false);
  } catch (error) {
    job.failure = error.message;
    finishExport(true);
  }
}
for (const type of ['play', 'playing', 'pause', 'seeked', 'loadeddata', 'canplay', 'ended', 'emptied'])
  sourceVideo.addEventListener(type, invalidate);
new ResizeObserver(resizeRenderer).observe(viewport);
new ResizeObserver(resizeRenderer).observe(outputView);
rebuildRoom();
resetCamera();
resizeRenderer();
renderer.domElement.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, alt: e.altKey || e.button === 1, id: e.pointerId };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (state.tab === 'live') {
    liveHeading -= dx * 0.006;
    livePitch = THREE.MathUtils.clamp(livePitch + dy * 0.006, -1.5, 1.5);
    invalidate();
    return;
  }
  autoFit = false;
  invalidate();
  if (drag.alt) {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    controlsTarget
      .addScaledVector(right, (-dx * spherical.radius) / 1000)
      .addScaledVector(camera.up, (dy * spherical.radius) / 1000);
    camera.position
      .addScaledVector(right, (-dx * spherical.radius) / 1000)
      .addScaledVector(camera.up, (dy * spherical.radius) / 1000);
  } else {
    spherical.theta -= dx * 0.008;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + dy * 0.008, 0.08, Math.PI - 0.08);
    positionCamera();
  }
});
renderer.domElement.addEventListener('pointerup', () => (drag = null));
renderer.domElement.addEventListener('pointercancel', () => (drag = null));
renderer.domElement.addEventListener('lostpointercapture', () => (drag = null));
window.addEventListener('blur', () => (drag = null));
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    if (state.tab === 'live') return;
    autoFit = false;
    spherical.radius = THREE.MathUtils.clamp(spherical.radius * Math.exp(e.deltaY * 0.001), 0.01, 30000);
    positionCamera();
    e.preventDefault();
  },
  { passive: false },
);

const tabs = [...document.querySelectorAll('.view-tab')];
function setTab(tab) {
  if (!Object.hasOwn(tabLabels, tab)) tab = 'model';
  state.tab = tab;
  tabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  contentArea.dataset.view = tab;
  showCategory(tab === 'input' ? 1 : tab === 'output' ? 2 : 0);
  updateInfo();
  const videoMode = tab === 'input';
  document.querySelector('.viewport-wrap').classList.toggle('overview', tab === 'unified');
  document.querySelector('#video-view').hidden = !videoMode && tab !== 'unified';
  outputView.hidden = tab !== 'output' && tab !== 'unified';
  liveOverview.hidden = tab !== 'unified';
  viewport.hidden = tab === 'input' || tab === 'output';
  document.querySelector('.viewport-hint').textContent =
    tab === 'model' ? '拖动旋转　·　Alt + 拖动平移　·　滚轮缩放' : tab === 'live' ? '拖动调整观察方向' : '';
  tabs.forEach((b) => {
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  });
  rebuildRoom();
  resizeRenderer();
}
tabs.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
setTab('model');

propHost.addEventListener('change', (e) => {
  const input = e.target.closest('[data-key]');
  if (!input) return;
  const key = input.dataset.key;
  if (key === 'decoder') {
    runAction(input.value === '自动' ? 'decoder' : input.value === '硬件解码' ? 'decoder-hw' : 'decoder-sw');
    return;
  }
  let value =
    typeof initial[key] === 'boolean'
      ? input.checked
      : input.type === 'number'
        ? Number(input.value)
        : input.value;
  if (
    input.type === 'number' &&
    (input.value === '' ||
      !Number.isFinite(value) ||
      (['width', 'depth', 'wallHeight'].includes(key) && (value <= 0 || value > 1000)))
  ) {
    input.value = state[key];
    notify('请输入有效数值，模型尺寸须大于 0 且不超过 1000 米。');
    return;
  }
  if (rectKeys.includes(key)) {
    const parts = String(value)
      .split(',')
      .map((item) => (item.trim() === '' ? NaN : Number(item)));
    if (
      parts.length !== 4 ||
      parts.some((n) => !Number.isFinite(n) || n < 0 || n > 1) ||
      parts[2] < parts[0] ||
      parts[3] < parts[1]
    ) {
      input.value = state[key];
      notify('输出区域需要四个 0 至 1 之间的数值：左、上、右、下。');
      return;
    }
    state.outputAuto = false;
    propHost.querySelector('#prop-outputAuto').checked = false;
  }
  if (['outputWidth', 'outputHeight'].includes(key)) {
    value = Math.round(value / 2) * 2;
    if (value < 64 || value > 16384) {
      input.value = state[key];
      notify('输出尺寸应为 64 至 16384 的偶数。');
      return;
    }
  }
  if (key.startsWith('crop')) {
    const opposite = {
      cropLeft: 'cropRight',
      cropRight: 'cropLeft',
      cropTop: 'cropBottom',
      cropBottom: 'cropTop',
    };
    if (value < 0 || value >= 100 || value + state[opposite[key]] >= 100) {
      input.value = state[key];
      notify('两侧边框之和必须小于 100%。');
      return;
    }
  }
  if (key === 'fov' && (value < 1 || value > 360)) {
    input.value = state[key];
    notify('FOV 应在 1 至 360 度之间。');
    return;
  }
  state[key] = value;
  if (
    ['width', 'depth', 'wallHeight', 'floor', 'front', 'left', 'right', 'back', 'ceiling', 'top'].includes(
      key,
    )
  )
    rebuildRoom();
  const ratio = calculateLayout(state).aspect;
  if (key === 'outputWidth' && state.aspectLock) state.outputHeight = evenSize(state.outputWidth / ratio);
  if (key === 'outputHeight' && state.aspectLock) state.outputWidth = evenSize(state.outputHeight * ratio);
  if (['outputWidth', 'outputHeight'].includes(key)) {
    for (const dimension of ['outputWidth', 'outputHeight']) {
      const element = propHost.querySelector(`input[data-key="${dimension}"]`);
      if (element) element.value = state[dimension];
    }
  }
  if (['width', 'depth', 'wallHeight', ...faceKeys, 'outputAuto', 'aspectLock'].includes(key)) {
    if (state.outputAuto) recalculateOutput();
    else refreshLayoutFields();
  }
  if (key === 'yaw' || key === 'pitch') {
    setAngles(state.yaw, state.pitch);
  }
  projection.update();
  updateInfo();
  resizeRenderer();
  notify('参数已更新');
});

const fileInput = document.querySelector('#media-file');
async function pickMedia() {
  if (exportJob) return;
  if (window.desktop) {
    try {
      notify('请选择视频，部分格式需要转换…');
      const file = await window.desktop.openVideo();
      if (file) await loadMedia(file.url, file.name, file.path);
      else notify('已取消选择');
    } catch (error) {
      notify(`视频无法打开：${error.message}`);
    }
  } else fileInput.click();
}
document.querySelector('#choose-video').addEventListener('click', pickMedia);
document.querySelector('.import-button').addEventListener('click', (e) => {
  e.preventDefault();
  pickMedia();
});
propHost.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="pick-media"]')) pickMedia();
});
async function loadMedia(url, name, path = '') {
  sourceVideo.pause();
  state.playing = false;
  invalidate();
  state.mediaUrl = url;
  state.mediaName = name;
  state.mediaPath = path || name;
  sourceVideo.src = url;
  sourceVideo.addEventListener(
    'loadedmetadata',
    () => {
      state.duration = sourceVideo.duration || 0;
      state.sourceWidth = sourceVideo.videoWidth;
      state.sourceHeight = sourceVideo.videoHeight;
      updateTime();
      invalidate();
      renderProperties();
      notify(`已载入 ${name}`);
    },
    { once: true },
  );
  sourceVideo.load();
  document.querySelector('#video-placeholder').hidden = true;
  projection.update();
  rebuildRoom();
  renderProperties();
}
sourceVideo.addEventListener('error', () => {
  document.querySelector('#video-placeholder').hidden = false;
  notify('无法解码此视频。桌面版支持自动转换 WMV 等格式，请重新选择文件。');
});
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  if (state.mediaUrl) URL.revokeObjectURL(state.mediaUrl);
  await loadMedia(URL.createObjectURL(file), file.name);
});

function fmt(t) {
  if (!Number.isFinite(t)) return '00:00';
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
function updateTime() {
  state.currentTime = sourceVideo.currentTime || 0;
  state.duration = sourceVideo.duration || state.duration || 0;
  document
    .querySelector('#timeline')
    .style.setProperty('--played', `${state.duration ? (100 * state.currentTime) / state.duration : 0}%`);
  document.querySelector('#timeline').value = state.duration
    ? Math.round((state.currentTime / state.duration) * 1000)
    : 0;
  document.querySelector('#time-readout').textContent = `${fmt(state.currentTime)} / ${fmt(state.duration)}`;
}
sourceVideo.addEventListener('timeupdate', updateTime);
sourceVideo.addEventListener('ended', () => (state.playing = false));
sourceVideo.addEventListener('play', () => {
  state.playing = true;
  document.querySelector('[data-transport="play"]').setAttribute('aria-pressed', 'true');
});
sourceVideo.addEventListener('pause', () => {
  state.playing = false;
  document.querySelector('[data-transport="play"]').setAttribute('aria-pressed', 'false');
});
document.querySelector('#timeline').addEventListener('input', (e) => {
  if (state.duration) sourceVideo.currentTime = (Number(e.target.value) / 1000) * state.duration;
});
document.querySelectorAll('[data-transport]').forEach((b) =>
  b.addEventListener('click', () => {
    const action = b.dataset.transport;
    if (action === 'play' && sourceVideo.src) {
      sourceVideo.play().catch((error) => notify(`播放失败：${error.message}`));
      state.playing = true;
    }
    if (action === 'play' && !sourceVideo.src) pickMedia();
    if (action === 'pause') {
      sourceVideo.pause();
      state.playing = false;
    }
    if (action === 'stop') {
      sourceVideo.pause();
      if (sourceVideo.readyState) sourceVideo.currentTime = 0;
      state.playing = false;
      updateTime();
    }
  }),
);

document.querySelectorAll('[data-camera]').forEach((button) =>
  button.addEventListener('click', () => {
    const step = 0.16;
    autoFit = false;
    if (button.dataset.camera === 'left') spherical.theta += step;
    if (button.dataset.camera === 'right') spherical.theta -= step;
    if (button.dataset.camera === 'up') spherical.phi = Math.max(0.1, spherical.phi - step);
    if (button.dataset.camera === 'down') spherical.phi = Math.min(Math.PI - 0.1, spherical.phi + step);
    positionCamera();
  }),
);

const menus = [
  [
    { label: '保存项目', action: 'save' },
    { separator: true },
    { label: '打开项目…', action: 'load' },
    { label: '导出透视图…', action: 'export-reference' },
    { label: '退出', action: 'exit' },
  ],
  [
    ...Object.entries(tabLabels).map(([tab, label]) => ({ label, action: `view-${tab}` })),
    { separator: true },
    { label: '导出透视图…', action: 'export-reference' },
    { label: '重新计算输出', action: 'recalc' },
    { label: '预览复位', action: 'reset-preview' },
    { label: '重设视点', action: 'reset-view' },
  ],
  [
    { label: '选择输入视频…', action: 'pick-media' },
    { label: '播放', action: 'play' },
    { label: '暂停', action: 'pause' },
    { label: '停止', action: 'stop' },
    { separator: true },
    { label: '导出折幕视频…', action: 'export' },
  ],
  [
    { label: '自动', action: 'decoder', checked: true },
    { label: '硬件解码', action: 'decoder-hw' },
    { label: '软件解码', action: 'decoder-sw' },
  ],
  [{ label: '关于开源折幕终结者', action: 'about' }],
];
const popover = document.querySelector('.menu-popover');
document.querySelectorAll('.menu-trigger').forEach((button) =>
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const index = Number(button.dataset.menu);
    if (!popover.hidden && popover.dataset.owner === String(index)) {
      popover.hidden = true;
      return;
    }
    popover.dataset.owner = index;
    popover.innerHTML = menus[index]
      .map((item) => {
        if (item.separator) return '<hr>';
        const checked =
          index === 3 ? item.label === (state.decoder || '自动') : item.action === `view-${state.tab}`;
        return `<button class="menu-item" data-action="${item.action}">${checked ? '✓ ' : ''}${item.label}</button>`;
      })
      .join('');
    popover.style.left = `${button.offsetLeft}px`;
    popover.hidden = false;
  }),
);
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menubar')) popover.hidden = true;
});
popover.addEventListener('click', (e) => {
  const button = e.target.closest('[data-action]');
  if (!button) return;
  runAction(button.dataset.action);
  popover.hidden = true;
});
root.addEventListener('click', (event) => {
  const b = event.target.closest('[data-action]');
  if (b && !b.closest('.menu-popover') && b.dataset.action !== 'pick-media') runAction(b.dataset.action);
});

function saveSettings() {
  if (window.desktop) {
    window.desktop
      .saveProject(projectData())
      .then((result) => {
        if (result) notify('项目已保存');
      })
      .catch((error) => notify(error.message));
    return;
  }
  const blob = new Blob([JSON.stringify(projectData(), null, 2)], { type: 'application/json' });
  download(blob, 'foldscreen-project.json');
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function referenceCamera(view) {
  const selected = (view === 'live' ? liveCamera : camera).clone();
  if (view === 'live') {
    selected.position.set(state.eyeX, state.eyeY, -state.eyeZ);
    selected.lookAt(
      state.eyeX + Math.sin(liveHeading) * Math.cos(livePitch),
      state.eyeY + Math.sin(livePitch),
      -state.eyeZ - Math.cos(liveHeading) * Math.cos(livePitch),
    );
  }
  selected.updateMatrixWorld(true);
  return selected;
}
function updateReferenceSize() {
  const form = document.querySelector('#reference-form');
  try {
    const size = referenceSize(
      referenceCamera(form.elements.view.value).aspect,
      Number(form.elements.longEdge.value),
    );
    document.querySelector('#reference-size').textContent =
      `输出尺寸：${size.width} × ${size.height} 像素；角度和比例与预览一致。`;
  } catch (error) {
    document.querySelector('#reference-size').textContent = error.message;
  }
}
function exportReference() {
  if (exportJob) {
    notify('请等视频导出完成后再导出透视图。');
    return;
  }
  document.querySelector('#reference-form').elements.view.value = state.tab === 'live' ? 'live' : 'model';
  document.querySelector('#reference-error').textContent = '';
  updateReferenceSize();
  referenceDialog.showModal();
}
document.querySelector('#reference-form').addEventListener('input', updateReferenceSize);
document.querySelector('#reference-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.target.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  const errorBox = document.querySelector('#reference-error');
  errorBox.textContent = '';
  try {
    const data = new FormData(event.target);
    const result = await createReferenceExport({
      scene,
      camera: referenceCamera(data.get('view')),
      format: data.get('format'),
      background: data.get('background'),
      longEdge: Number(data.get('longEdge')),
    });
    if (window.desktop) {
      const destination = await window.desktop.saveReference({
        format: result.format,
        filename: result.filename,
        bytes: await result.blob.arrayBuffer(),
      });
      if (!destination) return;
      notify(`透视参考图已保存：${destination}`);
    } else {
      download(result.blob, result.filename);
      notify(`透视参考图已导出：${result.width} × ${result.height}`);
    }
    referenceDialog.close();
  } catch (error) {
    errorBox.textContent = `无法导出：${error.message}`;
  } finally {
    button.disabled = false;
  }
});
function loadSettings() {
  if (window.desktop) {
    window.desktop
      .openProject()
      .then(async (result) => {
        if (result) await applyProject(result);
      })
      .catch((error) => notify(`项目无法打开：${error.message}`));
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    try {
      const parsed = JSON.parse(await input.files[0].text());
      await applyProject(parsed);
    } catch {
      notify('无法读取此参数文件，请选择有效的 JSON 项目。');
    }
  };
  input.click();
}
function projectData() {
  const settings = Object.fromEntries(
    [...Object.keys(initial), ...rectKeys, 'decoder', 'tab'].map((k) => [k, state[k]]),
  );
  return {
    version: 2,
    settings,
    view: {
      target: controlsTarget.toArray(),
      distance: spherical.radius,
      theta: spherical.theta,
      phi: spherical.phi,
      autoFit,
      liveHeading,
      livePitch,
    },
  };
}
async function applyProject(parsed) {
  const settings = validateProject(parsed, initial, rectKeys);
  const view = parsed.view;
  const validView =
    Array.isArray(view?.target) &&
    view.target.length === 3 &&
    view.target.every((n) => Number.isFinite(n) && Math.abs(n) <= 100000) &&
    Number.isFinite(view.distance) &&
    view.distance > 0 &&
    view.distance <= 30000;
  sourceVideo.pause();
  sourceVideo.removeAttribute('src');
  sourceVideo.load();
  if (state.mediaUrl.startsWith('blob:')) URL.revokeObjectURL(state.mediaUrl);
  Object.assign(state, initial, settings, {
    mediaName: '',
    mediaUrl: '',
    sourceWidth: 0,
    sourceHeight: 0,
    duration: 0,
  });
  const layout = calculateLayout(state);
  rectKeys.forEach((key, i) => {
    if (state.outputAuto || !settings[key])
      state[key] = layout.rects[faceKeys[i]].map((n) => +n.toFixed(6)).join(', ');
  });
  document.querySelector('#video-placeholder').hidden = false;
  updateTime();
  autoFit = !validView || view.autoFit !== false;
  if (validView) {
    controlsTarget.fromArray(view.target);
    spherical.radius = view.distance;
  }
  liveHeading = Number.isFinite(view?.liveHeading) ? view.liveHeading : 0;
  livePitch = Number.isFinite(view?.livePitch) ? view.livePitch : 0;
  renderProperties();
  if (
    validView &&
    Number.isFinite(view.theta) &&
    view.phi > 0 &&
    view.phi < Math.PI &&
    Number.isFinite(view.phi)
  ) {
    spherical.theta = view.theta;
    spherical.phi = view.phi;
    positionCamera();
  } else setAngles(state.yaw, state.pitch);
  setTab(settings.tab || 'model');
  if (state.mediaPath) {
    try {
      const file = await window.desktop?.restoreVideo(state.mediaPath);
      if (!file) throw new Error();
      await loadMedia(file.url, file.name, file.path);
    } catch {
      notify('项目已载入，请重新导入视频文件。');
      return;
    }
  }
  notify('项目已载入');
}
function exportProjection() {
  if (exportJob) return;
  if (sourceVideo.readyState < 2) {
    notify('请先选择可播放的视频，再导出折幕视频。');
    pickMedia();
    return;
  }
  const rects = readRects(state);
  if (!faceKeys.some((k) => state[k] && rects[k][2] > rects[k][0] && rects[k][3] > rects[k][1])) {
    notify('请开启幕面并设置有效的输出区域。');
    return;
  }
  const form = document.querySelector('#export-form');
  form.elements.format.value = 'mp4';
  form.elements.width.value = state.outputWidth;
  form.elements.height.value = state.outputHeight;
  form.elements.start.value = 0;
  form.elements.end.value = Number(state.duration.toFixed(2));
  document.querySelector('#export-source').textContent = state.mediaName;
  document.querySelector('#export-error').textContent = '';
  document.querySelector('#export-dialog').showModal();
}
function finishExport(cancelled) {
  if (!exportJob) return;
  if (exportJob.offline) {
    if (cancelled) {
      exportJob.cancelled = true;
      document.querySelector('#export-progress-text').textContent = '正在取消…';
      window.desktop.cancelExport(exportJob.nativeJob.id);
    }
    return;
  }
  if (exportJob.stopping) {
    if (cancelled && exportJob.nativeJob) {
      exportJob.cancelled = true;
      window.desktop.cancelExport(exportJob.nativeJob.id);
    }
    return;
  }
  exportJob.cancelled = cancelled;
  exportJob.stopping = true;
  clearInterval(exportJob.timer);
  if (exportJob.recorder.state !== 'inactive') exportJob.recorder.stop();
  sourceVideo.pause();
}
async function offlineExport(options) {
  const desktop = window.desktop;
  const nativeJob = await desktop.beginExport(options.format);
  if (!nativeJob) return;
  const job = { nativeJob, offline: true, cancelled: false };
  const progress = document.querySelector('#export-progress');
  const label = document.querySelector('#export-progress-text');
  const bar = progress.querySelector('progress');
  function update(text, value) {
    if (job.cancelled) return;
    bar.value = value;
    label.textContent = `${text}  ${Math.floor(value)}%`;
  }
  const dispose = desktop.onProgress((id, value) => {
    if (id === nativeJob.id) update('正在编码视频', 10 + 89 * value);
  });
  exportJob = job;
  sourceVideo.pause();
  document.querySelector('#export-dialog').close();
  progress.showModal();
  update('正在计算幕面映射', 0);
  try {
    await desktop.prepareMapping(nativeJob.id, { ...options, url: state.mediaUrl });
    await projection.writeMapping(
      options.width,
      options.height,
      async (data, fraction) => {
        await desktop.writeMapping(nativeJob.id, data);
        update('正在计算幕面映射', 10 * fraction);
      },
      () => job.cancelled,
    );
    update('正在编码视频', 10);
    const saved = await desktop.finishExport(nativeJob.id, job.cancelled);
    notify(saved ? '导出完成' : '已取消导出');
  } catch (error) {
    await desktop.finishExport(nativeJob.id, true).catch(() => {});
    notify(job.cancelled ? '已取消导出' : `导出失败：${error.message}`);
  } finally {
    dispose();
    progress.close();
    exportJob = null;
    resizeRenderer();
  }
}
document.querySelector('#cancel-export').addEventListener('click', () => finishExport(true));
document.querySelector('#export-progress').addEventListener('cancel', (e) => {
  e.preventDefault();
  finishExport(true);
});
document.querySelector('#export-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (exportJob) return;
  const data = new FormData(e.target),
    format = data.get('format'),
    width = Number(data.get('width')),
    height = Number(data.get('height')),
    fps = Number(data.get('fps')),
    start = Number(data.get('start')),
    end = Number(data.get('end'));
  const error = document.querySelector('#export-error');
  if (
    width % 2 ||
    height % 2 ||
    width < 64 ||
    height < 64 ||
    width > 16384 ||
    height > 16384 ||
    !(end > start) ||
    start < 0 ||
    end > state.duration + 0.05
  ) {
    error.textContent = '请检查输出尺寸和时间范围；结束时间必须大于开始时间。';
    return;
  }
  if (window.desktop) {
    const submit = e.target.querySelector('[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      if ((await window.desktop.capabilities()).ffmpeg || format === 'mp4') {
        await offlineExport({ format, width, height, fps, start, end, quality: Number(data.get('quality')) });
        return;
      }
    } catch (err) {
      error.textContent = `导出无法开始：${err.message}`;
      return;
    } finally {
      submit.disabled = false;
    }
  }
  if (!window.MediaRecorder) {
    error.textContent = '此环境不支持视频导出。';
    return;
  }
  if (!['mp4', 'webm'].includes(format)) {
    error.textContent = '请选择 MP4 或 WebM 格式。';
    return;
  }
  const candidates =
    format === 'mp4' && !window.desktop
      ? ['video/mp4;codecs=avc1.42001E,mp4a.40.2', 'video/mp4;codecs=avc1.42001E', 'video/mp4']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) {
    error.textContent =
      format === 'mp4'
        ? '当前浏览器不支持 MP4 编码，请使用桌面版导出，或选择 WebM 格式。'
        : '没有可用的 WebM 编码器。';
    return;
  }
  const submit = e.target.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  let nativeJob = null,
    stream = null;
  try {
    if (window.desktop) {
      nativeJob = await window.desktop.beginExport(format);
      if (!nativeJob) return;
    }
    sourceVideo.pause();
    sourceVideo.currentTime = start;
    if (sourceVideo.seeking)
      await new Promise((resolve) => sourceVideo.addEventListener('seeked', resolve, { once: true }));
    projection.resize(width, height);
    projection.render();
    const gl = projection.renderer.getContext();
    if (gl.isContextLost() || gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
      throw new Error('此设备无法绘制所选尺寸，请降低输出分辨率。');
    stream = projection.renderer.domElement.captureStream(fps);
    // Audio belongs to the loaded local source, captured only for this export.
    try {
      const audioStream = sourceVideo.captureStream?.();
      for (const track of audioStream?.getVideoTracks() || []) track.stop();
      for (const track of audioStream?.getAudioTracks() || []) stream.addTrack(track);
    } catch {}
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: Number(data.get('quality')) * 1000000,
    });
    const job = {
      start,
      end,
      recorder,
      stream,
      chunks: [],
      bytes: 0,
      nativeJob,
      writes: Promise.resolve(),
      cancelled: false,
      stopping: false,
    };
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      job.bytes += event.data.size;
      if (nativeJob)
        job.writes = job.writes
          .then(async () => window.desktop.writeExport(nativeJob.id, await event.data.arrayBuffer()))
          .catch((err) => {
            job.failure = err.message;
            finishExport(true);
          });
      else job.chunks.push(event.data);
    };
    recorder.onerror = (event) => {
      job.failure = event.error?.message || '编码错误';
      finishExport(true);
    };
    recorder.onstop = async () => {
      try {
        clearInterval(job.timer);
        await job.writes;
        if (!job.cancelled && !job.bytes) {
          job.failure = '没有录到视频帧，请降低分辨率或帧率后重试。';
          job.cancelled = true;
        }
        if (nativeJob) {
          document.querySelector('#export-progress-text').textContent = job.cancelled
            ? '正在取消…'
            : '正在封装视频…';
          await window.desktop.finishExport(nativeJob.id, job.cancelled);
        } else if (!job.cancelled)
          download(new Blob(job.chunks, { type: mime }), `foldscreen-output.${format}`);
        notify(job.failure ? `导出失败：${job.failure}` : job.cancelled ? '已取消导出' : '导出完成');
      } catch (err) {
        notify(job.cancelled ? '已取消导出' : `导出失败：${err.message}`);
      } finally {
        stream.getTracks().forEach((t) => t.stop());
        exportJob = null;
        document.querySelector('#export-progress').close();
        resizeRenderer();
      }
    };
    recorder.start(1000);
    exportJob = job;
    job.timer = setInterval(() => captureFrame(job), 1000 / fps);
    captureFrame(job);
    document.querySelector('#export-dialog').close();
    document.querySelector('#export-progress').showModal();
    if (!job.stopping) await sourceVideo.play();
  } catch (err) {
    error.textContent = `导出无法开始：${err.message}`;
    if (exportJob) {
      exportJob.failure = err.message;
      finishExport(true);
    } else {
      stream?.getTracks().forEach((t) => t.stop());
      if (nativeJob) await window.desktop.finishExport(nativeJob.id, true);
      resizeRenderer();
    }
  } finally {
    submit.disabled = false;
  }
});
function runAction(action) {
  if (action.startsWith('view-')) setTab(action.slice(5));
  if (action === 'save') saveSettings();
  if (action === 'load') loadSettings();
  if (action === 'pick-media') pickMedia();
  if (action === 'export') exportProjection();
  if (action === 'export-reference') exportReference();
  if (['play', 'pause', 'stop'].includes(action))
    document.querySelector(`[data-transport="${action}"]`).click();
  if (action === 'reset-view') {
    state.eyeX = 0;
    state.eyeY = 1.7;
    state.eyeZ = -state.depth / 2;
    liveHeading = livePitch = 0;
    renderProperties();
    invalidate();
    notify('视点已重设');
  }
  if (action === 'reset-preview') {
    liveHeading = 0;
    livePitch = 0;
    resetCamera();
    setTab('model');
  }
  if (action === 'recalc') {
    state.outputAuto = true;
    recalculateOutput();
    rebuildRoom();
    resizeRenderer();
  }
  if (['decoder', 'decoder-hw', 'decoder-sw'].includes(action)) {
    state.decoder = action === 'decoder' ? '自动' : action === 'decoder-hw' ? '硬件解码' : '软件解码';
    renderProperties();
    if (window.desktop)
      window.desktop.setDecoder(state.decoder).then(() => notify(`已保存${state.decoder}设置，下次启动生效`));
    else notify('浏览器版由浏览器自动选择解码器；解码器设置请在桌面版使用。');
  }
  if (action === 'about') document.querySelector('#about-dialog').showModal();
  if (action === 'exit') {
    if (window.desktop) window.desktop.windowAction('close');
    else {
      sourceVideo.pause();
      notify('已停止预览，可关闭浏览器标签页。');
    }
  }
}

document
  .querySelectorAll('[data-camera],[data-transport]')
  .forEach((b) => b.setAttribute('aria-label', b.title));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    popover.hidden = true;
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (event.ctrlKey && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveSettings();
    return;
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'o') {
    event.preventDefault();
    loadSettings();
    return;
  }
  if (event.altKey) {
    const index = ['f', 'd', 'v', 'e', 'h'].indexOf(event.key.toLowerCase());
    if (index >= 0) {
      event.preventDefault();
      document.querySelector(`[data-menu="${index}"]`).click();
      popover.querySelector('button')?.focus();
      return;
    }
  }
  if (event.target.closest('input,select,textarea,dialog,button,summary')) return;
  if (event.key === ' ') {
    event.preventDefault();
    document.querySelector(`[data-transport="${sourceVideo.paused ? 'play' : 'pause'}"]`).click();
  }
});
popover.addEventListener('keydown', (event) => {
  const choices = [...popover.querySelectorAll('button')];
  const index = choices.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    choices[(index + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length]?.focus();
  }
});
if (window.desktop) {
  document.body.classList.add('native-desktop');
  window.desktop.capabilities().then((info) => {
    state.decoder = info.decoder || '自动';
    renderProperties();
  });
  window.desktop
    .lastProject()
    .then((project) => {
      if (project) return applyProject(project);
    })
    .catch((error) => notify(`上次项目未恢复：${error.message}`));
}
