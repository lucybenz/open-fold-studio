const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function prepare(job, source, options) {
  const { width, height, fps, start, end, quality } = options;
  if (
    !source ||
    ![width, height].every((n) => Number.isInteger(n) && n >= 64 && n <= 16384 && n % 2 === 0) ||
    ![25, 30, 60].includes(fps) ||
    ![8, 20, 40].includes(quality) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start
  )
    throw new Error('视频导出参数无效');
  if (path.resolve(source).toLowerCase() === path.resolve(job.destination).toLowerCase())
    throw new Error('请选择与源视频不同的文件名。');
  job.offline = { source, width, height, fps, start, end, quality, written: 0 };
  job.maps = ['x', 'y'].map((axis) => job.temp + '.' + axis + '.pgm');
  const header = `P5\n${width} ${height}\n65535\n`;
  for (const file of job.maps) await fs.writeFile(file, header);
}
async function append(job, data) {
  if (job.cancelled) return;
  const map = job.offline;
  if (
    !map ||
    !(data instanceof ArrayBuffer) ||
    !data.byteLength ||
    data.byteLength % 4 ||
    data.byteLength > 4194304 ||
    map.written + data.byteLength / 4 > map.width * map.height
  )
    throw new Error('无效的映射数据');
  const xy = Buffer.from(data),
    x = Buffer.allocUnsafe(xy.length / 2),
    y = Buffer.allocUnsafe(x.length);
  for (let i = 0, j = 0; i < xy.length; i += 4, j += 2) {
    x[j] = xy[i];
    x[j + 1] = xy[i + 1];
    y[j] = xy[i + 2];
    y[j + 1] = xy[i + 3];
  }
  await Promise.all([fs.appendFile(job.maps[0], x), fs.appendFile(job.maps[1], y)]);
  map.written += xy.length / 4;
}
async function encode(job, progress, children) {
  const { width, height, source, fps, start, end, quality, written } = job.offline;
  if (written !== width * height) throw new Error('幕面映射不完整');
  const mp4 = job.format === 'mp4';
  const codec = mp4
    ? ['-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', '-movflags', '+faststart']
    : ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-cpu-used', '4', '-c:a', 'libopus'];
  const output = path.join(
    path.dirname(job.destination),
    `.${path.basename(job.temp, '.webm')}.part.${job.format}`,
  );
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-progress',
    'pipe:1',
    '-ss',
    String(start),
    '-i',
    source,
    '-i',
    job.maps[0],
    '-i',
    job.maps[1],
    '-filter_complex',
    `[0:v:0]fps=${fps},format=gbrp[v];[v][1:v][2:v]remap,setsar=1,format=yuv420p[out]`,
    '-map',
    '[out]',
    '-map',
    '0:a:0?',
    '-t',
    String(end - start),
    ...codec,
    '-b:v',
    `${quality}M`,
    '-b:a',
    '192k',
    output,
  ];
  try {
    await new Promise((resolve, reject) => {
      const child = spawn('ffmpeg', args, { windowsHide: true });
      job.child = child;
      children.add(child);
      let errors = '',
        pending = '';
      child.stdout.on('data', (chunk) => {
        const lines = (pending + chunk).split('\n');
        pending = lines.pop();
        for (const line of lines)
          if (line.startsWith('out_time_us=')) {
            const time = Number(line.slice(12)) / 1000000;
            if (Number.isFinite(time)) progress(Math.min(1, Math.max(0, time / (end - start))));
          }
      });
      child.stderr.on('data', (data) => (errors = (errors + data).slice(-1200)));
      child.on('error', reject);
      child.on('close', (code) => {
        children.delete(child);
        job.child = null;
        if (code === 0 || job.cancelled) resolve();
        else reject(new Error(errors || '视频编码失败，请检查输出尺寸和磁盘空间。'));
      });
    });
    if (job.cancelled) return null;
    if (!(await fs.stat(output)).size) throw new Error('未生成有效视频');
    await fs.rename(output, job.destination);
    return job.destination;
  } finally {
    await fs.unlink(output).catch(() => {});
  }
}
module.exports = { prepare, append, encode };
