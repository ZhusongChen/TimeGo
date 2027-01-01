import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRecord, importSnapshot, snapshot } from './records.mjs';
import { blankWorkspace, mergeVersion, resolveVersion, versionId } from './replica.mjs';

function exchange(source, target) {
  for (const [key, version] of Object.entries(source.outgoing)) mergeVersion(target, key, structuredClone(version));
}

test('offline changes to different records survive repeated sync in both directions', () => {
  const phone = blankWorkspace();
  const computer = blankWorkspace();
  const first = changeRecord(computer, 'tasks', 'POST', { title: '电脑任务' }).id;
  exchange(computer, phone);
  changeRecord(phone, 'tasks', 'POST', { title: '手机任务' });
  const task = snapshot(computer).tasks[0];
  changeRecord(computer, 'tasks', 'POST', { ...task, status: 'done' });
  exchange(phone, computer);
  exchange(computer, phone);
  exchange(phone, computer);
  assert.deepEqual(snapshot(phone), snapshot(computer));
  assert.equal(snapshot(phone).tasks.length, 2);
  assert.equal(snapshot(phone).tasks.find(task => task.id === first).status, 'done');
});

test('concurrent delete and edit retain both choices and a resolution beats stale uploads', () => {
  const first = blankWorkspace();
  const second = blankWorkspace();
  const id = changeRecord(first, 'tasks', 'POST', { title: '初始标题' }).id;
  const key = `tasks/${id}`;
  exchange(first, second);
  changeRecord(first, key, 'DELETE');
  changeRecord(second, 'tasks', 'POST', { ...snapshot(second).tasks[0], title: '离线编辑' });
  const stale = structuredClone(second.outgoing[key]);
  exchange(second, first);
  assert.equal(first.records[key].length, 2);
  const deletion = first.records[key].find(version => version.value === null);
  resolveVersion(first, key, versionId(deletion), first.records[key].map(versionId).join(','));
  exchange(first, second);
  mergeVersion(second, key, stale);
  assert.equal(second.records[key].length, 1);
  assert.equal(snapshot(second).tasks.length, 0);
});

test('legacy data keeps recurrence history and does not re-import an existing task', () => {
  const state = blankWorkspace();
  const original = blankWorkspace();
  const task = changeRecord(original, 'tasks', 'POST', { title: '周会', start_date: '2027-01-01', repeat: 'weekly' }).id;
  changeRecord(original, 'occurrences', 'POST', { task_id: task, day: '2027-01-08', status: 'done' });
  const exported = snapshot(original);
  assert.equal(importSnapshot(state, exported), 2);
  assert.equal(importSnapshot(state, exported), 0);
  assert.equal(snapshot(state).occurrences[0].status, 'done');
  assert.throws(() => changeRecord(state, 'tasks', 'POST', { id: task, revision: 'stale', title: '重复提交' }), /已更新/);
});
