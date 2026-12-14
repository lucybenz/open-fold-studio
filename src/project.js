export function validateProject(document, defaults, rectKeys) {
  const source = document?.settings || document;
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('项目内容不是参数对象');
  const settings = {};
  for (const [key, defaultValue] of Object.entries(defaults)) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (typeof value !== typeof defaultValue || (typeof value === 'number' && !Number.isFinite(value)))
      throw new Error(`参数 ${key} 的格式不正确`);
    if (['width', 'depth', 'wallHeight'].includes(key) && (value <= 0 || value > 1000))
      throw new Error('模型尺寸应在 0 至 1000 米之间');
    if (['outputWidth', 'outputHeight'].includes(key) && (value < 64 || value > 16384 || value % 2))
      throw new Error('输出尺寸应为 64 至 16384 的偶数');
    if (key === 'fov' && (value < 1 || value > 360)) throw new Error('FOV 应在 1 至 360 度之间');
    if (key.startsWith('crop') && (value < 0 || value >= 100)) throw new Error('边框应在 0 至 100% 之间');
    settings[key] = value;
  }
  const merged = { ...defaults, ...settings };
  if (merged.cropLeft + merged.cropRight >= 100 || merged.cropTop + merged.cropBottom >= 100)
    throw new Error('边框之和必须小于 100%');
  for (const key of rectKeys) {
    if (!Object.hasOwn(source, key)) continue;
    if (typeof source[key] !== 'string') throw new Error('输出区域格式不正确');
    const n = source[key].split(',').map((item) => (item.trim() === '' ? NaN : Number(item)));
    if (n.length !== 4 || n.some((x) => !Number.isFinite(x) || x < 0 || x > 1) || n[0] > n[2] || n[1] > n[3])
      throw new Error('输出区域坐标不正确');
    settings[key] = n.join(', ');
  }
  const tabs = ['model', 'input', 'output', 'live', 'unified'];
  settings.tab = tabs.includes(source.tab) ? source.tab : 'model';
  return settings;
}
