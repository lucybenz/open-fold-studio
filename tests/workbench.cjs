const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'openfold-check-'));
app.setPath('userData', tmp);
const evidence = path.join(__dirname, '../evidence');
fs.mkdirSync(evidence, { recursive: true });
const project = path.join(tmp, '场景.json');
const reference = path.join(tmp, '透视图.svg');
dialog.showSaveDialog = async (_, opts) => ({
  canceled: false,
  filePath: opts.filters[0].extensions[0] === 'json' ? project : reference,
});
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] });
const report = { errors: [] };
function done(error) {
  if (error) report.errors.push(error.stack);
  report.passed = !report.errors.length;
  fs.writeFileSync(path.join(evidence, 'workbench-result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  app.exit(report.passed ? 0 : 1);
}
setTimeout(() => done(new Error('Timeout')), 35000);
app.on('browser-window-created', (_, win) => {
  const page = win.webContents;
  const js = (code) => page.executeJavaScript(code, true);
  const frame = () =>
    js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  const click = async (selector) => {
    await js(`document.querySelector(${JSON.stringify(selector)}).click();true`);
    await frame();
  };
  const capture = async (name) =>
    fs.writeFileSync(
      path.join(evidence, name + '.png'),
      (await page.capturePage()).resize({ width: win.getContentSize()[0] }).toPNG(),
    );
  const waitFor = async (query) => {
    for (let i = 0; i < 100; i++) {
      if (await js(query)) return;
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error('Timed out: ' + query);
  };
  page.on('console-message', (event) => {
    if (/Uncaught|Shader Error/.test(event.message || '')) report.errors.push(event.message);
  });
  page.once('did-finish-load', async () => {
    try {
      await frame();
      assert.equal(win.getTitle(), '开源折幕终结者 0.1');
      await js(
        `window.draws=0;const originalDraw=WebGL2RenderingContext.prototype.drawArrays;WebGL2RenderingContext.prototype.drawArrays=function(...a){window.draws++;return originalDraw.apply(this,a)};true`,
      );
      await click('[data-camera=right]');
      assert(await js('window.draws>0'));
      await js('window.draws=0');
      await frame();
      await frame();
      report.idleDraws = await js('window.draws');
      assert.equal(report.idleDraws, 0);
      const validateLayout = async () =>
        js(`(()=>{
      const box=s=>document.querySelector(s).getBoundingClientRect();
      const onScreen=s=>{const b=box(s);return b.width>0&&b.height>0&&b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight&&b.top>=0;};
      const render=box('#three-view canvas[aria-label]'),guides=box('#annotations');
      return {width:innerWidth,height:innerHeight,aligned:['width','height','left','top'].every(key=>Math.abs(render[key]-guides[key])<1),accessible:['[data-action=export]','[data-action=export-reference]','.import-button','[data-tab=unified]','#timeline'].every(onScreen),topFits:box('.import-button').right<=innerWidth-135,fit:document.body.scrollWidth<=innerWidth};})()`);
      report.desktop = await validateLayout();
      await click('[data-viewpoint="0"]');
      await capture('workbench');
      for (const key of ['input', 'output', 'live', 'unified', 'model']) {
        await click(`[data-tab=${key}]`);
        assert(
          await js(`document.querySelector('[data-tab=${key}]').getAttribute('aria-selected')==='true'`),
        );
        if (['input', 'output'].includes(key)) await capture('panel-' + key);
      }
      await js(
        `window.widthInput=document.querySelector('#prop-width');widthInput.value='10';widthInput.dispatchEvent(new Event('change',{bubbles:true}));true`,
      );
      assert(
        await js(
          `widthInput===document.querySelector('#prop-width')&&document.querySelector('#prop-outputHeight').value==='3456'`,
        ),
      );
      await click('[data-tab=output]');
      assert(
        await js(
          `document.querySelectorAll('#layout-preview .sheet>div').length===4 && document.querySelector('.panel-front').innerText.includes('3840')`,
        ),
      );
      await click('[data-tab=model]');
      await js(`widthInput.value='7';widthInput.dispatchEvent(new Event('change',{bubbles:true}));true`);
      report.liveLayout = true;
      await click('#prop-ceiling');
      assert(await js("document.querySelector('#prop-ceiling').checked"));
      await click('#prop-ceiling');
      await click('#size-guide');
      assert(await js("document.querySelector('#annotations').hidden"));
      await click('#size-guide');
      await click('#grid-guide');
      await click('#grid-guide');
      for (const [i, angle] of [
        [1, 0],
        [2, 89.99],
        [3, 90],
        [0, 9],
      ]) {
        await click(`[data-viewpoint="${i}"]`);
        assert.equal(
          Number(await js(`document.querySelector('#prop-${i === 2 ? 'pitch' : 'yaw'}').value`)),
          angle,
        );
      }
      await click('[data-camera=right]');
      const point = await js(
        `(()=>{const b=document.querySelector('#three-view').getBoundingClientRect();return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}})()`,
      );
      page.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1, modifiers: ['alt'] });
      page.sendInputEvent({
        type: 'mouseMove',
        x: point.x + 24,
        y: point.y + 25,
        modifiers: ['leftButtonDown', 'alt'],
      });
      page.sendInputEvent({
        type: 'mouseUp',
        x: point.x + 24,
        y: point.y + 25,
        button: 'left',
        clickCount: 1,
      });
      await frame();
      await js(
        `document.querySelector('#three-view canvas[aria-label]').dispatchEvent(new WheelEvent('wheel',{deltaY:50}));true`,
      );
      await frame();
      await click('[data-action=save]');
      await waitFor("document.querySelector('#status-message').textContent==='项目已保存'");
      const saved = JSON.parse(fs.readFileSync(project, 'utf8'));
      assert.notEqual(saved.settings.yaw, 9);
      assert.equal(saved.view.autoFit, false);
      assert.notEqual(saved.view.target[0], 0);
      const exportSvg = async () => {
        await click('[data-action=export-reference]');
        await js(
          `document.querySelector('#reference-form').elements.format.value='svg';document.querySelector('#reference-form').requestSubmit();true`,
        );
        await waitFor("!document.querySelector('#reference-dialog').open");
        return fs.readFileSync(reference, 'utf8');
      };
      const before = await exportSvg();
      assert(before.includes('<path'));
      assert(!before.includes('<text'));
      await click('[data-action=reset-preview]');
      await click('[data-action=load]');
      await waitFor("document.querySelector('#status-message').textContent==='项目已载入'");
      assert.equal(await exportSvg(), before);
      report.viewRestored = true;
      await click('[data-menu="4"]');
      await click('[data-action=about]');
      assert(await js("document.querySelector('#about-dialog').innerText.includes('开源折幕终结者 0.1')"));
      await click('#about-dialog [data-dialog-close]');
      win.setSize(800, 600);
      await waitFor('innerWidth<=805');
      await frame();
      await click('[data-viewpoint="0"]');
      report.compact = await validateLayout();
      await capture('compact');
      await click('[data-action=export-reference]');
      await capture('reference-dialog');
      for (const m of [report.desktop, report.compact])
        assert(m.aligned && m.accessible && m.topFits && m.fit);
      done();
    } catch (e) {
      done(e);
    }
  });
});
require(process.argv[2] ? path.resolve(process.argv[2]) : '../electron/main.cjs');
