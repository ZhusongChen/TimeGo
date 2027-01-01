const dayMs = 86400000;
const lunarPattern = /(?:(每年\s*)(?:的\s*)?([农農][历曆])?|([农農][历曆]))\s*(?:([0-9０-９零〇一二三四五六七八九]{4})年\s*)?([闰閏])?([0-9０-９正冬腊臘一二两三四五六七八九十]{1,3})月\s*(初?[0-9０-９一二两三四五六七八九十廿卅]{1,3})(?:[日号號])?(?:\s*是)?/g;

function number(value) {
  const digits = '零一二三四五六七八九';
  const normalized = value.replace(/^[初]/, '').replaceAll('〇', '零').replaceAll('两', '二')
    .replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10))
    .replace(/[零一二三四五六七八九]/g, digit => String(digits.indexOf(digit)));
  if (/^\d+$/.test(normalized)) return Number(normalized);
  if (normalized === '卅') return 30;
  if (/^廿\d?$/.test(normalized)) return 20 + Number(normalized.slice(1));
  const tens = normalized.match(/^([1-9])?十(\d)?$/);
  return tens ? Number(tens[1] || 1) * 10 + Number(tens[2] || 0) : NaN;
}

const iso = epoch => new Date(epoch * dayMs).toISOString().slice(0, 10);

export function createLunarCalendar(data) {
  const { months, holidays, termsByYear, terms, solarFestivals, lunarFestivals, lunarDayNames, lunarMonthNames } = data;
  const byMonth = new Map();
  for (const month of months) {
    if (!byMonth.has(month[2])) byMonth.set(month[2], []);
    byMonth.get(month[2]).push(month);
  }

  function dateAt(date) {
    const epoch = Date.parse(date) / dayMs;
    if (!Number.isFinite(epoch)) return null;
    let low = 0;
    let high = months.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (months[mid][0] <= epoch) low = mid + 1;
      else high = mid;
    }
    if (!low) return null;
    const [start, year, month, length] = months[low - 1];
    return epoch < start + length ? { year, month, day: epoch - start + 1 } : null;
  }

  function nextDate(month, day, from, year = null) {
    if (!Number.isInteger(day) || day < 1 || day > 30) return '';
    const earliest = Date.parse(from) / dayMs;
    for (const [start, lunarYear, , length] of byMonth.get(month) || []) {
      const candidate = start + day - 1;
      if (day <= length && (year === null ? candidate >= earliest : year === lunarYear)) return iso(candidate);
    }
    return '';
  }

  function matches(anchor, target) {
    const first = dateAt(anchor);
    const second = dateAt(target);
    return Boolean(first && second && first.month === second.month && first.day === second.day);
  }

  function parse(text, today) {
    for (const match of text.matchAll(lunarPattern)) {
      const [raw, yearly, markedYearly, marked, yearText, leap, monthText, dayText] = match;
      if (!markedYearly && !marked && !leap && !/[正冬腊臘]/.test(monthText) && !/^[初廿卅]/.test(dayText)) continue;
      const month = ({ 正: 1, 冬: 11, 腊: 12, 臘: 12 })[monthText] || number(monthText);
      const date = nextDate(leap ? -month : month, number(dayText), today, yearText ? number(yearText) : null);
      if (!date) return { error: '请输入受支持的有效农历日期。' };
      return { raw, date, repeat: yearly ? 'lunar-yearly' : 'none' };
    }
    return null;
  }

  function dayInfo(date) {
    const [year, month, day] = date.split('-').map(Number);
    const index = (month - 1) * 2;
    const termDates = termsByYear[year] || [];
    const term = day === termDates[index] ? terms[index] : day === termDates[index + 1] ? terms[index + 1] : '';
    const lunar = dateAt(date);
    let festival = solarFestivals[month + '-' + day] || (lunar && lunarFestivals[lunar.month + '-' + lunar.day]) || '';
    if (!festival && lunar?.month === 12) {
      const tomorrow = dateAt(iso(Date.parse(date) / dayMs + 1));
      if (tomorrow?.month === 1 && tomorrow.day === 1) festival = '除夕';
    }
    if (term === '清明' && !festival) festival = '清明节';
    const dayKey = date.slice(5);
    const rest = (holidays[year] || []).some(range => {
      const [start, end = start] = range.split(':');
      return dayKey >= start && dayKey <= end;
    });
    let lunarLabel = '';
    if (lunar) {
      lunarLabel = lunar.day === 1
        ? (lunar.month < 0 ? '闰' : '') + lunarMonthNames[Math.abs(lunar.month) - 1]
        : lunarDayNames[lunar.day - 1];
    }
    return { festival, term: term === '清明' && festival === '清明节' ? '' : term, rest, lunarLabel };
  }

  return { dateAt, nextDate, matches, parse, dayInfo };
}
