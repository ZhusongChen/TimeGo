import { accessWorkspace, resolveVersion, versionId } from './replica.mjs';
import { changeRecord, importSnapshot, snapshot } from './records.mjs';
import { credentials } from './webdav.mjs';
import { android, androidWidget, drainWidget, loadLogin, publishWidget, saveLogin, syncWorkspace } from './sync-workspace.mjs';
import { createSyncQueue } from './sync-queue.mjs';

let login = null;
let running = null;
let activeSync = null;
let lastAttempt = 0;
let syncError = '';
const notify = () => window.dispatchEvent(new Event('timego-sync-changed'));
const workspaceUpdates = new BroadcastChannel('timego-workspace');
workspaceUpdates.addEventListener('message', notify);

const enqueueSync = createSyncQueue(candidate => {
  lastAttempt = Date.now();
  return syncWorkspace(candidate);
});

function runSync(candidate = login, changed = false) {
  if (!candidate) return Promise.reject(new Error('请先连接坚果云。'));
  if (running && !changed) return running;
  const work = enqueueSync(candidate);
  if (work === activeSync) return running;
  activeSync = work;
  syncError = '';
  running = work.catch(error => {
    syncError = error.message || '同步失败，请稍后重试。';
    throw error;
  }).finally(() => {
    if (activeSync === work) {
      activeSync = null;
      running = null;
      notify();
    }
  });
  notify();
  return running;
}

function queueSync() {
  if (!login || !navigator.onLine) return;
  runSync(login, true).catch(() => {});
}

function wakeSync() {
  if (login && navigator.onLine && Date.now() - lastAttempt > 60_000) runSync().catch(() => {});
}

async function initialize() {
  await accessWorkspace(state => state.device);
  if (!android) return;
  try {
    login = await loadLogin();
    if (login) wakeSync();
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
      if (await drainWidget().catch(() => false)) queueSync();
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
    try { await saveLogin(candidate); }
    catch { syncError = '已连接，但系统无法记住应用密码。重启后需要重新输入。'; }
    if (await accessWorkspace(state => state.counter > state.uploaded)) queueSync();
    notify();
  },
  sync: runSync,
  disconnect: async () => {
    if (running) throw new Error('同步正在进行，结束后可断开连接。');
    await saveLogin(null);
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
