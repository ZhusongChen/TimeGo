package com.timego.planner;

import android.content.Context;
import com.timego.planner.WidgetCalendar.Day;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class LunarCalendar {
    private static LunarCalendar cached;
    private final LunarMonth[] months;
    private final JSONObject termsByYear, holidays, solarFestivals, lunarFestivals;
    private final JSONArray terms, dayNames, monthNames;

    private static final class LunarMonth {
        final long start;
        final int year, month, days;

        LunarMonth(JSONArray row) {
            start = row.optLong(0);
            year = row.optInt(1);
            month = row.optInt(2);
            days = row.optInt(3);
        }
    }

    static final class Observance {
        final String festival, term, lunarLabel;
        final boolean rest;

        Observance(String festival, String term, String lunarLabel, boolean rest) {
            this.festival = festival;
            this.term = term;
            this.lunarLabel = lunarLabel;
            this.rest = rest;
        }

        String label() {
            if (!special()) return lunarLabel;
            return festival.isEmpty() ? term : term.isEmpty() ? festival : festival + " · " + term;
        }

        String compactLabel() {
            if (!special()) return lunarLabel;
            String label = festival.isEmpty() ? term : festival;
            return label.endsWith("节") ? label.substring(0, label.length() - 1) : label;
        }

        boolean special() { return !festival.isEmpty() || !term.isEmpty(); }
    }

    LunarCalendar(JSONObject data) {
        JSONArray entries = data.optJSONArray("months");
        months = new LunarMonth[entries == null ? 0 : entries.length()];
        for (int i = 0; i < months.length; i++) months[i] = new LunarMonth(entries.optJSONArray(i));
        termsByYear = data.optJSONObject("termsByYear");
        holidays = data.optJSONObject("holidays");
        solarFestivals = data.optJSONObject("solarFestivals");
        lunarFestivals = data.optJSONObject("lunarFestivals");
        terms = data.optJSONArray("terms");
        dayNames = data.optJSONArray("lunarDayNames");
        monthNames = data.optJSONArray("lunarMonthNames");
    }

    static synchronized LunarCalendar load(Context context) {
        if (cached != null) return cached;
        try (InputStream stream = context.getAssets().open("public/calendar/calendar-data.json")) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int count; (count = stream.read(buffer)) != -1; ) output.write(buffer, 0, count);
            cached = new LunarCalendar(new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8)));
        } catch (IOException | JSONException error) {
            android.util.Log.e("TimeGO", "Unable to read the lunar calendar", error);
            cached = new LunarCalendar(new JSONObject());
        }
        return cached;
    }

    private LunarMonth monthAt(Day day) {
        int low = 0;
        int high = months.length;
        while (low < high) {
            int middle = (low + high) / 2;
            if (months[middle].start <= day.epoch) low = middle + 1;
            else high = middle;
        }
        if (low == 0) return null;
        LunarMonth month = months[low - 1];
        return day.epoch < month.start + month.days ? month : null;
    }

    Day nextDate(int month, int day, Day from, Integer year) {
        if (day < 1 || day > 30) return null;
        for (LunarMonth entry : months) {
            long candidate = entry.start + day - 1;
            if (entry.month == month && day <= entry.days &&
                (year == null ? candidate >= from.epoch : entry.year == year)) return new Day(candidate);
        }
        return null;
    }

    boolean matches(Day start, Day target) {
        LunarMonth first = monthAt(start);
        LunarMonth second = monthAt(target);
        return first != null && second != null && first.month == second.month &&
            start.epoch - first.start == target.epoch - second.start;
    }

    Observance observance(Day day) {
        LunarMonth month = monthAt(day);
        int dayInMonth = month == null ? 0 : (int) (day.epoch - month.start + 1);
        String term = solarTerm(day);
        String festival = lookup(solarFestivals, day.month, day.day);
        if (festival.isEmpty() && month != null) {
            festival = lookup(lunarFestivals, month.month, dayInMonth);
            if (month.month == 12 && dayInMonth == month.days) festival = "除夕";
        }
        if ("清明".equals(term) && festival.isEmpty()) {
            festival = "清明节";
            term = "";
        }

        return new Observance(festival, term, lunarLabel(month, dayInMonth), isRestDay(day));
    }

    private String solarTerm(Day day) {
        JSONArray dates = termsByYear == null ? null : termsByYear.optJSONArray(String.valueOf(day.year));
        if (dates == null || terms == null) return "";
        int first = (day.month - 1) * 2;
        if (day.day == dates.optInt(first)) return terms.optString(first);
        if (day.day == dates.optInt(first + 1)) return terms.optString(first + 1);
        return "";
    }

    private String lunarLabel(LunarMonth month, int day) {
        if (month == null) return "";
        if (day == 1 && monthNames != null) {
            return (month.month < 0 ? "闰" : "") + monthNames.optString(Math.abs(month.month) - 1);
        }
        return dayNames == null ? "" : dayNames.optString(day - 1);
    }

    private boolean isRestDay(Day day) {
        JSONArray ranges = holidays == null ? null : holidays.optJSONArray(String.valueOf(day.year));
        if (ranges == null) return false;
        String date = day.toString().substring(5);
        for (int i = 0; i < ranges.length(); i++) {
            String[] range = ranges.optString(i).split(":");
            if (date.compareTo(range[0]) >= 0 && date.compareTo(range[range.length - 1]) <= 0) return true;
        }
        return false;
    }

    private static String lookup(JSONObject names, int month, int day) {
        return names == null ? "" : names.optString(month + "-" + day);
    }
}
