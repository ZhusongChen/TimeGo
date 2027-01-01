import { Capacitor, registerPlugin } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { accessWorkspace, resolveVersion, versionId } from './replica.mjs';
import { applyWidgetActions, changeRecord, importSnapshot, snapshot, widgetCalendar } from './records.mjs';
import { credentials, synchronize } from './webdav.mjs';

const android = Capacitor.getPlatform() === 'android';
const androidDav = registerPlugin('TimeGODav');
const androidWidget = registerPlugin('TimeGOWidget');
const secretKey = 'timego-webdav-login';
const platformStorage = {
  loadLogin: () => SecureStorage.get(secretKey, false, false),
  saveLogin: value => value === null ? SecureStorage.remove(secretKey, false) : SecureStorage.set(secretKey, value, false, false),
};

async function request(input) {
  if (android) return androidDav.request(input);
  throw new Error('请使用 Android 安装版连接坚果云。');
}

let login = null;
let running = null;
let lastAttempt = 0;
let timer;
let syncError = '';
let drainingWidget;
const notify = () => window.dispatchEvent(new Event('timego-sync-changed'));

function publishWidget(data) {
  return androidWidget.publish({ calendar: widgetCalendar(data) });
}

function drainWidget() {
  if (!android) return Promise.resolve();
  if (!drainingWidget) drainingWidget = (async () => {
    const { actions } = await androidWidget.pending();
    if (!actions.length) return;
    const result = await accessWorkspace(state => applyWidgetActions(state, actions));
    if (result.changed) queueSync();
    if (result.acknowledged.length) {
      await publishWidget(snapshot(await accessWorkspace()));
      await androidWidget.acknowledge({ tokens: result.acknowledged });
      const acknowledged = new Set(result.acknowledged);
      await accessWorkspace(state => { state.widgetActions = state.widgetActions.filter(token => !acknowledged.has(token)); });
    }
  })().finally(() => { drainingWidget = null; });
  return drainingWidget;
}

function runSync(candidate = login) {
  if (!candidate) return Promise.reject(new Error('请先连接坚果云。'));
  if (running) return running;
  lastAttempt = Date.now();
  syncError = '';
  running = drainWidget().catch(() => {}).then(() => synchronize(request, accessWorkspace, candidate)).catch(error => {
    syncError = error.message || '同步失败，请稍后重试。';
    throw error;
  }).finally(() => {
    running = null;
    notify();
  });
  notify();
  return running;
}

function queueSync() {
  if (!login || !navigator.onLine) return;
  clearTimeout(timer);
  timer = setTimeout(() => runSync().catch(() => {}), Math.max(8000, 30_000 - (Date.now() - lastAttempt)));
}

function wakeSync() {
  if (login && navigator.onLine && Date.now() - lastAttempt > 60_000) runSync().catch(() => {});
}

async function initialize() {
  await accessWorkspace(state => state.device);
  if (!android) return;
  try {
    const saved = await platformStorage.loadLogin();
    if (saved) {
      const parsed = JSON.parse(saved);
      login = credentials(parsed.user, parsed.password);
      wakeSync();
    }
  } catch {
    syncError = '无法读取已保存的应用密码，请重新连接。';
    notify();
  }
  window.addEventListener('online', wakeSync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeSync(); });
  setInterval(() => { if (!document.hidden) wakeSync(); }, 120_000);
}

window.TimeGOInstalled = {
  cloudAvailable: android,
  widget: android ? androidWidget : null,
  publishWidget,
  api: async (path, method, data) => {
    if (path === 'state' && method === 'GET') {
      await drainWidget().catch(() => {});
      return snapshot(await accessWorkspace());
    }
    const result = await accessWorkspace(state => changeRecord(state, path, method, data));
    queueSync();
    return result;
  },
  status: async () => {
    const state = await accessWorkspace();
    const conflicts = Object.entries(state.records).filter(([, versions]) => versions.length > 1)
      .map(([key, versions]) => ({ key, versions, expected: versions.map(versionId).join(',') }));
    return { account: login?.user || state.account, connected: Boolean(login), running: Boolean(running), error: syncError, conflicts,
      pending: state.counter > state.uploaded, lastSync: state.lastSync };
  },
  connect: async (user, password) => {
    if (running) throw new Error('请等这次同步完成后再连接。');
    const candidate = credentials(user, password);
    await runSync(candidate);
    login = candidate;
    try { await platformStorage.saveLogin(JSON.stringify(candidate)); }
    catch { syncError = '已连接，但系统无法记住应用密码。重启后需要重新输入。'; }
    notify();
  },
  sync: runSync,
  disconnect: async () => {
    if (running) throw new Error('同步正在进行，结束后可断开连接。');
    await platformStorage.saveLogin(null);
    clearTimeout(timer);
    login = null;
    syncError = '';
    notify();
  },
  resolve: async (key, selected, expected) => {
    await accessWorkspace(state => resolveVersion(state, key, selected, expected));
    queueSync();
    notify();
  },
  import: async data => {
    const result = await accessWorkspace(state => importSnapshot(state, data));
    queueSync();
    notify();
    return result;
  },
};

// Local capture can start before the credential store returns or the cloud responds.
initialize().catch(() => {});
await import('./app.js');
