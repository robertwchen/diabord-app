// The only thing Diabord's page can tell the window: which theme was picked, so the title bar matches.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', { theme: (t) => ipcRenderer.send('theme', String(t)) });
