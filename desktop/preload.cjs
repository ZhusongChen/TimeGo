const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('timegoDesktop', {
  request: options => ipcRenderer.invoke('timego:dav', options),
  loadLogin: () => ipcRenderer.invoke('timego:load-login'),
  saveLogin: value => ipcRenderer.invoke('timego:save-login', value),
});
