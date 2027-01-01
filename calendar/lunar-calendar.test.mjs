import assert from 'node:assert/strict';
import test from 'node:test';
import data from './calendar-data.json' with { type: 'json' };
import { createLunarCalendar } from './lunar-calendar.mjs';
import { matchesRecurrence } from './recurrence.mjs';
import { parseTaskSchedule } from './task-entry.mjs';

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

test('shows the lunar month name on the first day and the day name thereafter', () => {
  assert.equal(calendar.dayInfo('2027-07-03').lunarLabel, '廿九');
  assert.deepEqual(calendar.dayInfo('2027-07-04'), { festival: '', term: '', rest: false, lunarLabel: '六月' });
  assert.equal(calendar.dayInfo('2027-07-05').lunarLabel, '初二');
  assert.equal(calendar.dayInfo('2025-07-25').lunarLabel, '闰六月');
  assert.equal(calendar.dayInfo('2025-07-26').lunarLabel, '初二');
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

test('applies the same recurrence rules to lunar and Gregorian dates', () => {
  const yearly = { start_date: '2027-07-09', repeat: 'lunar-yearly' };
  const monthly = { start_date: '2027-01-31', repeat: 'monthly' };
  const workdays = { start_date: '2027-01-04', repeat: 'workdays' };
  assert.ok(matchesRecurrence(yearly, '2028-07-27', calendar));
  assert.ok(!matchesRecurrence(yearly, '2028-07-09', calendar));
  assert.ok(matchesRecurrence(monthly, '2027-03-31', calendar));
  assert.ok(!matchesRecurrence(monthly, '2027-02-28', calendar));
  assert.ok(!matchesRecurrence(workdays, '2027-01-09', calendar));
  assert.ok(!matchesRecurrence(workdays, '2027-01-01', calendar));
});
