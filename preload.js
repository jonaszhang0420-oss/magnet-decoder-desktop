'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopClipboard', {
  readText: () => ipcRenderer.invoke('clipboard:read'),
  writeText: text => ipcRenderer.invoke('clipboard:write', text),
});
