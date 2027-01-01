export const idPattern = '[a-f0-9]{32}';
export const idRegex = new RegExp(`^${idPattern}$`);
export const recordKey = new RegExp(`^(?:projects/${idPattern}|tasks/${idPattern}|occurrences/${idPattern}/\\d{4}-\\d{2}-\\d{2})$`);

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function blankWorkspace() {
  return { device: newId(), counter: 0, uploaded: 0, records: {}, outgoing: {}, remoteFiles: {}, account: '', lastSync: null };
}

export function versionId(version) {
  return `${version.writer}:${version.clock[version.writer]}`;
}

function includesClock(later, earlier) {
  return Object.entries(earlier).every(([device, count]) => (later[device] || 0) >= count);
}

export function mergeVersion(state, key, incoming) {
  const current = state.records[key] || [];
  if (current.some(version => includesClock(version.clock, incoming.clock))) return;
  const remaining = current.filter(version => !includesClock(incoming.clock, version.clock));
  state.records[key] = [...remaining, incoming].sort((a, b) => versionId(a).localeCompare(versionId(b)));
}

export function writeVersion(state, key, value) {
  const clock = {};
  for (const version of state.records[key] || []) {
    for (const [device, count] of Object.entries(version.clock)) clock[device] = Math.max(clock[device] || 0, count);
  }
  state.counter = Math.max(state.counter, clock[state.device] || 0) + 1;
  clock[state.device] = state.counter;
  const version = { writer: state.device, clock, at: new Date().toISOString(), value };
  mergeVersion(state, key, version);
  state.outgoing[key] = version;
}

export function visibleVersion(state, key) {
  const versions = state.records[key] || [];
  return versions.find(version => version.value && version.writer === state.device)
    || versions.find(version => version.value) || versions[0];
}

export function writableVersion(state, key) {
  if ((state.records[key] || []).length > 1) throw new Error('这条记录有同步冲突，请先在同步设置中选择一个版本。');
  return visibleVersion(state, key);
}

export function resolveVersion(state, key, selected, expected) {
  const current = state.records[key] || [];
  if (current.length < 2 || current.map(versionId).join(',') !== expected) throw new Error('冲突版本已变化，请重新选择。');
  const chosen = current.find(version => versionId(version) === selected);
  if (!chosen) throw new Error('所选版本已不存在。');
  writeVersion(state, key, chosen.value);
}

let database;
function openDatabase() {
  if (!database) database = new Promise((resolve, reject) => {
    const open = indexedDB.open('timego-installed', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('local');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return database;
}

export async function accessWorkspace(change = null) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('local', change ? 'readwrite' : 'readonly');
    const store = tx.objectStore('local');
    const load = store.get('workspace');
    let result;
    let error;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error || tx.error || new Error('无法保存本机数据。'));
    load.onsuccess = () => {
      try {
        const state = load.result || blankWorkspace();
        result = change ? change(state) : state;
        if (change) store.put(state, 'workspace');
      } catch (failure) {
        error = failure;
        tx.abort();
      }
    };
  });
}
