import { androidWidget, loadLogin, syncWorkspace } from './sync-workspace.mjs';

const updates = new BroadcastChannel('timego-workspace');
let again;
do {
  let message;
  try {
    const login = await loadLogin();
    if (!login) throw new Error('请先在 TimeGO 的「同步」页面连接坚果云。');
    await syncWorkspace(login);
    updates.postMessage('synced');
    message = '同步完成。';
  } catch (error) {
    message = error.message || '同步失败，请稍后再试。';
  }
  ({ again } = await androidWidget.syncFinished({ message }));
} while (again);
updates.close();
