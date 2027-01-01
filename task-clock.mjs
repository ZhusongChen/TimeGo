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
    const prefix = text.match(/^(每年|每(?:个)?月)(?:的)?/);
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

export function parseClock(text, hasDate) {
  for (const match of text.matchAll(periodClock)) {
    const [raw, period, hours, colonMinutes, pointMinutes] = match;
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
