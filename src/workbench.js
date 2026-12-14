import { icon, mark } from './icons.js';
export const tabLabels = {
  model: '模型预览',
  input: '输入视频',
  output: '输出视频',
  live: '现场预览',
  unified: '统览',
};
export const tools = (key, label, glyph, cls = '') =>
  `<button class="${cls}" data-action="${key}" title="${label}" aria-label="${label}">${icon(glyph)}<span>${label}</span></button>`;
export const shell = `
<div class="window">
  <header class="topbar">
    <div class="brand">${mark}<strong>开源折幕终结者</strong><small>0.1</small></div>
    <nav class="menubar" aria-label="应用菜单">
      ${['文件', '透视', '视频', '解码器', '帮助'].map((n, i) => `<button class="menu-trigger" data-menu="${i}" aria-haspopup="true">${n}</button>`).join('')}
      <div class="menu-popover" hidden></div>
    </nav>
    <div class="top-actions">${tools('load', '打开项目', 'open')}${tools('save', '保存项目', 'save')}<button class="import-button" title="导入视频">${icon('upload')}导入视频</button><input id="media-file" type="file" accept="video/*" hidden></div>
  </header>
  <main class="workbench">
    <aside class="properties" aria-label="参数设置">
      <div class="property-tools"><strong>${icon('sliders')}参数设置</strong><button data-property-order title="按名称排列" aria-label="按名称排列" aria-pressed="false">${icon('sort')}</button><button data-collapse-all title="折叠全部" aria-label="折叠全部">${icon('fold')}</button></div>
      <div class="categories">${['模型', '视频', '输出'].map((text, i) => `<button data-category="${i}" aria-pressed="${i === 0}">${text}</button>`).join('')}</div>
      <div class="prop-scroll" id="properties"></div>
      <div class="left-actions">${tools('export-reference', '导出透视图', 'image', 'secondary')}${tools('export', '导出折幕视频', 'export', 'primary')}</div>
    </aside>
    <section class="workspace" aria-label="工作区">
      <div class="tabbar" role="tablist">${Object.entries(tabLabels)
        .map(
          ([key, text], i) =>
            `<button class="view-tab" role="tab" aria-selected="${!i}" data-tab="${key}"><span class="tab-icon">${icon(['cube', 'globe', 'output', 'live', 'overview'][i])}</span>${text}</button>`,
        )
        .join('')}</div>
      <div class="viewport-wrap" data-view="model">
        <div class="view-tools"><div class="presets">${['透视', '正面', '俯视', '侧面'].map((name, i) => `<button data-viewpoint="${i}" aria-pressed="${!i}">${name}</button>`).join('')}</div>
          <div class="guides"><button id="grid-guide" aria-pressed="true" title="显示网格" aria-label="显示网格">${icon('grid')}</button><button id="size-guide" aria-pressed="true" title="尺寸标注" aria-label="尺寸标注">${icon('ruler')}</button>${tools('reset-preview', '预览复位', 'frame')}</div></div>
        <div id="three-view" class="three-view"><canvas id="annotations" aria-hidden="true"></canvas></div>
        <div class="video-view" id="video-view" hidden><video id="source-video" playsinline></video><div class="video-placeholder" id="video-placeholder">${icon('globe')}<strong>尚未载入视频</strong><button id="choose-video">选择视频文件</button></div></div>
        <div id="empty-model" hidden>请在左侧至少开启一个幕面</div>
        <div class="view-arrows">${['left', 'up', 'down', 'right'].map((key, i) => `<button data-camera="${key}" title="向${'左上下右'[i]}旋转">${icon(key)}</button>`).join('')}</div>
        <span class="viewport-hint"></span>
      </div>
      <footer class="transport">
        <div class="player">${['play', 'pause', 'stop'].map((key, i) => `<button class="transport-button ${key}" data-transport="${key}" title="${['播放', '暂停', '停止'][i]}">${icon(key)}</button>`).join('')}</div>
        <input id="timeline" type="range" min="0" max="1000" value="0" aria-label="播放进度">
        <span id="time-readout">00:00 / 00:00</span>
      </footer>
    </section>
  </main>
  <div class="statusbar"><i></i><span id="status-message" role="status" aria-live="polite">就绪</span><span id="media-info">未载入视频</span><span id="output-info"></span></div>
</div>`;

const faceNames = ['左面', '前面', '右面', '后面', '顶面', '地面'];
export function properties(state, faceKeys, rectKeys, escape) {
  const field = (key, label, unit = '', options = null) => {
    const val = state[key],
      id = `prop-${key}`,
      attr = `id="${id}" data-key="${key}"`;
    let control;
    if (typeof val === 'boolean')
      control = `<input type="checkbox" ${attr} ${val ? 'checked' : ''}><span class="toggle">${icon('check')}</span>`;
    else if (options)
      control = `<select ${attr}>${options.map((o) => `<option ${val === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
    else
      control = `<span class="field"><input ${attr} type="${rectKeys.includes(key) ? 'text' : 'number'}" value="${escape(val)}" step="any" required>${unit ? `<em>${unit}</em>` : ''}</span>`;
    return `<label class="prop-row ${typeof val === 'boolean' ? 'switch' : ''} ${rectKeys.includes(key) ? 'rect' : ''}" for="${id}"><span class="prop-name">${label}</span>${control}</label>`;
  };
  const group = (title, content, tail = '') =>
    `<details class="prop-group" open><summary>${icon('down')}${title}<small>${tail}</small></summary><div class="group-body">${content}</div></details>`;
  const trio = (keys, names) =>
    `<div class="trio">${keys.map((k, i) => field(k, names[i], 'm')).join('')}</div>`;
  const action = (key, label) => tools(key, label, 'reset', 'inline-action');
  const model =
    group(
      '幕面选择',
      `<div class="faces">${faceKeys.map((key, i) => field(key, faceNames[i])).join('')}</div>`,
      `${faceKeys.filter((k) => state[k]).length} / 6`,
    ) +
    group('空间尺寸', trio(['width', 'depth', 'wallHeight'], ['宽度', '进深', '高度'])) +
    group(
      '观察视点',
      trio(['eyeX', 'eyeY', 'eyeZ'], ['X 轴', 'Y 轴', 'Z 轴']) + action('reset-view', '重设视点'),
    ) +
    group('预览角度', `<div class="angles">${field('yaw', '偏航', '°')}${field('pitch', '俯仰', '°')}</div>`);
  const video =
    group(
      '视频来源',
      `<button class="value-button" data-action="pick-media" title="${escape(state.mediaName || '选择视频')}">${icon('open')}<span>${escape(state.mediaName || '选择视频文件')}</span></button><div class="source-info">${state.sourceWidth ? `${state.sourceWidth} × ${state.sourceHeight} px` : '未载入视频'}</div>` +
        field('mediaType', '视频类型', '', ['全景180度', '全景360度', '平面视频', '自定义']) +
        field('fov', '视场角', '°') +
        field('rotate', '全景旋转', '°'),
    ) +
    group(
      '画面裁切',
      `<div class="angles">${['Left', 'Top', 'Right', 'Bottom'].map((k, i) => field(`crop${k}`, '左上右下'[i] + '侧', '%')).join('')}</div>`,
    ) +
    (window.desktop
      ? group('播放设置', field('decoder', '视频解码器', '', ['自动', '硬件解码', '软件解码']))
      : '');
  const output =
    group(
      '输出尺寸',
      field('outputWidth', '宽度', 'px') +
        field('outputHeight', '高度', 'px') +
        field('aspectLock', '锁定宽高比'),
    ) +
    group(
      '幕面排布',
      field('outputAuto', '自动排布') +
        action('recalc', '重新计算输出') +
        `<p class="note">区域坐标按左、上、右、下排列，范围为 0 到 1。编辑坐标后切换为手动排布。</p>` +
        rectKeys.map((key, i) => field(key, faceNames[i])).join(''),
    );
  return [model, video, output].map((html, i) => `<section data-panel="${i}">${html}</section>`).join('');
}
// Show the actual normalized rectangles before a source has been selected.
export function layoutPreview(host, state, keys, rects) {
  const names = faceNames;
  const box = host.getBoundingClientRect();
  const ratio = state.outputWidth / state.outputHeight;
  const w = Math.min(box.width * 0.89, box.height * 0.8 * ratio),
    h = w / ratio;
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.style.width = `${w}px`;
  sheet.style.height = `${h}px`;
  keys.forEach((key, i) => {
    const [l, t, r, b] = rects[key];
    if (!state[key] || r <= l || b <= t) return;
    const el = document.createElement('div');
    el.className = `panel-${key}`;
    const width = r - l,
      height = b - t;
    const dims = `${Math.round(r * state.outputWidth) - Math.round(l * state.outputWidth)} × ${Math.round(b * state.outputHeight) - Math.round(t * state.outputHeight)}`;
    Object.assign(el.style, {
      left: `${l * 100}%`,
      top: `${t * 100}%`,
      width: `${width * 100}%`,
      height: `${height * 100}%`,
    });
    el.title = `${names[i]} · ${dims} px`;
    if (width * w >= 32 && height * h >= 22) el.textContent = names[i];
    if (width * w >= 96 && height * h >= 55) {
      const size = document.createElement('small');
      size.textContent = dims;
      el.append(size);
    }
    sheet.append(el);
  });
  const status = document.createElement('span');
  status.textContent = sheet.childElementCount
    ? '展开排布 · 导入视频后预览画面'
    : '请开启幕面并设置有效的输出区域';
  host.replaceChildren(sheet, status);
}
