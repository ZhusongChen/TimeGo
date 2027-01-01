package com.timego.planner;

import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetCalendar.Month;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class WidgetQuickEntry {
    private static final String DIGITS = "0-9０-９";
    private static final String NUMBERS = DIGITS + "零〇一二两三四五六七八九十";
    private static final String NUMBER = "[" + NUMBERS + "]{1,3}";
    private static final Pattern ABSOLUTE = Pattern.compile(
        "(?<![" + DIGITS + "])([" + DIGITS + "]{4})[-/](" + NUMBER + ")[-/](" + NUMBER + ")(?![" + NUMBERS + "])"
            + "|(?:([" + NUMBERS + "]{4})年\\s*)?(" + NUMBER + ")月\\s*(" + NUMBER + ")[日号]");
    private static final Pattern RELATIVE = Pattern.compile("今天|今日|明天|明早|明晚|后天|([本下])?(?:周|星期)([一二三四五六日天])");
    private static final Pattern MONTHLY = Pattern.compile("每(?:个)?月\\s*(?:的\\s*)?(" + NUMBER + ")\\s*[日号號]");
    private static final Pattern YEARLY = Pattern.compile("每年\\s*(?:的\\s*)?(?:(?:公历|阳历)\\s*)?(" + NUMBER
        + ")\\s*月\\s*(" + NUMBER + ")\\s*[日号號]");
    private static final Pattern REPEAT_PREFIX = Pattern.compile("^\\s*(每年|每(?:个)?月)(?:的)?");
    private static final Pattern LUNAR = Pattern.compile(
        "(?:(每年\\s*)(?:的\\s*)?([农農][历曆])?|([农農][历曆]))\\s*"
            + "(?:([" + NUMBERS + "]{4})年\\s*)?([闰閏])?([正冬腊臘" + NUMBERS + "]{1,3})月\\s*"
            + "(初?[" + NUMBERS + "廿卅]{1,3})(?:[日号號])?(?:\\s*是)?");
    private static final Pattern TIME = Pattern.compile(
        "(?<![" + NUMBERS + "])(?:(凌晨|早上|上午|中午|下午|傍晚|晚上)\\s*)?(" + NUMBER + ")\\s*"
            + "(?:[:：]\\s*([" + DIGITS + "]{2})(?![" + DIGITS + "])|[点點](?:\\s*(半|[一二两三]刻|"
            + NUMBER + "\\s*分|[" + DIGITS + "]{1,2}(?![" + DIGITS + "])))?)");
    private static final String CHINESE_DIGITS = "零一二三四五六七八九";

    static final class Entry {
        final String title, time, repeat;
        final Day day;
        final List<Range> recognized;

        Entry(String title, Day day, String time, String repeat, List<Range> recognized) {
            this.title = title;
            this.day = day;
            this.time = time;
            this.repeat = repeat;
            this.recognized = recognized;
        }
    }

    static final class Range {
        final int start, end;

        Range(int start, int end) {
            this.start = start;
            this.end = end;
        }
    }

    static final class InvalidDate extends IllegalArgumentException {}
    static final class InvalidTime extends IllegalArgumentException {}

    private WidgetQuickEntry() {}

    static Entry parse(String raw, Day today, Day fallback, LunarCalendar lunarCalendar) {
        String title = raw;
        Day date = null;
        String shorthand = "";
        int shorthandEnd = -1;
        String repeat = "none";
        List<Range> recognized = new ArrayList<>();
        Matcher lunar = LUNAR.matcher(title);
        boolean hasLunarDate = findLunarDate(lunar);
        if (!hasLunarDate) {
            Matcher annual = YEARLY.matcher(title);
            Matcher monthly = MONTHLY.matcher(title);
            boolean yearly = annual.find();
            if (yearly || monthly.find()) {
                Matcher periodic = yearly ? annual : monthly;
                int month = yearly ? number(periodic.group(1)) : today.month;
                int day = number(periodic.group(yearly ? 2 : 1));
                date = upcoming(today, yearly, month, day);
                repeat = yearly ? "yearly" : "monthly";
                title = consume(title, periodic, recognized, false);
            } else {
                Matcher prefix = REPEAT_PREFIX.matcher(title);
                if (prefix.find()) {
                    repeat = "每年".equals(prefix.group(1)) ? "yearly" : "monthly";
                    title = consume(title, prefix, recognized, false);
                }
            }
        }
        Matcher absolute = ABSOLUTE.matcher(title);
        Matcher relative = RELATIVE.matcher(title);
        if (hasLunarDate) {
            String monthText = lunar.group(6);
            int month;
            switch (monthText) {
                case "正": month = 1; break;
                case "冬": month = 11; break;
                case "腊":
                case "臘": month = 12; break;
                default: month = number(monthText);
            }
            String dayText = lunar.group(7).replaceFirst("^初", "");
            int lunarDay = dayText.equals("卅") ? 30 : dayText.equals("廿") ? 20 : number(dayText);
            if (dayText.startsWith("廿") && dayText.length() == 2) {
                int units = digit(dayText.charAt(1));
                lunarDay = units < 0 ? -1 : 20 + units;
            }
            Integer year = lunar.group(4) == null ? null : number(lunar.group(4));
            if (month < 1 || month > 12) throw new InvalidDate();
            date = lunarCalendar.nextDate(lunar.group(5) == null ? month : -month, lunarDay, today, year);
            if (date == null) throw new InvalidDate();
            repeat = lunar.group(1) == null ? "none" : "lunar-yearly";
            title = consume(title, lunar, recognized, true);
        } else if (date == null && absolute.find()) {
            boolean separated = absolute.group(1) != null;
            String year = absolute.group(separated ? 1 : 4);
            try {
                int y = year == null ? today.year : number(year);
                int month = number(absolute.group(separated ? 2 : 5));
                int dateOfMonth = number(absolute.group(separated ? 3 : 6));
                if (y < 1 || month < 1 || dateOfMonth < 1) throw new InvalidDate();
                date = Day.of(y, month, dateOfMonth);
            } catch (IllegalArgumentException error) {
                throw new InvalidDate();
            }
            title = consume(title, absolute, recognized, false);
        } else if (date == null && relative.find()) {
            String token = relative.group();
            if (relative.group(2) != null) {
                int weekday = "一二三四五六日".indexOf(relative.group(2).replace('天', '日'));
                int delta = weekday - today.weekday;
                String week = relative.group(1);
                if ("下".equals(week) || (week == null && delta < 0)) delta += 7;
                date = today.plusDays(delta);
            } else {
                date = today.plusDays("后天".equals(token) ? 2 : token.startsWith("明") ? 1 : 0);
            }
            shorthand = "明早".equals(token) ? "早上" : "明晚".equals(token) ? "晚上" : "";
            shorthandEnd = relative.end();
            title = consume(title, relative, recognized, false);
        }

        String time = "";
        Matcher clock = TIME.matcher(title);
        while (clock.find()) {
            String period = clock.group(1);
            if (period == null && !shorthand.isEmpty() && clock.start() >= shorthandEnd &&
                title.substring(shorthandEnd, clock.start()).trim().isEmpty()) period = shorthand;
            String hours = clock.group(2);
            if (period == null && !hours.matches("[" + DIGITS + "]+") &&
                (date == null || (clock.start() > 0 && !Character.isWhitespace(title.charAt(clock.start() - 1))
                    && "，,、。；;：:".indexOf(title.charAt(clock.start() - 1)) < 0))) continue;
            time = clockTime(clock, period);
            title = consume(title, clock, recognized, false);
            break;
        }
        if (time.isEmpty() && !shorthand.isEmpty()) {
            time = "早上".equals(shorthand) ? "09:00" : "19:00";
        }
        title = title.replaceAll("[\\s\\p{Z}]+", " ").replaceAll("^[，,、 ]+|[，,、 ]+$", "");
        recognized.sort(Comparator.comparingInt(range -> range.start));
        return new Entry(title, date == null ? fallback : date, time, repeat, recognized);
    }

    private static boolean findLunarDate(Matcher lunar) {
        while (lunar.find()) {
            if (lunar.group(2) != null || lunar.group(3) != null || lunar.group(5) != null ||
                lunar.group(6).matches("[正冬腊臘]") || lunar.group(7).matches("[初廿卅].*")) return true;
        }
        return false;
    }

    private static String consume(String text, Matcher match, List<Range> recognized, boolean omitCopula) {
        int start = match.start();
        int end = match.end();
        if (omitCopula && text.charAt(end - 1) == '是') end--;
        while (start < end && Character.isWhitespace(text.charAt(start))) start++;
        while (end > start && Character.isWhitespace(text.charAt(end - 1))) end--;
        if (start < end) recognized.add(new Range(start, end));
        char[] spaces = new char[match.end() - match.start()];
        Arrays.fill(spaces, ' ');
        return text.substring(0, match.start()) + new String(spaces) + text.substring(match.end());
    }

    private static Day upcoming(Day today, boolean yearly, int month, int day) {
        if (month < 1 || month > 12 || day < 1 || day > 31) throw new InvalidDate();
        Month first = new Month(today.year, month);
        for (int offset = 0; offset <= (yearly ? 96 : 2); offset += yearly ? 12 : 1) {
            Month candidate = first.plusMonths(offset);
            if (candidate.year > 9999) break;
            if (day > candidate.lengthOfMonth()) continue;
            Day date = Day.of(candidate.year, candidate.month, day);
            if (!date.isBefore(today)) return date;
        }
        throw new InvalidDate();
    }

    private static String clockTime(Matcher clock, String period) {
        int hour = number(clock.group(2));
        String minutes = clock.group(3) != null ? clock.group(3) : clock.group(4);
        int minute = minutes == null ? 0 : "半".equals(minutes) ? 30
            : minutes.endsWith("刻") ? number(minutes.substring(0, 1)) * 15
            : number(minutes.replaceFirst("\\s*分$", ""));
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) throw new InvalidTime();
        if (("下午".equals(period) || "傍晚".equals(period) || "晚上".equals(period)) && hour < 12) hour += 12;
        if ("中午".equals(period) && hour < 7) hour += 12;
        if (("凌晨".equals(period) || "早上".equals(period) || "上午".equals(period)) && hour == 12) hour = 0;
        return String.format(Locale.ROOT, "%02d:%02d", hour, minute);
    }

    private static int number(String value) {
        int tens = value.indexOf('十');
        if (tens >= 0) {
            if (tens > 1 || value.length() - tens > 2) return -1;
            int prefix = tens == 0 ? 1 : digit(value.charAt(0));
            int suffix = tens == value.length() - 1 ? 0 : digit(value.charAt(tens + 1));
            return prefix < 1 || suffix < 0 ? -1 : prefix * 10 + suffix;
        }
        int result = 0;
        for (int i = 0; i < value.length(); i++) {
            int digit = digit(value.charAt(i));
            if (digit < 0) return -1;
            result = result * 10 + digit;
        }
        return result;
    }

    private static int digit(char value) {
        if (value == '两') return 2;
        if (value == '〇') return 0;
        int arabic = Character.digit(value, 10);
        return arabic >= 0 ? arabic : CHINESE_DIGITS.indexOf(value);
    }
}
