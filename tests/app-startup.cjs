const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const failures = [];
const resultPath = path.join(__dirname, '../evidence/app-startup-result.json');
let finished = false;
async function finish(result, code) {
  if (finished) return;
  finished = true;
  await fs.mkdir(path.dirname(resultPath), { recursive: true });
  await fs.writeFile(resultPath, JSON.stringify({ ...result, failures }, null, 2));
  console.log(JSON.stringify({ ...result, failures }));
  for (const window of BrowserWindow.getAllWindows()) window.destroy();
  app.exit(code);
}
app.setPath('userData', path.join(os.tmpdir(), 'foldscreen-startup-check'));
app.on('browser-window-created', (_, window) => {
  window.webContents.on('console-message', event => {
    if (/Uncaught|Shader Error/.test(event.message || '')) failures.push(event.message);
  });
  window.webContents.on('did-fail-load', (_, code, description) => failures.push(`${code}: ${description}`));
  window.webContents.once('did-finish-load', async () => {
    try {
      const result = await window.webContents.executeJavaScript(`(async () => {
        const errors = [];
        addEventListener('error', event => errors.push(event.message));
        addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const canvas = document.querySelector('#three-view canvas[aria-label]');
        let litPixels = 0;
        if (canvas) {
          const gl = canvas.getContext('webgl2');
          const data = new Uint8Array(canvas.width * canvas.height * 4);
          gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
          for(let i=0;i<data.length;i+=4)if(data[i]>60||data[i+1]>60||data[i+2]>60)litPixels++;
        }
        const referenceButton=document.querySelector('.left-actions [data-action="export-reference"]');
        const bounds=referenceButton?.getBoundingClientRect();
        const sidebar=document.querySelector('.properties').getBoundingClientRect();
        return {title:document.title,desktopBridge:typeof window.desktop?.openVideo==='function',tabs:document.querySelectorAll('.view-tab').length,propertyInputs:document.querySelectorAll('#properties input,#properties select').length,canvas:canvas?{width:canvas.width,height:canvas.height,litPixels}:null,icons:document.querySelectorAll('.tab-icon svg').length,referenceButtonVisible:!!bounds&&bounds.top>=sidebar.top&&bounds.bottom<=sidebar.bottom&&bounds.bottom<innerHeight,capabilities:await window.desktop.capabilities(),errors};
      })()`);
      const image = await window.webContents.capturePage();
      await fs.mkdir(path.dirname(resultPath), { recursive: true });
      await fs.writeFile(path.join(__dirname, '../evidence/app-startup.png'), image.toPNG());
      const passed = result.title==='开源折幕终结者 0.1' && result.desktopBridge && result.tabs === 5 && result.propertyInputs > 20 && result.canvas?.litPixels > 0 && result.icons === 5 && result.referenceButtonVisible && result.errors.length === 0 && failures.length === 0;
      await finish({ passed, ...result }, passed ? 0 : 1);
    } catch(error) { await finish({ passed:false, error:error.stack },1); }
  });
});
setTimeout(() => finish({ passed:false, error:'Startup timed out after 25 seconds' },1),25000);
require(process.argv[2] ? path.resolve(process.argv[2]) : '../electron/main.cjs');
