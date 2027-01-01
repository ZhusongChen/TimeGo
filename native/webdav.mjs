import { idRegex, mergeVersion, recordKey } from './replica.mjs';
import { normalizeRecord } from './records.mjs';

const davRoot = 'https://dav.jianguoyun.com/dav/TimeGO/';
const fileName = /^device-([a-f0-9]{32})\.json$/;
const listing = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>';
const maximumBytes = 16 * 1024 * 1024;

function davError(status) {
  if ([401, 403].includes(status)) return new Error('坚果云拒绝了访问。请确认账号、应用密码和 TimeGO 文件夹的读写权限。');
  if (status === 429) return new Error('坚果云请求过于频繁，请稍后再试。');
  if (status === 507) return new Error('坚果云空间不足，未上传的修改仍在本机。');
  return new Error(`坚果云请求失败（${status}）。未上传的修改仍在本机。`);
}

function listingFiles(text) {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  const root = document.documentElement;
  if (root.namespaceURI !== 'DAV:' || root.localName !== 'multistatus') throw new Error('坚果云返回了无法读取的目录。');
  const files = new Map();
  const responses = [...root.getElementsByTagNameNS('DAV:', 'response')];
  if (responses.length >= 750) throw new Error('TimeGO 云目录中文件过多，无法安全读取完整列表。');
  for (const response of responses) {
    const href = response.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent;
    if (!href) continue;
    const url = new URL(href, davRoot);
    if (url.origin !== new URL(davRoot).origin) continue;
    const name = url.pathname.split('/').pop();
    if (fileName.test(name)) files.set(name, response.getElementsByTagNameNS('DAV:', 'getetag')[0]?.textContent || '');
  }
  return files;
}

function decodeBatch(text, file) {
  const document = JSON.parse(text);
  const writer = file.match(fileName)[1];
  if (document?.format !== 1 || document.device !== writer || !document.records || typeof document.records !== 'object' || Array.isArray(document.records)) {
    throw new Error('发现无法识别的 TimeGO 云同步文件。');
  }
  return Object.entries(document.records).map(([key, version]) => {
    const clock = version?.clock;
    if (!recordKey.test(key) || version?.writer !== writer || !clock || typeof clock !== 'object' || Array.isArray(clock)
      || !Object.hasOwn(clock, writer) || !Object.entries(clock).every(([device, counter]) => idRegex.test(device) && Number.isSafeInteger(counter) && counter > 0)
      || typeof version.at !== 'string' || !Number.isFinite(Date.parse(version.at))) {
      throw new Error('云同步记录的版本信息无效。');
    }
    return [key, { writer, clock, at: new Date(version.at).toISOString(), value: normalizeRecord(key, version.value) }];
  });
}

export function credentials(user, password) {
  const name = user.trim();
  if (!name || name.length > 255 || /[:\r\n]/.test(name) || !password || password.length > 512) throw new Error('请输入有效的坚果云账号和应用密码。');
  return { user: name, password };
}

export async function synchronize(request, access, login) {
  const account = login.user.toLowerCase();
  const initial = await access(state => {
    if (state.account && state.account !== account) throw new Error('这个工作区已绑定其他坚果云账号。请使用原账号连接，避免混合同步数据。');
    return { device: state.device, seen: state.remoteFiles };
  });
  const bytes = new TextEncoder().encode(`${login.user}:${login.password}`);
  const authorization = `Basic ${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}`;
  const send = async (method, name = '', body = '') => {
    const result = await request({ method, name, authorization, body });
    if (new TextEncoder().encode(result.body).length > maximumBytes) throw new Error('坚果云同步文件超出了 TimeGO 的读取大小限制。');
    return result;
  };
  let directory = await send('PROPFIND', '', listing);
  if (directory.status === 404) {
    const created = await send('MKCOL');
    if (![201, 405].includes(created.status)) throw new Error('无法创建同步目录。请在坚果云根目录新建一个名为 TimeGO 的同步文件夹，再试一次。');
    directory = await send('PROPFIND', '', listing);
  }
  if (directory.status !== 207) throw davError(directory.status);
  const files = listingFiles(directory.body);
  const ownFile = `device-${initial.device}.json`;
  const downloaded = [];
  for (const [name, etag] of files) {
    if (name === ownFile || (etag && initial.seen[name] === etag)) continue;
    const result = await send('GET', name);
    if (result.status !== 200) throw davError(result.status);
    downloaded.push({ name, etag: result.etag || '', records: decodeBatch(result.body, name) });
  }

  const outgoing = await access(state => {
    state.account = account;
    for (const batch of downloaded) {
      for (const [key, version] of batch.records) mergeVersion(state, key, version);
      if (batch.etag) state.remoteFiles[batch.name] = batch.etag;
    }
    if (state.counter === 0 || (state.counter === state.uploaded && files.has(ownFile))) return null;
    return { counter: state.counter, payload: JSON.stringify({ format: 1, device: state.device, records: state.outgoing }) };
  });
  if (outgoing) {
    if (new TextEncoder().encode(outgoing.payload).length > maximumBytes) throw new Error('同步数据超过了当前版本的单设备文件限制。数据仍保存在本机。');
    const result = await send('PUT', ownFile, outgoing.payload);
    if (![200, 201, 204].includes(result.status)) throw davError(result.status);
  }
  return access(state => {
    if (outgoing) state.uploaded = outgoing.counter;
    state.lastSync = new Date().toISOString();
    return state.lastSync;
  });
}
