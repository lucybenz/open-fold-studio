export const icons = {
  cube: 'M3 7 12 2l9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v10M7 4.8l9 5',
  globe: 'M2 5h20v14H2zM10 9l5 3-5 3Z',
  output: 'M2 4h20v10H2zM8 4v16h8V4',
  live: 'M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  play: 'M7 4v16l13-8Z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  save: 'M4 3h13l4 4v14H3V3h1Zm3 0v6h9V3M7 21v-8h10v8',
  open: 'M3 18V5h7l2 3h8v3M2 19l3-8h17l-3 8Z',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  frame: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M8 8h8v8H8z',
  reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  grid: 'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
  ruler: 'm2 16 14-14 6 6L8 22ZM6 12l3 3m0-6 2 2m1-5 3 3',
  check: 'M4 12l5 5L20 6',
  fold: 'M4 8l8-5 8 5M4 16l8 5 8-5',
  sliders: 'M3 7h6m4 0h8M3 17h11m4 0h3M9 4h4v6H9zM14 14h4v6h-4z',
  image: 'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1',
  sort: 'M6 4v16m-3-3 3 3 3-3M12 5h9M12 11h7M12 17h4',
  rotate: 'M5 9c-4 2-4 5 0 7s10 2 14 0 4-5 0-7M8 13l-3 3 1 4M12 3v10',
  cursor: 'm5 3 15 9-7 2-3 7Z',
};
export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="${['play', 'stop'].includes(name) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${name === 'pause' ? 3 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}
export const mark = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><path fill="#6ce5ee" d="M1 7 11 2v21L1 28Z"/><path fill="#3093ee" d="m12 2 8 5v21l-8-5Z"/><path fill="#5cd4ff" d="M21 7 31 2v21l-10 5Z"/></svg>`;
