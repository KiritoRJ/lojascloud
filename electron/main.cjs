// Lojas Cloud - Aplicativo Desktop (Windows)
// Abre o sistema numa janela própria (Electron), SEM precisar do Google Chrome instalado.
// Um servidor local (127.0.0.1) serve o sistema + as rotas /api. Os dados ficam no
// IndexedDB (offline) e sincronizam com o Supabase quando houver internet.
const { app, BrowserWindow, session, shell, dialog, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');

const isDev = !app.isPackaged;
const APP_BOOT_ID = crypto.randomUUID();
let mainWindow = null;
let serverPort = null;
let activeDesktopSession = null;
let isDisconnectingOnExit = false;

// ---------- instância única ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
    mainWindow.focus();
  }
});

// ---------- porta fixa (mantém o mesmo "origin" => IndexedDB/localStorage preservados) ----------
const PREFERRED_PORT = 38417;
function isPortFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}
async function pickPort() {
  if (await isPortFree(PREFERRED_PORT)) return PREFERRED_PORT;
  // se estiver ocupada, usa outra (o cache offline ficará separado nesse caso)
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

// ---------- .env (chaves) ----------
// Procura em: %APPDATA%\Lojas Cloud\.env  (edite aqui sem recompilar)
// Se não existir, copia o .env que foi empacotado junto.
function prepareEnvFile() {
  const userEnv = path.join(app.getPath('userData'), '.env');
  if (!fs.existsSync(userEnv)) {
    const bundled = isDev
      ? path.join(__dirname, '..', '.env')
      : path.join(process.resourcesPath, 'env.default');
    try { if (fs.existsSync(bundled)) fs.copyFileSync(bundled, userEnv); } catch (e) { console.warn(e); }
  }
  // completa a cópia do %APPDATA% com chaves LC_* que existam só no .env do projeto/instalador
  try {
    const bundled = isDev
      ? path.join(__dirname, '..', '.env')
      : path.join(process.resourcesPath, 'env.default');
    if (fs.existsSync(bundled) && fs.existsSync(userEnv)) {
      const src = fs.readFileSync(bundled, 'utf8');
      let dst = fs.readFileSync(userEnv, 'utf8');
      for (const key of ['LC_UPDATE_URL', 'LC_GITHUB_REPO', 'LC_GITHUB_BRANCH', 'LC_GITHUB_TOKEN']) {
        const m = src.match(new RegExp('^\\s*' + key + '\\s*=\\s*(.+?)\\s*$', 'm'));
        const has = new RegExp('^\\s*' + key + '\\s*=\\s*\\S', 'm').test(dst);
        if (m && !has) {
          dst = dst.replace(new RegExp('^\\s*' + key + '\\s*=.*$\\r?\\n?', 'm'), '');
          dst += (dst.endsWith('\n') || !dst ? '' : '\n') + key + '=' + m[1].replace(/^["']|["']$/g, '') + '\n';
          fs.writeFileSync(userEnv, dst);
        }
      }
    }
  } catch (e) { console.warn('Não foi possível sincronizar o .env:', e); }
  return userEnv;
}


// ---------- ATUALIZAÇÃO A PARTIR DO SITE (Vercel) ----------
// O botão "Forçar Atualização" baixa os arquivos publicados no site e passa a usá-los
// no lugar dos que vieram dentro do .exe. Os dados (OS, vendas...) NÃO são tocados.
// Endereço do site: variável LC_UPDATE_URL no .env (ex.: https://meusistema.vercel.app)
const UPDATE_DIR = () => path.join(app.getPath('userData'), 'web-update');
const UPDATE_TMP = () => path.join(app.getPath('userData'), 'web-update-tmp');
const UPDATE_OLD = () => path.join(app.getPath('userData'), 'web-update-old');

function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }

let updatedServerDir = null; // pasta com server.cjs baixado do GitHub (se houver)

function resolveWebRoot(bundledDist) {
  const dir = UPDATE_DIR();
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, '_update.json'), 'utf8'));
    // se o .exe foi reinstalado numa versão nova, descarta a atualização antiga
    if (meta.baseVersion !== app.getVersion()) { rmrf(dir); return bundledDist; }
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      const proxy = meta.proxy || (meta.kind === 'site' ? meta.source : '');
      if (proxy) process.env.LC_PROXY_URL = proxy; // /api passa a usar o backend do site
      if (fs.existsSync(path.join(dir, '_server', 'server.cjs'))) updatedServerDir = path.join(dir, '_server');
      return dir;
    }
  } catch (_) {}
  return bundledDist;
}

function getUpdateUrl() {
  let u = (process.env.LC_UPDATE_URL || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
}

// Origem da atualização: GitHub (LC_GITHUB_REPO) tem prioridade; senão o site (LC_UPDATE_URL)
function getSource() {
  const repo = (process.env.LC_GITHUB_REPO || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const branch = (process.env.LC_GITHUB_BRANCH || 'desktop-dist').trim();
  const token = (process.env.LC_GITHUB_TOKEN || '').trim();
  const site = getUpdateUrl();
  if (repo) {
    return {
      kind: 'github',
      base: `https://raw.githubusercontent.com/${repo}/${branch}`,
      headers: token ? { Authorization: `token ${token}` } : {},
      proxy: site || '',
    };
  }
  if (site) return { kind: 'site', base: site, headers: {}, proxy: site };
  return null;
}

async function fetchText(url, headers) {
  const r = await fetch(url, { headers: headers || {}, cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  return r.text();
}

async function downloadSiteUpdate() {
  const src = getSource();
  if (!src) throw new Error('Origem da atualização não configurada. Defina LC_GITHUB_REPO=usuario/repositorio (ou LC_UPDATE_URL) no arquivo .env.');
  const base = src.base;

  // sw.js lista todos os arquivos da versão publicada (gerado pelo vite-plugin-pwa)
  const sw = await fetchText(`${base}/sw.js?t=${Date.now()}`, src.headers);
  if (!sw.includes('precacheAndRoute')) throw new Error('Não foi possível ler a lista de arquivos do site (sw.js inválido).');

  const files = new Set(['index.html', 'sw.js']);
  for (const m of sw.matchAll(/url:\s*"([^"]+)"/g)) files.add(m[1]);
  for (const m of sw.matchAll(/importScripts\(\s*"([^"]+)"/g)) files.add(m[1]);
  files.add('manifest.webmanifest');
  files.add('version.json');
  const optional = new Set(['manifest.webmanifest', 'version.json']);
  if (src.kind === 'github') {
    // backend (server.cjs) e página legada publicados pela rotina do GitHub
    for (const f of ['_server/server.cjs', '_server/legacy-ipad1.html']) { files.add(f); optional.add(f); }
  }

  const tmp = UPDATE_TMP();
  rmrf(tmp);
  fs.mkdirSync(tmp, { recursive: true });

  let count = 0;
  let remoteMeta = null;
  for (let rel of files) {
    rel = rel.replace(/^\.?\//, '');
    if (!rel || rel.includes('..') || /^[a-z]+:/i.test(rel)) continue; // segurança
    const dest = path.join(tmp, rel);
    if (!dest.startsWith(tmp)) continue;
    const r = await fetch(`${base}/${rel}?t=${Date.now()}`, { headers: src.headers, cache: 'no-store', signal: AbortSignal.timeout(120000) });
    if (!r.ok) {
      if (optional.has(rel)) continue; // opcional
      throw new Error(`Falha ao baixar ${rel} (HTTP ${r.status})`);
    }
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length) throw new Error(`Arquivo vazio: ${rel}`);
    // a Vercel devolve index.html para arquivos inexistentes: bloqueia esse engano
    if (/\.(js|cjs|css)$/i.test(rel) && buf.subarray(0, 15).toString().toLowerCase().includes('<!doctype')) {
      throw new Error(`O site devolveu uma página no lugar de ${rel}.`);
    }
    if (rel === 'version.json') {
      try { remoteMeta = JSON.parse(buf.toString('utf8')); } catch (_) {}
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    count++;
  }
  if (!fs.existsSync(path.join(tmp, 'index.html'))) throw new Error('index.html não foi baixado.');

  fs.writeFileSync(path.join(tmp, '_update.json'), JSON.stringify({
    baseVersion: app.getVersion(),
    source: base,
    kind: src.kind,
    proxy: src.proxy,
    updatedAt: new Date().toISOString(),
    files: count,
    remoteVersion: remoteMeta && remoteMeta.version ? remoteMeta.version : null,
    remoteBuildId: remoteMeta && remoteMeta.buildId ? remoteMeta.buildId : null,
    swLength: sw.length,
  }));

  // troca atômica: só substitui a versão atual depois de tudo baixado com sucesso
  rmrf(UPDATE_OLD());
  if (fs.existsSync(UPDATE_DIR())) fs.renameSync(UPDATE_DIR(), UPDATE_OLD());
  fs.renameSync(tmp, UPDATE_DIR());
  rmrf(UPDATE_OLD());
  return { count, remoteVersion: remoteMeta && remoteMeta.version ? remoteMeta.version : null };
}

ipcMain.handle('lc:info', () => {
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(UPDATE_DIR(), '_update.json'), 'utf8')); } catch (_) {}
  return { appVersion: app.getVersion(), updateSource: (getSource() || {}).base || null, lastUpdate: meta };
});

ipcMain.handle('lc:check-update', async (_event, currentVersion, currentBuildId) => {
  try {
    const src = getSource();
    if (!src) return { ok: false, hasUpdate: false, error: 'Origem não configurada' };
    try {
      const text = await fetchText(`${src.base}/version.json?t=${Date.now()}`, src.headers);
      const data = JSON.parse(text);
      const remoteVersion = String(data.version || '').trim();
      const remoteBuildId = String(data.buildId || '').trim();
      const hasUpdate = Boolean(
        (remoteVersion && currentVersion && remoteVersion !== currentVersion) ||
        (remoteBuildId && currentBuildId && remoteBuildId !== currentBuildId)
      );
      return {
        ok: true,
        hasUpdate,
        remoteVersion: remoteVersion || null,
        remoteBuildId: remoteBuildId || null,
        remoteBuiltAt: data.builtAt || null,
        source: src.base,
      };
    } catch (_) {
      const sw = await fetchText(`${src.base}/sw.js?t=${Date.now()}`, src.headers);
      let localSw = '';
      try { localSw = fs.readFileSync(path.join(UPDATE_DIR(), 'sw.js'), 'utf8'); } catch (_) {}
      const hasUpdate = Boolean(sw.includes('precacheAndRoute') && localSw && sw !== localSw);
      return { ok: true, hasUpdate, remoteVersion: hasUpdate ? 'Nova' : currentVersion, source: src.base };
    }
  } catch (err) {
    return { ok: false, hasUpdate: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('lc:force-update', async () => {
  try {
    const res = await downloadSiteUpdate();
    await disconnectActiveDesktopSession('force-update');
    // limpa só o cache de arquivos antigos (service worker); IndexedDB e login ficam intactos
    await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
    await session.defaultSession.clearCache();
    setTimeout(() => { app.relaunch(); app.exit(0); }, 800);
    return { ok: true, files: res.count, version: res.remoteVersion };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

function restoreRendererFocus(hard = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (hard) mainWindow.blur();
    mainWindow.focus();
    mainWindow.webContents.focus();
  } catch (_) {}
}

ipcMain.on('lc:alert', (event, message) => {
  try {
    const opts = {
      type: 'info',
      title: 'Lojas Cloud',
      message: String(message == null ? '' : message),
      buttons: ['OK'],
      defaultId: 0,
      noLink: true,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBoxSync(mainWindow, opts);
    } else {
      dialog.showMessageBoxSync(opts);
    }
  } catch (_) {}
  restoreRendererFocus(false);
  event.returnValue = true;
});

ipcMain.on('lc:confirm', (event, message) => {
  let confirmed = false;
  try {
    const opts = {
      type: 'question',
      title: 'Lojas Cloud',
      message: String(message == null ? '' : message),
      buttons: ['Confirmar', 'Cancelar'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const idx = (mainWindow && !mainWindow.isDestroyed())
      ? dialog.showMessageBoxSync(mainWindow, opts)
      : dialog.showMessageBoxSync(opts);
    confirmed = idx === 0;
  } catch (_) {
    confirmed = false;
  }
  restoreRendererFocus(false);
  event.returnValue = confirmed;
});

ipcMain.on('lc:refocus', (event, hard) => {
  restoreRendererFocus(Boolean(hard));
  event.returnValue = true;
});

const ACTIVE_SESSION_FILE = () => path.join(app.getPath('userData'), 'active-desktop-session.json');

function readSavedActiveSession() {
  if (activeDesktopSession && activeDesktopSession.tenantId && activeDesktopSession.deviceId) {
    return activeDesktopSession;
  }
  try {
    const raw = fs.readFileSync(ACTIVE_SESSION_FILE(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.tenantId && parsed.deviceId) {
      activeDesktopSession = {
        tenantId: String(parsed.tenantId),
        deviceId: String(parsed.deviceId),
      };
      return activeDesktopSession;
    }
  } catch (_) {}
  return null;
}

function saveActiveSession(payload) {
  if (payload && payload.tenantId && payload.deviceId) {
    activeDesktopSession = {
      tenantId: String(payload.tenantId),
      deviceId: String(payload.deviceId),
    };
    try {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.writeFileSync(ACTIVE_SESSION_FILE(), JSON.stringify(activeDesktopSession), 'utf8');
    } catch (_) {}
  } else {
    activeDesktopSession = null;
    rmrf(ACTIVE_SESSION_FILE());
  }
}

async function disconnectActiveDesktopSession(_reason) {
  const sess = readSavedActiveSession();
  activeDesktopSession = null;
  rmrf(ACTIVE_SESSION_FILE());
  if (!sess || !sess.tenantId || !sess.deviceId || !serverPort) return;
  try {
    await fetch(`http://127.0.0.1:${serverPort}/api/pos/terminal-leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: sess.tenantId, machineId: sess.deviceId }),
      signal: AbortSignal.timeout(1500),
    });
  } catch (_) {}
}

ipcMain.on('lc:get-boot-id', (event) => {
  event.returnValue = APP_BOOT_ID;
});

ipcMain.on('lc:set-active-session', (_event, payload) => {
  saveActiveSession(payload);
});

ipcMain.on('lc:clear-active-session', () => {
  saveActiveSession(null);
});

// ---------- servidor embutido ----------
async function startEmbeddedServer() {
  serverPort = await pickPort();
  const root = isDev ? path.join(__dirname, '..') : app.getAppPath();

  process.env.NODE_ENV = 'production';
  process.env.LC_EMBEDDED = '1';
  process.env.DEFAULT_APP_PORT = String(serverPort);
  process.env.LC_ENV_PATH = prepareEnvFile();
  process.env.LC_DIST_PATH = resolveWebRoot(path.join(root, 'dist'));
  process.env.LC_ASSETS_PATH = updatedServerDir || path.join(root, 'dist-server');

  // dist-server/server.cjs é gerado por: npm run build:server
  if (updatedServerDir) {
    try {
      require(path.join(updatedServerDir, 'server.cjs'));
    } catch (e) {
      // servidor baixado com problema: descarta a atualização e volta ao que veio no instalador
      console.error('server.cjs atualizado falhou, voltando ao original:', e);
      rmrf(UPDATE_DIR()); updatedServerDir = null;
      process.env.LC_DIST_PATH = path.join(root, 'dist');
      process.env.LC_ASSETS_PATH = path.join(root, 'dist-server');
      require(path.join(root, 'dist-server', 'server.cjs'));
    }
  } else {
    require(path.join(root, 'dist-server', 'server.cjs'));
  }

  // espera o servidor responder
  const url = `http://127.0.0.1:${serverPort}/`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(url, { method: 'HEAD' });
      if (r.ok || r.status < 500) return url;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('O servidor interno não iniciou.');
}

// ---------- permissões (câmera, USB/ADB, impressão, etc.) ----------
function setupPermissions() {
  const ses = session.defaultSession;
  const allowed = new Set(['media', 'usb', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'fullscreen', 'midi']);
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  ses.setDevicePermissionHandler((details) => details.deviceType === 'usb');

  // WebUSB (diagnóstico ADB de celulares): seleciona o dispositivo automaticamente
  // quando só há um; se houver vários, mostra um seletor simples.
  ses.on('select-usb-device', async (event, details, callback) => {
    event.preventDefault();
    const list = details.deviceList || [];
    if (list.length === 0) return callback();
    if (list.length === 1) return callback(list[0].deviceId);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Selecionar dispositivo USB',
      message: 'Vários dispositivos encontrados. Escolha um:',
      buttons: [...list.map((d) => d.productName || `USB ${d.vendorId}:${d.productId}`), 'Cancelar'],
      cancelId: list.length,
    });
    callback(response < list.length ? list[response].deviceId : undefined);
    restoreRendererFocus(false);
  });
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 640,
    fullscreen: true,
    fullscreenable: true,
    autoHideMenuBar: true,
    show: false,
    title: 'Lojas Cloud',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null); // sem barra de menu (F12 abre DevTools só em desenvolvimento)
  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
    mainWindow.setFullScreen(true);
    restoreRendererFocus(false);
  });
  mainWindow.webContents.once('did-finish-load', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
      mainWindow.webContents.focus();
    }
  });
  mainWindow.on('focus', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.focus();
  });
  mainWindow.on('restore', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.focus();
  });
  mainWindow.on('enter-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.focus();
  });
  mainWindow.on('leave-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.focus();
  });
  mainWindow.loadURL(url);

  // links externos (WhatsApp, Mercado Pago, Cartão/Placa de Balcão etc.) abrem no navegador padrão do Windows
  const shouldOpenExternally = (u) =>
    !u.startsWith(`http://127.0.0.1:${serverPort}`) ||
    u.includes('placa=1') ||
    u.includes('/placa/') ||
    u.includes('/cartao/');
  mainWindow.webContents.setWindowOpenHandler(({ url: u }) => {
    if (shouldOpenExternally(u)) { shell.openExternal(u); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  mainWindow.webContents.on('will-navigate', (e, u) => {
    if (shouldOpenExternally(u)) { e.preventDefault(); shell.openExternal(u); }
  });
  mainWindow.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown' && i.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
    if (isDev && i.key === 'F12' && i.type === 'keyDown') mainWindow.webContents.toggleDevTools();
  });
  mainWindow.on('close', (event) => {
    const pending = readSavedActiveSession();
    if (!isDisconnectingOnExit && pending) {
      event.preventDefault();
      isDisconnectingOnExit = true;
      (async () => {
        try {
          if (mainWindow && !mainWindow.isDestroyed()) {
            await Promise.race([
              mainWindow.webContents.executeJavaScript(
                `try { localStorage.removeItem('session_pro'); localStorage.removeItem('currentUser_pro'); localStorage.removeItem('cached_current_reseller'); localStorage.removeItem('lc_desktop_boot_id'); } catch (_) {}`
              ),
              new Promise((r) => setTimeout(r, 300)),
            ]);
          }
        } catch (_) {}
        await disconnectActiveDesktopSession('window-close');
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.destroy();
        }
      })();
    }
  });
  mainWindow.webContents.on('render-process-gone', () => {
    disconnectActiveDesktopSession('renderer-crash');
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  try {
    setupPermissions();
    const url = await startEmbeddedServer();
    await disconnectActiveDesktopSession('startup-recovery');
    createWindow(url);
  } catch (err) {
    dialog.showErrorBox('Lojas Cloud', 'Falha ao iniciar o sistema:\n' + (err && err.message ? err.message : err));
    app.quit();
  }
});
app.on('before-quit', (event) => {
  const pending = readSavedActiveSession();
  if (!isDisconnectingOnExit && pending) {
    event.preventDefault();
    isDisconnectingOnExit = true;
    disconnectActiveDesktopSession('before-quit').finally(() => {
      app.quit();
    });
  }
});
app.on('window-all-closed', () => app.quit());
