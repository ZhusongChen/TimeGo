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
const monthlyDate = new RegExp('每(?:个)?月\\s*(?:的\\s*)?(' + dateNumber + ')\\s*[日号號]');
const yearlyDate = new RegExp('每年\\s*(?:的\\s*)?(?:(?:公历|阳历)\\s*)?(' + dateNumber + ')\\s*月\\s*('
  + dateNumber + ')\\s*[日号號]');

function clockNumber(value) {
  const input = value.replace(/\s*分$/, '').replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10)).replaceAll('〇', '零').replaceAll('两', '二');
  if (/^\d+$/.test(input)) return Number(input);
  if (input.length === 1 && input !== '十') return chineseDigits.indexOf(input);
  const tens = input.match(/^([一二三四五六七八九])?十([零一二三四五六七八九])?$/);
  if (tens) return (tens[1] ? chineseDigits.indexOf(tens[1]) : 1) * 10 + (tens[2] ? chineseDigits.indexOf(tens[2]) : 0);
  if (/^零[零一二三四五六七八九]$/.test(input)) return chineseDigits.indexOf(input[1]);
  return NaN;
}

export function parseCalendarRepeat(text, today) {
  const yearly = text.match(yearlyDate);
  const monthly = yearly ? null : text.match(monthlyDate);
  if (!yearly && !monthly) {
    const prefix = text.match(/^\s*(每年|每(?:个)?月)(?:的)?/);
    return prefix ? { raw: prefix[0], repeat: prefix[1] === '每年' ? 'yearly' : 'monthly', date: '' } : null;
  }

  const [currentYear, currentMonth] = today.split('-').map(Number);
  const month = yearly ? clockNumber(yearly[1]) : currentMonth;
  const day = clockNumber(yearly ? yearly[2] : monthly[1]);
  if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    const first = currentYear * 12 + month - 1;
    const pad = value => String(value).padStart(2, '0');
    for (let offset = 0; offset <= (yearly ? 96 : 2); offset += yearly ? 12 : 1) {
      const index = first + offset;
      const year = Math.floor(index / 12);
      if (year > 9999) break;
      const date = String(year).padStart(4, '0') + '-' + pad(index % 12 + 1) + '-' + pad(day);
      const stamp = new Date(date + 'T00:00:00Z');
      if (Number.isFinite(+stamp) && stamp.toISOString().startsWith(date + 'T') && date >= today) {
        return { raw: (yearly || monthly)[0], repeat: yearly ? 'yearly' : 'monthly', date };
      }
    }
  }
  return { error: '请输入有效的重复日期。' };
}

export function parseClock(text, hasDate, shorthand) {
  for (const match of text.matchAll(periodClock)) {
    const [raw, explicitPeriod, hours, colonMinutes, pointMinutes] = match;
    const period = explicitPeriod || (shorthand && match.index >= shorthand.end &&
      !text.slice(shorthand.end, match.index).trim() ? shorthand.period : '');
    // Bare Chinese numbers inside a title such as “整理三点建议” are not always times.
    if (!period && /[零〇一二两三四五六七八九十]/.test(hours)
      && (!hasDate || (match.index > 0 && !/[\s，,、。；;：:]/.test(text[match.index - 1])))) continue;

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
    return { raw, index: match.index, time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
  }
  return null;
}

export function parseTaskSchedule(raw, today, lunarCalendar, readPriority = true) {
  let title = raw;
  let date = '';
  let time = '';
  let repeat = 'none';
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

  if (!date) {
    const absolute = title.match(/(?:\b(\d{4})[-/]([01]?\d)[-/]([0-3]?\d)\b|(?:(\d{4})年\s*)?([01]?\d)月\s*([0-3]?\d)[日号])/);
    const relative = title.match(/今天|今日|明天|明早|明晚|后天|(下)?(?:周|星期)([一二三四五六日天])/);
    if (absolute) {
      const year = absolute[1] || absolute[4] || today.slice(0, 4);
      const month = absolute[2] || absolute[5];
      const day = absolute[3] || absolute[6];
      date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
      const stamp = new Date(date + 'T00:00:00Z');
      if (!Number.isFinite(+stamp) || !stamp.toISOString().startsWith(date + 'T')) return { error: '请输入有效的日期。' };
      consume(absolute[0], absolute.index);
    } else if (relative) {
      const token = relative[0];
      const stamp = new Date(today + 'T00:00:00Z');
      let days = token === '后天' ? 2 : token.startsWith('明') ? 1 : 0;
      if (relative[2]) {
        const weekday = '一二三四五六日'.indexOf(relative[2].replace('天', '日'));
        days = weekday - (stamp.getUTCDay() + 6) % 7;
        if (relative[1] || days < 0) days += 7;
      }
      stamp.setUTCDate(stamp.getUTCDate() + days);
      date = stamp.toISOString().slice(0, 10);
      if (token === '明早' || token === '明晚') {
        shorthand = { period: token === '明早' ? '早上' : '晚上', end: relative.index + token.length };
      }
      consume(token, relative.index);
    }
  }

  const clock = parseClock(title, Boolean(date), shorthand);
  if (clock?.error) return { ...clock, recognized };
  if (clock) {
    time = clock.time;
    consume(clock.raw, clock.index);
  } else if (shorthand) {
    time = shorthand.period === '晚上' ? '19:00' : '09:00';
  }
  let priority = 'normal';
  if (readPriority) {
    for (const match of title.matchAll(/(?:^|\s)[!！]高(?=\s|$)/g)) {
      priority = 'high';
      consume(match[0], match.index);
    }
  }
  title = title.trim().replace(/\s{2,}/g, ' ').replace(/^[，,、\s]+|[，,、\s]+$/g, '');
  return { title, date, time, repeat, priority, recognized: recognized.sort((a, b) => a[0] - b[0]) };
}
