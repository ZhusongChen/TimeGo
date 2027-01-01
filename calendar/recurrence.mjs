export const repeatLabels = {
  none: '不重复',
  daily: '每天',
  workdays: '周一至周五',
  weekly: '每周',
  monthly: '每月同一天',
  yearly: '每年同一天',
  'lunar-yearly': '每年农历同一天',
};

export function matchesRecurrence(task, day, lunarCalendar) {
  const anchor = task?.start_date;
  if (!anchor || day < anchor) return false;
  switch (task.repeat) {
    case 'daily': return true;
    case 'workdays': return ![0, 6].includes(new Date(day).getUTCDay());
    case 'weekly': return new Date(day).getUTCDay() === new Date(anchor).getUTCDay();
    case 'monthly': return day.slice(8) === anchor.slice(8);
    case 'yearly': return day.slice(5) === anchor.slice(5);
    case 'lunar-yearly': return lunarCalendar.matches(anchor, day);
    default: return false;
  }
}
