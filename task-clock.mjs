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

function clockNumber(value) {
  const input = value.replace(/\s*分$/, '').replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10)).replaceAll('〇', '零').replaceAll('两', '二');
  if (/^\d+$/.test(input)) return Number(input);
  if (input.length === 1 && input !== '十') return chineseDigits.indexOf(input);
  const tens = input.match(/^([一二三四五六七八九])?十([零一二三四五六七八九])?$/);
  if (tens) return (tens[1] ? chineseDigits.indexOf(tens[1]) : 1) * 10 + (tens[2] ? chineseDigits.indexOf(tens[2]) : 0);
  if (/^零[零一二三四五六七八九]$/.test(input)) return chineseDigits.indexOf(input[1]);
  return NaN;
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
