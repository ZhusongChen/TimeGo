import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../calendar-data.json' with { type: 'json' };
import { createLunarCalendar } from '../lunar-calendar.mjs';
import { parseTaskSchedule } from '../task-clock.mjs';
import { blankWorkspace } from './replica.mjs';
import { applyWidgetActions, changeRecord, snapshot } from './records.mjs';

const calendar = createLunarCalendar(data);

test('distinguishes announced rest days, solar terms and festivals', () => {
  const { festival, rest } = calendar.dayInfo('2027-02-05');
  assert.equal(festival, '除夕');
  assert.equal(rest, true);
  assert.equal(calendar.dayInfo('2027-01-05').term, '小寒');
  assert.equal(calendar.dayInfo('2027-12-25').festival, '圣诞节');
  assert.equal(calendar.dayInfo('2027-12-25').rest, false);
  assert.equal(calendar.dayInfo('2027-02-14').rest, false);
  assert.equal(calendar.dayInfo('2028-01-01').rest, false);
});

test('reports lunar day labels for ordinary calendar dates', () => {
  assert.deepEqual(calendar.dayInfo('2027-07-04'), { festival: '', term: '', rest: false, lunarDay: '初一' });
  assert.equal(calendar.dayInfo('2027-07-05').lunarDay, '初二');
});

test('recognizes an annual lunar birthday and advances to the next lunar date', () => {
  const birthday = calendar.parse('每年农历六月初六是我的生日', '2027-01-01');
  assert.equal(birthday.repeat, 'lunar-yearly');
  assert.equal(birthday.date, '2027-07-09');
  assert.equal(calendar.parse('农历六月初六生日', '2027-07-10').date, '2028-07-27');
  assert.equal(calendar.parse('农历十三月初六开会', '2027-01-01').error, '请输入受支持的有效农历日期。');
  assert.ok(calendar.matches(birthday.date, '2028-07-27'));
  assert.ok(!calendar.matches(birthday.date, '2028-07-09'));
});

test('detects an implicit lunar birthday and highlights only the recognized wording', () => {
  const input = '  每年六月初六czs生日 下午三点';
  const parsed = parseTaskSchedule(input, '2027-01-01', calendar);
  assert.equal(parsed.title, 'czs生日');
  assert.equal(parsed.date, '2027-07-09');
  assert.equal(parsed.time, '15:00');
  assert.equal(parsed.repeat, 'lunar-yearly');
  assert.deepEqual(parsed.recognized.map(([start, end]) => input.slice(start, end)), ['每年六月初六', '下午三点']);
  const ordinary = parseTaskSchedule('每年六月六日复查', '2027-01-01', calendar);
  assert.equal(ordinary.date, '2027-06-06');
  assert.equal(ordinary.repeat, 'yearly');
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
