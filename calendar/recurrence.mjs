export const repeatLabels = {
  none: '不重复',
  daily: '每天',
  workdays: '周一至周五',
  weekends: '周六和周日',
  weekly: '每周',
  monthly: '每月同一天',
  'month-end': '每月最后一天',
  yearly: '每年同一天',
  'lunar-yearly': '每年农历同一天',
};

export function recurrenceInterval(repeat) {
  const match = /^(daily|weekly|monthly):([1-9]\d{0,2})$/.exec(repeat);
  return match && Number(match[2]) > 1 ? [match[1], Number(match[2])] : null;
}

export function recurrenceLabel(repeat) {
  if (Object.hasOwn(repeatLabels, repeat)) return repeatLabels[repeat];
  const interval = recurrenceInterval(repeat);
  return interval ? '每 ' + interval[1] + ' ' + { daily: '天', weekly: '周', monthly: '个月' }[interval[0]] : '';
}

export function reminderLabel(reminder) {
  if (reminder === 0) return '开始时提醒';
  if (!Array.isArray(reminder)) return '';
  const minutes = reminder[1];
  const [amount, unit] = [[10080, '周'], [1440, '天'], [60, '小时'], [1, '分钟']]
    .find(([size]) => minutes % size === 0);
  return '开始时及提前 ' + minutes / amount + ' ' + unit + '提醒';
}

export function validReminder(reminder) {
  return reminder === null || [0, 5, 15, 30, 60, 1440].includes(reminder)
    || (Array.isArray(reminder) && reminder.length === 2 && reminder[0] === 0
      && Number.isInteger(reminder[1]) && reminder[1] > 0 && reminder[1] <= 999 * 10080);
}

export function monthDistance(from, to) {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

export function matchesRecurrence(task, day, lunarCalendar) {
  const anchor = task?.start_date;
  if (!anchor || day < anchor) return false;
  switch (task.repeat) {
    case 'daily': return true;
    case 'workdays': return ![0, 6].includes(new Date(day).getUTCDay());
    case 'weekends': return [0, 6].includes(new Date(day).getUTCDay());
    case 'weekly': return new Date(day).getUTCDay() === new Date(anchor).getUTCDay();
    case 'monthly': return day.slice(8) === anchor.slice(8);
    case 'month-end': return new Date(Date.parse(day) + 86400000).getUTCDate() === 1;
    case 'yearly': return day.slice(5) === anchor.slice(5);
    case 'lunar-yearly': return lunarCalendar.matches(anchor, day);
    default: {
      const interval = recurrenceInterval(task.repeat);
      if (!interval) return false;
      const [unit, count] = interval;
      if (unit === 'monthly') return day.slice(8) === anchor.slice(8) && monthDistance(anchor, day) % count === 0;
      return ((Date.parse(day) - Date.parse(anchor)) / 86400000) % (unit === 'weekly' ? count * 7 : count) === 0;
    }
  }
}
