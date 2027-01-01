package com.timego.planner;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import com.timego.planner.WidgetCalendar.Day;
import java.nio.file.Files;
import java.nio.file.Path;
import java.io.IOException;
import org.json.JSONObject;
import org.junit.Test;

public class LunarCalendarTest {
    static LunarCalendar readCalendar() throws IOException {
        Path folder = Path.of("").toAbsolutePath();
        while (folder != null) {
            Path file = folder.resolve("calendar").resolve("calendar-data.json");
            if (Files.isRegularFile(file)) return new LunarCalendar(new JSONObject(Files.readString(file)));
            folder = folder.getParent();
        }
        throw new IOException("Missing calendar/calendar-data.json");
    }

    @Test
    public void showsOfficialRestDaysAndLabelsSeparately() throws IOException {
        LunarCalendar calendar = readCalendar();
        LunarCalendar.Observance eve = calendar.observance(Day.of(2027, 2, 5));
        assertEquals("除夕", eve.label());
        assertTrue(eve.rest);
        assertEquals("小寒", calendar.observance(Day.of(2027, 1, 5)).label());
        LunarCalendar.Observance christmas = calendar.observance(Day.of(2027, 12, 25));
        assertEquals("圣诞节", christmas.label());
        assertFalse(christmas.rest);
        assertFalse(calendar.observance(Day.of(2027, 2, 14)).rest);
    }

    @Test
    public void matchesTheNextLunarYearRatherThanTheSameGregorianDate() throws IOException {
        LunarCalendar calendar = readCalendar();
        Day start = calendar.nextDate(6, 6, Day.of(2027, 1, 1), null);
        Day next = calendar.nextDate(6, 6, Day.of(2028, 1, 1), null);
        assertEquals("2027-07-09", start.toString());
        assertEquals("2028-07-27", next.toString());
        assertTrue(calendar.matches(start, next));
        assertFalse(calendar.matches(start, Day.of(2028, 7, 9)));
        assertEquals(next, WidgetCalendar.visibleOccurrences(start, start, "lunar-yearly",
            next.plusDays(-1), next.plusDays(1), date -> false, calendar).get(next));
    }

    @Test
    public void showsLunarMonthOnTheFirstDayAndLunarDayThereafter() throws IOException {
        LunarCalendar calendar = readCalendar();
        assertEquals("廿九", calendar.observance(Day.of(2027, 7, 3)).compactLabel());
        assertEquals("六月", calendar.observance(Day.of(2027, 7, 4)).compactLabel());
        assertEquals("初二", calendar.observance(Day.of(2027, 7, 5)).label());
        assertEquals("小暑", calendar.observance(Day.of(2027, 7, 7)).compactLabel());
        assertEquals("闰六月", calendar.observance(Day.of(2025, 7, 25)).compactLabel());
        assertEquals("初二", calendar.observance(Day.of(2025, 7, 26)).label());
    }
}
