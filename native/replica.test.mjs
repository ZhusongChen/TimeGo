import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWidgetActions, changeRecord, importSnapshot, snapshot, widgetCalendar } from './records.mjs';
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

test('widget completion preserves tap time and does not replay after the task is reopened', () => {
  const state = blankWorkspace();
  const taskId = changeRecord(state, 'tasks', 'POST', {title: '桌面待办'}).id;
  const action = {token: '19ed6332-2783-43d4-a46e-09c25a568e97', taskId, day: '', at: Date.parse('2027-01-01T00:00:00Z')};
  assert.deepEqual(applyWidgetActions(state, [action]), {acknowledged: [action.token], changed: true});
  const [done] = snapshot(state).tasks;
  assert.equal(done.completed_at, '2027-01-01T00:00:00.000Z');
  changeRecord(state, 'tasks', 'POST', {...done, status: 'todo'});
  assert.equal(applyWidgetActions(state, [action]).changed, false);
  assert.equal(snapshot(state).tasks[0].status, 'todo');
});

test('widget completes a single occurrence and ignores one removed by rescheduling', () => {
  const state = blankWorkspace();
  const taskId = changeRecord(state, 'tasks', 'POST', {title: '每周例会', start_date: '2027-01-01', repeat: 'weekly'}).id;
  const first = {token: '19ed6332-2783-43d4-a46e-09c25a568e97', taskId, day: '2027-01-08', at: Date.now()};
  assert.equal(applyWidgetActions(state, [first]).changed, true);
  assert.equal(snapshot(state).occurrences[0].day, first.day);
  assert.equal(snapshot(state).tasks[0].status, 'todo');
  const stale = {...first, token: '74deea3c-1897-4a63-b628-914854316870', day: '2027-01-15'};
  changeRecord(state, 'tasks', 'POST', {...snapshot(state).tasks[0], start_date: '2027-01-02'});
  assert.deepEqual(applyWidgetActions(state, [stale]), {acknowledged: [stale.token], changed: false});
});

test('widget additions retain details and do not replay after a retry or deletion', () => {
  const state = blankWorkspace();
  const action = {
    type: 'add', token: '19ed6332-2783-43d4-a46e-09c25a568e97',
    taskId: 'a'.repeat(32), title: '从桌面添加', body: '带上资料\n会议在三楼',
    day: '2027-02-01', time: '15:00', at: Date.parse('2027-01-01T00:00:00Z'),
  };
  assert.deepEqual(applyWidgetActions(state, [action]), {acknowledged: [action.token], changed: true});
  assert.equal(snapshot(state).tasks[0].start_date, action.day);
  assert.equal(snapshot(state).tasks[0].start_time, action.time);
  assert.equal(snapshot(state).tasks[0].reminder, 0);
  assert.equal(snapshot(state).tasks[0].title, action.title);
  assert.equal(snapshot(state).tasks[0].body, action.body);
  assert.deepEqual(widgetCalendar(snapshot(state)).tasks[0], {
    taskId: action.taskId, title: action.title, body: action.body, time: action.time,
    start: action.day, end: action.day, repeat: 'none',
  });
  assert.equal(applyWidgetActions(state, [action]).changed, false);
  changeRecord(state, `tasks/${action.taskId}`, 'DELETE');
  state.widgetActions = [];
  assert.equal(applyWidgetActions(state, [action]).changed, false);
  assert.equal(snapshot(state).tasks.length, 0);
});

test('widget additions queued before descriptions were supported still import', () => {
  const state = blankWorkspace();
  const action = {
    type: 'add', token: '74deea3c-1897-4a63-b628-914854316870',
    taskId: 'b'.repeat(32), title: '之前的小组件待办', day: '2027-02-02', at: Date.now(),
  };
  assert.equal(applyWidgetActions(state, [action]).changed, true);
  assert.equal(widgetCalendar(snapshot(state)).tasks[0].body, '');
});

test('widget interval and advance reminder survive sync and per-occurrence completion', () => {
  const phone = blankWorkspace();
  const other = blankWorkspace();
  const action = {
    type: 'add', token: '19ed6332-2783-43d4-a46e-09c25a568e97', taskId: 'a'.repeat(32),
    title: '交材料', day: '2027-01-01', time: '15:00', repeat: 'weekly:2', reminder: [0, 2880],
    at: Date.parse('2027-01-01T00:00:00Z'),
  };
  assert.equal(applyWidgetActions(phone, [action]).changed, true);
  exchange(phone, other);
  const task = snapshot(other).tasks[0];
  assert.deepEqual(task.reminder, [0, 2880]);
  assert.equal(widgetCalendar(snapshot(other)).tasks[0].repeat, 'weekly:2');
  assert.throws(() => changeRecord(other, 'occurrences', 'POST', { task_id: task.id, day: '2027-01-08', status: 'done' }));
  changeRecord(other, 'occurrences', 'POST', { task_id: task.id, day: '2027-01-15', status: 'done' });
  exchange(other, phone);
  assert.deepEqual(widgetCalendar(snapshot(phone)).completed, [task.id + ':2027-01-15']);
});

test('a widget task can be created and completed before the app opens', () => {
  const state = blankWorkspace();
  const taskId = 'c'.repeat(32);
  const created = {
    type: 'add', token: '19ed6332-2783-43d4-a46e-09c25a568e97',
    taskId, title: '桌面完成', day: '2027-02-02', at: Date.parse('2027-02-02T06:00:00Z'),
  };
  const completed = {
    token: '74deea3c-1897-4a63-b628-914854316870', taskId, day: '', at: Date.parse('2027-02-02T07:00:00Z'),
  };
  const actions = [created, completed];
  assert.deepEqual(applyWidgetActions(state, actions), {
    acknowledged: actions.map(action => action.token), changed: true,
  });
  const data = snapshot(state);
  assert.equal(data.tasks[0].status, 'done');
  assert.equal(data.tasks[0].completed_at, '2027-02-02T07:00:00.000Z');
  assert.deepEqual(widgetCalendar(data).tasks, []);
});

test('a birthday queued by the widget can be completed in a later lunar year', () => {
  const state = blankWorkspace();
  const taskId = 'd'.repeat(32);
  const action = {
    type: 'add', token: '19ed6332-2783-43d4-a46e-09c25a568e97', taskId,
    title: '我的生日', repeat: 'lunar-yearly', day: '2027-07-09', at: Date.parse('2027-01-01'),
  };
  assert.equal(applyWidgetActions(state, [action]).changed, true);
  assert.equal(snapshot(state).tasks[0].repeat, 'lunar-yearly');
  assert.throws(() => changeRecord(state, 'occurrences', 'POST', {
    task_id: taskId, day: '2028-07-09', status: 'done',
  }), /已不存在/);
  changeRecord(state, 'occurrences', 'POST', { task_id: taskId, day: '2028-07-27', status: 'done' });
  assert.equal(snapshot(state).occurrences[0].day, '2028-07-27');
});
