const { app, BrowserWindow, ipcMain, Menu, protocol, safeStorage, session } = require('electron');
const { readFile, rename, rm, writeFile } = require('node:fs/promises');
const { request } = require('node:https');
const path = require('node:path');

const origin = 'timego://app';
const maximumSize = 16 * 1024 * 1024;
const resources = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'application/javascript; charset=utf-8']],
  ['/installed.js', ['installed.js', 'application/javascript; charset=utf-8']],
]);

protocol.registerSchemesAsPrivileged([{ scheme: 'timego', privileges: { standard: true, secure: true } }]);

function allow(event) {
  if (event.senderFrame?.url !== `${origin}/`) throw new Error('无权执行此操作。');
}

function dav({ method, name, authorization, body }) {
  if (!['PROPFIND', 'MKCOL', 'GET', 'PUT'].includes(method) || typeof name !== 'string'
    || (['GET', 'PUT'].includes(method) ? !/^device-[a-f0-9]{32}\.json$/.test(name) : name !== '')
    || typeof authorization !== 'string' || !/^Basic [A-Za-z0-9+/=]{1,4096}$/.test(authorization)
    || typeof body !== 'string' || Buffer.byteLength(body) > maximumSize) throw new Error('同步请求参数无效。');
  const headers = { Authorization: authorization };
  if (method === 'PROPFIND') headers.Depth = '1';
  if (body) {
    headers['Content-Type'] = method === 'PROPFIND' ? 'application/xml; charset=utf-8' : 'application/json; charset=utf-8';
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  return new Promise((resolve, reject) => {
    const call = request(`https://dav.jianguoyun.com/dav/TimeGO/${name}`, { method, headers }, response => {
      const chunks = [];
      let total = 0;
      response.on('data', chunk => {
        total += chunk.length;
        if (total > maximumSize) call.destroy(new Error('同步文件超过读取大小限制。'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8'), etag: response.headers.etag || '' }));
    });
    const timeout = setTimeout(() => call.destroy(new Error('连接坚果云超时。')), 30_000);
    call.on('close', () => clearTimeout(timeout));
    call.on('error', reject);
    call.end(body || undefined);
  });
}

function loginPath() {
  return path.join(app.getPath('userData'), 'cloud-login.bin');
}

function registerIpc() {
  ipcMain.handle('timego:dav', async (event, options) => {
    allow(event);
    try { return await dav(options); } catch { throw new Error('无法连接坚果云或读取同步文件。请检查网络后重试。'); }
  });
  ipcMain.handle('timego:load-login', async event => {
    allow(event);
    try {
      const secret = await readFile(loginPath());
      return (await safeStorage.decryptStringAsync(secret)).result;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('无法读取已保存的应用密码，请重新连接坚果云。');
    }
  });
  ipcMain.handle('timego:save-login', async (event, value) => {
    allow(event);
    const destination = loginPath();
    if (value === null) return rm(destination, { force: true });
    if (typeof value !== 'string' || Buffer.byteLength(value) > 4096) throw new Error('应用密码格式无效。');
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('系统凭据存储不可用。');
    const secret = await safeStorage.encryptStringAsync(value);
    await writeFile(`${destination}.tmp`, secret);
    await rename(`${destination}.tmp`, destination);
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 520, title: 'TimeGO',
    icon: path.join(__dirname, 'icon.png'), backgroundColor: '#f8f8fc',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.loadURL(`${origin}/`);
  return window;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  let window;
  app.on('second-instance', () => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('com.timego.planner');
    Menu.setApplicationMenu(null);
    protocol.handle('timego', async incoming => {
      const url = new URL(incoming.url);
      const asset = url.hostname === 'app' && resources.get(url.pathname);
      if (!asset) return new Response(null, { status: 404 });
      const [file, type] = asset;
      return new Response(await readFile(path.join(__dirname, '../dist/timego', file)), { headers: { 'Content-Type': type } });
    });
    session.defaultSession.setPermissionRequestHandler((_, permission, callback, details) => callback(permission === 'notifications' && details.requestingUrl === `${origin}/`));
    registerIpc();
    window = createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
