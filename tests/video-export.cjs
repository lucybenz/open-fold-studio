const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const evidence = path.join(__dirname, '../evidence');
const input = path.join(evidence, 'video-export-source.mp4');
let finished = false,
  selection = { canceled: true },
  saveOptions;
app.setPath('userData', path.join(os.tmpdir(), 'foldscreen-video-export-check'));
dialog.showMessageBox = async () => ({ response: 1 });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [input] });
dialog.showSaveDialog = async (_, options) => {
  saveOptions = options;
  return selection;
};
async function finish(error, result) {
  if (finished) return;
  finished = true;
  const report = error ? { passed: false, error: error.stack } : { passed: true, ...result };
  await fs.writeFile(path.join(evidence, 'video-export-result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  for (const window of BrowserWindow.getAllWindows()) window.destroy();
  app.exit(error ? 1 : 0);
}
app.on('browser-window-created', (_, window) => {
  window.webContents.once('did-finish-load', async () => {
    const js = (code) => window.webContents.executeJavaScript(code, true);
    try {
      assert.equal((await js('window.desktop.capabilities()')).ffmpeg, true);
      await js(`(async()=>{
        document.querySelector('#choose-video').click();
        for(let i=0;i<100;i++){
          if(document.querySelector('#source-video').readyState>=2)return;
          await new Promise(resolve=>setTimeout(resolve,50));
        }throw new Error('Input video did not load');
      })()`);
      const exports = [];
      const source = await js(
        `(()=>{const v=document.querySelector('#source-video');const c=document.createElement('canvas');c.width=320;c.height=180;const ctx=c.getContext('2d');try{ctx.drawImage(v,0,0);const pixels=ctx.getImageData(0,0,320,180).data;return {ready:v.readyState,sourcePixels:pixels.filter((p,i)=>i%4!==3&&p>50).length};}catch(error){return {error:String(error)};}})()`,
      );
      assert(source.sourcePixels > 1000, source.error || 'Input video has no visible pixels');
      for (const format of ['mp4', 'webm']) {
        const selected = await js(
          `(()=>{document.querySelector('.left-actions [data-action="export"]').click();const f=document.querySelector('#export-form');return {defaultFormat:f.elements.format.value,formats:[...f.elements.format.options].map(o=>o.value)};})()`,
        );
        assert.equal(selected.defaultFormat, 'mp4');
        assert.deepEqual(selected.formats, ['mp4', 'webm']);
        if (format === 'mp4') {
          await js(
            'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
          );
          await fs.writeFile(
            path.join(evidence, 'video-dialog.png'),
            (await window.webContents.capturePage()).resize({ width: window.getContentSize()[0] }).toPNG(),
          );
        }
        selection = {
          canceled: false,
          filePath: path.join(evidence, format === 'mp4' ? 'video-export-mp4' : 'video-export-webm.mp4'),
        };
        await js(
          `(()=>{const f=document.querySelector('#export-form');f.elements.format.value=${JSON.stringify(format)};f.elements.width.value=320;f.elements.height.value=180;f.elements.start.value=0;f.elements.end.value=2;f.requestSubmit();})()`,
        );
        if (format === 'mp4') {
          window.minimize();
          assert(window.isMinimized());
        }
        await js(`(async()=>{
          for(let i=0;i<400;i++){
            const status=document.querySelector('#status-message').textContent;
            const error=document.querySelector('#export-error').textContent;
            if(error||status.startsWith('导出失败'))throw new Error(error||status);
            if(status==='导出完成'&&!document.querySelector('#export-dialog').open&&!document.querySelector('#export-progress').open)return;
            await new Promise(resolve=>setTimeout(resolve,50));
          }throw new Error('Export timed out');
        })()`);
        if (window.isMinimized()) window.restore();
        assert.equal(saveOptions.defaultPath, `折幕输出.${format}`);
        assert.deepEqual(saveOptions.filters[0].extensions, [format]);
        const destination = path.join(evidence, `video-export-${format}.${format}`);
        const probe = JSON.parse(
          execFileSync(
            'ffprobe',
            ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', destination],
            { windowsHide: true, encoding: 'utf8' },
          ),
        );
        const video = probe.streams.find((stream) => stream.codec_type === 'video');
        const audio = probe.streams.find((stream) => stream.codec_type === 'audio');
        assert(video);
        assert.equal(video.width, 320);
        assert.equal(video.height, 180);
        assert(audio, 'Source audio must be included');
        const packets = JSON.parse(
          execFileSync(
            'ffprobe',
            [
              '-v',
              'error',
              '-select_streams',
              'v:0',
              '-show_entries',
              'packet=pts_time',
              '-of',
              'json',
              destination,
            ],
            { windowsHide: true, encoding: 'utf8' },
          ),
        ).packets;
        const duration =
          Number(probe.format.duration) || Math.max(...packets.map((packet) => Number(packet.pts_time)));
        assert(Math.abs(duration - 2) < 0.06);
        assert.equal(packets.length, 60);
        assert.equal(video.avg_frame_rate, '30/1');
        if (format === 'mp4') {
          assert(probe.format.format_name.includes('mp4'));
          assert.equal(video.codec_name, 'h264');
          assert.equal(audio.codec_name, 'aac');
        } else {
          assert(probe.format.format_name.includes('webm'));
          assert(['vp8', 'vp9'].includes(video.codec_name));
          assert.equal(audio.codec_name, 'opus');
        }
        const frame = execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-ss',
            '1',
            '-i',
            destination,
            '-frames:v',
            '1',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgb24',
            'pipe:1',
          ],
          { windowsHide: true },
        );
        const visibleSamples = frame.filter((value) => value > 50).length;
        assert(visibleSamples > 1000, 'Exported video must contain the source image');
        const second = execFileSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-ss',
            '1.6',
            '-i',
            destination,
            '-frames:v',
            '1',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgb24',
            'pipe:1',
          ],
          { windowsHide: true },
        );
        assert.equal(second.length, frame.length);
        const motion = frame.filter((v, i) => Math.abs(v - second[i]) > 30).length;
        assert(motion > 200, 'Video must contain moving frames');
        exports.push({
          format,
          file: destination,
          container: probe.format.format_name,
          codec: video.codec_name,
          audio: audio.codec_name,
          width: video.width,
          height: video.height,
          duration,
          visibleSamples,
          motion,
          minimized: format === 'mp4',
        });
      }
      // Map multiple strips, a partial range and a silent input without relying on wall time.
      const silent = path.join(evidence, 'video-test-silent.mp4');
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', input, '-an', '-c:v', 'copy', silent], {
        windowsHide: true,
      });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [silent] });
      selection = { canceled: false, filePath: path.join(evidence, 'video-test-hd.mp4') };
      await js(`(async()=>{
        document.querySelector('.import-button').click();
        for(let i=0;i<120;i++){
          if(document.querySelector('#media-info').textContent.includes('silent')&&document.querySelector('#source-video').readyState>=2)break;
          await new Promise(resolve=>setTimeout(resolve,40));
        }
        document.querySelector('[data-tab="output"]').click();
        document.querySelector('.left-actions [data-action="export"]').click();
        const form=document.querySelector('#export-form');
        form.elements.width.value=1920;form.elements.height.value=1080;form.elements.fps.value=25;
        form.elements.start.value=0.5;form.elements.end.value=1.5;
        form.requestSubmit();
        for(let i=0;i<400;i++){
          const status=document.querySelector('#status-message').textContent;
          if(status.startsWith('导出失败'))throw new Error(status);
          if(status==='导出完成'&&!document.querySelector('#export-dialog').open&&!document.querySelector('#export-progress').open)return;
          await new Promise(resolve=>setTimeout(resolve,50));
        }throw new Error('HD export timed out');
      })()`);
      const hd = JSON.parse(
        execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', selection.filePath], {
          windowsHide: true,
          encoding: 'utf8',
        }),
      );
      assert.equal(hd.streams.length, 1);
      assert.equal(hd.streams[0].width, 1920);
      assert.equal(hd.streams[0].height, 1080);
      assert.equal(hd.streams[0].nb_frames, '25');
      const rgb = execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-ss',
          '0.5',
          '-i',
          selection.filePath,
          '-frames:v',
          '1',
          '-vf',
          'scale=320:180',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ],
        { windowsHide: true },
      );
      const sample = (x, y) => [...rgb.subarray((320 * y + x) * 3, (320 * y + x) * 3 + 3)];
      assert(Math.max(...sample(20, 150)) < 20);
      assert(Math.max(...sample(160, 150)) > 90);
      assert(Math.max(...sample(45, 45)) > 90);
      const savedBytes = await fs.readFile(selection.filePath);
      await js(`(async()=>{
        document.querySelector('.left-actions [data-action="export"]').click();
        const form=document.querySelector('#export-form');form.elements.width.value=1920;form.elements.height.value=1080;form.requestSubmit();
        for(let i=0;i<200;i++){
          if(document.querySelector('#export-progress').open)document.querySelector('#cancel-export').click();
          if(document.querySelector('#status-message').textContent==='已取消导出')return;
          await new Promise(resolve=>setTimeout(resolve,10));
        }throw new Error('Cancellation timed out');
      })()`);
      assert.deepEqual(await fs.readFile(selection.filePath), savedBytes);
      // The IPC also defaults to MP4 and appends the proper extension.
      selection = { canceled: false, filePath: path.join(evidence, 'cancelled-export') };
      const defaultJob = await js('window.desktop.beginExport()');
      assert.equal(defaultJob.format, 'mp4');
      assert(defaultJob.destination.endsWith('.mp4'));
      await js(`window.desktop.cancelExport(${JSON.stringify(defaultJob.id)})`);
      assert.equal(await js(`window.desktop.finishExport(${JSON.stringify(defaultJob.id)},false)`), null);
      await assert.rejects(fs.access(defaultJob.destination));
      selection = { canceled: true };
      assert.equal(await js("window.desktop.beginExport('mp4')"), null);
      const invalid = await js("window.desktop.beginExport('avi').then(()=>false,()=>true)");
      assert(invalid);
      await finish(null, {
        defaultFormat: 'mp4',
        exports,
        hdSilentFrames: 25,
        cancelPreservedExisting: true,
        extensionCorrected: true,
        cancelledWithoutOutput: true,
        invalidFormatRejected: true,
      });
    } catch (error) {
      await finish(error);
    }
  });
});
setTimeout(() => finish(new Error('Video export check timed out')), 60000);
try {
  require('node:fs').mkdirSync(evidence, { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000',
      '-t',
      '3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      input,
    ],
    { windowsHide: true },
  );
  require(process.argv[2] ? path.resolve(process.argv[2]) : '../electron/main.cjs');
} catch (error) {
  finish(error);
}
