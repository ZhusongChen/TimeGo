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
    private final JSONObject data;
    private final LunarMonth[] months;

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
        final String festival, term, lunarDay;
        final boolean rest;

        Observance(String festival, String term, String lunarDay, boolean rest) {
            this.festival = festival;
            this.term = term;
            this.lunarDay = lunarDay;
            this.rest = rest;
        }

        String label() {
            if (!special()) return lunarDay;
            return festival.isEmpty() ? term : term.isEmpty() ? festival : festival + " · " + term;
        }

        String compactLabel() {
            if (!special()) return lunarDay;
            String label = festival.isEmpty() ? term : festival;
            return label.endsWith("节") ? label.substring(0, label.length() - 1) : label;
        }

        boolean special() { return !festival.isEmpty() || !term.isEmpty(); }
    }

    LunarCalendar(JSONObject data) {
        this.data = data;
        JSONArray entries = data.optJSONArray("months");
        months = new LunarMonth[entries == null ? 0 : entries.length()];
        for (int i = 0; i < months.length; i++) months[i] = new LunarMonth(entries.optJSONArray(i));
    }

    static synchronized LunarCalendar load(Context context) {
        if (cached != null) return cached;
        try (InputStream stream = context.getAssets().open("public/calendar-data.json")) {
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
        String year = String.valueOf(day.year);
        JSONObject dates = data.optJSONObject("termsByYear");
        JSONArray termDays = dates == null ? null : dates.optJSONArray(year);
        JSONArray terms = data.optJSONArray("terms");
        int index = (day.month - 1) * 2;
        String term = "";
        if (termDays != null && terms != null) {
            if (day.day == termDays.optInt(index)) term = terms.optString(index);
            else if (day.day == termDays.optInt(index + 1)) term = terms.optString(index + 1);
        }

        String festival = lookup(data.optJSONObject("solarFestivals"), day.month, day.day);
        LunarMonth month = monthAt(day);
        if (festival.isEmpty() && month != null) {
            festival = lookup(data.optJSONObject("lunarFestivals"), month.month, (int) (day.epoch - month.start + 1));
            if (month.month == 12 && day.epoch == month.start + month.days - 1) festival = "除夕";
        }
        if ("清明".equals(term) && festival.isEmpty()) {
            festival = "清明节";
            term = "";
        }

        JSONObject holidays = data.optJSONObject("holidays");
        JSONArray ranges = holidays == null ? null : holidays.optJSONArray(year);
        boolean rest = false;
        if (ranges != null) {
            String date = day.toString().substring(5);
            for (int i = 0; i < ranges.length(); i++) {
                String[] range = ranges.optString(i).split(":");
                if (date.compareTo(range[0]) >= 0 && date.compareTo(range[range.length - 1]) <= 0) {
                    rest = true;
                    break;
                }
            }
        }
        JSONArray dayNames = data.optJSONArray("lunarDayNames");
        String lunarDay = month != null && dayNames != null ? dayNames.optString((int) (day.epoch - month.start)) : "";
        return new Observance(festival, term, lunarDay, rest);
    }

    private static String lookup(JSONObject names, int month, int day) {
        return names == null ? "" : names.optString(month + "-" + day);
    }
}
