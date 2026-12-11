const { contextBridge, ipcRenderer } = require('electron');
const bootId = ipcRenderer.sendSync('lc:get-boot-id');
contextBridge.exposeInMainWorld('lojasCloudDesktop', {
  isDesktop: true,
  bootId,
  platform: process.platform,
  // Baixa a versão mais recente do site (Vercel) e reinicia o app
  forceUpdate: () => ipcRenderer.invoke('lc:force-update'),
  checkUpdate: (currentVersion, currentBuildId) => ipcRenderer.invoke('lc:check-update', currentVersion, currentBuildId),
  getInfo: () => ipcRenderer.invoke('lc:info'),
  alertSync: (msg) => ipcRenderer.sendSync('lc:alert', msg == null ? '' : String(msg)),
  confirmSync: (msg) => ipcRenderer.sendSync('lc:confirm', msg == null ? '' : String(msg)),
  refocusWindow: (hard = false) => ipcRenderer.sendSync('lc:refocus', Boolean(hard)),
  setActiveSession: (info) => ipcRenderer.send('lc:set-active-session', info),
  clearActiveSession: () => ipcRenderer.send('lc:clear-active-session'),
});
