const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lojasCloudDesktop', {
  isDesktop: true,
  platform: process.platform,
  // Baixa a versão mais recente do site (Vercel) e reinicia o app
  forceUpdate: () => ipcRenderer.invoke('lc:force-update'),
  checkUpdate: (currentVersion, currentBuildId) => ipcRenderer.invoke('lc:check-update', currentVersion, currentBuildId),
  getInfo: () => ipcRenderer.invoke('lc:info'),
});
