import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCalendarRepeat, parseClock, parseTaskSchedule } from '../task-clock.mjs';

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
