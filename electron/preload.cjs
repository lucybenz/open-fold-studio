const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  openVideo: () => ipcRenderer.invoke('video:open'),
  restoreVideo: (path) => ipcRenderer.invoke('video:restore', path),
  saveProject: (data) => ipcRenderer.invoke('project:save', data),
  saveReference: (data) => ipcRenderer.invoke('reference:save', data),
  openProject: () => ipcRenderer.invoke('project:open'),
  lastProject: () => ipcRenderer.invoke('project:last'),
  windowAction: (action) => ipcRenderer.invoke('window:action', action),
  beginExport: (format = 'mp4') => ipcRenderer.invoke('export:begin', format),
  prepareMapping: (id, options) => ipcRenderer.invoke('export:prepare', id, options),
  writeMapping: (id, data) => ipcRenderer.invoke('export:map', id, data),
  onProgress: (callback) => {
    const listener = (_, id, value) => callback(id, value);
    ipcRenderer.on('export:progress', listener);
    return () => ipcRenderer.removeListener('export:progress', listener);
  },
  writeExport: (id, data) => ipcRenderer.invoke('export:write', id, data),
  finishExport: (id, cancelled) => ipcRenderer.invoke('export:finish', id, cancelled),
  cancelExport: (id) => ipcRenderer.invoke('export:cancel', id),
  capabilities: () => ipcRenderer.invoke('capabilities'),
  setDecoder: (mode) => ipcRenderer.invoke('decoder:set', mode),
});
