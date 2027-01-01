import { writeFile } from 'node:fs/promises';
import lunar from 'lunar-javascript';

const { LunarYear, Solar } = lunar;
const dayMs = 86400000;
const firstYear = 1900;
const lastYear = 2100;
const terms = '小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至'.split(' ');
const lunarDayNames = ('初一 初二 初三 初四 初五 初六 初七 初八 初九 初十 十一 十二 十三 十四 十五 ' +
  '十六 十七 十八 十九 二十 廿一 廿二 廿三 廿四 廿五 廿六 廿七 廿八 廿九 三十').split(' ');
const lunarMonthNames = '正月 二月 三月 四月 五月 六月 七月 八月 九月 十月 冬月 腊月'.split(' ');

// 国务院办公厅公布的放假日期，含调休形成的连休。来源见 README。
const holidays = {
  2026: ['01-01:01-03', '02-15:02-23', '04-04:04-06', '05-01:05-05', '06-19:06-21', '09-25:09-27', '10-01:10-07'],
  2027: ['01-01:01-03', '02-05:02-13', '04-03:04-05', '05-01:05-05', '06-09', '09-15', '10-01:10-07'],
};
const solarFestivals = { '1-1': '元旦', '5-1': '劳动节', '6-1': '儿童节', '10-1': '国庆节', '12-24': '平安夜', '12-25': '圣诞节' };
const lunarFestivals = { '1-1': '春节', '1-15': '元宵节', '2-2': '龙抬头', '5-5': '端午节', '7-7': '七夕节', '7-15': '中元节', '8-15': '中秋节', '9-9': '重阳节', '12-8': '腊八节' };

const months = [];
const termsByYear = {};
for (let year = firstYear; year <= lastYear; year++) {
  for (const month of LunarYear.fromYear(year).getMonthsInYear()) {
    const first = Solar.fromJulianDay(month.getFirstJulianDay()).toYmd();
    months.push([Date.parse(first) / dayMs, year, month.getMonth(), month.getDayCount()]);
  }
  const table = Solar.fromYmd(year, 6, 1).getLunar().getJieQiTable();
  const dates = [...new Set(Object.values(table).map(solar => solar.toYmd()))].filter(date => date.startsWith(`${year}-`)).sort();
  if (dates.length !== 24) throw new Error(`Expected 24 solar terms for ${year}`);
  termsByYear[year] = dates.map(date => Number(date.slice(-2)));
}

const data = { terms, termsByYear, holidays, solarFestivals, lunarFestivals, lunarDayNames, lunarMonthNames };
const metadata = JSON.stringify(data, null, 2);
const rows = months.map(month => `    ${JSON.stringify(month)}`).join(',\n');
await writeFile(new URL('../calendar/calendar-data.json', import.meta.url),
  `{\n  "months": [\n${rows}\n  ],\n${metadata.slice(2)}\n`);
