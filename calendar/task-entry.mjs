const digits = '0-9０-９';
const clockDigits = `${digits}零〇一二两三四五六七八九十`;
const period = '凌晨|早上|上午|中午|下午|傍晚|晚上';
const space = /\s*/.source;
const pointMinutes = `半|[一二两三]刻|[${clockDigits}]{1,3}${space}分|[${digits}]{1,2}(?![${digits}])`;
const periodClock = new RegExp(
  `(?<![${clockDigits}])(?:(${period})${space})?([${clockDigits}]{1,3})${space}`
  + `(?:[:：]${space}([${digits}]{2})(?![${digits}])|[点點](?:${space}(${pointMinutes}))?)`,
  'g',
);
const chineseDigits = '零一二三四五六七八九';
const dateNumber = '[' + clockDigits + ']{1,3}';
const monthlyDate = new RegExp('每(?:个)?月\\s*(?:的\\s*)?(?:第\\s*)?(' + dateNumber + ')\\s*[天日号號]');
const yearlyDate = new RegExp('每(?:年\\s*(?:的\\s*)?|个\\s*)(?:(?:公历|阳历)\\s*)?(' + dateNumber + ')\\s*月(?:\\s*('
  + dateNumber + ')\\s*[日号號])?');
const repeatInterval = new RegExp('每\\s*(' + dateNumber + ')\\s*(?:个\\s*)?(天|周|星期|月)(?:重复)?');
const absoluteDate = new RegExp(
  '(?<![' + digits + '])([' + digits + ']{4})[-/](' + dateNumber + ')[-/](' + dateNumber + ')(?![' + clockDigits + '])'
  + '|(?<![' + digits + '])(' + dateNumber + ')[-/](' + dateNumber + ')(?![' + clockDigits + ']|[-/])'
  + '|(?:(' + '[' + clockDigits + ']{4})年\\s*)?(' + dateNumber + ')月(?:\\s*(' + dateNumber + ')[日号號])?');
const earlyReminder = new RegExp('(?:提前|提早)(?:\\s*(' + dateNumber + ')\\s*(分钟|小时|天|周|星期)(?:提醒我?)?|\\s*提醒我?)');
const delayedReminder = new RegExp('(' + dateNumber + ')\\s*(分钟|小时|天|周|星期|个月|月|年)'
  + '(?:\\s*(' + dateNumber + ')\\s*分(?:钟)?)?\\s*(?:之后|以后|后)(?:提醒我?)?');
const defaultHours = { 凌晨: 0, 早上: 7, 上午: 9, 中午: 12, 下午: 13, 傍晚: 17, 晚上: 20 };
const durationMinutes = { 分钟: 1, 小时: 60, 天: 1440, 周: 10080, 星期: 10080 };
const pad = value => String(value).padStart(2, '0');
const dateOf = (year, month, day) => String(year).padStart(4, '0') + '-' + pad(month) + '-' + pad(day);
const clockText = (hour, minute) => pad(hour) + ':' + pad(minute);
const dayStamp = day => new Date(day + 'T00:00:00Z');
const localDay = stamp => dateOf(stamp.getFullYear(), stamp.getMonth() + 1, stamp.getDate());
const weekday = day => (dayStamp(day).getUTCDay() + 6) % 7;
const addDays = (day, days) => new Date(+dayStamp(day) + days * 86400000).toISOString().slice(0, 10);
function monthEnd(year, month) {
  const stamp = dayStamp(dateOf(year, month, 1));
  stamp.setUTCMonth(stamp.getUTCMonth() + 1, 0);
  return stamp.getUTCDate();
}

function clockNumber(value) {
  const input = value.replace(/\s*分$/, '').replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10)).replaceAll('〇', '零').replaceAll('两', '二');
  if (/^\d+$/.test(input)) return Number(input);
  const tens = input.match(/^([一二三四五六七八九])?十([零一二三四五六七八九])?$/);
  if (tens) return (tens[1] ? chineseDigits.indexOf(tens[1]) : 1) * 10 + (tens[2] ? chineseDigits.indexOf(tens[2]) : 0);
  if (/^[零一二三四五六七八九]+$/.test(input)) return Number(Array.from(input, digit => chineseDigits.indexOf(digit)).join(''));
  return NaN;
}

function upcomingDate(today, month, day, yearly) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  const first = Number(today.slice(0, 4)) * 12 + month - 1;
  for (let offset = 0; offset <= (yearly ? 96 : 2); offset += yearly ? 12 : 1) {
    const index = first + offset;
    const date = dateOf(Math.floor(index / 12), index % 12 + 1, day);
    if (date >= today && validDate(date)) return date;
  }
  return '';
}

function validDate(date) {
  const stamp = dayStamp(date);
  return Number.isFinite(+stamp) && stamp.toISOString().startsWith(date + 'T') && !date.startsWith('0000');
}

export function parseCalendarRepeat(text, today) {
  const yearly = text.match(yearlyDate);
  const monthly = yearly ? null : text.match(monthlyDate);
  if (yearly || monthly) {
    const month = yearly ? clockNumber(yearly[1]) : Number(today.slice(5, 7));
    const day = yearly && !yearly[2] ? 1 : clockNumber(yearly ? yearly[2] : monthly[1]);
    const date = upcomingDate(today, month, day, Boolean(yearly));
    return date ? { raw: (yearly || monthly)[0], repeat: yearly ? 'yearly' : 'monthly', date }
      : { error: '请输入有效的重复日期。' };
  }
  const interval = text.match(repeatInterval);
  if (interval) {
    const step = clockNumber(interval[1]);
    if (step < 1 || step > 999) return { error: '请输入有效的重复间隔。' };
    const unit = interval[2] === '天' ? 'daily' : interval[2] === '月' ? 'monthly' : 'weekly';
    return { raw: interval[0], repeat: step === 1 ? unit : unit + ':' + step, date: '' };
  }
  const last = text.match(/每(?:个)?月\s*(?:的\s*)?(?:最后(?:1|一)?|最(?:1|一))[天日]/);
  if (last) {
    const [year, month] = today.split('-').map(Number);
    return { raw: last[0], repeat: 'month-end', date: dateOf(year, month, monthEnd(year, month)) };
  }
  const special = text.match(/每(?:个)?工作日(?:重复)?|每周末(?:重复)?|每(?:周|星期)([一二三四五六日天])(?:重复)?/);
  if (special) {
    const day = weekday(today);
    if (special[0].includes('工作日')) return { raw: special[0], repeat: 'workdays', date: addDays(today, day < 5 ? 0 : 7 - day) };
    if (special[0].includes('末')) return { raw: special[0], repeat: 'weekends', date: addDays(today, Math.max(0, 5 - day)) };
    return { raw: special[0], repeat: 'weekly', date: addDays(today, ('一二三四五六日'.indexOf(special[1].replace('天', '日')) - day + 7) % 7) };
  }
  const prefix = text.match(/^\s*(每年|每(?:个)?月|每天|每周|每星期)(?:的|重复)?/);
  if (!prefix) return null;
  const unit = prefix[1].at(-1);
  return { raw: prefix[0], repeat: { 年: 'yearly', 月: 'monthly', 天: 'daily' }[unit] || 'weekly', date: '' };
}

export function parseClock(text, hasDate, shorthand) {
  for (const match of text.matchAll(periodClock)) {
    const [raw, explicitPeriod, hours, colonMinutes, pointMinutes] = match;
    const period = explicitPeriod || (shorthand && match.index >= shorthand.end &&
      !text.slice(shorthand.end, match.index).trim() ? shorthand.period : '');
    // Bare Chinese numbers inside a title such as “整理三点建议” are not always times.
    if (!period && /[零〇一二两三四五六七八九十]/.test(hours)) {
      const after = text.slice(match.index + raw.length);
      if (match.index > 0 && !/[\s，,、。；;：:]/.test(text[match.index - 1])) continue;
      if (!hasDate && /^(建议|意见|要求|原则|注意事项)/.test(after)) continue;
    }

    let hour = clockNumber(hours);
    const minuteText = colonMinutes || pointMinutes;
    const minute = !minuteText ? 0 : minuteText === '半' ? 30
      : minuteText.endsWith('刻') ? clockNumber(minuteText[0]) * 15 : clockNumber(minuteText);
    if (['下午', '傍晚', '晚上'].includes(period) && hour < 12) hour += 12;
    if (period === '中午' && hour < 7) hour += 12;
    if (['凌晨', '早上', '上午'].includes(period) && hour === 12) hour = 0;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
      return { error: '请输入有效的时间。' };
    }
    return { raw, index: match.index, time: clockText(hour, minute), ambiguous: !period && hour >= 1 && hour <= 12 };
  }
  return null;
}

export function parseTaskSchedule(raw, today, lunarCalendar, readPriority = true, now = new Date(), selected = '') {
  let title = raw;
  let date = '';
  let time = '';
  let repeat = 'none';
  let reminder = null;
  let shorthand;
  const recognized = [];
  function consume(phrase, index = title.indexOf(phrase), omitCopula = false) {
    const key = (omitCopula ? phrase.replace(/\s*是$/, '') : phrase).trimEnd();
    const start = index + key.length - key.trimStart().length;
    if (index >= 0 && start < index + key.length) recognized.push([start, index + key.length]);
    title = title.slice(0, index) + ' '.repeat(phrase.length) + title.slice(index + phrase.length);
  }

  const lunar = lunarCalendar.parse(title, today);
  const periodic = lunar ? null : parseCalendarRepeat(title, today);
  if (lunar?.error || periodic?.error) return lunar || periodic;
  if (lunar || periodic) {
    const schedule = lunar || periodic;
    date = schedule.date;
    repeat = schedule.repeat;
    consume(schedule.raw, title.indexOf(schedule.raw), Boolean(lunar));
  }

  const early = title.match(earlyReminder);
  let advance = 0;
  if (early) {
    advance = early[1] ? clockNumber(early[1]) * durationMinutes[early[2]] : 5;
    if (advance > 0) consume(early[0], early.index);
  }
  const delay = title.match(delayedReminder);
  const current = localDay(now) === today ? now : new Date(today + 'T00:00:00');
  if (delay) {
    const amount = clockNumber(delay[1]);
    const minutes = delay[3] ? clockNumber(delay[3]) : 0;
    if (amount < 0 || minutes < 0 || (delay[3] && delay[2] !== '小时') || (!amount && !minutes)) {
      return { error: '请输入有效的延后时间。', recognized };
    }
    const target = new Date(current);
    const unit = delay[2];
    if (unit === '年' || unit.endsWith('月')) {
      const day = target.getDate();
      target.setDate(1);
      target.setMonth(target.getMonth() + amount * (unit === '年' ? 12 : 1));
      target.setDate(Math.min(day, monthEnd(target.getFullYear(), target.getMonth() + 1)));
    } else if (unit === '天' || unit === '周' || unit === '星期') {
      target.setDate(target.getDate() + amount * (unit === '天' ? 1 : 7));
    } else {
      target.setTime(+target + (amount * durationMinutes[unit] + minutes) * 60000);
    }
    date = localDay(target);
    time = clockText(target.getHours(), target.getMinutes());
    if (!validDate(date)) return { error: '请输入有效的延后时间。', recognized };
    consume(delay[0], delay.index);
  }

  if (!date) {
    const absolute = title.match(absoluteDate);
    const relative = title.match(/今天|今日|明天|明早|明晚|后天|([本下])?(?:周|星期)([一二三四五六日天])/);
    if (absolute) {
      const year = absolute[1] || absolute[6];
      const month = clockNumber(absolute[2] || absolute[4] || absolute[7]);
      const day = clockNumber(absolute[3] || absolute[5] || absolute[8] || '1');
      date = year ? dateOf(clockNumber(year), month, day) : upcomingDate(today, month, day, true);
      if (!date || !validDate(date)) return { error: '请输入有效的日期。' };
      consume(absolute[0], absolute.index);
    } else if (relative) {
      const token = relative[0];
      const stamp = new Date(today + 'T00:00:00Z');
      let days = token === '后天' ? 2 : token.startsWith('明') ? 1 : 0;
      if (relative[2]) {
        const targetDay = '一二三四五六日'.indexOf(relative[2].replace('天', '日'));
        days = targetDay - weekday(today);
        if (relative[1] === '下' || (!relative[1] && days < 0)) days += 7;
      }
      stamp.setUTCDate(stamp.getUTCDate() + days);
      date = stamp.toISOString().slice(0, 10);
      if (token === '明早' || token === '明晚') {
        shorthand = { period: token === '明早' ? '早上' : '晚上', end: relative.index + token.length };
      }
      consume(token, relative.index);
    }
  }

  if (!date && repeat === 'weekly') date = addDays(today, (7 - weekday(today)) % 7);
  if (!date && repeat !== 'none') date = selected || today;
  const clock = time ? null : parseClock(title, Boolean(date), shorthand);
  if (clock?.error) return { ...clock, recognized };
  if (clock) {
    time = clock.time;
    consume(clock.raw, clock.index);
  } else if (shorthand) {
    time = shorthand.period === '晚上' ? '19:00' : '09:00';
  } else if (!time) {
    const bare = title.match(new RegExp('(?:' + period + ')(?!茶)'));
    if (bare) {
      time = clockText(defaultHours[bare[0]], 0);
      consume(bare[0], bare.index);
    }
  }
  if (!date && selected && selected !== today && time) date = selected;
  if (time && (!date || (date === today && clock?.ambiguous))) {
    const [hour, minute] = time.split(':').map(Number);
    const hours = clock?.ambiguous ? [hour % 12, hour % 12 + 12] : [hour];
    const currentMinute = current.getHours() * 60 + current.getMinutes();
    const next = hours.find(candidate => candidate * 60 + minute >= currentMinute);
    if (!date || next !== undefined) {
      date = next === undefined ? addDays(today, 1) : today;
      time = clockText(next ?? hours[0], minute);
    }
  }
  if (advance > 0 && !date) date = selected || today;
  if (time || advance > 0) reminder = advance > 0 ? [0, advance] : 0;
  let priority = 'normal';
  if (readPriority) {
    for (const match of title.matchAll(/(?:^|\s)[!！]高(?=\s|$)/g)) {
      priority = 'high';
      consume(match[0], match.index);
    }
  }
  title = title.trim().replace(/\s{2,}/g, ' ').replace(/^[，,、\s]+|[，,、\s]+$/g, '');
  return { title, date, time, repeat, reminder, priority, recognized: recognized.sort((a, b) => a[0] - b[0]) };
}
