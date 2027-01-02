import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCalendarRepeat, parseClock, parseTaskSchedule } from './task-entry.mjs';
import { matchesRecurrence } from './recurrence.mjs';

test('recognizes Chinese spoken hours, minutes, and periods', () => {
  const cases = [
    ['下午三点进行工作', '15:00'],
    ['早上八点半出发', '08:30'],
    ['晚上八点零五分集合', '20:05'],
    ['下午两点一刻开会', '14:15'],
    ['十九点四十五分复盘', '19:45'],
    ['下午３：０５交稿', '15:05'],
    [' 3 点 30 分开会', '03:30'],
  ];
  for (const [text, time] of cases) assert.equal(parseClock(text, true)?.time, time, text);
});

test('recognizes a bare Chinese clock with a date without consuming task wording', () => {
  assert.equal(parseClock(' 三点开会', true)?.time, '03:00');
  assert.equal(parseClock('整理三点建议', true), null);
  assert.equal(parseClock('三点建议', false), null);
});

test('reports out-of-range minutes and hours', () => {
  assert.equal(parseClock('晚上八点六十分进行工作', true)?.error, '请输入有效的时间。');
  assert.equal(parseClock('二十五点进行工作', true)?.error, '请输入有效的时间。');
});

test('recognizes monthly and annual dates and schedules their next valid occurrence', () => {
  const rent = '每个月十五号';
  assert.deepEqual(parseCalendarRepeat(rent + '交房租', '2027-01-16'),
    { raw: rent, repeat: 'monthly', date: '2027-02-15' });
  assert.equal(parseCalendarRepeat('每月３１号归档', '2027-02-01').date, '2027-03-31');
  assert.equal(parseCalendarRepeat('每年3月8日体检', '2027-03-09').date, '2028-03-08');
  assert.equal(parseCalendarRepeat('每年阳历二月二十九日复盘', '2097-01-01').date, '2104-02-29');
});

test('recognizes repeat prefixes without taking words from the task title', () => {
  assert.deepEqual(parseCalendarRepeat('每年更新证件', '2027-01-01'),
    { raw: '每年', repeat: 'yearly', date: '' });
  assert.equal(parseCalendarRepeat('整理每月账单样式', '2027-01-01'), null);
  assert.equal(parseCalendarRepeat('每年4月31日归档', '2027-01-01').error, '请输入有效的重复日期。');
});

test('keeps source offsets for relative dates, times and repeat phrases', () => {
  const calendar = { parse: () => null };
  for (const [input, title, parts, time] of [
    ['🗓 明天下午三点开会', '🗓 开会', ['明天', '下午三点'], '15:00'],
    ['明晚8点家宴', '家宴', ['明晚', '8点'], '20:00'],
    ['每月15日下午五点转账', '转账', ['每月15日', '下午五点'], '17:00'],
    ['整理三点建议', '整理三点建议', [], ''],
  ]) {
    const parsed = parseTaskSchedule(input, '2027-01-01', calendar);
    assert.equal(parsed.title, title);
    assert.equal(parsed.time, time);
    assert.deepEqual(parsed.recognized.map(([start, end]) => input.slice(start, end)), parts);
  }
});

test('recognizes flexible dates and picks the next time when no day was entered', () => {
  const now = new Date(2027, 0, 1, 16);
  const cases = [
    ['三月体检', '体检', '2027-03-01', ''],
    ['三月六日9点出发', '出发', '2027-03-06', '09:00'],
    ['03/06体检', '体检', '2027-03-06', ''],
    ['03-06体检', '体检', '2027-03-06', ''],
    ['九点半开会', '开会', '2027-01-01', '21:30'],
    ['9:00开会', '开会', '2027-01-01', '21:00'],
    ['傍晚散步', '散步', '2027-01-01', '17:00'],
    ['上午回电话', '回电话', '2027-01-02', '09:00'],
  ];
  for (const [input, title, date, time] of cases) {
    const parsed = parseTaskSchedule(input, '2027-01-01', { parse: () => null }, true, now);
    assert.deepEqual([parsed.title, parsed.date, parsed.time], [title, date, time], input);
  }
});

test('expands interval, weekday, weekend, and month-end rules after their anchor', () => {
  for (const [input, repeat, anchor, included, excluded] of [
    ['每2天复盘', 'daily:2', '2027-01-01', '2027-01-03', '2027-01-02'],
    ['每2周复盘', 'weekly:2', '2027-01-01', '2027-01-15', '2027-01-08'],
    ['每2月复盘', 'monthly:2', '2027-01-01', '2027-03-01', '2027-02-01'],
    ['每周复盘', 'weekly', '2027-01-04', '2027-01-11', '2027-01-10'],
    ['每个工作日复盘', 'workdays', '2027-01-01', '2027-01-04', '2027-01-03'],
    ['每周末重复复盘', 'weekends', '2027-01-02', '2027-01-03', '2027-01-04'],
    ['每个3月6日复盘', 'yearly', '2027-03-06', '2028-03-06', '2028-03-05'],
    ['每月第1天复盘', 'monthly', '2027-01-01', '2027-02-01', '2027-02-02'],
    ['每月最1天复盘', 'month-end', '2027-01-31', '2027-02-28', '2027-02-27'],
  ]) {
    const parsed = parseTaskSchedule(input, '2027-01-01', { parse: () => null });
    assert.deepEqual([parsed.title, parsed.repeat, parsed.date], ['复盘', repeat, anchor], input);
    const task = { start_date: parsed.date, repeat: parsed.repeat };
    assert.ok(matchesRecurrence(task, included));
    assert.ok(!matchesRecurrence(task, excluded));
  }
});

test('keeps both reminder offsets and recognizes relative durations across dates', () => {
  const parse = (input, now) => parseTaskSchedule(input, '2027-01-31', { parse: () => null }, true, now);
  const now = new Date(2027, 0, 31, 23, 15);
  const input = '明天下午3点，提早3周交稿';
  const early = parse(input, now);
  assert.deepEqual([early.title, early.date, early.time, early.reminder], ['交稿', '2027-02-01', '15:00', [0, 30240]]);
  assert.deepEqual(early.recognized.map(([start, end]) => input.slice(start, end)), ['明天', '下午3点', '提早3周']);
  assert.deepEqual(parse('明天提前提醒我签字', now).reminder, [0, 5]);
  const delayed = parse('1小时30分以后提醒我取药', now);
  assert.deepEqual([delayed.title, delayed.date, delayed.time, delayed.reminder], ['取药', '2027-02-01', '00:45', 0]);
  assert.equal(parse('一个月后复查', now).date, '2027-02-28');
});
