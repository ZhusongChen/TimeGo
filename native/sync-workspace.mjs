import { Capacitor, registerPlugin } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { accessWorkspace } from './replica.mjs';
import { applyWidgetActions, snapshot, widgetCalendar } from './records.mjs';
import { credentials, synchronize } from './webdav.mjs';

export const android = Capacitor.getPlatform() === 'android';
const androidDav = registerPlugin('TimeGODav');
export const androidWidget = registerPlugin('TimeGOWidget');
const secretKey = 'timego-webdav-login';
const lock = (name, action) => {
  if (!navigator.locks) throw new Error('请更新 Android System WebView 后再使用同步。');
  return navigator.locks.request(name, action);
};

export async function loadLogin() {
  const saved = await SecureStorage.get(secretKey, false, false);
  if (!saved) return null;
  const parsed = JSON.parse(saved);
  return credentials(parsed.user, parsed.password);
}

export function saveLogin(login) {
  if (!login) return SecureStorage.remove(secretKey, false);
  return SecureStorage.set(secretKey, JSON.stringify(login), false, false);
}

export function publishWidget(data) {
  return androidWidget.publish({ calendar: widgetCalendar(data) });
}

export async function drainWidget() {
  if (!android) return false;
  return lock('timego-widget-actions', async () => {
    const { actions } = await androidWidget.pending();
    if (!actions.length) return false;
    const result = await accessWorkspace(state => applyWidgetActions(state, actions));
    if (result.acknowledged.length) {
      await publishWidget(snapshot(await accessWorkspace()));
      await androidWidget.acknowledge({ tokens: result.acknowledged });
      const acknowledged = new Set(result.acknowledged);
      await accessWorkspace(state => { state.widgetActions = state.widgetActions.filter(token => !acknowledged.has(token)); });
    }
    return result.changed;
  });
}

export async function syncWorkspace(login) {
  if (!android) throw new Error('请使用 Android 安装版连接坚果云。');
  return lock('timego-cloud-sync', async () => {
    await drainWidget();
    try {
      return await synchronize(input => androidDav.request(input), accessWorkspace, login);
    } finally {
      await publishWidget(snapshot(await accessWorkspace())).catch(() => {});
    }
  });
}
