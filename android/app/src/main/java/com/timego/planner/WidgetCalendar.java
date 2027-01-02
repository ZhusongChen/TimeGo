package com.timego.planner;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.GregorianCalendar;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.function.Predicate;

final class WidgetCalendar {
    private WidgetCalendar() {}

    private static final long DAY_MILLIS = 86_400_000;

    private static GregorianCalendar utc() {
        GregorianCalendar calendar = new GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT);
        calendar.setGregorianChange(new Date(Long.MIN_VALUE));
        calendar.setLenient(false);
        return calendar;
    }

    static final class Day {
        final long epoch;
        final int year, month, day, weekday;

        Day(long epoch) {
            this.epoch = epoch;
            GregorianCalendar date = utc();
            date.setTimeInMillis(epoch * DAY_MILLIS);
            year = date.get(Calendar.ERA) == GregorianCalendar.AD ? date.get(Calendar.YEAR) : 1 - date.get(Calendar.YEAR);
            month = date.get(Calendar.MONTH) + 1;
            day = date.get(Calendar.DAY_OF_MONTH);
            weekday = (date.get(Calendar.DAY_OF_WEEK) + 5) % 7;
        }

        static Day of(int year, int month, int day) {
            GregorianCalendar date = utc();
            date.clear();
            date.set(Calendar.ERA, year > 0 ? GregorianCalendar.AD : GregorianCalendar.BC);
            date.set(year > 0 ? year : 1 - year, month - 1, day);
            return new Day(Math.floorDiv(date.getTimeInMillis(), DAY_MILLIS));
        }

        static Day parse(String value) {
            return of(Integer.parseInt(value.substring(0, 4)), Integer.parseInt(value.substring(5, 7)), Integer.parseInt(value.substring(8, 10)));
        }

        static Day today() {
            Calendar local = Calendar.getInstance();
            return of(local.get(Calendar.YEAR), local.get(Calendar.MONTH) + 1, local.get(Calendar.DAY_OF_MONTH));
        }

        Day plusDays(long count) { return new Day(epoch + count); }
        boolean isBefore(Day other) { return epoch < other.epoch; }
        boolean isAfter(Day other) { return epoch > other.epoch; }
        @Override public boolean equals(Object other) { return other instanceof Day && epoch == ((Day) other).epoch; }
        @Override public int hashCode() { return Long.hashCode(epoch); }
        @Override public String toString() { return String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day); }
    }

    static final class Month {
        final int year, month;
        Month(int year, int month) { this.year = year; this.month = month; }
        static Month from(Day day) { return new Month(day.year, day.month); }
        static Month parse(String value) { return from(Day.parse(value + "-01")); }
        Day first() { return Day.of(year, month, 1); }
        Month plusMonths(int count) {
            int monthIndex = year * 12 + month - 1 + count;
            return new Month(Math.floorDiv(monthIndex, 12), Math.floorMod(monthIndex, 12) + 1);
        }
        int lengthOfMonth() { return (int) (plusMonths(1).first().epoch - first().epoch); }
        @Override public boolean equals(Object other) {
            return other instanceof Month && year == ((Month) other).year && month == ((Month) other).month;
        }
        @Override public int hashCode() { return year * 12 + month; }
        @Override public String toString() { return String.format(Locale.ROOT, "%04d-%02d", year, month); }
    }

    static String monthLabel(Month month, int currentYear, boolean compact) {
        if (month.year == currentYear) return month.month + "月";
        return String.format(Locale.ROOT, compact ? "%d.%02d" : "%d年%d月", month.year, month.month);
    }

    static int taskLineCapacity(int gridHeight, int weeks, int calendarHeaderHeight, int lineHeight) {
        return Math.max(0, (gridHeight / weeks - calendarHeaderHeight) / lineHeight);
    }

    static int taskTitleCount(int total, int capacity, boolean inlineOverflow) {
        if (total <= capacity) return total;
        return Math.max(0, capacity - (inlineOverflow ? 0 : 1));
    }

    static List<Day> grid(Month month) {
        Day first = month.first();
        int leading = first.weekday;
        int cells = ((leading + month.lengthOfMonth() + 6) / 7) * 7;
        List<Day> days = new ArrayList<>(cells);
        for (int i = 0; i < cells; i++) days.add(first.plusDays(i - leading));
        return days;
    }

    static boolean occurs(Day anchor, Day day, String repeat) {
        if (day.isBefore(anchor)) return false;
        switch (repeat) {
            case "daily": return true;
            case "workdays": return day.weekday < 5;
            case "weekends": return day.weekday >= 5;
            case "weekly": return day.weekday == anchor.weekday;
            case "monthly": return day.day == anchor.day;
            case "month-end": return day.day == Month.from(day).lengthOfMonth();
            case "yearly": return day.month == anchor.month && day.day == anchor.day;
            default:
                int separator = repeat.indexOf(':');
                if (separator < 0) return day.equals(anchor);
                String value = repeat.substring(separator + 1);
                if (!value.matches("[1-9][0-9]{0,2}")) return false;
                int count = Integer.parseInt(value);
                switch (repeat.substring(0, separator)) {
                    case "daily": return (day.epoch - anchor.epoch) % count == 0;
                    case "weekly": return (day.epoch - anchor.epoch) % (count * 7) == 0;
                    case "monthly":
                        int months = (day.year - anchor.year) * 12 + day.month - anchor.month;
                        return day.day == anchor.day && months % count == 0;
                    default: return false;
                }
        }
    }

    static Map<Day, Day> visibleOccurrences(Day anchor, Day end, String repeat, Day first, Day last,
        Predicate<Day> completed, LunarCalendar lunarCalendar) {
        Map<Day, Day> days = new LinkedHashMap<>();
        if (!"none".equals(repeat)) {
            long span = Math.min(Math.max(0, end.epoch - anchor.epoch), 366);
            Day earliest = first.plusDays(-span);
            long coveredThrough = first.epoch - 1;
            for (Day occurrence = anchor.isAfter(earliest) ? anchor : earliest; !occurrence.isAfter(last); occurrence = occurrence.plusDays(1)) {
                boolean matches = "lunar-yearly".equals(repeat)
                    ? lunarCalendar.matches(anchor, occurrence) : occurs(anchor, occurrence, repeat);
                if (!matches || completed.test(occurrence)) continue;
                long from = Math.max(Math.max(first.epoch, occurrence.epoch), coveredThrough + 1);
                long to = Math.min(last.epoch, occurrence.epoch + span);
                for (long epoch = from; epoch <= to; epoch++) days.put(new Day(epoch), occurrence);
                coveredThrough = Math.max(coveredThrough, to);
            }
            return days;
        }
        for (Day day = first; !day.isAfter(last); day = day.plusDays(1)) {
            if (!day.isBefore(anchor) && !day.isAfter(end)) days.put(day, anchor);
        }
        return days;
    }
}
