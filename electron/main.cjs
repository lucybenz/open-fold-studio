const { app, BrowserWindow, ipcMain, dialog, protocol, net } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const syncfs = require('node:fs');
const { pathToFileURL } = require('node:url');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'foldmedia',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
const offline = require('./offline.cjs');
const media = new Map(),
  jobs = new Map(),
  children = new Set();
let win,
  ffmpegAvailable = false;
const decoderPath = path.join(app.getPath('userData'), 'decoder.json');
let decoderMode = '自动';
try {
  const saved = JSON.parse(syncfs.readFileSync(decoderPath, 'utf8'));
  if (['自动', '软件解码', '硬件解码'].includes(saved.mode)) decoderMode = saved.mode;
  if (decoderMode === '软件解码') app.disableHardwareAcceleration();
} catch {}
const workdir = path.join(os.tmpdir(), 'open-fold-studio');
function runFFmpeg(args, owner) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true });
    if (owner) owner.child = child;
    children.add(child);
    let errors = '';
    child.stderr.on('data', (data) => (errors = (errors + data).slice(-3000)));
    child.on('error', reject);
    child.on('close', (code) => {
      children.delete(child);
      code === 0 ? resolve() : reject(new Error(owner?.cancelled ? '已取消导出' : errors || '视频处理失败'));
    });
  });
}
async function resolveVideo(file) {
  if (!file || typeof file !== 'string' || !path.isAbsolute(file)) return null;
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw new Error('视频文件不存在');
  const supported = ['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.ogv'];
  let playback = file;
  if (!supported.includes(path.extname(file).toLowerCase())) {
    if (!ffmpegAvailable) throw new Error('此格式需要本机 FFmpeg，当前无法找到。请选择 MP4 或 WebM。');
    const hash = crypto.createHash('sha256').update(`${file}:${stat.size}:${stat.mtimeMs}`).digest('hex');
    playback = path.join(workdir, hash + '.mp4');
    try {
      await fs.access(playback);
    } catch {
      await runFFmpeg([
        '-y',
        '-i',
        file,
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        playback,
      ]);
    }
  }
  const id = crypto.randomUUID();
  media.clear();
  media.set(id, playback);
  return { url: `foldmedia://local/${id}`, name: path.basename(file), path: file };
}
function installHandlers() {
  ipcMain.handle('reference:save', async (_, data) => {
    if (
      !data ||
      !['png', 'svg'].includes(data.format) ||
      !(data.bytes instanceof ArrayBuffer) ||
      data.bytes.byteLength > 128 * 1024 * 1024
    )
      throw new Error('无效的参考图文件');
    const buffer = Buffer.from(data.bytes);
    if (
      data.format === 'png' &&
      (buffer.length < 8 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    )
      throw new Error('无效的 PNG 图片');
    if (
      data.format === 'svg' &&
      !buffer.toString('utf8').startsWith('<svg xmlns="http://www.w3.org/2000/svg"')
    )
      throw new Error('无效的 SVG 文件');
    const picked = await dialog.showSaveDialog(win, {
      title: '导出透视参考图',
      defaultPath: path.basename(data.filename || `折幕透视参考图.${data.format}`),
      filters: [{ name: data.format === 'png' ? 'PNG 图片' : 'SVG 矢量线稿', extensions: [data.format] }],
    });
    if (picked.canceled) return null;
    const destination =
      path.extname(picked.filePath).toLowerCase() === `.${data.format}`
        ? picked.filePath
        : `${picked.filePath}.${data.format}`;
    await fs.writeFile(destination, buffer);
    return destination;
  });
  ipcMain.handle('decoder:set', async (_, mode) => {
    if (!['自动', '软件解码', '硬件解码'].includes(mode)) throw new Error('无效解码设置');
    await fs.writeFile(decoderPath, JSON.stringify({ mode }), 'utf8');
    return true;
  });
  ipcMain.handle('video:open', async () => {
    const picked = await dialog.showOpenDialog(win, {
      title: '选择视频文件',
      properties: ['openFile'],
      filters: [
        {
          name: '视频文件',
          extensions: ['mp4', 'wmv', 'avi', 'mov', 'mkv', 'webm', 'm4v', 'mpeg', 'mpg', 'ogv'],
        },
      ],
    });
    if (picked.canceled) return null;
    return resolveVideo(picked.filePaths[0]);
  });
  ipcMain.handle('video:restore', async (_, file) => resolveVideo(file));
  ipcMain.handle('project:save', async (_, data) => {
    if (!data || data.version !== 2) throw new Error('无效项目');
    const picked = await dialog.showSaveDialog(win, {
      title: '保存项目',
      defaultPath: '折幕项目.json',
      filters: [{ name: '折幕项目', extensions: ['json'] }],
    });
    if (picked.canceled) return null;
    const serialized = JSON.stringify(data, null, 2);
    await fs.writeFile(picked.filePath, serialized, 'utf8');
    await fs.writeFile(path.join(app.getPath('userData'), 'last-project.json'), serialized, 'utf8');
    return picked.filePath;
  });
  ipcMain.handle('project:open', async () => {
    const picked = await dialog.showOpenDialog(win, {
      title: '打开折幕项目',
      properties: ['openFile'],
      filters: [{ name: '折幕项目', extensions: ['json'] }],
    });
    if (picked.canceled) return null;
    const stat = await fs.stat(picked.filePaths[0]);
    if (stat.size > 1024 * 1024) throw new Error('项目文件过大');
    return JSON.parse(await fs.readFile(picked.filePaths[0], 'utf8'));
  });
  ipcMain.handle('project:last', async () => {
    try {
      return JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'last-project.json'), 'utf8'));
    } catch {
      return null;
    }
  });
  ipcMain.handle('window:action', async (_, action) => {
    if (action === 'minimize') win.minimize();
    if (action === 'maximize') {
      win.isMaximized() ? win.unmaximize() : win.maximize();
    }
    if (action === 'close') win.close();
  });
  ipcMain.handle('export:begin', async (_, format = 'mp4') => {
    if (jobs.size) throw new Error('已有导出任务正在进行');
    if (!['mp4', 'webm'].includes(format)) throw new Error('无效的视频输出格式');
    if (format === 'mp4' && !ffmpegAvailable)
      throw new Error('MP4 导出需要本机 FFmpeg，当前未找到。请安装 FFmpeg 后重启软件，或选择 WebM 格式。');
    const picked = await dialog.showSaveDialog(win, {
      title: `导出折幕视频（${format.toUpperCase()}）`,
      defaultPath: `折幕输出.${format}`,
      filters: [{ name: `${format.toUpperCase()} 视频`, extensions: [format] }],
    });
    if (picked.canceled) return null;
    const extension = path.extname(picked.filePath).toLowerCase();
    const destination =
      extension === `.${format}`
        ? picked.filePath
        : ['.mp4', '.webm'].includes(extension)
          ? picked.filePath.slice(0, -extension.length) + `.${format}`
          : `${picked.filePath}.${format}`;
    if (destination !== picked.filePath && syncfs.existsSync(destination)) {
      const choice = await dialog.showMessageBox(win, {
        type: 'question',
        message: `${path.basename(destination)} 已存在，是否替换？`,
        buttons: ['取消', '替换'],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice.response !== 1) return null;
    }
    const id = crypto.randomUUID(),
      temp = path.join(workdir, id + '.webm');
    await fs.writeFile(temp, Buffer.alloc(0));
    jobs.set(id, { temp, destination, format });
    return { id, format, destination };
  });
  ipcMain.handle('export:prepare', async (_, id, options) => {
    const job = jobs.get(id);
    if (!job || job.offline || !ffmpegAvailable) throw new Error('无法开始离线导出');
    const uri = new URL(options.url);
    if (uri.protocol !== 'foldmedia:' || uri.hostname !== 'local') throw new Error('请重新选择源视频');
    await offline.prepare(job, media.get(uri.pathname.slice(1)), options);
  });
  ipcMain.handle('export:map', (_, id, data) => offline.append(jobs.get(id), data));
  ipcMain.handle('export:write', async (_, id, buffer) => {
    const job = jobs.get(id);
    if (!job) throw new Error('导出任务不存在');
    const bytes = Buffer.from(buffer);
    if (bytes.length > 64 * 1024 * 1024) throw new Error('数据块过大');
    await fs.appendFile(job.temp, bytes);
  });
  ipcMain.handle('export:cancel', (_, id) => {
    const job = jobs.get(id);
    if (job) {
      job.cancelled = true;
      job.child?.kill();
    }
    return true;
  });
  ipcMain.handle('export:finish', async (_, id, cancelled) => {
    const job = jobs.get(id);
    if (!job) return null;

    try {
      if (cancelled || job.cancelled) return null;
      if (job.offline)
        return await offline.encode(
          job,
          (progress) => {
            if (!win.isDestroyed()) win.webContents.send('export:progress', id, progress);
          },
          children,
        );
      if (job.format !== 'webm') throw new Error('未准备好 MP4 导出');
      await fs.copyFile(job.temp, job.destination);
      return job.destination;
    } finally {
      jobs.delete(id);
      await fs.unlink(job.temp).catch(() => {});
      for (const file of job.maps || []) await fs.unlink(file).catch(() => {});
    }
  });
  ipcMain.handle('capabilities', () => ({ native: true, ffmpeg: ffmpegAvailable, decoder: decoderMode }));
}
app.whenReady().then(async () => {
  await fs.mkdir(workdir, { recursive: true });
  try {
    await runFFmpeg(['-version']);
    ffmpegAvailable = true;
  } catch {}
  protocol.handle('foldmedia', async (request) => {
    const id = new URL(request.url).pathname.slice(1),
      file = media.get(id);
    if (!file) return new Response('Not found', { status: 404 });
    const response = await net.fetch(pathToFileURL(file).href, { headers: request.headers });
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  });
  installHandlers();
  win = new BrowserWindow({
    width: 1350,
    height: 880,
    minWidth: 800,
    minHeight: 600,
    title: '开源折幕终结者 0.1',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#181c22', symbolColor: '#d8dfe9', height: 48 },
    backgroundColor: '#181c22',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.on('close', (event) => {
    if (jobs.size) {
      event.preventDefault();
      dialog.showMessageBox(win, {
        type: 'info',
        message: '正在导出视频，请完成或取消导出后再关闭窗口。',
        buttons: ['确定'],
      });
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) event.preventDefault();
  });
  win.setMenu(null);
  await win.loadFile(path.join(__dirname, '../dist/index.html'));
});
app.on('window-all-closed', () => {
  for (const child of children) child.kill();
  app.quit();
});
