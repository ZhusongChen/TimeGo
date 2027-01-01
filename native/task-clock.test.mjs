import assert from 'node:assert/strict';
import test from 'node:test';
import { parseClock } from '../task-clock.mjs';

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
